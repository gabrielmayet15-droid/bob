import type {
  AisleCategory,
  ChatMessage,
  CookRecipe,
  ErrandItem,
  PantryItem,
  ParsedReviewItem,
  TripPlan,
} from '../types/bob';
import {
  clampConfidenceScore,
  getDaysAgo,
  getExpiryInfo,
  normalizeCookNowRecipes,
} from '../utils/pantryLogic';
import {
  extractClearNameFromEmail,
  extractNameFromDisplayName,
  fallbackNameFromEmail,
  sanitizeInferredName,
} from '../utils/nameFromEmail';

interface ReceiptApiResponse {
  store: string;
  date: string;
  overall_confidence?: number;
  rule_checks?: string;
  items: Array<{
    name: string;
    original_text: string;
    quantity: number;
    unit: string;
    category: AisleCategory;
    price: number;
    shelf_life_days: number;
    confidence_score?: number;
    rule_notes?: string;
  }>;
  error?: string;
}

interface IntentApiResponse {
  transcript?: string;
  overall_confidence?: number;
  rule_checks?: string;
  items: Array<{
    kind: 'pantry_add' | 'grocery_need' | 'errand';
    name: string;
    quantity: number;
    unit: string;
    category: AisleCategory;
    place: string;
    timing: 'today' | 'this_week' | 'anytime';
    estimated_price_chf?: number;
    shelf_life_days: number;
    confidence_score?: number;
    rule_notes?: string;
  }>;
  error?: string;
}

interface CookNowApiResponse {
  recipes: Array<{
    id: string;
    title: string;
    time_minutes: number;
    why_now: string;
    ingredients: Array<{
      name: string;
      amount: string;
      is_staple: boolean;
      pantry_item_id?: string;
      in_pantry: boolean;
      expiry_note?: string;
    }>;
    steps: string[];
    missing_optional_items: Array<{
      name: string;
      place: string;
      category: AisleCategory;
      price_chf?: number;
    }>;
  }>;
  error?: string;
}

interface TripPlanApiResponse {
  summary: string;
  estimated_minutes: number;
  stops: Array<{
    place: string;
    item_count: number;
    reason: string;
  }>;
  batch_nudge?: string;
  error?: string;
}

interface ChatApiResponse {
  reply: string;
  error?: string;
}

export async function parseReceiptWithGemini(
  imageBase64: string,
  mimeType: string
): Promise<{
  store: string;
  date: string;
  overallConfidence: number;
  ruleChecks?: string;
  items: ParsedReviewItem[];
}> {
  const res = await fetch('/api/ai/parse-receipt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64, mimeType }),
  });

  const data = (await res.json()) as ReceiptApiResponse;
  if (!res.ok || data.error) {
    throw new Error(data.error || 'Could not parse receipt.');
  }

  const items: ParsedReviewItem[] = (data.items ?? []).map((item, idx) => ({
    id: `rcp_${Date.now()}_${idx}`,
    kind: 'pantry_add',
    name: item.name,
    originalText: item.original_text,
    quantity: item.quantity || 1,
    unit: item.unit || 'pcs',
    category: item.category || 'Pantry',
    place: data.store || 'Migros',
    priceChf: item.price,
    timing: 'today',
    shelfLifeDays: item.shelf_life_days || 7,
    confidenceScore: clampConfidenceScore(item.confidence_score),
    ruleNotes: item.rule_notes,
    confirmed: true,
  }));

  return {
    store: data.store || 'Migros',
    date: data.date || new Date().toISOString().slice(0, 10),
    overallConfidence: clampConfidenceScore(data.overall_confidence),
    ruleChecks: data.rule_checks,
    items,
  };
}

export async function parseIntentWithGemini(
  transcript: string
): Promise<ParsedReviewItem[]> {
  const res = await fetch('/api/ai/parse-intent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ transcript }),
  });

  const data = (await res.json()) as IntentApiResponse;
  if (!res.ok || data.error) {
    throw new Error(data.error || 'Could not understand that note.');
  }

  return (data.items ?? []).map((item, idx) => ({
    id: `int_${Date.now()}_${idx}`,
    kind: item.kind,
    name: item.name,
    quantity: item.quantity || 1,
    unit: item.unit || 'pcs',
    category: item.category || 'Pantry',
    place: item.place || (item.kind === 'errand' ? 'Errands' : 'Migros'),
    priceChf: item.estimated_price_chf,
    timing: item.timing || 'today',
    shelfLifeDays: item.shelf_life_days || 7,
    confidenceScore: clampConfidenceScore(item.confidence_score),
    ruleNotes: item.rule_notes,
    confirmed: true,
  }));
}

export async function parseAudioWithGemini(
  audioBase64: string,
  mimeType: string
): Promise<{
  transcript: string;
  ruleChecks?: string;
  items: ParsedReviewItem[];
}> {
  const res = await fetch('/api/ai/parse-audio', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ audioBase64, mimeType }),
  });

  const data = (await res.json()) as IntentApiResponse;
  if (!res.ok || data.error) {
    throw new Error(data.error || 'Could not process audio recording.');
  }

  const items: ParsedReviewItem[] = (data.items ?? []).map((item, idx) => ({
    id: `aud_${Date.now()}_${idx}`,
    kind: item.kind,
    name: item.name,
    quantity: item.quantity || 1,
    unit: item.unit || 'pcs',
    category: item.category || 'Pantry',
    place: item.place || (item.kind === 'errand' ? 'Errands' : 'Migros'),
    priceChf: item.estimated_price_chf,
    timing: item.timing || 'today',
    shelfLifeDays: item.shelf_life_days || 7,
    confidenceScore: clampConfidenceScore(item.confidence_score),
    ruleNotes: item.rule_notes,
    confirmed: true,
  }));

  return {
    transcript: data.transcript || '',
    ruleChecks: data.rule_checks,
    items,
  };
}

export async function fetchCookNowRecipes(
  pantry: PantryItem[]
): Promise<CookRecipe[]> {
  const nowMs = Date.now();
  const payload = pantry.map((item) => {
    const info = getExpiryInfo(item, nowMs);
    return {
      id: item.id,
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      category: item.category,
      daysAgo: getDaysAgo(item.boughtAt, nowMs),
      daysLeft: info.daysLeft,
    };
  });

  const res = await fetch('/api/ai/cook-now', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pantryItems: payload,
      currentHour: new Date().getHours(),
    }),
  });

  const data = (await res.json()) as CookNowApiResponse;
  if (!res.ok || data.error) {
    throw new Error(data.error || 'Could not suggest meals right now.');
  }

  const mapped = (data.recipes ?? []).map((r, idx) => ({
    id: r.id || `meal_${idx}`,
    title: r.title,
    timeMinutes: r.time_minutes,
    whyNow: r.why_now,
    ingredients: r.ingredients.map((ing) => ({
      name: ing.name,
      amount: ing.amount,
      isStaple: ing.is_staple,
      pantryItemId: ing.pantry_item_id,
      inPantry: ing.in_pantry,
      expiryNote: ing.expiry_note,
    })),
    steps: r.steps,
    missingOptionalItems: (r.missing_optional_items ?? []).map((m) => ({
      name: m.name,
      place: m.place,
      category: m.category,
      priceChf: m.price_chf,
    })),
  }));

  return normalizeCookNowRecipes(mapped);
}

export async function refreshTripPlanWithGemini(
  errands: ErrandItem[],
  pantry: PantryItem[]
): Promise<TripPlan> {
  const nowMs = Date.now();
  const res = await fetch('/api/ai/trip-plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      errands: errands
        .filter((e) => !e.checked)
        .map((e) => ({
          title: e.title,
          place: e.place,
          timing: e.timing,
          checked: e.checked,
        })),
      pantryItems: pantry.map((p) => ({
        name: p.name,
        quantity: p.quantity,
        unit: p.unit,
        daysLeft: getExpiryInfo(p, nowMs).daysLeft,
      })),
    }),
  });

  const data = (await res.json()) as TripPlanApiResponse;
  if (!res.ok || data.error) {
    throw new Error(data.error || 'Could not refresh trip plan.');
  }

  return {
    summary: data.summary,
    estimatedMinutes: data.estimated_minutes,
    stops: (data.stops ?? []).map((s) => ({
      place: s.place,
      itemCount: s.item_count,
      reason: s.reason,
    })),
    batchNudge: data.batch_nudge,
    updatedAt: new Date().toISOString(),
    source: 'gemini',
  };
}

export async function askBobChatWithGemini(params: {
  messages: Array<Pick<ChatMessage, 'role' | 'text'>>;
  pantry: PantryItem[];
  errands: ErrandItem[];
  includeHouseholdContext: boolean;
  signal?: AbortSignal;
}): Promise<string> {
  const nowMs = Date.now();
  const res = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: params.signal,
    body: JSON.stringify({
      messages: params.messages.slice(-16),
      context: params.includeHouseholdContext
        ? {
            pantry: params.pantry.map((p) => ({
              name: p.name,
              quantity: p.quantity,
              unit: p.unit,
              daysLeft: getExpiryInfo(p, nowMs).daysLeft,
            })),
            errands: params.errands
              .filter((e) => !e.checked)
              .map((e) => ({
                title: e.title,
                place: e.place,
                timing: e.timing,
              })),
          }
        : null,
    }),
  });

  const data = (await res.json()) as ChatApiResponse;
  if (!res.ok || data.error) {
    throw new Error(data.error || 'Bob could not answer right now.');
  }
  return data.reply;
}

/**
 * Resolves a single default member name from the user's displayName and email.
 * Uses direct email recognition when unambiguous, and calls Bob's AI
 * (/api/ai/infer-name) when the email local-part is ambiguous or abbreviated.
 */
export async function resolveDefaultMemberName(params: {
  email?: string | null;
  displayName?: string | null;
}): Promise<string> {
  const fromDisplay = extractNameFromDisplayName(params.displayName);
  if (fromDisplay) return fromDisplay;

  const clearFromEmail = extractClearNameFromEmail(params.email);
  if (clearFromEmail) return clearFromEmail;

  const fallback = fallbackNameFromEmail(params.email, params.displayName);
  if (!params.email?.trim()) return fallback;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch('/api/ai/infer-name', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        email: params.email.trim(),
        displayName: params.displayName?.trim() || '',
      }),
    });
    if (!res.ok) return fallback;
    const data = (await res.json()) as { name?: string };
    return sanitizeInferredName(data.name, fallback);
  } catch {
    return fallback;
  } finally {
    window.clearTimeout(timer);
  }
}
