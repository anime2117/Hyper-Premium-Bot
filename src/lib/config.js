require('dotenv').config();

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

const adminIds = (process.env.ADMIN_IDS || '').split(',').map(x => x.trim()).filter(Boolean);
if (!adminIds.length) throw new Error('Set at least one numeric Telegram ID in ADMIN_IDS.');

module.exports = {
  botToken: required('BOT_TOKEN'),
  databaseURL: required('FIREBASE_DATABASE_URL'),
  serviceAccountPath: process.env.FIREBASE_SERVICE_ACCOUNT_PATH || './serviceAccountKey.json',
  adminIds,
  supportUsername: (process.env.SUPPORT_USERNAME || '').replace(/^@/, ''),
  storeName: process.env.STORE_NAME || 'PREMIUM STORE',
  currency: process.env.CURRENCY || '৳',
  minQty: Math.max(1, Number(process.env.MIN_ORDER_QTY || 1)),
  maxQty: Math.max(1, Number(process.env.MAX_ORDER_QTY || 20))
};
