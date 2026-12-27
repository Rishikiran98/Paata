// GET -> packs and balance. POST {pack} -> a Stripe Checkout page for that pack.
import { session, owner } from './_auth.js';
import { paid, PACKS, balance } from './_credits.js';

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  if (!paid()) return res.status(200).json({ enabled: false });
  const user = session(req);
  if (req.method === 'GET' && owner(req)) return res.status(200).json({ enabled: true, owner: true });
  try {
    if (req.method === 'GET')
      return res.status(200).json({ enabled: true, packs: PACKS, seconds: user ? await balance(user.id) : 0, freeMinutes: Number(process.env.DAILY_VISITOR_MINUTES) || 1 });
    if (req.method !== 'POST') return res.status(405).json({ error: 'Use GET or POST.' });
    if (!user) return res.status(401).json({ error: 'Sign in with Google first.' });
    const name = String(req.body?.pack);
    if (!Object.hasOwn(PACKS, name)) return res.status(400).json({ error: 'Pick a pack.' });
    const pack = PACKS[name];
    const site = `https://${req.headers.host}`;
    const r = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        mode: 'payment',
        success_url: `${site}/?paid=1`,
        cancel_url: `${site}/`,
        client_reference_id: user.id,
        'line_items[0][quantity]': '1',
        'line_items[0][price_data][currency]': 'usd',
        'line_items[0][price_data][unit_amount]': String(pack.cents),
        'line_items[0][price_data][product_data][name]': `Paata: ${pack.minutes} minutes of songs`,
        'metadata[app]': 'paata',
        'metadata[user]': user.id,
        'metadata[seconds]': String(pack.minutes * 60),
      }),
    });
    const out = await r.json();
    if (!r.ok) {
      console.error('Stripe', r.status, out.error?.message);
      return res.status(502).json({ error: 'The payment page did not open. Try again.' });
    }
    res.status(200).json({ url: out.url });
  } catch (e) {
    console.error('checkout', e);
    res.status(502).json({ error: 'The payment page did not open. Try again.' });
  }
}
