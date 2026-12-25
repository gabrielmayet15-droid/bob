import React, { useMemo, useRef, useState } from 'react';
import { CheckCircle2, Minus, ShoppingCart } from 'lucide-react';
import type { AisleCategory, PantryItem } from '../types/bob';
import {
  AISLE_ORDER,
  formatQuantity,
  getCategoryAccent,
  getExpiryInfo,
  sortPantryByUrgency,
} from '../utils/pantryLogic';

interface PantryViewProps {
  pantry: PantryItem[];
  onUsedSome: (id: string) => void;
  onFinished: (id: string) => void;
}

export const PantryView: React.FC<PantryViewProps> = ({
  pantry,
  onUsedSome,
  onFinished,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<'All' | AisleCategory>('All');
  const [sortBy, setSortBy] = useState<'urgency' | 'recent'>('urgency');
  const [swipingId, setSwipingId] = useState<string | null>(null);
  const [swipeDeltaX, setSwipeDeltaX] = useState(0);
  const startXRef = useRef<number | null>(null);

  const nowMs = Date.now();

  const visibleItems = useMemo(() => {
    const filtered =
      selectedCategory === 'All'
        ? pantry
        : pantry.filter((item) => item.category === selectedCategory);

    if (sortBy === 'urgency') {
      return sortPantryByUrgency(filtered, nowMs);
    }
    return [...filtered].sort(
      (a, b) => new Date(b.boughtAt).getTime() - new Date(a.boughtAt).getTime()
    );
  }, [pantry, selectedCategory, sortBy, nowMs]);

  const categoriesPresent = useMemo(() => {
    const set = new Set(pantry.map((p) => p.category));
    return AISLE_ORDER.filter((cat) => set.has(cat));
  }, [pantry]);

  const handleTouchStart = (id: string, clientX: number) => {
    startXRef.current = clientX;
    setSwipingId(id);
    setSwipeDeltaX(0);
  };

  const handleTouchMove = (id: string, clientX: number) => {
    if (swipingId !== id || startXRef.current === null) return;
    const dx = Math.max(-110, Math.min(110, clientX - startXRef.current));
    setSwipeDeltaX(dx);
  };

  const handleTouchEnd = (id: string) => {
    if (swipingId !== id) return;
    if (swipeDeltaX <= -64) {
      onFinished(id);
    } else if (swipeDeltaX >= 64) {
      onUsedSome(id);
    }
    startXRef.current = null;
    setSwipingId(null);
    setSwipeDeltaX(0);
  };

  return (
    <div className="space-y-4">
      {/* Filter & Sort Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter pantry by category"
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1"
        >
          {(['All', ...categoriesPresent] as const).map((cat) => {
            const active = selectedCategory === cat;
            const accent = cat === 'All' ? null : getCategoryAccent(cat);
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[40px] px-3.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-xs'
                    : 'bg-white dark:bg-[#171C22] border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {accent ? (
                  <span
                    className={`w-2 h-2 rounded-full ${
                      active ? 'bg-white' : accent.dotClass
                    }`}
                  />
                ) : null}
                <span>{cat}</span>
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label="Sort pantry"
          className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 self-start shrink-0"
        >
          <button
            type="button"
            onClick={() => setSortBy('urgency')}
            className={`min-h-[34px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              sortBy === 'urgency'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            By urgency
          </button>
          <button
            type="button"
            onClick={() => setSortBy('recent')}
            className={`min-h-[34px] px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              sortBy === 'recent'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Recently bought
          </button>
        </div>
      </div>

      <p className="text-xs text-slate-500 dark:text-slate-400">
        Tip: Swipe left or tap Finished to move an item straight to Errands. Swipe right or tap Used some to update what’s left.
      </p>

      {/* Inventory List */}
      {visibleItems.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#171C22] border border-slate-200/90 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          Nothing in this category yet.
        </div>
      ) : (
        <div className="rounded-2xl bg-white dark:bg-[#171C22] border border-slate-200/90 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80 overflow-hidden shadow-xs">
          {visibleItems.map((item) => {
            const expiry = getExpiryInfo(item, nowMs);
            const accent = getCategoryAccent(item.category);
            const isSwiping = swipingId === item.id;
            const translate = isSwiping ? swipeDeltaX : 0;

            const statusColor =
              expiry.status === 'urgent'
                ? 'text-rose-700 dark:text-rose-400'
                : expiry.status === 'soon'
                  ? 'text-amber-700 dark:text-amber-400'
                  : 'text-emerald-700 dark:text-emerald-400';

            return (
              <div
                key={item.id}
                className="relative overflow-hidden bg-slate-50 dark:bg-slate-900"
              >
                {/* Swipe background hints */}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 flex items-center justify-between px-5 text-xs font-medium pointer-events-none"
                >
                  <span className="text-emerald-700 dark:text-emerald-400">
                    Used some
                  </span>
                  <span className="text-rose-700 dark:text-rose-400">
                    Finished → Errands
                  </span>
                </div>

                {/* Foreground row */}
                <div
                  style={{ transform: `translateX(${translate}px)` }}
                  onTouchStart={(e) =>
                    handleTouchStart(item.id, e.touches[0].clientX)
                  }
                  onTouchMove={(e) =>
                    handleTouchMove(item.id, e.touches[0].clientX)
                  }
                  onTouchEnd={() => handleTouchEnd(item.id)}
                  className="relative bg-white dark:bg-[#171C22] px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-transform duration-150"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2.5">
                      <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${accent.dotClass}`} />
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {item.name}
                      </p>
                      <span className="text-xs font-mono text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
                        {formatQuantity(item.quantity, item.unit)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 pl-5">
                      <span>{item.category}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{expiry.boughtLabel}</span>
                      <span aria-hidden="true"> · </span>
                      <span className={`font-medium ${statusColor}`}>
                        {expiry.label}
                      </span>
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onUsedSome(item.id)}
                      aria-label={`Used some ${item.name}`}
                      className="min-h-[44px] px-3 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/40 dark:hover:bg-sky-900/50 text-sky-800 dark:text-sky-200 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                      <span>Used some</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onFinished(item.id)}
                      aria-label={`Finished ${item.name}`}
                      className="min-h-[44px] px-3 rounded-xl bg-slate-100 hover:bg-rose-50 dark:bg-slate-800 dark:hover:bg-rose-950/40 text-slate-700 hover:text-rose-700 dark:text-slate-200 dark:hover:text-rose-400 text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Finished</span>
                      <ShoppingCart className="w-3 h-3 opacity-60" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
