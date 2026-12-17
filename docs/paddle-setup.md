# Paddle setup (owner steps)

Billing in Vyris stays switched off until all five required env vars below are set in Vercel. With any of them missing, nobody is limited, upgrade buttons say "Coming soon", and the webhook answers 404. Do everything in a **sandbox** account first.

Plans are per workspace:

| Plan | Price | Limits (only while billing is on) |
| --- | --- | --- |
| Free | $0 | 1 connected inbox, 50 email suggestions a month, 1 seat |
| Pro | $19 / month, 14-day trial | 3 connected inboxes, unlimited suggestions (daily AI fair use still applies), 1 seat |
| Team | $49 / month | 3 inboxes per person, unlimited suggestions, 5 seats |

Seats count members plus pending invites. Existing members are never removed when a workspace is over a limit; only new invites, new inbox connections and new email suggestions wait.

## 1. Sandbox account

1. Sign up at https://sandbox-login.paddle.com/signup (separate from the live account).
2. **Checkout > Checkout settings > Default payment link**: set `https://vyris.vercel.app/settings/billing`. Paddle requires a default payment link before Paddle.js can open a checkout.

## 2. Products and prices

1. **Catalog > Products > New product**: name `Vyris Pro`, tax category `Standard digital goods`.
2. Add a price: `$19.00 USD`, billing period **Monthly**, **Trial period 14 days**. This trial setting is what gives new Pro customers their 14-day trial; Vyris does not create trials itself. Copy the price ID (`pri_...`).
3. New product `Vyris Team`, price `$49.00 USD`, Monthly, no trial, quantity 1. Copy its price ID.

## 3. API key and client-side token

1. **Developer tools > Authentication > API keys > New API key**. Give it permission to read customers and subscriptions and to create customer portal sessions (or full access if you prefer). Copy it once (`pdl_sdbx_apikey_...`).
2. **Developer tools > Authentication > Client-side tokens > New client-side token**. Copy it (`test_...`). This one is public by design; it is sent to the browser to open the checkout.

## 4. Webhook (notification destination)

1. **Developer tools > Notifications > New destination**.
2. Type **URL**, endpoint `https://vyris.vercel.app/api/billing/webhook`, usage type **Platform**.
3. Select these events:
   - `subscription.created`
   - `subscription.updated`
   - `subscription.canceled`
   - `subscription.past_due`
   - `subscription.activated`
   - `subscription.trialing`
   - `subscription.paused`
   - `subscription.resumed`
   - `transaction.completed`
4. Save, then open the destination and copy its **Secret key** (`pdl_ntfset_...`).

## 5. Vercel environment variables

Project **vyris** > Settings > Environment Variables. Add for Production (and Preview if you want to test previews):

| Name | Value |
| --- | --- |
| `PADDLE_API_KEY` | API key from step 3 |
| `NEXT_PUBLIC_PADDLE_CLIENT_TOKEN` | client-side token from step 3 |
| `PADDLE_WEBHOOK_SECRET` | destination secret key from step 4 |
| `PADDLE_PRICE_PRO` | Pro price ID |
| `PADDLE_PRICE_TEAM` | Team price ID |
| `PADDLE_ENV` | `sandbox` (optional; without it Vyris uses sandbox when the client token starts with `test_`) |

Redeploy after adding them (env vars only apply to new deployments). Never paste these values into chat, code or commits.

## 6. Test in sandbox

1. Log in as a workspace **owner**, open **Settings > Billing**, click **Start 14-day free trial**.
2. Pay with test card `4242 4242 4242 4242`, any name, any future expiry, CVC `100`. Decline test: `4000 0000 0000 0002`. 3DS test: `4000 0038 0000 0446`.
3. Back on Billing the plan should read **Pro · Trial · 14 days left** within a few seconds. If not, check **Developer tools > Notifications > (destination) > Logs** for the delivery status and Vercel runtime logs for `[billing]`.
4. **Manage subscription** and **Cancel subscription** open Paddle's customer portal. After cancelling, the plan shows "Ends on <date>" and drops to Free when Paddle sends `subscription.canceled`.
5. You can replay events from **Notifications > Simulations**; Vyris ignores events it has already processed.

## 7. Going live

1. Complete Paddle's live account verification and get **vyris.vercel.app** (or your own domain) approved as a checkout domain.
2. Recreate the two products and prices (with the 14-day trial on Pro), the API key, client-side token (`live_...`) and notification destination in the **live** dashboard, and set the live default payment link.
3. Replace the five Vercel env vars with the live values and set `PADDLE_ENV=production` (or remove it). Redeploy.
4. Do one real purchase and refund it from the Paddle dashboard to confirm the whole loop.
5. Update the homepage FAQ answer "What will it cost?" (src/components/marketing/WaitlistPage.tsx), which still says Vyris is free while early. The /pricing page switches its own wording automatically.

## Turning billing off again

Remove `PADDLE_API_KEY` (or any of the five required vars) and redeploy. Limits stop immediately; stored subscription rows stay in the database.
