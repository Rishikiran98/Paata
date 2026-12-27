// Paid song time, kept in seconds in Upstash Redis. Payments switch on only when everything
// they need is set, because a balance held in server memory would be lost.
import { clientId } from './_auth.js';

const url = () => process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = () => process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

export const paid = () => Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET && clientId() && url() && token());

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

// Adds bought time once per Stripe checkout, however often Stripe repeats the message. It also notes
// who the payment was for, so that a later refund or dispute can find the minutes.
const GRANT = "if redis.call('SETNX',KEYS[1],'1') == 0 then return 0 end redis.call('INCRBY',KEYS[2],ARGV[1]) if KEYS[3] then redis.call('SET',KEYS[3],ARGV[2]) end return 1";
export const grant = (checkout, user, seconds, payment) => {
  const keys = [`paata:checkout:${checkout}`, key(user)];
  const args = [String(seconds)];
  if (payment) { keys.push(`paata:payment:${payment}`); args.push(JSON.stringify({ user, seconds })); }
  return redis('EVAL', GRANT, String(keys.length), ...keys, ...args);
};

export const purchase = async payment => JSON.parse((await redis('GET', `paata:payment:${payment}`)) || 'null');

// `due` is how many of a purchase's seconds its refunds, or its dispute, say should be gone. Only the change
// since last time is applied, so repeats do nothing. The balance never goes below zero, and a dispute that is
// won gives back no more than was actually removed.
const CLAWBACK = `
local function num(f) return tonumber(redis.call('HGET',KEYS[1],f) or '0') end
if ARGV[1] == 'won' then redis.call('HSET',KEYS[1],'won','1') redis.call('HSET',KEYS[1],'dispute','0')
elseif ARGV[1] == 'refund' then redis.call('HSET',KEYS[1],'refund',math.max(num('refund'),tonumber(ARGV[2])))
elseif num('won') == 0 then redis.call('HSET',KEYS[1],'dispute',ARGV[2]) end
local target = math.max(num('refund'),num('dispute'))
local change = target - num('asked')
local taken = num('taken')
if change > 0 then
  local t = math.min(change, math.max(tonumber(redis.call('GET',KEYS[2]) or '0'), 0))
  if t > 0 then redis.call('DECRBY',KEYS[2],t) end
  taken = taken + t
elseif change < 0 then
  local g = math.min(-change, taken)
  if g > 0 then redis.call('INCRBY',KEYS[2],g) end
  taken = taken - g
end
redis.call('HSET',KEYS[1],'asked',target)
redis.call('HSET',KEYS[1],'taken',taken)
return taken`;
export const clawback = (payment, user, reason, due = 0) => redis('EVAL', CLAWBACK, '2', `paata:back:${payment}`, key(user), reason, String(due));
export const welcome = user => grant(`welcome:${user}`, user, Math.round(freeMinutes() * 60));
