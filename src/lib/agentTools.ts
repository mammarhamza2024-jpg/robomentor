import {
  AgentMemory,
  AgentWorkspaceAction,
  ExperienceLevel,
  PinnedArtifact,
  PinnedArtifactKind,
  ProjectContext,
  SectionId,
  WorkspaceMode,
} from '../types/workspace';
import { rankRelevantMemories, sanitizeMemoryDraft } from './memoryEngine';
import {
  buildCatalogProjectDetails,
  CatalogProject,
} from './projectCatalog';
import { CrossSectionFeedItem } from './sharedContext';
import {
  applyVirtualLabAutoFixes,
  runCircuitDiagnostics,
} from './virtualLabEngine';
import { build3DCircuitFromStructuredSpec } from './circuit3DGenerator';
import {
  COMPONENT_DEF_MAP,
  VIRTUAL_LAB_PRESETS,
  VirtualLabWorkspaceState,
} from './virtualLabLibrary';
import {
  computeInventoryAvailability,
  InventoryAllocation,
  InventoryEventRecord,
  InventoryRecord,
} from './inventoryEngine';
import { analyzeInventoryIntelligence } from './inventoryIntelligence';
import { CustomComponentRecord } from './visionComponentDb';

export interface AgentToolContext {
  projectId: string;
  sectionId: SectionId;
  projectContext: ProjectContext;
  pinnedArtifacts: PinnedArtifact[];
  memories: AgentMemory[];
  crossSectionNotes?: CrossSectionFeedItem[];
  catalogProjects?: CatalogProject[];
  virtualLabState?: VirtualLabWorkspaceState;
  inventory?: InventoryRecord[];
  allocations?: InventoryAllocation[];
  inventoryEvents?: InventoryEventRecord[];
  customComponents?: CustomComponentRecord[];
}

export interface ToolExecutionOutcome {
  response: Record<string, unknown>;
  stepSummary: string;
  stepDetail?: string;
  savedMemory?: AgentMemory;
  recalledMemoryIds?: string[];
  agentActions?: AgentWorkspaceAction[];
}

export function calculateHardwareParams(args: {
  mode: string;
  r_ohms?: number;
  r2_ohms?: number;
  c_farads?: number;
  vin_volts?: number;
  vbus_volts?: number;
  bus_capacitance_pf?: number;
  rise_time_ns?: number;
  battery_mah?: number;
  avg_current_ma?: number;
  efficiency?: number;
  current_amps?: number;
  temp_rise_c?: number;
  copper_oz?: number;
}): Record<string, unknown> {
  const mode = String(args.mode || '').toLowerCase();

  if (mode === 'rc_filter') {
    const r = Number(args.r_ohms || 0);
    const c = Number(args.c_farads || 0);
    if (r <= 0 || c <= 0) {
      return { error: 'r_ohms and c_farads must be positive numbers.' };
    }
    const tauSec = r * c;
    const fcHz = 1 / (2 * Math.PI * tauSec);
    return {
      mode,
      r_ohms: r,
      c_farads: c,
      time_constant_ms: Number((tauSec * 1000).toFixed(4)),
      cutoff_hz: Number(fcHz.toFixed(3)),
      settling_5tau_ms: Number((tauSec * 5000).toFixed(3)),
    };
  }

  if (mode === 'voltage_divider') {
    const vin = Number(args.vin_volts || 0);
    const r1 = Number(args.r_ohms || 0);
    const r2 = Number(args.r2_ohms || 0);
    if (vin <= 0 || r1 <= 0 || r2 <= 0) {
      return { error: 'vin_volts, r_ohms (R1 top), and r2_ohms (R2 bottom) must be positive.' };
    }
    const vout = vin * (r2 / (r1 + r2));
    const currentMa = (vin / (r1 + r2)) * 1000;
    return {
      mode,
      vin_volts: vin,
      r1_ohms: r1,
      r2_ohms: r2,
      vout_volts: Number(vout.toFixed(4)),
      quiescent_current_ma: Number(currentMa.toFixed(4)),
      thevenin_impedance_ohms: Number(((r1 * r2) / (r1 + r2)).toFixed(2)),
    };
  }

  if (mode === 'battery_runtime') {
    const mah = Number(args.battery_mah || 0);
    const avgMa = Number(args.avg_current_ma || 0);
    const eff = Math.min(1, Math.max(0.1, Number(args.efficiency ?? 0.85)));
    if (mah <= 0 || avgMa <= 0) {
      return { error: 'battery_mah and avg_current_ma must be positive.' };
    }
    const usableMah = mah * eff * 0.85; // 85% usable capacity derating for LiPo/Li-ion cutoff
    const hours = usableMah / avgMa;
    return {
      mode,
      nominal_mah: mah,
      assumed_regulator_efficiency: eff,
      usable_derating_factor: 0.85,
      avg_load_ma: avgMa,
      estimated_hours: Number(hours.toFixed(2)),
      estimated_days: Number((hours / 24).toFixed(2)),
    };
  }

  if (mode === 'i2c_pullup') {
    const vcc = Number(args.vbus_volts ?? 3.3);
    const cBusPf = Number(args.bus_capacitance_pf ?? 100);
    const trNs = Number(args.rise_time_ns ?? 1000); // 1000 ns for 100 kHz Standard-mode
    const cBusF = cBusPf * 1e-12;
    const trS = trNs * 1e-9;
    const rpMin = (vcc - 0.4) / 0.003; // 3 mA max sink spec
    const rpMax = trS / (0.8473 * cBusF);
    return {
      mode,
      vbus_volts: vcc,
      bus_capacitance_pf: cBusPf,
      max_rise_time_ns: trNs,
      rp_min_ohms: Math.round(rpMin),
      rp_max_ohms: Math.round(rpMax),
      recommended_standard_ohms:
        rpMax >= 4700 && rpMin <= 4700 ? 4700 : Math.round((rpMin + rpMax) / 2),
    };
  }

  if (mode === 'pcb_trace_width') {
    const currentA = Number(args.current_amps || 0);
    const tempRiseC = Number(args.temp_rise_c ?? 10);
    const copperOz = Number(args.copper_oz ?? 1);
    if (currentA <= 0 || tempRiseC <= 0 || copperOz <= 0) {
      return { error: 'current_amps, temp_rise_c, and copper_oz must be positive.' };
    }
    // IPC-2221 external layer: I = 0.048 * dT^0.44 * A_mil2^0.725
    const areaMil2 = Math.pow(currentA / (0.048 * Math.pow(tempRiseC, 0.44)), 1 / 0.725);
    const thicknessMil = copperOz * 1.378;
    const widthMil = areaMil2 / thicknessMil;
    const widthMm = widthMil * 0.0254;
    return {
      mode,
      layer: 'external (IPC-2221)',
      current_amps: currentA,
      temp_rise_c: tempRiseC,
      copper_oz: copperOz,
      min_width_mil: Number(widthMil.toFixed(1)),
      min_width_mm: Number(widthMm.toFixed(3)),
    };
  }

  return { error: `Unknown calculation mode: ${mode}` };
}

export function checkMcuPinSafety(args: {
  board_family: string;
  proposed_pins: string[];
}): Record<string, unknown> {
  const family = String(args.board_family || '').toLowerCase();
  const pins = Array.isArray(args.proposed_pins)
    ? args.proposed_pins.map((p) => String(p).toUpperCase())
    : [];
  const warnings: string[] = [];

  if (family.includes('esp32-s3') || family.includes('esp32s3')) {
    for (const p of pins) {
      if (/\bGPIO0\b|\bGPIO3\b|\bGPIO45\b|\bGPIO46\b/.test(p)) {
        warnings.push(
          `${p}: Strapping pin on ESP32-S3; pulling high/low at boot can alter flash voltage or boot mode.`
        );
      }
      if (/\bGPIO19\b|\bGPIO20\b/.test(p)) {
        warnings.push(
          `${p}: Native USB D-/D+ on ESP32-S3; avoid reusing if USB-CDC serial/JTAG is active.`
        );
      }
      if (/\bGPIO(1[1-9]|20)\b/.test(p) && /ADC/.test(p)) {
        warnings.push(
          `${p}: ADC2 channels on ESP32-S3 conflict with Wi-Fi driver; prefer ADC1 (GPIO1-GPIO10).`
        );
      }
      if (/\bGPIO3[3-7]\b/.test(p)) {
        warnings.push(
          `${p}: Often wired to Octal PSRAM/Flash on ESP32-S3 N8R8 modules; verify module schematic.`
        );
      }
    }
  } else if (family.includes('esp32')) {
    for (const p of pins) {
      if (/\bGPIO0\b|\bGPIO2\b|\bGPIO5\b|\bGPIO12\b|\bGPIO15\b/.test(p)) {
        warnings.push(`${p}: Strapping pin on classic ESP32 (GPIO12 sets flash LDO voltage!).`);
      }
      if (/\bGPIO(34|35|36|39)\b/.test(p)) {
        warnings.push(`${p}: Input-only pin on classic ESP32 without internal pull-up/pull-down.`);
      }
      if (/\bGPIO(6|7|8|9|10|11)\b/.test(p)) {
        warnings.push(`${p}: Connected to internal SPI flash on standard ESP32 modules — do not use.`);
      }
    }
  } else if (family.includes('rp2040') || family.includes('pico')) {
    for (const p of pins) {
      if (/\bGPIO23\b|\bGPIO24\b|\bGPIO25\b|\bGPIO29\b/.test(p)) {
        warnings.push(
          `${p}: Internal board function on Raspberry Pi Pico (SMPS/VBUS/LED/VSYS ADC).`
        );
      }
    }
  } else if (family.includes('stm32')) {
    for (const p of pins) {
      if (/\bPA13\b|\bPA14\b/.test(p)) {
        warnings.push(
          `${p}: SWD debug pins (SWDIO/SWCLK); avoid reassigning unless SWD is intentionally disabled.`
        );
      }
      if (/\bBOOT0\b/.test(p)) {
        warnings.push(`${p}: Boot mode pin; ensure clean 10k pull-down for normal flash boot.`);
      }
    }
  }

  return {
    board_family: args.board_family,
    checked_pins: pins,
    conflict_count: warnings.length,
    warnings,
    status:
      warnings.length === 0
        ? 'No obvious conflicts detected (confirm against exact DevKit pinout).'
        : 'Review pin warnings before locking PCB/wiring.',
  };
}

const VALID_ARTIFACT_KINDS: ReadonlySet<PinnedArtifactKind> = new Set([
  'architecture',
  'pin-map',
  'power-budget',
  'bom',
  'circuit',
  'firmware',
  'notes',
  'kicad_pcb',
  'kicad_sch',
]);

const VALID_SECTION_IDS: ReadonlySet<SectionId> = new Set([
  'project-brief',
  'system-architecture',
  'components-bom',
  'circuit-design',
  'firmware',
  'robotics-control',
  'debugging',
  'test-bringup',
  'pcb-manufacturing',
]);

function normalizeExperienceLevel(raw: unknown): ExperienceLevel {
  const val = String(raw || '').trim().toLowerCase();
  if (val === 'beginner') return 'Beginner';
  if (val === 'advanced') return 'Advanced';
  return 'Intermediate';
}

export function executeAgentTool(
  toolName: string,
  args: Record<string, unknown>,
  ctx: AgentToolContext
): ToolExecutionOutcome {
  if (toolName === 'recall_engineering_memories') {
    const query = String(args.query || '');
    const category = args.category ? String(args.category) : '';
    const scope = args.scope ? String(args.scope) : 'all';

    let pool = ctx.memories;
    if (scope === 'project') {
      pool = pool.filter((m) => m.projectId === ctx.projectId);
    } else if (scope === 'global') {
      pool = pool.filter((m) => m.projectId === '');
    }
    if (category) {
      pool = pool.filter((m) => m.category === category);
    }

    const matches = rankRelevantMemories(pool, ctx.projectId, ctx.sectionId, query, 8);
    return {
      response: {
        count: matches.length,
        memories: matches.map((m) => ({
          id: m.id,
          scope: m.projectId ? 'project' : 'global',
          category: m.category,
          title: m.title,
          content: m.content,
          confidence: m.confidence,
        })),
      },
      recalledMemoryIds: matches.map((m) => m.id),
      stepSummary: `Recalled ${matches.length} engineering memor${matches.length === 1 ? 'y' : 'ies'}`,
      stepDetail: matches.map((m) => m.title).join(' · ') || 'No stored memories matched query.',
    };
  }

  if (toolName === 'save_engineering_memory') {
    const scope = String(args.scope || 'project');
    const draft = sanitizeMemoryDraft({
      projectId: scope === 'global' ? '' : ctx.projectId,
      category: String(args.category || 'hardware-decision'),
      title: String(args.title || ''),
      content: String(args.content || ''),
      confidence: args.confidence === 'explicit' ? 'explicit' : 'inferred',
      sourceSection: ctx.sectionId,
    });
    return {
      response: {
        saved: true,
        memory: {
          id: draft.id,
          scope: draft.projectId ? 'project' : 'global',
          category: draft.category,
          title: draft.title,
          content: draft.content,
        },
      },
      savedMemory: draft,
      stepSummary: `Saved memory: ${draft.title}`,
      stepDetail: `${draft.category} (${draft.projectId ? 'project-scoped' : 'global preference'})`,
    };
  }

  if (toolName === 'get_project_pins_and_context') {
    const filterKind = args.kind ? String(args.kind) : '';
    const pins = filterKind
      ? ctx.pinnedArtifacts.filter((a) => a.kind === filterKind)
      : ctx.pinnedArtifacts;
    const crossNotes = ctx.crossSectionNotes || [];
    return {
      response: {
        project_id: ctx.projectId || null,
        project_context: ctx.projectContext,
        pinned_count: pins.length,
        pinned_artifacts: pins.map((p) => ({
          id: p.id,
          title: p.title,
          kind: p.kind,
          version: p.version,
          sourceSection: p.sourceSection,
          content: p.content,
        })),
        cross_section_shared_context: crossNotes,
      },
      stepSummary: `Checked context, ${pins.length} pinned artifact${pins.length === 1 ? '' : 's'} & ${crossNotes.length} sibling section${crossNotes.length === 1 ? '' : 's'}`,
      stepDetail:
        pins.map((p) => `${p.title} (v${p.version})`).join(' · ') ||
        ctx.projectContext.targetBoards ||
        'Workspace context inspected',
    };
  }

  if (toolName === 'calculate_hardware_params') {
    const calcResult = calculateHardwareParams(
      args as Parameters<typeof calculateHardwareParams>[0]
    );
    return {
      response: calcResult,
      stepSummary: `Computed ${String(args.mode || 'hardware')} engineering parameters`,
      stepDetail: JSON.stringify(calcResult).slice(0, 140),
    };
  }

  if (toolName === 'check_mcu_pin_safety') {
    const safety = checkMcuPinSafety({
      board_family: String(args.board_family || ctx.projectContext.targetBoards || ''),
      proposed_pins: Array.isArray(args.proposed_pins)
        ? args.proposed_pins.map(String)
        : [],
    });
    const conflicts = Number(safety.conflict_count || 0);
    return {
      response: safety,
      stepSummary: `Validated ${Array.isArray(args.proposed_pins) ? args.proposed_pins.length : 0} GPIO pin(s) (${conflicts} warning${conflicts === 1 ? '' : 's'})`,
      stepDetail:
        Array.isArray(safety.warnings) && safety.warnings.length > 0
          ? String(safety.warnings[0])
          : String(safety.status),
    };
  }

  if (toolName === 'search_project_catalog') {
    const catalog = ctx.catalogProjects || [];
    const catalogId = Number(args.catalog_id || 0);
    const boardFilter = String(args.board || '').trim().toLowerCase();
    const categoryFilter = String(args.category || '').trim().toLowerCase();
    const query = String(args.query || '').trim().toLowerCase();

    if (catalogId > 0) {
      const exact = catalog.find((p) => p.id === catalogId);
      if (!exact) {
        return {
          response: { error: `Catalog project #${catalogId} not found.` },
          stepSummary: `Catalog project #${catalogId} not found`,
        };
      }
      const details = buildCatalogProjectDetails(exact);
      return {
        response: {
          exact_match: true,
          project: exact,
          details: {
            difficulty: details.difficulty,
            voltageRail: details.voltageRail,
            estimatedTime: details.estimatedTime,
            toolchain: details.toolchain,
            keyComponents: details.keyComponents,
            pinMap: details.pinMap,
            safetyNote: details.safetyNote,
            virtualLabPresetId: details.virtualLabPresetId || null,
            suggestedContext: details.suggestedContext,
          },
        },
        stepSummary: `Inspected Catalog #${exact.id}: ${exact.name}`,
        stepDetail: `${exact.board} · ${exact.category}`,
      };
    }

    const tokens = query.split(/\s+/).filter(Boolean);
    const matches = catalog
      .filter((p) => {
        if (boardFilter && p.board.toLowerCase() !== boardFilter) return false;
        if (categoryFilter && !p.category.toLowerCase().includes(categoryFilter)) return false;
        if (tokens.length === 0) return true;
        const hay = `${p.id} ${p.board} ${p.category} ${p.name}`.toLowerCase();
        return tokens.every((t) => hay.includes(t));
      })
      .slice(0, 12);

    const enriched = matches.slice(0, 5).map((p) => {
      const d = buildCatalogProjectDetails(p);
      return {
        ...p,
        difficulty: d.difficulty,
        voltageRail: d.voltageRail,
        toolchain: d.toolchain,
        keyComponents: d.keyComponents,
        pinMap: d.pinMap,
        safetyNote: d.safetyNote,
        implementationSteps: d.implementationSteps,
        virtualLabPresetId: d.virtualLabPresetId || null,
      };
    });

    return {
      response: {
        total_catalog_size: catalog.length,
        matched_count: matches.length,
        matches: enriched,
        additional_matches: matches.slice(5).map((p) => ({
          id: p.id,
          board: p.board,
          category: p.category,
          name: p.name,
        })),
      },
      stepSummary: `Searched 400-project catalog (${matches.length} match${matches.length === 1 ? '' : 'es'})`,
      stepDetail:
        matches
          .slice(0, 3)
          .map((p) => `#${p.id} ${p.name}`)
          .join(' · ') || 'No catalog matches found',
    };
  }

  if (toolName === 'create_or_update_project') {
    const mode = String(args.mode || (ctx.projectId ? 'update' : 'create')).toLowerCase();
    const catalogId = Number(args.catalog_project_id || 0);
    const catalogMatch =
      catalogId > 0 ? (ctx.catalogProjects || []).find((p) => p.id === catalogId) : undefined;
    const catalogDetails = catalogMatch ? buildCatalogProjectDetails(catalogMatch) : undefined;

    if (mode === 'create' || !ctx.projectId) {
      const baseContext: ProjectContext = catalogDetails
        ? { ...catalogDetails.suggestedContext }
        : {
            name: String(args.name || 'Autonomous Hardware Project').trim() || 'Autonomous Hardware Project',
            goal: String(args.goal || 'Design, simulate, and verify embedded hardware system.').trim(),
            targetBoards: String(args.targetBoards || 'Arduino UNO R3').trim(),
            powerSourceAndRails: String(args.powerSourceAndRails || '5V USB / 3.3V regulated').trim(),
            sensorsAndActuators: String(args.sensorsAndActuators || 'To be specified').trim(),
            constraints: String(args.constraints || 'Standard bench safety').trim(),
            experienceLevel: normalizeExperienceLevel(args.experienceLevel),
            toolchain: String(args.toolchain || 'Arduino IDE / PlatformIO').trim(),
          };

      if (args.name) baseContext.name = String(args.name).trim();
      if (args.goal) baseContext.goal = String(args.goal).trim();
      if (args.targetBoards) baseContext.targetBoards = String(args.targetBoards).trim();
      if (args.powerSourceAndRails) {
        baseContext.powerSourceAndRails = String(args.powerSourceAndRails).trim();
      }
      if (args.sensorsAndActuators) {
        baseContext.sensorsAndActuators = String(args.sensorsAndActuators).trim();
      }
      if (args.constraints) baseContext.constraints = String(args.constraints).trim();
      if (args.experienceLevel) {
        baseContext.experienceLevel = normalizeExperienceLevel(args.experienceLevel);
      }
      if (args.toolchain) baseContext.toolchain = String(args.toolchain).trim();

      ctx.projectContext = baseContext;
      if (!ctx.projectId) {
        ctx.projectId = `agent-proj-${Date.now()}`;
      }

      return {
        response: {
          action: 'created',
          project_context: baseContext,
          catalog_project_id: catalogMatch?.id || null,
          bom_components: catalogDetails?.keyComponents || [],
          pin_map: catalogDetails?.pinMap || [],
          safety_note: catalogDetails?.safetyNote || '',
          recommended_preset_id: catalogDetails?.virtualLabPresetId || null,
        },
        stepSummary: `Created project: ${baseContext.name}`,
        stepDetail: `${baseContext.targetBoards} · ${baseContext.toolchain}`,
        agentActions: [
          {
            type: 'create_project',
            context: baseContext,
            catalogProjectId: catalogMatch?.id,
          },
        ],
      };
    }

    const patch: Partial<ProjectContext> = {};
    if (typeof args.name === 'string' && args.name.trim()) patch.name = args.name.trim();
    if (typeof args.goal === 'string' && args.goal.trim()) patch.goal = args.goal.trim();
    if (typeof args.targetBoards === 'string' && args.targetBoards.trim()) {
      patch.targetBoards = args.targetBoards.trim();
    }
    if (typeof args.powerSourceAndRails === 'string' && args.powerSourceAndRails.trim()) {
      patch.powerSourceAndRails = args.powerSourceAndRails.trim();
    }
    if (typeof args.sensorsAndActuators === 'string' && args.sensorsAndActuators.trim()) {
      patch.sensorsAndActuators = args.sensorsAndActuators.trim();
    }
    if (typeof args.constraints === 'string' && args.constraints.trim()) {
      patch.constraints = args.constraints.trim();
    }
    if (args.experienceLevel) {
      patch.experienceLevel = normalizeExperienceLevel(args.experienceLevel);
    }
    if (typeof args.toolchain === 'string' && args.toolchain.trim()) {
      patch.toolchain = args.toolchain.trim();
    }

    ctx.projectContext = { ...ctx.projectContext, ...patch };
    return {
      response: {
        action: 'updated',
        updated_fields: Object.keys(patch),
        project_context: ctx.projectContext,
      },
      stepSummary: `Updated project context (${Object.keys(patch).join(', ') || 'verified'})`,
      stepDetail: ctx.projectContext.name,
      agentActions: [
        {
          type: 'update_project_context',
          patch,
        },
      ],
    };
  }

  if (toolName === 'pin_project_artifact') {
    const title = String(args.title || 'Pinned Engineering Spec').trim().slice(0, 140);
    const rawKind = String(args.kind || 'notes').trim() as PinnedArtifactKind;
    const kind: PinnedArtifactKind = VALID_ARTIFACT_KINDS.has(rawKind) ? rawKind : 'notes';
    const content = String(args.content || '').trim();
    const rawSection = String(args.sourceSection || ctx.sectionId) as SectionId;
    const sourceSection: SectionId = VALID_SECTION_IDS.has(rawSection)
      ? rawSection
      : ctx.sectionId;

    if (!content) {
      return {
        response: { error: 'Artifact content cannot be empty.' },
        stepSummary: 'Skipped empty artifact pin',
      };
    }

    const newPin: PinnedArtifact = {
      id: `pin-agent-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      kind,
      sourceSection,
      content,
      version: 1,
      updatedAt: new Date().toISOString(),
    };
    ctx.pinnedArtifacts = [...ctx.pinnedArtifacts, newPin];

    return {
      response: {
        pinned: true,
        artifact_id: newPin.id,
        title,
        kind,
        sourceSection,
      },
      stepSummary: `Pinned artifact: ${title}`,
      stepDetail: `${kind} · ${content.length} chars`,
      agentActions: [
        {
          type: 'pin_artifact',
          title,
          kind,
          content,
          sourceSection,
        },
      ],
    };
  }

  if (toolName === 'inspect_virtual_lab') {
    const lab =
      ctx.virtualLabState ||
      (JSON.parse(JSON.stringify(VIRTUAL_LAB_PRESETS[0].state)) as VirtualLabWorkspaceState);
    const report = runCircuitDiagnostics(lab.components, lab.wires, lab.code);
    const compMap = new Map(lab.components.map((c) => [c.id, c]));

    return {
      response: {
        preset_id: lab.presetId || 'custom',
        component_count: lab.components.length,
        components: lab.components.map((c) => ({
          id: c.id,
          type: c.type,
          label: c.label,
          voltage: COMPONENT_DEF_MAP[c.type]?.operatingVoltage ?? 5,
          sensorValue: c.sensorValue,
          secondaryValue: c.secondaryValue,
          pressed: c.pressed,
        })),
        wire_count: lab.wires.length,
        wires: lab.wires.map((w) => ({
          from: `${compMap.get(w.fromComponentId)?.label || w.fromComponentId}:${w.fromPinId}`,
          to: `${compMap.get(w.toComponentId)?.label || w.toComponentId}:${w.toPinId}`,
        })),
        sensor_inputs: lab.components
          .filter(
            (c) =>
              typeof c.sensorValue === 'number' ||
              typeof c.secondaryValue === 'number' ||
              typeof c.pressed === 'boolean'
          )
          .map((c) => ({
            id: c.id,
            type: c.type,
            label: c.label,
            sensorValue: c.sensorValue,
            secondaryValue: c.secondaryValue,
            pressed: c.pressed,
          })),
        erc_passed: report.passed,
        estimated_current_ma: report.estimatedCurrentMa,
        max_rail_current_ma: report.maxRailCurrentMa,
        mcu_voltage: report.mcuVoltage,
        erc_issues: report.issues.map((i) => ({
          severity: i.severity,
          category: i.category,
          title: i.title,
          detail: i.detail,
          fixSuggestion: i.fixSuggestion,
          autoFixable: Boolean(i.autoFixAction),
        })),
        firmware_code_preview: lab.code.slice(0, 6000),
      },
      stepSummary: `Inspected Virtual Lab (${lab.components.length} parts, ${report.issues.length} ERC issue${report.issues.length === 1 ? '' : 's'})`,
      stepDetail: report.passed
        ? `ERC passed (${report.estimatedCurrentMa} mA)`
        : report.issues.map((i) => i.title).slice(0, 2).join(' · '),
    };
  }

  if (toolName === 'configure_virtual_lab') {
    const actions: AgentWorkspaceAction[] = [];
    const summaryParts: string[] = [];

    let workingLab: VirtualLabWorkspaceState =
      ctx.virtualLabState ||
      (JSON.parse(JSON.stringify(VIRTUAL_LAB_PRESETS[0].state)) as VirtualLabWorkspaceState);

    const presetId = typeof args.preset_id === 'string' ? args.preset_id.trim() : '';
    const hasStructuredComponents = Array.isArray(args.components) && args.components.length > 0;

    if (hasStructuredComponents) {
      const rawComps = (args.components as Array<Record<string, unknown>>).map((c) => ({
        id: typeof c.id === 'string' ? c.id : undefined,
        type: String(c.type || c.label || ''),
        label: typeof c.label === 'string' ? c.label : undefined,
        color: typeof c.color === 'string' ? c.color : undefined,
      }));
      const rawConns = Array.isArray(args.connections)
        ? (args.connections as Array<Record<string, unknown>>).map((conn) => ({
            from: String(conn.from || ''),
            fromPin: String(conn.from_pin || conn.fromPin || ''),
            to: String(conn.to || ''),
            toPin: String(conn.to_pin || conn.toPin || ''),
            color: typeof conn.color === 'string' ? conn.color : undefined,
            label: typeof conn.label === 'string' ? conn.label : undefined,
          }))
        : [];
      const built = build3DCircuitFromStructuredSpec({
        title: typeof args.circuit_title === 'string' ? args.circuit_title : ctx.projectContext.name,
        board: typeof args.board === 'string' ? args.board : ctx.projectContext.targetBoards,
        components: rawComps,
        connections: rawConns,
        firmwareCode: typeof args.firmware_code === 'string' ? args.firmware_code : undefined,
      });
      workingLab = built.labState;
      actions.push({ type: 'load_custom_virtual_lab', state: workingLab });
      summaryParts.push(
        `Built custom 3D circuit (${workingLab.components.length} parts, ${workingLab.wires.length} wires)`
      );
    } else if (presetId) {
      const preset = VIRTUAL_LAB_PRESETS.find((p) => p.id === presetId);
      if (!preset) {
        return {
          response: {
            error: `Unknown preset_id "${presetId}". Valid presets: ${VIRTUAL_LAB_PRESETS.map((p) => p.id).join(', ')}`,
          },
          stepSummary: `Unknown Virtual Lab preset "${presetId}"`,
        };
      }
      workingLab = JSON.parse(JSON.stringify(preset.state)) as VirtualLabWorkspaceState;
      actions.push({ type: 'load_virtual_lab_preset', presetId: preset.id });
      summaryParts.push(`Loaded preset ${preset.name}`);
    }

    if (typeof args.firmware_code === 'string' && args.firmware_code.trim() && !hasStructuredComponents) {
      const code = args.firmware_code;
      workingLab = { ...workingLab, code };
      actions.push({ type: 'update_virtual_lab_code', code });
      summaryParts.push('Updated Virtual Lab firmware sketch');
    }

    if (typeof args.sensor_key === 'string' && typeof args.sensor_value === 'number') {
      const sensorKey = args.sensor_key.trim();
      const lowerKey = sensorKey.toLowerCase();
      const value = Number(args.sensor_value);
      workingLab = {
        ...workingLab,
        components: workingLab.components.map((c) => {
          const matches =
            c.id === sensorKey ||
            c.type === sensorKey ||
            c.type.toLowerCase().includes(lowerKey) ||
            c.label.toLowerCase().includes(lowerKey);
          return matches ? { ...c, sensorValue: value } : c;
        }),
      };
      actions.push({ type: 'update_virtual_lab_sensor', sensorKey, value });
      summaryParts.push(`Set ${sensorKey} = ${value}`);
    }

    let autoFixSummary: string[] = [];
    if (args.auto_fix_erc === true) {
      const fixRes = applyVirtualLabAutoFixes(workingLab);
      workingLab = fixRes.nextState;
      autoFixSummary = fixRes.appliedFixes;
      actions.push({ type: 'auto_fix_virtual_lab_erc' });
      summaryParts.push(
        fixRes.fixedCount > 0
          ? `Auto-fixed ${fixRes.fixedCount} ERC fault(s)`
          : 'Ran ERC auto-fix (no auto-fixable faults)'
      );
    }

    const navModeRaw = typeof args.navigate_to === 'string' ? args.navigate_to.trim() : '';
    const navSectionRaw = typeof args.section_id === 'string' ? args.section_id.trim() : '';
    const navCatalogId = Number(args.catalog_project_id || 0);
    if (navModeRaw || navSectionRaw || navCatalogId > 0) {
      const workspaceMode: WorkspaceMode | undefined =
        navModeRaw === 'virtual-lab' ||
        navModeRaw === 'projects-catalog' ||
        navModeRaw === 'vision-scanner' ||
        navModeRaw === 'inventory' ||
        navModeRaw === 'chat'
          ? (navModeRaw as WorkspaceMode)
          : navCatalogId > 0
          ? 'projects-catalog'
          : navSectionRaw
          ? 'chat'
          : undefined;
      const sectionId = VALID_SECTION_IDS.has(navSectionRaw as SectionId)
        ? (navSectionRaw as SectionId)
        : undefined;
      actions.push({
        type: 'navigate_workspace',
        workspaceMode,
        sectionId,
        catalogProjectId: navCatalogId > 0 ? navCatalogId : undefined,
      });
      if (workspaceMode) {
        summaryParts.push(`Navigated to ${workspaceMode}`);
      }
    }

    ctx.virtualLabState = workingLab;
    const postReport = runCircuitDiagnostics(
      workingLab.components,
      workingLab.wires,
      workingLab.code
    );

    return {
      response: {
        configured: true,
        actions_dispatched: actions.map((a) => a.type),
        auto_fixes_applied: autoFixSummary,
        erc_passed: postReport.passed,
        remaining_erc_issues: postReport.issues.map((i) => ({
          severity: i.severity,
          title: i.title,
          detail: i.detail,
        })),
      },
      stepSummary: summaryParts.join(' · ') || 'Configured Virtual Lab',
      stepDetail: postReport.passed
        ? 'ERC clean'
        : `${postReport.issues.length} remaining ERC issue(s)`,
      agentActions: actions,
    };
  }

  if (toolName === 'analyze_inventory_projects') {
    const inv = Array.isArray(ctx.inventory) ? ctx.inventory : [];
    const allocs = Array.isArray(ctx.allocations) ? ctx.allocations : [];
    const events = Array.isArray(ctx.inventoryEvents) ? ctx.inventoryEvents : [];
    const customComps = Array.isArray(ctx.customComponents) ? ctx.customComponents : [];
    const catalogProjects = Array.isArray(ctx.catalogProjects) ? ctx.catalogProjects : [];

    const summary = analyzeInventoryIntelligence({
      inventory: inv,
      allocations: allocs,
      inventoryEvents: events,
      catalogProjects,
      customComponents: customComps,
    });

    const availabilityMap = computeInventoryAvailability(inv, allocs);
    const filterStatus =
      args.filter_status === 'build-ready' || args.filter_status === 'needs-parts'
        ? args.filter_status
        : 'all';
    const boardFilter = typeof args.board === 'string' ? args.board.trim().toLowerCase() : '';
    const queryFilter = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
    const limit = Math.min(24, Math.max(1, Number(args.limit || 12)));

    let filtered = summary.recommendations;
    if (filterStatus !== 'all') {
      filtered = filtered.filter((p) => p.status === filterStatus);
    }
    if (boardFilter) {
      filtered = filtered.filter((p) => p.board.toLowerCase().includes(boardFilter));
    }
    if (queryFilter) {
      filtered = filtered.filter((p) =>
        `${p.title} ${p.category} ${p.summary} ${p.ownedMatchedNames.join(' ')} ${p.additionalNeededNames.join(' ')}`
          .toLowerCase()
          .includes(queryFilter)
      );
    }

    const formatProjectRow = (p: (typeof summary.recommendations)[number]) => ({
      id: p.id,
      catalog_id: p.catalogId ?? null,
      title: p.title,
      board: p.board,
      difficulty: p.difficulty,
      status: p.status,
      readiness_percent: p.readinessPercent,
      owned_parts_matched: p.ownedMatchedNames,
      additional_parts_needed: p.additionalNeededNames,
      estimated_missing_cost_pkr: p.estimatedMissingCostPkr,
      compatible_alternatives_in_stock: p.compatibleAlternativesUsed,
      blocking_notes: p.blockingNotes,
      virtual_lab_preset_id: p.virtualLabPresetId ?? null,
    });

    return {
      response: {
        owned_component_types: summary.ownedComponentTypes,
        owned_total_units: summary.ownedTotalUnits,
        allocated_units: summary.allocatedUnits,
        free_available_units: summary.freeAvailableUnits,
        scanned_components_count: summary.scannedComponentsCount,
        possible_project_ideas: summary.possibleProjectsCount,
        build_ready_count: summary.buildReadyCount,
        needs_additional_count: summary.needsAdditionalCount,
        owned_inventory: inv.map((item) => {
          const entry = availabilityMap.get(item.id);
          return {
            name: item.name,
            model_number: item.modelNumber,
            category: item.category,
            total_qty: item.totalQuantity,
            free_unallocated_qty: entry?.availableQuantity ?? item.totalQuantity,
            allocated_qty: entry?.allocatedActiveTotal ?? 0,
            operating_voltage: item.operatingVoltage,
            scanned_via_vision: item.verificationSource === 'ai-lookup',
          };
        }),
        build_ready_projects: filtered
          .filter((p) => p.status === 'build-ready')
          .slice(0, limit)
          .map(formatProjectRow),
        needs_additional_components_projects: filtered
          .filter((p) => p.status === 'needs-parts')
          .slice(0, limit)
          .map(formatProjectRow),
      },
      stepSummary: `Analyzed ${summary.ownedComponentTypes} owned components (${summary.buildReadyCount} build-ready, ${summary.needsAdditionalCount} need parts)`,
      stepDetail: `${summary.possibleProjectsCount} project ideas`,
    };
  }

  return {
    response: { error: `Unsupported tool: ${toolName}` },
    stepSummary: `Unknown tool ${toolName}`,
  };
}
