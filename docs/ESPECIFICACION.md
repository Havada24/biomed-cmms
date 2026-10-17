# Biomed CMMS — Especificación del producto

> Gestión de mantenimiento de equipos electromédicos a nivel de los CMMS del mercado,
> con mejoras orientadas a la normativa española y la usabilidad del técnico de electromedicina.

## 1. Propuesta de valor

Los CMMS del mercado (TINC, Neovero, FSI, EQ2, BioMantenimiento…) son caros (SaaS ~150$/mes),
genéricos, atrapados al hardware de test del fabricante (Med-eBase solo con Rigel, OneQA solo con Fluke)
y no cumplen la normativa española (UNE-EN 62353, RD 1616/2009) de serie.

**Biomed CMMS** resuelve eso:
- Cumplimiento normativo español (UNE-EN 62353, RD 1616/2009, ISO 9001) integrado.
- Importación de resultados de test **de cualquier fabricante** (Rigel, Fluke, BC Biomedical, Gometrics…)
  mediante un formato neutro (CSV/JSON mapeable).
- Accesible al bolsillo de un departamento de hospital (self-hosted, sin licencias por usuario).
- Pensado desde el **puesto del técnico**: móvil-first, QR por equipo, trabajo en campo.

## 2. Roles de usuario

| Rol | Permisos |
|---|---|
| `admin` | Todo + gestión de usuarios, config, informes de auditoría |
| `tecnico` | Órdenes de trabajo, inventario, PM, resultados de test, certificados |
| `enfermeria` | Abrir avisos de avería, ver estado de sus avisos, consultar equipos de su servicio |

## 3. Módulos

> Estado por módulo: ✅ implementado · 🚧 en desarrollo · ☐ planificado.

### 3.1 Inventario de equipos ✅
- Ficha completa: nombre, marca, modelo, nº serie, categoría, clase de riesgo, ubicación, servicio,
  fecha adquisición, garantía, proveedor, nº de inventario, nomenclatura **GMDN/UMDNS (ECRI)**.
- Estado: `operativo`, `averiado`, `en mantenimiento`, `fuera de servicio`, `baja`.
- Búsqueda, filtros y paginación/ordenación server-side + **etiqueta QR** descargable por equipo (PDF imprimible).
- **Import/export CSV** del parque (con validación en lote y camino de error).

### 3.2 Mantenimiento preventivo (PM) ✅
- Plantilla de PM por tipo de equipo (lista de comprobaciones: seguridad eléctrica, funcionales, visual).
- Programación por periodicidad (días) o por riesgo.
- Generación automática de órdenes de trabajo al vencer.
- Semaforización: al día / próximo / vencido (con % de cumplimiento) y calendario PM.
- **Riesgo del equipo** (alto/medio/bajo) ajusta frecuencia, según RD 1616/2009.

### 3.3 Órdenes de trabajo ✅
- Tipos: `preventiva`, `correctiva`, `inspeccion`, `instalacion`, `retirada`.
- Prioridades y estados: `pendiente`, `asignada`, `en curso`, `en espera de pieza`, `completada`, `cancelada`.
- Historial completo, costes (piezas + horas), firmas digitales, checklist por plantilla y adjuntos.
- KPIs: **MTBF**, **MTTR**, % PM cumplido.
- **Import/export CSV** de órdenes y etiqueta imprimible de OT.

### 3.4 Avisos de avería (portal enfermería) ✅
- Formulario público por QR: equipo + incidencia descriptiva (respuesta uniforme, sin oráculo de inventario).
- Genera OT correctiva automáticamente. Historial por equipo visible.

### 3.5 Verificación de seguridad eléctrica (UNE-EN 62353) ✅
- Formatos de test listos: resistencia de tierra, corrientes de fuga (directa/diferencial),
  aislamiento, potencia (6 plantillas sembradas por defecto).
- Resultado: `aprobado` / `no aprobado`, con valores medidos, método y fecha.
- Importación desde analizadores con **mapeo de columnas** y certificado PDF por equipo.
- **Libro de certificados** (registro anual imprimible) con paginación.

### 3.6 Informes, auditoría y trazabilidad ✅
- Informe de vida del equipo, informe del programa de mantenimiento e informe anual RD 1616/2009 (verificaciones por servicio).
- Registro de auditoría (quién, qué, cuándo) con filtros y paginación.
- **Enlace compartido temporal** para auditor externo (parque, informe anual y libro de certificados).
- Export CSV de inventario, repuestos y órdenes.

### 3.7 KPIs (dashboard) ✅
- % cumplimiento PM, MTBF, MTTR, OTs abiertas, avisos pendientes, stock bajo mínimo y panel de pendientes priorizado.
- Todos los indicadores se calculan con agregados SQL (`GROUP BY`, `AVG`, `SUM(CASE)`, ventanas
  `LAG`): cargar tablas enteras para agregar en memoria degradaba linealmente con el volumen
  (47 ms/petición con 19.000 avisos). Coste objetivo < 10 ms; techo y cifras en `docs/RENDIMIENTO.md`.

### 3.8 Repuestos y consumibles ✅
- Stock con mínimo de reposición (semáforo "bajo mínimo"), coste unitario y ubicación.
- Uso por OT y reposición por pedido de compra; historial de consumos por repuesto.
- Paginación y ordenación server-side; alerta de stock bajo mínimo.

### 3.12 Compras y proveedores (ERP) ✅
- Maestro de proveedores por centro: razón social, CIF único, contacto, email/teléfono,
  dirección y baja lógica; reutilizable en contratos y pedidos de compra.
- Órdenes de compra numeradas `OC-<año>-<NNN>` por centro, con proveedor, centro de coste
  (servicio presupuestario), fecha prevista y notas.
- Recepción total o **parcial** (estado `recibido_parcial`): la cantidad recibida sube el
  stock y queda auditada; la recepción completa emite el webhook `po.received`.
- Exportación contable por la **API pública** (`/api/public/v1/export/…` en CSV o JSON):
  fichas de equipo, OTs completadas con coste y consumos de repuestos, aisladas por el
  centro de la clave (`bcm_…`).

### 3.9 Contratos y garantías ✅
- Mantenimiento externo, garantías ampliadas y servicios técnicos.
- Agenda de vencimientos (0-30 / 30-60 / 60-90 días y vencidos) con aviso.

### 3.10 Calibración de instrumentos (ISO/IEC 17025) ✅
- Instrumentos y patrones del servicio, estado al día / próximo / vencido.
- Registro de eventos de calibración y **certificado PDF** por evento.

### 3.11 Calidad ISO 9001 (no conformidades) ✅
- Ciclo abrir → investigar → cerrar (con eficacia `eficaz`/`no_eficaz`).
- Generación automática de NC desde verificaciones 62353 no aprobadas y desde OTs.

## 4. Pilas tecnológicas

| Capa | Tecnología |
|---|---|
| FE | React 19 + TypeScript + Vite + Tailwind 4 + TanStack Query + React Router |
| API | Node 22 + Fastify 5 + TypeScript + Drizzle ORM |
| BD | SQLite (better-sqlite3) local; migrable a PostgreSQL para producción |
| Auth | JWT + bcrypt, roles; revocación de tokens por `token_version` |
| PDF | jsPDF (certificados) + vistas de impresión CSS (informes) |
| Validación | Zod en `packages/shared` (contratos compartidos FE/API) |
| Testing/CI | Vitest (API, BD aislada por worker) + GitHub Actions (jobs API y Web) |
| PWA | vite-plugin-pwa + Workbox (precache del shell, NetworkFirst para lecturas `/api`) + Web Push (web-push, suscripciones `push_subscriptions`) |
| Extras | QR (react-qr-code + lector jsQR con cámara), Nodemailer (SMTP), rate-limit, helmet + CSP, webhooks con firma HMAC-SHA256 (node:crypto, fetch con timeout) |

## 5. Roadmap (estado 2026-09)

### MVP ✅ (completado)
1. ✅ Auth + roles
2. ✅ Inventario + QR + import/export CSV
3. ✅ PM con generación de OTs + calendario
4. ✅ Órdenes de trabajo + avisos (portal público)
5. ✅ Resultados de test + import CSV + certificados + libro
6. ✅ Dashboard KPIs

### Vuelta de calidad ✅ (completado)
1. ✅ Moneda RD$ en toda la interfaz
2. ✅ Seguridad: IDOR, uploads con magic bytes, rate-limit, CORS allowlist, SMTP enmascarado, último admin, tokens revocables
3. ✅ Calidad operativa: refactor testable (`buildApp`), suite de tests, pruebas + CI en GitHub Actions
4. ✅ Esquema versionado (journal `schema_migrations`) y copias de seguridad automáticas con verificación de integridad
5. ✅ Paginación server-side (equipos, repuestos) y client-side (contratos, calibración)
6. ✅ Responsive móvil/tablet (drawer de navegación, tablas con scroll horizontal)
7. ✅ Rendimiento: code-splitting por rutas (`lazy()` + `Suspense`); la carga inicial pasa de 739 kB a ~102 kB (28.9 kB gzip) y jsPDF queda aislado en su propio chunk bajo demanda
8. ✅ Escaneo QR por cámara en la app: botón "Escanear" (móvil y escritorio) abre un lector con la cámara trasera (jsQR) y alternativa de subir foto del QR; identifica el equipo y abre su ficha. CSP y Permissions-Policy de producción ajustados para permitir la cámara

### v0.2 ✅ (completado)
- ✅ Informes de auditoría PDF descargables (jsPDF + impresión)
- ✅ Módulo de calibración (ISO/IEC 17025) con certificados
- ✅ App móvil PWA offline: manifest + iconos (instalable), service worker con precache del shell
  y caché NetworkFirst de lecturas `/api` (red primero), aviso "Sin conexión", actualización
  automática (`registerType: autoUpdate`) y caché correcta en nginx (sw sin caché, assets immutables)
- ✅ Notificaciones push (Web Push): toggle "Activar notificaciones" en el menú lateral; al crearse un
  aviso de avería o asignarse una OT se notifica al técnico/admin aunque la app esté cerrada.
  SW con `push`/`notificationclick` (inyectado con `injectManifest`). VAPID opcional (`.env`); sin él,
  el toggle se oculta y no se envía nada sin romper nada.
- ✅ API pública v1 + webhooks (migración 0003): claves `bcm_…` de solo lectura para
  integración externa (equipos y OTs) con rate-limit; webhooks firmados HMAC-SHA256
  (`X-Biomed-Event`, `X-Biomed-Signature`) para `wo.completed`, `aviso.created`,
  `parts.low_stock` y `nc.created`, con contadores y envío de prueba. UI en
  Configuración → Integraciones.

### v0.3 (mercado) 🚧 en curso
- ✅ **Multi-centro / multi-tenant** (tanda 5): cada centro tiene equipos, OTs, PM, repuestos,
  contratos, NCs, ajustes y datos propios; usuarios con `center_id` obligatorio; superadmin
  global (primer admin promovido automáticamente en la migración 0005 / `npm run db:bootstrap`)
  con selector de centro y cabecera `X-Centro`. Aislamiento verificado por tests
  (`multicentro.test.ts`, `erp.test.ts`).
- ✅ **Integración con ERP** (tanda 6): maestro de proveedores por centro (CIF único),
  órdenes de compra numeradas `OC-<año>-<NNN>` por centro con proveedor, centro de coste,
  fecha prevista y recepción parcial/total (reposición de stock + webhook `po.received`), y
  exportación contable por la API pública (`/api/public/v1/export/equipment|work-orders|consumptions`
  en CSV/JSON, aislada por la clave). Contratos pueden enlazar proveedor del maestro.
  Aislamiento y reglas verificados por tests (`erp.test.ts`, 13 casos).
- ✅ **Tanda 7 (robustez y acabado)**:
  - **Centros borrables** por el superadmin desde Configuración, solo si están vacíos
    (el histórico clínico no se destruye): `DELETE /api/centers/:id` responde 404/400/409 con el
    desglose de uso. Detección de uso por catálogo SQLite, así que cubre tablas nuevas.
  - **Modo oscuro corregido**: las reglas de paleta de `index.css` iban sin capa y ganaban a
    todas las utilidades de Tailwind; ahora llevan guarda `:not(:where([class*="dark:…"]))`,
    existen reglas de `:hover`/`:focus` (antes muertos en oscuro) y la escala de texto se
    reajusta (sidebar y rótulos secundarios AA). Auditoría de contraste: 0 fallos en 9 páginas.
  - **Rendimiento y concurrencia**: informe con mediciones reales y recomendaciones
    (`docs/RENDIMIENTO.md`, reproducible con `scripts/loadtest.mjs`): ~300 req/s de mezcla
    realista con cero errores (≈150 usuarios activos simultáneos por proceso). Correcciones
    incluidas: agregación en SQL del dashboard y del panel de notificaciones, `read-all` en un
    único UPDATE, 14 índices (migraciones 0006–0007) y `ANALYZE` (0008); rate limit global
    configurable con `RATE_LIMIT_MAX`.
- ☐ Modelo SaaS con self-host free

## 6. Modelo de datos (resumen)

Núcleo: `users`, `equipment`, `work_orders`, `wo_checklist_items`, `service_requests`,
`pm_schedules`, `test_results`, `audit_log`, `notifications`.

Módulos añadidos:

- **Verificación 62353:** `test_templates` (+ checks), `certificates`
- **Repuestos/stock:** `parts`, `part_usages`, `purchase_orders`
- **Contratos:** `contracts`
- **Calibración:** `calibration_instruments`, `calibration_events`
- **Calidad:** `non_conformities`
- **Operativos:** `attachments`, `share_links`, `app_settings`,
  `push_subscriptions` (Web Push por usuario), `api_keys` (solo hash + prefijo de la
  clave público), `webhook_subscriptions` (URL, eventos, secreto de firma y contadores),
  `schema_migrations` (journal de migraciones, creado por `migrate.ts`)

Ver `apps/api/src/db/schema.ts`; las migraciones versionadas viven en `apps/api/src/db/migrate.ts`.