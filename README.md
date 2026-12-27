# Paata

Songs from 30 seconds to 5 minutes in Telugu, Hindi, Tamil or English, made with the ElevenLabs Music API.

## Put it online
1. Import this repository at https://vercel.com/new (no build settings needed).
2. In the project's Environment Variables, add:
   - `ELEVENLABS_API_KEY`: your ElevenLabs key
3. Redeploy.

## Better lyrics
Add `ANTHROPIC_API_KEY` (from https://console.anthropic.com) and redeploy. Claude then writes the lyrics, with rules for rhythm and rhyme in each language. Without it, ElevenLabs writes them. Set a monthly spend limit on the Anthropic account. `LYRICS_MODEL` changes the model (default `claude-sonnet-5-6`).

## Google sign-in
1. In https://console.cloud.google.com create an OAuth client ID of type **Web application**.
2. Add your site address under **Authorized JavaScript origins**, and publish the app on the consent screen.
3. In Vercel add `GOOGLE_CLIENT_ID` and redeploy. No client secret is needed.

Once it is set, people must sign in to make songs. Shared songs play without signing in.

## Optional settings
- **Share links:** in the Vercel project, open Storage, create a **public Blob store** and connect it. Redeploy.
- **Exact daily limits:** add **Upstash Redis** from the Vercel Marketplace and connect it. Redeploy. Without it, limits are counted in memory and only slow abuse down.
- `DAILY_VISITOR_MINUTES` (default 10) and `DAILY_SITE_MINUTES` (default 60): minutes of music per day.

## Selling minutes (Stripe)
The buy buttons appear only when Google sign-in, Upstash Redis and both Stripe values below are all set.

1. Get ElevenLabs' written approval first. Their API terms limit offering the Music Service to third parties.
2. In the Stripe dashboard create a restricted key that can only write Checkout Sessions (it starts `rk_`), and add it in Vercel as a Sensitive variable named `STRIPE_SECRET_KEY`.
3. In Stripe add a webhook endpoint `https://YOUR-SITE/api/stripe-webhook` for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`, `charge.dispute.created` and `charge.dispute.closed`. Add its signing secret in Vercel as `STRIPE_WEBHOOK_SECRET`.
4. Redeploy. Try it with test keys and Stripe's test card before using live keys.
5. Add your contact email and check the terms and 14-day refund rule in `policies.html`, and move the Vercel project to Pro.

Packs and prices are in `api/_credits.js`. With payments on, each account gets `SIGNUP_FREE_MINUTES` (default 60) once, then buys more; the daily limits below no longer apply to songs. At $0.15 a minute, a fully used 60 minutes costs you about $9 per sign-up, so set a credit limit on your ElevenLabs key. Refund in the Stripe dashboard: the matching share of minutes is removed (never below zero). A dispute removes that purchase's minutes, and winning it gives them back.

## Your own account
Set `OWNER_EMAILS` to your Google email in Vercel, redeploy, then sign out and in again. That account has no limits and never pays. ElevenLabs still charges you for what it generates.

Anyone who can open the site can make songs using your ElevenLabs credits, so set a credit limit on the key.

Never commit keys to this repository.
