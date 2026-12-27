import test from 'node:test';
import assert from 'node:assert/strict';
import { buildFallbackChatReply } from './bobChatFallback';

test('answers all four preset starter prompts without throwing or returning empty', () => {
  const presets = [
    'How do black holes evaporate via Hawking radiation?',
    'What can I cook tonight from my expiring pantry items?',
    'Explain Swiss train half-fare vs GA travelcard simply.',
    'Give me a 5-minute mental clarity routine before work.',
  ];

  const context = {
    pantry: [
      { name: 'Spinach', quantity: 1, unit: 'bag', daysLeft: 1 },
      { name: 'Eggs', quantity: 6, unit: 'pcs', daysLeft: 4 },
    ],
    errands: [{ title: 'Whole-wheat bread', place: 'Migros', timing: 'today' }],
  };

  for (const prompt of presets) {
    const reply = buildFallbackChatReply([{ role: 'user', text: prompt }], context);
    assert.ok(reply.trim().length > 40, `Expected substantial reply for: ${prompt}`);
  }

  const cookReply = buildFallbackChatReply(
    [{ role: 'user', text: presets[1] }],
    context
  );
  assert.match(cookReply, /Spinach/);
});

test('answers errands and simple math queries accurately', () => {
  const errandReply = buildFallbackChatReply(
    [{ role: 'user', text: 'What errands do I need to do?' }],
    {
      errands: [
        { title: 'Pick up parcel', place: 'Die Post', timing: 'today' },
        { title: 'Oat milk', place: 'Migros', timing: 'this_week' },
      ],
    }
  );
  assert.match(errandReply, /Pick up parcel/);
  assert.match(errandReply, /Die Post/);

  const mathReply = buildFallbackChatReply([
    { role: 'user', text: 'What is (12 + 8) * 3?' },
  ]);
  assert.match(mathReply, /60/);
});

test('returns a clear, helpful message for arbitrary questions in offline mode', () => {
  const reply = buildFallbackChatReply([
    { role: 'user', text: 'Why is the sky blue?' },
  ]);
  assert.match(reply, /GEMINI_API_KEY/);
  assert.match(reply, /Why is the sky blue\?/);
});
