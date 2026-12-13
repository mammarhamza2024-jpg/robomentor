import React, { useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  GitCompare,
  Layers,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Terminal,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import {
  CircuitRepairPlan,
  SimulationVerificationResult,
} from '../lib/circuitRepairEngine';
import {
  getPlacedComponentDef,
  VirtualLabWorkspaceState,
} from '../lib/virtualLabLibrary';

interface VirtualLabRepairModalProps {
  isOpen: boolean;
  isLoading: boolean;
  error: string | null;
  modelUsed: string | null;
  plan: CircuitRepairPlan | null;
  verification: SimulationVerificationResult | null;
  canUndo: boolean;
  onClose: () => void;
  onToggleRemovalId: (componentId: string) => void;
  onSelectSubstitution?: (proposalKey: string, inventoryItemId: string | undefined) => void;
  onApplyFix: () => void;
  onUndoRepair: () => void;
  onRetry: () => void;
  onUseDeterministicRepair: () => void;
}

function MiniCircuitSvgPreview({
  state,
  highlightAddedCompIds,
  highlightAddedWireIds,
  highlightRemovedWireIds,
  highlightRemovedCompIds,
  mode,
}: {
  state: VirtualLabWorkspaceState;
  highlightAddedCompIds?: Set<string>;
  highlightAddedWireIds?: Set<string>;
  highlightRemovedWireIds?: Set<string>;
  highlightRemovedCompIds?: Set<string>;
  mode: 'before' | 'after';
}) {
  const { viewBox, compMap } = useMemo(() => {
    const map = new Map(state.components.map((c) => [c.id, c]));
    if (state.components.length === 0) {
      return { viewBox: '0 0 800 420', compMap: map };
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const c of state.components) {
      const def = getPlacedComponentDef(c);
      const w = def?.width ?? 120;
      const h = def?.height ?? 80;
      minX = Math.min(minX, c.x);
      minY = Math.min(minY, c.y);
      maxX = Math.max(maxX, c.x + w);
      maxY = Math.max(maxY, c.y + h);
    }
    const pad = 44;
    const vw = Math.max(360, maxX - minX + pad * 2);
    const vh = Math.max(220, maxY - minY + pad * 2);
    return {
      viewBox: `${minX - pad} ${minY - pad} ${vw} ${vh}`,
      compMap: map,
    };
  }, [state.components]);

  return (
    <svg
      viewBox={viewBox}
      className="w-full h-56 bg-[#070B14] rounded-md border border-[#1E293B]"
      aria-label={mode === 'before' ? 'Before repair circuit diagram' : 'After repair circuit diagram'}
    >
      <defs>
        <pattern id={`repair-grid-${mode}`} width="20" height="20" patternUnits="userSpaceOnUse">
          <circle cx="10" cy="10" r="0.9" fill="rgba(148,163,184,0.18)" />
        </pattern>
      </defs>
      <rect x="-1000" y="-1000" width="4000" height="4000" fill={`url(#repair-grid-${mode})`} />

      {state.wires.map((w, idx) => {
        const a = compMap.get(w.fromComponentId);
        const b = compMap.get(w.toComponentId);
        if (!a || !b) return null;
        const pA = getPlacedComponentDef(a)?.pins.find((p) => p.id === w.fromPinId);
        const pB = getPlacedComponentDef(b)?.pins.find((p) => p.id === w.toPinId);
        if (!pA || !pB) return null;
        const x1 = a.x + pA.x;
        const y1 = a.y + pA.y;
        const x2 = b.x + pB.x;
        const y2 = b.y + pB.y;
        const lane = ((idx % 5) - 2) * 10;
        const midX = (x1 + x2) / 2 + lane;
        const pathD = `M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}`;

        const isRemoved = mode === 'before' && highlightRemovedWireIds?.has(w.id);
        const isAdded = mode === 'after' && highlightAddedWireIds?.has(w.id);
        const stroke = isRemoved ? '#EF4444' : isAdded ? '#10B981' : w.color || '#38BDF8';

        return (
          <g key={w.id}>
            <path
              d={pathD}
              fill="none"
              stroke={stroke}
              strokeWidth={isRemoved || isAdded ? 3.5 : 2.2}
              strokeDasharray={isRemoved ? '6 4' : undefined}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx={x1} cy={y1} r={3} fill={stroke} />
            <circle cx={x2} cy={y2} r={3} fill={stroke} />
          </g>
        );
      })}

      {state.components.map((comp) => {
        const def = getPlacedComponentDef(comp);
        if (!def) return null;
        const isRemoved = mode === 'before' && highlightRemovedCompIds?.has(comp.id);
        const isAdded = mode === 'after' && highlightAddedCompIds?.has(comp.id);
        const stroke = isRemoved
          ? '#F59E0B'
          : isAdded
          ? '#10B981'
          : def.category === 'mcu'
          ? '#0891B2'
          : '#475569';
        const fill =
          def.category === 'mcu'
            ? '#0C4A6E'
            : comp.type === 'breadboard'
            ? '#E2E8F0'
            : '#111827';
        const textFill = comp.type === 'breadboard' ? '#0F172A' : '#F8FAFC';

        return (
          <g key={comp.id} transform={`translate(${comp.x}, ${comp.y})`}>
            <rect
              width={def.width}
              height={def.height}
              rx={7}
              fill={fill}
              stroke={stroke}
              strokeWidth={isRemoved || isAdded ? 2.5 : 1.5}
              strokeDasharray={isRemoved ? '5 3' : undefined}
            />
            <text
              x={10}
              y={18}
              fontSize="11"
              fontFamily="monospace"
              fontWeight="700"
              fill={textFill}
            >
              {comp.label}
            </text>
            {(isAdded || isRemoved) && (
              <g transform={`translate(${Math.max(8, def.width - 56)}, ${def.height - 19})`}>
                <rect
                  width="50"
                  height="14"
                  rx="3"
                  fill={isAdded ? '#064E3B' : '#78350F'}
                  stroke={stroke}
                  strokeWidth="1"
                />
                <text
                  x="25"
                  y="10"
                  textAnchor="middle"
                  fontSize="8.5"
                  fontFamily="monospace"
                  fontWeight="700"
                  fill="#FFFFFF"
                >
                  {isAdded ? 'NEW' : 'PRUNE'}
                </text>
              </g>
            )}
            {def.pins.map((pin) => (
              <circle
                key={pin.id}
                cx={pin.x}
                cy={pin.y}
                r={3.2}
                fill={pin.role === 'power' ? '#EF4444' : pin.role === 'gnd' ? '#64748B' : '#38BDF8'}
              />
            ))}
          </g>
        );
      })}
    </svg>
  );
}

export const VirtualLabRepairModal: React.FC<VirtualLabRepairModalProps> = ({
  isOpen,
  isLoading,
  error,
  modelUsed,
  plan,
  verification,
  canUndo,
  onClose,
  onToggleRemovalId,
  onSelectSubstitution,
  onApplyFix,
  onUndoRepair,
  onRetry,
  onUseDeterministicRepair,
}) => {
  if (!isOpen) return null;

  const addedCompIds = new Set(plan?.netlistDiff.addedComponentIds || []);
  const removedCompIds = new Set(plan?.netlistDiff.removedComponentIds || []);
  const addedWireIds = new Set(plan?.netlistDiff.addedWireIds || []);
  const removedWireIds = new Set(plan?.netlistDiff.removedWireIds || []);

  const hasChanges =
    Boolean(plan) &&
    (plan!.actions.length > 0 ||
      plan!.netlistDiff.addedWireIds.length > 0 ||
      plan!.netlistDiff.removedWireIds.length > 0 ||
      plan!.netlistDiff.addedComponentIds.length > 0 ||
      plan!.netlistDiff.removedComponentIds.length > 0);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="AI Auto Fix & Circuit Optimization"
      data-testid="virtual-lab-repair-modal"
    >
      <div className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-xl bg-[#0B111E] border border-[#1E293B] shadow-2xl text-slate-100 overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 bg-[#090E1A] border-b border-[#1E293B] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-7 h-7 rounded-md bg-[#087EBA]/20 border border-[#38BDF8]/40 flex items-center justify-center text-[#38BDF8] shrink-0">
              <Wrench className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-white truncate">
                  AI Auto Fix & Circuit Optimization
                </h2>
                {modelUsed && (
                  <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-[#111827] border border-[#1E293B] text-slate-300">
                    {modelUsed}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                Netlist inspection, root-cause repair proposal, Before/After comparison, and simulation verification
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Auto Fix modal"
            className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-[#111827] border border-transparent hover:border-[#1E293B]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto dark-scrollbar p-4 space-y-4">
          {isLoading && (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-7 h-7 animate-spin text-[#38BDF8]" />
              <div className="space-y-1">
                <div className="text-xs font-semibold text-white">
                  Inspecting Circuit Netlist & Computing Verified Repairs...
                </div>
                <p className="text-[11px] text-slate-400 max-w-md">
                  Checking power/GND continuity, 3.3V/5V levels, current-limiting resistors, GPIO roles, and project component relevance.
                </p>
              </div>
            </div>
          )}

          {!isLoading && error && (
            <div className="p-3.5 rounded-lg border border-rose-500/40 bg-rose-500/10 space-y-2 text-xs text-rose-200">
              <div className="flex items-center gap-2 font-semibold text-rose-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>AI Auto Fix Failed</span>
              </div>
              <p>{error}</p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={onRetry}
                  className="px-3 py-1.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium"
                >
                  Retry AI Analysis
                </button>
                <button
                  type="button"
                  onClick={onUseDeterministicRepair}
                  data-testid="repair-deterministic-fallback-btn"
                  className="px-3 py-1.5 rounded-md bg-[#111827] hover:bg-[#1E293B] border border-[#38BDF8]/40 text-[#38BDF8] text-xs font-medium"
                >
                  Run Verified Netlist Repair (Local ERC)
                </button>
              </div>
            </div>
          )}

          {!isLoading && !error && plan && (
            <>
              {/* Top Metrics Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-[#111827] border border-[#1E293B]">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Errors (Before → After)
                  </div>
                  <div className="mt-1 font-mono font-semibold tabular-nums flex items-center gap-1.5">
                    <span className={plan.beforeReport.issues.some((i) => i.severity === 'error') ? 'text-rose-400' : 'text-emerald-400'}>
                      {plan.beforeReport.issues.filter((i) => i.severity === 'error').length}
                    </span>
                    <ArrowRight className="w-3 h-3 text-slate-500" />
                    <span className={plan.validation.errorCount === 0 ? 'text-emerald-400' : 'text-rose-400'}>
                      {plan.validation.errorCount}
                    </span>
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-[#111827] border border-[#1E293B]">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Current Load
                  </div>
                  <div className="mt-1 font-mono font-semibold tabular-nums flex items-center gap-1.5">
                    <span className="text-slate-300">{plan.validation.beforeCurrentMa} mA</span>
                    <ArrowRight className="w-3 h-3 text-slate-500" />
                    <span className="text-[#38BDF8]">
                      {plan.validation.afterCurrentMa}/{plan.validation.maxRailCurrentMa} mA
                    </span>
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-[#111827] border border-[#1E293B]">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Proposed Wiring Changes
                  </div>
                  <div className="mt-1 font-mono font-semibold tabular-nums text-emerald-400">
                    +{plan.netlistDiff.addedWireIds.length} added · -{plan.netlistDiff.removedWireIds.length} removed
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-[#111827] border border-[#1E293B]">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Verification Status
                  </div>
                  <div className="mt-1 font-mono font-semibold">
                    {verification ? (
                      verification.verified ? (
                        <span className="text-emerald-400">SIMULATION VERIFIED</span>
                      ) : (
                        <span className="text-rose-400">FAILED GATE</span>
                      )
                    ) : (
                      <span className="text-amber-300">PENDING APPLY</span>
                    )}
                  </div>
                </div>
              </div>

              {/* AI Root Cause Summary */}
              {plan.aiSummary && (
                <div className="p-3 rounded-lg bg-[#087EBA]/10 border border-[#38BDF8]/35 text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-semibold text-[#38BDF8]">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Root-Cause Diagnosis</span>
                  </div>
                  <p className="text-slate-200 leading-relaxed">{plan.aiSummary}</p>
                </div>
              )}

              {/* Before / After Circuit Diagram Comparison */}
              <div className="space-y-2" data-testid="repair-before-after-view">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white flex items-center gap-1.5">
                    <GitCompare className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>Before / After Circuit View</span>
                  </span>
                  <span className="font-mono text-[11px] text-slate-400">
                    Dashed Red = Fault Removed · Green = Verified Fix · Amber = Pruned
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="p-2.5 rounded-lg bg-[#090E1A] border border-[#1E293B] space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-200">Before Repair</span>
                      <span className="font-mono text-slate-400 tabular-nums">
                        {plan.beforeState.components.length} parts · {plan.beforeState.wires.length} wires
                      </span>
                    </div>
                    <MiniCircuitSvgPreview
                      state={plan.beforeState}
                      highlightRemovedCompIds={removedCompIds}
                      highlightRemovedWireIds={removedWireIds}
                      mode="before"
                    />
                  </div>

                  <div className="p-2.5 rounded-lg bg-[#090E1A] border border-[#38BDF8]/30 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-emerald-300">After Proposed Repair</span>
                      <span className="font-mono text-slate-300 tabular-nums">
                        {plan.afterState.components.length} parts · {plan.afterState.wires.length} wires
                      </span>
                    </div>
                    <MiniCircuitSvgPreview
                      state={plan.afterState}
                      highlightAddedCompIds={addedCompIds}
                      highlightAddedWireIds={addedWireIds}
                      mode="after"
                    />
                  </div>
                </div>
              </div>

              {/* Smart Unconnected / Unnecessary Component Review */}
              {plan.unnecessaryComponents.length > 0 && (
                <div
                  className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/35 space-y-2 text-xs"
                  data-testid="repair-unnecessary-components"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-amber-300 flex items-center gap-1.5">
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Unnecessary Unconnected Components Detected</span>
                    </span>
                    <span className="text-[11px] text-amber-200/80">
                      Confirm which unused parts to remove (never auto-wired blindly)
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {plan.unnecessaryComponents.map((cand) => {
                      const checked = plan.selectedRemovalIds.includes(cand.componentId);
                      return (
                        <label
                          key={cand.componentId}
                          className="flex items-start gap-2.5 p-2 rounded-md bg-[#090E1A]/80 border border-amber-500/25 cursor-pointer hover:border-amber-400/50"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => onToggleRemovalId(cand.componentId)}
                            className="mt-0.5 accent-amber-400"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-white">{cand.label}</span>
                              <span className="font-mono text-[10px] uppercase text-amber-300">
                                {checked ? 'Will Remove' : 'Keep Unwired'}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate-300 mt-0.5">{cand.reason}</p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Inventory Availability & User-Confirmed Substitutions */}
              {plan.substitutionProposals && plan.substitutionProposals.length > 0 && (
                <div
                  className="p-3 rounded-lg bg-[#087EBA]/10 border border-[#38BDF8]/35 space-y-2.5 text-xs"
                  data-testid="repair-inventory-substitutions"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#38BDF8] flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5" />
                      <span>
                        Inventory Check & Compatible Substitutions ({plan.substitutionProposals.length})
                      </span>
                    </span>
                    <span className="text-[11px] text-slate-300">
                      Review missing/incompatible parts — approve replacements before Auto-Fix swaps wiring
                    </span>
                  </div>
                  <div className="space-y-2">
                    {plan.substitutionProposals.map((prop) => (
                      <div
                        key={prop.key}
                        className="p-2.5 rounded-md bg-[#090E1A]/90 border border-[#1E293B] space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-white">
                            {prop.missingName}
                          </span>
                          <span className="font-mono text-[10px] uppercase px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30">
                            {prop.status}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-300">{prop.reason}</p>

                        {prop.alternativesInInventory.length > 0 && onSelectSubstitution ? (
                          <div className="pt-1 flex flex-col sm:flex-row sm:items-center gap-2">
                            <label className="text-[11px] text-[#38BDF8] font-medium shrink-0">
                              Confirm owned substitute:
                            </label>
                            <select
                              value={prop.selectedInventoryId || ''}
                              onChange={(e) =>
                                onSelectSubstitution(prop.key, e.target.value || undefined)
                              }
                              aria-label={`Select substitute for ${prop.missingName}`}
                              className="flex-1 px-2.5 py-1.5 rounded bg-[#111827] border border-[#38BDF8]/40 text-xs text-white focus:outline-none focus:border-[#38BDF8]"
                            >
                              <option value="">Keep original ({prop.missingName}) — do not substitute</option>
                              {prop.alternativesInInventory.map((alt) => (
                                <option key={alt.inventoryItem.id} value={alt.inventoryItem.id}>
                                  Use {alt.inventoryItem.name} (×{alt.availableQty} available) — {alt.reason}
                                </option>
                              ))}
                            </select>
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-400">
                            {prop.catalogAlternatives.length > 0
                              ? `Compatible alternatives (not currently in stock): ${prop.catalogAlternatives.join(', ')}`
                              : 'Add this component to Inventory or scan a compatible replacement to substitute.'}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Proposed Repair Actions & Suggestions */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div className="p-3 rounded-lg bg-[#090E1A] border border-[#1E293B] space-y-2 text-xs">
                  <div className="font-semibold text-white flex items-center gap-1.5">
                    <Wrench className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>Proposed Wiring & Repair Actions ({plan.actions.length})</span>
                  </div>
                  {plan.actions.length === 0 ? (
                    <p className="text-[11px] text-emerald-400">
                      No electrical repairs required — netlist connections already pass all safety checks.
                    </p>
                  ) : (
                    <div className="space-y-2 max-h-52 overflow-y-auto dark-scrollbar pr-1">
                      {plan.actions.map((act) => (
                        <div
                          key={act.id}
                          className="p-2 rounded bg-[#111827] border border-[#1E293B] space-y-1"
                        >
                          <div className="font-semibold text-slate-100">{act.title}</div>
                          <div className="text-[11px] text-slate-400">
                            <strong className="text-slate-300">Root cause:</strong> {act.rootCause}
                          </div>
                          <div className="text-[11px] text-emerald-300">
                            <strong>Fix:</strong> {act.resolution}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Electrical Validation Breakdown */}
                <div className="p-3 rounded-lg bg-[#090E1A] border border-[#1E293B] space-y-2 text-xs">
                  <div className="font-semibold text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Post-Repair Electrical Validation</span>
                  </div>
                  <div className="space-y-1.5">
                    {plan.validation.checks.map((chk) => (
                      <div
                        key={chk.id}
                        className="p-2 rounded bg-[#111827] border border-[#1E293B] flex items-start gap-2"
                      >
                        {chk.passed ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <div className="font-medium text-slate-100">{chk.label}</div>
                          <div className="text-[11px] text-slate-400">{chk.detail}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Repair Suggestions */}
              {plan.repairSuggestions.length > 0 && (
                <div className="p-3 rounded-lg bg-[#090E1A] border border-[#1E293B] space-y-1.5 text-xs">
                  <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>Engineering Repair Suggestions</span>
                  </div>
                  <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-300">
                    {plan.repairSuggestions.slice(0, 6).map((s, idx) => (
                      <li key={idx}>{s}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Simulation Verification Results (shown once Apply Fix runs verification) */}
              {verification && (
                <div
                  className={`p-3.5 rounded-lg border space-y-3 text-xs ${
                    verification.verified
                      ? 'bg-emerald-500/10 border-emerald-500/40'
                      : 'bg-rose-500/10 border-rose-500/40'
                  }`}
                  data-testid="repair-simulation-verification"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-semibold">
                      {verification.verified ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                      )}
                      <span className={verification.verified ? 'text-emerald-200' : 'text-rose-200'}>
                        {verification.verified
                          ? 'Simulation Verification Passed'
                          : 'Simulation Verification Failed'}
                      </span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                      {verification.ticksSimulated} ticks · {verification.remainingWarnings.length} warning(s)
                    </span>
                  </div>

                  <p className="text-[11px] text-slate-200">{verification.ledDetails}</p>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    <div className="p-2.5 rounded bg-[#070B14] border border-[#1E293B] space-y-1">
                      <div className="font-semibold text-[11px] text-amber-300 flex items-center gap-1.5">
                        <Terminal className="w-3.5 h-3.5" />
                        <span>Serial Output ({verification.serialOutputs.length})</span>
                      </div>
                      <div className="font-mono text-[10.5px] text-emerald-300 max-h-24 overflow-y-auto dark-scrollbar space-y-0.5">
                        {verification.serialOutputs.length === 0 ? (
                          <span className="text-slate-500">No Serial.println() messages captured.</span>
                        ) : (
                          verification.serialOutputs.map((line, i) => <div key={i}>{line}</div>)
                        )}
                      </div>
                    </div>

                    <div className="p-2.5 rounded bg-[#070B14] border border-[#1E293B] space-y-1">
                      <div className="font-semibold text-[11px] text-[#38BDF8] flex items-center gap-1.5">
                        <Activity className="w-3.5 h-3.5" />
                        <span>Logic Analyzer Signals ({verification.logicChannels.length})</span>
                      </div>
                      <div className="font-mono text-[10.5px] text-slate-200 max-h-24 overflow-y-auto dark-scrollbar space-y-1">
                        {verification.logicChannels.length === 0 ? (
                          <span className="text-slate-500">No active GPIO logic channels.</span>
                        ) : (
                          verification.logicChannels.map((ch) => (
                            <div key={ch.pinId} className="flex items-center justify-between gap-2">
                              <span className="text-[#38BDF8]">{ch.label}</span>
                              <span className="tabular-nums text-slate-300">
                                ↑{ch.risingEdges} ↓{ch.fallingEdges} · {ch.highPercent}% HIGH
                              </span>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>

                  {verification.remainingWarnings.length > 0 && (
                    <div className="p-2 rounded bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200">
                      <span className="font-semibold">Remaining Warnings: </span>
                      {verification.remainingWarnings.map((w) => w.title).join('; ')}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-2.5 bg-[#090E1A] border-t border-[#1E293B] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <Cpu className="w-3.5 h-3.5 text-[#38BDF8]" />
            <span>
              {canUndo
                ? 'Original circuit snapshot preserved for one-click Undo Repair.'
                : 'No destructive changes applied until you click Apply Fix.'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {canUndo && (
              <button
                type="button"
                onClick={onUndoRepair}
                data-testid="repair-undo-btn"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-amber-300 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 rounded-md whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Undo Repair</span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white bg-[#111827] hover:bg-[#162033] border border-[#1E293B] rounded-md whitespace-nowrap"
            >
              Close
            </button>

            {plan && !verification && (
              <button
                type="button"
                onClick={onApplyFix}
                disabled={isLoading}
                data-testid="repair-apply-fix-btn"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-500 border border-emerald-400/40 rounded-md whitespace-nowrap disabled:opacity-50"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{hasChanges ? 'Apply Fix & Verify Simulation' : 'Verify Circuit & Simulation'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
