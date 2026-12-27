// Share links. Needs a public Vercel Blob store connected to the project.
// Nothing is uploaded until someone taps Share.
//   POST /api/share?id&sig   body: the MP3
//   POST /api/share          body: {id, sig, title, meta, lyrics}
//   GET  /api/share?id       -> {title, meta, lyrics, audio}
import { idOf, signed } from './_lib.js';

export const config = { maxDuration: 60 };

const configured = () => process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID;
// Vercel may already have parsed the body; otherwise read the stream.
const read = async req => {
  const ready = req.body;
  if (Buffer.isBuffer(ready)) return ready;
  if (ready !== undefined) return Buffer.from(typeof ready === 'string' ? ready : JSON.stringify(ready));
  const parts = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > 4_500_000) throw new Error('too big');
    parts.push(part);
  }
  return Buffer.concat(parts);
};

export default async function handler(req, res) {
  if (!configured() || !process.env.ELEVENLABS_API_KEY)
    return res.status(501).json({ error: 'Share links are not set up yet. Download the song and send the file.' });
  const { put, list } = await import('@vercel/blob');
  const query = new URL(req.url, 'http://x').searchParams;
  const options = { access: 'public', addRandomSuffix: false, allowOverwrite: true };
  try {
    if (req.method === 'GET') {
      const id = query.get('id') || '';
      if (!/^[0-9a-f]{24}$/.test(id)) return res.status(400).json({ error: 'That link is not valid.' });
      const { blobs } = await list({ prefix: `songs/${id}` });
      const info = blobs.find(b => b.pathname.endsWith('.json'));
      const audio = blobs.find(b => b.pathname.endsWith('.mp3'));
      if (!info || !audio) return res.status(404).json({ error: 'That song is not here.' });
      return res.status(200).json({ ...(await (await fetch(info.url)).json()), audio: audio.url });
    }
    if (req.method !== 'POST') return res.status(405).json({ error: 'Use GET or POST.' });
    const body = await read(req);
    if (query.get('id')) {
      const id = query.get('id');
      if (!signed(id, query.get('sig')) || idOf(body) !== id) return res.status(403).json({ error: 'That song was not made here.' });
      await put(`songs/${id}.mp3`, body, { ...options, contentType: 'audio/mpeg' });
    } else {
      const { id, sig, title = '', meta = '', lyrics = '' } = JSON.parse(body.toString('utf8'));
      if (!signed(id, sig)) return res.status(403).json({ error: 'That song was not made here.' });
      const info = { title: String(title).slice(0, 100), meta: String(meta).slice(0, 100), lyrics: String(lyrics).slice(0, 8000) };
      await put(`songs/${id}.json`, JSON.stringify(info), { ...options, contentType: 'application/json' });
    }
    res.status(200).json({ ok: true });
  } catch (e) {
    console.error('share', e);
    res.status(502).json({ error: 'Sharing did not work. Download the song and send the file.' });
  }
}
