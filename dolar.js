/* Dólar oficial de Banco Nación, billete, tipo comprador (columna Compra), para los avisos publicados en dólares. Sale de la página
   del banco, igual que en Cierre de ventas (que usa la columna Venta). Si el banco no responde, sigue el último valor leído, con su fecha. */
const URL_BNA = process.env.DOLAR_URL || 'https://www.bna.com.ar/Personas', CADA = 15 * 60000;

function leer(html) {
  const b = String(html).split(/id="billetes"/i)[1] || '', tabla = b.split(/<\/table>/i)[0];
  const f = tabla.match(/fechaCot[^>]*>\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/), v = tabla.match(/Dolar\s+U\.?S\.?A\.?\s*<\/td>\s*<td[^>]*>\s*([\d.,]+)\s*</i);
  const valor = v ? Number(v[1].replace(/\./g, '').replace(',', '.')) : 0;
  if (!f || !(valor > 100 && valor < 100000)) throw new Error('la página de Banco Nación no trae la cotización');
  return { valor, tipo: 'Banco Nación compra', fecha: `${f[1].padStart(2, '0')}/${f[2].padStart(2, '0')}/${f[3]}` };
}

let ultimo = null, t = 0;
async function actual() {
  if (ultimo && Date.now() - t < CADA) return ultimo;
  try {
    const r = await fetch(URL_BNA, { headers: { accept: 'text/html' }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error('Banco Nación respondió ' + r.status);
    ultimo = leer(await r.text()); t = Date.now();
  } catch (e) { console.error('[dólar]', e.message); }
  return ultimo;
}
module.exports = { leer, actual };
