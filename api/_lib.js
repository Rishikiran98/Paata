// Shared by the API routes. Files starting with "_" are not public endpoints.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { session, owner } from './_auth.js';

export const LANGUAGES = { te: 'Telugu (తెలుగు script)', hi: 'Hindi (Devanagari script)', ta: 'Tamil (தமிழ் script)', en: 'English' };
export const MIXES = { te: 'Tenglish', hi: 'Hinglish', ta: 'Tanglish' };
export const STYLES = {
  auto: '',
  indie: 'intimate independent bedroom indie folk, fingerpicked acoustic guitar, soft brushed drums',
  melody: 'warm Indian film-style melody, flute, strings, gentle tabla',
  folk: 'energetic South Asian folk, dhol and hand percussion, call and response',
  lofi: 'mellow lo-fi, dusty drums, electric piano',
  pop: 'bright modern pop, big chorus, synth bass',
  acoustic: 'tender acoustic ballad, piano and acoustic guitar, intimate close vocal',
  rock: 'indie rock, jangly electric guitars, live drums, driving bass',
  synth: '1980s-inspired synth-pop, analog synths, gated drums',
  dream: 'dream pop, washed reverb guitars, airy layered vocals',
  rnb: 'smooth contemporary R&B, warm chords, deep bass, laid-back groove',
  soul: 'classic soul, horns, organ, expressive vocal',
  hiphop: 'melodic hip-hop, rapped verses with a sung hook, punchy drums and 808 bass',
  country: 'modern country, acoustic strumming, pedal steel, storytelling vocal',
  jazz: 'late-night vocal jazz, upright bass, brushed drums, piano',
  reggae: 'sunny reggae, offbeat guitar, round bass, relaxed groove',
  dance: 'upbeat electronic dance pop, four-on-the-floor kick, big build and drop',
  punk: 'energetic pop punk, distorted guitars, fast drums, shout-along chorus',
};
export const VOICES = { auto: 'lead vocal', female: 'female lead vocal', male: 'male lead vocal', duet: 'male and female duet, trading verses and singing the chorus together' };
export const TONES = {
  auto: '',
  funny: 'Make it genuinely funny: playful wordplay, comic timing, a surprising twist and a chorus worth repeating. Tease kindly, never cruelly.',
  heartfelt: 'Make it heartfelt and sincere, with quiet, honest moments and no clichés.',
  romantic: 'Make it romantic and tender, specific to these people rather than generic.',
  hype: 'Make it a high-energy hype anthem with a chantable chorus.',
};
export const OCCASIONS = {
  none: '',
  birthday: 'This is a birthday roast: celebrate them while teasing them affectionately.',
  wedding: 'This is for a wedding: warm, joyful, fit to play in front of both families.',
  farewell: 'This is a farewell: shared memories and good wishes.',
  apology: 'This is an apology: sincere, owns the mistake, never blames the listener.',
  hostel: 'This is about hostel and college memories: in-jokes, late nights, bad food, friendship.',
};
export const LENGTHS = [30, 60, 120, 180, 300];

const post = (req, res) => (req.method === 'POST' ? true : (res.status(405).json({ error: 'Use POST.' }), false));

export async function eleven(path, body) {
  return fetch('https://api.elevenlabs.io/v1/' + path, {
    method: 'POST',
    headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export async function refused(res, r) {
  const detail = await r.text();
  console.error('ElevenLabs', r.status, detail);
  return res.status(502).json({ error: `The music service refused (${r.status}). ${detail.slice(0, 200)}` });
}

export function ready(req, res) {
  if (!post(req, res)) return false;
  if (process.env.ELEVENLABS_API_KEY) return true;
  res.status(500).json({ error: 'Add ELEVENLABS_API_KEY in the project settings, then redeploy.' });
  return false;
}

// Daily limits. With Upstash Redis connected they are exact. Without it each server copy
// counts in memory, which slows abuse down but does not stop it.
const memory = new Map();
async function add(key, amount) {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    try {
      const r = await fetch(`${url}/pipeline`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify([['INCRBY', key, amount], ['EXPIRE', key, 172800]]),
      });
      const [first] = await r.json();
      if (typeof first?.result === 'number') return first.result;
    } catch (e) {
      console.error('limit store', e);
    }
  }
  memory.set(key, (memory.get(key) || 0) + amount);
  return memory.get(key);
}

export async function spend(req, kind, amount, visitorMax, siteMax) {
  if (owner(req)) return '';
  const day = new Date().toISOString().slice(0, 10);
  const ip = String(req.headers?.['x-real-ip'] || req.headers?.['x-forwarded-for'] || 'unknown').split(',')[0].trim();
  const who = createHash('sha256').update((process.env.ELEVENLABS_API_KEY && session(req)?.id) || ip).digest('hex').slice(0, 16);
  const mine = `paata:${kind}:${day}:${who}`;
  const all = `paata:${kind}:${day}:site`;
  if ((await add(mine, amount)) > visitorMax) {
    await add(mine, -amount);
    return 'You have reached today’s limit. Come back tomorrow.';
  }
  if ((await add(all, amount)) > siteMax) {
    await add(all, -amount);
    await add(mine, -amount);
    return 'Paata has made all of today’s songs. Come back tomorrow.';
  }
  return '';
}

// Proves that a shared song really came from this site.
export const idOf = audio => createHash('sha256').update(audio).digest('hex').slice(0, 24);
export const sign = id => createHmac('sha256', process.env.ELEVENLABS_API_KEY).update(id).digest('hex');
export const signed = (id, sig) => {
  const a = Buffer.from(sign(id));
  const b = Buffer.from(String(sig));
  return a.length === b.length && timingSafeEqual(a, b);
};
