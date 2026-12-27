// Stripe calls this after a payment, refund or dispute. It is the only place bought time is added or taken back.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { paid, grant, purchase, clawback } from './_credits.js';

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
  try {
    return await handle(event.type, event.data?.object || {});
  } catch (e) {
    console.error('webhook', event.type, e);
    return new Response('Try again.', { status: 500 }); // Stripe retries.
  }
}

async function handle(type, o) {
  const ok = new Response('ok');
  if (type === 'checkout.session.completed' || type === 'checkout.session.async_payment_succeeded') {
    if (o.payment_status === 'paid' && o.metadata?.app === 'paata') await grant(o.id, o.metadata.user, Number(o.metadata.seconds), o.payment_intent);
  } else if (type === 'charge.refunded' && o.payment_intent) {
    const bought = await purchase(o.payment_intent);
    // Ours but not credited yet: ask Stripe to send this again later.
    if (!bought) return o.metadata?.app === 'paata' ? new Response('Not credited yet.', { status: 500 }) : ok;
    // A part refund removes the same share of the minutes.
    await clawback(o.payment_intent, bought.user, 'refund', Math.round(bought.seconds * o.amount_refunded / o.amount));
  } else if ((type === 'charge.dispute.created' || type === 'charge.dispute.closed') && o.payment_intent) {
    const bought = await purchase(o.payment_intent);
    if (!bought) return ok;
    if (type === 'charge.dispute.created') await clawback(o.payment_intent, bought.user, 'dispute', bought.seconds);
    else if (o.status === 'won' || o.status === 'warning_closed') await clawback(o.payment_intent, bought.user, 'won');
  }
  return ok;
}
