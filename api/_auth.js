// Google sign-in. Sign-in is required only once GOOGLE_CLIENT_ID is set.
import { createHmac, createPublicKey, timingSafeEqual, verify } from 'node:crypto';

// Only a real client ID is ever used or sent to the browser. A client secret pasted into this setting
// by mistake would otherwise be published by /api/auth.
export const clientId = () => {
  const id = (process.env.GOOGLE_CLIENT_ID || '').trim();
  return id.endsWith('.apps.googleusercontent.com') ? id : '';
};
const mac = text => createHmac('sha256', process.env.SESSION_SECRET || process.env.ELEVENLABS_API_KEY).update('session:' + text).digest('base64url');
const json = part => JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));

export async function googleUser(credential) {
  const [head, body, signature] = String(credential).split('.');
  if (!signature) return null;
  const { kid, alg } = json(head);
  const { keys } = await (await fetch('https://www.googleapis.com/oauth2/v3/certs')).json();
  const jwk = keys.find(k => k.kid === kid);
  if (!jwk || alg !== 'RS256') return null;
  if (!verify('RSA-SHA256', Buffer.from(`${head}.${body}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(signature, 'base64url'))) return null;
  const c = json(body);
  if (c.aud !== clientId() || !['accounts.google.com', 'https://accounts.google.com'].includes(c.iss) || !(c.exp * 1000 > Date.now())) return null;
  const email = c.email_verified === true || c.email_verified === 'true' ? String(c.email || '').toLowerCase() : '';
  return { id: c.sub, name: c.given_name || c.name || 'You', email };
}

export function cookie(user) {
  const value = user ? Buffer.from(JSON.stringify({ ...user, exp: Date.now() + 30 * 864e5 })).toString('base64url') : '';
  return `paata=${user ? `${value}.${mac(value)}` : ''}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${user ? 30 * 86400 : 0}`;
}

export function session(req) {
  const found = /(?:^|;\s*)paata=([\w-]+)\.([\w-]+)/.exec(req.headers?.cookie || '');
  if (!found) return null;
  const [, value, signature] = found;
  const a = Buffer.from(mac(value));
  const b = Buffer.from(signature);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  const user = json(value);
  return user.exp > Date.now() ? { id: user.id, name: user.name, email: user.email || '' } : null;
}

// Accounts listed in OWNER_EMAILS (comma separated) make songs with no limit and no payment.
export function owner(req) {
  const email = process.env.OWNER_EMAILS && session(req)?.email;
  return Boolean(email) && process.env.OWNER_EMAILS.toLowerCase().split(',').some(e => e.trim() === email);
}

export function signedIn(req, res) {
  if (!clientId() || session(req)) return true;
  res.status(401).json({ error: 'Sign in with Google to make songs.' });
  return false;
}
