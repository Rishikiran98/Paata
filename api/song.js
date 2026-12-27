// POST /api/song -> MP3 from the listener's line, or from lyric sections. This is the call that costs credits.
import { signedIn, session, owner } from './_auth.js';
import { paid, welcome, take, giveBack } from './_credits.js';
import { learnt } from './_learn.js';
import { LANGUAGES, TONES, STYLES, VOICES, LENGTHS, eleven, refused, ready, spend, idOf, sign } from './_lib.js';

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

// Three genres are drawn at random for each song, so the model cannot keep reaching for the same few.
const GENRES = ["boom bap", "trap", "drill", "grime", "G-funk", "lo-fi hip-hop", "phonk", "jazz rap", "crunk", "cloud rap", "bubblegum pop", "hyperpop", "city pop", "synth-pop", "dream pop", "indie pop", "K-pop style pop", "power pop", "electropop", "disco", "nu-disco", "funk", "P-funk", "Motown soul", "neo-soul", "gospel", "doo-wop", "R&B slow jam", "new jack swing", "quiet storm", "pop punk", "emo", "grunge", "shoegaze", "garage rock", "surf rock", "glam rock", "arena rock", "stoner rock", "post-punk", "ska punk", "psychedelic rock", "prog rock", "thrash metal", "power metal", "nu metal", "doom metal", "metalcore", "hair metal", "folk metal", "country", "outlaw country", "bluegrass", "honky-tonk", "country trap", "Americana", "sea shanty", "Celtic punk", "indie folk", "delta blues", "Chicago blues", "swing", "big band", "bossa nova", "samba", "salsa", "bachata", "reggaeton", "cumbia", "merengue", "mariachi", "tango", "flamenco pop", "reggae", "dub", "dancehall", "ska", "calypso", "soca", "afrobeats", "amapiano", "highlife", "house", "deep house", "techno", "trance", "drum and bass", "dubstep", "UK garage", "jersey club", "eurodance", "hardstyle", "chiptune", "synthwave", "vaporwave", "trip-hop", "ambient pop", "new wave", "goth rock", "Broadway show tune", "cabaret", "barbershop quartet", "polka", "chanson", "opera pop", "a cappella", "marching band", "spoken word over jazz", "lullaby", "80s power ballad", "90s boy band", "2000s crunk and B", "anime opening theme", "spy film theme", "spaghetti western", "bhangra pop", "qawwali-inspired", "Bollywood disco", "enka-inspired", "klezmer", "yodel pop", "medieval tavern song", "video game boss theme"];
const draw = n => [...GENRES].map(g => [Math.random(), g]).sort((a, b) => a[0] - b[0]).slice(0, n).map(x => x[1]);

// Who is writing. Left out when the listener asks for a heartfelt or romantic song.
const PERSONALITY = 'Write like the funniest friend in the group chat: cocky, petty, a shameless troll who talks some pure nonsense along the way. Still tell a real story: what happened, how it got worse, and a twist at the end that pays it off. Name exact things and moments, throw in spoken asides and comebacks, and make a chorus friends would shout back. Tease with affection, never about body, caste, religion or gender.';

// The detailed reply is multipart: one part of JSON about the song, one part of audio.
export function unpack(body, type = '') {
  const boundary = /boundary="?([^";]+)"?/i.exec(type || '')?.[1];
  if (!boundary) throw new Error(`unexpected reply type ${type}`);
  const mark = Buffer.from(`--${boundary}`);
  let audio, written = [], genre = '', at = body.indexOf(mark);
  while (at !== -1) {
    const next = body.indexOf(mark, at + mark.length);
    if (next === -1) break;
    const part = body.subarray(at + mark.length, next);
    const gap = part.indexOf('\r\n\r\n');
    if (gap !== -1) {
      const head = part.subarray(0, gap).toString().toLowerCase();
      const content = part.subarray(gap + 4, part.length - 2);
      if (head.includes('application/json')) {
        const meta = JSON.parse(content.toString());
        const plan = meta.composition_plan || {};
        genre = String(meta.song_metadata?.genres?.[0] || '').slice(0, 30);
        written = (plan.chunks || plan.sections || []).map(c => {
          const lines = c.lines ? [...c.lines] : String(c.text || '').split('\n');
          const tag = /^\s*\[(.*)\]\s*$/.exec(lines[0] || '');
          if (tag) lines.shift();
          return { label: tag?.[1] || c.section_name || 'Section', lyrics: lines.join('\n').trim(), ms: Number(c.duration_ms) || 10000 };
        }).filter(x => x.lyrics);
      } else audio = content;
    }
    at = next;
  }
  return { audio, written, genre };
}

export default async function handler(req, res) {
  if (!ready(req, res) || !signedIn(req, res)) return;
  const { sections, language, style, voice, seconds, idea, tone = 'auto' } = req.body || {};
  const length = Number(seconds);
  if (!LANGUAGES[language] || !Object.hasOwn(STYLES, style) || !VOICES[voice] || !Object.hasOwn(TONES, tone) || !LENGTHS.includes(length))
    return res.status(400).json({ error: 'Pick a language, style, voice and length.' });
  // One step: the listener's line goes straight to the music model, which writes and sings it.
  const direct = typeof idea === 'string' && idea.trim() !== '';
  if (!direct && (!Array.isArray(sections) || !sections.length || !sections.some(s => String(s?.lyrics || '').trim())))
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
    const over = await spend(req, 'seconds', length, minutes('DAILY_VISITOR_MINUTES') || 1800, minutes('DAILY_SITE_MINUTES') || 3600);
    if (over) return res.status(429).json({ error: over });
  }
  // A song that fails must not cost the account any minutes.
  const refund = () => (buyer ? giveBack(buyer, length).catch(e => console.error('refund owed', buyer, length, e)) : null);

  const styles = [...STYLES[style].split(', ').filter(Boolean), `sung in ${LANGUAGES[language].split(' (')[0]} with natural native pronunciation`];
  // In a duet the verses alternate between the two singers and choruses are shared.
  let verse = 0;
  const singer = label => (voice !== 'duet' ? VOICES[voice] : /chorus|hook|bridge/i.test(label) ? 'male and female duet singing together in harmony' : verse++ % 2 ? 'male lead vocal' : 'female lead vocal');
  const chunks = direct ? [] : fit(sections.map(s => ({ label: String(s?.label || 'Verse').replace(/[[\]\n]/g, '').slice(0, 40), lyrics: String(s?.lyrics || ''), ms: s?.ms })), length * 1000)
    .map(s => ({
      text: [`[${s.label}]`, ...s.lyrics.split('\n').map(l => l.trim().slice(0, 200)).filter(Boolean).slice(0, 29)].join('\n'),
      duration_ms: s.ms,
      positive_styles: [...styles, singer(s.label)],
      negative_styles: [],
      context_adherence: 'high',
    }));

  // Say only what the listener chose, so the model is free to arrange the rest.
  const notes = direct ? await learnt(language) : '';
  const prompt = direct && [
    idea.trim().slice(0, 1000),
    STYLES[style] || `If the line above names a genre, use it. If not, use whichever of these suits the story best: ${draw(3).join(', ')}. Commit to it fully. Then choose a singer and delivery that suit that genre.`,
    voice === 'auto' ? '' : VOICES[voice],
    TONES[tone],
    ['auto', 'funny', 'hype'].includes(tone) ? PERSONALITY : 'Tell a real story with exact moments, a turn in the middle and an ending that lands. Sound like one particular person, not a greeting card.',
    `Sung in ${LANGUAGES[language].split(' (')[0]}.`,
    notes && `Lyric writing notes: ${notes}`,
  ].filter(Boolean).join('\n').slice(0, 4100);

  // Five minutes at 128 kbps is over Vercel's 4.5 MB reply limit, so it is sent at 96.
  const format = `output_format=mp3_44100_${length > 180 ? 96 : 128}`;
  let audio, written = [], genre = '';
  try {
    const r = direct
      ? await eleven(`music/detailed?${format}`, { prompt, music_length_ms: length * 1000, model_id: 'music_v2_5' })
      : await eleven(`music?${format}`, { composition_plan: { chunks }, model_id: 'music_v2_5' });
    if (!r.ok) {
      await refund();
      return refused(res, r);
    }
    const body = Buffer.from(await r.arrayBuffer());
    if (direct) ({ audio, written, genre } = unpack(body, r.headers.get('content-type')));
    else audio = body;
    if (!audio?.length) throw new Error('no audio in the reply');
  } catch (e) {
    console.error('song', e);
    await refund();
    return res.status(502).json({ error: 'The song did not finish. Try again.' });
  }
  if (genre) res.setHeader('x-genre', encodeURIComponent(genre));
  if (written.length) {
    const packed = Buffer.from(JSON.stringify(written)).toString('base64');
    if (packed.length < 12000) res.setHeader('x-lyrics', packed);
  }
  const id = idOf(audio);
  res.setHeader('content-type', 'audio/mpeg');
  res.setHeader('cache-control', 'no-store');
  res.setHeader('x-song-id', id);
  res.setHeader('x-song-sig', sign(id));
  res.send(audio);
}
