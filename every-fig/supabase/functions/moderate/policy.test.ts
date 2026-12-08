/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decide, moderationInput, textOf, whatToCheck, type ModerationResult, type Snapshot } from './policy';

const branch = (extra: Partial<Snapshot> = {}): Snapshot => ({
  kind: 'branch',
  ownerName: 'Ana',
  title: 'Poet',
  entries: [{ name: 'First reading' }, { name: 'Open mic' }],
  photoPath: null,
  ...extra,
});
const clean: ModerationResult = { flagged: false, categories: { hate: false }, category_scores: { hate: 0.001 } };

test('a post is checked by the words it shows: owner, branch name and entry titles only', () => {
  assert.equal(textOf(branch()), 'Ana\nPoet\nFirst reading\nOpen mic');
  const tree: Snapshot = { kind: 'tree', ownerName: 'Ana', tree: { branches: [{ title: 'Poet' }, { title: 'Editor' }] } };
  assert.equal(textOf(tree), 'Ana\nPoet\nEditor');
});

test('only what is new since the last pass is checked', () => {
  assert.deepEqual(whatToCheck(branch(), null), { text: textOf(branch()), photoPath: null });
  assert.deepEqual(whatToCheck(branch(), branch()), { text: null, photoPath: null });
  const withPhoto = branch({ photoPath: 'u/1.jpg' });
  assert.deepEqual(whatToCheck(withPhoto, branch()), { text: null, photoPath: 'u/1.jpg' });
  const renamed = branch({ title: 'Poetry' });
  assert.deepEqual(whatToCheck(renamed, branch()).photoPath, null);
  assert.ok(whatToCheck(renamed, branch()).text?.includes('Poetry'));
});

test('flagged or over a strict limit is held back; clean passes', () => {
  assert.deepEqual(decide([clean]), { ok: true, reasons: [] });
  assert.deepEqual(decide([{ flagged: true, categories: { harassment: true }, category_scores: { harassment: 0.9 } }]), {
    ok: false,
    reasons: ['harassment'],
  });
  const minors = { flagged: false, categories: {}, category_scores: { 'sexual/minors': 0.02 } };
  assert.equal(decide([minors]).ok, false, 'stricter than the service for the worst categories');
  assert.equal(decide([{ flagged: true, categories: {}, category_scores: {} }]).ok, false);
});

test('text and the photo go to the moderation model together', () => {
  const body = moderationInput({ text: 'Ana\nPoet', photoPath: 'u/1.jpg' }, 'https://signed/1.jpg');
  assert.equal(body.model, 'omni-moderation-latest');
  assert.deepEqual(body.input, [
    { type: 'text', text: 'Ana\nPoet' },
    { type: 'image_url', image_url: { url: 'https://signed/1.jpg' } },
  ]);
});
