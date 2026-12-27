import type {
  AisleCategory,
  BobSuggestion,
  BobWorkspaceState,
  CookRecipe,
  ErrandItem,
  PantryItem,
  ParsedReviewItem,
  TripPlan,
  TripStop,
} from '../types/bob';

export const AISLE_ORDER: AisleCategory[] = [
  'Produce',
  'Bakery',
  'Meat & Fish',
  'Dairy',
  'Pantry',
  'Frozen',
  'Household',
  'Other',
];

const GROCERY_STORE_NAMES = new Set([
  'migros',
  'coop',
  'lidl',
  'aldi',
  'denner',
  'spar',
  'manor food',
  'globus',
  'grocery',
  'supermarket',
]);

export function isGroceryPlace(place: string): boolean {
  return GROCERY_STORE_NAMES.has(place.trim().toLowerCase());
}

export function getAisleRank(category: AisleCategory): number {
  const idx = AISLE_ORDER.indexOf(category);
  return idx === -1 ? AISLE_ORDER.length : idx;
}

export interface CategoryAccent {
  dotClass: string;
  textClass: string;
  softBgClass: string;
  pinHex: string;
}

const CATEGORY_ACCENTS: Record<AisleCategory, CategoryAccent> = {
  Produce: {
    dotClass: 'bg-emerald-500',
    textClass: 'text-emerald-700 dark:text-emerald-300',
    softBgClass: 'bg-emerald-50/75 dark:bg-emerald-950/35',
    pinHex: '#10b981',
  },
  Bakery: {
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-700 dark:text-amber-300',
    softBgClass: 'bg-amber-50/75 dark:bg-amber-950/35',
    pinHex: '#f59e0b',
  },
  'Meat & Fish': {
    dotClass: 'bg-rose-500',
    textClass: 'text-rose-700 dark:text-rose-300',
    softBgClass: 'bg-rose-50/75 dark:bg-rose-950/35',
    pinHex: '#f43f5e',
  },
  Dairy: {
    dotClass: 'bg-sky-500',
    textClass: 'text-sky-700 dark:text-sky-300',
    softBgClass: 'bg-sky-50/75 dark:bg-sky-950/35',
    pinHex: '#0ea5e9',
  },
  Pantry: {
    dotClass: 'bg-orange-500',
    textClass: 'text-orange-700 dark:text-orange-300',
    softBgClass: 'bg-orange-50/75 dark:bg-orange-950/35',
    pinHex: '#f97316',
  },
  Frozen: {
    dotClass: 'bg-cyan-500',
    textClass: 'text-cyan-700 dark:text-cyan-300',
    softBgClass: 'bg-cyan-50/75 dark:bg-cyan-950/35',
    pinHex: '#06b6d4',
  },
  Household: {
    dotClass: 'bg-violet-500',
    textClass: 'text-violet-700 dark:text-violet-300',
    softBgClass: 'bg-violet-50/75 dark:bg-violet-950/35',
    pinHex: '#8b5cf6',
  },
  Other: {
    dotClass: 'bg-indigo-500',
    textClass: 'text-indigo-700 dark:text-indigo-300',
    softBgClass: 'bg-indigo-50/75 dark:bg-indigo-950/35',
    pinHex: '#6366f1',
  },
};

export function getCategoryAccent(category: AisleCategory): CategoryAccent {
  return CATEGORY_ACCENTS[category] ?? CATEGORY_ACCENTS.Other;
}

export function clampConfidenceScore(score?: number): number {
  if (typeof score !== 'number' || Number.isNaN(score)) return 88;
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function formatConfidenceSummary(score?: number): {
  score: number;
  label: string;
  tier: 'high' | 'medium' | 'review';
  textClass: string;
} {
  const clean = clampConfidenceScore(score);
  if (clean >= 85) {
    return {
      score: clean,
      label: `${clean}% match`,
      tier: 'high',
      textClass: 'text-emerald-700 dark:text-emerald-400',
    };
  }
  if (clean >= 65) {
    return {
      score: clean,
      label: `${clean}% likely`,
      tier: 'medium',
      textClass: 'text-sky-700 dark:text-sky-400',
    };
  }
  return {
    score: clean,
    label: `${clean}% check`,
    tier: 'review',
    textClass: 'text-amber-700 dark:text-amber-400',
  };
}

export function normalizeCookNowRecipes(recipes: CookRecipe[]): CookRecipe[] {
  return recipes.slice(0, 3).map((r, idx) => ({
    ...r,
    id: r.id || `meal_${idx + 1}`,
    timeMinutes: Math.max(5, Math.round(r.timeMinutes || 20)),
    steps: Array.isArray(r.steps) ? r.steps.slice(0, 6) : [],
    missingOptionalItems: Array.isArray(r.missingOptionalItems)
      ? r.missingOptionalItems
      : [],
  }));
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export function getDaysAgo(isoDate: string, nowMs: number = Date.now()): number {
  const boughtMs = new Date(isoDate).getTime();
  if (Number.isNaN(boughtMs)) return 0;
  return Math.max(0, Math.floor((nowMs - boughtMs) / MS_PER_DAY));
}

export interface ExpiryInfo {
  daysAgo: number;
  daysLeft: number;
  status: 'urgent' | 'soon' | 'fresh';
  label: string;
  boughtLabel: string;
}

export function getExpiryInfo(
  item: Pick<PantryItem, 'boughtAt' | 'shelfLifeDays'>,
  nowMs: number = Date.now()
): ExpiryInfo {
  const daysAgo = getDaysAgo(item.boughtAt, nowMs);
  const daysLeft = item.shelfLifeDays - daysAgo;

  let status: ExpiryInfo['status'] = 'fresh';
  if (daysLeft <= 1) {
    status = 'urgent';
  } else if (daysLeft <= 3) {
    status = 'soon';
  }

  let label: string;
  if (daysLeft < 0) {
    label = `Past by ${Math.abs(daysLeft)}d`;
  } else if (daysLeft === 0) {
    label = 'Expires today';
  } else if (daysLeft === 1) {
    label = 'Expires tomorrow';
  } else if (daysLeft <= 7) {
    label = `${daysLeft}d left`;
  } else {
    label = `Fresh · ${daysLeft}d`;
  }

  const boughtLabel =
    daysAgo === 0
      ? 'Bought today'
      : daysAgo === 1
        ? 'Bought yesterday'
        : `Bought ${daysAgo}d ago`;

  return { daysAgo, daysLeft, status, label, boughtLabel };
}

export function sortPantryByUrgency(
  items: PantryItem[],
  nowMs: number = Date.now()
): PantryItem[] {
  return [...items].sort((a, b) => {
    const infoA = getExpiryInfo(a, nowMs);
    const infoB = getExpiryInfo(b, nowMs);
    if (infoA.daysLeft !== infoB.daysLeft) {
      return infoA.daysLeft - infoB.daysLeft;
    }
    return a.name.localeCompare(b.name);
  });
}

export interface ErrandPlaceGroup {
  place: string;
  isGrocery: boolean;
  items: ErrandItem[];
  uncheckedCount: number;
  estimatedTotalChf: number;
}

export function groupErrandsByPlace(errands: ErrandItem[]): ErrandPlaceGroup[] {
  const byPlace = new Map<string, ErrandItem[]>();

  for (const item of errands) {
    const place = item.place.trim() || 'General';
    const list = byPlace.get(place) ?? [];
    list.push(item);
    byPlace.set(place, list);
  }

  const groups: ErrandPlaceGroup[] = [];

  for (const [place, items] of byPlace.entries()) {
    const grocery = isGroceryPlace(place);
    const sorted = [...items].sort((a, b) => {
      if (a.checked !== b.checked) {
        return a.checked ? 1 : -1;
      }
      if (grocery) {
        const rankDiff = getAisleRank(a.category) - getAisleRank(b.category);
        if (rankDiff !== 0) return rankDiff;
      }
      return a.title.localeCompare(b.title);
    });

    const unchecked = sorted.filter((i) => !i.checked);
    const estimatedTotalChf = unchecked.reduce(
      (sum, item) => sum + (item.priceChf ?? 0),
      0
    );

    groups.push({
      place,
      isGrocery: grocery,
      items: sorted,
      uncheckedCount: unchecked.length,
      estimatedTotalChf: Math.round(estimatedTotalChf * 20) / 20,
    });
  }

  return groups.sort((a, b) => {
    if ((a.uncheckedCount > 0) !== (b.uncheckedCount > 0)) {
      return a.uncheckedCount > 0 ? -1 : 1;
    }
    const todayA = a.items.filter((i) => !i.checked && i.timing === 'today').length;
    const todayB = b.items.filter((i) => !i.checked && i.timing === 'today').length;
    if (todayA !== todayB) return todayB - todayA;
    if (a.isGrocery !== b.isGrocery) return a.isGrocery ? -1 : 1;
    return b.uncheckedCount - a.uncheckedCount;
  });
}

const DEFAULT_SUGGESTED_PLACES = [
  'Migros',
  'Coop',
  'Aldi',
  'Lidl',
  'Pharmacy',
  'Post Office',
];

/** Update the collection place of a single errand, ignoring blank values. */
export function updateErrandPlace(
  errands: ErrandItem[],
  id: string,
  nextPlace: string
): ErrandItem[] {
  const trimmed = nextPlace.trim();
  if (!trimmed) return errands;
  return errands.map((item) =>
    item.id === id ? { ...item, place: trimmed } : item
  );
}

/** Collect deduplicated errand places (existing first, then common defaults). */
export function getSuggestedErrandPlaces(
  errands: ErrandItem[],
  excludePlace?: string
): string[] {
  const excluded = excludePlace?.trim().toLowerCase() ?? '';
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of [...errands.map((e) => e.place), ...DEFAULT_SUGGESTED_PLACES]) {
    const trimmed = raw.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || key === excluded || seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }

  return result;
}

export function formatChf(amount: number): string {
  return `CHF ${amount.toFixed(2)}`;
}

export function formatQuantity(quantity: number, unit: string): string {
  const cleanQty = Number.isInteger(quantity)
    ? String(quantity)
    : quantity.toFixed(1).replace(/\.0$/, '');
  const normalizedUnit =
    quantity === 1 && unit === 'pcs' ? 'pc' : unit;
  return normalizedUnit ? `${cleanQty} ${normalizedUnit}` : cleanQty;
}

export function decrementPantryItem(
  items: PantryItem[],
  itemId: string
): { nextPantry: PantryItem[]; removed: PantryItem | null } {
  let removed: PantryItem | null = null;
  const nextPantry: PantryItem[] = [];

  for (const item of items) {
    if (item.id !== itemId) {
      nextPantry.push(item);
      continue;
    }

    const step =
      item.unit === 'g' && item.quantity >= 200
        ? Math.round(item.quantity / 2)
        : item.unit === 'L' || item.unit === 'l'
          ? 0.25
          : item.unit === 'pcs' || item.quantity > 1
            ? 1
            : item.quantity * 0.5;

    const nextQty = Math.round((item.quantity - step) * 100) / 100;
    if (nextQty <= 0.05) {
      removed = item;
    } else {
      nextPantry.push({ ...item, quantity: nextQty });
    }
  }

  return { nextPantry, removed };
}

export function finishPantryItem(
  state: BobWorkspaceState,
  itemId: string,
  memberName: string,
  nowIso: string = new Date().toISOString()
): BobWorkspaceState {
  const target = state.pantry.find((i) => i.id === itemId);
  if (!target) return state;

  const nextPantry = state.pantry.filter((i) => i.id !== itemId);

  const alreadyOnErrands = state.errands.some(
    (e) =>
      !e.checked &&
      e.title.trim().toLowerCase() === target.name.trim().toLowerCase()
  );

  let nextErrands = state.errands;
  if (!alreadyOnErrands) {
    const newErrand: ErrandItem = {
      id: `err_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title: target.name,
      type: 'grocery',
      place: target.store || 'Migros',
      category: target.category,
      quantity: 1,
      unit: target.unit === 'g' || target.unit === 'ml' ? 'pack' : target.unit,
      priceChf: target.priceChf,
      timing: 'today',
      checked: false,
      addedBy: memberName,
      claimedBy: null,
      createdAt: nowIso,
    };
    nextErrands = [newErrand, ...state.errands];
  }

  return {
    ...state,
    pantry: nextPantry,
    errands: nextErrands,
    lastSyncedAt: nowIso,
  };
}

export function applyReviewActions(
  state: BobWorkspaceState,
  items: ParsedReviewItem[],
  memberName: string,
  nowIso: string = new Date().toISOString()
): BobWorkspaceState {
  const confirmed = items.filter((item) => item.confirmed && item.name.trim());
  if (confirmed.length === 0) return state;

  const newPantry: PantryItem[] = [];
  const newErrands: ErrandItem[] = [];

  for (const item of confirmed) {
    const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    if (item.kind === 'pantry_add') {
      newPantry.push({
        id: `pan_${uid}`,
        name: item.name.trim(),
        quantity: item.quantity || 1,
        unit: item.unit || 'pcs',
        category: item.category || 'Pantry',
        boughtAt: nowIso,
        shelfLifeDays: Math.max(1, item.shelfLifeDays || 7),
        store: item.place || 'Migros',
        priceChf: item.priceChf,
        addedBy: memberName,
      });
    } else {
      newErrands.push({
        id: `err_${uid}`,
        title: item.name.trim(),
        type: item.kind === 'grocery_need' ? 'grocery' : 'errand',
        place: item.place?.trim() || (item.kind === 'grocery_need' ? 'Migros' : 'Errands'),
        category: item.category || (item.kind === 'grocery_need' ? 'Pantry' : 'Other'),
        quantity: item.quantity || 1,
        unit: item.unit || 'pcs',
        priceChf: item.priceChf,
        timing: item.timing || 'today',
        checked: false,
        addedBy: memberName,
        claimedBy: null,
        createdAt: nowIso,
      });
    }
  }

  return {
    ...state,
    pantry: [...newPantry, ...state.pantry],
    errands: [...newErrands, ...state.errands],
    lastSyncedAt: nowIso,
  };
}

export function buildLocalTripPlan(
  errands: ErrandItem[],
  pantry: PantryItem[],
  nowIso: string = new Date().toISOString()
): TripPlan {
  const uncheckedToday = errands.filter((e) => !e.checked && e.timing === 'today');
  const pool = uncheckedToday.length > 0 ? uncheckedToday : errands.filter((e) => !e.checked);

  if (pool.length === 0) {
    return {
      summary: 'Nothing on the books today. Enjoy the quiet.',
      estimatedMinutes: 0,
      stops: [],
      updatedAt: nowIso,
      source: 'local',
    };
  }

  const placeMap = new Map<string, ErrandItem[]>();
  for (const item of pool) {
    const list = placeMap.get(item.place) ?? [];
    list.push(item);
    placeMap.set(item.place, list);
  }

  const places = Array.from(placeMap.keys()).sort((a, b) => {
    const grocA = isGroceryPlace(a);
    const grocB = isGroceryPlace(b);
    if (grocA !== grocB) return grocA ? 1 : -1;
    return a.localeCompare(b);
  });

  const stops: TripStop[] = places.slice(0, 4).map((place) => {
    const count = placeMap.get(place)?.length ?? 0;
    const reason = isGroceryPlace(place)
      ? 'Finish here so chilled items stay fresh'
      : 'Quick drop-in before groceries';
    return { place, itemCount: count, reason };
  });

  const estimatedMinutes = Math.min(
    75,
    Math.max(15, stops.length * 10 + pool.length * 2)
  );
  const summary = `${stops.map((s) => s.place).join(' + ')} · ~${estimatedMinutes} min`;

  let batchNudge: string | undefined;
  const hasMigros = places.some((p) => p.toLowerCase() === 'migros');
  const coopItems = errands.filter(
    (e) => !e.checked && e.place.toLowerCase() === 'coop'
  );
  const lowOatOrCoffee = pantry.find(
    (p) =>
      p.quantity <= 0.2 &&
      (p.name.toLowerCase().includes('oat') ||
        p.name.toLowerCase().includes('milk'))
  );

  if (hasMigros && coopItems.length > 0) {
    batchNudge = `While you're out near Migros, you could also grab ${coopItems[0].title} (${coopItems[0].place}) in the same loop.`;
  } else if (hasMigros && lowOatOrCoffee) {
    batchNudge = `While you're at Migros, grab fresh ${lowOatOrCoffee.name}—you're down to ${formatQuantity(lowOatOrCoffee.quantity, lowOatOrCoffee.unit)}.`;
  }

  return {
    summary,
    estimatedMinutes,
    stops,
    batchNudge,
    updatedAt: nowIso,
    source: 'local',
  };
}

export function deriveGentleSuggestion(
  pantry: PantryItem[],
  errands: ErrandItem[],
  nowMs: number = Date.now()
): BobSuggestion | null {
  const lowItems = pantry.filter((p) => {
    if (p.lowThreshold !== undefined && p.quantity <= p.lowThreshold) return true;
    if ((p.unit === 'L' || p.unit === 'l') && p.quantity <= 0.15) return true;
    return false;
  });

  const missingCoffee = !pantry.some((p) =>
    p.name.toLowerCase().includes('coffee')
  ) && !errands.some((e) => !e.checked && e.title.toLowerCase().includes('coffee'));

  if (lowItems.length > 0) {
    const first = lowItems[0];
    const alreadyAdded = errands.some(
      (e) => !e.checked && e.title.toLowerCase().includes(first.name.toLowerCase())
    );
    if (!alreadyAdded) {
      return {
        id: `sug_${first.id}`,
        message: missingCoffee
          ? `Looks like you're almost out of ${first.name} and coffee beans. Want me to add both to today's list?`
          : `Looks like you're down to the last splash of ${first.name}. Add it to today's Migros run?`,
        detail: `${formatQuantity(first.quantity, first.unit)} left in pantry`,
        itemsToAdd: missingCoffee
          ? [
              {
                title: first.name,
                place: first.store || 'Migros',
                category: first.category,
                priceChf: first.priceChf ?? 2.6,
                quantity: 1,
                unit: 'L',
              },
              {
                title: 'Coffee Beans (Bio)',
                place: 'Migros',
                category: 'Pantry',
                priceChf: 8.9,
                quantity: 1,
                unit: 'pack',
              },
            ]
          : [
              {
                title: first.name,
                place: first.store || 'Migros',
                category: first.category,
                priceChf: first.priceChf ?? 2.6,
                quantity: 1,
                unit: first.unit,
              },
            ],
      };
    }
  }

  const urgent = sortPantryByUrgency(pantry, nowMs).find(
    (p) => getExpiryInfo(p, nowMs).daysLeft <= 1
  );
  if (urgent) {
    return {
      id: `sug_cook_${urgent.id}`,
      message: `Your ${urgent.name} is best used by tomorrow. Need a quick dinner idea with what's already at home?`,
      detail: getExpiryInfo(urgent, nowMs).label,
      itemsToAdd: [],
    };
  }

  return null;
}
