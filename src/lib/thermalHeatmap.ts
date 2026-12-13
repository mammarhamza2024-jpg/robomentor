import { CircuitCheckReport, CircuitIssue, SimulationTickOutput } from './virtualLabEngine';
import { getPlacedComponentDef, PlacedComponent, VirtualComponentType, VirtualWire } from './virtualLabLibrary';

export type ThermalSeverity = 'nominal' | 'warm' | 'hot' | 'critical';

export interface ThermalComponentMetrics {
  componentId: string;
  label: string;
  componentType: VirtualComponentType;
  voltageV: number;
  currentMa: number;
  powerMw: number;
  estimatedTempC: number;
  ambientTempC: number;
  heatIntensity: number; // 0..1 normalized for heatmap ramps
  severity: ThermalSeverity;
  heatHex: string;
  heatRgb: [number, number, number];
  reasons: string[];
  hasThermalFault: boolean;
}

export interface CircuitThermalReport {
  ambientTempC: number;
  totalPowerMw: number;
  totalCurrentMa: number;
  peakTempC: number;
  hottestComponentId: string | null;
  hotspotCount: number; // warm + hot + critical
  criticalCount: number; // >= 85°C or critical thermal fault
  components: Record<string, ThermalComponentMetrics>;
  rankedHotspots: ThermalComponentMetrics[];
}

export const THERMAL_SCALE_STOPS: ReadonlyArray<{
  tempC: number;
  label: string;
  severity: ThermalSeverity;
  hex: string;
}> = [
  { tempC: 25, label: '25°C Ambient', severity: 'nominal', hex: '#0284C7' },
  { tempC: 45, label: '45°C Warm', severity: 'warm', hex: '#10B981' },
  { tempC: 65, label: '65°C Elevated', severity: 'hot', hex: '#F59E0B' },
  { tempC: 85, label: '85°C Hot', severity: 'hot', hex: '#F97316' },
  { tempC: 105, label: '105°C+ Critical', severity: 'critical', hex: '#DC2626' },
];

const PACKAGE_RTHETA_JA: Partial<Record<VirtualComponentType, number>> = {
  'arduino-uno': 42,
  'arduino-mega': 38,
  'arduino-nano': 54,
  'arduino-mini': 58,
  'esp32-devkit': 46,
  'esp32-cam': 44,
  'raspberry-pi': 28,
  'breadboard': 32,
  'battery-pack': 26,
  'l298n-driver': 22,
  'dc-motor': 28,
  'stepper-28byj': 32,
  'servo-sg90': 36,
  'led': 185,
  'rgb-led': 160,
  'resistor-220': 115,
  'resistor-10k': 125,
  'capacitor-electrolytic': 72,
  'mq2-gas': 54,
  'ultrasonic-hcsr04': 68,
  'dht11': 82,
  'lm35': 95,
  'ldr': 95,
  'moisture-sensor': 85,
  'potentiometer': 80,
  'pushbutton': 90,
  'toggle-switch': 90,
  'buzzer': 64,
  'relay-module': 44,
  'lcd-16x2-i2c': 48,
  'oled-ssd1306': 58,
  'seven-seg': 60,
  'sd-card-spi': 66,
  'custom-module': 52,
};

const RAMP_ANCHORS: ReadonlyArray<{ t: number; rgb: [number, number, number] }> = [
  { t: 0.0, rgb: [2, 132, 199] }, // #0284C7 Cool blue
  { t: 0.25, rgb: [16, 185, 129] }, // #10B981 Emerald
  { t: 0.5, rgb: [245, 158, 11] }, // #F59E0B Amber
  { t: 0.75, rgb: [249, 115, 22] }, // #F97316 Orange
  { t: 1.0, rgb: [220, 38, 38] }, // #DC2626 Critical red
];

export function heatIntensityToRgb(intensity: number): [number, number, number] {
  const clamped = Math.max(0, Math.min(1, Number.isFinite(intensity) ? intensity : 0));
  for (let i = 0; i < RAMP_ANCHORS.length - 1; i++) {
    const a = RAMP_ANCHORS[i];
    const b = RAMP_ANCHORS[i + 1];
    if (clamped >= a.t && clamped <= b.t) {
      const span = Math.max(0.0001, b.t - a.t);
      const u = (clamped - a.t) / span;
      return [
        Math.round(a.rgb[0] + (b.rgb[0] - a.rgb[0]) * u),
        Math.round(a.rgb[1] + (b.rgb[1] - a.rgb[1]) * u),
        Math.round(a.rgb[2] + (b.rgb[2] - a.rgb[2]) * u),
      ];
    }
  }
  return [...RAMP_ANCHORS[RAMP_ANCHORS.length - 1].rgb] as [number, number, number];
}

export function rgbToHex(rgb: [number, number, number]): string {
  return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export function temperatureToHeatIntensity(tempC: number, ambientTempC = 25): number {
  return Math.max(0, Math.min(1, (tempC - ambientTempC) / 80));
}

export function temperatureToHeatHex(tempC: number, ambientTempC = 25): string {
  return rgbToHex(heatIntensityToRgb(temperatureToHeatIntensity(tempC, ambientTempC)));
}

export function classifyThermalSeverity(tempC: number, hasCriticalFault = false): ThermalSeverity {
  if (hasCriticalFault || tempC >= 85) return 'critical';
  if (tempC >= 60) return 'hot';
  if (tempC >= 40) return 'warm';
  return 'nominal';
}

export function formatThermalSeverityLabel(severity: ThermalSeverity): string {
  switch (severity) {
    case 'critical':
      return 'Critical';
    case 'hot':
      return 'Hot';
    case 'warm':
      return 'Warm';
    default:
      return 'Nominal';
  }
}

export function formatPowerMw(powerMw: number): string {
  if (powerMw >= 1000) {
    return `${(powerMw / 1000).toFixed(2)} W`;
  }
  return `${Math.round(powerMw)} mW`;
}

export interface ComputeThermalProfileOptions {
  components: PlacedComponent[];
  wires: VirtualWire[];
  ercReport: CircuitCheckReport;
  simOutput?: SimulationTickOutput;
  isSimRunning?: boolean;
  ambientTempC?: number;
}

export function computeCircuitThermalProfile({
  components,
  wires,
  ercReport,
  simOutput,
  isSimRunning = false,
  ambientTempC = 25,
}: ComputeThermalProfileOptions): CircuitThermalReport {
  const wireCountByComp = new Map<string, number>();
  for (const w of wires) {
    wireCountByComp.set(w.fromComponentId, (wireCountByComp.get(w.fromComponentId) || 0) + 1);
    wireCountByComp.set(w.toComponentId, (wireCountByComp.get(w.toComponentId) || 0) + 1);
  }

  const issuesByComp = new Map<string, CircuitIssue[]>();
  for (const issue of ercReport.issues) {
    for (const cid of issue.componentIds) {
      const list = issuesByComp.get(cid) || [];
      list.push(issue);
      issuesByComp.set(cid, list);
    }
  }

  // Count how many DC/stepper motors or LEDs are connected to an H-bridge driver so driver heat scales realistically
  const wiredMotorDrawMa = components.reduce((acc, comp) => {
    const def = getPlacedComponentDef(comp);
    if (!def || (comp.type !== 'dc-motor' && comp.type !== 'stepper-28byj')) return acc;
    if ((wireCountByComp.get(comp.id) || 0) === 0) return acc;
    const rt = simOutput?.componentStates[comp.id];
    const activeScale = isSimRunning
      ? rt?.motorDirection && rt.motorDirection !== 'STOP'
        ? 0.45 + 0.55 * ((rt.motorSpeedPct || 70) / 100)
        : 0.12
      : 0.65;
    return acc + def.maxCurrentMa * activeScale;
  }, 0);

  const metricsMap: Record<string, ThermalComponentMetrics> = {};
  const metricsList: ThermalComponentMetrics[] = [];

  for (const comp of components) {
    const def = getPlacedComponentDef(comp);
    if (!def) continue;

    const wireCount = wireCountByComp.get(comp.id) || 0;
    const compIssues = issuesByComp.get(comp.id) || [];
    const rt = simOutput?.componentStates[comp.id];
    const reasons: string[] = [];

    const shortIssue = compIssues.find((i) => i.category === 'short');
    const resistorIssue = compIssues.find((i) => i.category === 'resistor');
    const directCurrentIssue = compIssues.find(
      (i) => i.category === 'current' && i.severity === 'error'
    );
    const railBudgetIssue = compIssues.find((i) => i.id === 'rail-current-budget');
    const voltageIssue = compIssues.find((i) => i.category === 'voltage');

    let voltageV = def.operatingVoltage;
    let currentMa = 0;
    let powerMw = 0;
    let hasCriticalFault = false;

    if (wireCount > 0) {
      // Base active operating load
      if (def.category === 'mcu') {
        const mcuBaseMa = comp.type === 'raspberry-pi' ? 520 : comp.type.startsWith('esp32') ? 130 : 48;
        const peripheralCurrentMa = Math.max(0, ercReport.estimatedCurrentMa - 45);
        // Onboard LDO regulator drops USB/VIN (~5V or 7.4V) down to 3.3V/5V
        const regulatorDropV = comp.type.startsWith('esp32') ? 1.7 : 0.9;
        const regulatorLossMw = Math.min(2400, peripheralCurrentMa * 0.42 * regulatorDropV);
        currentMa = mcuBaseMa + Math.round(peripheralCurrentMa * 0.15);
        powerMw = mcuBaseMa * voltageV + regulatorLossMw;
        if (peripheralCurrentMa > 250) {
          reasons.push(`Onboard regulator carrying ${Math.round(peripheralCurrentMa)} mA rail load`);
        } else {
          reasons.push(`Active MCU core & GPIO bias (${mcuBaseMa} mA)`);
        }
      } else if (comp.type === 'l298n-driver') {
        // L298N BJT H-bridge drops ~1.8V–2.4V across dual output stages under motor load
        const loadMa = Math.max(120, wiredMotorDrawMa);
        const vceDropV = 2.1;
        currentMa = Math.round(loadMa + 36);
        powerMw = Math.round(loadMa * vceDropV + 36 * 5);
        reasons.push(`H-bridge Vce(sat) switching loss (~${Math.round(loadMa)} mA motor load)`);
      } else if (comp.type === 'dc-motor' || comp.type === 'stepper-28byj') {
        const activeFactor = isSimRunning
          ? rt?.motorDirection && rt.motorDirection !== 'STOP'
            ? 0.45 + 0.55 * ((rt.motorSpeedPct || 75) / 100)
            : 0.08
          : 0.55;
        currentMa = Math.round(def.maxCurrentMa * activeFactor);
        // Winding I^2*R + brush copper loss (~35% of electrical input becomes heat)
        powerMw = Math.round(voltageV * currentMa * 0.42);
        if (activeFactor > 0.2) {
          reasons.push(`Coil & winding copper loss (${currentMa} mA)`);
        }
      } else if (comp.type === 'servo-sg90') {
        const moving = isSimRunning && rt && Math.abs((rt.servoAngle ?? 90) - 90) > 10;
        const activeFactor = isSimRunning ? (moving ? 0.72 : 0.18) : 0.42;
        currentMa = Math.round(def.maxCurrentMa * activeFactor);
        powerMw = Math.round(voltageV * currentMa * 0.48);
        if (moving) reasons.push(`Servo torque hold & PWM bridge (${rt?.servoAngle}°)`);
      } else if (comp.type === 'mq2-gas') {
        // SnO2 gas sensor incorporates a ~33 Ohm continuous heater coil at 5V (~150 mA)
        currentMa = 150;
        powerMw = 750;
        reasons.push('Internal SnO₂ sensing heater coil (~750 mW continuous)');
      } else if (comp.type === 'led' || comp.type === 'rgb-led') {
        const duty = isSimRunning ? (rt ? rt.ledBrightness : 0) : 0.6;
        currentMa = Math.round(def.maxCurrentMa * duty);
        powerMw = Math.round(2.1 * currentMa);
        if (duty > 0.1) reasons.push(`Forward diode dissipation (${currentMa} mA)`);
      } else if (comp.type === 'resistor-220' || comp.type === 'resistor-10k') {
        const ohms = comp.type === 'resistor-220' ? 220 : 10000;
        currentMa = comp.type === 'resistor-220' ? 13 : 0.5;
        powerMw = Math.round((currentMa / 1000) ** 2 * ohms * 1000);
        if (powerMw > 10) reasons.push(`Current-limiting I²R dissipation (${powerMw} mW)`);
      } else if (comp.type === 'relay-module') {
        const energized = isSimRunning ? Boolean(rt?.relayClosed) : true;
        currentMa = energized ? def.maxCurrentMa : 8;
        powerMw = Math.round(voltageV * currentMa);
        if (energized) reasons.push('Relay solenoid coil energized');
      } else if (comp.type === 'buzzer') {
        const active = isSimRunning ? Boolean(rt?.buzzerActive) : false;
        currentMa = active ? def.maxCurrentMa : 2;
        powerMw = Math.round(voltageV * currentMa);
        if (active) reasons.push('Active piezo driver oscillation');
      } else if (comp.type === 'battery-pack') {
        const loadMa = Math.max(80, ercReport.estimatedCurrentMa);
        currentMa = loadMa;
        // ~0.35 Ohm internal cell ESR
        powerMw = Math.round((loadMa / 1000) ** 2 * 0.45 * 1000 + loadMa * 0.12);
        reasons.push(`Cell ESR & discharge load (${loadMa} mA)`);
      } else if (comp.type === 'breadboard') {
        const railMa = ercReport.estimatedCurrentMa;
        currentMa = railMa;
        powerMw = Math.round((railMa / 1000) ** 2 * 0.35 * 1000);
      } else {
        currentMa = Math.max(1, Math.round(def.maxCurrentMa * (isSimRunning ? 0.75 : 0.6)));
        powerMw = Math.round(voltageV * currentMa);
        if (powerMw >= 120) reasons.push(`Module quiescent & logic load (${currentMa} mA)`);
      }
    }

    // Apply electrical fault thermal spikes
    if (shortIssue) {
      hasCriticalFault = true;
      currentMa = Math.max(currentMa, 1850);
      powerMw += 3600;
      reasons.unshift('CRITICAL: Direct Power-to-GND short circuit runaway');
    }

    if (resistorIssue) {
      hasCriticalFault = true;
      currentMa = Math.max(currentMa, 95);
      powerMw = Math.max(powerMw, 480);
      reasons.unshift('CRITICAL: Missing series resistor causes LED thermal junction spike');
    }

    if (directCurrentIssue) {
      hasCriticalFault = true;
      if (def.category === 'mcu') {
        currentMa += 320;
        powerMw += 1650;
        reasons.unshift('CRITICAL: MCU GPIO sinking/sourcing direct motor stall current');
      } else {
        currentMa = Math.max(currentMa, def.maxCurrentMa * 1.45);
        powerMw += 2100;
        reasons.unshift('CRITICAL: Direct GPIO motor drive overcurrent & inductive surge');
      }
    }

    if (voltageIssue) {
      hasCriticalFault = true;
      if (def.operatingVoltage === 3.3 && comp.type !== 'esp32-devkit' && comp.type !== 'esp32-cam' && comp.type !== 'raspberry-pi') {
        voltageV = 5;
        powerMw += 950;
        reasons.unshift('CRITICAL: 5V supply applied to 3.3V-rated module');
      } else if (def.category === 'mcu') {
        powerMw += 850;
        reasons.unshift('HIGH: 5V signal clamping diode thermal stress on 3.3V GPIO');
      } else {
        powerMw += 720;
        reasons.unshift('HIGH: 5V → 3.3V logic voltage mismatch thermal stress');
      }
    }

    if (railBudgetIssue && def.category === 'mcu') {
      const excessMa = Math.max(80, ercReport.estimatedCurrentMa - ercReport.maxRailCurrentMa);
      powerMw += excessMa * 2.4;
      reasons.unshift(`Rail overcurrent (+${Math.round(excessMa)} mA above ${ercReport.maxRailCurrentMa} mA limit)`);
    }

    const rThetaJa = PACKAGE_RTHETA_JA[comp.type] ?? 65;
    const rawTempC = ambientTempC + (powerMw / 1000) * rThetaJa;
    const estimatedTempC = Math.round(Math.min(148, Math.max(ambientTempC, rawTempC)) * 10) / 10;

    const heatIntensity = temperatureToHeatIntensity(estimatedTempC, ambientTempC);
    const severity = classifyThermalSeverity(estimatedTempC, hasCriticalFault);
    const heatRgb = heatIntensityToRgb(heatIntensity);
    const heatHex = rgbToHex(heatRgb);

    if (reasons.length === 0) {
      reasons.push(wireCount === 0 ? 'Unconnected · Ambient standby' : 'Operating within thermal envelope');
    }

    const metric: ThermalComponentMetrics = {
      componentId: comp.id,
      label: comp.label,
      componentType: comp.type,
      voltageV,
      currentMa: Math.round(currentMa),
      powerMw: Math.round(powerMw),
      estimatedTempC,
      ambientTempC,
      heatIntensity,
      severity,
      heatHex,
      heatRgb,
      reasons,
      hasThermalFault: hasCriticalFault,
    };

    metricsMap[comp.id] = metric;
    metricsList.push(metric);
  }

  const rankedHotspots = [...metricsList].sort((a, b) => {
    if (b.estimatedTempC !== a.estimatedTempC) return b.estimatedTempC - a.estimatedTempC;
    return b.powerMw - a.powerMw;
  });

  const totalPowerMw = metricsList.reduce((sum, m) => sum + m.powerMw, 0);
  const totalCurrentMa = metricsList.reduce((sum, m) => sum + m.currentMa, 0);
  const hottest = rankedHotspots[0] ?? null;

  return {
    ambientTempC,
    totalPowerMw: Math.round(totalPowerMw),
    totalCurrentMa: Math.round(totalCurrentMa),
    peakTempC: hottest ? hottest.estimatedTempC : ambientTempC,
    hottestComponentId: hottest ? hottest.componentId : null,
    hotspotCount: metricsList.filter((m) => m.severity !== 'nominal').length,
    criticalCount: metricsList.filter((m) => m.severity === 'critical').length,
    components: metricsMap,
    rankedHotspots,
  };
}
