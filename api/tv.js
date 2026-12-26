// api/tv.js — Pantalla de la TV del kiosco (candyvarela.com.ar/tv).
// Guarda qué fotos, videos y productos pasan por la tele. Se maneja desde /club/tv.html.
// Usa la misma base de datos (Upstash Redis) y el mismo usuario admin que api/club.js.
// Los archivos se guardan en partes chicas. Hay un tope total para no llenar la base,
// que es la misma donde están los pedidos y el Club Candy.

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

const CLAVE = 'tv:lista';
const K_PARTE = (id, k) => `tv:m:${id}:${k}`;
const PARTE_MAX = 620000;          // caracteres en base64 por parte (unos 450 KB)
const PARTES_MAX = 46;             // unos 20 MB por archivo
const TOTAL_MAX = 80 * 1024 * 1024; // tope total de archivos
const MIMES = ['image/jpeg', 'video/mp4', 'video/webm', 'video/quicktime'];
const VACIO = { v: 0, seg: 8, auto: true, solo: true, items: [] };

async function redis(...cmd) {
  const r = await fetch(URL_, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd.map(String)),
  });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}
const limpio = (v) => String(v || '').trim();
const esAdmin = (b) =>
  !!limpio(process.env.ADMIN_PASSWORD) &&
  limpio(b.usuario).toLowerCase() === limpio(process.env.ADMIN_USER).toLowerCase() &&
  limpio(b.password) === limpio(process.env.ADMIN_PASSWORD);
const esId = (v) => /^[a-z0-9]{6,24}$/.test(String(v || ''));
const num = (v, min, max, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : def; };
const leer = async () => { const v = await redis('GET', CLAVE); return v ? { ...VACIO, ...JSON.parse(v) } : VACIO; };

function item(x) {
  if (!x || !esId(x.id)) return null;
  const base = { id: x.id, txt: limpio(x.txt).slice(0, 80), pre: limpio(x.pre).slice(0, 24), off: !!x.off };
  if (x.t === 'cat') {
    const src = limpio(x.src);
    return /^img\/[\w./-]{1,120}$/.test(src) && !src.includes('..') ? { ...base, t: 'cat', src } : null;
  }
  if ((x.t !== 'img' && x.t !== 'vid') || !MIMES.includes(x.mime)) return null;
  return { ...base, t: x.t, mime: x.mime, n: num(x.n, 1, PARTES_MAX, 1), peso: num(x.peso, 0, 3e7, 0), w: num(x.w, 1, 9999, 1), h: num(x.h, 1, 9999, 1) };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!URL_ || !TOKEN) return res.status(500).json({ ok: false, error: 'Falta conectar la base de datos.' });
  try {
    if (req.method === 'GET') {
      const { m, k } = req.query || {};
      if (m) {
        if (!esId(m)) return res.status(400).end();
        const p = await redis('GET', K_PARTE(m, num(k, 0, PARTES_MAX, 0)));
        if (!p) return res.status(404).end();
        const i = p.indexOf('|');
        // Cada archivo tiene un id único, así que nunca cambia: se puede guardar en caché para siempre.
        res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
        res.setHeader('Content-Type', p.slice(0, i));
        res.setHeader('X-Content-Type-Options', 'nosniff');
        return res.status(200).send(Buffer.from(p.slice(i + 1), 'base64'));
      }
      const d = await leer();
      res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=20');
      return res.json({ ok: true, v: d.v, seg: d.seg, auto: d.auto, solo: d.solo, items: d.items.filter((x) => !x.off) });
    }
    if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Método no permitido' });

    const b = req.body || {};
    if (!esAdmin(b)) return res.status(401).json({ ok: false, error: 'Usuario o contraseña incorrectos' });

    if (b.action === 'lista') return res.json({ ok: true, max: TOTAL_MAX, ...(await leer()) });

    if (b.action === 'parte') {
      const k = Number(b.k), datos = String(b.datos || '');
      if (!esId(b.id) || !Number.isInteger(k) || k < 0 || k >= PARTES_MAX || !MIMES.includes(b.mime)) return res.status(400).json({ ok: false, error: 'Ese archivo no se puede subir.' });
      if (!datos || datos.length > PARTE_MAX || !/^[A-Za-z0-9+/]+={0,2}$/.test(datos)) return res.status(400).json({ ok: false, error: 'Se cortó la subida. Probá de nuevo.' });
      const d = await leer();
      if (d.items.some((x) => x.id === b.id)) return res.status(400).json({ ok: false, error: 'Ese archivo ya está cargado.' });
      const usado = d.items.reduce((a, x) => a + (x.peso || 0), 0);
      if (usado + num(b.peso, 0, 1e9, 0) > TOTAL_MAX) return res.status(400).json({ ok: false, error: 'No entra más. Borrá algún video viejo.' });
      // Si la subida queda a medias, la parte se borra sola en 1 hora.
      await redis('SET', K_PARTE(b.id, k), `${b.mime}|${datos}`, 'EX', 3600);
      return res.json({ ok: true });
    }

    if (b.action === 'guardar') {
      const antes = await leer();
      const items = (Array.isArray(b.items) ? b.items : []).slice(0, 80).map(item).filter(Boolean);
      const viejos = new Set(antes.items.map((x) => x.id));
      for (const x of items) {
        if (x.t === 'cat' || viejos.has(x.id)) continue;
        const claves = Array.from({ length: x.n }, (_, k) => K_PARTE(x.id, k));
        if ((await redis('EXISTS', ...claves)) !== x.n) return res.status(400).json({ ok: false, error: 'Un archivo no terminó de subir. Probá de nuevo.' });
        for (const c of claves) await redis('PERSIST', c);
      }
      const d = { v: Date.now(), seg: num(b.seg, 4, 60, 8), auto: b.auto !== false, solo: b.solo !== false, items };
      await redis('SET', CLAVE, JSON.stringify(d));
      const quedan = new Set(items.map((x) => x.id));
      for (const x of antes.items) if (x.t !== 'cat' && !quedan.has(x.id)) await redis('DEL', ...Array.from({ length: x.n }, (_, k) => K_PARTE(x.id, k)));
      return res.json({ ok: true, max: TOTAL_MAX, ...d });
    }
    return res.status(400).json({ ok: false, error: 'Acción desconocida' });
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'No se pudo conectar con la base de datos.' });
  }
}
