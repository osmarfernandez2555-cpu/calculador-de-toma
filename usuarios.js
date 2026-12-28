/* Entrar con el mail: los usuarios y las claves son los de los accesos de TUTU (panel tutu-appshet, entrar.js).
   Acá no se guarda ninguna clave: la persona se identifica allá y vuelve con un código de un solo uso, que se cambia por una llave firmada.
   La llave queda en una cookie de este equipo. Cada 5 minutos se le pregunta al panel si sigue valiendo: una baja o un cambio de clave la cierran.
   Es el mismo sistema de Cierre de ventas, Peritajes, ARM y Créditos. Acá devuelve además persona(req), para proteger las páginas y no solo /api. */
const crypto = require('crypto');
const PANEL = (process.env.PANEL_URL || 'https://tutu-appshet-production.up.railway.app').replace(/\/+$/, '');
const DIAS = 180, REVISAR = 5 * 60e3, SIN_PANEL = 24 * 3600e3;

module.exports = function usuarios({ app, web }) {
  const vistos = new Map(); // llave → { persona, t }
  const cookie = (req, k) => { const m = new RegExp('(?:^|;\\s*)' + k + '=([^;]+)').exec(req.headers.cookie || ''); return m ? m[1] : ''; };
  const poner = (req, k, v, seg) => `${k}=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seg}${req.get('x-forwarded-proto') === 'https' ? '; Secure' : ''}`;
  const pedir = (ruta, cuerpo) => fetch(PANEL + ruta, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ web, ...cuerpo }), signal: AbortSignal.timeout(12000) });
  // Solo rutas de esta misma web: no se puede usar para mandar a nadie a otra dirección.
  const interna = x => (/^\/(?![\/\\])[^\s\\]{0,300}$/.test(String(x || '')) && !/^\/entrar/.test(x) ? String(x) : '/');
  const recordar = (llave, persona) => { if (vistos.size > 500) vistos.clear(); vistos.set(llave, { persona, t: Date.now() }); return persona; };

  async function quien(llave) {
    const v = vistos.get(llave); if (v && Date.now() - v.t < REVISAR) return v.persona;
    let r; try { r = await pedir('/api/entrar/vigente', { llave }); } catch { r = null; }
    if (r && r.ok) return recordar(llave, (await r.json()).persona);
    if (r && r.status === 401) { vistos.delete(llave); return null; }
    // El panel no contesta: quien ya estaba adentro sigue trabajando, hasta un día.
    if (v && Date.now() - v.t < SIN_PANEL) return v.persona;
    throw new Error('No se pudo comprobar tu usuario. Probá de nuevo en un minuto.');
  }

  app.get('/entrar', (req, res) => {
    const estado = crypto.randomBytes(16).toString('hex');
    res.set('cache-control', 'no-store').set('set-cookie', poner(req, 'ingreso', estado + '.' + encodeURIComponent(interna(req.query.ir)), 900));
    res.redirect(`${PANEL}/entrar?web=${web}&estado=${estado}${req.query.otro === undefined ? '' : '&otro=1'}`);
  });
  app.get('/entrar/listo', async (req, res) => {
    res.set('cache-control', 'no-store').set('referrer-policy', 'no-referrer');
    const [estado, ir] = cookie(req, 'ingreso').split('.');
    // Si el ingreso no lo empezó este navegador, se empieza de nuevo.
    if (!estado || estado !== req.query.estado || !/^[a-f0-9]{64}$/.test(String(req.query.codigo || ''))) return res.redirect('/');
    try {
      const r = await pedir('/api/entrar/canje', { codigo: req.query.codigo }); if (!r.ok) return res.redirect('/');
      const { llave, persona } = await r.json(); recordar(llave, persona);
      res.set('set-cookie', [poner(req, 'sesion', llave, DIAS * 86400), poner(req, 'ingreso', '', 0)]);
      let a = '/'; try { a = interna(decodeURIComponent(ir || '')); } catch { /* queda el inicio */ }
      res.redirect(a);
    } catch (e) { console.error('[entrar]', e.message); res.status(502).type('text').send('No se pudo completar el ingreso. Volvé a probar en un minuto.'); }
  });
  app.post('/api/salir', (req, res) => { res.set('set-cookie', poner(req, 'sesion', '', 0)); res.json({ ok: true }); });

  // Deja en req.persona a quien entró con su mail
  app.use('/api', (req, res, next) => {
    const llave = cookie(req, 'sesion'); if (!llave) return next();
    quien(llave).then(p => { req.persona = p; next(); }, e => res.status(503).json({ ok: false, error: e.message }));
  });
  // Quién abre una página (null = todavía no entró). Si el panel no contesta y no se lo conocía, falla.
  return { persona: async req => { const llave = cookie(req, 'sesion'); return llave ? quien(llave) : null; } };
};
