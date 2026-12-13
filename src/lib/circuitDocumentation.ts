import { ProjectContext } from '../types/workspace';
import {
  AssemblyStep,
  buildAssemblyTutorial,
  classifyWireSemanticRole,
  DEFAULT_WIRE_COLOR_CONFIG,
  resolveConfigurableWireColor,
  WireSemanticRole,
} from './circuit3DGenerator';
import { CircuitCheckReport, runCircuitDiagnostics } from './virtualLabEngine';
import {
  CATEGORY_LABELS,
  getPlacedComponentDef,
  PlacedComponent,
  resolvePinMetadata,
  VirtualLabWorkspaceState,
  VirtualWire,
} from './virtualLabLibrary';

export interface DocumentedComponentEntry {
  componentId: string;
  label: string;
  modelName: string;
  modelCode: string;
  category: string;
  operatingVoltage: 3.3 | 5;
  maxCurrentMa: number;
  pinCount: number;
  verifiedSpecs: boolean;
  notes: string;
}

export interface DocumentedPinMappingRow {
  componentId: string;
  componentLabel: string;
  pinId: string;
  pinLabel: string;
  pinNumber: string;
  role: string;
  voltageText: string;
  functions: string[];
  connectedTo: string[];
  isWired: boolean;
}

export interface DocumentedNetlistRow {
  index: number;
  wireId: string;
  fromComponentId: string;
  fromComponentLabel: string;
  fromPinId: string;
  fromPinLabel: string;
  toComponentId: string;
  toComponentLabel: string;
  toPinId: string;
  toPinLabel: string;
  semanticRole: WireSemanticRole;
  signalTypeLabel: string;
  colorHex: string;
  colorName: string;
}

export interface PowerComponentBreakdown {
  componentId: string;
  label: string;
  voltage: 3.3 | 5;
  estimatedDrawMa: number;
  active: boolean;
}

export interface PowerRequirementsSummary {
  mcuName: string;
  mcuVoltage: 3.3 | 5 | null;
  estimatedCurrentMa: number;
  maxRailCurrentMa: number;
  utilizationPct: number;
  status: 'safe' | 'elevated' | 'overloaded';
  recommendations: string[];
  breakdown: PowerComponentBreakdown[];
}

export interface CircuitSpecsSummary {
  projectName: string;
  boardModel: string;
  componentCount: number;
  wireCount: number;
  protocolsDetected: string[];
  validationStatus: 'verified' | 'warnings' | 'errors';
  errorCount: number;
  warningCount: number;
}

export interface CircuitDocumentationBundle {
  generatedAtIso: string;
  specs: CircuitSpecsSummary;
  components: DocumentedComponentEntry[];
  pinMapping: DocumentedPinMappingRow[];
  netlist: DocumentedNetlistRow[];
  power: PowerRequirementsSummary;
  assemblySteps: AssemblyStep[];
}

const ROLE_DISPLAY_LABEL: Record<WireSemanticRole, string> = {
  vcc: 'Power Supply (VCC)',
  gnd: 'Ground Reference (GND)',
  signal: 'Digital / PWM Signal',
  data: 'Sensor Data / Analog',
  comm: 'Communication Bus (I2C/SPI/UART)',
};

export function describeWireColorName(hex: string): string {
  const c = (hex || '').trim().toLowerCase();
  if (c === '#ef4444' || c === '#dc2626') return 'Red';
  if (c === '#1e293b' || c === '#0f172a' || c === '#000000') return 'Black';
  if (c === '#eab308' || c === '#f59e0b' || c === '#fbbf24') return 'Yellow';
  if (c === '#16a34a' || c === '#10b981' || c === '#059669') return 'Green';
  if (c === '#087eba' || c === '#0284c7' || c === '#2563eb' || c === '#38bdf8') return 'Blue';
  if (c === '#f97316') return 'Orange';
  if (c === '#8b5cf6' || c === '#a855f7') return 'Violet';
  return c ? c.toUpperCase() : 'Default';
}

export function buildCircuitDocumentation(
  labState: VirtualLabWorkspaceState,
  reportOverride?: CircuitCheckReport,
  projectContext?: Partial<ProjectContext>
): CircuitDocumentationBundle {
  const report =
    reportOverride || runCircuitDiagnostics(labState.components, labState.wires, labState.code);
  const compMap = new Map(labState.components.map((c) => [c.id, c]));

  const primaryMcu = labState.components.find((c) => getPlacedComponentDef(c)?.category === 'mcu');
  const primaryMcuDef = primaryMcu ? getPlacedComponentDef(primaryMcu) : undefined;

  const components: DocumentedComponentEntry[] = labState.components.map((comp) => {
    const def = getPlacedComponentDef(comp);
    const isCustom = comp.type === 'custom-module';
    const hasCustomModelOrSheet = Boolean(
      comp.customSpec?.modelNumber || comp.customSpec?.description
    );
    const verifiedSpecs = !isCustom || hasCustomModelOrSheet;
    const modelCode =
      comp.customSpec?.modelNumber ||
      (def.shortLabel || comp.type.toUpperCase());

    return {
      componentId: comp.id,
      label: comp.label,
      modelName: def.name,
      modelCode,
      category: CATEGORY_LABELS[def.category] || def.category,
      operatingVoltage: def.operatingVoltage,
      maxCurrentMa: def.maxCurrentMa,
      pinCount: def.pins.length,
      verifiedSpecs,
      notes: !verifiedSpecs
        ? 'Unverified custom specifications — confirm voltage and pinout before powering.'
        : def.description,
    };
  });

  const pinMapping: DocumentedPinMappingRow[] = [];
  for (const comp of labState.components) {
    const def = getPlacedComponentDef(comp);
    for (const pin of def.pins) {
      const meta = resolvePinMetadata(comp.type, pin, comp);
      const attached = labState.wires.filter(
        (w) =>
          (w.fromComponentId === comp.id && w.fromPinId === pin.id) ||
          (w.toComponentId === comp.id && w.toPinId === pin.id)
      );
      const connectedTo = attached.map((w) => {
        const isFrom = w.fromComponentId === comp.id && w.fromPinId === pin.id;
        const peer = compMap.get(isFrom ? w.toComponentId : w.fromComponentId);
        const peerPinId = isFrom ? w.toPinId : w.fromPinId;
        const peerPinLabel = peer
          ? getPlacedComponentDef(peer).pins.find((p) => p.id === peerPinId)?.label || peerPinId
          : peerPinId;
        return `${peer?.label || (isFrom ? w.toComponentId : w.fromComponentId)}:${peerPinLabel}`;
      });

      pinMapping.push({
        componentId: comp.id,
        componentLabel: comp.label,
        pinId: pin.id,
        pinLabel: pin.label,
        pinNumber: meta.pinNumber,
        role: meta.pinType,
        voltageText: meta.voltageText,
        functions: meta.functions,
        connectedTo,
        isWired: connectedTo.length > 0,
      });
    }
  }

  const netlist: DocumentedNetlistRow[] = labState.wires.map((w: VirtualWire, idx) => {
    const compA = compMap.get(w.fromComponentId);
    const compB = compMap.get(w.toComponentId);
    const pinA = compA
      ? getPlacedComponentDef(compA).pins.find((p) => p.id === w.fromPinId)
      : undefined;
    const pinB = compB
      ? getPlacedComponentDef(compB).pins.find((p) => p.id === w.toPinId)
      : undefined;
    const semanticRole = classifyWireSemanticRole(w, compMap);
    const colorHex = resolveConfigurableWireColor(w, compMap, DEFAULT_WIRE_COLOR_CONFIG);

    return {
      index: idx + 1,
      wireId: w.id,
      fromComponentId: w.fromComponentId,
      fromComponentLabel: compA?.label || w.fromComponentId,
      fromPinId: w.fromPinId,
      fromPinLabel: pinA?.label || w.fromPinId,
      toComponentId: w.toComponentId,
      toComponentLabel: compB?.label || w.toComponentId,
      toPinId: w.toPinId,
      toPinLabel: pinB?.label || w.toPinId,
      semanticRole,
      signalTypeLabel: ROLE_DISPLAY_LABEL[semanticRole],
      colorHex,
      colorName: describeWireColorName(colorHex),
    };
  });

  const protocolsSet = new Set<string>();
  for (const row of netlist) {
    if (row.fromPinLabel.includes('SDA') || row.fromPinLabel.includes('SCL') || row.toPinLabel.includes('SDA') || row.toPinLabel.includes('SCL')) {
      protocolsSet.add('I2C');
    }
    if (row.fromPinLabel === 'MOSI' || row.fromPinLabel === 'SCK' || row.toPinLabel === 'MOSI' || row.toPinLabel === 'SCK') {
      protocolsSet.add('SPI');
    }
    if (row.fromPinLabel === 'TX' || row.fromPinLabel === 'RX' || row.toPinLabel === 'TX' || row.toPinLabel === 'RX') {
      protocolsSet.add('UART');
    }
    if (row.semanticRole === 'signal') {
      protocolsSet.add('Digital/PWM');
    }
    if (row.semanticRole === 'data') {
      protocolsSet.add('Analog/Sensor');
    }
  }

  const breakdown: PowerComponentBreakdown[] = labState.components.map((comp) => {
    const def = getPlacedComponentDef(comp);
    const hasWires = labState.wires.some(
      (w) => w.fromComponentId === comp.id || w.toComponentId === comp.id
    );
    const estimatedDrawMa =
      def.category === 'mcu'
        ? 45
        : !hasWires || comp.type === 'breadboard' || comp.type === 'battery-pack'
        ? 0
        : def.maxCurrentMa;
    return {
      componentId: comp.id,
      label: comp.label,
      voltage: def.operatingVoltage,
      estimatedDrawMa,
      active: hasWires || def.category === 'mcu',
    };
  });

  const utilizationPct =
    report.maxRailCurrentMa > 0
      ? Math.round((report.estimatedCurrentMa / report.maxRailCurrentMa) * 100)
      : 0;
  const powerStatus: PowerRequirementsSummary['status'] =
    report.estimatedCurrentMa > report.maxRailCurrentMa
      ? 'overloaded'
      : utilizationPct >= 75
      ? 'elevated'
      : 'safe';

  const recommendations: string[] = [];
  if (powerStatus === 'overloaded') {
    recommendations.push(
      `Total estimated draw (${report.estimatedCurrentMa} mA) exceeds ${primaryMcu?.label || 'controller'} regulator limit (${report.maxRailCurrentMa} mA). Use an external regulated 5V/7.4V supply with common GND.`
    );
  } else {
    recommendations.push(
      `Estimated current (${report.estimatedCurrentMa} mA) is within the ${report.maxRailCurrentMa} mA controller rail budget (${utilizationPct}% utilization).`
    );
  }
  if (
    labState.components.some(
      (c) => c.type === 'dc-motor' || c.type === 'stepper-28byj' || c.type === 'servo-sg90'
    )
  ) {
    recommendations.push(
      'Route inductive motor/servo loads through an external supply rail + driver stage and share Common GND back to the MCU.'
    );
  }
  if (
    primaryMcuDef?.operatingVoltage === 3.3 &&
    labState.components.some((c) => getPlacedComponentDef(c).operatingVoltage === 5)
  ) {
    recommendations.push(
      'Verify 3.3V logic-level compatibility on every 5V module signal line (use voltage divider or level shifter where needed).'
    );
  }

  const errorCount = report.issues.filter((i) => i.severity === 'error').length;
  const warningCount = report.issues.filter((i) => i.severity === 'warning').length;

  return {
    generatedAtIso: new Date().toISOString(),
    specs: {
      projectName: projectContext?.name || 'RoboMentor Circuit Design',
      boardModel: primaryMcuDef?.name || 'No Controller Selected',
      componentCount: labState.components.length,
      wireCount: labState.wires.length,
      protocolsDetected: Array.from(protocolsSet),
      validationStatus:
        errorCount > 0 ? 'errors' : warningCount > 0 ? 'warnings' : 'verified',
      errorCount,
      warningCount,
    },
    components,
    pinMapping,
    netlist,
    power: {
      mcuName: primaryMcu?.label || 'Controller Rail',
      mcuVoltage: report.mcuVoltage,
      estimatedCurrentMa: report.estimatedCurrentMa,
      maxRailCurrentMa: report.maxRailCurrentMa,
      utilizationPct,
      status: powerStatus,
      recommendations,
      breakdown,
    },
    assemblySteps: buildAssemblyTutorial(labState),
  };
}

export function formatCircuitDocumentationMarkdown(doc: CircuitDocumentationBundle): string {
  const lines: string[] = [
    `# ${doc.specs.projectName} — Circuit Engineering Documentation`,
    '',
    `- **Controller:** ${doc.specs.boardModel}`,
    `- **Components:** ${doc.specs.componentCount} placed`,
    `- **Connections:** ${doc.specs.wireCount} verified wires`,
    `- **Interfaces:** ${doc.specs.protocolsDetected.join(', ') || 'None yet'}`,
    `- **ERC Status:** ${doc.specs.validationStatus.toUpperCase()} (${doc.specs.errorCount} errors, ${doc.specs.warningCount} warnings)`,
    `- **Estimated Current:** ${doc.power.estimatedCurrentMa} mA / ${doc.power.maxRailCurrentMa} mA (${doc.power.utilizationPct}%)`,
    '',
    '## 1. Component List',
    '',
    '| Component | Model / Type | Category | Voltage | Max Current | Pins | Spec Status |',
    '|---|---|---|---|---|---|---|',
    ...doc.components.map(
      (c) =>
        `| ${c.label} | ${c.modelName} (${c.modelCode}) | ${c.category} | ${c.operatingVoltage}V | ${c.maxCurrentMa} mA | ${c.pinCount} | ${c.verifiedSpecs ? 'Verified' : 'Unverified custom'} |`
    ),
    '',
    '## 2. Pin-to-Pin Wiring Table',
    '',
    '| # | Source Component | Source Pin | Target Component | Target Pin | Signal Type | Color |',
    '|---|---|---|---|---|---|---|',
    ...(doc.netlist.length > 0
      ? doc.netlist.map(
          (n) =>
            `| ${n.index} | ${n.fromComponentLabel} | \`${n.fromPinLabel}\` | ${n.toComponentLabel} | \`${n.toPinLabel}\` | ${n.signalTypeLabel} | ${n.colorName} (${n.colorHex}) |`
        )
      : ['| - | (No wires connected) | - | - | - | - | - |']),
    '',
    '## 3. Connected Pin Mapping',
    '',
    '| Component | Pin | Role | Voltage | Functions | Connected Peer(s) |',
    '|---|---|---|---|---|---|',
    ...(doc.pinMapping.filter((r) => r.isWired).length > 0
      ? doc.pinMapping
          .filter((r) => r.isWired)
          .map(
            (r) =>
              `| ${r.componentLabel} | \`${r.pinLabel}\` (${r.pinNumber}) | ${r.role} | ${r.voltageText} | ${r.functions.slice(0, 3).join(', ')} | ${r.connectedTo.join(', ')} |`
          )
      : ['| - | - | - | - | - | (No wired pins) |']),
    '',
    '## 4. Power Requirements',
    '',
    `- **Rail Voltage:** ${doc.power.mcuVoltage ?? 'N/A'}V`,
    `- **Peak Draw:** ${doc.power.estimatedCurrentMa} mA / ${doc.power.maxRailCurrentMa} mA (${doc.power.status.toUpperCase()})`,
    ...doc.power.recommendations.map((rec) => `- ${rec}`),
    '',
    '## 5. Step-by-Step Assembly Instructions',
    '',
    ...doc.assemblySteps.map(
      (s) => `${s.stepNumber}. **${s.title}** (${s.category.toUpperCase()}) — ${s.instruction}`
    ),
  ];

  return lines.join('\n');
}
