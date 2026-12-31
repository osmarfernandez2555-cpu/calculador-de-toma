// Cotizador Tutu · InfoAuto — servidor
// Inicia sesión en InfoAuto Nexo con NEXO_EMAIL / NEXO_PASSWORD y expone una API de cotización.
const express = require('express');
const path = require('path');

const NEXO = 'https://nexo.infoauto.com.ar';
const PORT = process.env.PORT || 3000;
const EMAIL = process.env.NEXO_EMAIL;
const PASSWORD = process.env.NEXO_PASSWORD;
const APP_TOKEN = process.env.APP_TOKEN || ''; // clave de servidor a servidor: la usa Peritajes (allá es COTIZADOR_TOKEN). Las personas entran con su mail.

// ===================== Reglas de toma de Tutu =====================
const REGLAS = {
  precio: [
    { hasta: 15_000_000, pct: 25, texto: 'Hasta $15.000.000' },
    { hasta: 50_000_000, pct: 20, texto: 'De $15.000.000 a $50.000.000' },
    { hasta: Infinity, pct: 15, texto: 'Más de $50.000.000' }
  ],
  km: [
    { hasta: 49_999, pct: 0, texto: 'Menos de 50.000 km' },
    { hasta: 100_000, pct: 1, texto: '50.000 a 100.000 km' },
    { hasta: 150_000, pct: 2, texto: '100.001 a 150.000 km' },
    { hasta: 240_000, pct: 3, texto: '150.001 a 240.000 km' },
    { hasta: Infinity, pct: 4, texto: 'Más de 240.000 km' }
  ]
};

function cotizar(precioInfoauto, km) {
  const rp = REGLAS.precio.find(r => precioInfoauto <= r.hasta);
  const rk = REGLAS.km.find(r => km <= r.hasta);
  const descPrecio = Math.round(precioInfoauto * rp.pct / 100);
  const descKm = Math.round(precioInfoauto * rk.pct / 100);
  return {
    precioInfoauto,
    km,
    descuentoPrecio: { pct: rp.pct, monto: descPrecio, regla: rp.texto },
    descuentoKm: { pct: rk.pct, monto: descKm, regla: rk.texto },
    descuentoTotalPct: rp.pct + rk.pct,
    oferta: precioInfoauto - descPrecio - descKm
  };
}

// ===================== Sesión de Nexo =====================
const jar = new Map(); // cookies de Nexo
let loginEnCurso = null;
let ultimoLogin = null;

function guardarCookies(res) {
  const lista = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const c of lista) {
    const [par] = c.split(';');
    const i = par.indexOf('=');
    if (i < 1) continue;
    const nombre = par.slice(0, i).trim();
    const valor = par.slice(i + 1).trim();
    if (!valor || /max-age=0/i.test(c) || /expires=thu, 01 jan 1970/i.test(c)) jar.delete(nombre);
    else jar.set(nombre, valor);
  }
}
const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
const tieneSesion = () => [...jar.keys()].some(k => k.includes('session-token'));

async function nexoFetch(url, opts = {}) {
  const res = await fetch(url.startsWith('http') ? url : NEXO + url, {
    ...opts,
    redirect: 'manual',
    headers: { 'User-Agent': 'Mozilla/5.0 CotizadorTutu/1.0', Cookie: cookieHeader(), ...(opts.headers || {}) }
  });
  guardarCookies(res);
  return res;
}

async function login() {
  if (!EMAIL || !PASSWORD) throw new Error('Faltan NEXO_EMAIL y NEXO_PASSWORD en las variables del servidor');
  if (loginEnCurso) return loginEnCurso;
  loginEnCurso = (async () => {
    jar.clear();
    const r1 = await nexoFetch('/api/auth/csrf');
    const { csrfToken } = await r1.json();
    // El formulario de Nexo manda el correo en el campo "username"
    const body = new URLSearchParams({
      username: EMAIL.trim(), password: PASSWORD, csrfToken,
      callbackUrl: NEXO + '/', redirect: 'false', json: 'true'
    });
    const r2 = await nexoFetch('/api/auth/callback/credentials', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Origin: NEXO,
        Referer: NEXO + '/login'
      },
      body
    });
    let loc = r2.headers.get('location') || '';
    if (r2.status === 200) { try { loc = (await r2.json()).url || ''; } catch (e) {} }
    console.log('[nexo] login respuesta', r2.status, '| destino:', loc.replace(/\?.*$/, '') || '-', '| error:', (loc.match(/error=([^&]+)/) || [])[1] || '-', '| cookies:', [...jar.keys()].join(', '));
    if (!tieneSesion() || /error=/i.test(loc)) {
      const motivo = (loc.match(/error=([^&]+)/) || [])[1];
      throw new Error('Nexo rechazó el inicio de sesión' + (motivo ? ` (${decodeURIComponent(motivo)})` : '') + '. Revisá NEXO_EMAIL y NEXO_PASSWORD.');
    }
    ultimoLogin = new Date();
    console.log('[nexo] sesión iniciada', ultimoLogin.toISOString());
  })();
  try { await loginEnCurso; } finally { loginEnCurso = null; }
}

class SinSesion extends Error {}

async function trpcUnaVez(ruta, json) {
  const url = `/api/trpc/${ruta}?batch=1&input=${encodeURIComponent(JSON.stringify({ 0: { json } }))}`;
  const res = await nexoFetch(url);
  if (res.status >= 300 && res.status < 400) throw new SinSesion();
  const data = await res.json().catch(() => null);
  const x = Array.isArray(data) ? data[0] : data;
  if (!x) throw new Error('Respuesta vacía de Nexo');
  if (x.error) {
    const d = x.error.json || {};
    const code = d.data && d.data.code;
    if (res.status === 401 || code === 'UNAUTHORIZED' || code === 'FORBIDDEN' || (d.data && d.data.sessionSuperseded)) throw new SinSesion();
    throw new Error(d.message || 'Error de Nexo');
  }
  return x.result.data.json;
}

async function trpc(ruta, json) {
  if (!tieneSesion()) await login();
  try { return await trpcUnaVez(ruta, json); }
  catch (e) {
    if (!(e instanceof SinSesion)) throw e;
    await login();
    return trpcUnaVez(ruta, json);
  }
}

// ===================== Operaciones de InfoAuto =====================
const cachePrecios = new Map(); // codia -> [{anio, precio}]

// InfoAuto carga precios nuevos el día 3 de cada mes (hora de Argentina, UTC-3):
// al empezar un período nuevo se vacía la caché de precios.
function periodoActual() {
  const d = new Date(Date.now() - 3 * 3600 * 1000);
  let y = d.getUTCFullYear(), m = d.getUTCMonth();
  if (d.getUTCDate() < 3) { m -= 1; if (m < 0) { m = 11; y -= 1; } }
  return `${y}-${String(m + 1).padStart(2, '0')}`;
}
let periodoCache = periodoActual();
function revisarPeriodo() {
  const p = periodoActual();
  if (p !== periodoCache) {
    console.log(`[cache] nuevo período de precios ${p}: se limpian ${cachePrecios.size} versiones`);
    cachePrecios.clear();
    periodoCache = p;
  }
}
setInterval(revisarPeriodo, 10 * 60 * 1000);

function separarAnio(texto) {
  const m = String(texto).match(/\b(19[89]\d|20[0-3]\d)\b/);
  return {
    anio: m ? Number(m[1]) : null,
    texto: String(texto).replace(m ? m[0] : '', ' ').replace(/\s+/g, ' ').trim()
  };
}

async function buscarVersiones(q, pagina = 0) {
  const { texto, anio } = separarAnio(q);
  if (!texto) throw new Error('Escribí marca, modelo y versión');
  const d = await trpc('preciosa.models', {
    pageIndex: pagina, pageSize: 20, vehicleType: 'CAR',
    brandId: null, groupId: null, queryString: texto, historical: null, withFeatures: false
  });
  const versiones = (d.content || []).map(v => ({
    codia: String(v.codia),
    marca: v.brand?.name || '',
    modelo: v.group?.name || '',
    descripcion: v.description,
    nombre: `${v.brand?.name || ''} ${v.description}`.trim(),
    desde: v.prices_from,
    hasta: v.prices_to,
    tienePrecioEnAnio: anio ? (v.prices_from <= anio && anio <= v.prices_to) : null,
    yaConsultada: cachePrecios.has(String(v.codia)),
    foto: v.photo_url || null
  }));
  if (anio) versiones.sort((a, b) => Number(b.tienePrecioEnAnio) - Number(a.tienePrecioEnAnio));
  return { texto, anio, pagina, paginas: d.pages, total: d.totalElements, versiones };
}

// Gratis: solo lee precios de versiones ya consultadas
async function preciosConsultados(codia) {
  codia = String(codia);
  revisarPeriodo();
  if (cachePrecios.has(codia)) return cachePrecios.get(codia);
  const d = await trpc('prices.queriedPricesByCodias', { codias: [codia], vehicleType: 'CAR', historical: null });
  const item = (d || []).find(x => String(x.codia) === codia);
  const precios = item && item.prices && item.prices.length
    ? item.prices.map(p => ({ anio: p.year, precio: p.amount })).sort((a, b) => b.anio - a.anio)
    : null;
  if (precios) cachePrecios.set(codia, precios);
  return precios;
}

// Gasta 1 consulta de Nexo: abre la ficha de la versión
async function consultarPrecios(codia) {
  codia = String(codia);
  const ya = await preciosConsultados(codia);
  if (ya) return { precios: ya, gastoConsulta: false };
  // Es el mismo pedido que hace la ficha de la versión en Nexo (gasta 1 consulta)
  const r = await trpc('preciosa.pricesByModel', { codia, vehicleType: 'CAR' });
  console.log('[nexo] pricesByModel', codia, Array.isArray(r) ? `${r.length} filas` : typeof r);
  let precios = await preciosConsultados(codia);
  if (!precios) {
    // Por si la lista de consultados tarda: leo la respuesta directa
    const filas = (Array.isArray(r) ? r : (r && (r.prices || r.content)) || [])
      .map(p => ({ anio: Number(p.year ?? p.anio), precio: Number(p.amount ?? p.price ?? p.precio) }))
      .filter(p => p.anio && p.precio);
    if (filas.length) { precios = filas.sort((a, b) => b.anio - a.anio); cachePrecios.set(codia, precios); }
  }
  if (!precios) throw new Error('Nexo no devolvió precios para esta versión');
  return { precios, gastoConsulta: true };
}

// ===================== API =====================
const app = express();
app.use('/api/informe', express.json({ limit: '15mb' }));
app.use(express.json());

// Las personas entran con el mail de los accesos; Peritajes, con APP_TOKEN.
const ingreso = require('./usuarios.js')({ app, web: 'toma' });
function auth(req, res, next) {
  if (req.persona) return next();
  if (APP_TOKEN && (req.get('x-api-key') || req.query.token) === APP_TOKEN) return next();
  res.status(401).json({ ok: false, error: 'Entrá con tu mail', necesitaToken: true });
}
// cambiaPct: el % de toma lo puede cambiar todo el que entra con su mail (Adrian, 29/12/2026).
app.get('/api/yo', (req, res) => res.json({ ok: true, nombre: req.persona ? req.persona.nombre : null, cambiaPct: !!req.persona }));
app.get(['/', '/index.html'], (req, res, next) => {
  res.set('cache-control', 'no-store');
  ingreso.persona(req).then(p => (p ? next() : res.redirect('/entrar?ir=' + encodeURIComponent(req.originalUrl))),
    () => res.status(503).type('text').send('No se pudo comprobar tu usuario. Probá de nuevo en un minuto.'));
});
const h = fn => async (req, res) => {
  try { res.json({ ok: true, ...(await fn(req)) }); }
  catch (e) { console.error('[api]', e.message); res.status(e.status || 500).json({ ok: false, error: e.message }); }
};
const err = (msg, status = 400) => Object.assign(new Error(msg), { status });

app.get('/api/estado', auth, h(async () => {
  let conectado = false, error = null;
  try { await trpc('prices.dollarPrice', null); conectado = true; } catch (e) { error = e.message; }
  return { conectado, error, ultimoLogin, versionesEnCache: cachePrecios.size, periodoPrecios: periodoCache, requiereToken: !!APP_TOKEN };
}));

app.get('/api/reglas', (req, res) => res.json({ ok: true, reglas: REGLAS, nota: 'Los dos porcentajes se suman y se aplican sobre el precio de InfoAuto' }));

// GET /api/dolar: Banco Nación compra, para los avisos publicados en dólares
app.get('/api/dolar', auth, h(async () => {
  const d = await require('./dolar').actual();
  if (!d) throw err('No pude traer el dólar de Banco Nación', 502);
  return { ...d, fuente: `Banco Nación, ${d.fecha}` };
}));

// POST /api/consejos { auto, anio, km }: recall, fallas, mantenimiento y argumentos para el vendedor.
// Los arma la IA de TUTU a través del panel, que comprueba la llave de la persona. Los que entran con APP_TOKEN no la tienen.
const PANEL = (process.env.PANEL_URL || 'https://tutu-appshet-production.up.railway.app').replace(/\/+$/, '');
app.post('/api/consejos', auth, h(async req => {
  const llave = (/(?:^|;\s*)sesion=([^;]+)/.exec(req.headers.cookie || '') || [])[1];
  if (!llave) throw err('Entrá con tu mail para ver las recomendaciones.', 403);
  const { auto, anio, km } = req.body || {};
  const r = await fetch(PANEL + '/api/entrar/consejos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ web: 'toma', llave, auto, anio, km }), signal: AbortSignal.timeout(170000) }).catch(() => null);
  const j = r && await r.json().catch(() => null);
  if (!r || !r.ok || !j) throw err((j && j.error) || 'No pude traer las recomendaciones.', 502);
  return j;
}));

// POST /api/mercado { auto, version, detalle, anio, km }: avisos de Mercado Libre que encuentra la IA de TUTU buscando en internet.
app.post('/api/mercado', auth, h(async req => {
  const llave = (/(?:^|;\s*)sesion=([^;]+)/.exec(req.headers.cookie || '') || [])[1];
  if (!llave) throw err('Entrá con tu mail para buscar en Mercado Libre.', 403);
  const { auto, version, detalle, anio, km } = req.body || {};
  const r = await fetch(PANEL + '/api/entrar/mercado', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ llave, auto, version, detalle, anio, km }), signal: AbortSignal.timeout(170000) }).catch(() => null);
  const j = r && await r.json().catch(() => null);
  if (!r || !r.ok || !j) throw err((j && j.error) || 'No pude buscar en Mercado Libre.', 502);
  return j;
}));

// POST /api/oferta: deja la oferta que se le mandó al cliente en CALCULADOR HISTORICO de APPSHEET ERP TUTU, con la llave de la persona.
// Repetirlo es seguro: el panel reconoce la misma oferta y no la duplica.
app.post('/api/oferta', auth, h(async req => {
  const llave = (/(?:^|;\s*)sesion=([^;]+)/.exec(req.headers.cookie || '') || [])[1];
  if (!llave) throw err('Entrá con tu mail para guardar la oferta.', 403);
  const b = req.body || {}, d = {};
  for (const k of ['auto', 'anio', 'km', 'oferta', 'infoauto', 'mercado', 'toma', 'pct', 'aMano', 'gastos', 'dominio', 'cliente']) d[k] = b[k];
  const r = await fetch(PANEL + '/api/entrar/oferta', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...d, llave }), signal: AbortSignal.timeout(30000) }).catch(() => null);
  const j = r && await r.json().catch(() => null);
  if (!r || !r.ok || !j) throw err((j && j.error) || 'la app no respondió. Probá de nuevo.', 502);
  return j;
}));

// POST /api/informe { dominio, auto, dataB64 }: deja en Drive (RESPALDO APPSHEET) una copia del informe que se bajó, con la llave de la persona.
app.post('/api/informe', auth, h(async req => {
  const llave = (/(?:^|;\s*)sesion=([^;]+)/.exec(req.headers.cookie || '') || [])[1];
  if (!llave) throw err('Entrá con tu mail para guardar el informe.', 403);
  const { dominio, auto, version, dataB64 } = req.body || {};
  const r = await fetch(PANEL + '/api/entrar/informe', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ web: 'toma', llave, tipo: 'toma', dominio, auto, version, dataB64 }), signal: AbortSignal.timeout(60000) }).catch(() => null);
  const j = r && await r.json().catch(() => null);
  if (!r || !r.ok || !j) throw err((j && j.error) || 'No se pudo guardar la copia.', 502);
  return j;
}));

// GET /api/buscar?q=208 allure 2017&pagina=0   (gratis)
app.get('/api/buscar', auth, h(async req => buscarVersiones(req.query.q || '', Number(req.query.pagina) || 0)));

// GET /api/precios/:codia   (gratis; precios:null si la versión no está consultada)
app.get('/api/precios/:codia', auth, h(async req => ({ codia: req.params.codia, precios: await preciosConsultados(req.params.codia) })));

// POST /api/consultar/:codia   (gasta 1 consulta si la versión es nueva)
app.post('/api/consultar/:codia', auth, h(async req => {
  const r = await consultarPrecios(req.params.codia);
  if (r.gastoConsulta) console.log('[consulta]', req.params.codia, 'la pidió', req.persona ? req.persona.usuario : 'otro sistema');
  return { codia: req.params.codia, ...r };
}));

// POST /api/cotizar  { codia, anio, km, gastarConsulta? }
//   o bien           { q: "208 allure 2017", km, gastarConsulta? }  (usa la primera versión que coincide)
app.post('/api/cotizar', auth, h(async req => {
  const b = req.body || {};
  const km = Number(String(b.km ?? 0).replace(/\D/g, '')) || 0;
  let codia = b.codia ? String(b.codia) : null;
  let anio = b.anio ? Number(b.anio) : null;
  let version = null, alternativas = [];
  if (!codia) {
    if (!b.q) throw err('Mandá codia y anio, o q con el auto (ej.: "208 allure 2017")');
    const r = await buscarVersiones(b.q);
    anio = anio || r.anio;
    const validas = r.versiones.filter(v => v.tienePrecioEnAnio !== false);
    if (!validas.length) throw err('No encontré versiones con precio para ese auto y año', 404);
    version = validas[0]; codia = version.codia;
    alternativas = validas.slice(1, 10);
  }
  let precios = await preciosConsultados(codia), gastoConsulta = false;
  if (!precios) {
    if (!b.gastarConsulta) {
      return { necesitaConsulta: true, codia, version, alternativas, mensaje: 'Esta versión no está consultada. Reenviá con gastarConsulta:true para gastar 1 consulta de Nexo.' };
    }
    const c = await consultarPrecios(codia);
    precios = c.precios; gastoConsulta = c.gastoConsulta;
  }
  const fila = (anio && precios.find(p => p.anio === anio)) || null;
  if (!fila) return { necesitaAnio: true, codia, version, alternativas, precios, mensaje: anio ? `No hay precio ${anio} para esta versión` : 'Indicá el año' };
  return { codia, anio: fila.anio, version, alternativas, gastoConsulta, precios, cotizacion: cotizar(fila.precio, km) };
}));

app.use(express.static(path.join(__dirname, 'public')));
app.listen(PORT, () => console.log(`Cotizador Tutu escuchando en :${PORT}`));
