import type { FastifyInstance } from "fastify";
import { and, desc, eq, gte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, now } from "../db/client.ts";
import { equipment, nonConformities, testResults } from "../db/schema.ts";
import { nextCode } from "./non-conformities.ts";
import { testResultInputSchema, testImportRow, testTemplateRunRow } from "@biomed/shared";
import { requireAuth, requireRole } from "../auth.ts";
import { audit } from "../lib/audit.ts";

/**
 * Cierre del bucle 62353 ↔ ISO 9001: una verificación de seguridad eléctrica
 * no conforme genera automáticamente una NC vinculada al equipo y lo deja como
 * averiado (no apto para uso) si estaba operativo.
 */
function ncFromFailedTest(eqId: number, testedAt: string, operator: string, method: string, notes?: string | null) {
  const eqRow = db.select().from(equipment).where(eq(equipment.id, eqId)).get();
  const row = db
    .insert(nonConformities)
    .values({
      code: nextCode(),
      title: `Verificación IEC 62353 no conforme — ${method}`,
      description: `El ensayo "${method}" del equipo ${eqRow?.name ?? `#${eqId}`} (${eqRow?.inventoryNo ?? eqRow?.serial ?? "—"}) supera el límite permitido.${notes ? ` Detalle: ${notes}` : ""}`,
      severity: "alta",
      source: "verificacion",
      equipmentId: eqId,
      workOrderId: null,
      state: "abierta",
      foundAt: testedAt,
      reportedBy: operator || "Sistema 62353",
      cause: null,
      action: null,
      correctiveOwner: null,
      correctiveDue: null,
      closedAt: null,
      closedBy: null,
      notes: null,
    })
    .returning()
    .get();
  audit(operator || "Sistema 62353", "nc_automatica_verificacion", "non_conformity", row.id, { code: row.code, equipmentId: eqId });
  if (eqRow && eqRow.status === "operativo") {
    db.update(equipment).set({ status: "averiado" }).where(eq(equipment.id, eqId)).run();
  }
}

export async function testRoutes(app: FastifyInstance) {
  app.get("/api/tests", { preHandler: requireAuth }, async (req) => {
    const q = z.object({
      equipmentId: z.coerce.number().int().optional(),
      q: z.string().optional(),
      page: z.coerce.number().int().min(1).default(1),
      pageSize: z.coerce.number().int().min(1).max(500).default(50),
    }).parse(req.query);
    const base = db.select({
      id: testResults.id,
      equipmentId: testResults.equipmentId,
      equipmentName: equipment.name,
      testedAt: testResults.testedAt,
      testerBrand: testResults.testerBrand,
      testerModel: testResults.testerModel,
      standard: testResults.standard,
      method: testResults.method,
      value: testResults.value,
      unit: testResults.unit,
      limit: testResults.limit,
      passed: testResults.passed,
      notes: testResults.notes,
      operator: testResults.operator,
    }).from(testResults).innerJoin(equipment, eq(testResults.equipmentId, equipment.id));

    const conds = [];
    if (q.equipmentId) conds.push(eq(testResults.equipmentId, q.equipmentId));
    if (q.q) {
      const p = `%${q.q.toLowerCase().replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      conds.push(
        or(
          sql`lower(${equipment.name}) LIKE ${p} ESCAPE '\\'`,
          sql`lower(${equipment.inventoryNo}) LIKE ${p} ESCAPE '\\'`,
          sql`lower(${testResults.method}) LIKE ${p} ESCAPE '\\'`,
          sql`lower(${testResults.operator}) LIKE ${p} ESCAPE '\\'`
        )!
      );
    }

    const filtered = conds.length ? base.where(and(...conds)) : base;
    // Total con count(*) sin materializar la tabla entera
    const countBase = db
      .select({ n: sql<number>`count(*)` })
      .from(testResults)
      .innerJoin(equipment, eq(testResults.equipmentId, equipment.id));
    const total = (conds.length ? countBase.where(and(...conds)) : countBase).get()?.n ?? 0;
    const items = filtered
      .orderBy(desc(testResults.testedAt))
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize)
      .all();
    return { items, total, page: q.page, pageSize: q.pageSize };
  });

  app.post("/api/tests", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const body = testResultInputSchema.safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const eqRow = db.select().from(equipment).where(eq(equipment.id, body.data.equipmentId)).get();
    if (!eqRow) return reply.code(400).send({ error: "Equipo inexistente" });
    const row = db.insert(testResults).values(body.data).returning().get();
    if (!row.passed) ncFromFailedTest(row.equipmentId, row.testedAt, row.operator, row.method, row.notes);
    audit(req.authUser!.name, "verificacion_registrada", "test", row.id, { equipmentId: row.equipmentId, method: row.method, passed: row.passed });
    return reply.code(201).send(row);
  });

  // Registrar varias pruebas de una vez (flujo por plantilla 62353)
  app.post("/api/tests/batch", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const body = z.object({ rows: z.array(testTemplateRunRow).min(1) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const eqId = body.data.rows[0].equipmentId;
    const eqRow = db.select().from(equipment).where(eq(equipment.id, eqId)).get();
    if (!eqRow) return reply.code(400).send({ error: "Equipo inexistente" });

    const inserted = [];
    for (const r of body.data.rows) {
      inserted.push(
        db.insert(testResults).values({
          equipmentId: r.equipmentId,
          testedAt: r.testedAt,
          testerBrand: r.testerBrand,
          testerModel: r.testerModel,
          standard: r.standard,
          method: r.method,
          value: r.value,
          unit: r.unit,
          limit: r.limit,
          passed: r.passed,
          notes: r.notes ?? r.label,
          operator: r.operator,
        }).returning().get()
      );
      if (!r.passed) ncFromFailedTest(eqId, r.testedAt, r.operator, r.method, r.notes ?? r.label);
    }
    audit(req.authUser!.name, "verificacion_plantilla", "test", eqId, {
      equipmentId: eqId,
      pruebas: inserted.length,
      aprobadas: inserted.filter((r) => r.passed).length,
    });
    return reply.code(201).send({ inserted: inserted.length, results: inserted });
  });

  // Importación masiva desde analizador (JSON ya normalizado por el frontend, CSV mapeado)
  app.post("/api/tests/import", { preHandler: requireRole("admin", "tecnico") }, async (req, reply) => {
    const body = z.object({ rows: z.array(testImportRow) }).safeParse(req.body);
    if (!body.success) return reply.code(400).send({ error: "Datos inválidos", details: body.error.flatten() });
    const { rows } = body.data;

    const eqIds = [...new Set(rows.map((r) => r.equipmentId))];
    const valid = new Set(
      db.select({ id: equipment.id }).from(equipment).where(sql`${equipment.id} IN (${sql.join(eqIds, sql`, `)})`).all().map((r) => r.id)
    );
    const skipped = rows.filter((r) => !valid.has(r.equipmentId)).length;
    const toInsert = rows.filter((r) => valid.has(r.equipmentId));

    // Dividir en lotes razonables
    const inserted: typeof testResults.$inferSelect[] = [];
    for (const r of toInsert) {
      inserted.push(
        db.insert(testResults).values({
          equipmentId: r.equipmentId,
          testedAt: r.testedAt,
          testerBrand: r.tester.split(" ")[0] || "importado",
          testerModel: r.tester.split(" ").slice(1).join(" ") || "importado",
          standard: "IEC/EN 62353",
          method: r.method,
          value: r.value,
          unit: r.unit,
          limit: r.limit,
          passed: r.passed,
          notes: r.notes,
          operator: r.operator,
        }).returning().get()
      );
      if (!r.passed) ncFromFailedTest(r.equipmentId, r.testedAt, r.operator, r.method, r.notes);
    }
    audit(req.authUser!.name, "importacion_tests", "test", toInsert[0]?.equipmentId ?? null, { imported: inserted.length, skipped });
    return { imported: inserted.length, skipped };
  });
}