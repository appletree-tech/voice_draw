// gstatic Firebase SDK 대신 쓰는 가짜 ESM 모듈.
// 실제 Firebase 프로젝트나 Firestore에는 절대 접속하지 않는다.
// 페이지 안 상태: globalThis.__fb = { events, writes, reads, docs, failAuth, failRead, failWrite, writeDelayMs }

export const FIREBASE_SDK_PATTERN = /^https:\/\/www\.gstatic\.com\/firebasejs\/[\d.]+\/firebase-(app|auth|firestore)\.js$/;

const APP = `
const fb = globalThis.__fb;
export function initializeApp(config) {
  fb.events.push("initializeApp:" + config.projectId);
  return { name: "[fake]", options: config };
}`;

const AUTH = `
const fb = globalThis.__fb;
const auth = { currentUser: null, listeners: [] };
export function getAuth() {
  fb.events.push("getAuth");
  return auth;
}
export function onAuthStateChanged(target, callback) {
  target.listeners.push(callback);
  if (target.currentUser) callback(target.currentUser);
  return () => { target.listeners = target.listeners.filter(item => item !== callback); };
}
export async function signInAnonymously(target) {
  fb.events.push("signInAnonymously");
  if (fb.failAuth) throw Object.assign(new Error("auth/network-request-failed"), { code: "auth/network-request-failed" });
  target.currentUser = { uid: "fake-uid-123", isAnonymous: true };
  target.listeners.slice().forEach(callback => callback(target.currentUser));
  return { user: target.currentUser };
}`;

const FIRESTORE = `
const fb = globalThis.__fb;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
export function getFirestore() {
  fb.events.push("getFirestore");
  return { fake: true };
}
export const collection = (_db, name) => ({ kind: "collection", name });
export const doc = (_db, name, id) => ({ kind: "doc", name, id });
export const where = (field, op, value) => ({ kind: "where", field, op, value });
export const orderBy = (field, direction = "asc") => ({ kind: "orderBy", field, direction });
export const limit = count => ({ kind: "limit", count });
export const query = (target, ...constraints) => ({ kind: "query", target, constraints });
export const serverTimestamp = () => ({ __serverTimestamp: true });
export async function getDocs(target) {
  const constraints = target.constraints || [];
  fb.events.push("getDocs:" + JSON.stringify(constraints));
  fb.reads += 1;
  if (fb.failRead) throw Object.assign(new Error(fb.failRead), { code: fb.failRead });
  let docs = fb.docs.slice();
  for (const item of constraints) {
    if (item.kind === "where" && item.op === "==") docs = docs.filter(entry => entry[item.field] === item.value);
  }
  return { docs: docs.map((entry, index) => ({ id: entry.id || "doc" + index, data: () => entry })) };
}
export async function addDoc(target, data) {
  fb.events.push("addDoc:" + target.name);
  if (fb.writeDelayMs) await wait(fb.writeDelayMs);
  if (fb.failWrite) throw Object.assign(new Error(fb.failWrite), { code: fb.failWrite });
  fb.writes.push({ collection: target.name, data });
  return { id: "fake-doc-" + fb.writes.length };
}
export async function setDoc(target, data) {
  fb.events.push("setDoc:" + target.name + "/" + target.id);
  if (fb.writeDelayMs) await wait(fb.writeDelayMs);
  if (fb.failWrite) throw Object.assign(new Error(fb.failWrite), { code: fb.failWrite });
  fb.writes.push({ collection: target.name, id: target.id, data });
}`;

export const FAKE_FIREBASE_MODULES = { app: APP, auth: AUTH, firestore: FIRESTORE };

// context.addInitScript로 모든 문서보다 먼저 실행된다.
export function firebaseStateScript(docs = []) {
  return `globalThis.__fb = { events: [], writes: [], reads: 0, docs: ${JSON.stringify(docs)},
    failAuth: false, failRead: "", failWrite: "", writeDelayMs: 0 };`;
}
