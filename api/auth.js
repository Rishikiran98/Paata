// GET -> who is signed in. POST {credential} -> sign in (also signs up). DELETE -> sign out.
import { clientId, googleUser, cookie, session } from './_auth.js';
import { paid, freeMinutes } from './_credits.js';

export default async function handler(req, res) {
  res.setHeader('cache-control', 'no-store');
  const id = clientId();
  if (req.method === 'GET') return res.status(200).json({ clientId: id, user: id && process.env.ELEVENLABS_API_KEY ? session(req) : null, free: paid() ? freeMinutes() : 0 });
  if (req.method === 'DELETE') {
    res.setHeader('set-cookie', cookie(null));
    return res.status(200).json({ ok: true });
  }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use GET, POST or DELETE.' });
  if (!id || !process.env.ELEVENLABS_API_KEY) return res.status(501).json({ error: 'Sign-in is not set up yet.' });
  try {
    const user = await googleUser(req.body?.credential);
    if (!user) return res.status(401).json({ error: 'Google sign-in did not work. Try again.' });
    res.setHeader('set-cookie', cookie(user));
    res.status(200).json({ user });
  } catch (e) {
    console.error('sign-in', e);
    res.status(502).json({ error: 'Google sign-in did not work. Try again.' });
  }
}
