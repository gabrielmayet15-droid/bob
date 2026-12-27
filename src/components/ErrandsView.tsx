import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Hand,
  Map as MapIcon,
  MapPin,
  Mic,
  Plus,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ErrandItem,
  ErrandTiming,
  HouseholdMember,
  TripPlan,
} from '../types/bob';
import {
  formatChf,
  formatQuantity,
  getCategoryAccent,
  getSuggestedErrandPlaces,
  groupErrandsByPlace,
} from '../utils/pantryLogic';
import { TripMapView } from './TripMapView';

interface ErrandsViewProps {
  errands: ErrandItem[];
  activeMember: HouseholdMember;
  tripPlan: TripPlan;
  initialShowMap?: boolean;
  onToggleErrand: (id: string) => void;
  onClaimErrand: (id: string) => void;
  onDeleteErrand: (id: string) => void;
  onChangeErrandPlace: (id: string, place: string) => void;
  onQuickAddText: (
    text: string,
    timing: ErrandTiming,
    placeOverride?: string
  ) => Promise<void>;
  onOpenVoiceAdd: () => void;
}

const TIMING_OPTIONS: Array<{ value: ErrandTiming; label: string }> = [
  { value: 'today', label: 'Today' },
  { value: 'this_week', label: 'This week' },
  { value: 'anytime', label: 'Anytime' },
];

export const ErrandsView: React.FC<ErrandsViewProps> = ({
  errands,
  activeMember,
  tripPlan,
  initialShowMap = false,
  onToggleErrand,
  onClaimErrand,
  onDeleteErrand,
  onChangeErrandPlace,
  onQuickAddText,
  onOpenVoiceAdd,
}) => {
  const [timingFilter, setTimingFilter] = useState<'all' | ErrandTiming>('all');
  const [draftText, setDraftText] = useState('');
  const [draftTiming, setDraftTiming] = useState<ErrandTiming>('today');
  const [draftPlace, setDraftPlace] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [showMap, setShowMap] = useState(initialShowMap);
  const [editingPlaceId, setEditingPlaceId] = useState<string | null>(null);
  const [editingPlaceValue, setEditingPlaceValue] = useState('');
  const quickInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (initialShowMap) {
      setShowMap(true);
    }
  }, [initialShowMap]);

  const filteredErrands = useMemo(() => {
    if (timingFilter === 'all') return errands;
    return errands.filter((e) => e.timing === timingFilter);
  }, [errands, timingFilter]);

  const groups = useMemo(
    () => groupErrandsByPlace(filteredErrands),
    [filteredErrands]
  );

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftText.trim() || isAdding) return;
    setIsAdding(true);
    try {
      await onQuickAddText(
        draftText.trim(),
        draftTiming,
        draftPlace.trim() || undefined
      );
      setDraftText('');
      setDraftPlace('');
    } finally {
      setIsAdding(false);
    }
  };

  const handleSelectPlaceFromMap = (placeName: string) => {
    setDraftPlace(placeName);
    quickInputRef.current?.focus();
  };

  const openPlaceEditor = (item: ErrandItem) => {
    if (editingPlaceId === item.id) {
      setEditingPlaceId(null);
      setEditingPlaceValue('');
      return;
    }
    setEditingPlaceId(item.id);
    setEditingPlaceValue(item.place);
  };

  const closePlaceEditor = () => {
    setEditingPlaceId(null);
    setEditingPlaceValue('');
  };

  const commitPlaceChange = (id: string, nextPlace: string) => {
    const trimmed = nextPlace.trim();
    if (!trimmed) return;
    onChangeErrandPlace(id, trimmed);
    closePlaceEditor();
  };

  return (
    <div className="space-y-5">
      {/* Smart batching nudge + Trip Map toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        {tripPlan.batchNudge ? (
          <div className="flex-1 rounded-2xl bg-gradient-to-r from-emerald-50/90 to-sky-50/70 dark:from-emerald-950/35 dark:to-sky-950/25 border border-emerald-200/80 dark:border-emerald-900/60 px-4 py-3 text-sm text-slate-800 dark:text-slate-200 flex items-start gap-2.5">
            <MapPin className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <p className="leading-snug">{tripPlan.batchNudge}</p>
          </div>
        ) : (
          <div />
        )}

        <button
          type="button"
          onClick={() => setShowMap((prev) => !prev)}
          aria-expanded={showMap}
          className={`min-h-[44px] px-4 rounded-2xl text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs ${
            showMap
              ? 'bg-gradient-to-r from-indigo-600 to-sky-600 text-white'
              : 'bg-white dark:bg-[#171C22] border border-indigo-200 dark:border-indigo-900/60 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
          }`}
        >
          <MapIcon className="w-4 h-4" />
          <span>{showMap ? 'Hide trip map' : 'Show trip map & places'}</span>
        </button>
      </div>

      {/* Collapsible Live Google Maps Trip & Place Finder */}
      {showMap ? (
        <TripMapView
          stops={tripPlan.stops}
          onSelectPlaceForQuickAdd={handleSelectPlaceFromMap}
        />
      ) : null}

      {/* Quick Add + Timing Filter */}
      <div className="rounded-2xl bg-white dark:bg-[#171C22] border border-slate-200/90 dark:border-slate-800 p-4 space-y-3 shadow-xs">
        <form onSubmit={handleQuickSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="flex-1 flex items-center gap-2">
            <label htmlFor="quick-errand-input" className="sr-only">
              Add an errand or grocery item
            </label>
            <input
              ref={quickInputRef}
              id="quick-errand-input"
              type="text"
              value={draftText}
              onChange={(e) => setDraftText(e.target.value)}
              placeholder="Add item or task (e.g. Milk, or drop off keys at post)..."
              className="w-full min-h-[44px] px-3.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <button
              type="button"
              onClick={onOpenVoiceAdd}
              aria-label="Add by voice"
              className="min-h-[44px] min-w-[44px] rounded-xl bg-violet-50 hover:bg-violet-100 dark:bg-violet-950/50 dark:hover:bg-violet-900/60 text-violet-700 dark:text-violet-300 flex items-center justify-center shrink-0 cursor-pointer"
            >
              <Mic className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="quick-errand-place" className="sr-only">
              Place or store
            </label>
            <input
              id="quick-errand-place"
              type="text"
              value={draftPlace}
              onChange={(e) => setDraftPlace(e.target.value)}
              placeholder="Place (optional)"
              className="w-36 min-h-[44px] px-3 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <label htmlFor="quick-errand-timing" className="sr-only">
              Timing
            </label>
            <select
              id="quick-errand-timing"
              value={draftTiming}
              onChange={(e) => setDraftTiming(e.target.value as ErrandTiming)}
              className="min-h-[44px] px-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              {TIMING_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={!draftText.trim() || isAdding}
              className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-sm font-medium inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add</span>
            </button>
          </div>
        </form>

        {/* Segmented timing filter */}
        <div
          role="group"
          aria-label="Filter errands by timing"
          className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900"
        >
          {([{ value: 'all', label: 'All' }, ...TIMING_OPTIONS] as const).map(
            (tab) => {
              const active = timingFilter === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => setTimingFilter(tab.value)}
                  className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            }
          )}
        </div>
      </div>

      {/* Grouped Destinations */}
      {groups.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#171C22] border border-slate-200/90 dark:border-slate-800 p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          No errands for this filter. Everything outside the house is handled.
        </div>
      ) : (
        <div className="columns-1 lg:columns-2 gap-4 space-y-4">
          {groups.map((group) => {
            let lastAisle: string | null = null;
            return (
              <section
                key={group.place}
                aria-label={group.place}
                className="break-inside-avoid rounded-2xl bg-white dark:bg-[#171C22] border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-xs"
              >
                <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {group.isGrocery ? (
                      <span className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                        <ShoppingBag className="w-4 h-4" />
                      </span>
                    ) : (
                      <span className="w-7 h-7 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                        <MapPin className="w-4 h-4" />
                      </span>
                    )}
                    <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {group.place}
                    </h3>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap shrink-0">
                    <span>{group.uncheckedCount} left</span>
                    {group.estimatedTotalChf > 0 ? (
                      <>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono">
                          ~{formatChf(group.estimatedTotalChf)}
                        </span>
                      </>
                    ) : null}
                  </div>
                </div>

                <ul className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {group.items.map((item) => {
                    const accent = getCategoryAccent(item.category);
                    const showAisleHeading =
                      group.isGrocery &&
                      !item.checked &&
                      item.category !== lastAisle;
                    if (!item.checked) {
                      lastAisle = item.category;
                    }

                    const timingText =
                      item.timing === 'today'
                        ? 'Today'
                        : item.timing === 'this_week'
                          ? 'This week'
                          : 'Anytime';

                    const isClaimedByMe = item.claimedBy === activeMember.name;
                    const isEditingPlace = editingPlaceId === item.id;
                    const suggestedPlaces = isEditingPlace
                      ? getSuggestedErrandPlaces(errands, item.place)
                      : [];

                    return (
                      <li key={item.id}>
                        {showAisleHeading ? (
                          <div className="px-4 pt-2.5 pb-1 text-[11px] font-semibold tracking-wide bg-slate-50/70 dark:bg-slate-900/40 flex items-center gap-1.5">
                            <span className={`w-2 h-2 rounded-full ${accent.dotClass}`} />
                            <span className={accent.textClass}>{item.category}</span>
                          </div>
                        ) : null}
                        <div className="px-4 py-2.5 flex items-center gap-3 min-h-[58px]">
                          <button
                            type="button"
                            onClick={() => onToggleErrand(item.id)}
                            aria-label={`${
                              item.checked ? 'Uncheck' : 'Check off'
                            } ${item.title}`}
                            className="min-h-[44px] min-w-[44px] -ml-2 flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <span
                              className={`w-6 h-6 rounded-lg border flex items-center justify-center transition-colors ${
                                item.checked
                                  ? 'bg-emerald-600 border-emerald-600 dark:bg-emerald-500 dark:border-emerald-500 text-white'
                                  : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900'
                              }`}
                            >
                              {item.checked ? <Check className="w-3.5 h-3.5" /> : null}
                            </span>
                          </button>

                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-sm font-medium leading-snug ${
                                item.checked
                                  ? 'line-through text-slate-400 dark:text-slate-500'
                                  : 'text-slate-900 dark:text-slate-100'
                              }`}
                            >
                              {item.title}
                              {item.quantity && item.unit ? (
                                <span className="ml-1.5 font-normal text-slate-500 dark:text-slate-400 tabular-nums">
                                  ({formatQuantity(item.quantity, item.unit)})
                                </span>
                              ) : null}
                            </p>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                              <span>{timingText}</span>
                              <span aria-hidden="true"> · </span>
                              <span>Added by {item.addedBy}</span>
                              {item.priceChf ? (
                                <>
                                  <span aria-hidden="true"> · </span>
                                  <span className="font-mono tabular-nums">
                                    {formatChf(item.priceChf)}
                                  </span>
                                </>
                              ) : null}
                            </p>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {!item.checked ? (
                              <button
                                type="button"
                                onClick={() => onClaimErrand(item.id)}
                                aria-label={
                                  item.claimedBy
                                    ? `Claimed by ${item.claimedBy} for ${item.title}`
                                    : `Claim ${item.title}`
                                }
                                className={`min-h-[40px] px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                                  item.claimedBy
                                    ? isClaimedByMe
                                      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                      : 'bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300'
                                    : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                                }`}
                              >
                                <Hand className="w-3.5 h-3.5" />
                                <span>
                                  {item.claimedBy
                                    ? item.claimedBy === activeMember.name
                                      ? 'Yours'
                                      : item.claimedBy
                                    : "I'll take it"}
                                </span>
                              </button>
                            ) : null}
                            <button
                              type="button"
                              onClick={() => openPlaceEditor(item)}
                              aria-label={`Change place for ${item.title}`}
                              aria-expanded={isEditingPlace}
                              title="Change collection place"
                              className={`min-h-[44px] min-w-[44px] rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                                isEditingPlace
                                  ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300'
                                  : 'text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                              }`}
                            >
                              <MapPin className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteErrand(item.id)}
                              aria-label={`Remove ${item.title}`}
                              className="min-h-[44px] min-w-[44px] rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {isEditingPlace ? (
                          <div className="px-4 pb-3 pt-2 bg-slate-50/80 dark:bg-slate-900/50 border-t border-slate-100 dark:border-slate-800/70 space-y-2">
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                commitPlaceChange(item.id, editingPlaceValue);
                              }}
                              className="flex items-center gap-2"
                            >
                              <label
                                htmlFor={`edit-place-${item.id}`}
                                className="sr-only"
                              >
                                Collection place for {item.title}
                              </label>
                              <input
                                id={`edit-place-${item.id}`}
                                type="text"
                                autoFocus
                                value={editingPlaceValue}
                                onChange={(e) => setEditingPlaceValue(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') {
                                    closePlaceEditor();
                                  }
                                }}
                                placeholder="Where to collect (e.g. Coop, Pharmacy)..."
                                className="flex-1 min-w-0 min-h-[38px] px-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                              />
                              <button
                                type="submit"
                                disabled={!editingPlaceValue.trim()}
                                aria-label="Save place"
                                className="min-h-[38px] px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-medium inline-flex items-center gap-1 transition-colors disabled:opacity-40 cursor-pointer shrink-0"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Move</span>
                              </button>
                              <button
                                type="button"
                                onClick={closePlaceEditor}
                                aria-label="Cancel place change"
                                className="min-h-[38px] min-w-[38px] rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                              >
                                <X className="w-4 h-4" />
                              </button>
                            </form>

                            {suggestedPlaces.length > 0 ? (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-0.5">
                                  Move to:
                                </span>
                                {suggestedPlaces.map((placeOption) => (
                                  <button
                                    key={placeOption}
                                    type="button"
                                    onClick={() =>
                                      commitPlaceChange(item.id, placeOption)
                                    }
                                    className="px-2.5 py-1 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:border-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors cursor-pointer"
                                  >
                                    {placeOption}
                                  </button>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
};
