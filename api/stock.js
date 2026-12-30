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
  // Stock cargado desde el Excel de Cristian (29/12/2026)
  'sobre-cartas-pokemon-originales': { nombre: "Sobre Cartas Pokémon Originales", ajustes: [{ id: '2026-12-29-excel', quedan: 7 }] },
  'diario-harry-potter-slytherin-candado-cl': { nombre: "Diario Harry Potter Slytherin con Candado de Clave", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'squishy-butter-manteca': { nombre: "Squishy Butter (manteca)", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'squishy-cuadrado-blanco-pintitas': { nombre: "Squishy Cuadrado Blanco con Pintitas", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'squishy-kinder-maxi': { nombre: "Squishy Kinder Maxi", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'squishy-lata-fanta-peach': { nombre: "Squishy Lata Fanta Peach", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'squishy-lata-pepsi-retro': { nombre: "Squishy Lata Pepsi Retro", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'squishy-mms': { nombre: "Squishy MMs", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'squishy-mochipan-dona-chocolate': { nombre: "Squishy MochiPan Dona de Chocolate", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'squishy-mochipan-pancito-dorado': { nombre: "Squishy MochiPan Pancito Dorado", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'squishy-takis-crunchy-fajitas': { nombre: "Squishy Takis Crunchy Fajitas", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'monster-brasil-absolutely-zero': { nombre: "Monster Brasil Absolutely Zero", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'monster-brasil-juice-rio-punch': { nombre: "Monster Brasil Juice Rio Punch", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'monster-brasil-ultra-fiesta-mango': { nombre: "Monster Brasil Ultra Fiesta Mango", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'monster-ultra-violet': { nombre: "Monster Ultra Violet", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'barbie-camara-agua-caramelo': { nombre: "Barbie Cámara de Agua con Caramelo", ajustes: [{ id: '2026-12-29-excel', quedan: 5 }] },
  'dubai-cornet-cucurucho-pistacho': { nombre: "Dubai Cornet · Cucurucho Pistacho", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'galletitas-tortuguita-black': { nombre: "Galletitas Tortuguita Black", ajustes: [{ id: '2026-12-29-excel', quedan: 10 }, { id: '2026-12-29-1620-quedan1', quedan: 1 }] },
  'gumy-s-acid-crunchy-wrap-mega-sour-40g': { nombre: "Gumy's Acid Crunchy Wrap · Mega Sour 40g", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'haribo-goldbears': { nombre: "Haribo Goldbears", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }, { id: '2026-12-30-1519-agotado', quedan: 0 }] },
  'hello-kitty-fibrones': { nombre: "Hello Kitty Fibrones", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'jelly-belly-bubble-gum': { nombre: "Jelly Belly Bubble Gum", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'jelly-belly-rose': { nombre: "Jelly Belly Rosé", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'lata-pokemon-unite-pikachu': { nombre: "Lata Pokémon Unite Pikachu", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'lucas-muecas-paleta-chile': { nombre: "Lucas Muecas · Paleta con Chile", ajustes: [{ id: '2026-12-29-excel', quedan: 6 }, { id: '2026-12-29-1746-quedan5', quedan: 5 }] },
  'pelon-pelonetta': { nombre: "Pelón Pelonetta (México) · Mango / Chamoy", ajustes: [{ id: '2026-12-29-1747-quedan1', quedan: 1 }] },
  'mazapan-de-rosa-original-21g': { nombre: "Mazapán De la Rosa Original 21g", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'mentos-coleccion-individual': { nombre: "Mentos Colección (individual)", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'mini-cookies-chips-ahoy-x-wuthering-wave': { nombre: "Mini Cookies Chips Ahoy x Wuthering Waves", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'nerds': { nombre: "Nerds", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }, { id: '2026-12-30-1047-quedan1', quedan: 1 }] },
  'oreo-china-pochoclo-retro': { nombre: "Oreo China Pochoclo Retro", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'pocky-chocolate-55g': { nombre: "Pocky Chocolate 55g", ajustes: [{ id: '2026-12-30-quedan2', quedan: 2 }, { id: '2026-12-30-1520-agotado', quedan: 0 }] },
  'pocky-original-55g': { nombre: "Pocky Original 55g", ajustes: [{ id: '2026-12-30-quedan1', quedan: 1 }, { id: '2026-12-30-1619-agotado', quedan: 0 }] },
  'tortuguita-leite-surtida': { nombre: "Tortuguita Leite Surtida", ajustes: [{ id: '2026-12-30-quedan10', quedan: 10 }] },
  'qdol-pokemon-pikachu': { nombre: "QDOL Pokémon Pikachu", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'skittles-confites': { nombre: "Skittles Confites", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'sour-beast-mega-licker-cereza-102ml': { nombre: "Sour Beast Mega Licker Cereza 102ml", ajustes: [{ id: '2026-12-29-excel', quedan: 10 }] },
  'warheads-atomic-fizz-42g': { nombre: "Warheads Atomic Fizz 42g", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'lays-fideos-picantes-pollo': { nombre: "Lays Fideos Picantes de Pollo", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'lays-teppanyaki-calamar': { nombre: "Lays Teppanyaki de Calamar", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'orion-yegam-papas-al-horno-cebolla-salte': { nombre: "Orion Yegam Papas al Horno Cebolla Salteada 64g (Corea)", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'pringles-7-layer-dip': { nombre: "Pringles 7-Layer Dip (USA)", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'pringles-cheddar-sour-cream': { nombre: "Pringles Cheddar y Sour Cream (USA)", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'pringles-honey-mustard': { nombre: "Pringles Honey Mustard (USA)", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'baly-kids-sonic-amy-tutti-frutti': { nombre: "Baly Kids Sonic Amy Tutti-Frutti (Brasil)", ajustes: [{ id: '2026-12-29-excel', quedan: 8 }] },
  'bts-special-package': { nombre: "BTS Special Package", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'fanta-edicion-halloween': { nombre: "Fanta Edición Halloween (Brasil)", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'fanta-guarana-220-ml': { nombre: "Fanta Guaraná 220 ml (Brasil)", ajustes: [{ id: '2026-12-29-excel', quedan: 4 }] },
  'guarana-antarctica-botellita': { nombre: "Guaraná Antarctica Botellita (Brasil)", ajustes: [{ id: '2026-12-29-excel', quedan: 6 }, { id: '2026-12-30-1046-quedan5', quedan: 5 }] },
  'guarana-antarctica-lata-350-ml': { nombre: "Guaraná Antarctica Lata 350 ml (Brasil)", ajustes: [{ id: '2026-12-29-excel', quedan: 6 }] },
  'pepsi-black-edicion-farroupilha': { nombre: "Pepsi Black Edición Farroupilha (Brasil)", ajustes: [{ id: '2026-12-29-excel', quedan: 3 }] },
  'qdol-pokemon-jigglypuff': { nombre: "QDOL Pokémon Jigglypuff", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }, { id: '2026-12-30-1037-quedan1', quedan: 1 }] },
  'kitkat-bortoleto-strawberry-podium': { nombre: "KitKat Bortoleto Strawberry Podium", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'kitkat-cotton-candy-41-5g': { nombre: "KitKat Cotton Candy 41,5g (Brasil)", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }, { id: '2026-12-30-1042-quedan2', quedan: 2 }] },
  'kitkat-latte-macchiato-41-5g': { nombre: "KitKat Latte Macchiato 41,5g (Brasil)", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }, { id: '2026-12-30-1042-quedan2', quedan: 2 }] },
  'snickers-caramelo-macchiato-40g': { nombre: "Snickers Caramelo Macchiato 40g (Brasil)", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'snickers-chocolate-blanco-42g': { nombre: "Snickers Chocolate Blanco 42g (Brasil)", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'snickers-frutilla-42g': { nombre: "Snickers Frutilla 42g (Brasil)", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'snickers-mousse-maracuya-40g': { nombre: "Snickers Mousse de Maracuyá 40g (Brasil)", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'gumys-acid-bubble-xtremo-acido': { nombre: "Gumys Acid Bubble Xtremo y Acido", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'gumys-freeze-dried-gummy-worms': { nombre: "Gumys Freeze Dried Gummy Worms", ajustes: [{ id: '2026-12-29-excel', quedan: 1 }] },
  'trolli-botellitas-cola': { nombre: "Trolli Botellitas de Cola (China)", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'trolli-dinosaurios-acidos': { nombre: "Trolli Dinosaurios Ácidos (China)", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'trolli-frutillas': { nombre: "Trolli Frutillas (China)", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'trolli-gusanitos-dulces-acidos': { nombre: "Trolli Gusanitos Dulces y Ácidos (China)", ajustes: [{ id: '2026-12-29-excel', quedan: 2 }] },
  'monster-europea-juiced-monarch': { nombre: "Monster Europea Juiced Monarch", ajustes: [{ id: '2026-12-29-excel', quedan: 6 }] },
  'monster-europea-ultra-rosa': { nombre: "Monster Europea Ultra Rosá", ajustes: [{ id: '2026-12-29-excel', quedan: 3 }] },
  'rope-launcher': { nombre: "Rope Launcher · Lanzador de Cuerda con Luz", ajustes: [{ id: '2026-12-30-quedan15', quedan: 15 }] },
  'kitkat-the-hero': { nombre: "KitKat The Hero Tutti-Frutti 41,5g (Brasil)", ajustes: [{ id: '2026-12-30-quedan2', quedan: 2 }] },
  'kitkat-the-villain': { nombre: "KitKat The Villain Menta y Chocolate Dark (Brasil)", ajustes: [{ id: '2026-12-30-quedan2', quedan: 2 }] },
  'pringles-spicy-texas-bbq': { nombre: "Pringles Spicy Texas BBQ (Corea)", ajustes: [{ id: '2026-12-30-quedan1', quedan: 1 }] },
  'charge-nestle-mani': { nombre: "Charge Nestlé Maní Caramelizado (Brasil)", ajustes: [{ id: '2026-12-30-quedan4', quedan: 4 }] },
  'qdol-pokemon-charmander': { nombre: "QDOL Pokémon Charmander", ajustes: [{ id: '2026-12-30-quedan1', quedan: 1 }] },
  'sour-slime-mr-acido': { nombre: "Sour Slime Candy Mr. Ácido Naranja", ajustes: [{ id: '2026-12-30-quedan5', quedan: 5 }] },
  'pringles-nacho-pop-citrico': { nombre: "Pringles Nacho Pop Cítrico 100g (Brasil)", ajustes: [{ id: '2026-12-30-quedan1', quedan: 1 }] },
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
// Firma de todos los ajustes: si ya se aplicaron, alcanza con 1 consulta en vez de una por producto.
const FIRMA = Object.entries(PRODUCTOS).map(([p, d]) => `${p}:${(d.ajustes || []).map((a) => a.id).join(',')}`).join('|');
let sincronizado = false; // evita repetir consultas mientras la función sigue activa
async function sincronizar() {
  if (sincronizado) return;
  if ((await redis('GET', 'stock:firma')) !== FIRMA) {
    await Promise.all(Object.entries(PRODUCTOS).map(async ([p, d]) => { for (const a of d.ajustes || []) await aplicar(p, a); }));
    await redis('SET', 'stock:firma', FIRMA);
  }
  sincronizado = true;
}
async function quedanTodos() {
  await sincronizar();
  const ps = Object.keys(PRODUCTOS);
  const v = await redis('MGET', ...ps.map((p) => `${K(p)}:quedan`));
  return Object.fromEntries(ps.map((p, i) => [p, Math.max(0, parseInt(v[i] || '0', 10))]));
}
async function quedan(p) {
  await sincronizar();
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
        return res.json({ ok: true, quedan: await quedanTodos() });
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
          await sincronizar();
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
        return res.json({ ok: true, quedan: await quedanTodos() });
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
        await sincronizar();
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
