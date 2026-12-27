// Paid song time, kept in seconds in Upstash Redis. Payments switch on only when everything
// they need is set, because a balance held in server memory would be lost.
const url = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

export const paid = () => Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET && process.env.GOOGLE_CLIENT_ID && url() && token());

// Each account gets this once, the first time it is seen with payments on. Then it buys more.
export const freeMinutes = () => {
  const set = process.env.SIGNUP_FREE_MINUTES;
  return set && Number(set) >= 0 ? Number(set) : 60;
};

export const PACKS = { small: { minutes: 10, cents: 499 }, large: { minutes: 30, cents: 1199 } };

async function redis(...command) {
  const r = await fetch(url(), { method: 'POST', headers: { authorization: `Bearer ${token()}` }, body: JSON.stringify(command) });
  const out = await r.json();
  if (!r.ok || out.error) throw new Error(`balance store: ${out.error || r.status}`);
  return out.result;
}

const key = user => `paata:credit:${user}`;
export const balance = async user => Number(await redis('GET', key(user))) || 0;

// Takes the seconds only if there are enough, in one step so two songs cannot spend the same time.
const TAKE = "if tonumber(redis.call('GET',KEYS[1]) or '0') < tonumber(ARGV[1]) then return 0 end redis.call('DECRBY',KEYS[1],ARGV[1]) return 1";
export const take = async (user, seconds) => (await redis('EVAL', TAKE, '1', key(user), String(seconds))) === 1;
export const giveBack = (user, seconds) => redis('INCRBY', key(user), String(seconds));

// Adds bought time once per Stripe checkout, however often Stripe repeats the message.
const GRANT = "if redis.call('SETNX',KEYS[1],'1') == 0 then return 0 end redis.call('INCRBY',KEYS[2],ARGV[1]) return 1";
export const grant = (checkout, user, seconds) => redis('EVAL', GRANT, '2', `paata:checkout:${checkout}`, key(user), String(seconds));
export const welcome = user => grant(`welcome:${user}`, user, Math.round(freeMinutes() * 60));
