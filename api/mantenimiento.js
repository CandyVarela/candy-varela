// api/mantenimiento.js — Modo mantenimiento de candyvarela.com.ar.
// Mientras está prendido, la web muestra un cartel de "Estamos actualizando la tienda"
// y nadie puede comprar. Se prende y apaga desde el panel /club/admin.html.
// Usa la misma base de datos (Upstash Redis) y el mismo usuario admin que api/club.js.

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const CLAVE = 'web:mantenimiento';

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

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      const v = await redis('GET', CLAVE);
      return res.json({ ok: true, on: v === '1' });
    }
    if (req.method === 'POST') {
      const b = req.body || {};
      if (!esAdmin(b)) return res.status(401).json({ ok: false, error: 'Usuario o contraseña incorrectos' });
      if (typeof b.on === 'boolean') await redis('SET', CLAVE, b.on ? '1' : '0');
      const v = await redis('GET', CLAVE);
      return res.json({ ok: true, on: v === '1' });
    }
    return res.status(405).json({ ok: false, error: 'Método no permitido' });
  } catch (e) {
    // Si falla la base de datos, la web sigue abierta (nunca bloquea por error).
    return res.status(200).json({ ok: false, on: false, error: 'No se pudo leer el estado' });
  }
}
