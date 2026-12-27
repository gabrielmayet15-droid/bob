import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractClearNameFromEmail,
  extractNameFromDisplayName,
  fallbackNameFromEmail,
  sanitizeInferredName,
} from './nameFromEmail.ts';

test('extractNameFromDisplayName extracts clean first name and ignores emails/placeholders', () => {
  assert.equal(extractNameFromDisplayName('Gabriel Martin'), 'Gabriel');
  assert.equal(extractNameFromDisplayName('  sarah '), 'Sarah');
  assert.equal(extractNameFromDisplayName('you'), null);
  assert.equal(extractNameFromDisplayName('gabriel@gmail.com'), null);
  assert.equal(extractNameFromDisplayName(''), null);
});

test('extractClearNameFromEmail recognizes clear separator-based names and defers ambiguous ones', () => {
  assert.equal(extractClearNameFromEmail('gabriel.martin@gmail.com'), 'Gabriel');
  assert.equal(extractClearNameFromEmail('anna_meier+work@bluewin.ch'), 'Anna');
  assert.equal(extractClearNameFromEmail('lukas-keller@ethz.ch'), 'Lukas');

  // Ambiguous cases that should return null so Bob AI can define them
  assert.equal(extractClearNameFromEmail('g.martin@gmail.com'), null);
  assert.equal(extractClearNameFromEmail('gmartin@gmail.com'), null);
  assert.equal(extractClearNameFromEmail('gabriel94@gmail.com'), null);
  assert.equal(extractClearNameFromEmail('info@company.ch'), null);
});

test('fallbackNameFromEmail provides sensible deterministic fallback when AI is unavailable', () => {
  assert.equal(fallbackNameFromEmail('gabriel94@gmail.com'), 'Gabriel');
  assert.equal(fallbackNameFromEmail('g.martin@gmail.com'), 'Martin');
  assert.equal(fallbackNameFromEmail('gmartin@gmail.com'), 'Gmartin');
  assert.equal(fallbackNameFromEmail('12345@gmail.com'), 'You');
  assert.equal(fallbackNameFromEmail('gmartin@gmail.com', 'Gabriel Martin'), 'Gabriel');
});

test('sanitizeInferredName cleans AI output and falls back on invalid values', () => {
  assert.equal(sanitizeInferredName('  Gabriel \n', 'You'), 'Gabriel');
  assert.equal(sanitizeInferredName('g.martin@gmail.com', 'Martin'), 'Martin');
  assert.equal(sanitizeInferredName('', 'You'), 'You');
});
