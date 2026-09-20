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

### 3.1 Inventario de equipos
- Ficha completa: nombre, marca, modelo, nº serie, categoría, clase de riesgo, ubicación, servicio,
  fecha adquisición, garantía, proveedor, nº de inventario, nomenclatura **GMDN/UMDNS (ECRI)**.
- Estado: `operativo`, `averiado`, `en mantenimiento`, `fuera de servicio`, `baja`.
- Búsqueda y filtros por todo campo + escaneo QR.
- **Etiqueta QR** descargable por equipo (PDF imprimible).

### 3.2 Mantenimiento preventivo (PM)
- Plantilla de PM por tipo de equipo (lista de comprobaciones: seguridad eléctrica, funcionales, visual).
- Programación por periodicidad (días) o por riesgo.
- Generación automática de órdenes de trabajo al vencer.
- Semaforización: al día / próximo / vencido (con % de cumplimiento).
- **Riesgo del equipo** (alto/medio/bajo) ajusta frecuencia, según RD 1616/2009.

### 3.3 Órdenes de trabajo
- Tipos: `preventiva`, `correctiva`, `inspeccion`, `instalacion`, `retirada`.
- Prioridades y estados: `pendiente`, `asignada`, `en curso`, `en espera de pieza`, `completada`, `cancelada`.
- Historial completo, costes (piezas + horas), firmas digitales.
- KPIs: **MTBF**, **MTTR**, % PM cumplido.

### 3.4 Avisos de avería (portal enfermería)
- Formulario público por QR: equipo + incidencia descriptiva.
- Genera OT correctiva automáticamente. Historial por equipo visible.

### 3.5 Verificación de seguridad eléctrica (UNE-EN 62353)
- Formatos de test listos: resistencia de tierra, corrientes de fuga (directa/diferencial),
  aislamiento, potencia.
- Resultado: `aprobado` / `no aprobado`, con valores medidos, método y fecha.
- Importación desde analizadores (Rigel 62353+, Fluke, etc.) con **mapeo de columnas** (CSV).
- Certificado imprimible por equipo + lote.

### 3.6 Informes y auditoría
- Informe de vida del equipo (todo el historial en un PDF).
- Informe de cumplimiento del programa de mantenimiento (tipo auditoría ISO 9001).
- Export CSV de inventario y órdenes.

### 3.7 KPIs (dashboard)
- % cumplimiento PM, MTBF, MTTR, OTs abiertas, avisos pendientes, coste de mantenimiento por servicio.

## 4. Pilas tecnológicas

| Capa | Tecnología |
|---|---|
| FE | React 19 + TypeScript + Vite + Tailwind 4 + TanStack Query + React Router |
| API | Node 22 + Fastify 5 + TypeScript + Drizzle ORM |
| BD | SQLite (better-sqlite3) local; migrable a PostgreSQL para producción |
| Auth | JWT + bcrypt, roles |
| Extras | QR (react-qr-code), PDF por impresión CSS, Zod en `packages/shared` |

## 5. Roadmap

### MVP (ahora)
1. Auth + roles
2. Inventario + QR
3. PM con generación de OTs
4. Órdenes de trabajo + avisos
5. Resultados de test + import CSV + certificado
6. Dashboard KPIs

### v0.2
- Informes de auditoría PDF descargables
- App móvil PWA offline
- Módulo de calibración (ISO/IEC 17025)

### v0.3 (mercado)
- Multi-centro / multi-tenant
- API pública + webhooks
- Integración con ERP/historia clínica
- Modelo SaaS con self-host free

## 6. Modelo de datos (resumen)

`users`, `equipment`, `pm_templates`, `pm_schedules`, `work_orders`, `service_requests`,
`test_results`, `audit_log` — ver `apps/api/src/db/schema.ts`.