const { Markup } = require('telegraf');
const { get, set, push, update, transaction } = require('../lib/firebase');
const { getState, setState, clearState } = require('../lib/state');
const { isAdmin, adminMenu, money, safe } = require('../lib/helpers');
const { ensureUser } = require('./customer');

const deny = ctx => ctx.answerCbQuery('⛔ Admin access required.', { show_alert: true });
async function showAdmin(ctx) {
  if (!isAdmin(ctx)) return deny(ctx);
  await clearState(ctx.from.id);
  return ctx.reply('⚙️ <b>ADMIN CONTROL PANEL</b>\n\nআপনার প্রয়োজনীয় ম্যানেজমেন্ট অপশন নির্বাচন করুন।', { parse_mode:'HTML', ...adminMenu() });
}
async function startFlow(ctx, flow) {
  await setState(ctx.from.id, { admin:true, flow, step:0, data:{} });
  const prompts = { category:['ক্যাটাগরির নাম লিখুন:'], product:['প্রোডাক্টের নাম লিখুন:','ক্যাটাগরি ID লিখুন (Categories তালিকা থেকে):','প্রোডাক্টের বিবরণ লিখুন:','প্রথম প্যাকেজের নাম লিখুন (যেমন 7 Days):','প্যাকেজের দাম লিখুন (শুধু সংখ্যা):'] };
  return ctx.reply(prompts[flow][0]);
}
async function handleAdminText(ctx) {
  if (!isAdmin(ctx)) return false;
  const s = await getState(ctx.from.id); if (!s?.admin) return false;
  const value = ctx.message.text.trim();
  if (s.flow === 'category') {
    const id = await push('categories', { name:value, active:true, createdAt:Date.now() });
    await clearState(ctx.from.id); await ctx.reply(`✅ Category তৈরি হয়েছে।\nName: ${safe(value)}\nID: <code>${id}</code>`, {parse_mode:'HTML', ...adminMenu()}); return true;
  }
  if (s.flow === 'product') {
    const steps = ['name','categoryId','description','packageName','price'];
    const key = steps[s.step];
    if (key === 'price' && (!Number.isFinite(Number(value)) || Number(value) < 0)) { await ctx.reply('সঠিক দাম লিখুন, যেমন 150'); return true; }
    s.data[key] = key === 'price' ? Number(value) : value;
    s.step++;
    if (s.step < steps.length) { await setState(ctx.from.id,s); return ctx.reply(['প্রোডাক্টের নাম লিখুন:','ক্যাটাগরি ID লিখুন:','প্রোডাক্টের বিবরণ লিখুন:','প্রথম প্যাকেজের নাম লিখুন:','প্যাকেজের দাম লিখুন:'][s.step]); }
    const category = await get(`categories/${s.data.categoryId}`);
    if (!category) { await clearState(ctx.from.id); await ctx.reply('এই Category ID পাওয়া যায়নি। আবার চেষ্টা করুন।'); return true; }
    const productId = await push('products', { name:s.data.name, categoryId:s.data.categoryId, description:s.data.description, active:true, createdAt:Date.now(), packages:{ first:{ name:s.data.packageName, price:s.data.price, active:true } } });
    await clearState(ctx.from.id); await ctx.reply(`✅ Product তৈরি হয়েছে।\nProduct: ${safe(s.data.name)}\nPackage: ${safe(s.data.packageName)}\nPrice: ${money(s.data.price)}\nID: <code>${productId}</code>`, {parse_mode:'HTML', ...adminMenu()}); return true;
  }
  if (s.flow === 'broadcast') {
    await clearState(ctx.from.id);
    const users = await get('users',{}); let sent=0, failed=0;
    await ctx.reply(`📢 Broadcast শুরু হয়েছে। মোট ${Object.keys(users).length} জন।`);
    for (const id of Object.keys(users)) {
      try { await ctx.telegram.copyMessage(Number(id), ctx.chat.id, ctx.message.message_id); sent++; }
      catch { failed++; }
      await new Promise(r=>setTimeout(r,35));
    }
    await ctx.reply(`📊 Broadcast সম্পন্ন।\nসফল: ${sent}\nব্যর্থ: ${failed}`, adminMenu()); return true;
  }
  if (s.flow === 'delivery') {
    const order = await get(`orders/${s.orderId}`);
    if (!order || order.status !== 'PAID') { await clearState(ctx.from.id); await ctx.reply('অর্ডারটি ডেলিভারির জন্য প্রস্তুত নয়।'); return true; }
    await set(`orders/${s.orderId}/deliveryInfo`, value); await set(`orders/${s.orderId}/status`,'COMPLETED'); await set(`orders/${s.orderId}/updatedAt`,Date.now());
    await clearState(ctx.from.id);
    try { await ctx.telegram.sendMessage(Number(order.userId), `🎉 <b>আপনার অর্ডার ডেলিভারি সম্পন্ন!</b>\nOrder ID: <code>${s.orderId}</code>\nProduct: ${safe(order.productName)}\n\nDelivery details:\n<code>${safe(value)}</code>`, {parse_mode:'HTML'}); } catch {}
    await ctx.reply('✅ Delivery সম্পন্ন এবং কাস্টমারকে পাঠানো হয়েছে।', adminMenu()); return true;
  }
  if (s.flow === 'paymentdetails') {
    const [method, field] = s.target.split(':'); await set(`settings/paymentDetails/${method}/${field}`, value); await clearState(ctx.from.id); await ctx.reply('✅ Payment detail সংরক্ষণ হয়েছে।',adminMenu()); return true;
  }
  return false;
}
async function pendingDeposits(ctx) {
  const all=await get('deposits',{}), rows=Object.entries(all).filter(([,d])=>d.status==='PENDING').slice(0,20);
  if(!rows.length) return ctx.reply('কোনো Pending Deposit নেই।');
  for(const [id,d] of rows) await ctx.reply(`💳 <b>Deposit Request</b>\nID: <code>${id}</code>\nUser: <code>${d.userId}</code>\nAmount: ${money(d.amount)}\nMethod: ${safe(d.method)}\nReference: <code>${safe(d.reference)}</code>`,{parse_mode:'HTML',...Markup.inlineKeyboard([[Markup.button.callback('✅ Approve',`adm:depok:${id}`),Markup.button.callback('❌ Reject',`adm:deprej:${id}`)]])});
}
async function approveDeposit(ctx,id) {
  const result=await transaction(`deposits/${id}`,d=>{if(!d||d.status!=='PENDING') return;d.status='APPROVED';d.reviewedAt=Date.now();d.reviewedBy=String(ctx.from.id);return d;});
  if(!result.committed) return ctx.answerCbQuery('ইতিমধ্যে রিভিউ করা হয়েছে।',{show_alert:true});
  const d=result.snapshot.val();
  await transaction(`users/${d.userId}/balance`,v=>(Number(v)||0)+Number(d.amount));
  await ctx.answerCbQuery('Deposit approved'); await ctx.editMessageReplyMarkup({inline_keyboard:[]});
  try{await ctx.telegram.sendMessage(Number(d.userId),`✅ আপনার ডিপোজিট অনুমোদিত হয়েছে।\nAmount: ${money(d.amount)}\nBalance আপনার অ্যাকাউন্টে যোগ হয়েছে।`);}catch{}
}
async function rejectDeposit(ctx,id){
  const r=await transaction(`deposits/${id}`,d=>{if(!d||d.status!=='PENDING')return;d.status='REJECTED';d.reviewedAt=Date.now();d.reviewedBy=String(ctx.from.id);return d;});
  if(!r.committed)return ctx.answerCbQuery('ইতিমধ্যে রিভিউ করা হয়েছে।');
  await ctx.answerCbQuery('Rejected');await ctx.editMessageReplyMarkup({inline_keyboard:[]});try{await ctx.telegram.sendMessage(Number(r.snapshot.val().userId),'❌ আপনার ডিপোজিট রিকোয়েস্ট বাতিল হয়েছে। প্রয়োজনে Support-এ যোগাযোগ করুন।');}catch{}
}
async function pendingOrders(ctx){
  const all=await get('orders',{}),rows=Object.entries(all).filter(([,o])=>['PAYMENT_SUBMITTED','AWAITING_PAYMENT','AWAITING_PROOF'].includes(o.status)).slice(0,20);
  if(!rows.length)return ctx.reply('কোনো Pending Order নেই।');
  for(const[id,o]of rows){await ctx.reply(`📦 <b>Order</b>\nID: <code>${id}</code>\nUser: <code>${o.userId}</code>\n${safe(o.productName)} / ${safe(o.packageName)}\nQty: ${o.quantity}\nTotal: ${money(o.total)}\nPayment: ${safe(o.paymentMethod||'Not selected')}\nReference: <code>${safe(o.paymentReference||'Not submitted')}</code>`,{parse_mode:'HTML',...Markup.inlineKeyboard([[Markup.button.callback('✅ Verify Payment',`adm:payok:${id}`),Markup.button.callback('❌ Reject',`adm:payrej:${id}`)]])});if(o.proofFileId)await ctx.replyWithPhoto(o.proofFileId);}
}
async function approveOrder(ctx,id){
 const r=await transaction(`orders/${id}`,o=>{if(!o||!['PAYMENT_SUBMITTED','AWAITING_PROOF','AWAITING_PAYMENT'].includes(o.status))return;o.status='PAID';o.paymentVerifiedAt=Date.now();o.reviewedBy=String(ctx.from.id);o.updatedAt=Date.now();return o;});
 if(!r.committed)return ctx.answerCbQuery('অর্ডারটি ইতিমধ্যে আপডেট হয়েছে।',{show_alert:true});
 const o=r.snapshot.val();await ctx.answerCbQuery('Payment verified');await ctx.editMessageReplyMarkup({inline_keyboard:[]});
 try{await ctx.telegram.sendMessage(Number(o.userId),`✅ আপনার পেমেন্ট যাচাই হয়েছে।\nOrder ID: <code>${id}</code>\nঅ্যাডমিন এখন আপনার অর্ডার ডেলিভারি করবেন।`,{parse_mode:'HTML'});}catch{}
 await ctx.reply(`এখন Order <code>${id}</code>-এর Delivery Details লিখুন।`,{parse_mode:'HTML'});await setState(ctx.from.id,{admin:true,flow:'delivery',orderId:id});
}
async function rejectOrder(ctx,id){const r=await transaction(`orders/${id}`,o=>{if(!o||!['PAYMENT_SUBMITTED','AWAITING_PROOF','AWAITING_PAYMENT'].includes(o.status))return;o.status='PAYMENT_REJECTED';o.updatedAt=Date.now();return o;});if(!r.committed)return ctx.answerCbQuery('ইতিমধ্যে আপডেট হয়েছে।');await ctx.answerCbQuery('Rejected');await ctx.editMessageReplyMarkup({inline_keyboard:[]});try{await ctx.telegram.sendMessage(Number(r.snapshot.val().userId),'❌ আপনার পেমেন্ট যাচাই করা যায়নি। Support-এ যোগাযোগ করুন।');}catch{}}
async function categories(ctx){const c=await get('categories',{});const rows=Object.entries(c);if(!rows.length)return ctx.reply('কোনো Category নেই।');return ctx.reply(`🗂 <b>Categories</b>\n\n${rows.map(([id,x])=>`${safe(x.name)} — <code>${id}</code> ${x.active===false?'(Inactive)':''}`).join('\n')}`,{parse_mode:'HTML'});}
async function products(ctx){const p=await get('products',{});const rows=Object.entries(p);if(!rows.length)return ctx.reply('কোনো Product নেই।');for(const[id,x]of rows)await ctx.reply(`🛍 <b>${safe(x.name)}</b>\nID: <code>${id}</code>\nCategory: <code>${safe(x.categoryId)}</code>\nPackages: ${Object.values(x.packages||{}).map(y=>`${safe(y.name)} ${money(y.price)}`).join(', ')}\nStatus: ${x.active===false?'Inactive':'Active'}`,{parse_mode:'HTML',...Markup.inlineKeyboard([[Markup.button.callback(x.active===false?'🟢 Activate':'🔴 Deactivate',`adm:toggleproduct:${id}`),Markup.button.callback('➕ Add Package',`adm:addpackage:${id}`)]])});}
async function stats(ctx){const [u,o,d]=await Promise.all([get('users',{}),get('orders',{}),get('deposits',{})]);const completed=Object.values(o).filter(x=>x.status==='COMPLETED');const revenue=completed.reduce((n,x)=>n+Number(x.total||0),0);return ctx.reply(`📊 <b>STORE STATISTICS</b>\n\n👥 Users: ${Object.keys(u).length}\n📦 Total Orders: ${Object.keys(o).length}\n✅ Completed Orders: ${completed.length}\n💰 Completed Sales: ${money(revenue)}\n💳 Deposit Requests: ${Object.keys(d).length}`,{parse_mode:'HTML'});}
function registerAdmin(bot){
 bot.command('admin',showAdmin);
 bot.action(/^adm:(.+)$/,async ctx=>{if(!isAdmin(ctx))return deny(ctx);const a=ctx.match[1];await ctx.answerCbQuery();
  if(a==='addcat')return startFlow(ctx,'category');if(a==='addproduct')return startFlow(ctx,'product');if(a==='categories')return categories(ctx);if(a==='products')return products(ctx);if(a==='deposits')return pendingDeposits(ctx);if(a==='orders')return pendingOrders(ctx);if(a==='stats')return stats(ctx);
  if(a==='broadcast'){await setState(ctx.from.id,{admin:true,flow:'broadcast'});return ctx.reply('যে টেক্সট/ছবি/ভিডিও/ফাইল Broadcast করতে চান সেটি পাঠান।');}
  if(a==='settings')return ctx.reply('Payment account details সেট করতে নিচের বাটন চাপুন।',Markup.inlineKeyboard([[Markup.button.callback('bKash','adm:setpay:bkash'),Markup.button.callback('Nagad','adm:setpay:nagad')],[Markup.button.callback('Rocket','adm:setpay:rocket'),Markup.button.callback('Binance','adm:setpay:binance')]]));
  if(a.startsWith('setpay:')){const method=a.split(':')[1];await setState(ctx.from.id,{admin:true,flow:'paymentdetails',target:`${method}:number`});return ctx.reply(`${method} account number/wallet/email লিখুন:`);}
  if(a.startsWith('depok:'))return approveDeposit(ctx,a.split(':')[1]);if(a.startsWith('deprej:'))return rejectDeposit(ctx,a.split(':')[1]);if(a.startsWith('payok:'))return approveOrder(ctx,a.split(':')[1]);if(a.startsWith('payrej:'))return rejectOrder(ctx,a.split(':')[1]);
  if(a.startsWith('toggleproduct:')){const id=a.split(':')[1],p=await get(`products/${id}`);if(p){await set(`products/${id}/active`,p.active===false);return ctx.reply('Product status updated.');}}
  if(a.startsWith('addpackage:')){const id=a.split(':')[1];await setState(ctx.from.id,{admin:true,flow:'package',productId:id,step:0,data:{}});return ctx.reply('নতুন Package-এর নাম লিখুন:');}
  if(a.startsWith('setpay:')){const method=a.split(':')[1];await setState(ctx.from.id,{admin:true,flow:'paymentdetails',target:`${method}:number`});return ctx.reply(`${method} account number/wallet/email লিখুন:`);}
 });
 bot.on('text',async (ctx,next)=>{const s=await getState(ctx.from.id);if(s?.admin&&s.flow==='package'){const val=ctx.message.text.trim();if(s.step===0){s.data.name=val;s.step=1;await setState(ctx.from.id,s);return ctx.reply('Package price লিখুন:');}const price=Number(val);if(!Number.isFinite(price)||price<0)return ctx.reply('সঠিক দাম লিখুন।');const id=`pkg_${Date.now()}`;await set(`products/${s.productId}/packages/${id}`,{name:s.data.name,price,active:true});await clearState(ctx.from.id);return ctx.reply('✅ Package যোগ হয়েছে।',adminMenu());}if(s?.admin){if(await handleAdminText(ctx))return;}return next();});
 bot.on(['photo','video','document'],async (ctx,next)=>{if(!isAdmin(ctx))return next();const s=await getState(ctx.from.id);if(s?.admin&&s.flow==='broadcast'){await clearState(ctx.from.id);const users=await get('users',{});let sent=0,failed=0;await ctx.reply(`📢 Broadcast শুরু। মোট ${Object.keys(users).length} জন।`);for(const id of Object.keys(users)){try{await ctx.telegram.copyMessage(Number(id),ctx.chat.id,ctx.message.message_id);sent++;}catch{failed++;}await new Promise(r=>setTimeout(r,35));}return ctx.reply(`Broadcast শেষ। সফল: ${sent}, ব্যর্থ: ${failed}`,adminMenu());}return next(); });
}
module.exports = { registerAdmin };
