import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { SPRING_PILL } from '../lib/motion';
import {
  BatteryCharging,
  Cog,
  Cpu,
  GripVertical,
  Lightbulb,
  Monitor,
  Plus,
  Radio,
  Search,
  X,
} from 'lucide-react';
import {
  CATEGORY_LABELS,
  COMPONENT_LIBRARY,
  VirtualComponentCategory,
  VirtualComponentDef,
  VirtualComponentType,
} from '../lib/virtualLabLibrary';

export type QuickAddCategoryTab =
  | 'all'
  | 'mcu'
  | 'sensor'
  | 'motor'
  | 'digital'
  | 'display'
  | 'power';

interface VirtualLabQuickAddDrawerProps {
  onAddComponent: (type: VirtualComponentType) => void;
  onDragStateChange?: (draggingType: VirtualComponentType | null) => void;
  onClose?: () => void;
  activeMcuLabel?: string;
  activeMcuSpecs?: string;
}

const QUICK_ADD_TABS: ReadonlyArray<{ id: QuickAddCategoryTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'mcu', label: 'MCUs' },
  { id: 'sensor', label: 'Sensors' },
  { id: 'motor', label: 'Motors' },
  { id: 'digital', label: 'LEDs/R' },
  { id: 'display', label: 'Displays' },
  { id: 'power', label: 'Power' },
];

// Prioritize Microcontrollers & Sensors first for fast drag-and-drop prototyping
const CATEGORY_ORDER: VirtualComponentCategory[] = [
  'mcu',
  'sensor',
  'motor',
  'digital',
  'display',
  'power',
];

function CategoryGlyph({ category }: { category: VirtualComponentCategory }) {
  switch (category) {
    case 'mcu':
      return <Cpu className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />;
    case 'sensor':
      return <Radio className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
    case 'motor':
      return <Cog className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
    case 'digital':
      return <Lightbulb className="w-3.5 h-3.5 text-rose-400 shrink-0" />;
    case 'display':
      return <Monitor className="w-3.5 h-3.5 text-indigo-400 shrink-0" />;
    default:
      return <BatteryCharging className="w-3.5 h-3.5 text-slate-300 shrink-0" />;
  }
}

export const VirtualLabQuickAddDrawer: React.FC<VirtualLabQuickAddDrawerProps> = ({
  onAddComponent,
  onDragStateChange,
  onClose,
  activeMcuLabel,
  activeMcuSpecs,
}) => {
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<QuickAddCategoryTab>('all');

  const filteredComponents = useMemo(() => {
    const q = query.trim().toLowerCase();
    const qNorm = q.replace(/[-_\s]+/g, '');
    return COMPONENT_LIBRARY.filter((def) => {
      if (def.type === 'custom-module') return false;
      if (activeTab !== 'all' && def.category !== activeTab) return false;
      if (!q) return true;
      const fields = [def.name, def.shortLabel, def.description, def.category, def.type];
      return fields.some((field) => {
        const lower = field.toLowerCase();
        return lower.includes(q) || (qNorm.length > 0 && lower.replace(/[-_\s]+/g, '').includes(qNorm));
      });
    });
  }, [query, activeTab]);

  const grouped = useMemo(() => {
    const map: Record<VirtualComponentCategory, VirtualComponentDef[]> = {
      mcu: [],
      sensor: [],
      motor: [],
      digital: [],
      display: [],
      power: [],
    };
    for (const item of filteredComponents) {
      map[item.category].push(item);
    }
    return map;
  }, [filteredComponents]);

  return (
    <aside
      className="w-full lg:w-[268px] shrink-0 bg-[#0B111E] border-b lg:border-b-0 lg:border-r border-[#1E293B] text-slate-200 flex flex-col max-h-64 lg:max-h-none"
      aria-label="Quick Add Component Catalog"
      data-testid="quick-add-drawer"
    >
      <div className="p-3 border-b border-[#1E293B] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider uppercase text-slate-100">
              <Cpu className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
              <span>Components</span>
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Drag a part onto the workbench
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="font-mono text-[11px] text-slate-400 tabular-nums px-1.5 py-0.5 rounded bg-[#111827] border border-[#1E293B]">
              {filteredComponents.length}
            </span>
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="p-1 text-slate-400 hover:text-slate-100 hover:bg-[#1E293B] rounded transition-colors"
                aria-label="Close Quick Add drawer"
                title="Close Components drawer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search sensors, MCUs..."
            aria-label="Search Quick Add component catalog"
            data-testid="quick-add-search"
            className="w-full pl-8 pr-7 py-1.5 text-xs bg-[#111827] text-slate-100 placeholder:text-slate-500 border border-[#1E293B] rounded-lg focus:outline-none focus:border-[#38BDF8]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1.5 p-0.5 text-slate-400 hover:text-slate-100 rounded"
              aria-label="Clear component search"
            >
              <X className="w-3 h-3" />
            </button>
          )}
        </div>

        <div
          className="flex flex-wrap gap-1"
          role="tablist"
          aria-label="Quick Add component category"
        >
          {QUICK_ADD_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`quick-add-tab-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className={`relative px-2 py-0.5 text-[10px] font-medium rounded border transition-colors whitespace-nowrap overflow-hidden ${
                  active
                    ? 'text-white border-[#087EBA]'
                    : 'bg-[#111827] text-slate-400 hover:text-slate-100 border-[#1E293B] hover:border-slate-600'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="quick-add-cat-pill"
                    transition={SPRING_PILL}
                    className="absolute inset-0 bg-[#087EBA]"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto dark-scrollbar p-2.5 space-y-3">
        {filteredComponents.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            No matching components for &ldquo;{query}&rdquo;.
          </div>
        ) : (
          CATEGORY_ORDER.map((cat) => {
            const items = grouped[cat];
            if (items.length === 0) return null;
            return (
              <div key={cat} className="space-y-1.5">
                <div className="px-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  <span>{CATEGORY_LABELS[cat]}</span>
                  <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                    {items.length}
                  </span>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-1 gap-1.5">
                  {items.map((def) => (
                    <div
                      key={def.type}
                      draggable
                      data-testid={`quick-add-item-${def.type}`}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('application/benchforge-component', def.type);
                        e.dataTransfer.setData('text/plain', def.type);
                        e.dataTransfer.effectAllowed = 'copy';
                        onDragStateChange?.(def.type);
                      }}
                      onDragEnd={() => onDragStateChange?.(null)}
                      title={`${def.name} — ${def.description} (Drag onto bench or click +)`}
                      className="group flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#1E293B] bg-[#111827] hover:bg-[#162033] hover:border-[#38BDF8]/50 hover:-translate-y-px cursor-grab active:cursor-grabbing transition-[background-color,border-color,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] select-none"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <GripVertical className="w-3 h-3 text-slate-600 group-hover:text-[#38BDF8] shrink-0" />
                        <CategoryGlyph category={def.category} />
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-slate-100 truncate">
                            {def.shortLabel}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 tabular-nums truncate">
                            {def.operatingVoltage}V · {def.pins.length}p · {def.maxCurrentMa}mA
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onAddComponent(def.type)}
                        data-testid={`quick-add-btn-${def.type}`}
                        className="p-1 text-[#38BDF8] hover:bg-[#087EBA]/25 rounded shrink-0 transition-colors"
                        aria-label={`Add ${def.name} to circuit`}
                        title={`Add ${def.name}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </div>

      {activeMcuLabel && (
        <div className="shrink-0 px-3 py-2 border-t border-[#1E293B] bg-[#090E1A]/90 flex items-center justify-between gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-medium text-slate-200 truncate">
            <Cpu className="w-3.5 h-3.5 text-[#38BDF8] shrink-0" />
            <span className="truncate">{activeMcuLabel}</span>
          </span>
          {activeMcuSpecs && (
            <span className="font-mono text-[10px] text-slate-400 tabular-nums shrink-0">
              {activeMcuSpecs}
            </span>
          )}
        </div>
      )}
    </aside>
  );
};
