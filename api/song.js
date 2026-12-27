// POST /api/song -> MP3. The ElevenLabs key stays on the server.
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const config = { maxDuration: 300 };

const LANGUAGES = { te: 'Telugu (తెలుగు script)', hi: 'Hindi (Devanagari script)', ta: 'Tamil (தமிழ் script)', en: 'English' };
const STYLES = {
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
const TONES = {
  funny: 'Make it genuinely funny: playful wordplay, comic timing, a surprising twist and a chorus worth repeating. Tease kindly, never cruelly.',
  heartfelt: 'Make it heartfelt and sincere, with quiet, honest moments and no clichés.',
  romantic: 'Make it romantic and tender, specific to these people rather than generic.',
  hype: 'Make it a high-energy hype anthem with a chantable chorus.',
};
const LENGTHS = [30, 60, 120, 180, 300];
const VOICES = { female: 'female lead vocal', male: 'male lead vocal' };

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Use POST.' });
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) return res.status(500).json({ error: 'Add ELEVENLABS_API_KEY in the project settings, then redeploy.' });

  const { idea = '', lyrics = '', language, style, voice, tone = 'funny', seconds = 60, take = 1 } = req.body || {};
  const length = Number(seconds);
  if (!LANGUAGES[language] || !STYLES[style] || !VOICES[voice]) return res.status(400).json({ error: 'Pick a language, style and voice.' });
  if (!TONES[tone] || !LENGTHS.includes(length)) return res.status(400).json({ error: 'Pick a tone and length.' });
  if (!String(idea).trim() && !String(lyrics).trim()) return res.status(400).json({ error: 'Add some words or lyrics.' });

  const prompt = [
    `An original song sung in ${LANGUAGES[language]} with natural native pronunciation.`,
    `Style: ${STYLES[style]}. ${VOICES[voice]}.`,
    length <= 30 ? 'A short song: one verse and a hook.' : length <= 60 ? 'One verse and a chorus.' : 'A full song with several verses, a repeating chorus and a bridge.',
    String(lyrics).trim()
      ? `Sing exactly these lyrics:\n${String(lyrics).slice(0, 2000)}`
      : [
          `Write fresh lyrics in that language. ${TONES[tone]}`,
          'Be perceptive: notice how the listener likely feels and what they really mean, not just the literal words.',
          'Work in every name, place and detail they give. Use everyday speech and concrete images.',
          Number(take) > 1 ? `This is version ${Number(take) | 0}: take a clearly different angle and hook.` : '',
          `Their words: ${String(idea).slice(0, 1000)}`,
        ].join('\n'),
  ].join('\n');

  const r = await fetch('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128', {
    method: 'POST',
    headers: { 'xi-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({ prompt, model_id: 'music_v2_5', music_length_ms: length * 1000 }),
  });
  if (!r.ok) {
    const detail = await r.text();
    console.error('ElevenLabs', r.status, detail);
    return res.status(502).json({ error: `The music service refused (${r.status}). ${detail.slice(0, 200)}` });
  }
  res.setHeader('content-type', 'audio/mpeg');
  res.setHeader('cache-control', 'no-store');
  // Streamed, because long songs are bigger than Vercel allows in a single buffered reply.
  await pipeline(Readable.fromWeb(r.body), res);
}
