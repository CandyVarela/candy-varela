// api/stock.js — Stock compartido de productos con unidades limitadas en la web.
// Cada vez que un cliente envía su pedido, se descuentan las unidades del carrito.
// Usa la misma base de datos (Upstash Redis) y el mismo usuario admin que api/club.js.
//
// Para cargar stock nuevo: cambiá el "id" de AJUSTE del producto y poné cuántas quedan (quedan: N)
// o cuántas restar por ventas en el local (restar: N).
// En la próxima visita el stock se fija en ese número y después sigue descontando solo.

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

const PRODUCTOS = {
  vaso: { nombre: 'Vaso Coca-Cola', ajustes: [
    { id: '2026-12-16-1746-restar2', restar: 2 },
    { id: '2026-12-16-1747-restar2b', restar: 2 },
    { id: '2026-12-16-1824-quedan4', quedan: 4 },
    { id: '2026-12-16-1859-quedan3', quedan: 3 },
    { id: '2026-12-16-2046-quedan2', quedan: 2 },
    { id: '2026-12-17-2018-agotado', quedan: 0 },
  ] },
  // Preventa Java Monster: 2 unidades por sabor
  'java-irish': { nombre: 'Java Monster Irish Blend (Preventa)', preventa: true, ajustes: [{ id: '2026-12-22-preventa2', quedan: 2 }] },
  'java-moca': { nombre: 'Java Monster Loca Moca (Preventa)', preventa: true, ajustes: [{ id: '2026-12-22-preventa2', quedan: 2 }] },
  'java-bean': { nombre: 'Java Monster Mean Bean (Preventa)', preventa: true, ajustes: [{ id: '2026-12-22-preventa2', quedan: 2 }] },
  'java-caramel': { nombre: 'Java Monster Salted Caramel (Preventa)', preventa: true, ajustes: [{ id: '2026-12-22-preventa2', quedan: 2 }] },
  'java-latte': { nombre: 'Java Monster Café Latte (Preventa)', preventa: true, ajustes: [{ id: '2026-12-22-preventa2', quedan: 2 }] },
  bertie: { nombre: "Bertie Bott's Grageas de Todos los Sabores · Harry Potter", ajustes: [{ id: '2026-12-29-quedan1', quedan: 1 }] },
  'pringles-lasagna': { nombre: 'Pringles Meaty Cheese Lasagna (Corea)', ajustes: [{ id: '2026-12-29-quedan2', quedan: 2 }] },
};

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
const K = (p) => `stock:${p}`;

async function aplicar(p, a) {
  // Cada ajuste se aplica una sola vez (queda registrado en un set).
  if ((await redis('SADD', `${K(p)}:ajustes`, a.id)) !== 1) return;
  // Compatibilidad: si ya se aplicó con el sistema viejo (un solo ajuste), no repetir.
  if ((await redis('GET', `${K(p)}:ajuste`)) === a.id) return;
  if (typeof a.restar === 'number') {
    // Resta unidades vendidas en el local sin pisar las ventas web.
    const n = await redis('DECRBY', `${K(p)}:quedan`, a.restar);
    if (n < 0) await redis('SET', `${K(p)}:quedan`, 0);
  } else {
    await redis('SET', `${K(p)}:quedan`, a.quedan);
  }
}
const sincronizados = new Set(); // evita repetir consultas mientras la función sigue activa
async function sincronizar(p) {
  if (sincronizados.has(p)) return;
  const prod = PRODUCTOS[p];
  const lista = prod.ajustes || (prod.ajuste ? [prod.ajuste] : []);
  for (const a of lista) await aplicar(p, a);
  sincronizados.add(p);
}
async function quedan(p) {
  await sincronizar(p);
  return Math.max(0, parseInt((await redis('GET', `${K(p)}:quedan`)) || '0', 10));
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Método no permitido' });
  if (!URL_ || !TOKEN) return res.status(500).json({ ok: false, error: 'Falta conectar la base de datos.' });
  const b = req.body || {};
  const ip = String(req.headers['x-forwarded-for'] || 'x').split(',')[0].trim();

  try {
    switch (b.action) {
      case 'estado': {
        const o = {};
        await Promise.all(Object.keys(PRODUCTOS).map(async (p) => { o[p] = await quedan(p); }));
        return res.json({ ok: true, quedan: o });
      }

      case 'reservar': {
        // b.items = { vaso: 2, ... } — se descuenta todo o nada.
        if (await limite(`stock:rl:${ip}`, 10, 600)) return res.status(429).json({ ok: false, error: 'Demasiados intentos. Probá en unos minutos.' });
        const items = b.items && typeof b.items === 'object' ? b.items : {};
        const hechos = [];
        // Preventa: sin comprobante cargado no se reserva.
        if (Object.keys(items).some((p) => PRODUCTOS[p] && PRODUCTOS[p].preventa)) {
          const nro = limpio(b.pedido).slice(0, 20).replace(/[^\w-]/g, '');
          if (!nro || !(await redis('EXISTS', `pedidos:comp:${nro}`))) return res.status(402).json({ ok: false, error: 'Falta el comprobante de pago de la preventa.' });
        }
        for (const [p, c] of Object.entries(items)) {
          const cant = Math.floor(Number(c));
          if (!PRODUCTOS[p] || !(cant >= 1 && cant <= 50)) continue;
          await sincronizar(p);
          const n = await redis('DECRBY', `${K(p)}:quedan`, cant);
          if (n < 0) {
            await redis('INCRBY', `${K(p)}:quedan`, cant);
            for (const [hp, hc] of hechos) await redis('INCRBY', `${K(hp)}:quedan`, hc);
            const q = await quedan(p);
            return res.status(409).json({ ok: false, producto: p, quedan: q, error: q > 0 ? `Solo quedan ${q} unidades de ${PRODUCTOS[p].nombre}.` : `¡Se agotó ${PRODUCTOS[p].nombre}!` });
          }
          hechos.push([p, cant]);
        }
        for (const [p, cant] of hechos) await redis('RPUSH', `${K(p)}:pedidos`, JSON.stringify({ pedido: limpio(b.pedido).slice(0, 20), cantidad: cant, fecha: Date.now() }));
        const o = {};
        for (const p of Object.keys(PRODUCTOS)) o[p] = await quedan(p);
        return res.json({ ok: true, quedan: o });
      }

      case 'lista': {
        if (!esAdmin(b)) return res.status(401).json({ ok: false, error: 'Usuario o contraseña incorrectos' });
        const o = {};
        for (const p of Object.keys(PRODUCTOS)) {
          const arr = (await redis('LRANGE', `${K(p)}:pedidos`, 0, -1)) || [];
          o[p] = { nombre: PRODUCTOS[p].nombre, quedan: await quedan(p), pedidos: arr.map((s) => JSON.parse(s)) };
        }
        return res.json({ ok: true, productos: o });
      }

      case 'ajustar': {
        // Admin: fija cuántas unidades quedan (ej. venta en el local o pedido que no se pagó).
        if (!esAdmin(b)) return res.status(401).json({ ok: false, error: 'Usuario o contraseña incorrectos' });
        const p = limpio(b.producto);
        const v = Math.floor(Number(b.quedan));
        if (!PRODUCTOS[p] || !(v >= 0 && v <= 999)) return res.status(400).json({ ok: false, error: 'Dato inválido.' });
        await sincronizar(p);
        await redis('SET', `${K(p)}:quedan`, v);
        return res.json({ ok: true, quedan: v });
      }

      default:
        return res.status(400).json({ ok: false, error: 'Acción inválida' });
    }
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'Error del servidor. Probá de nuevo en un rato.' });
  }
}
