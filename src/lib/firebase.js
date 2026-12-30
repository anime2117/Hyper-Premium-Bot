const admin = require('firebase-admin');
const path = require('node:path');
const config = require('./config');

const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT
  ? JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)
  : require(path.resolve(config.serviceAccountPath));
admin.initializeApp({ credential: admin.credential.cert(serviceAccount), databaseURL: config.databaseURL });
const db = admin.database();

const ref = (path) => db.ref(path);
async function get(path, fallback = null) {
  const snap = await ref(path).get();
  return snap.exists() ? snap.val() : fallback;
}
async function set(path, value) { await ref(path).set(value); return value; }
async function update(path, value) { await ref(path).update(value); return value; }
async function push(path, value) {
  const r = ref(path).push();
  await r.set(value);
  return r.key;
}
async function remove(path) { await ref(path).remove(); }
async function transaction(path, updater) { return ref(path).transaction(updater); }
module.exports = { db, ref, get, set, update, push, remove, transaction };
