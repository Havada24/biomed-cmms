# Rendimiento y concurrencia

> Informe generado a partir de pruebas de carga reales sobre la API (tanda 6).
> Reproducible con `scripts/loadtest.mjs` (ver al final).

## Resumen ejecutivo

Con un solo proceso de la API en una máquina de **4 núcleos** y una base de datos
con **19.310 avisos y 59.028 notificaciones** (volumen de un hospital con ~2 años
de uso), la app sostiene **~300 peticiones/segundo** de mezcla realista con
**cero errores** (sin 5xx ni timeouts) hasta 200 peticiones simultáneas en vuelo.

Traducido a personas:

| Perfil de uso                              | Petición/s por usuario | Usuarios simultáneos |
| ------------------------------------------ | ---------------------- | -------------------- |
| Trabajo activo (navegar, buscar, crear OT) | ~1,0                   | **~300**             |
| Uso normal (listados + sondeos de la campana cada 60 s) | ~0,25      | **~1.200**           |
| Planificación recomendada (con margen del 50 %)          | —          | **~150 activos**     |

El techo real de una despliegue típico **no es el servidor, sino el rate limit**:
600 peticiones/minuto por IP (10 req/s) hacen que ~30 usuarios detrás de la misma
IP (hospital tras un NAT o un proxy) se topen con el limitador antes que con la
CPU. Por eso ahora es configurable con `RATE_LIMIT_MAX`.

## Qué medía y cómo

- Instancia aislada (`BIOMED_DATA_DIR` propio, puerto 4011) para no tocar datos
  de desarrollo; `better-sqlite3` en modo WAL, `NODE_ENV=production`.
- Generador de carga sin dependencias (`scripts/loadtest.mjs`): keep-alive,
  latencias p50/p95/p99, desglose de códigos de estado y CPU del proceso.
- Por nivel de concurrencia (1, 5, 10, 25, 50, 100, 200 peticiones en vuelo) se
  midieron 4–8 s tras un calentamiento.
- El cliente de carga corre en la **misma** máquina que el servidor: las cifras
  son conservadoras (el cliente consume CPU compartida).
- Trabajos medidos: `GET /api/health` (saturación del bucle de eventos),
  `GET /api/dashboard` (lectura pesada), `GET /api/equipment` (listado típico),
  `POST /api/requests` (escritura) y una **mezcla** 30 % dashboard / 30 %
  equipos / 20 % OTs / 5 % campana / 15 % avisos, que es lo más parecido al uso
  real del hospital.

## Resultados (tras las optimizaciones)

Mezcla realista, sobre BD con 19.310 avisos y 59.028 notificaciones:

| Concurrencia | req/s | p50     | p95     | p99      | Errores |
| ------------ | ----- | ------- | ------- | -------- | ------- |
| 1            | 245   | 3,4 ms  | 7,4 ms  | 9 ms     | 0       |
| 10           | 297   | 28 ms   | 62 ms   | 72 ms    | 0       |
| 25           | 299   | 76 ms   | 153 ms  | 176 ms   | 0       |
| 50           | 301   | 153 ms  | 200 ms  | 354 ms   | 0       |
| 100          | 304   | 217 ms  | 290 ms  | 5,7 s    | 0       |
| 200          | 299   | 351 ms  | 684 ms  | 8,6 s    | 0       |

Techo por endpoint (meseta, ya no sube la CPU): `/api/health` ~2.700 req/s,
`/api/equipment` ~525, `POST /api/requests` ~330, `GET /api/dashboard` ~230.

Dos observaciones importantes:

1. **La meseta está en ~100 % de un solo núcleo.** better-sqlite3 es síncrono:
   cada consulta bloquea el hilo de Node, así que todo el trabajo de la API pasa
   por un hilo (los otros 3 núcleos quedan ociosos). Por encima de ~50 peticiones
   en vuelo la latencia crece linealmente (ya no hay capacidad, solo cola).
2. **Las colas largas (p99) aparecen solo en saturación** (>100 en vuelo), donde
   el GC y las escrituras compiten por el hilo. Con uso real (≤50 en vuelo) el
   p99 se queda por debajo de 400 ms.

## Defectos encontrados y corregidos con estas pruebas

Todos degradaban **con el volumen de datos**, no con el número de usuarios, así
que en la demo (BD pequeña) eran invisibles:

| Problema | Antes (con 19k avisos) | Después |
| -------- | ---------------------- | ------- |
| `GET /api/dashboard` cargaba 4 tablas enteras (`.all()`) y agregaba en JavaScript: 13 req/s, ~47 ms por petición, y bloqueaba el bucle para toda la API | 47 ms / 13 req/s | **5 ms / ~230 req/s** (agregados SQL: `GROUP BY`, `AVG`, `LAG`, `SUM(CASE)`) |
| `GET /api/notifications` (panel admin) cargaba la tabla completa y ordenaba en JS | 464 ms | **4,4 ms** (`ORDER BY` + `LIMIT 200` en SQL) |
| `POST /api/notifications/read-all` ejecutaba un UPDATE por fila en bucle (una notificación por destinatario y aviso, crece sin límite) | 1 UPDATE por fila | **1 único UPDATE** (23 ms) |
| Campana `/api/notifications/mine` (la consulta más sondeada: cada cliente cada 60 s) recorría las 59.000 filas | 27,8 ms | **0,17 ms** (índices 0007 + `ANALYZE` 0008) |
| **Ninguna tabla tenía índices**: todo era recorrido completo | — | 12 índices (migración 0006) + 2 de notificaciones (0007) + `ANALYZE` (0008) |
| Rate limit global duro con 600/min por IP (insuficiente tras un NAT de hospital) | hardcodeado | configurable con `RATE_LIMIT_MAX` |

Regla de código que deja establecido el informe: **agregar en SQL, nunca cargar
tablas enteras en memoria**; cada filtro nuevo necesita su índice.

## Recomendaciones

### Despliegue (lo que más aporta por esfuerzo)

1. **Proxy inverso (nginx o caddy) delante de la API**: TLS, HTTP/2, compresión
   gzip/brotli, cabeceras de cacheta para los estáticos y `keep-alive`. La API de
   Node no debe terminar TLS en producción. Configurar `trustProxy` (ya se hace)
   para que el rate limit siga viendo la IP real.
2. **Cluster por núcleo**: `pm2 start apps/api/dist/server.js -i 4` (o systemd
   con 4 unidades + balanceo). SQLite en WAL admite varios procesos leyendo a la
   vez; las escrituras se serializan (un writer), pero las lecturas escalan casi
   lineal hasta los 4 núcleos → ~1.000 req/s de mezcla.
3. **`RATE_LIMIT_MAX` por entorno**: el valor por defecto (600/min por IP) está
   pensado para fuerza bruta. En un hospital con IP compartida subirlo (p. ej.
   6.000/min) y mantener estricto el de login (`routes/auth.ts`: 10/min), que es
   el que protege de verdad.
4. **`NODE_ENV=production`** (activa CSP/helmet y sirve los estáticos empaquetados)
   y construir la web con `npm run build -w @biomed/web`.

### Mantenimiento programado

5. **Copias de seguridad**: `npm run db:backup -w @biomed/api` en cron (diario),
   con retención y **prueba de restauración** periódica. El fichero es un único
   `.db` + WAL: copiar con el comando propio, nunca `cp` en caliente.
6. **`ANALYZE` y `VACUUM`** cada semana/mes (SQLite no los hace solos): sin
   estadísticas el planificador elige peores recorridos (medido: 27,8 ms →
   0,17 ms en la campana solo por añadir `ANALYZE`).
7. **Poda de tablas de log**: `notifications` y `audit_log` crecen una fila por
   evento y destinatario. Conviene conservar, p. ej., los últimos 12 meses
   (borrado por lotes en horario bajо) y vaciar el `VACUUM` después.
8. **Índices para cada filtro nuevo** (migraciones 0006–0008 son el patrón a
   seguir).

### Código y base de datos

9. **Nunca `.all()` de una tabla completa** para calcular cifras: agregar en SQL
   (`GROUP BY`, `COUNT`, `AVG`, ventanas). Es el defecto sistemático que estas
   pruebas detectaron en tres rutas.
10. **Paginar siempre** los listados (`LIMIT` + `OFFSET` o por id) y devolver
    solo las columnas necesarias.
11. **Login**: bcryptjs cuesta ~130 ms de CPU por intento (máx. ~7/s por núcleo);
    el límite de 10/min por IP lo protege. Si se despliega con muchos usuarios
    detrás de una IP, cambiar el límite de login a clave por correo, no por IP.

### Cuándo escalar más allá de SQLite

12. **Migrar a PostgreSQL** (drizzle ya abstrae la capa) cuando se dé alguna de:
    más de ~200–300 usuarios activos simultáneos, más de ~1–2 millones de filas
    en `work_orders`/`audit_log`, necesidad de alta disponibilidad o de
    desplegar la API en varios nodos. Hasta entonces, cluster + WAL + índices es
    la opción más simple y rápida.

### Observabilidad

13. El registro estructurado (pino) ya está; añadir métricas de latencia por
    ruta (`prom-client`) y alertas sobre p95 y errores 5xx; usar `/api/health`
    como sonda del balanceador.

## Tanda 9 — endurecimiento aplicado

Cambios incorporados después del informe (commit de la ronda), verificados con
`typecheck`, **89/89 tests**, build de la SPA y una pasada en vivo sobre
`localhost:4010` + arranque en modo `production`:

| Área | Cambio |
| ---- | ------ |
| Seguridad | **CSP estricta** en producción (`default-src 'self'`, sin objetos ni frames, `style-src 'unsafe-inline'` porque React/Tailwind generan estilos inline). Verificada en cabeceras con `NODE_ENV=production`. |
| Seguridad | **Login con doble límite**: 10/min por IP (Fastify) + 20/min por cuenta y 10/min por cuenta+IP en memoria (ataques distribuidos o dirigidos a un usuario). Un acceso correcto reinicia el contador. |
| Fiabilidad | **`/api/health` real**: `SELECT 1` a la BD, espacio y nº de ficheros de `/uploads` (caché 60 s), uptime y versión; devuelve `503` si la BD no responde. |
| Fiabilidad | **Apagado ordenado**: `SIGTERM`/`SIGINT` cierra Fastify, cierra SQLite (WAL) y sale con 0; timeout de seguridad a los 10 s. Probado en contenedor. |
| Fiabilidad | **Scheduler a prueba de fallos**: la comprobación de la última copia estaba fuera del `try` y una BD sin migrar mataba el proceso (rechazo no capturado). Ahora todas las tareas son *best-effort*. |
| Consistencia | **Transacciones atómicas** en cierre de OT (checklist + estado), recepción de OC (pedido + stock) y consumo de repuestos (uso + stock, con revalidación de disponibilidad dentro de la transacción). |
| Rendimiento | **ETag débil + `Cache-Control: no-cache`** en GET de la API: revalidación con `304` sin cuerpo (medido: `200 → 304`). |
| Rendimiento | `share` (resumen con `GROUP BY`, equipo con `LIKE`+`LIMIT`, libro de certificados con JOINs y centro en SQL), contratos (paginación/filtro de estado en SQL), avisos (paginación + filtro de estado en SQL), historial y expediente de equipo (orden + tope en SQL y `SUM`/`MAX`/`MIN` agregados), departamentos con `DISTINCT`, plantillas y webhooks ordenados/limitados, y numeración de OC con `ORDER BY … LIMIT 1`. |
| Rendimiento | `/api/reports` (serie mensual, por servicio, cumplimiento PM y totales) y los informes RD 1616/2009 y de fiabilidad reescritos con `GROUP BY`, `LEFT JOIN` y `COUNT` en SQL: eran de los endpoints más pesados porque cargaban OTs, equipos, planes y tests enteros en memoria. Verificado contra la implementación JS anterior: mismos valores. |
| Rendimiento | Scheduler con filtros en SQL (PM, contratos, repuestos y calibraciones) en lugar de tablas enteras cada 6 h. |
| Base de datos | **Migración 0010** (11 índices): `share_links`, `equipment(center_id, department, name)`, `contracts(center_id, end_date)`, `attachments`, `test_results`, `calibration_events`, `pm_schedules.next_due`, `calibration_instruments.next_due`, `parts.stock`, `work_orders.pm_schedule_id`. |
| UX | Skeleton de carga en el panel, botón «Escanear QR» conectado (evento `biomed:open-qr` escuchado por el Layout) y tipado del informe de costes en el dashboard. |

Siguen siendo **recomendaciones de despliegue** (no de código): proxy inverso con
TLS, cluster por núcleo (`pm2 -i 4`), `prom-client` para métricas de latencia y
poda de `audit_log` según la política de retención del centro.

## Cómo repetir la prueba

```bash
# 1) API aislada con una copia de la BD (no toca la de desarrollo)
mkdir -p /tmp/perftest
BIOMED_DATA_DIR=/tmp/perftest npm run db:push  -w @biomed/api
BIOMED_DATA_DIR=/tmp/perftest npm run db:seed  -w @biomed/api
BIOMED_DATA_DIR=/tmp/perftest PORT=4011 RATE_LIMIT_MAX=10000000 NODE_ENV=production \
  npx tsx apps/api/src/server.ts &

# 2) token y ejecución
TOKEN=$(curl -s -X POST localhost:4011/api/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@demo.local","password":"admin123"}' | grep -oE '"token":"[^"]+' | cut -d\" -f4)
PERF_PID=$(ss -ltnp | grep :4011 | grep -oE 'pid=[0-9]+' | cut -d= -f2) \
  TOKEN=$TOKEN LEVELS=1,10,25,50,100,200 DUR=5000 node scripts/loadtest.mjs
```

`RATE_LIMIT_MAX` alto en la instancia de pruebas es imprescindible: sin él, el
propio limitador (600/min por IP) corta la medición.
