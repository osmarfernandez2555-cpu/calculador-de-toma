{
const $ = id => document.getElementById(id);

// ===== Reglas de Tutu =====
const PREC = [
  { max: 15e6, p: 25, t: 'Hasta $15.000.000' },
  { max: 50e6, p: 20, t: 'De $15.000.000 a $50.000.000' },
  { max: Infinity, p: 15, t: 'Más de $50.000.000' }
];
const KM = [
  { max: 49999, p: 0, t: 'Menos de 50.000 km' },
  { max: 100000, p: 1, t: '50.000 a 100.000 km' },
  { max: 150000, p: 2, t: '100.001 a 150.000 km' },
  { max: 240000, p: 3, t: '150.001 a 240.000 km' },
  { max: Infinity, p: 4, t: 'Más de 240.000 km' }
];
function calc(pi, km) {
  const rp = PREC.find(r => pi <= r.max), rk = KM.find(r => km <= r.max);
  const dP = pi * rp.p / 100, dK = pi * rk.p / 100;
  return { pi, km, rp, rk, dP, dK, of: pi - dP - dK, tot: rp.p + rk.p };
}

// ===== utilidades =====
const fmt = n => '$ ' + Math.round(n).toLocaleString('es-AR');
const num = s => Number(String(s).replace(/\D/g, '')) || 0;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const st = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
let TOKEN = st.get('cot-token', '');
const PRM = new URLSearchParams(location.search);
const DESDE_PERITAJE = PRM.get('desde') === 'peritaje';
async function api(url, opts = {}) {
  try {
    const r = await fetch(url, { ...opts, headers: { 'Content-Type': 'application/json', 'x-api-key': TOKEN, ...(opts.headers || {}) } });
    const j = await r.json();
    if (j.necesitaToken) { $('tokbox').hidden = false; $('tok').focus(); return { error: 'Ingresá la clave de acceso del cotizador.' }; }
    if (!j.ok) return { error: j.error || 'Error del servidor' };
    return j;
  } catch (e) { return { error: 'No hay conexión con el servidor' }; }
}
// Adaptador: mismas operaciones que usaba la interfaz
async function pedir(m) {
  if (m.tipo === 'buscar') {
    const r = await api('/api/buscar?q=' + encodeURIComponent(m.texto) + '&pagina=' + (m.pagina || 0));
    if (r.error) return r;
    return { data: { totalElements: r.total, pages: r.paginas, content: r.versiones.map(v => ({ codia: v.codia, description: v.descripcion, brand: { name: v.marca }, prices_from: v.desde, prices_to: v.hasta })) } };
  }
  if (m.tipo === 'consultados') {
    const r = await api('/api/precios/' + encodeURIComponent(m.codia));
    return r.error ? r : { data: (r.precios || []).map(p => ({ year: p.anio, amount: p.precio })) };
  }
  if (m.tipo === 'consultar') {
    const r = await api('/api/consultar/' + encodeURIComponent(m.codia), { method: 'POST' });
    return r.error ? r : { data: r.precios.map(p => ({ year: p.anio, amount: p.precio })) };
  }
  return { error: 'Pedido desconocido' };
}
async function verEstado() {
  const r = await api('/api/estado');
  if (r.error) return estado(false, 'Servidor: ' + r.error);
  estado(r.conectado, r.conectado ? 'Nexo: conectado' : 'Nexo: ' + (r.error || 'sin conexión'));
}
function msg(t, err) { $('ms').textContent = t; $('ms').className = 'msg' + (err ? ' err' : ''); }
function estado(ok, txt) { $('est').textContent = txt; $('est').style.background = ok ? 'rgba(130,183,53,.35)' : 'rgba(226,87,76,.45)'; }
function sinSesion() {
  estado(false, 'Nexo: sin sesión');
  msg('El servidor no pudo iniciar sesión en Nexo. Revisá NEXO_EMAIL y NEXO_PASSWORD en Railway.', true);
}

// ===== estado =====
// Período de precios: InfoAuto carga precios nuevos el día 3 de cada mes.
// Al empezar un período nuevo se limpian el historial y los precios guardados.
function periodoActual(d = new Date()) {
  let y = d.getFullYear(), m = d.getMonth();
  if (d.getDate() < 3) { m -= 1; if (m < 0) { m = 11; y -= 1; } }
  return `${y}-${String(m + 1).padStart(2, '0')}`;
}
const PERIODO = periodoActual();
if (st.get('cot-periodo', null) !== PERIODO) {
  st.set('cot-hist', []);
  st.set('cot-precios', {});
  st.set('cot-periodo', PERIODO);
}
let hist = st.get('cot-hist', []);
let busq = { texto: '', anio: null, pagina: 0, total: 0, lista: [] };
let sel = null; // {v, precios, anio}
const cache = st.get('cot-precios', {}); // codia -> [{year,amount}]

function separar(t) {
  const m = t.match(/\b(19[89]\d|20[0-3]\d)\b/);
  const anio = m ? +m[1] : null;
  const texto = t.replace(m ? m[0] : '', ' ').replace(/\s+/g, ' ').trim();
  return { texto, anio };
}

async function buscar(pagina = 0) {
  const { texto, anio } = separar($('q').value);
  if (!texto) return msg('Escribí marca, modelo y versión.', true);
  msg('Buscando en InfoAuto…');
  $('bb').disabled = true;
  const r = await pedir({ tipo: 'buscar', texto, pagina });
  $('bb').disabled = false;
  if (r.login) return sinSesion();
  if (r.error) return msg('Nexo respondió: ' + r.error, true);
  estado(true, 'Nexo: conectado');
  const d = r.data;
  if (pagina === 0) busq = { texto, anio, pagina: 0, total: d.totalElements, lista: [] };
  busq.pagina = pagina;
  busq.lista = busq.lista.concat(d.content || []);
  pintarVersiones(d.pages > pagina + 1);
}

function pintarVersiones(hayMas) {
  const { anio, lista } = busq;
  const ok = v => !anio || (v.prices_from <= anio && anio <= v.prices_to);
  const orden = lista.filter(ok).concat(lista.filter(v => !ok(v)));
  const n = lista.filter(ok).length;
  if (!lista.length) { msg('No encontré versiones. Probá con menos palabras (ej.: "208 allure").', true); $('vs').innerHTML = ''; $('mas').hidden = true; return; }
  msg(anio ? `${n} de ${lista.length} versiones tienen precio para ${anio}${busq.total > lista.length ? ' (hay más)' : ''}.` : `${lista.length} versiones${busq.total > lista.length ? ' (hay más)' : ''}. Agregá el año para filtrar.`);
  $('vs').innerHTML = orden.map(v => {
    const fuera = !ok(v), ya = cache[v.codia] ? ' · ya consultada' : '';
    return `<li class="${sel && sel.v.codia === v.codia ? 'sel' : ''}" style="${fuera ? 'opacity:.55' : ''}">
      <div><b>${esc(v.brand?.name)} ${esc(v.description)}</b><small>Años ${esc(v.prices_from)}–${esc(v.prices_to)} · CODIA ${esc(v.codia)}${ya}</small></div>
      <button type="button" data-c="${esc(v.codia)}">Elegir</button></li>`;
  }).join('');
  $('mas').hidden = !hayMas;
}

async function elegir(codia) {
  const v = busq.lista.find(x => String(x.codia) === String(codia));
  if (!v) return;
  sel = { v, precios: null, anio: busq.anio };
  pintarVersiones(!$('mas').hidden);
  $('au').textContent = `${v.brand?.name || ''} ${v.description}`;
  $('cuerpo').innerHTML = '<p class="empty">Revisando si esta versión ya está consultada…</p>';
  let p = cache[codia];
  if (!p) {
    const r = await pedir({ tipo: 'consultados', codia });
    if (r.login) return sinSesion();
    if (r.error) { $('cuerpo').innerHTML = `<p class="empty">Error de Nexo: ${esc(r.error)}</p>`; return; }
    if (r.data && r.data.length) { p = r.data; cache[codia] = p; st.set('cot-precios', cache); }
  }
  if (p) { sel.precios = p; return pintarTicket(); }
  $('cuerpo').innerHTML = `<div class="cost">Esta versión todavía no fue consultada en Nexo. Ver el precio gasta <b>1 consulta</b> y trae todos los años de esta versión.
    <div><button class="go" id="gastar" type="button">Consultar precio (1 consulta)</button></div></div>`;
  $('gastar').addEventListener('click', async () => {
    $('gastar').disabled = true; $('gastar').textContent = 'Consultando en Nexo…';
    const r = await pedir({ tipo: 'consultar', codia });
    if (r.login) return sinSesion();
    if (r.error || !r.data || !r.data.length) { $('cuerpo').innerHTML = `<p class="empty">No pude traer el precio${r.error ? ': ' + esc(r.error) : ''}. Probá abrir la versión en Nexo y volvé a elegirla.</p>`; return; }
    cache[codia] = r.data; st.set('cot-precios', cache);
    sel.precios = r.data; pintarTicket(); pintarVersiones(!$('mas').hidden);
  });
}

function pintarTicket() {
  const precios = sel.precios.slice().sort((a, b) => b.year - a.year);
  if (!precios.some(p => p.year === sel.anio)) sel.anio = precios[0].year;
  const yrs = `<div class="yrs">${precios.map(p => `<button type="button" data-y="${p.year}" class="${p.year === sel.anio ? 'on' : ''}">${p.year}</button>`).join('')}</div>`;
  const pi = precios.find(p => p.year === sel.anio).amount;
  const km = num($('km').value);
  const c = calc(pi, km); sel.c = c;
  const aviso = busq.anio && busq.anio !== sel.anio ? `<p class="empty">No hay precio ${busq.anio} para esta versión; muestro ${sel.anio}.</p>` : '';
  $('cuerpo').innerHTML = `${yrs}${aviso}
    <div class="big num">${fmt(c.of)}</div>
    <p class="dto">${c.tot}% menos que InfoAuto (${c.rp.p}% por precio + ${c.rk.p}% por km)</p>
    <div class="bar"><i class="b1" style="width:${100 - c.tot}%"></i><i class="b2" style="width:${c.rp.p}%"></i><i class="b3" style="width:${c.rk.p}%"></i></div>
    <div class="lg"><span><b class="b1"></b>Oferta</span><span><b class="b2"></b>Desc. por precio</span><span><b class="b3"></b>Desc. por km</span></div>
    <table><tbody>
      <tr><td>Precio InfoAuto ${sel.anio}</td><td class="num">${fmt(pi)}</td></tr>
      <tr><td>Descuento por precio (${c.rp.p}%)</td><td class="num">− ${fmt(c.dP)}</td></tr>
      <tr><td>Depreciación por ${km.toLocaleString('es-AR')} km (${c.rk.p}%)</td><td class="num">${c.dK ? '− ' + fmt(c.dK) : '$ 0'}</td></tr>
      <tr class="tot"><td>Oferta de toma</td><td class="num">${fmt(c.of)}</td></tr>
    </tbody></table>
    ${km ? '' : '<p class="empty">Cargá los kilómetros para aplicar la depreciación.</p>'}
    <div class="act"><button class="go" id="sv" type="button">Guardar</button><button class="${DESDE_PERITAJE ? 'go' : 'gh'}" id="cp" type="button">${DESDE_PERITAJE ? 'Copiar para el peritaje' : 'Copiar resumen'}</button></div>
    <div class="msg" id="m2" style="color:#3d7a12"></div>`;
  reglas();
}

function resumen() {
  const c = sel.c, v = sel.v;
  return `Cotización Tutu Automotores\n${v.brand?.name || ''} ${v.description} ${sel.anio}\nKilometraje: ${c.km.toLocaleString('es-AR')} km\nPrecio InfoAuto: ${fmt(c.pi)}\nDescuento por precio (${c.rp.p}%): −${fmt(c.dP)}\nDepreciación por km (${c.rk.p}%): −${fmt(c.dK)}\nOFERTA DE TOMA: ${fmt(c.of)}`;
}

function reglas() {
  const c = sel && sel.c;
  $('rp').innerHTML = PREC.map(r => `<tr style="${c && c.rp === r ? 'color:#82B735;font-weight:700' : ''}"><td>${r.t}</td><td class="num">−${r.p}%</td></tr>`).join('');
  $('rk').innerHTML = KM.map(r => `<tr style="${c && c.rk === r ? 'color:#82B735;font-weight:700' : ''}"><td>${r.t}</td><td class="num">${r.p ? '−' + r.p + '%' : '0%'}</td></tr>`).join('');
}

function pintarHist() {
  $('hi').innerHTML = hist.length ? hist.map((h, i) => `<li><div><b>${esc(h.auto)}</b><div class="d">${esc(h.f)} · ${Number(h.km).toLocaleString('es-AR')} km · InfoAuto ${fmt(h.pi)}</div></div>
    <div style="display:flex;gap:8px;align-items:center"><b class="num">${fmt(h.of)}</b><button data-i="${i}" type="button">Borrar</button></div></li>`).join('')
    : '<li class="d">Todavía no guardaste cotizaciones.</li>';
}

// ===== eventos =====
$('f').addEventListener('submit', e => { e.preventDefault(); sel = null; $('au').textContent = 'Elegí una versión de la lista'; $('cuerpo').innerHTML = '<p class="empty">Elegí la versión exacta.</p>'; buscar(0); });
$('mas').addEventListener('click', () => buscar(busq.pagina + 1));
$('vs').addEventListener('click', e => { const b = e.target.closest('button[data-c]'); if (b) elegir(b.dataset.c); });
$('km').addEventListener('input', e => { const v = num(e.target.value); e.target.value = v ? v.toLocaleString('es-AR') : ''; if (sel && sel.precios) pintarTicket(); });
$('cuerpo').addEventListener('click', async e => {
  const y = e.target.closest('button[data-y]');
  if (y) { sel.anio = +y.dataset.y; busq.anio = sel.anio; return pintarTicket(); }
  if (e.target.id === 'sv') {
    const c = sel.c, d = new Date();
    hist.unshift({ auto: `${sel.v.brand?.name || ''} ${sel.v.description} ${sel.anio}`, km: c.km, pi: c.pi, of: c.of, f: d.toLocaleDateString('es-AR') + ' ' + d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) });
    hist = hist.slice(0, 100); st.set('cot-hist', hist); pintarHist(); $('m2').textContent = 'Guardado en el historial.';
  }
  if (e.target.id === 'cp') {
    try { await navigator.clipboard.writeText(resumen()); $('m2').textContent = DESDE_PERITAJE ? 'Copiado. Volvé a Peritajes y pegalo en "Pegá el resumen del cotizador".' : 'Resumen copiado. Pegalo en WhatsApp.'; }
    catch (err) { $('m2').textContent = 'No se pudo copiar.'; }
  }
});
$('hi').addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (!b) return; hist.splice(+b.dataset.i, 1); st.set('cot-hist', hist); pintarHist(); });

$('tf').addEventListener('submit', e => { e.preventDefault(); TOKEN = $('tok').value.trim(); st.set('cot-token', TOKEN); $('tokbox').hidden = true; verEstado(); if ($('q').value.trim()) buscar(0); });
reglas(); pintarHist(); $('q').focus(); verEstado();

// ===== conexión con Peritajes by Abel Fernández =====
// La app de peritajes abre: ?q=Peugeot 208 Allure 2017&km=85000&desde=peritaje
if (PRM.get('q')) {
  $('q').value = PRM.get('q');
  const k = num(PRM.get('km') || '');
  if (k) $('km').value = k.toLocaleString('es-AR');
  buscar(0);
}
}
