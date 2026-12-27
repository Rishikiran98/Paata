// Stripe calls this after a payment. It is the only place bought time is added.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { paid, grant } from './_credits.js';

export function genuine(body, header, secret, now = Date.now()) {
  const parts = String(header).split(',').map(p => p.split('='));
  const time = parts.find(p => p[0] === 't')?.[1];
  if (!time || Math.abs(now / 1000 - Number(time)) > 300) return false;
  const want = Buffer.from(createHmac('sha256', secret).update(`${time}.${body}`).digest('hex'));
  return parts.some(([k, v]) => k === 'v1' && v?.length === want.length && timingSafeEqual(Buffer.from(v), want));
}

// The signature covers the exact bytes Stripe sent, so read the body unparsed.
export async function POST(request) {
  if (!paid()) return new Response('Payments are not set up.', { status: 503 });
  const body = await request.text();
  if (!genuine(body, request.headers.get('stripe-signature'), process.env.STRIPE_WEBHOOK_SECRET)) return new Response('Bad signature.', { status: 400 });
  const event = JSON.parse(body);
  const s = event.data?.object;
  const done = ['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type);
  if (done && s.payment_status === 'paid' && s.metadata?.app === 'paata') {
    try {
      await grant(s.id, s.metadata.user, Number(s.metadata.seconds));
    } catch (e) {
      console.error('grant', e);
      return new Response('Try again.', { status: 500 }); // Stripe retries.
    }
  }
  return new Response('ok');
}
