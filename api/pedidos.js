// api/pedidos.js — Registro de pedidos de la web.
// Cada vez que un cliente toca "Finalizar compra" y elige cómo pagar, se guarda el pedido
// (fecha, productos, total y forma de pago). En el panel /club/pedidos.html se ven los totales.
// Usa la misma base de datos (Upstash Redis) y el mismo usuario admin que api/club.js.
//
// Ojo: un pedido registrado es un pedido ENVIADO por WhatsApp, no necesariamente pagado.
// Desde el panel podés marcar cada uno como "Pagado" o "No se concretó".

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

const K_LISTA = 'pedidos:lista';      // lista de ids, el más nuevo primero
const K_PED = (id) => `pedidos:p:${id}`;
const K_COMP = (id) => `pedidos:comp:${id}`; // comprobante de pago (se borra solo a los 90 días)
const METODOS = ['transferencia', 'envio', 'efectivo'];
const ESTADOS = ['pendiente', 'pagado', 'anulado'];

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
async function limite(clave, max, seg) {
  const n = await redis('INCR', clave);
  if (n === 1) await redis('EXPIRE', clave, seg);
  return n > max;
}
const limpio = (v) => String(v || '').trim();
const esAdmin = (b) =>
  !!limpio(process.env.ADMIN_PASSWORD) &&
  limpio(b.usuario).toLowerCase() === limpio(process.env.ADMIN_USER).toLowerCase() &&
  limpio(b.password) === limpio(process.env.ADMIN_PASSWORD);

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Método no permitido' });
  if (!URL_ || !TOKEN) return res.status(500).json({ ok: false, error: 'Falta conectar la base de datos.' });
  const b = req.body || {};
  const ip = String(req.headers['x-forwarded-for'] || 'x').split(',')[0].trim();

  try {
    switch (b.action) {
      case 'comprobante': {
        // El cliente sube el comprobante de una preventa. Solo se ve desde el panel admin.
        if (await limite(`pedidos:rlc:${ip}`, 8, 600)) return res.status(429).json({ ok: false, error: 'Demasiados intentos. Probá en unos minutos.' });
        const nro = limpio(b.nro).slice(0, 20).replace(/[^\w-]/g, '');
        const archivo = String(b.archivo || '');
        if (!nro) return res.status(400).json({ ok: false, error: 'Falta el número de pedido.' });
        if (archivo.length < 1000 || archivo.length > 720000 || !/^data:(image\/jpeg|application\/pdf);base64,[A-Za-z0-9+/]+={0,2}$/.test(archivo)) return res.status(400).json({ ok: false, error: 'El comprobante no es válido. Subí una captura o un PDF.' });
        await redis('SET', K_COMP(nro), archivo, 'EX', 90 * 86400, 'NX');
        return res.json({ ok: true });
      }

      case 'verComprobante': {
        if (!esAdmin(b)) return res.status(401).json({ ok: false, error: 'Usuario o contraseña incorrectos' });
        const v = await redis('GET', K_COMP(limpio(b.id).slice(0, 20)));
        if (!v) return res.status(404).json({ ok: false, error: 'No hay comprobante guardado para ese pedido.' });
        return res.json({ ok: true, archivo: v });
      }

      case 'registrar': {
        if (await limite(`pedidos:rl:${ip}`, 8, 600)) return res.status(429).json({ ok: false, error: 'Demasiados pedidos seguidos.' });
        const nro = limpio(b.nro).slice(0, 20).replace(/[^\w-]/g, '');
        if (!nro) return res.status(400).json({ ok: false, error: 'Falta el número de pedido.' });
        const items = (Array.isArray(b.items) ? b.items : []).slice(0, 60).map((it) => ({
          n: limpio(it && it.n).slice(0, 80),
          c: Math.max(1, Math.min(99, Math.floor(Number(it && it.c) || 1))),
          p: Math.max(0, Math.min(1e7, Math.round(Number(it && it.p) || 0))),
        })).filter((it) => it.n);
        if (!items.length) return res.status(400).json({ ok: false, error: 'Pedido vacío.' });
        const total = Math.max(0, Math.min(1e8, Math.round(Number(b.total) || 0)));
        const metodo = METODOS.includes(b.metodo) ? b.metodo : 'efectivo';
        const id = nro;
        const existe = await redis('EXISTS', K_PED(id));
        const ped = { id, fecha: Date.now(), items, total, metodo, estado: 'pendiente' };
        if (await redis('EXISTS', K_COMP(id))) ped.comp = true;
        await redis('SET', K_PED(id), JSON.stringify(ped));
        if (!existe) await redis('LPUSH', K_LISTA, id);
        return res.json({ ok: true });
      }

      case 'lista': {
        if (!esAdmin(b)) return res.status(401).json({ ok: false, error: 'Usuario o contraseña incorrectos' });
        const ids = (await redis('LRANGE', K_LISTA, 0, 1999)) || [];
        const pedidos = [];
        for (let i = 0; i < ids.length; i += 100) {
          const lote = ids.slice(i, i + 100);
          const vals = (await redis('MGET', ...lote.map(K_PED))) || [];
          for (const v of vals) if (v) { try { pedidos.push(JSON.parse(v)); } catch (e) {} }
        }
        return res.json({ ok: true, pedidos });
      }

      case 'estado': {
        if (!esAdmin(b)) return res.status(401).json({ ok: false, error: 'Usuario o contraseña incorrectos' });
        const id = limpio(b.id).slice(0, 20);
        if (!ESTADOS.includes(b.estado)) return res.status(400).json({ ok: false, error: 'Estado inválido.' });
        const v = await redis('GET', K_PED(id));
        if (!v) return res.status(404).json({ ok: false, error: 'No encontré ese pedido.' });
        const ped = JSON.parse(v); ped.estado = b.estado;
        await redis('SET', K_PED(id), JSON.stringify(ped));
        return res.json({ ok: true, pedido: ped });
      }

      default:
        return res.status(400).json({ ok: false, error: 'Acción desconocida' });
    }
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'Error del servidor: ' + e.message });
  }
}
