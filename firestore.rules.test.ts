import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');

test('Dirty Dozen security assertions are enforced in firestore.rules and blueprint', () => {
  const rules = fs.readFileSync(rulesPath, 'utf8');
  const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
    entities: Record<string, unknown>;
    firestore: Record<string, unknown>;
  };

  // 1. Default deny catch-all at root
  assert.match(rules, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);

  // 2. Signed-in check enforced (no email verification gate)
  assert.match(rules, /function isSignedIn\(\) \{\s*return request\.auth != null;/);
  assert.doesNotMatch(rules, /email_verified/);

  // 3. Master Gate get() check for subcollections
  assert.match(rules, /get\(\/databases\/\$\(database\)\/documents\/workspaces\/\$\(workspaceId\)\)\.data\.ownerUid == request\.auth\.uid/);

  // 4. ID poisoning regex guard
  assert.match(rules, /id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);

  // 5. Server timestamp integrity (request.time)
  assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
  assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);

  // 6. Query enforcer on list operations
  assert.match(rules, /allow list: if isSignedIn\(\) && existing\(\)\.ownerUid == request\.auth\.uid;/);

  // 7. Strict key allowlists + affectedKeys().hasOnly() on updates
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rules, /data\.keys\(\)\.hasOnly\(/);

  // 8. Every blueprint collection has a match block in firestore.rules
  const paths = Object.keys(blueprint.firestore);
  assert.equal(paths.length, 7);
  assert.match(rules, /match \/users\/\{userId\}\/private\/profile/);
  assert.match(rules, /match \/workspaces\/\{workspaceId\}/);
  assert.match(rules, /match \/members\/\{memberId\}/);
  assert.match(rules, /match \/pantry\/\{itemId\}/);
  assert.match(rules, /match \/errands\/\{errandId\}/);
  assert.match(rules, /match \/messages\/\{messageId\}/);
  assert.match(rules, /match \/familyMessages\/\{messageId\}/);

  // 9. Chat messages & family messages forbid client updates (immutable log)
  assert.match(rules, /allow update: if false;/);
});
