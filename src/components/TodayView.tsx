import React from 'react';
import {
  ArrowRight,
  ChefHat,
  Check,
  Clock,
  MapPin,
  MessageCircle,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  BobSuggestion,
  PantryItem,
  TripPlan,
} from '../types/bob';
import {
  formatQuantity,
  getCategoryAccent,
  getExpiryInfo,
  sortPantryByUrgency,
} from '../utils/pantryLogic';
import { BobMark } from './BobMark';

interface TodayViewProps {
  suggestion: BobSuggestion | null;
  tripPlan: TripPlan;
  pantry: PantryItem[];
  isAfterFourPm: boolean;
  isRefreshingTrip: boolean;
  tripError: string | null;
  onAcceptSuggestion: () => void;
  onDismissSuggestion: () => void;
  onOpenCookNow: () => void;
  onOpenErrands: (openMap?: boolean) => void;
  onOpenPantry: () => void;
  onOpenChat: () => void;
  onRefreshTrip: () => void;
}

const STOP_NUMBER_COLORS = [
  'text-indigo-600 dark:text-indigo-400',
  'text-sky-600 dark:text-sky-400',
  'text-emerald-600 dark:text-emerald-400',
  'text-amber-600 dark:text-amber-400',
];

export const TodayView: React.FC<TodayViewProps> = ({
  suggestion,
  tripPlan,
  pantry,
  isAfterFourPm,
  isRefreshingTrip,
  tripError,
  onAcceptSuggestion,
  onDismissSuggestion,
  onOpenCookNow,
  onOpenErrands,
  onOpenPantry,
  onOpenChat,
  onRefreshTrip,
}) => {
  const nowMs = Date.now();
  const urgentItems = sortPantryByUrgency(pantry, nowMs).slice(0, 6);
  const urgentCount = urgentItems.filter(
    (item) => getExpiryInfo(item, nowMs).daysLeft <= 2
  ).length;

  return (
    <div className="space-y-6">
      {/* Top 2-column desktop split: Bob Suggests + Cook Now + Ask Bob on left, Today's Trip on right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-7 space-y-5">
          {/* Bob Suggests — Simulated lock-screen notification card */}
          {suggestion && !suggestion.dismissed ? (
            <section
              aria-label="Bob suggestion"
              className="rounded-3xl bg-gradient-to-br from-white via-sky-50/40 to-emerald-50/50 dark:from-[#171C22] dark:via-sky-950/20 dark:to-emerald-950/20 border border-sky-200/80 dark:border-slate-800 p-4 sm:p-5 shadow-xs"
            >
              <div className="flex items-start gap-3.5">
                <BobMark size={38} className="shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-semibold text-sky-700 dark:text-sky-300">
                      Bob suggests
                    </span>
                    <span>Just now</span>
                  </div>
                  <p className="mt-1.5 text-[15px] leading-relaxed text-slate-900 dark:text-slate-100">
                    {suggestion.message}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    {suggestion.detail}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    {suggestion.itemsToAdd.length > 0 ? (
                      <button
                        type="button"
                        onClick={onAcceptSuggestion}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
                      >
                        <Check className="w-4 h-4" />
                        <span>Yes, add to list</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onOpenCookNow}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
                      >
                        <ChefHat className="w-4 h-4" />
                        <span>See meal ideas</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onDismissSuggestion}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-white/90 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-sm font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                      <span>Dismiss</span>
                    </button>
                  </div>
                </div>
              </div>
            </section>
          ) : null}

          {/* Cook Now — Prominent CTA, emphasized after 4 PM */}
          <section
            aria-label="Cook Now"
            className={`rounded-3xl p-5 border transition-colors shadow-xs ${
              isAfterFourPm
                ? 'bg-gradient-to-br from-emerald-600 via-teal-600 to-sky-600 border-emerald-500 text-white'
                : 'bg-gradient-to-br from-white via-amber-50/40 to-orange-50/40 dark:from-[#171C22] dark:via-amber-950/15 dark:to-orange-950/15 border-amber-200/80 dark:border-slate-800 text-slate-900 dark:text-slate-100'
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p
                  className={`text-xs font-medium ${
                    isAfterFourPm
                      ? 'text-emerald-50'
                      : 'text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {isAfterFourPm
                    ? 'Evening kitchen check'
                    : 'From what you already have'}
                  {' · '}
                  <span className="tabular-nums">
                    {urgentCount} {urgentCount === 1 ? 'item' : 'items'} to use soon
                  </span>
                </p>
                <h2 className="text-xl font-semibold tracking-tight text-balance">
                  {isAfterFourPm
                    ? 'Ready to cook dinner with what’s at home?'
                    : 'Turn expiring ingredients into tonight’s meal'}
                </h2>
              </div>
              <button
                type="button"
                onClick={onOpenCookNow}
                className={`min-h-[48px] px-5 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer shadow-xs ${
                  isAfterFourPm
                    ? 'bg-white text-emerald-900 hover:bg-emerald-50'
                    : 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white'
                }`}
              >
                <ChefHat className="w-4 h-4" />
                <span>Cook Now</span>
              </button>
            </div>
          </section>

          {/* Universal Ask Bob Shortcut Card */}
          <section
            aria-label="Ask Bob anything"
            className="rounded-3xl bg-gradient-to-r from-violet-50/80 via-indigo-50/60 to-sky-50/70 dark:from-violet-950/25 dark:via-indigo-950/20 dark:to-sky-950/20 border border-violet-200/80 dark:border-slate-800 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-violet-600 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                <Sparkles className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Ask Bob any question
                </h2>
                <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                  Physics, travel, coding, nutrition, or ideas from your pantry—all in one chat.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onOpenChat}
              className="min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer shadow-xs"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Ask Bob</span>
            </button>
          </section>
        </div>

        {/* Today's Trip Card */}
        <section
          aria-label="Today's trip"
          className="lg:col-span-5 rounded-3xl bg-white dark:bg-[#171C22] border border-slate-200/90 dark:border-slate-800 p-5 shadow-xs"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Today’s trip
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                {tripPlan.stops.length > 0
                  ? `${tripPlan.stops.length} stops · ~${tripPlan.estimatedMinutes} min`
                  : 'All clear'}
              </p>
            </div>
            <button
              type="button"
              onClick={onRefreshTrip}
              disabled={isRefreshingTrip}
              aria-label="Refresh trip plan with Bob"
              className="min-h-[44px] min-w-[44px] px-3 rounded-xl text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/50 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRefreshingTrip ? 'animate-spin' : ''}`}
              />
              <span>Optimize</span>
            </button>
          </div>

          {tripError ? (
            <p className="mt-2 text-xs text-rose-700 dark:text-rose-400">
              {tripError}
            </p>
          ) : null}

          <p className="mt-3 text-sm font-medium text-slate-800 dark:text-slate-200">
            {tripPlan.summary}
          </p>

          {tripPlan.stops.length > 0 ? (
            <ol className="mt-4 divide-y divide-slate-100 dark:divide-slate-800/80">
              {tripPlan.stops.map((stop, index) => (
                <li
                  key={stop.place}
                  className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className={`font-mono text-xs font-bold tabular-nums mt-0.5 ${
                        STOP_NUMBER_COLORS[index % STOP_NUMBER_COLORS.length]
                      }`}
                    >
                      0{index + 1}.
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                        {stop.place}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {stop.reason}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums shrink-0 mt-0.5">
                    {stop.itemCount} {stop.itemCount === 1 ? 'item' : 'items'}
                  </span>
                </li>
              ))}
            </ol>
          ) : null}

          {tripPlan.batchNudge ? (
            <p className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <MapPin className="w-3.5 h-3.5 inline-block mr-1 -mt-0.5 text-emerald-600 dark:text-emerald-400" />
              {tripPlan.batchNudge}
            </p>
          ) : null}

          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onOpenErrands(false)}
              className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold inline-flex items-center justify-between transition-colors cursor-pointer"
            >
              <span>Errands</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onOpenErrands(true)}
              className="min-h-[44px] px-3.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-xs font-semibold inline-flex items-center justify-between transition-colors cursor-pointer"
            >
              <span>Trip map</span>
              <MapPin className="w-4 h-4" />
            </button>
          </div>
        </section>
      </div>

      {/* Use Soon Pantry Strip */}
      <section aria-label="Use soon">
        <div className="flex items-center justify-between gap-4 mb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Use soon
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Sorted by freshness so nothing gets forgotten
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenPantry}
            className="min-h-[44px] px-3 text-sm font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            View all pantry
          </button>
        </div>

        {urgentItems.length === 0 ? (
          <div className="rounded-2xl bg-white dark:bg-[#171C22] border border-slate-200/90 dark:border-slate-800 p-6 text-center text-sm text-slate-500 dark:text-slate-400">
            Your pantry is empty. Tap Add to scan a receipt or speak what you bought.
          </div>
        ) : (
          <div className="flex lg:grid lg:grid-cols-3 gap-3 overflow-x-auto no-scrollbar pb-1">
            {urgentItems.map((item) => {
              const expiry = getExpiryInfo(item, nowMs);
              const accent = getCategoryAccent(item.category);
              const statusTextClass =
                expiry.status === 'urgent'
                  ? 'text-rose-700 dark:text-rose-400 font-medium'
                  : expiry.status === 'soon'
                    ? 'text-amber-700 dark:text-amber-400 font-medium'
                    : 'text-emerald-700 dark:text-emerald-400 font-medium';

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={onOpenPantry}
                  className="min-w-[215px] lg:min-w-0 text-left rounded-2xl bg-white dark:bg-[#171C22] border border-slate-200/90 dark:border-slate-800 hover:border-sky-300 dark:hover:border-sky-700 p-4 transition-colors shrink-0 cursor-pointer shadow-xs"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className={statusTextClass}>
                      <Clock className="w-3.5 h-3.5 inline-block mr-1 -mt-0.5" />
                      {expiry.label}
                    </span>
                    <span className="text-slate-400 dark:text-slate-500 tabular-nums">
                      {formatQuantity(item.quantity, item.unit)}
                    </span>
                  </div>
                  <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {item.name}
                  </p>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${accent.dotClass}`} />
                    <span>{item.category} · {expiry.boughtLabel}</span>
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
