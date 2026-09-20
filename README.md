# 🏥 Biomed CMMS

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

## Estado

MVP en desarrollo — ver `docs/ESPECIFICACION.md` para el roadmap.