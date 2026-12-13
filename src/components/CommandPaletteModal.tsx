import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Command,
  FolderGit2,
  GitCommitHorizontal,
  Layers,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  CommandPaletteCategory,
  CommandPaletteItem,
  filterCommandPaletteItems,
  SHORTCUT_REFERENCE,
} from '../lib/keyboardShortcuts';
import { EASE_OUT_SNAPPY, MODAL_OVERLAY_TRANSITION } from '../lib/motion';

interface CommandPaletteModalProps {
  open: boolean;
  items: CommandPaletteItem[];
  onClose: () => void;
  onSelectItem: (item: CommandPaletteItem) => void;
}

const CATEGORY_LABELS: Record<CommandPaletteCategory, string> = {
  section: 'Engineering Subsystems',
  snapshot: 'Context Snapshots',
  action: 'Workspace Actions',
  project: 'Projects',
};

function CategoryIcon({ category }: { category: CommandPaletteCategory }) {
  switch (category) {
    case 'section':
      return <Layers className="w-3.5 h-3.5 text-sky-400 shrink-0" />;
    case 'snapshot':
      return <GitCommitHorizontal className="w-3.5 h-3.5 text-amber-400 shrink-0" />;
    case 'project':
      return <FolderGit2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />;
    case 'action':
    default:
      return <Sparkles className="w-3.5 h-3.5 text-cyan-400 shrink-0" />;
  }
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  items,
  onClose,
  onSelectItem,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const filteredItems = useMemo(
    () => filterCommandPaletteItems(items, query),
    [items, query]
  );

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open || filteredItems.length === 0) return;
    const bounded = Math.max(0, Math.min(activeIndex, filteredItems.length - 1));
    const currentItem = filteredItems[bounded];
    if (currentItem) {
      itemRefs.current[currentItem.id]?.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, filteredItems, open]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredItems.length === 0) return;
      setActiveIndex((prev) => (prev + 1) % filteredItems.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredItems.length === 0) return;
      setActiveIndex((prev) => (prev - 1 + filteredItems.length) % filteredItems.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredItems[activeIndex];
      if (target) {
        onSelectItem(target);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] px-4"
          role="dialog"
          aria-modal="true"
          aria-label="Global Command Palette"
          data-testid="command-palette-modal"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={MODAL_OVERLAY_TRANSITION}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
            aria-hidden="true"
          />

          <motion.div
            initial={{ opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.97 }}
            transition={{ duration: 0.16, ease: EASE_OUT_SNAPPY }}
            className="relative z-10 w-full max-w-2xl rounded-xl border border-slate-700/80 bg-slate-900 text-slate-100 shadow-2xl overflow-hidden flex flex-col max-h-[76vh]"
          >
            {/* Search Input Bar */}
            <div className="flex items-center gap-2.5 px-4 py-3 border-b border-slate-800 bg-slate-950/70">
              <Search className="w-4 h-4 text-sky-400 shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Jump to engineering section, snapshot, project, or action..."
                aria-label="Search commands, sections, and snapshots"
                className="flex-1 bg-transparent text-sm text-slate-100 placeholder:text-slate-400 focus:outline-none"
              />
              <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[10px] font-mono text-slate-400 bg-slate-800 border border-slate-700 rounded">
                ESC
              </kbd>
              <button
                type="button"
                onClick={onClose}
                className="p-1 text-slate-400 hover:text-white rounded hover:bg-slate-800"
                aria-label="Close command palette"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Results List */}
            <div className="flex-1 overflow-y-auto dark-scrollbar p-2 space-y-1">
              {filteredItems.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-slate-400 space-y-1">
                  <Command className="w-5 h-5 text-slate-500 mx-auto mb-2" />
                  <p className="font-medium text-slate-200">No matching commands found</p>
                  <p>Try searching a section name, snapshot label, board, or export action.</p>
                </div>
              ) : (
                filteredItems.map((item, index) => {
                  const prevCategory = index > 0 ? filteredItems[index - 1].category : null;
                  const showGroupHeader = !query.trim() && item.category !== prevCategory;
                  const isSelected = index === activeIndex;

                  return (
                    <React.Fragment key={item.id}>
                      {showGroupHeader && (
                        <div className="px-2.5 pt-2 pb-1 text-[10px] font-mono uppercase tracking-wider text-slate-400">
                          {CATEGORY_LABELS[item.category]}
                        </div>
                      )}
                      <button
                        ref={(el) => {
                          itemRefs.current[item.id] = el;
                        }}
                        type="button"
                        onMouseEnter={() => setActiveIndex(index)}
                        onClick={() => onSelectItem(item)}
                        data-testid={`palette-item-${item.id}`}
                        className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-left transition-colors ${
                          isSelected
                            ? 'bg-sky-700/35 border border-sky-500/60 text-white'
                            : 'bg-transparent border border-transparent text-slate-200 hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <CategoryIcon category={item.category} />
                          <div className="min-w-0">
                            <div className="text-xs font-medium truncate text-slate-100">
                              {item.title}
                            </div>
                            {item.subtitle && (
                              <div className="text-[11px] text-slate-400 truncate">
                                {item.subtitle}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {item.badge && (
                            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 border border-slate-700 text-sky-300">
                              {item.badge}
                            </span>
                          )}
                          {item.shortcutHint && (
                            <kbd className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-300">
                              {item.shortcutHint}
                            </kbd>
                          )}
                        </div>
                      </button>
                    </React.Fragment>
                  );
                })
              )}
            </div>

            {/* Footer Shortcut Legend */}
            <div className="shrink-0 px-4 py-2 border-t border-slate-800 bg-slate-950/80 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[10px] font-mono text-slate-400">
              <div className="flex flex-wrap items-center gap-3">
                <span>↑↓ Navigate</span>
                <span>↵ Execute</span>
                <span>Alt+1..9 Sections</span>
                <span>Ctrl+Shift+H History</span>
              </div>
              <span className="hidden sm:inline text-slate-500">
                {SHORTCUT_REFERENCE.length} global shortcuts active
              </span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
