import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashMemberPassword,
  validateMemberPassword,
  verifyMemberPassword,
} from './memberSecurity';

test('validateMemberPassword enforces min length, max length, and matching confirmation', () => {
  assert.equal(validateMemberPassword('abc').ok, false);
  assert.equal(validateMemberPassword('abcd', 'abce').ok, false);
  assert.equal(validateMemberPassword('a'.repeat(65), 'a'.repeat(65)).ok, false);
  assert.equal(validateMemberPassword('swiss2026', 'swiss2026').ok, true);
});

test('hashMemberPassword produces salted PBKDF2 digest verified only by exact password', async () => {
  const digest = await hashMemberPassword('alpine-pass');
  assert.equal(digest.salt.length, 32);
  assert.equal(digest.hash.length, 64);
  assert.notEqual(digest.hash, 'alpine-pass');

  assert.equal(await verifyMemberPassword('alpine-pass', digest.salt, digest.hash), true);
  assert.equal(await verifyMemberPassword('wrong-pass', digest.salt, digest.hash), false);
  assert.equal(await verifyMemberPassword('', digest.salt, digest.hash), false);
  assert.equal(await verifyMemberPassword('alpine-pass', undefined, digest.hash), false);
});
