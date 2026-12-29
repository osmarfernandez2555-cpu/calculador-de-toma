# Cotizador Tutu · InfoAuto

App web de Tutu Automotores. El vendedor escribe el auto, el año y los km; la app trae el precio de InfoAuto Nexo, calcula el valor de Mercado Libre con los avisos que se pegan, recomienda a cuánto tomarlo y arma el informe para el cliente (PDF o WhatsApp). Aparte muestra recall, fallas conocidas, mantenimiento y argumentos para el vendedor.

## Reglas de toma de la pantalla

Están en `public/app.js`, arriba de todo.

- Valor de Mercado Libre: avisos del mismo año y ± 20.000 km (si hay menos de 5, ± 1 año), sin el más barato ni el más caro; promedio del tercio más barato de lo que queda. Hacen falta 5 o más.
- Filtros (`public/filtros.js`): caja, tracción, puertas, cabina y motor salen de la versión de InfoAuto elegida. La búsqueda se abre con los de caja, tracción y puertas; al volver se descarta el aviso que los contradice o que no dice la caja o la tracción. Si faltan avisos, el botón amplía: ± 1 año y después sin puertas ni tracción. La caja no se saca nunca.
- Descuento por precio (InfoAuto y mercado): 25% hasta $15.000.000, 20% hasta $50.000.000 y 15% más arriba.
- Descuento por km, sumado al de precio y solo sobre InfoAuto: 0% hasta 49.999 km, 1% hasta 100.000, 2% hasta 150.000, 3% hasta 240.000 y 4% más arriba. Es la regla original de Tutu, la misma de `/api/cotizar`.
- Valor de toma: el menor entre InfoAuto y el precio de mercado, cada uno con su descuento.
- Se restan los arreglos y, como mínimo, $300.000 de pulido y limpieza y $300.000 de posición venta.

Mercado Libre rechaza las lecturas desde el servidor, tanto la página como su API (403, probado el 28/12/2026). Por eso la búsqueda se abre ya filtrada y la página se pega. De un link pegado se usa lo que dice la dirección, sin leer la página.

## Ayuda para el vendedor

`POST /api/consejos` se la pide al panel (tutu-appshet, `consejos.js`) con la llave de la persona. El panel usa la IA de Cierre de ventas con búsqueda en internet. Solo anda para quien entró con su mail, llega después del precio y, si falla, el precio sale igual.

## Reglas de `/api/cotizar`

Las usa Peritajes. La pantalla aplica los mismos porcentajes sobre InfoAuto (si se cambian acá, cambiarlos también en `public/app.js`), y además compara con el mercado y resta gastos. Están en `server.js`, en `REGLAS`.

- Precio InfoAuto hasta $15.000.000: −25%; hasta $50.000.000: −20%; más: −15%.
- Kilometraje: menos de 50.000 km 0% · 50.000–100.000 km 1% · 100.001–150.000 km 2% · 150.001–240.000 km 3% · más de 240.000 km 4%
- Los dos porcentajes se suman y se aplican sobre el precio de InfoAuto.

## Consultas de Nexo

- Buscar versiones: gratis.
- Ver precios de una versión ya consultada: gratis.
- Versión nueva: gasta 1 consulta y trae todos los años. La app pide confirmación antes.

## Deploy en Railway

1. Subí esta carpeta a un repo nuevo de GitHub (por ejemplo `cotizador-tutu`).
2. En Railway: New Project → Deploy from GitHub repo → elegí el repo.
3. En Variables agregá:
   - `NEXO_EMAIL`: el correo del usuario de Nexo
   - `NEXO_PASSWORD`: su contraseña
   - `APP_TOKEN`: la clave con la que Peritajes le pide precios (allá se llama `COTIZADOR_TOKEN`: si se cambia una, cambiar la otra)
4. Settings → Networking → Generate Domain.
5. Abrí el dominio. Se entra con el mail y la clave de los accesos de TUTU (`usuarios.js`).

### Errores comunes

- "Faltan NEXO_EMAIL y NEXO_PASSWORD": no cargaste las variables o falta redeploy.
- "Nexo rechazó el inicio de sesión": correo o contraseña mal escritos.
- La sesión del navegador de Nexo se cierra sola: Nexo permite una sesión por usuario; usá un usuario de Nexo aparte para el servidor.
- "Entrá con tu mail": no hay sesión, o la clave de `x-api-key` no coincide con `APP_TOKEN`.
- Ver detalle en Railway → Deployments → View logs (busca líneas `[nexo]` y `[api]`).

## API (para conectar con otros proyectos)

Mandar `APP_TOKEN` en el header `x-api-key`.

- `GET /api/estado`: si el servidor está conectado a Nexo.
- `GET /api/dolar`: dólar Banco Nación, billete, compra (`dolar.js`), para los avisos en dólares.
- `GET /api/reglas`: las reglas de `/api/cotizar` (`hasta: null` = sin tope).
- `GET /api/buscar?q=208 allure 2017`: versiones (gratis).
- `GET /api/precios/:codia`: precios por año si la versión ya fue consultada (gratis), si no `precios: null`.
- `POST /api/consultar/:codia`: abre la versión en Nexo (1 consulta si es nueva).
- `POST /api/cotizar`: cotización completa.

Ejemplos de `/api/cotizar`:

```json
{ "codia": "320672", "anio": 2017, "km": 120000 }
```

```json
{ "q": "208 allure 2017", "km": 120000, "gastarConsulta": true }
```

Respuesta:

```json
{
  "ok": true,
  "codia": "320672",
  "anio": 2017,
  "cotizacion": {
    "precioInfoauto": 13700000,
    "km": 120000,
    "descuentoPrecio": { "pct": 25, "monto": 3425000 },
    "descuentoKm": { "pct": 2, "monto": 274000 },
    "descuentoTotalPct": 27,
    "oferta": 10001000
  }
}
```

Si la versión no está consultada y no mandás `gastarConsulta: true`, responde `necesitaConsulta: true` sin gastar nada. Con `q`, usa la primera versión que coincide y devuelve las otras en `alternativas`.

Al copiar una página de Mercado Libre, el texto no trae los filtros aplicados. Se leen de los links «Saltar a…» del HTML copiado y, si faltan, de la dirección con que se abrió la búsqueda (`Filtros.deDireccion`).

### % de toma por cotización

El renglón «Valor de toma del mercado» trae el % sugerido por la regla y se puede escribir otro para esa cotización. No cambia la regla ni `/api/cotizar`. Por ahora lo ve solo el usuario principal de los accesos (`cambiaPct` en `GET /api/yo`).
