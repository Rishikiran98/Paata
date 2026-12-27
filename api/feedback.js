// POST /api/feedback -> remembers how one listener took one song, for the learning layer.
import { createHash } from 'node:crypto';
import { signedIn, session } from './_auth.js';
import { LANGUAGES, STYLES, TONES, ready, spend, signed } from './_lib.js';
import { stores, record } from './_learn.js';

export const config = { maxDuration: 120 };

export default async function handler(req, res) {
  if (!ready(req, res) || !signedIn(req, res)) return;
  const { hash, sig, language, style, tone, lyrics = '', rating = 0, plays = 0, heard = 0, shared = false } = req.body || {};
  if (!hash || !sig || !signed(hash, sig) || !LANGUAGES[language] || !Object.hasOwn(STYLES, style) || !Object.hasOwn(TONES, tone) || !String(lyrics).trim())
    return res.status(400).json({ error: 'That song cannot be rated.' });
  if (!stores()) return res.status(200).json({ saved: false });
  if (await spend(req, 'feedback', 1, 300, 5000)) return res.status(429).json({ error: 'Too many ratings today.' });

  const who = createHash('sha256').update(String(session(req)?.id || req.headers?.['x-real-ip'] || 'unknown')).digest('hex').slice(0, 16);
  const number = (x, max) => Math.max(0, Math.min(max, Number(x) || 0));
  try {
    await record(language, `${who}:${hash}`, {
      lyrics: String(lyrics).slice(0, 2000), style, tone,
      rating: Math.sign(Number(rating) || 0), plays: number(plays, 50), heard: number(heard, 20), shared: Boolean(shared),
    });
  } catch (e) {
    console.error('feedback', e);
    return res.status(502).json({ error: 'Could not save that.' });
  }
  res.status(200).json({ saved: true });
}
