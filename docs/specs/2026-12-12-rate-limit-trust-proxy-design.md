# Rate limit por cliente real tras el proxy (R-01)

*Diseño corto · 2026-12-12*

## Qué se arregla

Los límites de la API se aplican con `req.ip`, pero la API no configura
`trust proxy`. Detrás de Cloudflare y Nginx Proxy Manager todos los vecinos
llegan con la misma IP de socket (`::ffff:172.23.0.1`), así que comparten los 5
fallos de login por minuto, el límite del refresh y el resto. Un vecino puede
bloquear a los demás.

## Evidencia

Consultado en Loki (prod y dev) el 2026-12-12:

| Dato | Valor observado |
|---|---|
| `req.remoteAddress` | `::ffff:172.23.0.1` (gateway de Docker) |
| `X-Forwarded-For` | `<IP real>, 172.20.0.1` |
| `X-Real-IP` | `172.20.0.1` |
| `CF-Connecting-IP` | `<IP real>` |
| `CF-Ray` / `cdn-loop` | presentes (la petición viene de Cloudflare) |

Cadena: `navegador → Cloudflare → cloudflared → NPM → dashboard-api`. Cloudflare
añade la IP real al `X-Forwarded-For` y NPM añade su peer; son **dos saltos**.

El datalogger no pasa por ahí: envía por LAN a `192.168.20.50:3003` y su socket
es su propia IP (`192.168.20.15`), así que su límite de 60/5 min ya es
independiente.

## Decisión

`app.set('trust proxy', 2)` en la construcción de la app Express, con un
comentario que explique la cadena y el porqué del número. Con dos saltos,
`req.ip` devuelve la IP real del cliente e ignora un `X-Forwarded-For`
falseado a la izquierda por el cliente. Si la petición no trae cabecera (LAN
directa, healthcheck local), Express usa la IP del socket.

Se descarta leer el `X-Forwarded-For` más a la izquierda (falseable antes de
Cloudflare), `trust proxy: true` (confía en cualquiera) y hacer el límite en
NPM/Cloudflare (duplica lógica y no cubre los contadores por endpoint).

## Cambios

1. Extraer la creación de la app de `api/src/index.ts` a `api/src/app.ts`
   (`createApp()`), para poder probarla con supertest. `index.ts` mantiene
   `validateConfig()` y el `listen`.
2. Añadir `app.set('trust proxy', 2)` en `createApp()`.
3. Test nuevo `api/src/__tests__/trustProxy.test.ts`:
   - cadena de dos saltos → devuelve la IP real;
   - `X-Forwarded-For` con un valor falso delante → sigue devolviendo la real;
   - sin cabecera → devuelve la IP del socket (caso datalogger/healthcheck).

## No entra

- Cambiar los límites ni su ventana.
- Limpiar las entradas caducadas de los `Map` del rate limiter.
- Passkeys, IPv6 rotativo o límites en Cloudflare.
- R-02 (secretos fuera del compose).

## Despliegue y documentación

- Release de la API y subida del tag en `portainer-compose` (PR aparte, como
  siempre).
- Verificación en dev con una petición real y en Loki: `req.remoteAddress`
  seguirá siendo el gateway, pero la clave del límite será la IP de
  `X-Forwarded-For`/`CF-Connecting-IP`.
- Actualizar en `EdificioElite/docs` el roadmap (R-01 a `Hecho`) y la página de
  despliegue o API con la nota de los dos saltos.

## Riesgos

- Si se añade o quita un proxy, el número 2 queda mal. El test y el comentario
  lo hacen visible; hay que revisarlo al cambiar la topología.
- Cualquier cliente que llegue **sin pasar por Cloudflare** (directo al puerto
  3003 o a NPM por 443 desde la LAN) puede falsear el `X-Forwarded-For`. Con
  `trust proxy 2` eso le permite esquivar su propio límite de login y, además,
  imputar fallos a la clave de otro vecino (un 429 dirigido). Los clientes que
  entran por Cloudflare no pueden falsearlo. Mitigación recomendada: limitar
  `3003` al datalogger y NPM `443` al túnel en el firewall. Si se quiere cerrar
  por código, usar una lista de proxies de confianza en vez del número.
