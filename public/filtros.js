// Qué dice un texto (la versión de InfoAuto, lo que se escribió o el título de un aviso) sobre caja, tracción, puertas, cabina y motor.
// Lo usa app.js para filtrar la búsqueda de Mercado Libre y descartar los avisos de otra versión. Lo que el texto no dice queda vacío.
const Filtros = (() => {
  const norm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const AUTO = /\b(\d{0,2}\s?at\d{0,2}|a\/t|e?-?cvt\d?|\d?dct\d?|dsg\d?|edc\d?|eat\s?\d|tiptronic|tip|s-?tronic|powershift|pdk|steptronic|multitronic|dualogic|i-?motion|automatic[oa]|autom|aut)\b/g;
  const MANUAL = /\b(\d?\s?mt\d?|\d?\s?m\/t|manual)\b/g, M6 = /\bm[56]\b/g;   // «M5» y «M6» son modelos de BMW
  const X4 = /\b(4\s?x\s?4|4wd|awd|quattro|4matic|4motion|x-?drive|all4)\b/g;
  const X2 = /\b(4\s?x\s?2|6x2|2wd|fwd|rwd|s-?drive)\b/g;
  const PTAS = /\b([2-5])\s?(?:ptas?|puertas|p)\b/g;
  const DOBLE = /\b(d\/?c|cd|c\/d|d\/cab|dcab|doble cabina|cabina doble|cab doble)\b/, SIMPLE = /\b(s\/?c|cs|c\/s|s\/cab|cabina simple|cab simple)\b/;
  const HIB = /\b(hev|phev|mhev|hybrid|hibrid[oa]|hv)\b/;
  // Marcas donde InfoAuto no siempre aclara la caja: ahí no se supone que sea manual.
  const SIN_SUPONER = /\b(bmw|mercedes|audi|volvo|lexus|porsche|land rover|range rover|jaguar|mini|alfa romeo|tesla|byd|baic|haval|gwm|jetour|jaecoo|omoda|electric[oa]?|ev)\b/;
  const hay = (re, t) => t.search(re) >= 0;
  const uno = (a, b, x, y) => !a === !b ? '' : a ? x : y;
  function leer(texto, infoauto) {
    const t = norm(texto);
    const auto = hay(AUTO, t) || (infoauto && /\sa(\s+l\/?\d\d)?\s*$/.test(t)), man = hay(MANUAL, t) || (hay(M6, t) && !/\bbmw\b/.test(t));
    const p = [...t.matchAll(PTAS)][0], m = t.match(/(?:^|[^\d.])([0-8])[.,](\d)(?![\d.])/), td = t.match(/\b([1-6])(\d)td/);
    return {
      caja: uno(auto, man, 'automática', 'manual'),
      trac: uno(hay(X4, t), hay(X2, t), '4x4', '4x2'),
      puertas: p ? +p[1] : /\bsedan\b/.test(t) ? 4 : /\b(hatchback|hatch|hb)\b/.test(t) ? 5 : 0,
      cabina: uno(DOBLE.test(t), SIMPLE.test(t), 'doble', 'simple'),
      motor: m ? +`${m[1]}.${m[2]}` : td ? +`${td[1]}.${td[2]}` : 0,
      hib: HIB.test(t), plus: /\bplus\b|[a-z]\+/.test(t)
    };
  }
  // Filtros del auto que se cotiza. La versión de InfoAuto manda; si no nombra la caja, es manual (así los escribe InfoAuto).
  function delAuto(escrito, version, a = {}) {
    const e = leer(escrito), v = leer(version, true), f = { ...v, cabina: v.cabina || e.cabina, puertas: v.puertas || e.puertas, motor: v.motor || e.motor };
    if (!version) f.hib = e.hib, f.plus = e.plus;
    f.trac = a.trac || v.trac || e.trac;
    f.caja = a.caja || v.caja || e.caja;
    if (!f.caja && version && !f.hib && !SIN_SUPONER.test(norm(escrito + ' ' + version))) { f.caja = 'manual'; f.supuesta = true; }
    const choca = k => !a[k] && e[k] && v[k] && e[k] !== v[k];
    f.choque = choca('caja') ? [e.caja, v.caja] : choca('trac') ? [e.trac, v.trac] : null;
    f.conVersion = !!version;
    return f;
  }
  // Filtros aplicados en la página de Mercado Libre: figuran apenas después de «Filtros», antes de las opciones.
  function dePagina(L) {
    const i = L.indexOf('Filtros'), f = {}; if (i < 0) return f;
    for (const l of L.slice(i + 1, i + 14)) {
      const t = norm(l);
      if (/^(ubicacion|tiendas oficiales|modelo|marca|precio|ano|version|transmision|control de traccion|kilometros|puertas|color|condicion|tipo de|publicado|combustible|\(\d)/.test(t)) break;
      if (/^automatica/.test(t)) f.caja = 'automática'; else if (t === 'manual') f.caja = 'manual';
      else if (t === '4x4' || t === 'integral') f.trac = '4x4'; else if (/^(4x2|delantera|trasera)$/.test(t)) f.trac = '4x2';
      else if (/^[2-5]( puertas)?$/.test(t)) f.puertas = +t[0];
    }
    return f;
  }
  // Al copiar la página, Chrome no copia los filtros aplicados (son botones). Sí copia los links «Saltar a…», que llevan la dirección
  // de la búsqueda con sus filtros.
  function deDireccion(u) {
    let d; try { d = decodeURIComponent(String(u).split('#')[0].split('?')[0]).toLowerCase(); } catch (e) { return {}; }
    const f = {}, m = d.match(/_doors_(\d)-(\d)/);
    if (/_transmission_370876|\/automatica(\/|$)/.test(d)) f.caja = 'automática'; else if (/_transmission_370877|\/manual(\/|$)/.test(d)) f.caja = 'manual';
    if (/_traction\*control_370880/.test(d)) f.trac = '4x4'; else if (/_traction\*control_370879/.test(d)) f.trac = '4x2';
    if (m && m[1] === m[2]) f.puertas = +m[1];
    return f;
  }
  const propia = links => (links || []).map(x => x[1]).find(h => /^https:\/\/[a-z]+\.mercadolibre\.com\.ar\/[^#]*#(root-app|results|cb1-edit)$/i.test(h || '')) || '';
  // Sin esos links (solo texto), vale el filtro con que se abrió la página, si Mercado Libre ya no ofrece elegirlo.
  function deAbierta(u, L) {
    const f = deDireccion(u), ofrece = t => L.some(l => norm(l) === t);
    if (ofrece('transmision')) delete f.caja; if (ofrece('control de traccion')) delete f.trac; if (ofrece('puertas')) delete f.puertas;
    return f;
  }
  // Por qué un aviso no es de la misma versión ('' si lo es). Si no dice la caja o la tracción, tampoco cuenta: no se sabe qué es.
  function motivo(f, aviso) {
    const t = leer(aviso.titulo), p = aviso.pag || {}, propio = aviso.origen !== 'pegada' && aviso.origen !== 'auto';
    const caja = t.caja || p.caja, trac = t.trac || p.trac, ptas = t.puertas || p.puertas, ch = (a, b) => (a <= 3 ? 3 : a) !== (b <= 3 ? 3 : b);
    if (f.caja && caja && caja !== f.caja) return 'otra caja';
    if (f.trac && trac && trac !== f.trac) return 'otra tracción';
    if (f.puertas && ptas && ch(f.puertas, ptas)) return 'otras puertas';
    if (f.cabina && t.cabina && t.cabina !== f.cabina) return 'otra cabina';
    if (f.motor && t.motor && Math.abs(t.motor - f.motor) > .05) return 'otro motor';
    if (f.conVersion && !propio && t.hib !== f.hib && (t.hib || f.hib)) return 'otro motor';
    if (f.conVersion && !propio && t.plus && !f.plus) return 'otra versión';
    if (propio) return '';
    if (f.caja && !caja) return 'no dice la caja';
    if (f.trac && !trac) return 'no dice la tracción';
    return '';
  }
  const sacar = t => [AUTO, MANUAL, X4, X2, PTAS].reduce((s, re) => s.replace(re, ' '), norm(t)).replace(/\s+/g, ' ').trim();
  // Mercado Libre arma la dirección con los filtros en orden alfabético.
  function direccion({ auto, anio, km, tol, mas, f, ancho }) {
    const slug = sacar(auto).replace(/[^a-z0-9.]+/g, '-').replace(/^-|-$/g, '');
    return `https://vehiculos.mercadolibre.com.ar/${anio - mas}-${anio + mas}/${slug}`
      + (f.puertas && !ancho ? `_DOORS_${f.puertas}-${f.puertas}` : '') + `_KILOMETERS_${Math.max(km - tol, 0)}km-${km + tol}km_NoIndex_True`
      + (f.trac && !ancho ? `_TRACTION*CONTROL_${f.trac === '4x4' ? 370880 : 370879}` : '')
      + (f.caja ? `_TRANSMISSION_${f.caja === 'manual' ? 370877 : 370876}` : '');
  }
  const texto = f => [f.caja, f.trac, f.puertas ? f.puertas + ' puertas' : '', f.cabina ? 'cabina ' + f.cabina : '', f.motor ? 'motor ' + f.motor.toFixed(1) : ''].filter(Boolean).join(', ');
  // Palabras de la versión de InfoAuto que sirven para reconocerla en un título (SRV, LTZ, Allure…).
  const palabras = v => sacar(v).split(/[^a-z0-9.]+/).filter(x => /[a-z]/.test(x) && x.length > 1 && !/^([\d.]+(hp|cv|v|td|t|tdi)?|t?tdi?|tdci|dci|hdi|thp|tsi|nafta|diesel|gnc|turbo|dc|cd|sc|cs|cab|ptas?|hp|cv|abs|ab|l\d+|new|nuev[oa]|linea|hev|hybrid|[\d.]+mpi)$/.test(x));
  return { leer, delAuto, dePagina, deDireccion, propia, deAbierta, motivo, direccion, texto, sacar, palabras };
})();
if (typeof module === 'object') module.exports = Filtros;
