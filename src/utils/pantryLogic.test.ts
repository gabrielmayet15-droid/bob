import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedState } from '../data/seed';
import {
  applyReviewActions,
  buildLocalTripPlan,
  clampConfidenceScore,
  decrementPantryItem,
  finishPantryItem,
  formatConfidenceSummary,
  formatQuantity,
  getCategoryAccent,
  getExpiryInfo,
  getSuggestedErrandPlaces,
  groupErrandsByPlace,
  normalizeCookNowRecipes,
  updateErrandPlace,
} from './pantryLogic';

test('supermarket aisle ordering groups Migros items in exact aisle sequence and sinks checked items', () => {
  const state = createSeedState(Date.UTC(2026, 4, 10, 12, 0, 0));
  const toggled = state.errands.map((e) =>
    e.id === 'err_coriander' ? { ...e, checked: true } : e
  );
  const groups = groupErrandsByPlace(toggled);
  const migros = groups.find((g) => g.place === 'Migros');
  assert.ok(migros, 'Migros group should exist');

  const uncheckedCategories = migros.items
    .filter((i) => !i.checked)
    .map((i) => i.category);
  assert.deepEqual(uncheckedCategories, ['Bakery', 'Dairy', 'Pantry', 'Household']);

  const lastItem = migros.items[migros.items.length - 1];
  assert.equal(lastItem.id, 'err_coriander');
  assert.equal(lastItem.checked, true);
});

test('finishing a pantry item removes it and adds it once to Errands', () => {
  const now = Date.UTC(2026, 4, 10, 12, 0, 0);
  const state = createSeedState(now);
  const next = finishPantryItem(state, 'pan_milk', 'Mia', new Date(now).toISOString());

  assert.equal(
    next.pantry.some((p) => p.id === 'pan_milk'),
    false
  );
  const addedErrand = next.errands.find(
    (e) => e.title === 'Bio Vollmilch' && !e.checked
  );
  assert.ok(addedErrand, 'Finished milk should appear on Errands');
  assert.equal(addedErrand.addedBy, 'Mia');
  assert.equal(addedErrand.place, 'Migros');
});

test('decrementing pantry item reduces quantity and removes when depleted', () => {
  const state = createSeedState(Date.UTC(2026, 4, 10, 12, 0, 0));
  const step1 = decrementPantryItem(state.pantry, 'pan_avocado');
  const avoAfter = step1.nextPantry.find((p) => p.id === 'pan_avocado');
  assert.equal(avoAfter?.quantity, 1);
  assert.equal(formatQuantity(avoAfter!.quantity, avoAfter!.unit), '1 pc');

  const step2 = decrementPantryItem(step1.nextPantry, 'pan_avocado');
  assert.equal(
    step2.nextPantry.some((p) => p.id === 'pan_avocado'),
    false
  );
  assert.equal(step2.removed?.id, 'pan_avocado');
});

test('applying review actions routes pantry_add to pantry and errands to errands', () => {
  const state = createSeedState(Date.UTC(2026, 4, 10, 12, 0, 0));
  const next = applyReviewActions(
    state,
    [
      {
        id: 'r1',
        kind: 'pantry_add',
        name: 'Fresh Basil',
        quantity: 1,
        unit: 'pot',
        category: 'Produce',
        place: 'Migros',
        timing: 'today',
        shelfLifeDays: 6,
        confidenceScore: 95,
        confirmed: true,
      },
      {
        id: 'r2',
        kind: 'errand',
        name: 'Collect dry cleaning',
        quantity: 1,
        unit: 'pcs',
        category: 'Other',
        place: 'Textilreinigung',
        timing: 'today',
        shelfLifeDays: 7,
        confidenceScore: 91,
        confirmed: true,
      },
    ],
    'Lukas'
  );

  assert.equal(next.pantry[0].name, 'Fresh Basil');
  assert.equal(next.errands[0].title, 'Collect dry cleaning');
  assert.equal(next.errands[0].type, 'errand');
});

test('local trip plan puts non-grocery stops before grocery stores', () => {
  const state = createSeedState(Date.UTC(2026, 4, 10, 12, 0, 0));
  const plan = buildLocalTripPlan(state.errands, state.pantry);
  assert.ok(plan.stops.length >= 2);
  const lastStop = plan.stops[plan.stops.length - 1];
  assert.equal(lastStop.place, 'Migros');
});

test('expiry urgency labels reflect urgent, soon, and fresh accurately', () => {
  const base = Date.UTC(2026, 4, 10, 12, 0, 0);
  const state = createSeedState(base);
  const chicken = state.pantry.find((p) => p.id === 'pan_chicken')!;
  const rice = state.pantry.find((p) => p.id === 'pan_rice')!;

  assert.equal(getExpiryInfo(chicken, base).status, 'urgent');
  assert.equal(getExpiryInfo(rice, base).status, 'fresh');
});

test('confidence grading clamps scores and maps tiers accurately', () => {
  assert.equal(clampConfidenceScore(140), 100);
  assert.equal(clampConfidenceScore(-5), 0);
  assert.equal(formatConfidenceSummary(94).tier, 'high');
  assert.equal(formatConfidenceSummary(74).tier, 'medium');
  assert.equal(formatConfidenceSummary(42).tier, 'review');
  assert.ok(getCategoryAccent('Dairy').pinHex.startsWith('#'));
});

test('normalizeCookNowRecipes enforces at most 3 recipes with valid defaults', () => {
  const sample = Array.from({ length: 4 }, (_, i) => ({
    id: `m_${i}`,
    title: `Meal ${i}`,
    timeMinutes: 15 + i * 5,
    whyNow: 'Uses expiring items',
    ingredients: [],
    steps: ['Step 1', 'Step 2'],
    missingOptionalItems: [],
  }));
  const normalized = normalizeCookNowRecipes(sample);
  assert.equal(normalized.length, 3);
  assert.equal(normalized[0].id, 'm_0');
});

test('updateErrandPlace moves errand to a new trimmed place and ignores blank input', () => {
  const state = createSeedState(Date.UTC(2026, 4, 10, 12, 0, 0));
  const target = state.errands[0];
  assert.ok(target);

  const unchanged = updateErrandPlace(state.errands, target.id, '   ');
  assert.equal(
    unchanged.find((e) => e.id === target.id)?.place,
    target.place
  );

  const moved = updateErrandPlace(state.errands, target.id, '  Aldi  ');
  assert.equal(moved.find((e) => e.id === target.id)?.place, 'Aldi');

  const groups = groupErrandsByPlace(moved);
  const aldiGroup = groups.find((g) => g.place === 'Aldi');
  assert.ok(aldiGroup?.items.some((e) => e.id === target.id));
});

test('getSuggestedErrandPlaces deduplicates places and excludes the current place', () => {
  const state = createSeedState(Date.UTC(2026, 4, 10, 12, 0, 0));
  const suggestions = getSuggestedErrandPlaces(state.errands, 'migros');

  assert.equal(
    suggestions.some((p) => p.toLowerCase() === 'migros'),
    false
  );
  assert.ok(suggestions.includes('Coop'));
  const lower = suggestions.map((p) => p.toLowerCase());
  assert.equal(new Set(lower).size, lower.length);
});
