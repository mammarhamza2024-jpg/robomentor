import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Cable,
  Download,
  Maximize2,
  MousePointer2,
  RotateCcw,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  DEFAULT_WIRE_COLOR_CONFIG,
  resolveConfigurableWireColor,
} from '../lib/circuit3DGenerator';
import { SimulationTickOutput } from '../lib/virtualLabEngine';
import {
  COMPONENT_DEF_MAP,
  getPlacedComponentDef,
  PlacedComponent,
  VirtualComponentDef,
  VirtualComponentType,
  VirtualLabWorkspaceState,
  VirtualPinDef,
} from '../lib/virtualLabLibrary';
import type { SelectedPinRef } from './Circuit3DViewport';

const SEVEN_SEG_MAP: Record<string, [boolean, boolean, boolean, boolean, boolean, boolean, boolean]> = {
  '0': [true, true, true, true, true, true, false],
  '1': [false, true, true, false, false, false, false],
  '2': [true, true, false, true, true, false, true],
  '3': [true, true, true, true, false, false, true],
  '4': [false, true, true, false, false, true, true],
  '5': [true, false, true, true, false, true, true],
  '6': [true, false, true, true, true, true, true],
  '7': [true, true, true, false, false, false, false],
  '8': [true, true, true, true, true, true, true],
  '9': [true, true, true, true, false, true, true],
};

function snapToGrid(val: number, grid = 16): number {
  return Math.round(val / grid) * grid;
}

function buildSmoothJumperPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  laneOffset = 0
): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (Math.abs(dx) < 20 && Math.abs(dy) < 20) {
    return `M ${x1} ${y1} L ${x2} ${y2}`;
  }
  if (Math.abs(dx) < 18 || Math.abs(dy) < 18) {
    const cx = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`;
  }
  const midX = snapToGrid((x1 + x2) / 2 + laneOffset, 4);
  const r = Math.min(12, Math.abs(midX - x1) / 2, Math.abs(x2 - midX) / 2, Math.abs(dy) / 2);
  const sx = midX >= x1 ? 1 : -1;
  const sy = dy >= 0 ? 1 : -1;
  const ex = x2 >= midX ? 1 : -1;
  return [
    `M ${x1} ${y1}`,
    `L ${midX - sx * r} ${y1}`,
    `Q ${midX} ${y1} ${midX} ${y1 + sy * r}`,
    `L ${midX} ${y2 - sy * r}`,
    `Q ${midX} ${y2} ${midX + ex * r} ${y2}`,
    `L ${x2} ${y2}`,
  ].join(' ');
}

function getPinSocketColor(pin: VirtualPinDef): string {
  switch (pin.role) {
    case 'power':
      return pin.voltage === 3.3 ? '#F97316' : '#EF4444';
    case 'gnd':
      return '#64748B';
    case 'analog':
      return '#22C55E';
    case 'i2c':
    case 'spi':
    case 'uart':
      return '#38BDF8';
    default:
      return '#F59E0B';
  }
}

/* -------------------------------------------------------------------------- */
/*  PALETTE HARDWARE THUMBNAIL SVGs (Tactile Hardware Icons)                  */
/* -------------------------------------------------------------------------- */

export const HardwareComponentThumb: React.FC<{
  type: VirtualComponentType;
  className?: string;
}> = ({ type, className = 'w-9 h-9' }) => {
  switch (type) {
    case 'led':
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <line x1="16" y1="24" x2="16" y2="36" stroke="#CBD5E1" strokeWidth="2.2" strokeLinecap="round" />
          <line x1="24" y1="24" x2="24" y2="38" stroke="#94A3B8" strokeWidth="2.2" strokeLinecap="round" />
          <path d="M12 22 V14 A8 8 0 0 1 28 14 V22 Z" fill="#EF4444" stroke="#FCA5A5" strokeWidth="1" />
          <rect x="10.5" y="21" width="19" height="3.5" rx="1.5" fill="#DC2626" />
          <ellipse cx="17" cy="12" rx="2.2" ry="3.5" fill="#FFFFFF" opacity="0.45" />
        </svg>
      );
    case 'rgb-led':
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <line x1="13" y1="24" x2="13" y2="37" stroke="#CBD5E1" strokeWidth="1.6" />
          <line x1="18" y1="24" x2="18" y2="38" stroke="#94A3B8" strokeWidth="1.6" />
          <line x1="22" y1="24" x2="22" y2="37" stroke="#CBD5E1" strokeWidth="1.6" />
          <line x1="27" y1="24" x2="27" y2="36" stroke="#94A3B8" strokeWidth="1.6" />
          <path d="M12 22 V14 A8 8 0 0 1 28 14 V22 Z" fill="#38BDF8" stroke="#E2E8F0" strokeWidth="1" />
          <circle cx="17" cy="14" r="3" fill="#EF4444" opacity="0.7" />
          <circle cx="23" cy="14" r="3" fill="#22C55E" opacity="0.7" />
          <rect x="10.5" y="21" width="19" height="3.5" rx="1.5" fill="#475569" />
        </svg>
      );
    case 'resistor-220':
    case 'resistor-10k':
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <g transform="rotate(-24 20 20)">
            <line x1="2" y1="20" x2="38" y2="20" stroke="#CBD5E1" strokeWidth="2.4" strokeLinecap="round" />
            <rect x="9" y="14.5" width="22" height="11" rx="4.5" fill="#E5C07B" stroke="#A16207" strokeWidth="1" />
            <rect x="12.5" y="14.5" width="2.5" height="11" fill="#DC2626" />
            <rect
              x="17"
              y="14.5"
              width="2.5"
              height="11"
              fill={type === 'resistor-220' ? '#DC2626' : '#0F172A'}
            />
            <rect
              x="21.5"
              y="14.5"
              width="2.5"
              height="11"
              fill={type === 'resistor-220' ? '#78350F' : '#F97316'}
            />
            <rect x="26.5" y="14.5" width="2" height="11" fill="#D97706" />
          </g>
        </svg>
      );
    case 'pushbutton':
    case 'toggle-switch':
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <line x1="7" y1="13" x2="11" y2="13" stroke="#CBD5E1" strokeWidth="2.4" strokeLinecap="round" />
          <line x1="7" y1="27" x2="11" y2="27" stroke="#CBD5E1" strokeWidth="2.4" strokeLinecap="round" />
          <line x1="29" y1="13" x2="33" y2="13" stroke="#CBD5E1" strokeWidth="2.4" strokeLinecap="round" />
          <line x1="29" y1="27" x2="33" y2="27" stroke="#CBD5E1" strokeWidth="2.4" strokeLinecap="round" />
          <rect x="10" y="10" width="20" height="20" rx="2.5" fill="#E2E8F0" stroke="#64748B" strokeWidth="1" />
          <rect x="12" y="12" width="16" height="16" rx="2" fill="#1E293B" />
          <circle cx="20" cy="20" r="5.5" fill="#0F172A" stroke="#94A3B8" strokeWidth="1" />
          <circle cx="14" cy="14" r="1.2" fill="#475569" />
          <circle cx="26" cy="14" r="1.2" fill="#475569" />
          <circle cx="14" cy="26" r="1.2" fill="#475569" />
          <circle cx="26" cy="26" r="1.2" fill="#475569" />
        </svg>
      );
    case 'potentiometer':
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <line x1="14" y1="29" x2="14" y2="36" stroke="#94A3B8" strokeWidth="2" />
          <line x1="20" y1="29" x2="20" y2="36" stroke="#94A3B8" strokeWidth="2" />
          <line x1="26" y1="29" x2="26" y2="36" stroke="#94A3B8" strokeWidth="2" />
          <circle cx="20" cy="19" r="12" fill="#1E3A8A" stroke="#93C5FD" strokeWidth="1.2" />
          <circle cx="20" cy="19" r="8.5" fill="#2563EB" stroke="#60A5FA" strokeWidth="1" />
          <line x1="20" y1="19" x2="25" y2="12.5" stroke="#F8FAFC" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'buzzer':
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <line x1="16" y1="30" x2="16" y2="36" stroke="#CBD5E1" strokeWidth="2" />
          <line x1="24" y1="30" x2="24" y2="36" stroke="#CBD5E1" strokeWidth="2" />
          <circle cx="20" cy="19" r="12" fill="#1E293B" stroke="#475569" strokeWidth="1.5" />
          <circle cx="20" cy="19" r="8" fill="#0F172A" stroke="#334155" strokeWidth="1" />
          <circle cx="20" cy="19" r="3" fill="#475569" />
          <text x="12" y="13" fontSize="6" fontWeight="bold" fill="#94A3B8">
            +
          </text>
        </svg>
      );
    case 'arduino-uno':
    case 'arduino-mega':
    case 'arduino-nano':
    case 'arduino-mini':
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <rect x="7" y="7" width="28" height="26" rx="2.5" fill="#0369A1" stroke="#38BDF8" strokeWidth="1" />
          <rect x="3" y="11" width="7" height="8" rx="1" fill="#CBD5E1" stroke="#64748B" strokeWidth="0.8" />
          <rect x="4" y="23" width="6" height="6" rx="1" fill="#0F172A" />
          <rect x="13" y="9" width="19" height="3" fill="#0F172A" />
          <rect x="13" y="28" width="19" height="3" fill="#0F172A" />
          <rect x="14" y="18" width="15" height="7" rx="1" fill="#0F172A" stroke="#475569" strokeWidth="0.6" />
          <circle cx="29" cy="15" r="1.5" fill="#22C55E" />
        </svg>
      );
    case 'esp32-devkit':
    case 'esp32-cam':
    case 'raspberry-pi':
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <rect
            x="9"
            y="6"
            width="22"
            height="28"
            rx="2.5"
            fill={type === 'raspberry-pi' ? '#15803D' : '#1E293B'}
            stroke="#475569"
            strokeWidth="1"
          />
          <rect x="13" y="10" width="14" height="12" rx="1.5" fill="#94A3B8" />
          <rect x="15" y="29" width="10" height="5" rx="1" fill="#CBD5E1" />
        </svg>
      );
    case 'breadboard':
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <rect x="4" y="9" width="32" height="22" rx="2.5" fill="#E9E7E2" stroke="#94A3B8" strokeWidth="1" />
          <line x1="6" y1="12.5" x2="34" y2="12.5" stroke="#DC2626" strokeWidth="1.2" />
          <line x1="6" y1="27.5" x2="34" y2="27.5" stroke="#2563EB" strokeWidth="1.2" />
          <rect x="6" y="19" width="28" height="2" fill="#CBD5E1" />
          <circle cx="11" cy="16" r="1" fill="#334155" />
          <circle cx="17" cy="16" r="1" fill="#334155" />
          <circle cx="23" cy="16" r="1" fill="#334155" />
          <circle cx="29" cy="16" r="1" fill="#334155" />
          <circle cx="11" cy="24" r="1" fill="#334155" />
          <circle cx="17" cy="24" r="1" fill="#334155" />
          <circle cx="23" cy="24" r="1" fill="#334155" />
          <circle cx="29" cy="24" r="1" fill="#334155" />
        </svg>
      );
    case 'ultrasonic-hcsr04':
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <rect x="4" y="11" width="32" height="16" rx="2" fill="#0369A1" stroke="#38BDF8" strokeWidth="1" />
          <circle cx="13" cy="19" r="5.5" fill="#CBD5E1" stroke="#64748B" strokeWidth="1" />
          <circle cx="13" cy="19" r="3" fill="#1E293B" />
          <circle cx="27" cy="19" r="5.5" fill="#CBD5E1" stroke="#64748B" strokeWidth="1" />
          <circle cx="27" cy="19" r="3" fill="#1E293B" />
          <line x1="15" y1="27" x2="15" y2="33" stroke="#CBD5E1" strokeWidth="1.6" />
          <line x1="18.3" y1="27" x2="18.3" y2="33" stroke="#CBD5E1" strokeWidth="1.6" />
          <line x1="21.6" y1="27" x2="21.6" y2="33" stroke="#CBD5E1" strokeWidth="1.6" />
          <line x1="25" y1="27" x2="25" y2="33" stroke="#CBD5E1" strokeWidth="1.6" />
        </svg>
      );
    case 'servo-sg90':
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <rect x="8" y="14" width="24" height="16" rx="2" fill="#0284C7" stroke="#38BDF8" strokeWidth="1" />
          <circle cx="24" cy="14" r="5" fill="#0369A1" />
          <rect x="19" y="7" width="10" height="4" rx="2" fill="#F8FAFC" />
          <circle cx="24" cy="9" r="1.5" fill="#64748B" />
        </svg>
      );
    case 'oled-ssd1306':
    case 'lcd-16x2-i2c':
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <rect
            x="5"
            y="9"
            width="30"
            height="22"
            rx="2"
            fill={type === 'lcd-16x2-i2c' ? '#15803D' : '#0369A1'}
            stroke="#475569"
            strokeWidth="1"
          />
          <rect
            x="8"
            y="13"
            width="24"
            height="14"
            rx="1.5"
            fill={type === 'lcd-16x2-i2c' ? '#14532D' : '#020617'}
          />
          <line x1="11" y1="18" x2="26" y2="18" stroke="#38BDF8" strokeWidth="1.5" strokeLinecap="round" />
          <line x1="11" y1="22" x2="21" y2="22" stroke="#22C55E" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
          <rect x="8" y="9" width="24" height="22" rx="3" fill="#1E293B" stroke="#475569" strokeWidth="1.2" />
          <rect x="14" y="14" width="12" height="12" rx="1.5" fill="#0F172A" stroke="#38BDF8" strokeWidth="1" />
          <line x1="13" y1="31" x2="13" y2="36" stroke="#CBD5E1" strokeWidth="1.8" />
          <line x1="20" y1="31" x2="20" y2="36" stroke="#CBD5E1" strokeWidth="1.8" />
          <line x1="27" y1="31" x2="27" y2="36" stroke="#CBD5E1" strokeWidth="1.8" />
        </svg>
      );
  }
};

/* -------------------------------------------------------------------------- */
/*  COMPONENT METADATA DESCRIPTIONS FOR LEFT PALETTE                          */
/* -------------------------------------------------------------------------- */

export const PALETTE_ROLE_TAGLINE: Partial<Record<VirtualComponentType, string>> = {
  led: 'Outputs light',
  'rgb-led': 'RGB light output',
  'resistor-220': 'Limits current',
  'resistor-10k': 'Pull-up / divider',
  pushbutton: 'Digital input',
  'toggle-switch': 'Latching switch',
  potentiometer: 'Analog input',
  buzzer: 'Sound output',
  'arduino-uno': '5V AVR controller',
  'arduino-nano': 'Compact AVR board',
  'arduino-mini': 'Minimal AVR module',
  'arduino-mega': '54-pin AVR board',
  'esp32-devkit': 'Wi-Fi / BLE 3.3V',
  'esp32-cam': 'Vision + Wi-Fi 3.3V',
  'raspberry-pi': 'Linux 40-pin SBC',
  breadboard: '830-pt prototype',
  'ultrasonic-hcsr04': 'Distance sonar',
  dht11: 'Temp & humidity',
  lm35: 'Analog temperature',
  ldr: 'Light photoresistor',
  'mq2-gas': 'Gas / smoke sensor',
  'moisture-sensor': 'Soil moisture ADC',
  'l298n-driver': 'Dual H-bridge motor',
  'dc-motor': 'Brushed DC actuator',
  'servo-sg90': '0–180° PWM servo',
  'stepper-28byj': 'Precision stepper',
  'lcd-16x2-i2c': 'I2C char display',
  'oled-ssd1306': '128x64 OLED I2C',
  'seven-seg': 'Numeric LED digit',
  'relay-module': 'Isolated AC/DC switch',
  'battery-pack': 'External DC supply',
  'capacitor-electrolytic': 'Power decoupling',
  'sd-card-spi': 'SPI microSD storage',
};

/* -------------------------------------------------------------------------- */
/*  INTERACTIVE REALISTIC 2D HARDWARE BENCH                                   */
/* -------------------------------------------------------------------------- */

export interface CircuitBench2DCanvasProps {
  labState: VirtualLabWorkspaceState;
  simOutput: SimulationTickOutput;
  isSimRunning: boolean;
  simTick: number;
  selectedCompId: string | null;
  selectedWireId: string | null;
  selectedPin: SelectedPinRef | null;
  wiringFrom: SelectedPinRef | null;
  faultComponentIds: Set<string>;
  faultWireIds: Set<string>;
  isExpanded?: boolean;
  isDraggingCatalogType?: VirtualComponentType | null;
  onSelectComponent: (compId: string | null) => void;
  onSelectWire: (wireId: string | null) => void;
  onSelectPin: (pin: SelectedPinRef | null) => void;
  onPinClick: (compId: string, pinId: string) => void;
  onMoveComponent: (compId: string, nextX: number, nextY: number) => void;
  onDropComponent: (type: VirtualComponentType, canvasX: number, canvasY: number) => void;
  onToggleInteractivePart?: (compId: string) => void;
  onUpdateSensorValue?: (compId: string, value: number) => void;
  onExportSvg?: () => void;
}

export const CircuitBench2DCanvas: React.FC<CircuitBench2DCanvasProps> = ({
  labState,
  simOutput,
  isSimRunning,
  simTick,
  selectedCompId,
  selectedWireId,
  selectedPin,
  wiringFrom,
  faultComponentIds,
  faultWireIds,
  isExpanded = false,
  isDraggingCatalogType = null,
  onSelectComponent,
  onSelectWire,
  onSelectPin,
  onPinClick,
  onMoveComponent,
  onDropComponent,
  onToggleInteractivePart,
  onUpdateSensorValue,
  onExportSvg,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [pointerPos, setPointerPos] = useState<{ x: number; y: number } | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const [draggingComp, setDraggingComp] = useState<{
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const [panning, setPanning] = useState<{
    startClientX: number;
    startClientY: number;
    origPanX: number;
    origPanY: number;
    moved: boolean;
  } | null>(null);

  const compMap = useMemo(
    () => new Map(labState.components.map((c) => [c.id, c])),
    [labState.components]
  );

  // Compute bounding center of circuit once or on Fit
  const baseBounds = useMemo(() => {
    if (labState.components.length === 0) {
      return { cx: 500, cy: 260, spanW: 960, spanH: 520 };
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const c of labState.components) {
      const def = getPlacedComponentDef(c);
      minX = Math.min(minX, c.x);
      minY = Math.min(minY, c.y);
      maxX = Math.max(maxX, c.x + (def?.width ?? 120));
      maxY = Math.max(maxY, c.y + (def?.height ?? 80));
    }
    const pad = 75;
    return {
      cx: (minX + maxX) / 2,
      cy: (minY + maxY) / 2,
      spanW: Math.max(760, maxX - minX + pad * 2),
      spanH: Math.max(460, maxY - minY + pad * 2),
    };
  }, [labState.components]);

  const viewBox = useMemo(() => {
    const aspect = 980 / 540;
    let vbW = baseBounds.spanW;
    let vbH = vbW / aspect;
    if (vbH < baseBounds.spanH) {
      vbH = baseBounds.spanH;
      vbW = vbH * aspect;
    }
    vbW /= zoom;
    vbH /= zoom;
    const vbX = baseBounds.cx + pan.x - vbW / 2;
    const vbY = baseBounds.cy + pan.y - vbH / 2;
    return `${vbX.toFixed(1)} ${vbY.toFixed(1)} ${vbW.toFixed(1)} ${vbH.toFixed(1)}`;
  }, [baseBounds, zoom, pan]);

  const toCanvasCoords = useCallback(
    (clientX: number, clientY: number) => {
      const svg = svgRef.current;
      if (!svg) return { x: 240, y: 180 };
      const ctm = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
      if (ctm && typeof DOMPoint !== 'undefined') {
        const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
        return { x: pt.x, y: pt.y };
      }
      const rect = svg.getBoundingClientRect();
      return {
        x: ((clientX - rect.left) / Math.max(1, rect.width)) * 980,
        y: ((clientY - rect.top) / Math.max(1, rect.height)) * 540,
      };
    },
    []
  );

  const handleFitView = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  return (
    <div
      className={`relative w-full bg-[#070B11] select-none overflow-hidden ${
        isExpanded ? 'h-[70vh] min-h-[520px]' : 'h-[500px] lg:h-[580px]'
      }`}
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDragOver) setIsDragOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) {
          setIsDragOver(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        const rawType = (e.dataTransfer.getData('application/benchforge-component') ||
          e.dataTransfer.getData('text/plain') ||
          isDraggingCatalogType ||
          '') as VirtualComponentType;
        if (!rawType || !COMPONENT_DEF_MAP[rawType]) return;
        const pos = toCanvasCoords(e.clientX, e.clientY);
        onDropComponent(rawType, pos.x, pos.y);
      }}
    >
      {/* Drag-and-Drop Overlay Cue */}
      {(isDraggingCatalogType || isDragOver) && (
        <div
          className={`pointer-events-none absolute inset-3 z-20 rounded-xl border-2 border-dashed flex items-end justify-center p-4 transition-colors ${
            isDragOver ? 'border-[#38BDF8] bg-[#087EBA]/15' : 'border-[#38BDF8]/40 bg-transparent'
          }`}
        >
          <div className="px-3 py-1.5 rounded-lg bg-[#0F172A]/95 border border-[#38BDF8]/40 text-xs font-medium text-slate-100 shadow-lg">
            {isDraggingCatalogType && COMPONENT_DEF_MAP[isDraggingCatalogType]
              ? `Drop ${COMPONENT_DEF_MAP[isDraggingCatalogType].shortLabel} onto workbench`
              : 'Drop component onto workbench'}
          </div>
        </div>
      )}

      {/* Top-Left Workbench Interaction Mode Strip */}
      <div className="absolute top-3 left-3 z-10 flex items-center gap-1 p-1 rounded-lg bg-[#0F1622]/95 border border-[#1E293B] text-[11px] font-medium shadow-md">
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${
            wiringFrom
              ? 'text-slate-400'
              : 'bg-[#087EBA]/20 text-[#38BDF8] border border-[#38BDF8]/30'
          }`}
        >
          <MousePointer2 className="w-3 h-3" />
          <span>Drag &amp; Move</span>
        </span>
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded ${
            wiringFrom ? 'bg-[#087EBA] text-white' : 'text-slate-400'
          }`}
        >
          <Cable className="w-3 h-3" />
          <span>{wiringFrom ? 'Select Target Pin' : 'Click Pin to Wire'}</span>
        </span>
      </div>

      {/* Top-Right Export SVG Button */}
      {onExportSvg && (
        <button
          type="button"
          onClick={onExportSvg}
          className="absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0F1622]/95 hover:bg-[#172133] border border-[#1E293B] text-[11px] font-medium text-slate-200 shadow-md transition-colors whitespace-nowrap"
          title="Export SVG diagram"
        >
          <Download className="w-3.5 h-3.5 text-[#38BDF8]" />
          <span>Export SVG</span>
        </button>
      )}

      {/* Bottom-Left Hardware Counter */}
      <div className="absolute bottom-3 left-3 z-10 px-2.5 py-1 rounded-lg bg-[#0F1622]/95 border border-[#1E293B] text-[11px] font-mono tabular-nums text-slate-300 shadow-md">
        {labState.components.length} parts · {labState.wires.length} wires
      </div>

      {/* Bottom-Right Zoom & Fit Controls */}
      <div className="absolute bottom-3 right-3 z-10 flex items-center gap-0.5 p-1 rounded-lg bg-[#0F1622]/95 border border-[#1E293B] text-[11px] font-mono tabular-nums text-slate-200 shadow-md">
        <button
          type="button"
          onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.15).toFixed(2))))}
          className="p-1 text-slate-300 hover:text-white hover:bg-[#1E293B] rounded"
          aria-label="Zoom out bench"
          title="Zoom Out"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <span className="px-1.5 text-slate-300 min-w-[42px] text-center">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => setZoom((z) => Math.min(2.1, Number((z + 0.15).toFixed(2))))}
          className="p-1 text-slate-300 hover:text-white hover:bg-[#1E293B] rounded"
          aria-label="Zoom in bench"
          title="Zoom In"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={handleFitView}
          className="inline-flex items-center gap-1 px-2 py-1 ml-0.5 text-slate-200 hover:text-[#38BDF8] hover:bg-[#1E293B] rounded"
          aria-label="Fit circuit in bench"
          title="Fit Circuit"
        >
          <Maximize2 className="w-3 h-3" />
          <span>Fit</span>
        </button>
      </div>

      {/* Main Photorealistic Dot-Grid Hardware SVG Canvas */}
      <svg
        ref={svgRef}
        viewBox={viewBox}
        className={`w-full h-full ${panning ? 'cursor-grabbing' : 'cursor-default'}`}
        data-testid="cd-2d-schematic-svg"
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.1 : -0.1;
          setZoom((z) => Math.max(0.55, Math.min(2.1, Number((z + delta).toFixed(2)))));
        }}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          setPanning({
            startClientX: e.clientX,
            startClientY: e.clientY,
            origPanX: pan.x,
            origPanY: pan.y,
            moved: false,
          });
        }}
        onMouseMove={(e) => {
          const pos = toCanvasCoords(e.clientX, e.clientY);
          if (draggingComp) {
            const dragged = compMap.get(draggingComp.id);
            const def = dragged ? getPlacedComponentDef(dragged) : undefined;
            const nextX = snapToGrid(pos.x - draggingComp.offsetX, 12);
            const nextY = snapToGrid(pos.y - draggingComp.offsetY, 12);
            if (def) {
              onMoveComponent(draggingComp.id, nextX, nextY);
            }
          } else if (panning) {
            const dx = e.clientX - panning.startClientX;
            const dy = e.clientY - panning.startClientY;
            if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
              const svg = svgRef.current;
              const rect = svg?.getBoundingClientRect();
              const scale = rect ? baseBounds.spanW / Math.max(1, rect.width) / zoom : 1;
              setPan({
                x: panning.origPanX - dx * scale,
                y: panning.origPanY - dy * scale,
              });
              setPanning((p) => (p ? { ...p, moved: true } : null));
            }
          } else if (wiringFrom) {
            setPointerPos(pos);
          }
        }}
        onMouseUp={() => {
          if (draggingComp) setDraggingComp(null);
          if (panning) {
            if (!panning.moved && !wiringFrom) {
              onSelectComponent(null);
              onSelectWire(null);
              onSelectPin(null);
            }
            setPanning(null);
          }
        }}
        onMouseLeave={() => {
          setDraggingComp(null);
          setPanning(null);
        }}
      >
        <defs>
          <pattern id="bench-dot-grid" width="20" height="20" patternUnits="userSpaceOnUse">
            <circle cx="10" cy="10" r="1" fill="rgba(148, 163, 184, 0.16)" />
          </pattern>
          <pattern id="bench-bb-holes" width="10" height="10" patternUnits="userSpaceOnUse">
            <rect x="3" y="3" width="3.2" height="3.2" rx="0.6" fill="#1E293B" opacity="0.78" />
          </pattern>
          <radialGradient id="bench-ambient-glow" cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="#132033" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#070B11" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="bench-led-bloom" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#EF4444" stopOpacity="0.85" />
            <stop offset="45%" stopColor="#EF4444" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#EF4444" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Deep Obsidian Studio Mat */}
        <rect x="-1800" y="-1200" width="4800" height="3600" fill="#070B11" />
        <rect x="-1800" y="-1200" width="4800" height="3600" fill="url(#bench-dot-grid)" />
        <ellipse cx={baseBounds.cx} cy={baseBounds.cy} rx={520} ry={340} fill="url(#bench-ambient-glow)" />

        {/* Empty State Guide */}
        {labState.components.length === 0 && (
          <g transform="translate(320, 220)" pointerEvents="none">
            <rect x="0" y="0" width="340" height="96" rx="10" fill="#0F1622" stroke="#1E293B" strokeDasharray="5 4" />
            <text x="170" y="42" textAnchor="middle" fontSize="13" fontWeight="600" fill="#E2E8F0">
              Drag components here or click AI Build
            </text>
            <text x="170" y="64" textAnchor="middle" fontSize="11" fill="#64748B">
              Start with an Arduino UNO, Breadboard, LED, and 220Ω Resistor
            </text>
          </g>
        )}

        {/* Placed Hardware Components (Breadboard & MCUs first, small parts on top) */}
        {[...labState.components]
          .sort((a, b) => {
            const rank = (c: PlacedComponent) =>
              c.type === 'breadboard' ? 0 : getPlacedComponentDef(c).category === 'mcu' ? 1 : 2;
            return rank(a) - rank(b);
          })
          .map((comp) => {
            const def: VirtualComponentDef = getPlacedComponentDef(comp);
            const isSel = selectedCompId === comp.id;
            const hasFault = faultComponentIds.has(comp.id);
            const rt = simOutput.componentStates[comp.id];
            const isMcu = def.category === 'mcu';
            const isArduino =
              comp.type === 'arduino-uno' ||
              comp.type === 'arduino-mega' ||
              comp.type === 'arduino-nano' ||
              comp.type === 'arduino-mini';
            const isBreadboard = comp.type === 'breadboard';

            return (
              <g
                key={comp.id}
                transform={`translate(${comp.x}, ${comp.y})`}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  const pos = toCanvasCoords(e.clientX, e.clientY);
                  onSelectComponent(comp.id);
                  onSelectWire(null);
                  setDraggingComp({
                    id: comp.id,
                    offsetX: pos.x - comp.x,
                    offsetY: pos.y - comp.y,
                  });
                }}
                className="cursor-move"
              >
                {/* Drop Shadow */}
                <rect
                  x={4}
                  y={7}
                  width={def.width}
                  height={def.height}
                  rx={isArduino ? 7 : isBreadboard ? 8 : 7}
                  fill="#020617"
                  opacity={0.72}
                />

                {/* Component-Specific Photorealistic Hardware Body */}
                {isArduino ? (
                  <>
                    {/* True Arduino Teal-Blue PCB */}
                    <rect
                      width={def.width}
                      height={def.height}
                      rx={7}
                      fill="#0B4F71"
                      stroke={hasFault ? '#EF4444' : isSel ? '#38BDF8' : '#1E88B8'}
                      strokeWidth={isSel || hasFault ? 2.4 : 1.5}
                    />
                    {/* Subtle Inner PCB Routing Frame */}
                    <rect
                      x={5}
                      y={5}
                      width={def.width - 10}
                      height={def.height - 10}
                      rx={4}
                      fill="none"
                      stroke="#38BDF8"
                      strokeOpacity={0.14}
                    />
                    {/* Mounting Holes */}
                    {[
                      [12, 12],
                      [def.width - 14, 12],
                      [12, def.height - 12],
                      [def.width - 14, def.height - 12],
                    ].map(([hx, hy], idx) => (
                      <circle key={idx} cx={hx} cy={hy} r={4} fill="#070B11" stroke="#D97706" strokeWidth={1.4} />
                    ))}

                    {/* Silver Metallic USB-B Connector */}
                    <rect x={-12} y={24} width={30} height={38} rx={2.5} fill="#94A3B8" stroke="#475569" strokeWidth={1.2} />
                    <rect x={-9} y={30} width={16} height={26} rx={1.5} fill="#64748B" />
                    {/* Black DC Barrel Jack */}
                    <rect x={-9} y={def.height - 62} width={28} height={32} rx={3} fill="#0F172A" stroke="#334155" strokeWidth={1.2} />
                    <circle cx={4} cy={def.height - 46} r={5} fill="#020617" stroke="#475569" strokeWidth={1} />

                    {/* Red Tactile RESET Button */}
                    <rect x={22} y={10} width={16} height={14} rx={2} fill="#CBD5E1" stroke="#475569" strokeWidth={1} />
                    <circle cx={30} cy={17} r={4.5} fill="#DC2626" stroke="#991B1B" strokeWidth={0.8} />

                    {/* Black Female Header Strips (Left Power/Analog & Right Digital) */}
                    <rect x={2} y={26} width={13} height={116} rx={1.5} fill="#090D14" stroke="#334155" strokeWidth={0.8} />
                    <rect x={2} y={160} width={13} height={116} rx={1.5} fill="#090D14" stroke="#334155" strokeWidth={0.8} />
                    <rect x={def.width - 15} y={16} width={13} height={268} rx={1.5} fill="#090D14" stroke="#334155" strokeWidth={0.8} />

                    {/* UNO / Board Silkscreen Oval */}
                    <rect
                      x={def.width / 2 - 26}
                      y={38}
                      width={52}
                      height={22}
                      rx={11}
                      fill="none"
                      stroke="#E2E8F0"
                      strokeWidth={1.5}
                    />
                    <text
                      x={def.width / 2}
                      y={53}
                      textAnchor="middle"
                      fontSize="11"
                      fontFamily="ui-sans-serif, sans-serif"
                      fontWeight="700"
                      fill="#F8FAFC"
                    >
                      {comp.type === 'arduino-mega'
                        ? 'MEGA'
                        : comp.type === 'arduino-nano'
                        ? 'NANO'
                        : 'UNO'}
                    </text>

                    {/* Silkscreen Bank Labels */}
                    <text x={def.width - 22} y={24} textAnchor="end" fontSize="7.5" fontFamily="monospace" fill="#BAE6FD">
                      DIGITAL (PWM~)
                    </text>
                    <text x={20} y={84} fontSize="7.5" fontFamily="monospace" fill="#BAE6FD">
                      POWER
                    </text>
                    <text x={20} y={214} fontSize="7.5" fontFamily="monospace" fill="#BAE6FD">
                      ANALOG IN
                    </text>

                    {/* ATmega DIP-28 / TQFP IC with Pin Legs */}
                    <g transform={`translate(${def.width / 2 - 22}, ${Math.max(88, def.height / 2 - 36)})`}>
                      {Array.from({ length: 8 }).map((_, legIdx) => (
                        <React.Fragment key={legIdx}>
                          <rect x={-4} y={6 + legIdx * 10} width={4} height={4} fill="#CBD5E1" />
                          <rect x={44} y={6 + legIdx * 10} width={4} height={4} fill="#CBD5E1" />
                        </React.Fragment>
                      ))}
                      <rect width={44} height={90} rx={3} fill="#0F172A" stroke="#334155" strokeWidth={1.2} />
                      <path d="M 16 0 A 6 6 0 0 0 28 0" fill="#1E293B" />
                      <text
                        x={22}
                        y={48}
                        textAnchor="middle"
                        fontSize="7.5"
                        fontFamily="monospace"
                        fontWeight="600"
                        fill="#94A3B8"
                        transform="rotate(-90 22 48)"
                      >
                        {comp.type === 'arduino-mega' ? 'ATMEGA2560' : 'ATMEGA328P'}
                      </text>
                    </g>

                    {/* SMD TX / RX / ON Power LEDs */}
                    <circle
                      cx={def.width - 36}
                      cy={74}
                      r={3.5}
                      fill={isSimRunning ? '#22C55E' : '#14532D'}
                      stroke="#86EFAC"
                      strokeOpacity={isSimRunning ? 0.9 : 0.2}
                    />
                    <text x={def.width - 44} y={77} textAnchor="end" fontSize="7.5" fontFamily="monospace" fill="#E2E8F0">
                      ON
                    </text>
                    <circle
                      cx={def.width - 36}
                      cy={90}
                      r={3}
                      fill={isSimRunning && simTick % 2 === 0 ? '#F59E0B' : '#334155'}
                    />
                    <text x={def.width - 44} y={93} textAnchor="end" fontSize="7" fontFamily="monospace" fill="#94A3B8">
                      TX
                    </text>
                  </>
                ) : isBreadboard ? (
                  <>
                    {/* Ivory 830-Point Breadboard Body */}
                    <rect
                      width={def.width}
                      height={def.height}
                      rx={8}
                      fill="#ECE9E2"
                      stroke={hasFault ? '#EF4444' : isSel ? '#38BDF8' : '#CBD5E1'}
                      strokeWidth={isSel || hasFault ? 2.4 : 1.5}
                    />
                    {/* Top Power Rail (+ Red / - Blue) */}
                    <line x1={18} y1={14} x2={def.width - 18} y2={14} stroke="#DC2626" strokeWidth={2} />
                    <line x1={18} y1={28} x2={def.width - 18} y2={28} stroke="#2563EB" strokeWidth={2} />
                    <text x={9} y={17} fontSize="10" fontWeight="bold" fill="#DC2626">+</text>
                    <text x={10} y={31} fontSize="11" fontWeight="bold" fill="#2563EB">-</text>

                    {/* Top & Bottom Tie-Point Hole Matrices */}
                    <rect
                      x={20}
                      y={36}
                      width={def.width - 40}
                      height={Math.max(30, (def.height - 92) / 2)}
                      fill="url(#bench-bb-holes)"
                    />
                    {/* Center IC Ravine Channel */}
                    <rect
                      x={16}
                      y={def.height / 2 - 6}
                      width={def.width - 32}
                      height={12}
                      rx={2}
                      fill="#DBD6CA"
                      stroke="#C5BEB0"
                      strokeWidth={0.8}
                    />
                    <rect
                      x={20}
                      y={def.height / 2 + 10}
                      width={def.width - 40}
                      height={Math.max(30, (def.height - 92) / 2)}
                      fill="url(#bench-bb-holes)"
                    />

                    {/* Bottom Power Rail */}
                    <line x1={18} y1={def.height - 28} x2={def.width - 18} y2={def.height - 28} stroke="#DC2626" strokeWidth={2} />
                    <line x1={18} y1={def.height - 14} x2={def.width - 18} y2={def.height - 14} stroke="#2563EB" strokeWidth={2} />
                    <text x={9} y={def.height - 25} fontSize="10" fontWeight="bold" fill="#DC2626">+</text>
                    <text x={10} y={def.height - 11} fontSize="11" fontWeight="bold" fill="#2563EB">-</text>

                    {/* Column Numbers 1, 5, 10, 15, 20, 25 */}
                    {[1, 5, 10, 15, 20, 25].map((num, idx) => (
                      <text
                        key={num}
                        x={24 + idx * ((def.width - 56) / 5)}
                        y={def.height / 2 + 3}
                        fontSize="7.5"
                        fontFamily="monospace"
                        fontWeight="700"
                        fill="#64748B"
                      >
                        {num}
                      </text>
                    ))}
                  </>
                ) : (
                  /* Realistic PCB / Module Card for Sensors, Drivers, Passives */
                  <rect
                    width={def.width}
                    height={def.height}
                    rx={7}
                    fill={
                      isMcu
                        ? '#111827'
                        : comp.type === 'ultrasonic-hcsr04' || comp.type === 'servo-sg90'
                        ? '#0C3D5E'
                        : '#111927'
                    }
                    stroke={hasFault ? '#EF4444' : isSel ? '#38BDF8' : '#263348'}
                    strokeWidth={isSel || hasFault ? 2.4 : 1.4}
                  />
                )}

                {/* Component Header Silkscreen Label (non-breadboard) */}
                {!isBreadboard && (
                  <text
                    x={isArduino ? 52 : 10}
                    y={isArduino ? 22 : 16}
                    fontSize="10"
                    fontFamily="monospace"
                    fontWeight="700"
                    fill="#F1F5F9"
                  >
                    {comp.label}
                  </text>
                )}

                {/* Fault Pill Notice */}
                {hasFault && (
                  <g transform={`translate(${def.width - 50}, 6)`}>
                    <rect width="42" height="14" rx="3" fill="#450A0A" stroke="#EF4444" strokeWidth="1" />
                    <text x="6" y="10" fontSize="8.5" fontFamily="monospace" fontWeight="700" fill="#FCA5A5">
                      FAULT
                    </text>
                  </g>
                )}

                {/* ESP32 / Raspberry Pi SoC Artwork */}
                {isMcu && !isArduino && (
                  <g>
                    <rect
                      x={def.width / 2 - 26}
                      y={38}
                      width={52}
                      height={54}
                      rx={4}
                      fill={comp.type === 'raspberry-pi' ? '#14532D' : '#94A3B8'}
                      stroke="#475569"
                    />
                    <text
                      x={def.width / 2}
                      y={68}
                      textAnchor="middle"
                      fontSize="8.5"
                      fontFamily="monospace"
                      fontWeight="700"
                      fill={comp.type === 'raspberry-pi' ? '#F8FAFC' : '#0F172A'}
                    >
                      {def.operatingVoltage}V SoC
                    </text>
                    <circle
                      cx={def.width / 2 - 14}
                      cy={def.height - 20}
                      r={3.5}
                      fill={isSimRunning ? '#22C55E' : '#475569'}
                    />
                    <text
                      x={def.width / 2 + 4}
                      y={def.height - 17}
                      textAnchor="middle"
                      fontSize="8"
                      fontFamily="monospace"
                      fill="#94A3B8"
                    >
                      {isSimRunning ? 'PWR ON' : 'READY'}
                    </text>
                  </g>
                )}

                {/* Glossy Realistic LED */}
                {comp.type === 'led' && (
                  <g transform={`translate(${def.width / 2}, 48)`}>
                    {rt && rt.ledBrightness > 0.05 && (
                      <circle r={30} fill="url(#bench-led-bloom)" opacity={rt.ledBrightness} />
                    )}
                    <line x1="-6" y1="8" x2="-6" y2="20" stroke="#CBD5E1" strokeWidth="2.2" />
                    <line x1="6" y1="8" x2="6" y2="22" stroke="#94A3B8" strokeWidth="2.2" />
                    <path
                      d="M -11 6 V -4 A 11 11 0 0 1 11 -4 V 6 Z"
                      fill={rt && rt.ledBrightness > 0.05 ? comp.color || '#EF4444' : '#7F1D1D'}
                      stroke={comp.color || '#F87171'}
                      strokeWidth="1.3"
                    />
                    <rect x="-13" y="5" width="26" height="4" rx="2" fill={comp.color || '#DC2626'} />
                    <ellipse cx="-4" cy="-6" rx="2.5" ry="4" fill="#FFFFFF" opacity="0.45" />
                  </g>
                )}

                {/* RGB LED */}
                {comp.type === 'rgb-led' && (
                  <g transform={`translate(${def.width / 2 + 6}, 50)`}>
                    {rt && rt.ledBrightness > 0.05 && (
                      <circle
                        r={26}
                        fill={`rgb(${rt.rgb[0]}, ${rt.rgb[1]}, ${rt.rgb[2]})`}
                        opacity={0.35 * rt.ledBrightness}
                      />
                    )}
                    <circle
                      r={14}
                      fill={
                        rt && rt.ledBrightness > 0.05
                          ? `rgb(${rt.rgb[0]}, ${rt.rgb[1]}, ${rt.rgb[2]})`
                          : '#334155'
                      }
                      stroke="#94A3B8"
                      strokeWidth="1.5"
                    />
                    <circle cx="-4" cy="-5" r="3" fill="#FFFFFF" opacity="0.4" />
                  </g>
                )}

                {/* Color-Banded Resistor */}
                {(comp.type === 'resistor-220' || comp.type === 'resistor-10k') && (
                  <g transform="translate(18, 22)">
                    <line x1="-10" y1="8" x2="66" y2="8" stroke="#CBD5E1" strokeWidth="2.6" />
                    <rect width="56" height="16" rx="5" fill="#E5C07B" stroke="#A16207" strokeWidth="1" />
                    <rect x="9" y="0" width="5" height="16" fill="#DC2626" />
                    <rect
                      x="19"
                      y="0"
                      width="5"
                      height="16"
                      fill={comp.type === 'resistor-220' ? '#DC2626' : '#0F172A'}
                    />
                    <rect
                      x="29"
                      y="0"
                      width="5"
                      height="16"
                      fill={comp.type === 'resistor-220' ? '#78350F' : '#F97316'}
                    />
                    <rect x="43" y="0" width="4" height="16" fill="#D97706" />
                  </g>
                )}

                {/* Clickable Tactile Pushbutton */}
                {(comp.type === 'pushbutton' || comp.type === 'toggle-switch') && (
                  <g
                    transform="translate(26, 26)"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleInteractivePart?.(comp.id);
                    }}
                    className="cursor-pointer"
                  >
                    <rect x="0" y="0" width="52" height="34" rx="5" fill="#E2E8F0" stroke="#64748B" strokeWidth="1" />
                    <rect x="4" y="4" width="44" height="26" rx="3" fill="#1E293B" />
                    <circle
                      cx="26"
                      cy="17"
                      r="10"
                      fill={comp.pressed ? '#087EBA' : '#0F172A'}
                      stroke={comp.pressed ? '#38BDF8' : '#64748B'}
                      strokeWidth="1.5"
                    />
                    <text
                      x="26"
                      y="20"
                      textAnchor="middle"
                      fontSize="7.5"
                      fontFamily="monospace"
                      fontWeight="700"
                      fill="#F8FAFC"
                    >
                      {comp.pressed ? 'ON' : 'BTN'}
                    </text>
                  </g>
                )}

                {/* Rotary Potentiometer with Interactive Knob */}
                {comp.type === 'potentiometer' && (() => {
                  const val = comp.sensorValue ?? def.hasSlider?.defaultValue ?? 512;
                  const maxVal = def.hasSlider?.max ?? 1023;
                  const angleDeg = -135 + (val / Math.max(1, maxVal)) * 270;
                  return (
                    <g transform={`translate(${def.width / 2 + 8}, ${def.height / 2 + 4})`}>
                      <circle cx="0" cy="0" r="20" fill="#1E3A8A" stroke="#60A5FA" strokeWidth="1.5" />
                      <circle cx="0" cy="0" r="14" fill="#2563EB" stroke="#93C5FD" strokeWidth="1" />
                      <g transform={`rotate(${angleDeg})`}>
                        <line x1="0" y1="0" x2="0" y2="-13" stroke="#FFFFFF" strokeWidth="2.6" strokeLinecap="round" />
                      </g>
                      <text x="0" y="30" textAnchor="middle" fontSize="9.5" fontFamily="monospace" fontWeight="700" fill="#38BDF8">
                        {val}
                      </text>
                      {onUpdateSensorValue && (
                        <>
                          <g
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateSensorValue(comp.id, Math.max(0, val - 100));
                            }}
                            className="cursor-pointer"
                          >
                            <rect x="-32" y="-8" width="12" height="16" rx="3" fill="#1E293B" stroke="#334155" />
                            <text x="-26" y="3" textAnchor="middle" fontSize="10" fill="#CBD5E1">-</text>
                          </g>
                          <g
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateSensorValue(comp.id, Math.min(maxVal, val + 100));
                            }}
                            className="cursor-pointer"
                          >
                            <rect x="20" y="-8" width="12" height="16" rx="3" fill="#1E293B" stroke="#334155" />
                            <text x="26" y="3" textAnchor="middle" fontSize="10" fill="#CBD5E1">+</text>
                          </g>
                        </>
                      )}
                    </g>
                  );
                })()}

                {/* Ultrasonic HC-SR04 Twin Transducers */}
                {comp.type === 'ultrasonic-hcsr04' && (
                  <g transform="translate(36, 30)">
                    <circle cx="24" cy="24" r="17" fill="#CBD5E1" stroke="#64748B" strokeWidth="1.5" />
                    <circle cx="24" cy="24" r="10" fill="#0F172A" />
                    <circle cx="72" cy="24" r="17" fill="#CBD5E1" stroke="#64748B" strokeWidth="1.5" />
                    <circle cx="72" cy="24" r="10" fill="#0F172A" />
                    <text x="48" y="56" textAnchor="middle" fontSize="10" fontFamily="monospace" fontWeight="700" fill="#38BDF8">
                      {comp.sensorValue ?? 65} cm
                    </text>
                  </g>
                )}

                {/* Other Analog / Environmental Sensors */}
                {(comp.type === 'dht11' ||
                  comp.type === 'lm35' ||
                  comp.type === 'ldr' ||
                  comp.type === 'mq2-gas' ||
                  comp.type === 'moisture-sensor') && (
                  <text
                    x={def.width / 2 + 12}
                    y={def.height / 2 + 10}
                    textAnchor="middle"
                    fontSize="11"
                    fontFamily="monospace"
                    fontWeight="700"
                    fill="#38BDF8"
                  >
                    {comp.sensorValue ?? def.hasSlider?.defaultValue} {def.hasSlider?.unit}
                  </text>
                )}

                {/* DC Motor */}
                {comp.type === 'dc-motor' && (
                  <g transform="translate(76, 44)">
                    <circle cx="0" cy="0" r="22" fill="#1E293B" stroke="#64748B" strokeWidth="1.5" />
                    <g
                      transform={`rotate(${
                        rt?.motorDirection === 'FWD'
                          ? (simTick * 42) % 360
                          : rt?.motorDirection === 'REV'
                          ? (-simTick * 42) % 360
                          : 0
                      })`}
                    >
                      <line x1="-14" y1="0" x2="14" y2="0" stroke="#38BDF8" strokeWidth="3" />
                      <line x1="0" y1="-14" x2="0" y2="14" stroke="#38BDF8" strokeWidth="3" />
                    </g>
                    <text x="0" y="32" textAnchor="middle" fontSize="9" fontFamily="monospace" fontWeight="700" fill="#E2E8F0">
                      {rt?.motorDirection || 'STOP'} {rt?.motorSpeedPct ? `${rt.motorSpeedPct}%` : ''}
                    </text>
                  </g>
                )}

                {/* Servo SG90 */}
                {comp.type === 'servo-sg90' && (
                  <g transform="translate(84, 48)">
                    <circle cx="0" cy="0" r="18" fill="#0F172A" stroke="#38BDF8" strokeWidth="1.5" />
                    <g transform={`rotate(${(rt?.servoAngle ?? 90) - 90})`}>
                      <rect x="-3" y="-22" width="6" height="24" rx="3" fill="#F8FAFC" />
                    </g>
                    <circle cx="0" cy="0" r="4" fill="#38BDF8" />
                    <text x="0" y="30" textAnchor="middle" fontSize="9" fontFamily="monospace" fontWeight="700" fill="#38BDF8">
                      {rt?.servoAngle ?? 90}°
                    </text>
                  </g>
                )}

                {/* Stepper */}
                {comp.type === 'stepper-28byj' && (
                  <g transform="translate(86, 52)">
                    <circle cx="0" cy="0" r="20" fill="#1E293B" stroke="#64748B" strokeWidth="1.5" />
                    <g transform={`rotate(${rt?.stepperAngle ?? 0})`}>
                      <line x1="0" y1="0" x2="0" y2="-16" stroke="#10B981" strokeWidth="3" />
                    </g>
                    <text x="0" y="32" textAnchor="middle" fontSize="9" fontFamily="monospace" fill="#E2E8F0">
                      STEP {rt?.stepperAngle ?? 0}°
                    </text>
                  </g>
                )}

                {/* OLED / 16x2 LCD */}
                {(comp.type === 'lcd-16x2-i2c' || comp.type === 'oled-ssd1306') && (
                  <g transform="translate(40, 28)">
                    <rect
                      width={def.width - 50}
                      height={56}
                      rx={4}
                      fill={comp.type === 'lcd-16x2-i2c' ? '#14532D' : '#020617'}
                      stroke="#334155"
                    />
                    <text
                      x="8"
                      y="22"
                      fontSize="10"
                      fontFamily="monospace"
                      fontWeight="600"
                      fill={comp.type === 'lcd-16x2-i2c' ? '#BBF7D0' : '#38BDF8'}
                    >
                      {(rt?.displayLines[0] || 'READY').slice(0, 16)}
                    </text>
                    <text
                      x="8"
                      y="42"
                      fontSize="10"
                      fontFamily="monospace"
                      fill={comp.type === 'lcd-16x2-i2c' ? '#86EFAC' : '#7DD3FC'}
                    >
                      {(rt?.displayLines[1] || 'I2C 0x27/0x3C').slice(0, 16)}
                    </text>
                  </g>
                )}

                {/* 7-Segment LED */}
                {comp.type === 'seven-seg' && (() => {
                  const segs = SEVEN_SEG_MAP[rt?.sevenSegChar || '0'] || SEVEN_SEG_MAP['0'];
                  const onCol = '#EF4444';
                  const offCol = '#1E293B';
                  return (
                    <g transform="translate(52, 28)">
                      <rect width="46" height="68" rx="4" fill="#090D16" />
                      <rect x="13" y="8" width="20" height="4" rx="2" fill={segs[0] ? onCol : offCol} />
                      <rect x="33" y="12" width="4" height="20" rx="2" fill={segs[1] ? onCol : offCol} />
                      <rect x="33" y="36" width="4" height="20" rx="2" fill={segs[2] ? onCol : offCol} />
                      <rect x="13" y="56" width="20" height="4" rx="2" fill={segs[3] ? onCol : offCol} />
                      <rect x="9" y="36" width="4" height="20" rx="2" fill={segs[4] ? onCol : offCol} />
                      <rect x="9" y="12" width="4" height="20" rx="2" fill={segs[5] ? onCol : offCol} />
                      <rect x="13" y="32" width="20" height="4" rx="2" fill={segs[6] ? onCol : offCol} />
                    </g>
                  );
                })()}

                {/* Piezo Buzzer */}
                {comp.type === 'buzzer' && (
                  <g transform="translate(64, 42)">
                    <circle cx="0" cy="0" r="18" fill="#0F172A" stroke="#475569" strokeWidth="1.5" />
                    <circle cx="0" cy="0" r="12" fill="#1E293B" stroke="#334155" />
                    <circle cx="0" cy="0" r="4.5" fill={rt?.buzzerActive ? '#F59E0B' : '#64748B'} />
                    {rt?.buzzerActive && (
                      <>
                        <circle cx="0" cy="0" r="23" fill="none" stroke="#F59E0B" strokeWidth="1.5" strokeDasharray="4 3" />
                        <circle cx="0" cy="0" r="28" fill="none" stroke="#F59E0B" strokeOpacity="0.45" strokeWidth="1" strokeDasharray="3 4" />
                      </>
                    )}
                  </g>
                )}

                {/* Relay Module */}
                {comp.type === 'relay-module' && (
                  <g transform="translate(46, 30)">
                    <rect width="64" height="36" rx="4" fill={rt?.relayClosed ? '#087EBA' : '#1E293B'} stroke="#475569" />
                    <text x="32" y="22" textAnchor="middle" fontSize="10" fontFamily="monospace" fontWeight="700" fill="#F8FAFC">
                      {rt?.relayClosed ? 'CLOSED' : 'OPEN'}
                    </text>
                  </g>
                )}

                {/* Battery Pack */}
                {comp.type === 'battery-pack' && (
                  <g transform="translate(18, 28)">
                    <rect width="84" height="44" rx="4" fill="#0F172A" stroke="#334155" />
                    <rect x="6" y="6" width="72" height="14" rx="3" fill="#087EBA" />
                    <rect x="6" y="24" width="72" height="14" rx="3" fill="#087EBA" />
                  </g>
                )}

                {/* Electrolytic Capacitor */}
                {comp.type === 'capacitor-electrolytic' && (
                  <g transform="translate(34, 20)">
                    <circle cx="14" cy="18" r="13" fill="#1E3A8A" stroke="#CBD5E1" strokeWidth="1.5" />
                    <text x="14" y="21" textAnchor="middle" fontSize="8" fontFamily="monospace" fontWeight="700" fill="#F8FAFC">
                      100µF
                    </text>
                  </g>
                )}

                {/* Clickable Component Pin Sockets */}
                {def.pins.map((pin) => {
                  const isOrigin =
                    wiringFrom?.componentId === comp.id && wiringFrom?.pinId === pin.id;
                  const isPinSelected =
                    selectedPin?.componentId === comp.id && selectedPin?.pinId === pin.id;
                  const pinFill = getPinSocketColor(pin);
                  const labelX =
                    pin.side === 'left' ? pin.x + 10 : pin.side === 'right' ? pin.x - 10 : pin.x;
                  const labelY =
                    pin.side === 'bottom' ? pin.y - 10 : pin.side === 'top' ? pin.y + 13 : pin.y + 3;
                  const anchor =
                    pin.side === 'left' ? 'start' : pin.side === 'right' ? 'end' : 'middle';

                  return (
                    <g
                      key={pin.id}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onPinClick(comp.id, pin.id);
                      }}
                      className="cursor-crosshair"
                    >
                      {/* Pin Hit-Target Halo */}
                      <circle cx={pin.x} cy={pin.y} r={9} fill="transparent" />
                      {(isOrigin || isPinSelected) && (
                        <circle
                          cx={pin.x}
                          cy={pin.y}
                          r={8}
                          fill="none"
                          stroke="#38BDF8"
                          strokeWidth="1.5"
                          strokeOpacity={0.85}
                        />
                      )}
                      <circle
                        cx={pin.x}
                        cy={pin.y}
                        r={isOrigin || isPinSelected ? 5.5 : 4.2}
                        fill={isOrigin ? '#38BDF8' : pinFill}
                        stroke="#070B11"
                        strokeWidth="1.4"
                      />
                      <text
                        x={labelX}
                        y={labelY}
                        textAnchor={anchor}
                        fontSize="8.5"
                        fontFamily="monospace"
                        fontWeight="600"
                        fill={isBreadboard ? '#334155' : '#E2E8F0'}
                      >
                        {pin.label}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}

        {/* Color-Coded Jumper Wires Floating Cleanly Above Hardware */}
        {labState.wires.map((w, idx) => {
          const a = compMap.get(w.fromComponentId);
          const b = compMap.get(w.toComponentId);
          if (!a || !b) return null;
          const pA = getPlacedComponentDef(a).pins.find((p) => p.id === w.fromPinId);
          const pB = getPlacedComponentDef(b).pins.find((p) => p.id === w.toPinId);
          if (!pA || !pB) return null;
          const x1 = a.x + pA.x;
          const y1 = a.y + pA.y;
          const x2 = b.x + pB.x;
          const y2 = b.y + pB.y;
          const lane = ((idx % 7) - 3) * 11;
          const dPath = buildSmoothJumperPath(x1, y1, x2, y2, lane);
          const isSel = selectedWireId === w.id;
          const isFault = faultWireIds.has(w.id);
          const color = resolveConfigurableWireColor(w, compMap, DEFAULT_WIRE_COLOR_CONFIG);

          return (
            <g
              key={w.id}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onSelectWire(w.id);
                onSelectComponent(null);
              }}
              className="cursor-pointer"
            >
              <path d={dPath} fill="none" stroke="transparent" strokeWidth={14} />
              {/* Wire Drop Shadow */}
              <path
                d={dPath}
                fill="none"
                stroke="#020617"
                strokeWidth={isSel ? 7.5 : 5.5}
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity={0.72}
              />
              {isSel && (
                <path
                  d={dPath}
                  fill="none"
                  stroke="#38BDF8"
                  strokeWidth={7}
                  strokeOpacity={0.35}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              <path
                d={dPath}
                fill="none"
                stroke={isFault ? '#EF4444' : color}
                strokeWidth={isSel ? 3.8 : 2.8}
                strokeDasharray={isFault ? '6 4' : isSimRunning ? '12 4' : undefined}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {/* Metallic Pin-Tip Crimp Ferrules */}
              <circle cx={x1} cy={y1} r="3.4" fill="#0F172A" stroke={color} strokeWidth="1.6" />
              <circle cx={x2} cy={y2} r="3.4" fill="#0F172A" stroke={color} strokeWidth="1.6" />
            </g>
          );
        })}

        {/* Rubber-band Active Wire Preview */}
        {wiringFrom &&
          pointerPos &&
          (() => {
            const startComp = compMap.get(wiringFrom.componentId);
            const startPin = startComp
              ? getPlacedComponentDef(startComp).pins.find((p) => p.id === wiringFrom.pinId)
              : undefined;
            if (!startComp || !startPin) return null;
            const d = buildSmoothJumperPath(
              startComp.x + startPin.x,
              startComp.y + startPin.y,
              pointerPos.x,
              pointerPos.y,
              0
            );
            return (
              <path
                d={d}
                fill="none"
                stroke="#38BDF8"
                strokeWidth={2.5}
                strokeDasharray="6 4"
                pointerEvents="none"
              />
            );
          })()}
      </svg>
    </div>
  );
};

export function generateLiveSparklinePoints(tick: number, currentMa: number, running: boolean): string {
  const pts: string[] = [];
  const amp = running ? Math.min(11, Math.max(4, currentMa / 16)) : 1.5;
  for (let i = 0; i <= 24; i++) {
    const x = i * 4;
    const phase = (i + (running ? tick * 2 : 0)) * 0.65;
    const y = running
      ? 14 - Math.sin(phase) * amp * (i % 4 === 0 ? 1.15 : 0.65)
      : 14;
    pts.push(`${x},${y.toFixed(1)}`);
  }
  return pts.join(' ');
}

export function buildEmptyResetHintButton(onClick: () => void) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 px-2 py-1 text-xs rounded bg-[#141C28] text-slate-300 border border-[#1E293B]"
    >
      <RotateCcw className="w-3.5 h-3.5" />
      <span>Reset</span>
    </button>
  );
}
