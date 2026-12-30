// api/candybox.js — Club Candy Box: inscripción a la membresía mensual con cupos limitados.
// Usa la misma base de datos (Upstash Redis) y el mismo usuario admin que api/club.js.
//
// Para cambiar cupos o fecha de apertura, editá CUPOS y APERTURA acá abajo.

import { createHash } from 'node:crypto';

const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

// 16 de noviembre de 2026, 17:00 hora Argentina (= 20:00 UTC)
const APERTURA = Date.UTC(2026, 10, 16, 20, 0, 0);
const CUPOS = { plata: 5, oro: 5 };
const PRECIOS = { plata: 20000, oro: 30000 }; // cuota mensual

// Mes actual en Argentina, "2026-12"
function mesAR() {
  return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 7);
}
async function miembros() {
  return ((await redis('LRANGE', 'candybox:lista', 0, -1)) || []).map((s) => JSON.parse(s));
}
async function domicilios(tels) {
  if (!tels.length) return {};
  const vals = (await redis('MGET', ...tels.map((t) => `candybox:dom:${t}`))) || [];
  const o = {};
  tels.forEach((t, i) => { if (vals[i]) o[t] = JSON.parse(vals[i]); });
  return o;
}
async function pagosDelMes(mes, tels) {
  if (!tels.length) return {};
  const vals = (await redis('MGET', ...tels.map((t) => `candybox:pago:${mes}:${t}`))) || [];
  const o = {};
  tels.forEach((t, i) => { if (vals[i]) o[t] = JSON.parse(vals[i]); });
  return o;
}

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
function normTel(t) {
  let d = String(t || '').replace(/\D/g, '');
  if (d.startsWith('549')) d = d.slice(3);
  else if (d.startsWith('54')) d = d.slice(2);
  if (d.startsWith('0')) d = d.slice(1);
  return d.length >= 8 && d.length <= 13 ? d : null;
}
// Busca al miembro aunque haya escrito el número distinto (con 15, sin código de área, etc.):
// primero exacto y, si no, compara los últimos 8 dígitos.
async function resolverTel(t) {
  const tel = normTel(t);
  if (!tel) return null;
  if (await redis('GET', `candybox:tel:${tel}`)) return tel;
  const fin = tel.slice(-8);
  const cand = [...new Set((await miembros()).map((c) => c.tel).filter((x) => x && x.slice(-8) === fin))];
  if (cand.length === 1 && (await redis('GET', `candybox:tel:${cand[0]}`))) return cand[0];
  return tel;
}
const esAdmin = (b) =>
  !!limpio(process.env.ADMIN_PASSWORD) &&
  limpio(b.usuario).toLowerCase() === limpio(process.env.ADMIN_USER).toLowerCase() &&
  limpio(b.password) === limpio(process.env.ADMIN_PASSWORD);

// Ajuste manual: cuando cambia "id", la próxima visita lo aplica una sola vez.
// "usados" (opcional) fija los cupos ocupados. "bajas" saca miembros de la lista sin tocar los cupos.
// El repo es público: los nombres van como sha256 de cada palabra (minúscula, sin acentos), nunca en texto.
// 2026-12-30: 2 bajas; sus lugares ya están contados en los 2 cupos Oro y 2 Plata abiertos ese día.
const AJUSTE = {
  id: '2026-12-30-bajas-2',
  usados: {},
  bajas: [
    [
      '2c9d3f2f7958a59c1d7f5adbe342e2035bb4e6acebbdeefc68eb72bac23191d4',
      'dcd49b1c48dd28a97cd84ec4598b1de9b0827000c39b1b7de7ea828d785d0f2d'
    ],
    [
      '1001f085ab6fecdf636c50b29535df5f9eb0c77c5bdbbf036a433dfad40f75ad',
      '970ec274ca867815174ebe4eff19282000f9495a6c7254e94991d1fb4dc3df30'
    ]
  ],
};
const sha = (s) => createHash('sha256').update(s).digest('hex');
function huellas(nombre) {
  const w = String(nombre || '').normalize('NFD').replace(/[\u0300-\u036f'’´`.]/g, '').toLowerCase().split(/[^a-zñ]+/).filter(Boolean);
  return new Set([...w, ...w.slice(1).map((x, i) => w[i] + x)].map(sha));
}
async function sincronizar() {
  if ((await redis('GET', 'candybox:ajuste')) === AJUSTE.id) return;
  for (const [p, n] of Object.entries(AJUSTE.usados)) await redis('SET', `candybox:n:${p}`, n);
  const encontrados = [];
  for (const b of AJUSTE.bajas) {
    const lista = (await redis('LRANGE', 'candybox:lista', 0, -1)) || [];
    const hits = lista.filter((s) => { const h = huellas(JSON.parse(s).nombre); return b.every((x) => h.has(x)); });
    encontrados.push(hits.length);
    if (hits.length !== 1) continue; // sin coincidencia única no se borra a nadie
    const m = JSON.parse(hits[0]);
    if ((await redis('LREM', 'candybox:lista', 1, hits[0])) !== 1) continue;
    if (m.tel) await redis('DEL', `candybox:tel:${m.tel}`);
    await redis('RPUSH', 'candybox:bajas', JSON.stringify({ ...m, baja: Date.now() }));
  }
  await redis('SET', 'candybox:ajuste:res', JSON.stringify({ id: AJUSTE.id, encontrados }));
  await redis('SET', 'candybox:ajuste', AJUSTE.id);
}

async function quedan() {
  const [p, o] = await Promise.all([redis('GET', 'candybox:n:plata'), redis('GET', 'candybox:n:oro')]);
  return {
    plata: Math.max(0, CUPOS.plata - parseInt(p || '0', 10)),
    oro: Math.max(0, CUPOS.oro - parseInt(o || '0', 10)),
  };
}

export default async function handler(req, res) {
  if (req.method === 'GET' && URL_ && TOKEN) {
    // Control rápido: cupos y resultado del último ajuste (solo cantidades, sin datos de miembros).
    try {
      await sincronizar();
      return res.json({ ok: true, quedan: await quedan(), ajuste: JSON.parse((await redis('GET', 'candybox:ajuste:res')) || 'null') });
    } catch (e) { return res.status(500).json({ ok: false }); }
  }
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Método no permitido' });
  if (!URL_ || !TOKEN) return res.status(500).json({ ok: false, error: 'Falta conectar la base de datos.' });
  const b = req.body || {};
  const ip = String(req.headers['x-forwarded-for'] || 'x').split(',')[0].trim();

  try {
    await sincronizar();
    switch (b.action) {
      case 'estado':
        return res.json({ ok: true, apertura: APERTURA, ahora: Date.now(), abierto: Date.now() >= APERTURA, cupos: CUPOS, quedan: await quedan(), ajuste: JSON.parse((await redis('GET', 'candybox:ajuste:res')) || 'null') });

      case 'anotar': {
        if (await limite(`candybox:rl:${ip}`, 8, 600)) return res.status(429).json({ ok: false, error: 'Demasiados intentos. Probá en unos minutos.' });
        if (Date.now() < APERTURA) return res.status(403).json({ ok: false, error: 'La inscripción todavía no abrió. ¡Volvé el lunes 16 a las 17 hs!' });
        const plan = b.plan === 'oro' ? 'oro' : b.plan === 'plata' ? 'plata' : null;
        const nombre = limpio(b.nombre).slice(0, 80);
        const tel = normTel(b.tel);
        if (!plan) return res.status(400).json({ ok: false, error: 'Elegí Plata u Oro.' });
        if (nombre.split(/\s+/).length < 2) return res.status(400).json({ ok: false, error: 'Poné tu nombre y apellido.' });
        if (!tel) return res.status(400).json({ ok: false, error: 'Revisá el WhatsApp: poné el número completo con código de área.' });

        const nuevo = await redis('SET', `candybox:tel:${tel}`, plan, 'NX');
        if (nuevo !== 'OK') return res.status(409).json({ ok: false, error: 'Ese número ya está anotado. Te vamos a escribir por WhatsApp.' });
        const n = await redis('INCR', `candybox:n:${plan}`);
        if (n > CUPOS[plan]) {
          await redis('DECR', `candybox:n:${plan}`);
          await redis('DEL', `candybox:tel:${tel}`);
          return res.status(409).json({ ok: false, error: `Se agotaron los cupos ${plan === 'oro' ? 'Oro' : 'Plata'}.`, quedan: await quedan() });
        }
        await redis('RPUSH', 'candybox:lista', JSON.stringify({ nombre, tel, plan, fecha: Date.now() }));
        return res.json({ ok: true, plan, tel, quedan: await quedan() });
      }

      case 'espera': {
        if (await limite(`candybox:rl:${ip}`, 8, 600)) return res.status(429).json({ ok: false, error: 'Demasiados intentos. Probá en unos minutos.' });
        const nombre = limpio(b.nombre).slice(0, 80);
        const tel = normTel(b.tel);
        if (nombre.split(/\s+/).length < 2) return res.status(400).json({ ok: false, error: 'Poné tu nombre y apellido.' });
        if (!tel) return res.status(400).json({ ok: false, error: 'Revisá el WhatsApp: poné el número completo con código de área.' });
        if (await redis('EXISTS', `candybox:tel:${tel}`)) return res.status(409).json({ ok: false, error: 'Ese número ya es miembro del Club Candy Box 💖' });
        const nuevo = await redis('SET', `candybox:esp:${tel}`, '1', 'NX');
        if (nuevo !== 'OK') return res.status(409).json({ ok: false, error: 'Ese número ya está en la lista de espera. ¡Te avisamos!' });
        await redis('RPUSH', 'candybox:espera', JSON.stringify({ nombre, tel, fecha: Date.now() }));
        return res.json({ ok: true });
      }

      case 'agregar': {
        // Alta manual por el admin (excepciones): no usa ni cambia los cupos de la web.
        if (!esAdmin(b)) return res.status(401).json({ ok: false, error: 'Usuario o contraseña incorrectos' });
        const plan = b.plan === 'oro' ? 'oro' : 'plata';
        const nombre = limpio(b.nombre).slice(0, 80);
        const tel = normTel(b.tel) || '';
        if (!nombre) return res.status(400).json({ ok: false, error: 'Poné el nombre.' });
        if (tel && (await redis('SET', `candybox:tel:${tel}`, plan, 'NX')) !== 'OK') return res.status(409).json({ ok: false, error: 'Ese número ya está anotado.' });
        await redis('RPUSH', 'candybox:lista', JSON.stringify({ nombre, tel, plan, fecha: Date.now(), manual: true }));
        return res.json({ ok: true });
      }

      case 'lista': {
        if (!esAdmin(b)) return res.status(401).json({ ok: false, error: 'Usuario o contraseña incorrectos' });
        const [lista, esp] = await Promise.all([miembros(), redis('LRANGE', 'candybox:espera', 0, -1)]);
        const mes = mesAR();
        const tels = lista.map((c) => c.tel).filter(Boolean);
        const [pagos, doms] = await Promise.all([pagosDelMes(mes, tels), domicilios(tels)]);
        return res.json({ ok: true, lista, espera: (esp || []).map((s) => JSON.parse(s)), quedan: await quedan(), cupos: CUPOS, mes, pagos, domicilios: doms, precios: PRECIOS });
      }

      case 'cuota': {
        // Un miembro busca su cuota del mes con su WhatsApp.
        if (await limite(`candybox:rlc:${ip}`, 30, 600)) return res.status(429).json({ ok: false, error: 'Demasiados intentos. Probá en unos minutos.' });
        const tel = await resolverTel(b.tel);
        if (!tel) return res.status(400).json({ ok: false, error: 'Poné tu WhatsApp completo con código de área.' });
        const plan = await redis('GET', `candybox:tel:${tel}`);
        if (!plan) return res.status(404).json({ ok: false, error: 'No encontramos ese número entre los miembros del Club Candy Box. Escribinos por WhatsApp y lo vemos.' });
        const m = (await miembros()).find((c) => c.tel === tel);
        const mes = mesAR();
        const pago = (await pagosDelMes(mes, [tel]))[tel] || null;
        const dom = (await domicilios([tel]))[tel] || null;
        return res.json({ ok: true, tel, plan, monto: PRECIOS[plan] || 0, mes, nombre: m ? m.nombre.split(/\s+/)[0] : '', estado: pago ? pago.estado : '', domicilio: dom });
      }

      case 'domicilio': {
        // El miembro deja (o actualiza) el domicilio donde recibe la box.
        if (await limite(`candybox:rlc:${ip}`, 30, 600)) return res.status(429).json({ ok: false, error: 'Demasiados intentos. Probá en unos minutos.' });
        const tel = await resolverTel(b.tel);
        if (!tel || !(await redis('GET', `candybox:tel:${tel}`))) return res.status(404).json({ ok: false, error: 'Número no encontrado.' });
        if (b.entrega === 'local') {
          const d = { entrega: 'local', fecha: Date.now() };
          await redis('SET', `candybox:dom:${tel}`, JSON.stringify(d));
          return res.json({ ok: true, domicilio: d });
        }
        const d = {
          entrega: 'domicilio',
          calle: limpio(b.calle).slice(0, 120),
          depto: limpio(b.depto).slice(0, 40),
          entre: limpio(b.entre).slice(0, 120),
          localidad: limpio(b.localidad).slice(0, 60),
          notas: limpio(b.notas).slice(0, 200),
          fecha: Date.now(),
        };
        if (d.calle.length < 4 || !/\d/.test(d.calle)) return res.status(400).json({ ok: false, error: 'Poné la calle y el número.' });
        if (d.localidad.length < 3) return res.status(400).json({ ok: false, error: 'Poné la localidad.' });
        await redis('SET', `candybox:dom:${tel}`, JSON.stringify(d));
        return res.json({ ok: true, domicilio: d });
      }

      case 'avise': {
        // El miembro avisa que transfirió (después manda el comprobante por WhatsApp).
        if (await limite(`candybox:rlc:${ip}`, 30, 600)) return res.status(429).json({ ok: false, error: 'Demasiados intentos. Probá en unos minutos.' });
        const tel = await resolverTel(b.tel);
        if (!tel || !(await redis('GET', `candybox:tel:${tel}`))) return res.status(404).json({ ok: false, error: 'Número no encontrado.' });
        const k = `candybox:pago:${mesAR()}:${tel}`;
        const act = await redis('GET', k);
        if (!act || JSON.parse(act).estado !== 'confirmado') await redis('SET', k, JSON.stringify({ estado: 'avisado', fecha: Date.now() }));
        return res.json({ ok: true });
      }

      case 'plan': {
        // El admin pasa a un miembro de Plata a Oro (o al revés).
        if (!esAdmin(b)) return res.status(401).json({ ok: false, error: 'Usuario o contraseña incorrectos' });
        const plan = b.plan === 'oro' ? 'oro' : 'plata';
        const lista = await miembros();
        const i = parseInt(b.i, 10);
        const m = lista[i];
        if (!m || (m.tel || '') !== (b.tel || '')) return res.status(409).json({ ok: false, error: 'La lista cambió, actualizá y probá de nuevo.' });
        m.plan = plan;
        await redis('LSET', 'candybox:lista', i, JSON.stringify(m));
        if (m.tel) await redis('SET', `candybox:tel:${m.tel}`, plan);
        return res.json({ ok: true });
      }

      case 'confirmar': {
        // El admin confirma (o deshace) el pago del mes de un miembro.
        if (!esAdmin(b)) return res.status(401).json({ ok: false, error: 'Usuario o contraseña incorrectos' });
        const tel = normTel(b.tel);
        if (!tel) return res.status(400).json({ ok: false, error: 'Número inválido.' });
        const k = `candybox:pago:${mesAR()}:${tel}`;
        if (b.deshacer) await redis('DEL', k);
        else await redis('SET', k, JSON.stringify({ estado: 'confirmado', fecha: Date.now() }));
        return res.json({ ok: true });
      }

      default:
        return res.status(400).json({ ok: false, error: 'Acción inválida' });
    }
  } catch (e) {
    return res.status(500).json({ ok: false, error: 'Error del servidor. Probá de nuevo en un rato.' });
  }
}
