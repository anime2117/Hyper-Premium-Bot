const { Telegraf } = require('telegraf');
const cfg = require('./lib/config');
require('./lib/firebase');
const { registerCustomer } = require('./handlers/customer');
const { registerAdmin } = require('./handlers/admin');

const bot = new Telegraf(cfg.botToken);
registerCustomer(bot);
registerAdmin(bot);
bot.catch((err, ctx) => {
  console.error('Bot error:', err);
  if (ctx?.chat?.id) ctx.telegram.sendMessage(ctx.chat.id, 'দুঃখিত, একটি সমস্যা হয়েছে। অনুগ্রহ করে আবার চেষ্টা করুন।').catch(()=>{});
});
(async () => {
  await bot.launch();
  console.log(`${cfg.storeName} bot is running.`);
  const me = await bot.telegram.getMe();
  console.log(`Bot username: @${me.username}`);
})();
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
