{
const $ = id => document.getElementById(id);

// ===== Reglas de Tutu =====
const PREC = [
  { max: 15e6, p: 25, t: 'Hasta $15.000.000' },
  { max: 50e6, p: 20, t: 'De $15.000.000 a $50.000.000' },
  { max: Infinity, p: 15, t: 'Más de $50.000.000' }
];
const MIN_GASTO = 300000;              // mínimo de pulido y limpieza, y mínimo de posición venta
const TOL_KM = 20000;                  // avisos parecidos: mismo año y ± 20.000 km. Si son pocos, ± 1 año
const MINIMO = 5;                      // avisos que hacen falta para calcular el valor de Mercado Libre
const PUNTA = 1;                       // avisos que se sacan de cada punta: el más barato y el más caro
// Sobre InfoAuto se suma el descuento por km al de precio. Es la misma regla que usa /api/cotizar (REGLAS, en server.js).
const PORKM = [
  { max: 49999, p: 0, t: 'Menos de 50.000 km' },
  { max: 100000, p: 1, t: 'De 50.000 a 100.000 km' },
  { max: 150000, p: 2, t: 'De 100.001 a 150.000 km' },
  { max: 240000, p: 3, t: 'De 150.001 a 240.000 km' },
  { max: Infinity, p: 4, t: 'Más de 240.000 km' }
];

// ===== utilidades =====
const num = v => { const s = String(v ?? '').trim().replace(/\$|\s|US/gi, ''); if (!s) return 0; const t = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : (/^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, '') : s); return parseFloat(t) || 0; };
const fmt = n => isFinite(n) ? '$ ' + Math.round(n).toLocaleString('es-AR') : '—';
const kmf = n => Math.round(n).toLocaleString('es-AR') + ' km';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = u => /^https?:\/\//i.test(String(u || '')) ? String(u) : '';
const st = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
const FIELDS = ['auto', 'anio', 'km', 'infoauto', 'rep', 'dolar', 'pul', 'pos', 'ptutu', 'cli', 'dom', 'f-caja', 'f-trac'];
let state = { r: null, q: null };
// InfoAuto carga precios nuevos el día 3 de cada mes: al empezar un período se limpian el historial y la última cotización.
const PERIODO = (d => { d.setDate(d.getDate() - 2); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; })(new Date());
if (st.get('cot-periodo', null) !== PERIODO) { st.set('cot-hist', []); st.set('cot-periodo', PERIODO); }
let hist = st.get('cot-hist', []);
let busy = null;

function msg(t, err) { $('ms').textContent = t; $('ms').className = 'msg' + (err ? ' err' : ''); }

// ===== cálculo =====
// Caja, tracción, puertas, cabina y motor de la versión de InfoAuto elegida (filtros.js).
const version = () => { const i = state.r?.infoauto || {}; return (i.versiones || []).find(v => v.codia === i.codia)?.nombre || ''; };
const filtros = () => Filtros.delAuto(mismoAuto() || !$('auto').value.trim() ? state.q?.auto : $('auto').value, mismoAuto() ? version() : '', { caja: $('f-caja').value, trac: $('f-trac').value });
// Con qué dólar se pasaron a pesos los avisos en US$, si alguno cuenta.
function notaDolar(c) {
  const n = c.ok.filter(x => x.moneda === 'USD').length, d = num($('dolar').value), o = state.r?.dolar || {}; if (!n || !d) return '';
  return `. ${n} en dólares, a ${fmt(d)} (${Math.round(o.valor) === d ? [o.tipo, o.fecha].filter(Boolean).join(', ') : 'cargado a mano'})`;
}
let CAMBIA_PCT = false; // lo dice el servidor según quién entró
function lista() {
  const r = state.r; if (!r) return [];
  const dol = num($('dolar').value), km = num(state.q?.km), anio = num(state.q?.anio), f = Filtros.delAuto(state.q?.auto, version(), { caja: $('f-caja').value, trac: $('f-trac').value });
  const l = r.comparables.map((c, i) => {
    const ars = c.moneda === 'USD' ? (dol > 0 ? c.precio * dol : NaN) : c.precio;
    const fuera = !c.anio ? 'falta año' : !c.km ? 'faltan km' : !c.precio ? 'falta precio' : Math.abs(c.anio - anio) > 1 ? 'otro año' : Math.abs(c.km - km) > TOL_KM ? 'km lejano' : Filtros.motivo(f, c) || (!isFinite(ars) ? 'falta dólar' : '');
    return { ...c, i, ars, fuera };
  });
  // A los avisos que se buscaron solos les puede faltar la caja o la tracción: cuentan solo si con los que la dicen no alcanza.
  const sinDecir = c => c.origen === 'auto' && /^no dice/.test(c.fuera);
  if (l.filter(c => !c.off && !c.fuera && c.anio === anio).length < MINIMO) l.forEach(c => { if (sinDecir(c)) c.fuera = ''; });
  // Con avisos suficientes del mismo año, los del año anterior y el siguiente no cuentan.
  if (l.filter(c => !c.off && !c.fuera && c.anio === anio).length >= MINIMO) l.forEach(c => { if (!c.fuera && c.anio !== anio) c.fuera = 'otro año'; });
  return l;
}
function calcular() {
  const all = lista();
  const ok = all.filter(c => !c.off && !c.fuera && c.ars > 0).sort((a, b) => a.ars - b.ars);
  const n = ok.length, cut = PUNTA, anios = [...new Set(ok.map(c => c.anio))].sort();
  const mid = n >= MINIMO ? ok.slice(cut, n - cut) : [], t = Math.ceil(mid.length / 3);
  const tercio = mid.slice(0, t), extremos = mid.length ? [...ok.slice(0, cut), ...ok.slice(n - cut)] : [];
  const mercado = tercio.length ? tercio.reduce((s, c) => s + c.ars, 0) / tercio.length : NaN;
  const rp = isFinite(mercado) ? PREC.find(x => mercado <= x.max) : null;
  const dP = rp ? mercado * rp.p / 100 : 0, rep = num($('rep').value);
  const ia = num(state.r?.infoauto?.valor) || num($('infoauto').value);
  const ri = ia > 0 ? PREC.find(x => ia <= x.max) : null, rk = PORKM.find(x => num(state.q?.km) <= x.max);
  const pInfo = ri ? ri.p + rk.p : 0, porInfo = ri ? ia - Math.round(ia * ri.p / 100) - Math.round(ia * rk.p / 100) : NaN;
  const porMercado = isFinite(mercado) ? mercado - dP : NaN;
  const deInfo = isFinite(porInfo) && !(porMercado <= porInfo);
  // El % se puede cambiar en cada cotización; vale mientras el valor siga saliendo del mismo dato (InfoAuto o mercado).
  const sug = deInfo ? pInfo : rp ? rp.p : 0, m = state.r?.pct, pct = CAMBIA_PCT && m && m.de === (deInfo ? 'info' : 'mercado') && m.v !== sug ? m.v : null;
  const base = pct == null ? (deInfo ? porInfo : porMercado) : Math.round((deInfo ? ia : mercado) * (1 - pct / 100));
  const pul = Math.max(num($('pul').value), MIN_GASTO), pos = Math.max(num($('pos').value), MIN_GASTO);
  const calc = isFinite(base) ? Math.max(base - rep - pul - pos, 0) : NaN;
  const manual = num($('ptutu').value), of = isFinite(calc) && manual ? manual : calc;
  return { all, ok, anios, cut, mid, tercio, extremos, mercado, rp, dP, rep, pul, pos, ia, ri, rk, pInfo, porInfo, deInfo, porMercado, sug, pct, base, calc, manual, of };
}

// ===== pintar =====
// De dónde sale el valor de toma: el menor entre InfoAuto y el mercado, cada uno con su descuento.
const pc = v => String(v).replace('.', ',');
const deToma = c => c.pct != null ? `${c.deInfo ? 'InfoAuto' : 'Precio de mercado'} −${pc(c.pct)}%, cambiado a mano; el sugerido es ${c.sug}%` : c.deInfo ? `InfoAuto −${c.pInfo}%: ${c.ri.p}% por precio y ${c.rk.p}% por km` : `Precio de mercado −${c.rp.p}%`;
// El mismo renglón, con el % para escribir encima.
const pctEditable = c => `<span class="pct"><label for="pct">${c.deInfo ? 'InfoAuto' : 'Precio de mercado'} menos</label><input type="text" id="pct" inputmode="decimal" maxlength="5" autocomplete="off" value="${esc(state.r.pct?.txt != null && state.r.pct.de === (c.deInfo ? 'info' : 'mercado') ? state.r.pct.txt : pc(c.sug))}">%${c.pct != null ? `<button type="button" id="pct-v">Volver a ${c.sug}%</button>` : ''}</span>${c.pct == null ? (c.deInfo ? `Sugerido: ${c.ri.p}% por precio y ${c.rk.p}% por km` : 'Sugerido por precio') : ''}`;
function reglas(c) {
  const filas = (l, r) => l.map(x => `<tr${x === r ? ' class="hot"' : ''}><td>${x.t}</td><td class="num">−${x.p}%</td></tr>`).join('');
  $('rp').innerHTML = filas(PREC, c && (c.deInfo ? c.ri : c.rp)); $('rk').innerHTML = filas(PORKM, c?.ri && c.rk);
}
function render() {
  const foco = document.activeElement?.id === 'pct' ? $('pct').selectionStart : null;
  const r = state.r, q = state.q || {};
  $('c-pq').hidden = $('aj').hidden = $('s-traer').hidden = $('detalle').hidden = !r; tarjetaInfoauto(); links(); ayuda();
  if (!r) { reglas(null); $('s-inf').hidden = true; return; }
  const c = calcular();
  $('d-ia').hidden = num(r.infoauto?.valor) > 0;
  reglas(c);
  const titulo = `${q.auto || ''} ${q.anio || ''}`.trim();
  $('au').textContent = titulo;
  const ft = Filtros.texto(filtros());
  const hay = isFinite(c.of), resta = n => n ? '− ' + fmt(n) : '$ 0';
  const fila = (a, sub, b, k = '') => `<tr class="${k}"><td>${a}${sub ? `<span class="sub">${sub}</span>` : ''}</td><td class="num">${b}</td></tr>`;
  $('cuerpo').innerHTML = `
    ${hay ? `<div class="big num">${fmt(c.of)}</div><p class="sujeto">Precio sujeto a peritaje</p>` : `<p class="empty">${r.infoauto.buscando ? 'Buscando InfoAuto…' : 'Falta el precio de InfoAuto o los avisos de Mercado Libre para recomendar un precio.'}</p>`}
    ${isFinite(c.mercado) || r.infoauto.buscando ? '' : r.ml?.buscando ? `<div class="falta"><b>Buscando avisos en Mercado Libre…</b> Tarda cerca de un minuto. ${hay ? 'Por ahora el recomendado sale solo de InfoAuto.' : ''}</div>` : `<div class="falta"><b>Falta el precio de mercado.</b> ${r.ml ? esc(r.ml.error || 'Busqué solo y no encontré avisos suficientes.') + ' ' : ''} ${hay ? 'Por ahora el recomendado sale solo de InfoAuto.' : ''}<a class="go" id="l-falta" target="_blank" rel="noopener" href="${esc($('l-ml').href)}">${esc($('l-ml').textContent)}</a><span class="small">En esa página apretá Ctrl + A y Ctrl + C. Después volvé y tocá:</span><button class="gh" type="button" data-pegar>Pegar y calcular</button><textarea class="aca" id="aca" rows="1" aria-label="Pegar la página copiada" placeholder="O hacé clic acá y apretá Ctrl + V"></textarea><p class="paso" id="m-falta" role="status">${esc(r.aviso || '')}</p></div>`}
    <table><tbody>
      ${fila('Valor de InfoAuto', c.ia > 0 || r.infoauto.buscando ? '' : 'Falta: sin este dato el valor sale solo del mercado', c.ia > 0 ? fmt(c.ia) : 'Sin dato', 'toma')}
      ${fila('Precio de mercado (Mercado Libre)', isFinite(c.mercado) ? `Tercio más barato de ${c.ok.length} avisos ${c.anios.length > 1 ? `de ${c.anios[0]} a ${c.anios.at(-1)}` : `de ${c.anios[0]}`}, sin el más barato ni el más caro${ft ? '. Solo ' + esc(ft) : ''}${esc(notaDolar(c))}${c.ok.some(x => x.origen === 'auto') ? (c.ok.length < 8 ? '. <b>Son pocos avisos: confirmalo pegando la página de Mercado Libre</b>' : '. Buscados solos: puede haber avisos de semanas atrás') : ''}` : r.ml?.buscando ? 'Buscando avisos…' : c.ok.length ? `Avisos parecidos: ${c.ok.length}. Hacen falta ${MINIMO}` : 'Faltan los avisos', isFinite(c.mercado) ? fmt(c.mercado) : r.ml?.buscando ? '…' : 'Falta', 'toma')}
      ${hay ? fila('Valor de toma del mercado', CAMBIA_PCT ? pctEditable(c) : deToma(c), fmt(c.base), 'toma')
        + fila('Arreglos que vio el perito', '', resta(c.rep))
        + fila('Pulido, abrillantado y limpieza de interior', '', resta(c.pul))
        + fila('Posición venta', '08, firmas, verificación, gestor', resta(c.pos))
        + (c.manual ? fila('Precio cargado a mano', `El calculado era ${fmt(c.calc)}`, fmt(c.manual)) : '') : ''}
    </tbody></table>
    ${hay ? `<div class="act"><button class="go" id="sv-of" type="button">Guardar en AppSheet</button><button class="gh" id="sv" type="button">Guardar en histórico</button>${DESDE_PERITAJE && c.ia ? '<button class="go" id="cperi" type="button">Copiar para el peritaje</button>' : ''}</div>
    <div class="msg" id="m2"></div>` : ''}`;
  if (foco != null && $('pct')) { $('pct').focus(); $('pct').setSelectionRange(foco, foco); }

  // cómo se calculó
  const pq = [];
  if (isFinite(c.mercado)) {
    pq.push(`<b class="hl">Precio de mercado: ${esc(fmt(c.mercado))}.</b> De ${c.ok.length} avisos parecidos${ft ? ` (${esc(ft)})` : ''} saqué el más barato y el más caro, y promedié el tercio más barato: ${c.tercio.length} ${c.tercio.length > 1 ? 'autos' : 'auto'}, de ${esc(fmt(c.tercio[0].ars))} a ${esc(fmt(c.tercio[c.tercio.length - 1].ars))}.`);
    pq.push(`Precio de mercado menos ${c.rp.p}%: ${esc(fmt(c.porMercado))}.`);
  }
  if (c.ri) pq.push(`InfoAuto menos ${c.pInfo}% (${c.ri.p}% por precio y ${c.rk.p}% por km): ${esc(fmt(c.porInfo))}.`);
  if (isFinite(c.base)) pq.push(`<b class="hl">Valor de toma: ${esc(fmt(c.base))}.</b> ${c.pct != null ? `Con el ${pc(c.pct)}% que cargaste a mano, en lugar del ${c.sug}% sugerido.` : c.ri && isFinite(c.mercado) ? 'Es el menor de los dos.' : `Sale solo de ${c.ri ? 'InfoAuto, porque faltan avisos' : 'Mercado Libre, porque falta InfoAuto'}.`}`);
  if (isFinite(c.calc)) pq.push(`Menos arreglos y gastos (${esc(fmt(c.rep + c.pul + c.pos))}): <b class="hl">${esc(fmt(c.calc))}</b>.`);
  $('porque').innerHTML = pq.map(t => `<li>${t}</li>`).join('');

  // detalle
  const tIds = new Set(c.tercio.map(x => x.i)), xIds = new Set(c.extremos.map(x => x.i));
  const cuenta = {}; c.all.forEach(x => { const m = x.off ? (x.nota || 'destildada') : x.fuera; if (m) cuenta[m] = (cuenta[m] || 0) + 1; });
  const fueraTxt = Object.entries(cuenta).map(([k, v]) => `${v} por ${k}`).join(', ');
  $('calc').textContent = `De ${c.all.length} avisos quedaron ${c.ok.length} parecidos${fueraTxt ? ` (fuera: ${fueraTxt})` : ''}. ` + (c.mid.length
    ? `Saqué el más barato y el más caro; el tercio más barato de los ${c.mid.length} restantes son ${c.tercio.length}.`
    : `Hacen falta al menos ${MINIMO} para calcular el precio de mercado.`);
  const vis = c.all.filter(x => isFinite(x.ars) && x.ars > 0);
  if (vis.length) {
    const lo = Math.min(...vis.map(x => x.ars)), hi = Math.max(...vis.map(x => x.ars)), sp = (hi - lo) || 1, p = v => 3 + (v - lo) / sp * 94;
    const tl = c.tercio.length ? p(c.tercio[0].ars) : 0, tw = c.tercio.length ? p(c.tercio[c.tercio.length - 1].ars) - tl : 0;
    $('strip').innerHTML = `<div class="track"></div>`
      + (c.tercio.length ? `<div class="third" style="left:calc(${tl}% - 12px);width:calc(${tw}% + 24px)"></div>` : '')
      + vis.map(x => `<span class="dot ${tIds.has(x.i) ? 't' : (xIds.has(x.i) || x.fuera || x.off ? 'x' : '')}" style="left:${p(x.ars)}%" title="${esc(fmt(x.ars))}"></span>`).join('')
      + (isFinite(c.mercado) ? `<span class="mk" style="left:${p(c.mercado)}%"></span><span class="mkl" style="left:${Math.min(Math.max(p(c.mercado), 14), 86)}%">Mercado ${esc(fmt(c.mercado))}</span>` : '')
      + `<span class="ax" style="left:0">${esc(fmt(lo))}</span><span class="ax" style="right:0">${esc(fmt(hi))}</span>`;
  } else $('strip').innerHTML = '';
  $('tabla').innerHTML = c.all.map(x => {
    const u = safeUrl(x.url), tit = u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(x.titulo || 'Publicación')}</a>` : esc(x.titulo || 'Publicación');
    const tag = tIds.has(x.i) ? '<span class="tag t">tercio bajo</span>' : xIds.has(x.i) ? '<span class="tag">extremo</span>' : (x.off ? x.nota : x.fuera) ? `<span class="tag">${esc(x.off ? x.nota : x.fuera)}</span>` : '';
    const pr = !x.precio ? `<input type="text" inputmode="numeric" placeholder="precio" aria-label="Precio de este aviso" data-precio="${x.i}">` : esc(x.moneda === 'USD' ? `US$ ${Math.round(x.precio).toLocaleString('es-AR')}` : fmt(x.precio));
    return `<tr class="${x.off || x.fuera || xIds.has(x.i) ? 'out' : ''}"><td><input type="checkbox" aria-label="Usar esta publicación" data-i="${x.i}" ${x.off ? '' : 'checked'}></td><td>${tit}<br><span class="small">${esc(x.fuente || '')}</span> ${tag}</td><td class="num">${esc(x.anio || '—')}</td><td class="num">${x.km ? esc(kmf(x.km)) : `<input type="text" inputmode="numeric" placeholder="km" aria-label="Km de esta publicación" data-km="${x.i}">`}</td><td class="num">${pr}</td></tr>`;
  }).join('');
  $('dolar-f').textContent = r.dolar?.fuente ? `Dólar ${r.dolar.tipo || ''}: ${fmt(r.dolar.valor)}${r.dolar.fecha ? ` (${r.dolar.fecha})` : ''}.` : '';

  $('aviso-p').textContent = c.manual && isFinite(c.calc) ? (c.manual > c.calc ? `Ojo: es ${fmt(c.manual - c.calc)} más que lo calculado.` : `Es ${fmt(c.calc - c.manual)} menos que lo calculado.`) : '';
  informe(c, titulo, q);
  state.c = c;
}

// ===== informe para el cliente =====
const LEGAL = [
  'Precio sujeto a peritaje: se confirma después de revisar y probar el auto.',
  'El auto se entrega sin deuda de multas, municipalidad ni rentas. Si tiene, se cancela antes de la entrega.',
  'Precio de mercado: promedio de precios publicados de autos parecidos en año y kilómetros. No son precios de cierre.'
];
function datosInforme(c, titulo, q) {
  const filas = [['Valor de toma del mercado', fmt(c.base)]];
  if (c.rep) filas.push(['Arreglos detectados en el auto', '- ' + fmt(c.rep)]);
  filas.push(['Pulido, abrillantado y limpieza de interior', '- ' + fmt(c.pul)]);
  filas.push(['Posición venta: formulario 08, firmas, verificación policial y honorarios del gestor', '- ' + fmt(c.pos)]);
  const dif = c.of - c.calc;
  if (Math.round(dif)) filas.push([dif > 0 ? 'Mejora de Tutu' : 'Ajuste', (dif > 0 ? '+ ' : '- ') + fmt(Math.abs(dif))]);
  return {
    titulo, sub: [kmf(num(q.km)), $('dom').value.trim().toUpperCase() && 'Dominio ' + $('dom').value.trim().toUpperCase(), $('cli').value.trim(), new Date().toLocaleDateString('es-AR')].filter(Boolean).join(' · '),
    v3: [['InfoAuto', c.ia > 0 ? fmt(c.ia) : 'Sin dato'], ['Precio de mercado', isFinite(c.mercado) ? fmt(c.mercado) : 'Sin dato'], ['Valor de toma', fmt(c.base)]],
    filas, total: fmt(c.of)
  };
}
function informe(c, titulo, q) {
  const hay = isFinite(c.of);
  $('s-inf').hidden = !hay; state.inf = null;
  if (!hay) return;
  const d = state.inf = datosInforme(c, titulo, q);
  $('i-au').textContent = d.titulo; $('i-sub').textContent = d.sub;
  $('i-v3').innerHTML = d.v3.map(([a, b]) => `<div><span>${esc(a)}</span><b class="num">${esc(b)}</b></div>`).join('');
  $('i-tab').innerHTML = d.filas.map(([a, b]) => `<tr><td>${esc(a)}</td><td class="num">${esc(b)}</td></tr>`).join('') + `<tr class="tot"><td>Precio que ofrece Tutu</td><td class="num">${esc(d.total)}</td></tr>`;
  $('i-legal').innerHTML = LEGAL.map((t, i) => `<p>${i < 2 ? '<b>' + esc(t) + '</b>' : esc(t)}</p>`).join('');
}
async function logoData() {
  try {
    const b = await (await fetch('logo.png')).blob();
    return await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(b); });
  } catch (e) { return null; }
}
async function hacerPdf() {
  const d = state.inf, doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' }), L = 16, W = 178, D = L + W, logo = await logoData();
  const tx = (t, x, y, o = {}) => { doc.setFont('helvetica', o.b ? 'bold' : 'normal'); doc.setFontSize(o.s || 11); doc.setTextColor(...(o.c || [15, 27, 42])); const l = doc.splitTextToSize(t, o.w || W); doc.text(l, x, y, { align: o.a || 'left' }); return l.length * (o.s || 11) * 0.42; };
  doc.setFillColor(47, 87, 152); doc.rect(0, 0, 210, 30, 'F');
  if (logo) doc.addImage(logo, 'PNG', L, 7, 51, 16); else tx('TUTU AUTOMOTORES', L, 18, { b: 1, s: 16, c: [255, 255, 255] });
  tx('Informe de toma de usado', D, 18, { b: 1, s: 13, c: [255, 255, 255], a: 'right' });
  let y = 44; y += tx(d.titulo, L, y, { b: 1, s: 18 }) + 2; y += tx(d.sub, L, y, { s: 11, c: [75, 93, 114] }) + 6;
  d.v3.forEach(([a, b], i) => { const x = L + i * 60.5; doc.setFillColor(238, 243, 248); doc.roundedRect(x, y, 57, 22, 3, 3, 'F'); tx(a, x + 4, y + 8, { s: 10, c: [75, 93, 114] }); tx(b, x + 4, y + 17, { b: 1, s: 14 }); });
  y += 36;
  d.filas.forEach(([a, b]) => { const h = tx(a, L, y, { w: 125 }); tx(b, D, y, { a: 'right' }); y += h + 2; doc.setDrawColor(225, 231, 238); doc.line(L, y, D, y); y += 7; });
  doc.setFillColor(15, 27, 42); doc.roundedRect(L, y - 2, W, 18, 3, 3, 'F');
  tx('Precio que ofrece Tutu', L + 6, y + 9, { b: 1, s: 13, c: [255, 255, 255] }); tx(d.total, D - 6, y + 9.5, { b: 1, s: 18, c: [255, 255, 255], a: 'right' });
  y += 28; LEGAL.forEach((t, i) => { y += tx(t, L, y, { s: i < 2 ? 11 : 9.5, b: i < 2, c: i < 2 ? [107, 58, 0] : [75, 93, 114] }) + 3; });
  return doc.output('blob');
}

// ===== links y pegado =====
const norm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const mismoAuto = () => !!state.q && state.q.auto === $('auto').value.trim() && state.q.anio === Math.round(num($('anio').value));
// Se busca el mismo año en todo el país, con todos los filtros. Si lo que se pegó no alcanza, el botón pasa a buscar también el año
// anterior y el siguiente, y después saca los filtros de puertas y tracción, que muchos no cargan. El de caja queda siempre.
const claveF = f => [f.caja, f.trac, f.puertas].join('|');
const ultimo = f => f.trac || f.puertas ? 2 : 1;
function paso() { const p = state.r?.paso, f = filtros(); return mismoAuto() && p?.de === claveF(f) ? Math.min(p.n, ultimo(f)) : 0; }
function links() {
  const a = $('l-ml'), auto = $('auto').value.trim(), anio = num($('anio').value), km = num($('km').value), n = paso(), mas = n ? 1 : 0, f = filtros(), t = Filtros.texto(f);
  const ok = auto && anio > 1979 && km > 0, hay = state.r ? calcular().ok.length : 0;
  $('h-ml').textContent = hay >= MINIMO ? `Mercado Libre: ${hay} avisos ${state.r.comparables.some(x => x.origen === 'auto') ? 'encontrados. Para el precio de hoy, pegá la página' : 'cargados'}` : 'Pegar un link o la página a mano';
  $('f-txt').textContent = t ? ` (${t})` : '';
  a.classList.toggle('off', !ok); if (!ok) return a.removeAttribute('href');
  const suyo = mismoAuto() && !mas && safeUrl(state.r?.link);
  a.textContent = suyo ? 'Abrir tu link de Mercado Libre' : mas ? `Abrir Mercado Libre (${anio - 1} a ${anio + 1})` : `Abrir Mercado Libre (${anio})`;
  a.href = suyo || Filtros.direccion({ auto, anio, km, tol: TOL_KM, mas, f, ancho: n === 2 });
}
const entero = t => Number(String(t).replace(/\D/g, '')) || 0;
function leerML(L) {
  const out = []; let ini = 0;
  L.forEach((l, i) => {
    const m = l.match(/^(?:((?:19|20)\d\d)\s*[|·-]?\s*)?([\d.]+)\s*km$/i); if (!m) return;
    const anio = m[1] || (/^(19|20)\d\d$/.test(L[i - 1] || '') ? L[i - 1] : ''); if (!anio) return;
    const blo = L.slice(Math.max(ini, i - 12), i); ini = i + 1;
    let k = -1, precio = 0, usd = false;
    for (let j = blo.length - 1; j >= 0; j--) {   // de abajo hacia arriba: el precio queda último, el anticipo se saltea
      const p = blo[j].match(/^(US\$|U\$S|\$)\s*([\d.]*)$/i); if (!p) continue;
      if (/anticipo/i.test(blo[j - 1] || '')) continue;
      precio = entero(p[2] || blo[j + 1]); usd = /u/i.test(p[1]); k = j; break;
    }
    if (k < 1 || !precio) return;
    const antes = blo.slice(0, k).filter(x => /[a-z]/i.test(x));
    const titulo = [...antes].reverse().find(x => new RegExp('\\b' + anio + '\\b').test(x)) || antes[antes.length - 1] || '';
    if (titulo) out.push({ titulo, anio: +anio, km: entero(m[2]), precio, moneda: usd ? 'USD' : 'ARS', fuente: 'Mercado Libre' + (L[i + 1] ? ', ' + L[i + 1] : '') });
  });
  return out;
}
// Lo que pasó al pegar se dice en los tres lugares donde se puede estar mirando.
function decir(t, err) {
  $('m-pega').textContent = t; $('m-pega').className = 'msg' + (err ? ' err' : ''); msg(t, err);
  if (state.r) { state.r.aviso = t; save(); } if ($('m-falta')) $('m-falta').textContent = t;
}
// Mercado Libre no deja que el sistema lea sus páginas: de un link se aprovecha lo que dice la dirección.
function pegarLink(u) {
  const di = decir;
  let url; try { url = new URL(u); } catch (e) { url = null; }
  if (!url || url.protocol !== 'https:' || !/(^|\.)mercadolibre\.com(\.ar)?$/.test(url.hostname)) return di('Ese link no es de Mercado Libre.', true);
  if (!state.r || !mismoAuto()) return di('Primero completá el auto, el año y los km, y tocá «Cotizar».', true);
  const aviso = url.pathname.match(/\/MLA-?(\d+)-(.+?)(?:-?_JM)?$/i);
  if (!aviso) {
    state.r.link = url.href; render(); save();
    return di('Listo: el botón ahora abre tu link. Mercado Libre no deja que el sistema lo lea solo, así que abrilo, copiá la página y pegala acá.');
  }
  const id = aviso[1];
  if (state.r.comparables.some(c => c.aviso === id)) return di('Ese aviso ya está en la lista.', true);
  const t = aviso[2].replace(/-/g, ' ').trim(), a = t.match(/\b(19[89]\d|20[0-3]\d)\b/);
  state.r.comparables.push({ titulo: t.replace(/^./, x => x.toUpperCase()), anio: a ? +a[0] : state.q.anio, km: 0, precio: 0, moneda: 'ARS', fuente: 'Mercado Libre', url: url.origin + url.pathname, origen: 'link', aviso: id });
  $('det').open = true; render(); save();
  di('Sumé ese aviso. Mercado Libre no deja leer el precio desde el link: completá los km y el precio en la lista de avisos, más abajo.');
}
// Destilda los avisos que no nombran las palabras de lo escrito o de la versión de InfoAuto (SRV, XLS…). Una palabra que casi ningún
// aviso usa no sirve para comparar: se avisa. Lo que la persona tildó o destildó a mano no se toca.
function otraVersion() {
  const l = state.r.comparables.filter(c => c.origen === 'pegada' || c.origen === 'auto'), tiene = (c, p) => norm(c.titulo).split(/[^a-z0-9.]+/).includes(p);
  const pal = Filtros.sacar(state.q.auto).split(/[^a-z0-9.]+/).filter(Boolean), comun = p => l.filter(c => tiene(c, p)).length >= Math.max(1, l.length * 0.1);
  const usa = [...new Set([...pal, ...Filtros.palabras(version())])].filter(comun);
  l.forEach(c => { if (c.mano) return; c.off = !usa.every(p => tiene(c, p) || (c.origen === 'auto' && /^\d\.\d$/.test(p))); c.nota = c.off ? 'otra versión' : ''; });
  return pal.filter(p => !usa.includes(p));
}
// links: [[texto, dirección]] de la página, para que cada aviso de la lista abra el original.
function pegar(texto, links) {
  const di = decir;
  const auto = $('auto').value.trim(), anio = Math.round(num($('anio').value)), km = num($('km').value);
  if (!auto || !anio || !km) return di('Primero completá el auto, el año y los km de arriba.', true);
  const L = texto.replace(/[\u200b-\u200f\ufeff]/g, '').replace(/\u00a0/g, ' ').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  if (L.length === 1 && /^https?:\/\/\S+$/i.test(L[0])) return pegarLink(L[0]);
  const nue = leerML(L);
  if (!nue.length) return di('No encontré avisos en esa página. Tiene que ser la lista de resultados de la búsqueda, no un solo aviso.', true);
  if (links?.length) {
    const mapa = {};
    links.forEach(([t, h]) => { const k = norm(String(t)).trim(); if (k && /^https:/.test(h)) (mapa[k] ||= []).push(h); });
    nue.forEach(c => { c.url = mapa[norm(c.titulo)]?.shift() || ''; });
  }
  const prop = Filtros.propia(links), pag = { ...(prop ? Filtros.deDireccion(prop) : Filtros.deAbierta(state.r?.abierta || $('l-ml').href, L)), ...Filtros.dePagina(L) };
  if (!state.q || state.q.auto !== auto || state.q.anio !== anio) { if (state.q) autoNuevo(); state = { r: null, q: null }; }
  state.q = { auto, anio, km };
  state.r ||= vacio();
  const todas = state.r.comparables, clave = c => [norm(c.titulo), c.anio, c.km, c.precio, c.moneda, norm(c.fuente)].join('|'), vistas = new Map(todas.map(c => [clave(c), c]));
  let n = 0, rep = 0;
  nue.forEach(c => {
    const ya = vistas.get(clave(c)); if (ya) { ya.pag = { ...ya.pag, ...pag }; rep++; return; }
    c.pag = pag; vistas.set(clave(c), c); n++;
    c.origen = 'pegada'; todas.push(c);
  });
  // Lo pegado es de hoy: si alcanza, reemplaza a lo que se buscó solo.
  delete state.r.ml;
  otraVersion(); const deAuto = todas.filter(x => x.origen === 'auto');
  if (deAuto.length) { state.r.comparables = todas.filter(x => x.origen !== 'auto'); if (calcular().ok.length < MINIMO) state.r.comparables = todas; }
  const raras = otraVersion(), otra = state.r.comparables.filter(x => x.off && x.nota === 'otra versión').length, c = calcular(), f = filtros(), antes = paso(), faltan = c.ok.length < MINIMO;
  if (faltan) state.r.paso = { de: claveF(f), n: Math.min(antes + 1, ultimo(f)) };
  const fuera = {}; c.all.forEach(x => { if (!x.off && x.fuera) fuera[x.fuera] = (fuera[x.fuera] || 0) + 1; });
  render(); save();
  if (!state.r.infoauto.valor && !state.r.infoauto.visto) completar();
  di([`Avisos de Mercado Libre cargados: ${n}. Sirven ${c.ok.length}.`, Object.keys(fuera).length ? `No cuentan: ${Object.entries(fuera).map(([k, v]) => `${v} por ${k}`).join(', ')}.` : '', rep ? `Repetidos que no sumé: ${rep}.` : '', otra ? `Destildados por ser de otra versión: ${otra}.` : '',
    raras.length ? `Casi ningún aviso dice «${raras.join(' ')}»: revisá en la tabla que sean de esa versión.` : '', !faltan ? '' : antes < ultimo(f) ? 'Son pocos: tocá de nuevo el botón verde, que ahora busca más amplio, y copiá esa página también.' : 'Ya se buscó lo más amplio posible y no alcanza: por ahora vale InfoAuto, o sumá a mano los avisos que conozcas.', state.r.comparables.some(c => c.moneda === 'USD') && !num($('dolar').value) ? 'Hay avisos en dólares: cargá el dólar en «Cambiar un gasto o el precio» para que cuenten.' : ''].filter(Boolean).join(' '));
}

function pintarHist() {
  $('hi').innerHTML = hist.length ? hist.map((h, i) => `<li><div><b>${esc(h.auto)}</b><div class="d">${esc(h.f)} · ${esc(Number(h.km).toLocaleString('es-AR'))} km · ${[h.pi > 0 && 'InfoAuto ' + esc(fmt(h.pi)), h.pm > 0 && 'mercado ' + esc(fmt(h.pm))].filter(Boolean).join(' · ')}</div></div>
    <div style="display:flex;gap:8px;align-items:center"><b class="num">${esc(fmt(h.of))}</b><button data-h="${i}" type="button">Borrar</button></div></li>`).join('')
    : '<li class="d">Todavía no guardaste cotizaciones.</li>';
}

// ===== InfoAuto y dólar: los trae el servidor =====
const vacio = () => ({ comparables: [], dolar: {}, infoauto: {}, ayuda: {} });
const autoNuevo = () => { $('rep').value = '0'; ['infoauto', 'ptutu', 'cli', 'dom', 'f-caja', 'f-trac'].forEach(id => $(id).value = ''); };
try { localStorage.removeItem('cot-token'); } catch (e) {} // la clave de antes: ahora se entra con el mail
const PRM = new URLSearchParams(location.search);
let DESDE_PERITAJE = PRM.get('desde') === 'peritaje';
async function api(url, opts = {}) {
  try {
    const r = await fetch(url, { ...opts, headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) } });
    const j = await r.json();
    if (j.necesitaToken) { location.href = '/entrar?ir=' + encodeURIComponent(location.pathname + location.search); return { error: 'Entrá con tu mail.' }; }
    if (!j.ok) return { error: j.error || 'Error del servidor', status: r.status };
    return j;
  } catch (e) { return { error: 'No hay conexión con el servidor' }; }
}
async function verEstado() {
  const r = await api('/api/estado'), ok = !r.error && r.conectado;
  $('est').textContent = ok ? 'InfoAuto: conectado' : 'InfoAuto: sin conexión'; $('est').title = r.error || '';
  $('est').style.background = ok ? 'rgba(130,183,53,.35)' : 'rgba(226,87,76,.45)';
}
// Una versión que nadie consultó en el mes gasta 1 consulta de Nexo: se pide solo si la persona lo confirma (gastar).
async function pedirInfoauto({ auto, anio, km, codia, gastar }) {
  const cotizar = b => api('/api/cotizar', { method: 'POST', body: JSON.stringify({ anio, km, gastarConsulta: !!gastar, ...b }) });
  let r;
  if (codia) r = await cotizar({ codia });
  else {
    // Si no lo encuentra como está escrito, prueba sacando la última palabra, hasta dejar marca y modelo.
    const p = auto.split(/\s+/).filter(x => x !== String(anio));
    for (let n = p.length, i = 0; i < 4 && n >= Math.min(2, p.length); n--, i++) { r = await cotizar({ q: `${p.slice(0, n).join(' ')} ${anio}` }); if (r.status !== 404) break; }
    if (r.status === 404) r.error = 'No encontré ese auto en InfoAuto. Escribilo como en la guía (ej.: Peugeot 208 Allure 1.6) o cargá el precio a mano.';
  }
  if (r.error) throw new Error(r.error);
  const versiones = [r.version, ...(r.alternativas || [])].filter(Boolean).map(v => ({ codia: String(v.codia), nombre: v.nombre, desde: v.desde, hasta: v.hasta }));
  const base = { codia: String(r.codia), versiones };
  if (r.necesitaConsulta) return { ...base, consulta: true };
  if (r.necesitaAnio) return { ...base, aviso: r.mensaje };
  return { ...base, valor: r.cotizacion.precioInfoauto };
}
// Mientras llega la respuesta la persona puede haber pasado a otro auto: lo que llega se guarda en el auto que lo pidió.
async function traerInfoauto(extra = {}) {
  const { r, q } = state, antes = r.infoauto;
  r.infoauto = { visto: true, buscando: true, versiones: antes.versiones || [], codia: extra.codia || '' }; render();
  try {
    const j = await pedirInfoauto({ ...q, ...extra }), todas = new Map([...(antes.versiones || []), ...j.versiones].map(v => [v.codia, v]));
    r.infoauto = { ...j, versiones: [...todas.values()], visto: true };
  } catch (e) { r.infoauto = { visto: true, versiones: antes.versiones || [], error: e.message }; }
  if (state.r === r) { if (r.comparables.length) otraVersion(); if (r.infoauto.valor) $('infoauto').value = ''; render(); save(); traerMercado(); if (!r.infoauto.consulta) traerAyuda(); }
}
// Los avisos los busca sola la IA en internet, como en Ruthina (mercado.js, en el panel). Tardan cerca de un minuto: llegan después de InfoAuto.
async function traerMercado(otraVez) {
  const { r, q } = state, i = r.infoauto, nombre = (i.versiones || []).find(v => v.codia === i.codia)?.nombre || '', detalle = Filtros.texto(filtros());
  const clave = [q.auto, nombre, detalle, q.anio, q.km].join('|');
  if (!otraVez && r.ml?.clave === clave && !r.ml.error) return;
  r.comparables = r.comparables.filter(c => c.origen !== 'auto'); delete r.ml;
  if (calcular().ok.length >= MINIMO) { render(); return save(); }
  const pedido = r.ml = { clave, buscando: true }; render(); save();
  const j = await api('/api/mercado', { method: 'POST', body: JSON.stringify({ ...q, version: nombre, detalle }) });
  if (r.ml !== pedido) return;
  r.ml = { clave, error: j.error && j.error.replace(/\.?$/, '.'), fecha: j.fecha };
  (j.avisos || []).forEach(a => r.comparables.push({ titulo: a.titulo, anio: a.anio, km: a.km, precio: a.precio, moneda: a.moneda, fuente: 'Mercado Libre' + (a.lugar ? ', ' + a.lugar : ''), url: '', origen: 'auto', pag: { ...(a.caja && { caja: a.caja }), ...(a.trac && { trac: a.trac }) } }));
  if (state.r !== r) return;
  otraVersion(); render(); save();
  const n = calcular().ok.length;
  msg(n >= MINIMO ? `Listo: ${n} avisos parecidos en Mercado Libre.` : r.ml.error || 'No encontré avisos suficientes. Pegá la página de Mercado Libre.', !!r.ml.error);
}
// Recall, fallas conocidas, mantenimiento y argumentos: los arma la IA buscando en internet. Tarda, así que llega después del precio.
// Se piden para la versión exacta de InfoAuto (motor y caja), así que esperan a que esté elegida.
async function traerAyuda(otraVez) {
  const { r, q } = state, i = r.infoauto, auto = (i.versiones || []).find(v => v.codia === i.codia)?.nombre || q.auto;
  if (!otraVez && r.ayuda?.auto === auto && !r.ayuda.error) return;
  const pedido = r.ayuda = { auto, buscando: true }; render();
  const j = await api('/api/consejos', { method: 'POST', body: JSON.stringify({ ...q, auto }) });
  if (r.ayuda !== pedido) return;
  r.ayuda = j.error ? { auto, error: j.error } : { ...j, auto };
  if (state.r === r) { render(); save(); }
}
function ayuda() {
  const a = state.r?.ayuda || {}, elegir = !a.auto && state.r?.infoauto.consulta, hay = elegir || a.buscando || a.error || a.recalls; $('s-ayuda').hidden = !hay; if (!hay) return;
  const li = l => `<ul>${l.map(t => `<li>${t}</li>`).join('')}</ul>`, bloque = (t, l, k = '') => l?.length ? `<div class="${k}"><h3>${t}</h3>${li(l)}</div>` : '';
  $('ayuda').innerHTML = elegir ? '<p class="empty">Elegí la versión en InfoAuto y busco recall, fallas conocidas y qué revisar.</p><button class="gh" type="button" id="ay-otra">Buscar para esta versión</button>'
    : a.buscando ? '<p class="empty">Buscando recall, fallas conocidas y qué revisar. Tarda cerca de un minuto; el precio ya lo podés usar.</p>'
    : a.error ? `<p class="empty">${esc(a.error)}</p><button class="gh" type="button" id="ay-otra">Buscar de nuevo</button>`
    : `<div class="cols">${bloque('Recall', a.recalls.length ? a.recalls.map(x => `${esc(x.texto)} <a href="${esc(safeUrl(x.url))}" target="_blank" rel="noopener">Ver fuente</a>`)
        : [a.web ? 'No encontré un recall publicado en Argentina para este auto.' : 'No pude buscar recalls en internet.'], 'recall')}
      ${bloque('Fallas conocidas', (a.fallas || []).map(esc))}${bloque('Mantenimiento con estos km', (a.mantenimiento || []).map(esc))}${bloque('Qué mirar en la prueba', (a.prueba || []).map(esc))}${bloque('Para negociar con el cliente', (a.negociar || []).map(esc))}</div>
      <p class="small">El recall se confirma con el número de chasis en un concesionario oficial. Lo demás es una guía armada con IA: vale lo que diga el peritaje.</p>`;
}
async function completar() {
  const { r } = state;
  api('/api/dolar').then(d => {
    if (d.error || state.r !== r) return;
    const blue = r.dolar?.tipo === 'blue' && num($('dolar').value) === Math.round(r.dolar.valor);
    r.dolar = d; if (blue || !num($('dolar').value)) $('dolar').value = Math.round(d.valor).toLocaleString('es-AR');
    render(); save();
  });
  await traerInfoauto();
}
function tarjetaInfoauto() {
  const i = state.r?.infoauto || {}, c = $('c-ia'); c.hidden = !i.visto; if (!i.visto) return;
  const actual = (i.versiones || []).find(v => v.codia === i.codia), otras = (i.versiones || []).filter(v => v.codia !== i.codia);
  const nombre = actual ? `<b>${esc(actual.nombre)}</b>` : '', f = filtros();
  const ojo = f.choque ? `<p class="ojo">Escribiste ${esc(f.choque[0])} y esta versión es ${esc(f.choque[1])}. Elegí la correcta.</p>` : '';
  c.innerHTML = `<h2>Versión en InfoAuto</h2>` + (i.buscando ? '<p>Buscando el precio…</p>'
    : i.valor ? `<p>${nombre} ${esc(state.q.anio)}: <b class="hl num">${esc(fmt(i.valor))}</b></p>`
    : i.consulta ? `<p>${nombre}</p><p class="small">Esta versión todavía no se consultó este mes. Ver el precio gasta 1 consulta.</p><button class="go" type="button" data-gastar="${esc(i.codia)}">Ver el precio (1 consulta)</button>`
    : `<p>${nombre} ${esc(i.aviso || i.error || '')}</p>`)
    + (i.buscando ? '' : ojo) + (otras.length && !i.buscando ? `<p class="small" style="margin-bottom:6px">¿Es otra versión?</p><div class="chips">${otras.map(v => `<button class="gh" type="button" data-codia="${esc(v.codia)}">${esc(v.nombre)}${v.desde ? ` <span class="small">${esc(v.desde)} a ${esc(v.hasta)}</span>` : ''}</button>`).join('')}</div>` : '');
}
async function cotizar(e) {
  e.preventDefault();
  if (busy) return;
  const auto = $('auto').value.trim(), km = num($('km').value), anio = Math.round(num($('anio').value));
  if (!auto || !anio || anio < 1980) return msg('Completá marca, modelo y versión, y el año.', true);
  if (!km) return msg('Cargá los kilómetros.', true);
  const mismo = state.r && state.q?.auto === auto && state.q?.anio === anio;
  $('m-pega').textContent = '';
  if (!mismo) { if (state.q) autoNuevo(); state = { r: vacio(), q: null }; }
  else if (state.q.km !== km) delete state.r.pct;
  state.q = { auto, anio, km };
  busy = true; $('go').disabled = true; msg('Buscando el precio de InfoAuto…');
  try { if (mismo && state.r.infoauto.valor) { render(); traerMercado(); } else await completar(); }
  finally { busy = null; $('go').disabled = false; render(); save(); }
  if (llegada) { const l = llegada; llegada = null; return pegar(l.t, l.a); }
  const n = calcular().ok.length;
  msg(n >= MINIMO ? `Listo: ${n} avisos parecidos.` : state.r.ml?.buscando ? 'Buscando avisos en Mercado Libre…' : 'Falta el precio de mercado.');
}

// ===== eventos =====
$('f').addEventListener('submit', cotizar);
$('c-ia').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.codia) { $('f-caja').value = $('f-trac').value = ''; delete state.r.pct; }
  $('m-pega').textContent = '';
  traerInfoauto(b.dataset.gastar ? { codia: b.dataset.gastar, gastar: true } : { codia: b.dataset.codia });
});
document.addEventListener('input', e => {
  if (e.target.id === 'pct') {
    const t = e.target.value.replace(/[^\d.,]/g, '').replace('.', ','), v = t === '' ? NaN : Number(t.replace(',', '.'));
    state.r.pct = { txt: t, v: v >= 0 && v <= 90 ? v : state.c.sug, de: state.c.deInfo ? 'info' : 'mercado' };
    render(); return save();
  }
  if (['km', 'a-km', 'a-precio', 'rep', 'dolar', 'infoauto', 'pul', 'pos', 'ptutu'].includes(e.target.id)) { const v = Number(e.target.value.replace(/\D/g, '')); e.target.value = v ? v.toLocaleString('es-AR') : ''; }
  if (['rep', 'dolar', 'infoauto', 'pul', 'pos', 'ptutu', 'cli', 'dom', 'f-caja', 'f-trac'].includes(e.target.id)) render(); else links();
  if (/^f-(caja|trac)$/.test(e.target.id) && state.r && !state.r.infoauto.buscando) traerMercado();
  save();
});
// Al salir del %, si quedó vacío o fuera de 0 a 90, vuelve a verse el que se está usando.
document.addEventListener('focusout', e => {
  if (e.target.id !== 'pct' || !e.target.isConnected || !state.c) return;
  if (state.c.pct == null) delete state.r.pct;
  e.target.value = pc(state.c.pct ?? state.c.sug); save();
});
document.addEventListener('change', e => {
  const i = e.target.dataset?.i;
  if (i != null) { const c = state.r.comparables[+i]; c.off = !e.target.checked; c.nota = ''; c.mano = true; render(); save(); }
  const k = e.target.dataset?.km;
  if (k != null && entero(e.target.value)) { state.r.comparables[+k].km = entero(e.target.value); render(); save(); }
  const p = e.target.dataset?.precio;
  if (p != null && entero(e.target.value)) { state.r.comparables[+p].precio = entero(e.target.value); render(); save(); }
});
$('ayuda').addEventListener('click', e => { if (e.target.id === 'ay-otra') traerAyuda(true); });
$('a-add').addEventListener('click', () => {
  const precio = num($('a-precio').value), anio = Math.round(num($('a-anio').value)), km = Math.round(num($('a-km').value));
  const auto = $('auto').value.trim(), qa = Math.round(num($('anio').value)), qk = num($('km').value);
  if (!precio || !anio || !km) { $('m-add').textContent = 'Completá año, km y precio.'; return; }
  if (!state.r && (!auto || !qa || !qk)) { $('m-add').textContent = 'Primero completá arriba el auto, el año y los km.'; return; }
  $('m-add').textContent = '';
  if (!state.r) state = { r: vacio(), q: { auto, anio: qa, km: qk } };
  state.r.comparables.push({ titulo: 'Agregada a mano', fuente: 'Carga manual', url: '', anio, km, precio, moneda: 'ARS', origen: 'mano' });
  ['a-anio', 'a-km', 'a-precio'].forEach(id => $(id).value = '');
  render(); save();
});
const fallo = x => { console.error(x); decir('Se copió, pero no pude leer los avisos. Recargá esta página (F5) y probá de nuevo; si sigue, avisale a Adrian.', true); };
const linksDe = html => html ? [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('a[href]')].map(a => [a.textContent, a.getAttribute('href')]) : null;
// Ctrl + V sirve en el cuadro y en cualquier parte de la página que no sea otro campo.
document.addEventListener('paste', e => {
  if (!['pega', 'aca'].includes(e.target.id) && e.target.closest?.('input, textarea, select')) return;
  const t = e.clipboardData?.getData('text/plain') || ''; if (!t.trim()) return;
  e.preventDefault(); $('pega').value = '';
  try { pegar(t, linksDe(e.clipboardData.getData('text/html'))); } catch (x) { fallo(x); }
});
$('pega').addEventListener('change', () => { const t = $('pega').value; if (t.trim()) { pegar(t); $('pega').value = ''; } });
$('wa').addEventListener('click', async () => {
  const d = state.inf; if (!d) return;
  const t = ['*TUTU AUTOMOTORES*', '*Informe de toma*', d.titulo, d.sub, '', ...d.v3.map(([a, b]) => `${a}: ${b}`), '', ...d.filas.slice(1).map(([a, b]) => `${a}: ${b}`), '', `*Precio que ofrece Tutu: ${d.total}*`, '', ...LEGAL].join('\n');
  try { await navigator.clipboard.writeText(t); $('m-inf').textContent = 'Informe copiado. Pegalo en WhatsApp.'; } catch (e) { $('m-inf').textContent = 'No se pudo copiar.'; }
});
// Copia en Drive (RESPALDO APPSHEET). Va aparte: si falla, el PDF se baja igual.
function respaldar(inf, blob) {
  const f = new FileReader(), dominio = $('dom').value;
  f.onload = () => api('/api/informe', { method: 'POST', body: JSON.stringify({ dominio, auto: inf.titulo, version: JSON.stringify(inf), dataB64: f.result.split(',')[1] }) }).then(r => { if (r && r.error) throw new Error(r.error); }).catch(e => console.error('respaldo', e));
  f.readAsDataURL(blob);
}
$('pdf').addEventListener('click', async () => {
  if (!state.inf) return;
  try {
    const a = document.createElement('a');
    a.download = ('Informe de toma ' + state.inf.titulo).replace(/[^\p{L}\p{N} .-]/gu, '') + '.pdf';
    const blob = await hacerPdf(), inf = state.inf;
    a.href = URL.createObjectURL(blob); a.click(); respaldar(inf, blob); setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
    $('m-inf').textContent = 'PDF listo.';
  } catch (e) { $('m-inf').textContent = 'No se descargó el PDF. Podés usar «Copiar para WhatsApp».'; }
});
function guardarHist() {
  const c = state.c, d = new Date(), x = { auto: $('au').textContent, km: num(state.q?.km), pm: c.mercado, pi: c.ia, of: c.of }, u = hist[0];
  if (u && u.auto === x.auto && u.km === x.km && u.of === x.of) return; // la misma cotización no va dos veces
  hist.unshift({ ...x, f: d.toLocaleDateString('es-AR') + ' ' + d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) });
  hist = hist.slice(0, 100); st.set('cot-hist', hist); pintarHist();
}
$('cuerpo').addEventListener('click', async e => {
  if (e.target.id === 'pct-v') { delete state.r.pct; render(); save(); return; }
  if (e.target.id === 'sv' && state.c && isFinite(state.c.of)) { guardarHist(); $('m2').textContent = 'Guardado en el histórico de esta página.'; }
  if (e.target.id === 'sv-of' && state.c && isFinite(state.c.of)) {
    const b = e.target, c = state.c, q = state.q; if (b.disabled) return;
    const aviso = t => { if ($('m2')) $('m2').textContent = t; };
    b.disabled = true; aviso('Guardando…'); guardarHist();
    try {
      const r = await api('/api/oferta', { method: 'POST', body: JSON.stringify({ auto: q.auto, anio: q.anio, km: num(q.km), oferta: c.of, infoauto: c.ia || null, mercado: isFinite(c.mercado) ? c.mercado : null,
        toma: c.manual ? null : c.base, pct: c.manual ? null : c.pct ?? c.sug, aMano: c.pct != null, gastos: c.manual ? null : c.rep + c.pul + c.pos, dominio: $('dom').value, cliente: $('cli').value }) });
      if (r.error) throw new Error(r.error);
      const sin = /^SIN PATENTE/.test(r.clave) ? ' Quedó sin patente: si la tenés, cargala abajo en Dominio y tocá de nuevo.' : '';
      aviso((r.repetida ? 'Esta oferta ya estaba guardada en AppSheet.' : r.completada ? 'Oferta completada en AppSheet.' : 'Guardada en AppSheet como OFERTA ENVIADA.') + sin);
    } catch (x) { aviso(`Quedó en el histórico de esta página, pero no en AppSheet: ${x.message}`); }
    b.disabled = false;
  }
  if (e.target.id === 'cperi') {
    // Peritajes lee este texto: necesita estas líneas tal cual (Cotización Tutu, versión, Kilometraje, Precio InfoAuto, OFERTA DE TOMA).
    const i = state.r.infoauto, v = (i.versiones || []).find(x => x.codia === i.codia), c = state.c;
    const t = `Cotización Tutu Automotores\n${v ? v.nombre : state.q.auto} ${state.q.anio}\nKilometraje: ${Math.round(state.q.km).toLocaleString('es-AR')} km\nPrecio InfoAuto: ${fmt(c.ia)}${isFinite(c.mercado) ? `\nPrecio de mercado: ${fmt(c.mercado)}` : ''}\nOFERTA DE TOMA: ${fmt(c.of)}`;
    try { await navigator.clipboard.writeText(t); $('m2').textContent = 'Copiado. Volvé a Peritajes y pegalo en «Pegá el resumen del cotizador».'; }
    catch (err) { $('m2').textContent = 'No se pudo copiar.'; }
  }
});
$('hi').addEventListener('click', e => { const b = e.target.closest('button[data-h]'); if (!b) return; hist.splice(+b.dataset.h, 1); st.set('cot-hist', hist); pintarHist(); });

// ===== guardar y recuperar =====
// Al abrir, la pantalla arranca vacía. Solo si el navegador recarga esta misma pestaña (el celular lo hace al volver de
// Mercado Libre) se recupera lo que se estaba cotizando, hasta 30 minutos después.
const BORRADOR = 'tutu-cot-borrador';
function borrador() {
  try {
    localStorage.removeItem('tutu-cot-estado');   // versión anterior: quedaba el último auto cargado
    const d = JSON.parse(sessionStorage.getItem(BORRADOR)), nav = performance.getEntriesByType('navigation')[0]?.type;
    if (d && Date.now() - d.t < 18e5 && (nav === 'reload' || nav === 'back_forward' || document.wasDiscarded)) return d;
    sessionStorage.removeItem(BORRADOR);
  } catch (e) {}
  return {};
}
const snap = () => ({ f: Object.fromEntries(FIELDS.map(id => [id, $(id).value])), s: { r: state.r, q: state.q } });
function save() { try { sessionStorage.setItem(BORRADOR, JSON.stringify({ ...snap(), t: Date.now() })); } catch (e) {} }
function start() {
  const d = borrador();
  if (d?.f) FIELDS.forEach(id => { if (id in d.f && $(id)) { const e = $(id), v = e.value; e.value = d.f[id]; if (e.tagName === 'SELECT' && !e.value) e.value = v; } });
  if (d?.s?.r) state = { r: { ...vacio(), ...d.s.r }, q: d.s.q };
  if (state.r?.infoauto.buscando) state.r.infoauto = {};
  if (state.r?.ayuda?.buscando) traerAyuda(true);
  if (state.r?.ml?.buscando) traerMercado(true);
  render(); pintarHist();
}

// ===== avisos que llegan en la dirección =====
// El favorito «Traer a TUTU» ya no se ofrece: confundía a los vendedores. Quien lo haya puesto lo puede seguir usando:
// vuelve con la página de Mercado Libre después del #, que no viaja al servidor.
const VIAJE = 'tutu-ml-auto', LLEGO = 'tutu-ml-llego';
let llegada = null; // avisos que llegaron antes de cargar el auto
function deBoton() {
  if (!location.hash.startsWith('#ml=')) return null;
  let l = null; try { l = JSON.parse(decodeURIComponent(location.hash.slice(4))); } catch (e) {}
  history.replaceState(null, '', location.pathname + location.search);
  return l && typeof l.t === 'string' ? { t: l.t, a: (Array.isArray(l.a) ? l.a : []).filter(x => Array.isArray(x) && typeof x[1] === 'string') } : null;
}
function recibir(l) {
  let v = null; try { v = JSON.parse(localStorage.getItem(VIAJE)); } catch (e) {}
  if (!v?.s?.q || Date.now() - v.t > 72e5) { llegada = l; return msg('Tengo los avisos de Mercado Libre. Completá el auto, el año y los km, y tocá «Cotizar».'); }
  FIELDS.forEach(id => { if (id in v.f && $(id)) $(id).value = v.f[id]; });
  state = { r: { ...vacio(), ...v.s.r }, q: v.s.q }; if (v.p) DESDE_PERITAJE = true;
  if (state.r.infoauto.buscando) state.r.infoauto = {};
  if (state.r.ayuda?.buscando) traerAyuda(true);
  if (state.r.ml?.buscando) traerMercado(true);
  pegar(l.t, l.a);
  try { localStorage.setItem(LLEGO, JSON.stringify({ ...l, q: v.s.q, n: Date.now() })); localStorage.removeItem(LLEGO); } catch (e) {}
}
// La pestaña del Calculador que quedó abierta detrás recibe los mismos avisos.
addEventListener('storage', e => {
  if (e.key !== LLEGO || !e.newValue) return;
  const l = JSON.parse(e.newValue); if (l.q?.auto === state.q?.auto && l.q?.anio === state.q?.anio && l.q?.km === state.q?.km) pegar(l.t, l.a);
});
const viaje = () => { if (state.r) { state.r.abierta = $('l-ml').href; save(); } try { localStorage.setItem(VIAJE, JSON.stringify({ ...snap(), p: DESDE_PERITAJE, t: Date.now() })); } catch (e) {} };
$('l-ml').addEventListener('click', viaje); $('cuerpo').addEventListener('click', e => { if (e.target.id === 'l-falta') viaje(); });
// «Pegar y calcular»: lee lo copiado cuando la persona toca el botón. Si el navegador no deja, se pega a mano.
document.addEventListener('click', async e => {
  if (!e.target.closest('[data-pegar]')) return;
  let t = '', h = '', no = false;
  decir('Leyendo lo copiado…');
  const lento = setTimeout(() => decir('Si Chrome pregunta arriba a la izquierda, tocá «Permitir». Si no, hacé clic en el cuadro blanco y apretá Ctrl + V.', true), 1500);
  try {
    const it = (await navigator.clipboard.read())[0], leer = async k => it?.types.includes(k) ? (await it.getType(k)).text() : '';
    t = await leer('text/plain'); h = await leer('text/html');
  } catch (x) { try { t = await navigator.clipboard.readText(); } catch (y) { no = true; } }
  clearTimeout(lento);
  if (t.trim()) { try { pegar(t, linksDe(h)); } catch (x) { fallo(x); } return; }
  decir(no ? 'Chrome no me deja leer lo copiado. Hacé clic en el cuadro blanco, apretá Ctrl + V y se calcula igual.' : 'No hay nada copiado. En la página de Mercado Libre apretá Ctrl + A, después Ctrl + C, y volvé.', true);
});

const traido = deBoton();
start(); verEstado();
api('/api/yo').then(d => { CAMBIA_PCT = !!d.cambiaPct; if (CAMBIA_PCT && state.r) render(); });
if (traido) recibir(traido);
addEventListener('hashchange', () => { const l = deBoton(); if (l) recibir(l); });

// ===== conexión con Peritajes =====
// La web de peritajes abre: ?q=Peugeot 208 Allure 2017&km=85000&desde=peritaje
if (PRM.get('q')) {
  const q = PRM.get('q'), a = q.match(/\b(19[89]\d|20[0-3]\d)\b/), k = entero(PRM.get('km') || '');
  $('auto').value = q.replace(a ? a[0] : '', ' ').replace(/\s+/g, ' ').trim(); $('anio').value = a ? a[0] : ''; $('km').value = k ? k.toLocaleString('es-AR') : '';
  if (a && k) $('f').requestSubmit(); else links();
}
}
