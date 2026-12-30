const { Markup } = require('telegraf');
const cfg = require('./config');
const money = n => `${cfg.currency}${Number(n || 0).toFixed(2)}`;
const safe = s => String(s ?? '').replace(/[<>&]/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;'}[c]));
const isAdmin = ctx => cfg.adminIds.includes(String(ctx.from?.id));
const mainMenu = (categories = {}) => {
  const entries = Object.entries(categories).filter(([,c]) => c.active !== false);
  const categoryButtons = entries.map(([id,c]) => Markup.button.callback(`${c.emoji || '🛍️'} ${c.name}`, `cat:${id}`));
  const rows = [];
  for (let i = 0; i < categoryButtons.length; i += 2) rows.push(categoryButtons.slice(i, i + 2));
  rows.push([Markup.button.callback('💳 Deposit', 'deposit:start'), Markup.button.callback('👤 My Profile', 'profile')]);
  rows.push([Markup.button.callback('📊 Data MB Checker', 'mb:info'), Markup.button.callback('🤝 Apply as Reseller', 'reseller')]);
  rows.push([Markup.button.callback('🎧 Support', 'support')]);
  rows.push([Markup.button.callback('📦 My Orders', 'orders'), Markup.button.callback('🧾 Deposit History', 'deposits')]);
  return Markup.inlineKeyboard(rows);
};
const adminMenu = () => Markup.inlineKeyboard([
  [Markup.button.callback('➕ Add Category', 'adm:addcat'), Markup.button.callback('📦 Add Product', 'adm:addproduct')],
  [Markup.button.callback('🗂 Categories', 'adm:categories'), Markup.button.callback('🛍 Products', 'adm:products')],
  [Markup.button.callback('🧾 Pending Deposits', 'adm:deposits'), Markup.button.callback('📋 Pending Orders', 'adm:orders')],
  [Markup.button.callback('👥 Users / Stats', 'adm:stats'), Markup.button.callback('📢 Broadcast', 'adm:broadcast')],
  [Markup.button.callback('⚙️ Store Settings', 'adm:settings')]
]);
module.exports = { money, safe, isAdmin, mainMenu, adminMenu };
