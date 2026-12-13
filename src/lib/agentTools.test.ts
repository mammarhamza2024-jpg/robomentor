import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AgentToolContext,
  calculateHardwareParams,
  checkMcuPinSafety,
  executeAgentTool,
} from './agentTools';
import { sanitizeMemoryDraft } from './memoryEngine';

test('calculateHardwareParams computes accurate RC filter, voltage divider, and trace width', () => {
  const rc = calculateHardwareParams({ mode: 'rc_filter', r_ohms: 1000, c_farads: 1e-6 });
  assert.ok(Math.abs(Number(rc.cutoff_hz) - 159.155) < 0.05);
  assert.equal(rc.time_constant_ms, 1);

  const div = calculateHardwareParams({
    mode: 'voltage_divider',
    vin_volts: 5,
    r_ohms: 10000,
    r2_ohms: 10000,
  });
  assert.equal(div.vout_volts, 2.5);

  const trace = calculateHardwareParams({
    mode: 'pcb_trace_width',
    current_amps: 2,
    temp_rise_c: 10,
    copper_oz: 1,
  });
  assert.ok(Number(trace.min_width_mm) > 0.5 && Number(trace.min_width_mm) < 2.0);
});

test('checkMcuPinSafety catches ESP32-S3 strapping pins and USB pins', () => {
  const res = checkMcuPinSafety({
    board_family: 'ESP32-S3 DevKitC',
    proposed_pins: ['GPIO0', 'GPIO8', 'GPIO19'],
  });
  assert.equal(res.conflict_count, 2);
});

test('executeAgentTool recalls and saves engineering memories cleanly', () => {
  const ctx = {
    projectId: 'proj-test-bot',
    sectionId: 'firmware' as const,
    projectContext: {
      name: 'Test Bot',
      goal: 'Test',
      targetBoards: 'ESP32-S3',
      powerSourceAndRails: '5V -> 3.3V',
      sensorsAndActuators: 'IMU',
      constraints: 'None',
      experienceLevel: 'Intermediate' as const,
      toolchain: 'PlatformIO',
    },
    pinnedArtifacts: [],
    memories: [
      sanitizeMemoryDraft({
        id: 'mem-1',
        projectId: 'proj-test-bot',
        category: 'preference',
        title: 'MOSFET gate pull-downs',
        content: 'Always add 10k pull-downs on MOSFET gates.',
        confidence: 'explicit',
        sourceSection: 'circuit-design',
      }),
    ],
  };

  const recalled = executeAgentTool('recall_engineering_memories', { query: 'MOSFET' }, ctx);
  assert.ok(Array.isArray(recalled.recalledMemoryIds) && recalled.recalledMemoryIds.length > 0);

  const saved = executeAgentTool(
    'save_engineering_memory',
    {
      scope: 'global',
      category: 'preference',
      title: 'Prefer PlatformIO over Arduino IDE',
      content: 'Use PlatformIO with explicit lib_deps pins.',
      confidence: 'explicit',
    },
    ctx
  );
  assert.ok(saved.savedMemory);
  assert.equal(saved.savedMemory.projectId, '');
  assert.equal(saved.savedMemory.confidence, 'explicit');
});

test('executeAgentTool searches 400-project catalog, creates projects, pins artifacts, and configures/fixes Virtual Lab', () => {
  const ctx: AgentToolContext = {
    projectId: '',
    sectionId: 'circuit-design' as const,
    projectContext: {
      name: 'Workspace',
      goal: '',
      targetBoards: '',
      powerSourceAndRails: '',
      sensorsAndActuators: '',
      constraints: '',
      experienceLevel: 'Intermediate' as const,
      toolchain: '',
    },
    pinnedArtifacts: [],
    memories: [],
    catalogProjects: [
      {
        id: 21,
        board: 'Arduino' as const,
        projectNo: 21,
        category: 'Robotics Projects',
        name: 'Basic Obstacle Avoiding Robot',
      },
      {
        id: 301,
        board: 'ESP32-CAM' as const,
        projectNo: 1,
        category: 'Camera & Photography',
        name: 'ESP32-CAM Photo Capture',
      },
    ],
  };

  const search = executeAgentTool(
    'search_project_catalog',
    { query: 'obstacle avoiding', board: 'Arduino' },
    ctx
  );
  assert.equal(search.response.matched_count, 1);

  const created = executeAgentTool(
    'create_or_update_project',
    { mode: 'create', catalog_project_id: 21 },
    ctx
  );
  assert.equal(created.agentActions?.[0]?.type, 'create_project');
  assert.ok(ctx.projectContext.name.includes('Basic Obstacle Avoiding Robot'));

  const pinned = executeAgentTool(
    'pin_project_artifact',
    {
      title: 'Obstacle Robot Pin Map',
      kind: 'pin-map',
      content: 'D9=TRIG, D10=ECHO',
    },
    ctx
  );
  assert.equal(pinned.agentActions?.[0]?.type, 'pin_artifact');
  assert.equal(ctx.pinnedArtifacts.length, 1);

  const loadedFault = executeAgentTool(
    'configure_virtual_lab',
    { preset_id: 'fault-check-demo', navigate_to: 'virtual-lab' },
    ctx
  );
  assert.equal(loadedFault.response.erc_passed, false);

  const inspected = executeAgentTool('inspect_virtual_lab', {}, ctx);
  assert.equal(inspected.response.erc_passed, false);
  assert.ok(Array.isArray(inspected.response.erc_issues) && inspected.response.erc_issues.length > 0);

  const autoFixed = executeAgentTool(
    'configure_virtual_lab',
    { auto_fix_erc: true },
    ctx
  );
  assert.equal(autoFixed.agentActions?.[0]?.type, 'auto_fix_virtual_lab_erc');
  assert.ok(
    Array.isArray(autoFixed.response.auto_fixes_applied) &&
      autoFixed.response.auto_fixes_applied.length > 0
  );

  const customBuilt = executeAgentTool(
    'configure_virtual_lab',
    {
      circuit_title: 'Custom D13 Blinker',
      board: 'Arduino UNO',
      components: [
        { id: 'mcu', type: 'arduino-uno', label: 'Arduino UNO' },
        { id: 'r1', type: 'resistor-220', label: 'R1 220Ω' },
        { id: 'led1', type: 'led', label: 'Indicator LED', color: '#16a34a' },
      ],
      connections: [
        { from: 'mcu', from_pin: 'D13', to: 'r1', to_pin: 'P1', label: 'LED_DRIVE' },
        { from: 'r1', from_pin: 'P2', to: 'led1', to_pin: 'Anode' },
        { from: 'led1', from_pin: 'Cathode', to: 'mcu', to_pin: 'GND1' },
      ],
      firmware_code: 'void setup(){ pinMode(13, OUTPUT); }\nvoid loop(){ digitalWrite(13, HIGH); }',
      navigate_to: 'virtual-lab',
    },
    ctx
  );
  assert.equal(customBuilt.response.erc_passed, true);
  assert.equal(customBuilt.agentActions?.[0]?.type, 'load_custom_virtual_lab');
  assert.equal(ctx.virtualLabState?.wires.length, 3);
});

test('executeAgentTool analyze_inventory_projects computes live build-ready and missing-part projects', () => {
  const ctx: AgentToolContext = {
    projectId: '',
    sectionId: 'components-bom',
    projectContext: {
      name: 'Workspace',
      goal: '',
      targetBoards: '',
      powerSourceAndRails: '',
      sensorsAndActuators: '',
      constraints: '',
      experienceLevel: 'Beginner',
      toolchain: '',
    },
    pinnedArtifacts: [],
    memories: [],
    inventory: [
      {
        id: 'inv-uno',
        componentKey: 'arduino-uno',
        customComponentId: '',
        name: 'Arduino UNO R3',
        modelNumber: 'ATmega328P',
        category: 'Microcontroller',
        manufacturer: 'Arduino',
        operatingVoltage: '5V DC',
        logicVoltage: '5V TTL',
        currentRating: '500mA',
        specifications: 'UNO',
        pins: [],
        pinNames: ['D13', '5V', 'GND'],
        totalQuantity: 1,
        estimatedPricePkr: 1200,
        compatibleAlternatives: [],
        datasheetUrl: '',
        visibleMarkings: [],
        verificationSource: 'ai-lookup',
        virtualLabType: 'arduino-uno',
        notes: '',
        createdAt: '2026-12-11T00:00:00.000Z',
        updatedAt: '2026-12-11T00:00:00.000Z',
      },
      {
        id: 'inv-led',
        componentKey: 'led',
        customComponentId: '',
        name: '5mm Light Emitting Diode (LED)',
        modelNumber: 'LED',
        category: 'Discrete / Passive',
        manufacturer: 'Generic',
        operatingVoltage: '2V',
        logicVoltage: 'Diode',
        currentRating: '20mA',
        specifications: 'LED',
        pins: [],
        pinNames: ['Anode', 'Cathode'],
        totalQuantity: 2,
        estimatedPricePkr: 15,
        compatibleAlternatives: [],
        datasheetUrl: '',
        visibleMarkings: [],
        verificationSource: 'ai-lookup',
        virtualLabType: 'led',
        notes: '',
        createdAt: '2026-12-11T00:00:00.000Z',
        updatedAt: '2026-12-11T00:00:00.000Z',
      },
      {
        id: 'inv-res',
        componentKey: 'resistor-220',
        customComponentId: '',
        name: '220Ω Resistor',
        modelNumber: '220R',
        category: 'Discrete / Passive',
        manufacturer: 'Generic',
        operatingVoltage: 'Passive',
        logicVoltage: 'Passive',
        currentRating: '0.25W',
        specifications: '220 Ohm',
        pins: [],
        pinNames: ['P1', 'P2'],
        totalQuantity: 5,
        estimatedPricePkr: 5,
        compatibleAlternatives: [],
        datasheetUrl: '',
        visibleMarkings: [],
        verificationSource: 'ai-lookup',
        virtualLabType: 'resistor-220',
        notes: '',
        createdAt: '2026-12-11T00:00:00.000Z',
        updatedAt: '2026-12-11T00:00:00.000Z',
      },
    ],
    allocations: [],
  };

  const res = executeAgentTool('analyze_inventory_projects', {}, ctx);
  assert.equal(res.response.owned_component_types, 3);
  assert.equal(res.response.scanned_components_count, 3);
  assert.ok(Number(res.response.build_ready_count) >= 1);
  assert.ok(Number(res.response.needs_additional_count) >= 1);
  assert.equal(
    res.response.possible_project_ideas,
    Number(res.response.build_ready_count) + Number(res.response.needs_additional_count)
  );
});


