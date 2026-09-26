import type { FastifyInstance } from "fastify";
import { and, asc, desc, eq, ne, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, now, addDays } from "../db/client.ts";
import { equipment, workOrders, testResults, serviceRequests, pmSchedules } from "../db/schema.ts";
import { equipmentInputSchema } from "@biomed/shared";
import { requireAuth, requireRole, requireCenter, scopeByCenter } from "../auth.ts";
import { audit } from "../lib/audit.ts";

// Columnas ordenables del listado (whitelist: nunca se interpola entrada del usuario)
const SORTABLE_KEYS = ["name", "brand", "model", "department", "riskClass", "status", "serial"] as const;
const SORTABLE = {
  name: equipment.name,
  brand: equipment.brand,
  model: equipment.model,
  department: equipment.department,
  riskClass: equipment.riskClass,
  status: equipment.status,
  serial: equipment.serial,
} as const;

export async function equipmentRoutes(app: FastifyInstance) {
  // Listado con búsqueda y filtros (por defecto oculta los equipos dados de baja).
  // Paginación server-side cuando se pasa `page`; sin `page` devuelve el array
  // completo con el orden histórico (departamento + nombre) para los selects
  // y flujos que necesitan todo el catálogo.
  app.get("/api/equipment", { preHandler: requireAuth }, async (req) => {
    const q = z.object({
      q: z.string().optional(),
      department: z.string().optional(),
      status: z.string().optional(),
      riskClass: z.string().optional(),
      // "false" permanece false en vez de pasar a true (z.coerce.boolean)
      includeBaja: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
      page: z.coerce.number().int().min(1).optional(),
      pageSize: z.coerce.number().int().min(1).max(500).default(50),
      sort: z.string().optional(),
      dir: z.enum(["asc", "desc"]).default("asc"),
    }).parse(req.query);

    const conds = [];
    if (!q.includeBaja) conds.push(ne(equipment.status, "baja"));
    if (q.q) {
      // Escapa comodines SQL (% y _) para que la búsqueda sea literal
      const p = `%${q.q.toLowerCase().replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      conds.push(
        or(
          sql`lower(${equipment.name}) LIKE ${p} ESCAPE '\\'`,
          sql`lower(${equipment.brand}) LIKE ${p} ESCAPE '\\'`,
          sql`lower(${equipment.model}) LIKE ${p} ESCAPE '\\'`,
          sql`lower(${equipment.serial}) LIKE ${p} ESCAPE '\\'`,
          sql`lower(${equipment.inventoryNo}) LIKE ${p} ESCAPE '\\'`
        )!
      );
    }
    if (q.department) conds.push(eq(equipment.department, q.department));
    if (q.status) conds.push(eq(equipment.status, q.status as never));
    if (q.riskClass) conds.push(eq(equipment.riskClass, q.riskClass as never));
    // Tanda 5: aislamiento entre centros (superadmin sin X-Centro ve todo)
    conds.push(scopeByCenter(equipment.centerId, req));

    const base = conds.length ? db.select().from(equipment).where(and(...conds)) : db.select().from(equipment);
    const validSort = q.sort && (SORTABLE_KEYS as readonly string[]).includes(q.sort);
    const order = validSort
      ? q.dir === "desc"
        ? desc(SORTABLE[q.sort as (typeof SORTABLE_KEYS)[number]])
        : asc(SORTABLE[q.sort as (typeof SORTABLE_KEYS)[number]])
      : null;

    // Sin `page`: forma legacy, array completo con el orden histórico
    if (q.page == null) {
      const rows = base.all();
      return rows.sort((a, b) => a.department.localeCompare(b.department) || a.name.localeCompare(b.name));
    }

    const countBase = db
      .select({ n: sql<number>`count(*)` })
      .from(equipment)
      .where(conds.length ? and(...conds) : undefined);
    const total = countBase.get()?.n ?? 0;
    const items = order
      ? base.orderBy(order).limit(q.pageSize).offset((q.page - 1) * q.pageSize).all()
      : base.orderBy(asc(equipment.department), asc(equipment.name)).limit(q.pageSize).offset((q.page - 1) * q.pageSize).all();
    return { items, total, page: q.page, pageSize: q.pageSize };
  });

  // Departamentos disponibles (para filtros)
  app.get("/api/equipment/departments", { preHandler: requireAuth }, async (req) => {
    const rows = req.centerId == null
      ? db.select({ department: equipment.department }).from(equipment).all()
      : db.select({ department: equipment.department }).from(equipment).where(eq(equipment.centerId, req.centerId)).all();
    return [...new Set(rows.map((r) => r.department))].sort();
  });

  app.get("/api/equipment/:id", { preHandler: requireAuth }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const row = db.select().from(equipment).where(eq(equipment.id, id)).get();
    if (!row) return reply.code(404).send({ error: "Equipo no encontrado" });
    // Aislamiento: un usuario de otro centro no ve equipos ajenos
    if (req.centerId != null && row.centerId !== req.centerId) return reply.code(404).send({ error: "Equipo no encontrado" });
    return row;
  });

  // Historial completo de un equipo: OTs + tests + avisos
  app.get("/api/equipment/:id/history", { preHandler: requireAuth }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const eqRow = db.select().from(equipment).where(eq(equipment.id, id)).get();
    if (!eqRow) return reply.code(404).send({ error: "Equipo no encontrado" });
    if (req.centerId != null && eqRow.centerId !== req.centerId) return reply.code(404).send({ error: "Equipo no encontrado" });
    const workOrdersRows = db.select().from(workOrders).where(eq(workOrders.equipmentId, id)).all();
    const tests = db.select().from(testResults).where(eq(testResults.equipmentId, id)).all();
    const requests = db.select().from(serviceRequests).where(eq(serviceRequests.equipmentId, id)).all();
    return {
      equipment: eqRow,
      workOrders: workOrdersRows.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      tests: tests.sort((a, b) => b.testedAt.localeCompare(a.testedAt)),
      requests: requests.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  });

  // Expediente completo (informe de auditoría / certificado de vida del equipo)
  app.get("/api/equipment/:id/report", { preHandler: requireAuth }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const eqRow = db.select().from(equipment).where(eq(equipment.id, id)).get();
    if (!eqRow) return reply.code(404).send({ error: "Equipo no encontrado" });
    if (req.centerId != null && eqRow.centerId !== req.centerId) return reply.code(404).send({ error: "Equipo no encontrado" });

    const wos = db.select().from(workOrders).where(eq(workOrders.equipmentId, id)).all();
    const tests = db.select().from(testResults).where(eq(testResults.equipmentId, id)).all();
    const requests = db.select().from(serviceRequests).where(eq(serviceRequests.equipmentId, id)).all();
    const pms = db
      .select({ id: pmSchedules.id, equipmentId: pmSchedules.equipmentId, equipmentName: equipment.name, title: pmSchedules.title, intervalDays: pmSchedules.intervalDays, lastRun: pmSchedules.lastRun, nextDue: pmSchedules.nextDue, templateChecks: pmSchedules.templateChecks })
      .from(pmSchedules)
      .innerJoin(equipment, eq(pmSchedules.equipmentId, equipment.id))
      .where(eq(pmSchedules.equipmentId, id))
      .all();

    const completed = wos.filter((w) => w.closedAt);
    const nextPm = pms.filter((p) => p.nextDue).sort((a, b) => a.nextDue.localeCompare(b.nextDue))[0];

    return {
      equipment: eqRow,
      pm: pms,
      workOrders: wos.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      tests: tests.sort((a, b) => b.testedAt.localeCompare(a.testedAt)),
      requests: requests.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      totals: {
        cost: completed.reduce((acc, w) => acc + (w.cost ?? 0), 0),
        hours: wos.reduce((acc, w) => acc + (w.hours ?? 0), 0),
        lastWorkAt: completed.map((w) => w.closedAt).sort().reverse()[0] ?? null,
        nextPmDue: nextPm?.nextDue ?? null,
      },
    };
  });

  app.post("/api/equipment", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    if (requireCenter(req, reply)) return;
    const body = equipmentInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const row = db.insert(equipment).values({ ...body.data, centerId: req.centerId!, createdAt: now() }).returning().get();
    audit(req.authUser!.name, "equipo_creado", "equipment", row.id, { name: row.name, inventoryNo: row.inventoryNo });
    return reply.code(201).send(row);
  });

  app.put("/api/equipment/:id", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const body = equipmentInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos" });
    const existing = db.select().from(equipment).where(eq(equipment.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Equipo no encontrado" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Equipo no encontrado" });
    const row = db.update(equipment).set({ ...body.data }).where(eq(equipment.id, id)).returning().get();
    audit(req.authUser!.name, "equipo_editado", "equipment", id, { name: row.name });
    return row;
  });

  // Baja blanda: archiva el equipo (status "baja") conservando su expediente.
  // El historial (OTs, tests, avisos, certificados) se mantiene por requisito normativo.
  app.delete("/api/equipment/:id", { preHandler: requireRole("admin") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const existing = db.select().from(equipment).where(eq(equipment.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Equipo no encontrado" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Equipo no encontrado" });
    if (existing.status === "baja") return reply.code(409).send({ error: "El equipo ya está dado de baja" });
    const row = db.update(equipment).set({ status: "baja" }).where(eq(equipment.id, id)).returning().get();
    audit(req.authUser!.name, "equipo_dado_de_baja", "equipment", id, { name: existing.name });
    return { ok: true, status: row.status };
  });

  // Reactivar un equipo archivado (vuelve a estado operativo)
  app.post("/api/equipment/:id/reactivate", { preHandler: requireRole("admin") }, async (req, reply) => {
    const { id } = z.object({ id: z.coerce.number().int() }).parse(req.params);
    const existing = db.select().from(equipment).where(eq(equipment.id, id)).get();
    if (!existing) return reply.code(404).send({ error: "Equipo no encontrado" });
    if (req.centerId != null && existing.centerId !== req.centerId) return reply.code(404).send({ error: "Equipo no encontrado" });
    if (existing.status !== "baja") return reply.code(409).send({ error: "El equipo no está dado de baja" });
    const row = db.update(equipment).set({ status: "operativo" }).where(eq(equipment.id, id)).returning().get();
    audit(req.authUser!.name, "equipo_reactivado", "equipment", id, { name: existing.name });
    return row;
  });

  // Importación masiva desde CSV (cabecera flexible en español/inglés)
  app.post("/api/equipment/import", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const part = await req.file({ limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
    if (!part) return reply.code(400).send({ error: "No se pudo leer el archivo CSV" });
    const buf = await part.toBuffer();
    const text = buf.toString("utf8").replace(/^\uFEFF/, "");
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) return reply.code(400).send({ error: "El CSV debe tener cabecera y al menos una fila de datos" });

    const delim = lines[0].includes(";") ? ";" : ",";
    const splitLine = (l: string) => l.split(delim).map((c) => c.trim().replace(/^"|"$/g, ""));
    const headers = splitLine(lines[0]).map(normalizeHeader);

    const col = (names: string[]): number => {
      for (const n of names) {
        const i = headers.indexOf(n);
        if (i >= 0) return i;
      }
      return -1;
    };
    const iNombre = col(["nombre", "name", "equipo"]);
    const iMarca = col(["marca", "brand"]);
    const iModelo = col(["modelo", "model"]);
    const iSerie = col(["serie", "serial", "nserie"]);
    const iInv = col(["inventario", "inventory", "numinventario", "nroinventario", "inventoryno"]);
    const iCat = col(["categoria", "category"]);
    const iRiesgo = col(["riesgo", "claseriesgo", "riskclass"]);
    const iEstado = col(["estado", "status"]);
    const iSrv = col(["servicio", "department", "servicioubicacion"]);
    const iLoc = col(["ubicacion", "location", "ubicacionfisica"]);
    const iProv = col(["proveedor", "provider"]);
    const iCompra = col(["fechacompra", "purchasedate", "compra"]);
    const iGarantia = col(["garantiahasta", "warrantyuntil", "garantia"]);
    const iNotes = col(["notas", "notes"]);

    if (iNombre < 0 || iMarca < 0 || iModelo < 0 || iSerie < 0) {
      return reply.code(400).send({ error: "El CSV necesita columnas: nombre, marca, modelo y serie" });
    }

    const existingSerials = new Set(
      (req.centerId == null
        ? db.select({ serial: equipment.serial }).from(equipment).all()
        : db.select({ serial: equipment.serial }).from(equipment).where(eq(equipment.centerId, req.centerId)).all()
      ).map((e) => e.serial.toLowerCase())
    );
    const errors: Array<{ fila: number; mensaje: string }> = [];

    for (let idx = 1; idx < lines.length; idx++) {
      const filaNum = idx + 1;
      const cells = splitLine(lines[idx]);
      const v = (i: number) => (i >= 0 ? cells[i] ?? "" : "");
      const nombre = v(iNombre);
      const serie = v(iSerie);

      if (!nombre || !serie) {
        errors.push({ fila: filaNum, mensaje: "Faltan nombre o serie" });
        continue;
      }
      if (existingSerials.has(serie.toLowerCase())) {
        errors.push({ fila: filaNum, mensaje: `Serie ya registrada: ${serie}` });
        continue;
      }

      const riesgoNorm = normalizeHeader(v(iRiesgo));
      const estadoNorm = normalizeHeader(v(iEstado));
      const payload = {
        name: nombre,
        brand: v(iMarca),
        model: v(iModelo),
        serial: serie,
        inventoryNo: v(iInv) || null,
        category: v(iCat) || "General",
        riskClass: riesgoNorm === "alto" ? "alto" : riesgoNorm === "bajo" ? "bajo" : "medio",
        status: estadoNorm === "averiado" ? "averiado" : estadoNorm === "enmantenimiento" || estadoNorm === "mantenimiento" ? "en_mantenimiento" : estadoNorm === "baja" ? "baja" : "operativo",
        department: v(iSrv) || "—",
        location: v(iLoc) || "—",
        gmdn: null,
        umdns: null,
        provider: v(iProv) || null,
        purchaseDate: v(iCompra) || null,
        warrantyUntil: v(iGarantia) || null,
        notes: v(iNotes) || null,
      };
      const parsed = equipmentInputSchema.safeParse(payload);
      if (!parsed.success) {
        errors.push({ fila: filaNum, mensaje: parsed.error.issues[0]?.message ?? "Datos inválidos" });
        continue;
      }
      db.insert(equipment).values({ ...parsed.data, centerId: req.centerId!, createdAt: now() }).run();
      existingSerials.add(serie.toLowerCase());
    }

    const creados = lines.length - 1 - errors.length;
    audit(req.authUser!.name, "equipos_importados", "equipment", null, {
      archivo: part.filename,
      totales: lines.length - 1,
      creados,
      errores: errors.length,
    });
    return { creados, totales: lines.length - 1, errores: errors };
  });
}

function normalizeHeader(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}