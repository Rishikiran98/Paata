// POST /api/plan -> lyrics, section by section. Claude writes them if it has a key, else ElevenLabs does.
import { signedIn } from './_auth.js';
import { writes, write } from './_writer.js';
import { LANGUAGES, MIXES, TONES, OCCASIONS, STYLES, VOICES, LENGTHS, eleven, refused, ready, spend } from './_lib.js';

export const config = { maxDuration: 300 };

// Three takes are asked for at once, so each is given its own direction.
const ANGLES = [
  'a loud party banger built on one shoutable hook',
  'a comedy sketch in song, with characters talking back to each other',
  'absurdly over-dramatic, treating this small thing like a great heartbreak or an epic battle',
];

export default async function handler(req, res) {
  if (!ready(req, res) || !signedIn(req, res)) return;
  const { idea = '', who = '', did = '', phrase = '', language, style, voice, tone = 'funny', occasion = 'none', mix = false, seconds = 60, take = 1, previous = '' } = req.body || {};
  const length = Number(seconds);
  if (!LANGUAGES[language] || !STYLES[style] || !VOICES[voice] || !TONES[tone] || !(occasion in OCCASIONS) || !LENGTHS.includes(length))
    return res.status(400).json({ error: 'Pick a language, style, voice, tone and length.' });
  if (![idea, who, did].some(x => String(x).trim())) return res.status(400).json({ error: 'Tell me what the song is about.' });

  const over = await spend(req, 'plan', 1, 40, 500);
  if (over) return res.status(429).json({ error: over });

  const line = (label, value, max) => (String(value).trim() ? `${label}: ${String(value).slice(0, max)}` : '');
  const prompt = [
    `An original ${STYLES[style]} song with ${VOICES[voice]}, sung in ${LANGUAGES[language]}.`,
    mix && MIXES[language] ? `Mix in everyday English words the way people really talk (${MIXES[language]}).` : '',
    `Write fresh lyrics. ${TONES[tone]}`,
    voice === 'duet' ? 'It is a duet: a female and a male singer answer and tease each other in alternating verses, then share the chorus.' : '',
    OCCASIONS[occasion],
    writes() ? 'Notice what is really funny or true here, and build on that.' : 'Be perceptive: notice how the listener likely feels and what is really meant. Use every name and detail below, in everyday speech with concrete images.',
    writes() && tone === 'funny' ? `This take is ${ANGLES[(Math.max(1, Number(take) | 0) - 1) % 3]}.` : '',
    length <= 30 ? 'One verse and a hook.' : length <= 60 ? 'One verse and a chorus.' : 'Several verses, a repeating chorus and a bridge.',
    line('Who it is about', who, 120),
    line('What they did', did, 400),
    line('Their catchphrase', phrase, 120),
    line('More', idea, 1000),
    Number(take) > 1 ? `This is version ${Number(take) | 0}: take a clearly different angle and hook.` : '',
    String(previous).trim() ? `Here is the last draft. Keep its story but make it much funnier, with sharper jokes:\n${String(previous).slice(0, 1500)}` : '',
  ].filter(Boolean).join('\n').slice(0, 4100);

  if (writes()) {
    try {
      const sections = await write({ brief: prompt, language, seconds: length });
      if (!sections.length) return res.status(502).json({ error: 'No lyrics came back. Try again.' });
      return res.status(200).json({ sections });
    } catch (e) {
      console.error('write', e);
      return res.status(502).json({ error: e.message });
    }
  }

  const r = await eleven('music/plan', { prompt, music_length_ms: length * 1000, model_id: 'music_v2_5' });
  if (!r.ok) return refused(res, r);
  const plan = await r.json();
  const parts = plan.chunks || plan.composition_plan?.chunks || plan.sections || [];
  const sections = parts.map(c => {
    const lines = String(c.text ?? [c.section_name && `[${c.section_name}]`, ...(c.lines || [])].filter(Boolean).join('\n')).split('\n');
    const label = /^\s*\[.*\]\s*$/.test(lines[0] || '') ? lines.shift().trim().slice(1, -1) : 'Section';
    return { label, lyrics: lines.join('\n').trim(), ms: Number(c.duration_ms) || 10000 };
  });
  if (!sections.length) return res.status(502).json({ error: 'No lyrics came back. Try again.' });
  res.status(200).json({ sections });
}
