# 🏥 Biomed CMMS

[![CI](https://github.com/Havada24/biomed-cmms/actions/workflows/ci.yml/badge.svg)](https://github.com/Havada24/biomed-cmms/actions/workflows/ci.yml)

Sistema de gestión del mantenimiento de **equipos electromédicos** (CMMS/GMAO) para
departamentos de electromedicina, al nivel de los productos del mercado y orientado
a la normativa española.

## 📘 Guía de uso con capturas

La **[Guía de uso de Biomed CMMS](docs/GUIA_DE_USO.md)** explica paso a paso la app de escritorio
(asistente, modo servidor/cliente, QR, firewall y bandeja), el acceso por usuario, todos los módulos y
la administración del centro. Incluye capturas reales de la interfaz con datos de demostración.

[![Asistente de instalación de la app de escritorio](docs/img/20-asistente-escritorio.png)](docs/GUIA_DE_USO.md)

También está disponible en **PDF**: [`docs/GUIA-USUARIO-BIOMED-CMMS.pdf`](docs/GUIA-USUARIO-BIOMED-CMMS.pdf)
(42 páginas, con las capturas integradas).

## Stack

- **Frontend:** React 19 · TypeScript · Vite · Tailwind CSS 4 · TanStack Query · React Router
- **API:** Node 22 · Fastify 5 · TypeScript · Drizzle ORM
- **BD:** SQLite (`better-sqlite3`) local — migrable a PostgreSQL
- **Auth:** JWT + bcrypt (acceso por **usuario** y contraseña; roles: `admin`, `tecnico`, `enfermeria`)
- **Interfaz:** modo claro y oscuro (acentos esmeralda y superficies slate), responsive e instalable como PWA

## Estructura

```
biomed-cmms/
├── apps/
│   ├── web/          # SPA React
│   ├── api/          # API REST Fastify
│   └── desktop/      # App de escritorio Electron (servidor local o cliente)
├── packages/
│   └── shared/       # Schemas Zod + tipos compartidos
├── scripts/
│   └── loadtest.mjs  # generador de carga sin dependencias (docs/RENDIMIENTO.md)
└── docs/
    ├── GUIA_DE_USO.md        # guía paso a paso con capturas de la app
    ├── img/                  # capturas usadas en la guía y el README
    ├── ESPECIFICACION.md
    └── RENDIMIENTO.md        # pruebas de concurrencia, techo real y recomendaciones
```

## Desarrollo

```bash
npm install          # instala workspaces
npm run db:push      # crea/actualiza esquema SQLite
npm run db:seed      # carga datos de demostración
npm run dev          # API :4000 + Web :5173
```

Si el puerto 4000 ya lo está usando otro proyecto, cambia el destino del API (y su
puerto) sin tocar código; la web elige el siguiente puerto libre:

```bash
PORT=4010 BIOMED_API_URL=http://localhost:4010 npm run dev   # API :4010 + Web :517x
```

Usuarios demo: `admin` / `admin123` · `tecnico` / `tecnico123`
(el acceso es por **nombre de usuario**; el email queda como dato de contacto. Las credenciales solo se
precargan en el formulario de login en **desarrollo**; en producción el formulario arranca vacío)

## App de escritorio (Electron)

`apps/desktop` empaqueta la aplicación como ejecutable de Windows con dos modos:

| Modo | Qué hace |
|---|---|
| **Este PC es el servidor** | Arranca el API como *sidecar* con un `node.exe` 22 propio: sirve la SPA, `/api`, `/uploads` y guarda SQLite en `%APPDATA%` (sin Docker). |
| **Conectarse a un servidor** | Carga la SPA del servidor de la red (`http://IP:puerto`) en la misma ventana. Frontend y backend siempre coinciden de versión. |

Guía detallada de instalación, asistente, QR, firewall y conexión de clientes:
**[docs/GUIA_DE_USO.md · App de escritorio](docs/GUIA_DE_USO.md#3-instalar-la-app-de-escritorio)**.

En el primer arranque el asistente pide **crear el hospital o centro de salud** y la **cuenta de
administrador** (nombre de usuario y contraseña; el email es opcional) — solo si la BD no existe. El
centro creado se usa como cabecera de la aplicación (barra lateral y PDF). En modo servidor, el asistente
muestra la URL local, la URL de red, un **QR de conexión** y un botón para **añadir la regla de firewall**
(UAC solo en ese paso). El resto de clientes puede usar la app o cualquier navegador de la LAN.

- **Bandeja del sistema**: abrir la app, reiniciar el servidor, copiar la URL, autostart con Windows,
  abrir la carpeta de datos/logs y salir (cerrar la ventana no detiene el servidor).
- **Cierre ordenado**: el proceso principal pide `shutdown` por IPC al sidecar para cerrar Fastify y
  SQLite/WAL (Windows no tiene `SIGTERM` real).
- **Cámara/PWA en la LAN**: Electron marca el origen `http://IP` como seguro
  (`unsafely-treat-insecure-origin-as-secure`); si añades un servidor nuevo, la app se reinicia una vez
  para aplicar el cambio.
- **Datos**: `%APPDATA%\Biomed CMMS\data` (BD, adjuntos, backups) y `...\logs`.
- **Actualización**: si existe el perfil antiguo `%APPDATA%\@biomed\desktop`, en el primer arranque se
  copian `config.json`, `data` y `logs` al perfil nuevo (el original se conserva).
- **Requisitos**: Node **22** (`better-sqlite3` está compilado para su ABI; el sidecar usa ese runtime).
  El build falla con un mensaje claro si se usa otra versión.

```bash
npm run desktop         # compila main+recursos y abre el asistente
npm run desktop:smoke   # centro/admin + sidecar + salud + SPA + login + QR + cliente + offline (perfil temporal)
npm run desktop:dist    # instalador NSIS en apps/desktop/release (x64, por usuario)
```

`desktop:dist` compila la web, el API (`resources/api/server.mjs`), el alta de administrador
(`admin.mjs`), copia los módulos nativos y `node.exe`, y genera `BiomedCMMS-Setup-<versión>.exe`.

## PWA / modo offline

La web es **instalable** (manifest + iconos) y funciona **offline en modo lectura**:

- **App shell precacheada**: `sw.js` + Workbox guardan el HTML, JS y CSS; la app abre sin conexión.
- **Datos en caché**: las lecturas a `/api` usan *red primero, caché como respaldo* (NetworkFirst,
  ventana 5 s, retención 24 h, máx. 120 entradas) — útil de campo con cobertura inestable.
- Las **guardas (crear/editar/eliminar) requieren conexión**: fallan con el toast habitual y un
  aviso "Sin conexión" se muestra en la cabecera.
- Actualizaciones: `registerType: autoUpdate` — una versión nueva se activa sola en la siguiente visita.
- **Notificaciones push (Web Push)**: la app instalada puede suscribirse al terminal desde el menú
  lateral ("Activar notificaciones"). Avisos nuevos de enfermería y OTs asignadas llegan como notificación
  del navegador aunque la app no esté abierta. Requiere claves VAPID (ver abajo); sin ellas el toggle no
  aparece y todo queda desactivado sin errores.
- El registro del SW no se activa en `npm run dev`; se prueba con `vite preview` o el despliegue.
- Servido en producción: `sw.js`/`manifest.webmanifest`/`index.html` sin caché y `assets/*` (hasheados)
  con caché larga e inmutable (ver `deploy/nginx.conf`).

### Configurar notificaciones push (opcional)

1. Genera las claves: `npx web-push generate-vapid-keys`
2. Añádelas al `.env` junto al remitente:
   ```
   VAPID_SUBJECT=mailto:admin@centro.local
   VAPID_PUBLIC_KEY=<publicKey>
   VAPID_PRIVATE_KEY=<privateKey>
   ```
3. Reinicia el API (`npm run dev` o `docker compose up -d --build`). Las suscripciones se guardan en la
   tabla `push_subscriptions` (migración 0002).

## Verificación (tests)

```bash
npm test               # suite vitest del API: 90 tests (BD aislada en /tmp, sin tocar la real)
npm run typecheck      # typecheck API + Web + Desktop
```

Cubre cinco suites:

- **Smoke (24):** health, login por usuario y por email (éxito/fallo/rate-limit 10/min → 429), acceso protegido,
  bucle **IEC 62353 → NC automática + equipo averiado**, cierre de NC con eficacia
  (ISO 9001), cambio y reset de contraseña (con **revocación de tokens**),
  subida de adjuntos (rechazo de `.html`, magic bytes, descarga forzada),
  aviso público QR (respuesta uniforme 201 sin oráculo de inventario, rate-limit),
  IDOR de checklist de OTs, cancelación de OTs cerradas, reglas de último admin,
  CORS por allowlist, SMTP enmascarado y scope de accesos a adjuntos por entidad.
- **Módulos (22):** inventario (filtros/riesgo/QR), paginación y ordenación de
  equipos/repuestos (`Paged`, `lowTotal`), repuestos (uso/reposición/pedidos),
  contratos, calibración, backups automáticos (integridad + rotación),
  journal de migraciones (`schema_migrations`) y notificaciones push
  (clave VAPID pública, alta/baja de suscripciones y validación de la suscripción).
- **Integraciones (13):** API pública v1 (creación de clave `bcm_…`, solo hash en
  BD, lecturas de equipos/OT autenticadas, revocación por desactivación/borrado) y
  webhooks (validación, secreto de firma, entrega firmada HMAC-SHA256 verificada
  contra un receptor local, disparo real del evento `aviso.created` por QR y
  contadores de éxito/fallo).
- **Multi-centro (18):** aislamiento por centro en rutas de equipos, OTs, avisos,
  repuestos, contratos, usuarios y ajustes; cabecera `X-Centro`, permisos del
  superadmin global, selección de centro y **borrado de centros** (solo si están
  vacíos; 409 con el desglose de uso en caso contrario).
- **ERP (13):** maestro de proveedores (CIF único por centro, baja lógica),
  órdenes de compra `OC-<año>-<NNN>` con recepción parcial/total (reposición de
  stock + webhook `po.received`), exportación contable CSV/JSON de la API pública
  aislada por el centro de la clave, y contrato enlazado a proveedor.

CI en GitHub Actions: job **API** (typecheck + tests), job **Web** (typecheck + build SPA) y job
**Desktop** (typecheck + build de recursos + smoke, en runner Windows).

## Copias de seguridad

```bash
npm run db:backup      # copia consistente a data/backups/ (rotación: 14)
npm run db:restore     # restaura la copia más reciente (pide confirmación)
npm run db:restore -- --file biomed-2026-09-24-20-43-00.db
npm run db:restore -- --yes   # sin confirmación (scripts/cron)
```

Además, el servidor ejecuta **copias automáticas programadas** (scheduler interno, intervalo
configurable con `BACKUP_INTERVAL_HOURS`, por defecto 24 h) con **verificación de integridad**
por copia y retención de 7 días. El estado de la última copia automática se ve en
*Configuración → Copia de seguridad*.

Cron de ejemplo (RD 1616/2009 · conservación de registros):

```
0 2 * * * cd /ruta/biomed-cmms && npm run db:backup >> /var/log/biomed-backup.log 2>&1
```

## Despliegue con Docker (self-hosted)

```bash
cp .env.example .env           # define JWT_SECRET (openssl rand -hex 32)
docker compose up -d --build   # SPA → http://localhost:8080
```

- `WEB_PORT=9000` cambia el puerto de la SPA (`docker compose up` con esa variable).
- El API queda interno; nginx sirve la SPA y hace de proxy inverso (`/api`, `/uploads`)
  con cabeceras de seguridad (CSP, X-Frame-Options, nosniff) y `server_tokens off`.
- **La siembra en producción exige definir la contraseña del admin** en el entorno:
  `SEED_ADMIN_PASSWORD` (y opcionalmente `SEED_ADMIN_EMAIL`) — nunca se siembra
  `admin123` por defecto fuera de desarrollo. Login con NODE_ENV=production no
  precarga credenciales demo.
- `ALLOWED_ORIGINS=a,https://dominio` restringe CORS a una lista; sin la variable
  solo se aceptan mismo origen y orígenes `localhost`/`127.0.0.1` (dev).
- `RATE_LIMIT_MAX` ajusta el límite global de peticiones por IP y minuto
  (por defecto 600). En despliegues con IP compartida (hospital tras un NAT o un
  proxy) conviene subirlo; el límite estricto de login (10/min) no cambia.
  Techo medido y recomendaciones de escalado en `docs/RENDIMIENTO.md`.
- La BD y los adjuntos persisten en el volumen `biomed-data`.
- La SPA se sirve como **PWA**: `sw.js`/`manifest.webmanifest`/`index.html` con `Cache-Control: no-cache`
  y `assets/*` (con hash) con caché larga e inmutable — ver `deploy/nginx.conf` y `deploy/security-headers.conf`.
- Los backups viven dentro de `data/backups/` del volumen; para restaurar:

  ```bash
  docker compose exec api npm run db:restore -- --yes
  ```

- Para el email (avisos y certificados) configura el SMTP desde *Configuración* de la app.

## API pública y webhooks

El admin gestiona claves y webhooks desde **Configuración → Integraciones** (migración 0003).

### API pública v1 (solo lectura)

Autenticación con clave tipo `bcm_<hex>` (cabecera `Authorization: Bearer bcm_…`).
La clave se muestra **una vez** al crearla; en BD solo se guarda su SHA-256 y un prefijo
identificativo. Desactivar o borrar una clave la revoca al instante. Las rutas tienen
rate-limit propio (120/min por IP) además del global.

```
GET /api/public/v1/equipment?page=1&pageSize=50&search=&category=&status=
GET /api/public/v1/equipment/:id
GET /api/public/v1/work-orders?limit=50&status=
```

Ejemplo:

```bash
curl -H "Authorization: Bearer bcm_…" "http://localhost:4000/api/public/v1/equipment?category=Monitorización"
```

### Webhooks de salida (eventos de negocio)

Al ocurrir un evento, el API hace un `POST` firmado a las URLs suscritas (entrega
asíncrona, timeout 10 s, nunca bloquea la petición origen). Eventos disponibles:

| Evento           | Se dispara cuando…                                          |
|------------------|-------------------------------------------------------------|
| `wo.completed`   | Se cierra una OT (individual o en lote)                     |
| `aviso.created`  | Se registra un aviso (también el público de los QR)         |
| `parts.low_stock`| El consumo deja un repuesto bajo su mínimo                  |
| `nc.created`     | Se registra una no conformidad                              |

Cabeceras del POST:

```
X-Biomed-Event:     <evento>
X-Biomed-Signature: sha256=<HMAC-SHA256 del body con el secreto de la suscripción>
Content-Type:       application/json
```

Body: `{ "event", "payload", "sentAt" }`. El receptor debe **verificar la firma** con el
secreto (que se muestra una vez al crear la suscripción) para descartar transmisiones
no auténticas. Ejemplo de verificación:

```bash
echo -n "$(cat body.json)" | openssl dgst -sha256 -hmac "$SECRETO" | awk '{print "sha256=" $2}'
```

Cada suscripción guarda contadores de éxito/fallo y el último estado HTTP; desde la UI
se puede enviar un **evento de prueba** (`POST /api/admin/webhooks/:id/test`).

## Rendimiento y concurrencia

Medido con `scripts/loadtest.mjs` sobre una BD con 19.310 avisos y 59.028 notificaciones
(4 núcleos, un solo proceso): **~300 peticiones/segundo** de mezcla realista con cero
errores, equivalente a **~150 usuarios activos simultáneos** con margen (o ~1.200 con uso
normal de listados y sondeos). El informe completo, los defectos corregidos (dashboard
agregado en SQL, índices, `ANALYZE`) y las recomendaciones de despliegue y escalado están en
[`docs/RENDIMIENTO.md`](docs/RENDIMIENTO.md).

## Estado

**MVP completado** y vuelta de calidad aplicada: calibración ISO/IEC 17025, calidad ISO 9001 (NCs),
contratos y garantías, stock de repuestos, informes PDF y libro de certificados, paginación en
listados, interfaz responsive, esquemas versionados, copias de seguridad automáticas con
verificación de integridad, **PWA instalable con modo offline** (app shell + lecturas en caché),
**notificaciones push (Web Push)**, **códigos QR** en equipos y avisos públicos,
**escaneo QR con cámara**, y **API pública v1 + webhooks firmados** para integración
con sistemas externos (BIE/HIS/BI).

**v0.3 en curso**:
- ✅ **Multi-centro / multi-tenant** (tanda 5): aislamiento por centro en todas las rutas,
  superadmin global con selector de centro y cabecera `X-Centro`.
- ✅ **Integración ERP** (tanda 6): maestro de proveedores, órdenes de compra numeradas por
  centro con recepción parcial y webhook `po.received`, y exportación contable en CSV/JSON
  por la API pública (equipos, OTs completadas y consumos de repuestos).
- ✅ **Tanda 7**: **borrado de centros** desde Configuración (solo si están vacíos, con el
  histórico clínico intacto), **modo oscuro corregido** (estados interactivos y variantes
  `dark:*` que no llegaban a aplicarse) y **trabajo de rendimiento**: informe de concurrencia
  con `scripts/loadtest.mjs`, agregación en SQL del dashboard, índices, `ANALYZE` y rate limit
  configurable (`RATE_LIMIT_MAX`). Detalle en `docs/RENDIMIENTO.md`.
- ✅ **Tanda 8**: **retención de logs configurable** (`NOTIFICATIONS_RETENTION_DAYS` para
  notificaciones leídas, `AUDIT_RETENTION_DAYS=0` por defecto por trazabilidad ISO 9001),
  con poda idempotente cada 6 h; `/api/alerts`, el libro de certificados y el informe de
  coste por equipo reescritos con agregados y `COUNT(*)` en SQL, y la **migración 0009**
  (9 índices para pendientes, certificados y TCO).
- ✅ **Tanda 9** (endurecimiento): **CSP estricta en producción**, **rate limit de login por
  cuenta y por cuenta+IP** (además del límite por IP), **health check real** (ping a la BD +
  espacio de `/uploads`), **apagado ordenado** (`SIGTERM` cierra Fastify y SQLite), **ETag +
  304** en la API, **transacciones atómicas** en cierre de OT, recepción de OC y consumo de
  repuestos, contratos/`share`/historiales paginados en SQL, scheduler que no puede tumbar el
  proceso y **migración 0010** (11 índices). Detalle en `docs/RENDIMIENTO.md`.
- ☐ **Modelo SaaS** con self-host free (pendiente).

Detalle con estado por módulo en `docs/ESPECIFICACION.md`.