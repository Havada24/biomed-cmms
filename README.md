# 🏥 Biomed CMMS

[![CI](https://github.com/Havada24/biomed-cmms/actions/workflows/ci.yml/badge.svg)](https://github.com/Havada24/biomed-cmms/actions/workflows/ci.yml)

Sistema de gestión del mantenimiento de **equipos electromédicos** (CMMS/GMAO) para
departamentos de electromedicina, al nivel de los productos del mercado y orientado
a la normativa española.

## Stack

- **Frontend:** React 19 · TypeScript · Vite · Tailwind CSS 4 · TanStack Query · React Router
- **API:** Node 22 · Fastify 5 · TypeScript · Drizzle ORM
- **BD:** SQLite (`better-sqlite3`) local — migrable a PostgreSQL
- **Auth:** JWT + bcrypt (roles: `admin`, `tecnico`, `enfermeria`)

## Estructura

```
biomed-cmms/
├── apps/
│   ├── web/          # SPA React
│   └── api/          # API REST Fastify
├── packages/
│   └── shared/       # Schemas Zod + tipos compartidos
└── docs/
    └── ESPECIFICACION.md
```

## Desarrollo

```bash
npm install          # instala workspaces
npm run db:push      # crea/actualiza esquema SQLite
npm run db:seed      # carga datos de demostración
npm run dev          # API :4000 + Web :5173
```

Usuarios demo: `admin@demo.local` / `admin123` · `tecnico@demo.local` / `tecnico123`
(las credenciales solo se precargan en el formulario de login en **desarrollo**; en producción el formulario arranca vacío)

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
npm test               # suite vitest del API: 45 tests (BD aislada en /tmp, sin tocar la real)
npm run typecheck      # typecheck API + Web
```

Cubre dos suites:

- **Smoke (23):** health, login (éxito/fallo/rate-limit 10/min → 429), acceso protegido,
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

CI en GitHub Actions: job **API** (typecheck + tests) y job **Web** (typecheck + build SPA).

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
- La BD y los adjuntos persisten en el volumen `biomed-data`.
- La SPA se sirve como **PWA**: `sw.js`/`manifest.webmanifest`/`index.html` con `Cache-Control: no-cache`
  y `assets/*` (con hash) con caché larga e inmutable — ver `deploy/nginx.conf` y `deploy/security-headers.conf`.
- Los backups viven dentro de `data/backups/` del volumen; para restaurar:

  ```bash
  docker compose exec api npm run db:restore -- --yes
  ```

- Para el email (avisos y certificados) configura el SMTP desde *Configuración* de la app.

## Estado

**MVP completado** y vuelta de calidad aplicada: calibración ISO/IEC 17025, calidad ISO 9001 (NCs),
contratos y garantías, stock de repuestos, informes PDF y libro de certificados, paginación en
listados, interfaz responsive, esquemas versionados, copias de seguridad automáticas con
verificación de integridad y **PWA instalable con modo offline** (app shell + lecturas en caché).

Pendiente del roadmap: **v0.3** → multi-centro, API pública/webhooks, ERP.
Detalle con estado por módulo en `docs/ESPECIFICACION.md`.