# Paata

Songs from 30 seconds to 5 minutes in Telugu, Hindi, Tamil or English, made with the ElevenLabs Music API.

## Put it online
1. Import this repository at https://vercel.com/new (no build settings needed).
2. In the project's Environment Variables, add:
   - `ELEVENLABS_API_KEY`: your ElevenLabs key
3. Redeploy.

## Optional settings
- **Share links:** in the Vercel project, open Storage, create a **public Blob store** and connect it. Redeploy.
- **Exact daily limits:** add **Upstash Redis** from the Vercel Marketplace and connect it. Redeploy. Without it, limits are counted in memory and only slow abuse down.
- `DAILY_VISITOR_MINUTES` (default 10) and `DAILY_SITE_MINUTES` (default 60): minutes of music per day.

Anyone who can open the site can make songs using your ElevenLabs credits, so set a credit limit on the key.

Never commit keys to this repository.
