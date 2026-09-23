import { before, after, beforeEach, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, updateDoc, getDoc, getDocs, collection, query, where, limit, deleteDoc, serverTimestamp } from 'firebase/firestore';
let env;
const valid = uid => ({ uid, nickname: '별', difficulty: 'easy', soundBreaks: 1, elapsedMs: 5000, pathLength: 20, turns: 4, deadEnds: 0, createdAt: serverTimestamp() });
before(async () => { env = await initializeTestEnvironment({ projectId: 'demo-sounddraw', firestore: { host: '127.0.0.1', port: 8085, rules: readFileSync('firestore.rules', 'utf8') } }); });
after(async () => { await env?.cleanup(); });
beforeEach(async () => { await env.clearFirestore(); });
test('valid owner creates a score', async () => { await assertSucceeds(setDoc(doc(env.authenticatedContext('alice').firestore(), 'maze_scores/alice_attempt-1'), valid('alice'))); });
test('anonymous unauthenticated clients cannot read or write', async () => {
  const db = env.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(db, 'maze_scores/alice_attempt-1')));
  await assertFails(setDoc(doc(db, 'maze_scores/alice_attempt-1'), valid('alice')));
});
test('spoofed owners and invalid metrics are denied', async () => {
  const db = env.authenticatedContext('alice').firestore();
  await assertFails(setDoc(doc(db, 'maze_scores/alice_attempt-1'), valid('bob')));
  await assertFails(setDoc(doc(db, 'maze_scores/alice_attempt-2'), { ...valid('alice'), elapsedMs: -1 }));
  await assertFails(setDoc(doc(db, 'maze_scores/alice_attempt-3'), { ...valid('alice'), extra: 'unrecognized' }));
});
test('scores cannot be overwritten and only owner can delete', async () => {
  const alice = env.authenticatedContext('alice').firestore();
  const ref = doc(alice, 'maze_scores/alice_attempt-1');
  await assertSucceeds(setDoc(ref, valid('alice')));
  await assertFails(updateDoc(ref, { soundBreaks: 0 }));
  await assertFails(deleteDoc(doc(env.authenticatedContext('bob').firestore(), ref.path)));
  await assertSucceeds(deleteDoc(ref));
});
test('public reads are bounded to 30 and own deletion query to 100', async () => {
  const db = env.authenticatedContext('alice').firestore();
  const scores = collection(db, 'maze_scores');
  await assertSucceeds(getDocs(query(scores, limit(30))));
  await assertFails(getDocs(scores));
  await assertFails(getDocs(query(scores, limit(100))));
  await assertSucceeds(getDocs(query(scores, where('uid', '==', 'alice'), limit(100))));
});
