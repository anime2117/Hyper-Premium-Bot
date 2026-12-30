const { Markup } = require('telegraf');
const { get, set, push, transaction } = require('../lib/firebase');
const { getState, setState, clearState } = require('../lib/state');
const { money, safe, mainMenu } = require('../lib/helpers');
const cfg = require('../lib/config');

async function ensureUser(ctx) {
  const id = String(ctx.from.id), old = await get(`users/${id}`, {});
  if (!old.createdAt) await set(`users/${id}`, { telegramId: id, firstName: ctx.from.first_name || '', username: ctx.from.username || '', balance: 0, referralIncome: 0, referralBy: null, createdAt: Date.now(), blocked: false });
  else await set(`users/${id}`, { ...old, firstName: ctx.from.first_name || old.firstName, username: ctx.from.username || old.username, lastSeenAt: Date.now() });
  return get(`users/${id}`);
}
async function home(ctx) {
  await ensureUser(ctx); await clearState(ctx.from.id);
  const msg = `✨ <b>${safe(cfg.storeName)}</b>\n\nস্বাগতম, ${safe(ctx.from.first_name)}!\nআপনার প্রয়োজনীয় সার্ভিস বেছে নিন।`;
  const categories = await get('categories', {});
  return ctx.reply(msg, { parse_mode: 'HTML', ...mainMenu(categories) });
}
async function showCategory(ctx, categoryId) {
  const products = await get('products', {});
  const list = Object.entries(products).filter(([,p]) => p.active !== false && p.categoryId === categoryId);
  if (!list.length) return ctx.answerCbQuery('এই ক্যাটাগরিতে এখন কোনো প্রোডাক্ট নেই।', { show_alert: true });
  const buttons = list.map(([id,p]) => [Markup.button.callback(`🛍 ${p.name}`, `product:${id}`)]);
  buttons.push([Markup.button.callback('⬅️ Main Menu', 'home')]);
  const cats = await get(`categories/${categoryId}`, {});
  await ctx.editMessageText(`📂 <b>${safe(cats.name || 'Products')}</b>\n\nএকটি প্রোডাক্ট নির্বাচন করুন:`, { parse_mode: 'HTML', ...Markup.inlineKeyboard(buttons) });
}
async function showProduct(ctx, productId) {
  const p = await get(`products/${productId}`);
  if (!p || p.active === false) return ctx.answerCbQuery('প্রোডাক্টটি পাওয়া যায়নি।', { show_alert: true });
  const packages = Object.entries(p.packages || {}).filter(([,x]) => x.active !== false);
  if (!packages.length) return ctx.answerCbQuery('এই প্রোডাক্টে প্যাকেজ নেই।', { show_alert: true });
  const buttons = packages.map(([id,x]) => [Markup.button.callback(`${x.name} — ${money(x.price)}`, `package:${productId}:${id}`)]);
  buttons.push([Markup.button.callback('⬅️ Back', `cat:${p.categoryId}`), Markup.button.callback('🏠 Home', 'home')]);
  await ctx.editMessageText(`🛍 <b>${safe(p.name)}</b>\n${safe(p.description || '')}\n\nপ্যাকেজ নির্বাচন করুন:`, { parse_mode: 'HTML', ...Markup.inlineKeyboard(buttons) });
}
async function purchaseSummary(ctx, productId, packageId) {
  const p = await get(`products/${productId}`), pack = p?.packages?.[packageId];
  if (!p || !pack || p.active === false || pack.active === false) return ctx.answerCbQuery('প্যাকেজটি আর পাওয়া যাচ্ছে না।', { show_alert: true });
  const cart = { productId, packageId, qty: 1 };
  await setState(ctx.from.id, { step: 'cart', cart });
  await renderCart(ctx, cart, p, pack);
}
async function renderCart(ctx, cart, p, pack, edit = true) {
  const total = Number(pack.price) * cart.qty;
  const text = `🛒 <b>PURCHASE SUMMARY</b>\n\n📦 Product: ${safe(p.name)}\n⏳ Package: ${safe(pack.name)}\n🔢 Quantity: ${cart.qty}\n💵 Rate: ${money(pack.price)}\n━━━━━━━━━━━━\n💰 <b>Total: ${money(total)}</b>\n\nঅর্ডার নিশ্চিত করতে Confirm চাপুন।`;
  const kb = Markup.inlineKeyboard([
    [Markup.button.callback('➖', 'cart:minus'), Markup.button.callback(`${cart.qty}`, 'cart:noop'), Markup.button.callback('➕', 'cart:plus')],
    [Markup.button.callback('⬅️ Back', `product:${cart.productId}`), Markup.button.callback('❌ Cancel', 'home')],
    [Markup.button.callback('✅ Confirm', 'cart:confirm')]
  ]);
  if (edit) return ctx.editMessageText(text, { parse_mode: 'HTML', ...kb });
  return ctx.reply(text, { parse_mode: 'HTML', ...kb });
}
async function cartChange(ctx, delta) {
  const s = await getState(ctx.from.id); if (s?.step !== 'cart') return ctx.answerCbQuery('কার্টের মেয়াদ শেষ। আবার শুরু করুন।');
  s.cart.qty = Math.max(cfg.minQty, Math.min(cfg.maxQty, s.cart.qty + delta)); await setState(ctx.from.id, s);
  const p = await get(`products/${s.cart.productId}`), pack = p?.packages?.[s.cart.packageId];
  if (!p || !pack) return ctx.answerCbQuery('প্রোডাক্ট পাওয়া যায়নি।');
  await ctx.answerCbQuery(); return renderCart(ctx, s.cart, p, pack);
}
async function confirmCart(ctx) {
  const s = await getState(ctx.from.id); if (s?.step !== 'cart') return ctx.answerCbQuery('কার্ট পাওয়া যায়নি।');
  const p = await get(`products/${s.cart.productId}`), pack = p?.packages?.[s.cart.packageId];
  if (!p || !pack || p.active === false || pack.active === false) return ctx.answerCbQuery('প্রোডাক্টটি অনুপলব্ধ।', { show_alert: true });
  const total = Number(pack.price) * s.cart.qty;
  const orderId = await push('orders', { userId: String(ctx.from.id), username: ctx.from.username || '', productId: s.cart.productId, productName: p.name, packageId: s.cart.packageId, packageName: pack.name, quantity: s.cart.qty, unitPrice: Number(pack.price), total, status: 'AWAITING_PAYMENT', paymentMethod: null, paymentReference: null, proofFileId: null, deliveryInfo: null, createdAt: Date.now(), updatedAt: Date.now() });
  await clearState(ctx.from.id);
  const methods = await get('settings/paymentMethods', { bkash: true, nagad: true, rocket: true, binance: false });
  const buttons = Object.entries({bkash:'🩷 bKash',nagad:'🟠 Nagad',rocket:'🔵 Rocket',binance:'🟡 Binance'}).filter(([k]) => methods[k]).map(([k,v]) => [Markup.button.callback(v, `pay:${orderId}:${k}`)]);
  buttons.push([Markup.button.callback('❌ Cancel Order', `ordercancel:${orderId}`)]);
  await ctx.editMessageText(`✅ <b>Order Created</b>\n\nOrder ID: <code>${orderId}</code>\nProduct: ${safe(p.name)}\nPackage: ${safe(pack.name)}\nQuantity: ${s.cart.qty}\nTotal: <b>${money(total)}</b>\n\nএখন পেমেন্ট মেথড নির্বাচন করুন।`, { parse_mode: 'HTML', ...Markup.inlineKeyboard(buttons) });
}
async function choosePayment(ctx, orderId, method) {
  const order = await get(`orders/${orderId}`);
  if (!order || order.userId !== String(ctx.from.id) || order.status !== 'AWAITING_PAYMENT') return ctx.answerCbQuery('অর্ডার পাওয়া যায়নি বা ইতিমধ্যে আপডেট হয়েছে।', { show_alert: true });
  const details = await get(`settings/paymentDetails/${method}`, null);
  if (!details?.number && !details?.wallet && !details?.email) return ctx.answerCbQuery('এই পেমেন্ট মেথড এখন কনফিগার করা নেই।', { show_alert: true });
  await set(`orders/${orderId}/paymentMethod`, method); await set(`orders/${orderId}/status`, 'AWAITING_PROOF');
  await setState(ctx.from.id, { step: 'payment_proof', orderId });
  await ctx.reply(`💳 <b>${method.toUpperCase()} Payment</b>\n\nপেমেন্ট করুন: <code>${safe(details.number || details.wallet || details.email)}</code>\nAccount Type: ${safe(details.accountType || 'Personal')}\n\nপেমেন্টের Transaction ID লিখে পাঠান। এরপর চাইলে স্ক্রিনশটও পাঠাতে পারবেন।`, { parse_mode: 'HTML' });
}
async function handleText(ctx) {
  const s = await getState(ctx.from.id); if (!s) return false;
  if (s.step === 'payment_proof') {
    await set(`orders/${s.orderId}/paymentReference`, ctx.message.text.trim());
    await set(`orders/${s.orderId}/status`, 'PAYMENT_SUBMITTED'); await set(`orders/${s.orderId}/updatedAt`, Date.now());
    await clearState(ctx.from.id);
    await ctx.reply(`🧾 Transaction ID জমা হয়েছে।\nOrder ID: ${s.orderId}\nঅ্যাডমিন যাচাই করলে আপডেট পাবেন।`, mainMenu());
    return true;
  }
  if (s.step === 'deposit_amount') {
    const amount = Number(ctx.message.text.trim());
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) { await ctx.reply('সঠিক টাকার পরিমাণ লিখুন।'); return true; }
    s.amount = amount; s.step = 'deposit_method'; await setState(ctx.from.id, s);
    await ctx.reply('পেমেন্ট মেথড নির্বাচন করুন:', Markup.inlineKeyboard([[Markup.button.callback('bKash','depMethod:bkash'),Markup.button.callback('Nagad','depMethod:nagad')],[Markup.button.callback('Rocket','depMethod:rocket'),Markup.button.callback('Binance','depMethod:binance')]])); return true;
  }
  if (s.step === 'deposit_reference') {
    const depositId = await push('deposits', { userId:String(ctx.from.id), amount:s.amount, method:s.method, reference:ctx.message.text.trim(), status:'PENDING', createdAt:Date.now() });
    await clearState(ctx.from.id); await ctx.reply(`✅ Deposit request জমা হয়েছে।\nRequest ID: ${depositId}\nঅ্যাডমিন যাচাই করার পর ব্যালেন্স আপডেট হবে।`, mainMenu()); return true;
  }
  if (s.step === 'reseller') {
    await push('resellerRequests', { userId:String(ctx.from.id), username:ctx.from.username || '', message:ctx.message.text, status:'PENDING', createdAt:Date.now() });
    await clearState(ctx.from.id); await ctx.reply('আপনার Reseller আবেদন জমা হয়েছে।'); return true;
  }
  return false;
}
async function handlePhoto(ctx) {
  const s = await getState(ctx.from.id); if (s?.step !== 'payment_proof') return false;
  const photo = ctx.message.photo.at(-1).file_id;
  await set(`orders/${s.orderId}/proofFileId`, photo); await set(`orders/${s.orderId}/status`, 'PAYMENT_SUBMITTED'); await set(`orders/${s.orderId}/updatedAt`, Date.now());
  await clearState(ctx.from.id); await ctx.reply(`🧾 পেমেন্ট স্ক্রিনশট জমা হয়েছে। Order ID: ${s.orderId}\nঅ্যাডমিন যাচাই করবেন।`, mainMenu()); return true;
}
async function profile(ctx) {
  const u = await ensureUser(ctx), id = String(ctx.from.id);
  const referral = `https://t.me/${ctx.botInfo.username}?start=ref_${id}`;
  const text = `👤 <b>MY PROFILE</b>\n\nনাম: ${safe(u.firstName)}\nUsername: @${safe(u.username || 'not_set')}\nTelegram ID: <code>${id}</code>\n💰 Balance: <b>${money(u.balance)}</b>\n🎁 Referral Income: ${money(u.referralIncome)}\n🔗 Referral Link:\n<code>${referral}</code>`;
  return ctx.reply(text, { parse_mode:'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('📥 Deposit History','deposits'),Markup.button.callback('🛒 Purchase History','orders')],[Markup.button.callback('🏠 Main Menu','home')]]) });
}
async function listOrders(ctx) {
  const orders = await get('orders', {}), mine = Object.entries(orders).filter(([,o]) => o.userId === String(ctx.from.id)).sort((a,b)=>b[1].createdAt-a[1].createdAt).slice(0,10);
  if (!mine.length) return ctx.reply('এখনো কোনো অর্ডার নেই।', mainMenu());
  const lines = mine.map(([id,o]) => `• <code>${id}</code> — ${safe(o.productName)} / ${safe(o.packageName)} — ${money(o.total)}\n  Status: <b>${safe(o.status)}</b>`);
  return ctx.reply(`📦 <b>আপনার সাম্প্রতিক অর্ডার</b>\n\n${lines.join('\n\n')}`, {parse_mode:'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('🏠 Main Menu','home')]])});
}
async function listDeposits(ctx) {
  const deps = await get('deposits', {}), mine = Object.entries(deps).filter(([,d])=>d.userId===String(ctx.from.id)).sort((a,b)=>b[1].createdAt-a[1].createdAt).slice(0,10);
  if (!mine.length) return ctx.reply('কোনো ডিপোজিট রেকর্ড নেই।', mainMenu());
  return ctx.reply(`🧾 <b>Deposit History</b>\n\n${mine.map(([id,d])=>`• ${money(d.amount)} — ${safe(d.method)} — <b>${safe(d.status)}</b>\n<code>${id}</code>`).join('\n\n')}`, {parse_mode:'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('🏠 Main Menu','home')]])});
}
async function depositStart(ctx) { await setState(ctx.from.id,{step:'deposit_amount'}); return ctx.reply('💳 কত টাকা ডিপোজিট করতে চান? শুধু সংখ্যা লিখুন।'); }
async function depositMethod(ctx, method) {
  const s=await getState(ctx.from.id); if(s?.step!=='deposit_method') return ctx.answerCbQuery('আগে ডিপোজিটের পরিমাণ দিন।');
  const details=await get(`settings/paymentDetails/${method}`,null); if(!details?.number&&!details?.wallet&&!details?.email) return ctx.answerCbQuery('এই পেমেন্ট মেথড কনফিগার করা নেই।',{show_alert:true});
  s.method=method;s.step='deposit_reference';await setState(ctx.from.id,s);
  return ctx.reply(`পেমেন্ট করুন: <code>${safe(details.number||details.wallet||details.email)}</code>\nAmount: <b>${money(s.amount)}</b>\n\nTransaction ID লিখে পাঠান।`,{parse_mode:'HTML'});
}
function registerCustomer(bot) {
  bot.start(async ctx => { await ensureUser(ctx); const payload=ctx.startPayload; if(payload?.startsWith('ref_')) { const refId=payload.slice(4); if(refId!==String(ctx.from.id)) { const u=await get(`users/${ctx.from.id}`); if(!u.referralBy) await set(`users/${ctx.from.id}/referralBy`,refId); } } await home(ctx); });
  bot.command('menu',home);
  bot.action('home',async ctx=>{await ctx.answerCbQuery();await home(ctx);});
  bot.action(/^cat:(.+)$/,async ctx=>{await ctx.answerCbQuery();await showCategory(ctx,ctx.match[1]);});
  bot.action(/^product:(.+)$/,async ctx=>{await ctx.answerCbQuery();await showProduct(ctx,ctx.match[1]);});
  bot.action(/^package:([^:]+):(.+)$/,async ctx=>{await ctx.answerCbQuery();await purchaseSummary(ctx,ctx.match[1],ctx.match[2]);});
  bot.action('cart:plus',ctx=>cartChange(ctx,1)); bot.action('cart:minus',ctx=>cartChange(ctx,-1)); bot.action('cart:noop',ctx=>ctx.answerCbQuery()); bot.action('cart:confirm',async ctx=>{await ctx.answerCbQuery();await confirmCart(ctx);});
  bot.action(/^pay:([^:]+):(.+)$/,async ctx=>{await ctx.answerCbQuery();await choosePayment(ctx,ctx.match[1],ctx.match[2]);});
  bot.action(/^ordercancel:(.+)$/,async ctx=>{const id=ctx.match[1],o=await get(`orders/${id}`);if(o?.userId===String(ctx.from.id)&&['AWAITING_PAYMENT','AWAITING_PROOF'].includes(o.status)){await set(`orders/${id}/status`,'CANCELLED');await ctx.editMessageText('অর্ডার বাতিল করা হয়েছে।');}else await ctx.answerCbQuery('এই অর্ডার বাতিল করা যাবে না।',{show_alert:true});});
  bot.action('profile',async ctx=>{await ctx.answerCbQuery();await profile(ctx);}); bot.action('orders',async ctx=>{await ctx.answerCbQuery();await listOrders(ctx);}); bot.action('deposits',async ctx=>{await ctx.answerCbQuery();await listDeposits(ctx);});
  bot.action('deposit:start',async ctx=>{await ctx.answerCbQuery();await depositStart(ctx);}); bot.action(/^depMethod:(.+)$/,async ctx=>{await ctx.answerCbQuery();await depositMethod(ctx,ctx.match[1]);});
  bot.action('support',async ctx=>{const link=cfg.supportUsername?`https://t.me/${cfg.supportUsername}`:null;await ctx.reply(link?`🎧 Support: ${link}`:'অ্যাডমিন এখনো Support username সেট করেননি।');});
  bot.action('mb:info',ctx=>ctx.reply('📊 Data MB Checker ফিচারটি আপনার নির্দিষ্ট সার্ভিস/API যুক্ত হলে চালু করা যাবে।'));
  bot.action('reseller',async ctx=>{await setState(ctx.from.id,{step:'reseller'});await ctx.reply('🤝 Reseller হতে চান কেন এবং আপনার যোগাযোগের তথ্য লিখুন।');});
  bot.on('text',async (ctx,next)=>{if(!(await handleText(ctx))) return next();});
  bot.on('photo',async (ctx,next)=>{if(!(await handlePhoto(ctx))) return next();});
}
module.exports = { registerCustomer, ensureUser };
