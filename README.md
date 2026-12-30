# Premium E-commerce Telegram Bot

Telegram-only e-commerce bot built with Node.js, Telegraf and Firebase Realtime Database. There is no website or web admin panel.

## Features
- Customer menu, category/product/package browsing and quantity-based purchase summary
- Manual payment with transaction reference and optional screenshot proof
- Admin approval/rejection for deposits and orders
- Manual delivery: admin sends delivery details to the customer from Telegram
- Firebase-backed users, orders, deposits, categories, products and user workflow state
- Telegram-only admin menu (`/admin`), product/category creation, package management, product activation, statistics and broadcast
- Referral link generation and referral attribution capture

## Requirements
- Node.js 20+
- Telegram bot token from `@BotFather`
- Firebase project with Realtime Database enabled
- Firebase service-account JSON

## Setup
1. Create a Telegram bot with `@BotFather` and copy its token.
2. In Firebase Console, create a Realtime Database. Copy its database URL.
3. Firebase Console → Project settings → Service accounts → Generate new private key. Save the JSON as `serviceAccountKey.json` in this project folder. Never share or commit this file.
4. Apply `database.rules.json` in Firebase Realtime Database Rules. The bot uses the Admin SDK; direct client reads/writes are denied by default.
5. Copy `.env.example` to `.env` and fill in:
   - `BOT_TOKEN`
   - `ADMIN_IDS` (your numeric Telegram user ID; multiple IDs separated by commas)
   - `FIREBASE_DATABASE_URL`
   - `FIREBASE_SERVICE_ACCOUNT_PATH=./serviceAccountKey.json`
   - `SUPPORT_USERNAME`
6. Install and run:

```bash
npm install
npm start
```

For development: `npm run dev`. For a VPS with PM2: `npm install -g pm2` then `pm2 start ecosystem.config.js` and `pm2 save`.

## First-time admin setup
1. Open your bot and send `/admin` from an ID listed in `ADMIN_IDS`.
2. Open **Store Settings** and set payment account details for each method you intend to accept.
3. Add categories, then add products using the category's Firebase ID shown in the Categories list.
4. Add further packages from the Products list.
5. Customers can now see active products automatically; no bot restart is required.

## Customer flow
- `/start` opens the store menu.
- Customer chooses category → product → package → quantity → Confirm.
- Customer chooses a manual payment method and submits transaction reference and/or screenshot.
- Admin reviews the order under Pending Orders. After verifying payment, the bot asks the admin for delivery details and sends them to the customer.
- Deposits follow a separate request and approval flow; approved amount is added to the user's balance.

## Firebase data layout
- `users/{telegramId}`
- `categories/{categoryId}`
- `products/{productId}/packages/{packageId}`
- `orders/{orderId}`
- `deposits/{depositId}`
- `settings/paymentDetails/{method}`
- `settings/paymentMethods`
- `userStates/{telegramId}`
- `resellerRequests/{requestId}`

## Important operational notes
- Set a strong Firebase Realtime Database security posture. The bot accesses Firebase using the Admin SDK, which bypasses client security rules. Do not expose service-account credentials.
- Use a VPS/process manager such as PM2 for 24/7 operation (`pm2 start src/index.js --name ecommerce-bot`).
- Manual payment must be verified against the actual payment account before approval. A screenshot or transaction ID alone is not proof of settlement.
- Admin IDs are Telegram numeric IDs, not usernames. Restrict `ADMIN_IDS` to trusted people only.
- Broadcasts are rate-limited with a small delay; Telegram may still reject messages to users who blocked the bot or due to rate limits.
- Referral attribution is recorded, but automatic referral commissions are intentionally not paid until you define a commission policy.
- Product inventory/stock deduction, automated MB checking, reseller pricing and refunds need business-specific rules and are not enabled by default.

## Current implementation scope
This is a runnable starter project with core customer and admin flows. Before production launch, test all flows in a private test bot and add your exact payment account details, support username, inventory rules and business-specific policies. Do not use real customer funds until end-to-end tests pass.
