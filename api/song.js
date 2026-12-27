// POST /api/song -> MP3 sung from lyric sections. This is the call that costs credits.
import { signedIn, session, owner } from './_auth.js';
import { paid, welcome, take, giveBack } from './_credits.js';
import { LANGUAGES, STYLES, VOICES, LENGTHS, eleven, refused, ready, spend, idOf, sign } from './_lib.js';

export const config = { maxDuration: 300 };

// Make the sections add up to exactly the length chosen, within ElevenLabs' 3 to 120 seconds each.
export function fit(sections, total) {
  const list = sections.slice(0, Math.min(30, Math.floor(total / 3000)));
  while (list.length * 120000 < total) list.push({ ...list[list.length - 1] });
  const weight = list.reduce((n, s) => n + (Number(s.ms) > 0 ? Number(s.ms) : 10000), 0);
  const out = list.map(s => ({ ...s, ms: Math.max(3000, Math.min(120000, Math.round((total * (Number(s.ms) > 0 ? Number(s.ms) : 10000)) / weight))) }));
  let left = total - out.reduce((n, s) => n + s.ms, 0);
  for (const s of out) {
    const next = Math.max(3000, Math.min(120000, s.ms + left));
    left -= next - s.ms;
    s.ms = next;
  }
  return out;
}

export default async function handler(req, res) {
  if (!ready(req, res) || !signedIn(req, res)) return;
  const { sections, language, style, voice, seconds } = req.body || {};
  const length = Number(seconds);
  if (!LANGUAGES[language] || !STYLES[style] || !VOICES[voice] || !LENGTHS.includes(length))
    return res.status(400).json({ error: 'Pick a language, style, voice and length.' });
  if (!Array.isArray(sections) || !sections.length || !sections.some(s => String(s?.lyrics || '').trim()))
    return res.status(400).json({ error: 'There are no lyrics to sing yet.' });

  const minutes = name => (Number(process.env[name]) || 0) * 60;
  // With payments on, a song comes out of the account's minutes: the free ones given at
  // sign-up, then bought ones. Without payments there is a free daily limit instead.
  const buyer = paid() && !owner(req) ? session(req)?.id : null;
  if (buyer) {
    try {
      await welcome(buyer);
      if (!(await take(buyer, length))) return res.status(402).json({ error: 'Not enough minutes for this length. Buy more, or pick a shorter song.' });
    } catch (e) {
      console.error('take', e);
      return res.status(502).json({ error: 'Could not check your minutes. Try again.' });
    }
  } else {
    const over = await spend(req, 'seconds', length, minutes('DAILY_VISITOR_MINUTES') || 600, minutes('DAILY_SITE_MINUTES') || 3600);
    if (over) return res.status(429).json({ error: over });
  }
  // A song that fails must not cost the account any minutes.
  const refund = () => (buyer ? giveBack(buyer, length).catch(e => console.error('refund owed', buyer, length, e)) : null);

  const styles = [...STYLES[style].split(', '), `sung in ${LANGUAGES[language].split(' (')[0]} with natural native pronunciation`];
  // In a duet the verses alternate between the two singers and choruses are shared.
  let verse = 0;
  const singer = label => (voice !== 'duet' ? VOICES[voice] : /chorus|hook|bridge/i.test(label) ? 'male and female duet singing together in harmony' : verse++ % 2 ? 'male lead vocal' : 'female lead vocal');
  const chunks = fit(sections.map(s => ({ label: String(s?.label || 'Verse').replace(/[[\]\n]/g, '').slice(0, 40), lyrics: String(s?.lyrics || ''), ms: s?.ms })), length * 1000)
    .map(s => ({
      text: [`[${s.label}]`, ...s.lyrics.split('\n').map(l => l.trim().slice(0, 200)).filter(Boolean).slice(0, 29)].join('\n'),
      duration_ms: s.ms,
      positive_styles: [...styles, singer(s.label)],
      negative_styles: [],
      context_adherence: 'high',
    }));

  // Five minutes at 128 kbps is over Vercel's 4.5 MB reply limit, so it is sent at 96.
  let audio;
  try {
    const r = await eleven(`music?output_format=mp3_44100_${length > 180 ? 96 : 128}`, { composition_plan: { chunks }, model_id: 'music_v2_5' });
    if (!r.ok) {
      await refund();
      return refused(res, r);
    }
    audio = Buffer.from(await r.arrayBuffer());
  } catch (e) {
    console.error('song', e);
    await refund();
    return res.status(502).json({ error: 'The song did not finish. Try again.' });
  }
  const id = idOf(audio);
  res.setHeader('content-type', 'audio/mpeg');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-song-id', id);
  res.setHeader('x-song-sig', sign(id));
  res.send(audio);
}
