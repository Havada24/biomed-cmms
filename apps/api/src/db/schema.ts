import { sqliteTable, integer, text, real, primaryKey } from "drizzle-orm/sqlite-core";

// ── Multi-centro (tanda 5) ──────────────────────────────────────────────────
// Cada centro es una entidad con su propio parque, órdenes, repuestos, ajustes,
// claves de API y webhooks. Los usuarios pertenecen a un centro (center_id) y
// `superadmin` marca al administrador global que gestiona los centros y puede
// actuar en cualquiera de ellos (cabecera X-Centro).
export const centers = sqliteTable("centers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  code: text("code").notNull().unique(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdAt: text("created_at").notNull(),
});

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  /** Login por usuario (el email queda como dato de contacto). */
  username: text("username").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["admin", "tecnico", "enfermeria"] }).notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  tokenVersion: integer("token_version").notNull().default(0),
  superadmin: integer("superadmin", { mode: "boolean" }).notNull().default(false),
  centerId: integer("center_id")
    .notNull()
    .default(1)
    .references(() => centers.id),
  createdAt: text("created_at").notNull(),
});

export const pushSubscriptions = sqliteTable("push_subscriptions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: text("created_at").notNull(),
});

export const apiKeys = sqliteTable("api_keys", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  // Nunca se guarda la clave en claro: solo su SHA-256 + un prefijo para identificarla.
  keyHash: text("key_hash").notNull().unique(),
  keyPrefix: text("key_prefix").notNull(),
  createdBy: text("created_by").notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  lastUsedAt: text("last_used_at"),
  centerId: integer("center_id")
    .notNull()
    .default(1)
    .references(() => centers.id),
  createdAt: text("created_at").notNull(),
});

export const webhookSubscriptions = sqliteTable("webhook_subscriptions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  url: text("url").notNull(),
  // JSON array con los eventos suscritos (wo.completed, aviso.created, parts.low_stock, nc.created)
  events: text("events").notNull(),
  // Secreto compartido para firmar con HMAC-SHA256: X-Biomed-Signature
  secret: text("secret").notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  createdBy: text("created_by").notNull(),
  lastTriggeredAt: text("last_triggered_at"),
  lastStatus: integer("last_status"),
  succeededCount: integer("succeeded_count").notNull().default(0),
  failedCount: integer("failed_count").notNull().default(0),
  centerId: integer("center_id")
    .notNull()
    .default(1)
    .references(() => centers.id),
  createdAt: text("created_at").notNull(),
});

export const equipment = sqliteTable("equipment", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  brand: text("brand").notNull(),
  model: text("model").notNull(),
  serial: text("serial").notNull(),
  inventoryNo: text("inventory_no"),
  category: text("category").notNull(),
  riskClass: text("risk_class", { enum: ["alto", "medio", "bajo"] }).notNull(),
  status: text("status", {
    enum: ["operativo", "averiado", "en_mantenimiento", "fuera_de_servicio", "baja"],
  }).notNull().default("operativo"),
  department: text("department").notNull(),
  location: text("location").notNull(),
  gmdn: text("gmdn"),
  umdns: text("umdns"),
  provider: text("provider"),
  purchaseDate: text("purchase_date"),
  warrantyUntil: text("warranty_until"),
  notes: text("notes"),
  centerId: integer("center_id")
    .notNull()
    .default(1)
    .references(() => centers.id),
  createdAt: text("created_at").notNull(),
});

export const workOrders = sqliteTable("work_orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  equipmentId: integer("equipment_id")
    .notNull()
    .references(() => equipment.id),
  type: text("type", {
    enum: ["preventiva", "correctiva", "inspeccion", "instalacion", "retirada"],
  }).notNull(),
  status: text("status", {
    enum: ["pendiente", "asignada", "en_curso", "en_espera_pieza", "completada", "cancelada"],
  }).notNull().default("pendiente"),
  priority: text("priority", { enum: ["alta", "media", "baja"] }).notNull().default("media"),
  plannedDate: text("planned_date"),
  assignedTo: text("assigned_to"),
  openedBy: text("opened_by").notNull(),
  description: text("description").notNull(),
  resolution: text("resolution"),
  cost: real("cost"),
  hours: real("hours"),
  source: text("source", { enum: ["manual", "pm", "aviso"] }).notNull().default("manual"),
  createdAt: text("created_at").notNull(),
  closedAt: text("closed_at"),
  signedBy: text("signed_by"),
  signedAt: text("signed_at"),
  signatureUrl: text("signature_url"),
  signedHash: text("signed_hash"),
  pmScheduleId: integer("pm_schedule_id"),
  centerId: integer("center_id")
    .notNull()
    .default(1)
    .references(() => centers.id),
});

export const woChecklistItems = sqliteTable("wo_checklist_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  workOrderId: integer("work_order_id")
    .notNull()
    .references(() => workOrders.id),
  label: text("label").notNull(),
  done: integer("done", { mode: "boolean" }).notNull().default(false),
  note: text("note"),
});

export const serviceRequests = sqliteTable("service_requests", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  equipmentId: integer("equipment_id")
    .notNull()
    .references(() => equipment.id),
  reportedBy: text("reported_by").notNull(),
  description: text("description").notNull(),
  status: text("status", { enum: ["abierto", "convertido", "cerrado"] })
    .notNull()
    .default("abierto"),
  workOrderId: integer("work_order_id"),
  centerId: integer("center_id")
    .notNull()
    .default(1)
    .references(() => centers.id),
  createdAt: text("created_at").notNull(),
});

export const pmSchedules = sqliteTable("pm_schedules", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  equipmentId: integer("equipment_id")
    .notNull()
    .references(() => equipment.id),
  title: text("title").notNull(),
  intervalDays: integer("interval_days").notNull(),
  lastRun: text("last_run"),
  nextDue: text("next_due").notNull(),
  templateChecks: text("template_checks", { mode: "json" })
    .$type<string[]>()
    .notNull()
    .default([]),
  centerId: integer("center_id")
    .notNull()
    .default(1)
    .references(() => centers.id),
});

export const testResults = sqliteTable("test_results", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  equipmentId: integer("equipment_id")
    .notNull()
    .references(() => equipment.id),
  testedAt: text("tested_at").notNull(),
  testerBrand: text("tester_brand").notNull(),
  testerModel: text("tester_model").notNull(),
  standard: text("standard").notNull().default("IEC/EN 62353"),
  method: text("method", {
    enum: ["tierra", "fuga_directa", "fuga_diferencial", "fuga_paciente", "aislamiento", "funcional", "visual", "otros"],
  }).notNull(),
  value: real("value"),
  unit: text("unit"),
  limit: real("limit"),
  passed: integer("passed", { mode: "boolean" }).notNull(),
  notes: text("notes"),
  operator: text("operator").notNull(),
});

export const calibrationInstruments = sqliteTable("calibration_instruments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  brand: text("brand").notNull(),
  model: text("model").notNull(),
  serial: text("serial").notNull(),
  category: text("category").notNull(),
  location: text("location").notNull(),
  intervalDays: integer("interval_days").notNull(),
  lastCalibrated: text("last_calibrated"),
  nextDue: text("next_due").notNull(),
  certificateNo: text("certificate_no"),
  accredited: integer("accredited", { mode: "boolean" }).notNull().default(false),
  certLab: text("cert_lab"),
  notes: text("notes"),
  centerId: integer("center_id")
    .notNull()
    .default(1)
    .references(() => centers.id),
  createdAt: text("created_at").notNull(),
});

export const calibrationEvents = sqliteTable("calibration_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  instrumentId: integer("instrument_id")
    .notNull()
    .references(() => calibrationInstruments.id),
  calibratedAt: text("calibrated_at").notNull(),
  dueDate: text("due_date").notNull(),
  certificateNo: text("certificate_no").notNull(),
  result: text("result", { enum: ["ok", "no_ok"] }).notNull(),
  accredited: integer("accredited", { mode: "boolean" }).notNull().default(false),
  labName: text("lab_name").notNull(),
  // ISO/IEC 17025: número de acreditación (ENAC), incertidumbre y trazabilidad
  accreditationNo: text("accreditation_no"),
  uncertainty: text("uncertainty"),
  traceability: text("traceability"),
  notes: text("notes"),
  operator: text("operator").notNull(),
});

export const attachments = sqliteTable("attachments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  entityType: text("entity_type", { enum: ["equipment", "work_order"] }).notNull(),
  entityId: integer("entity_id").notNull(),
  filename: text("filename").notNull(),
  storedName: text("stored_name").notNull(),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  uploadedBy: text("uploaded_by").notNull(),
  createdAt: text("created_at").notNull(),
});

export const notifications = sqliteTable("notifications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  type: text("type").notNull(),
  title: text("title").notNull(),
  message: text("message"),
  recipient: text("recipient").notNull(),
  status: text("status", { enum: ["pendiente", "enviado", "error"] }).notNull().default("pendiente"),
  read: integer("read", { mode: "boolean" }).notNull().default(false),
  centerId: integer("center_id")
    .notNull()
    .default(1)
    .references(() => centers.id),
  createdAt: text("created_at").notNull(),
  sentAt: text("sent_at"),
});

export const appSettings = sqliteTable(
  "app_settings",
  {
    key: text("key").notNull(),
    centerId: integer("center_id")
      .notNull()
      .default(1)
      .references(() => centers.id),
    value: text("value").notNull(),
  },
  (t) => [primaryKey({ columns: [t.key, t.centerId] })]
);

export const auditLog = sqliteTable("audit_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  actor: text("actor").notNull(),
  action: text("action").notNull(),
  entityType: text("entity_type"),
  entityId: integer("entity_id"),
  details: text("details"),
  createdAt: text("created_at").notNull(),
});

export const testTemplates = sqliteTable("test_templates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  category: text("category").notNull(),
  description: text("description"),
  checks: text("checks", { mode: "json" })
    .$type<Array<{ label: string; method: string; unit: string | null; limit: number | null; direction: "max" | "min" }>>()
    .notNull()
    .default([]),
  createdAt: text("created_at").notNull(),
});

export const parts = sqliteTable("parts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  partNumber: text("part_number"),
  category: text("category").notNull(),
  stock: integer("stock").notNull().default(0),
  minStock: integer("min_stock").notNull().default(0),
  unitCost: real("unit_cost"),
  unit: text("unit").notNull(),
  location: text("location"),
  notes: text("notes"),
  centerId: integer("center_id")
    .notNull()
    .default(1)
    .references(() => centers.id),
  createdAt: text("created_at").notNull(),
});

export const partUsages = sqliteTable("part_usages", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  partId: integer("part_id")
    .notNull()
    .references(() => parts.id),
  workOrderId: integer("work_order_id"),
  equipmentId: integer("equipment_id"),
  qty: integer("qty").notNull(),
  operator: text("operator").notNull(),
  note: text("note"),
  usedAt: text("used_at").notNull(),
});

export const contracts = sqliteTable("contracts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  supplier: text("supplier").notNull(),
  supplierId: integer("supplier_id").references(() => suppliers.id),
  type: text("type", { enum: ["mantenimiento", "garantia", "servicio"] }).notNull(),
  equipmentId: integer("equipment_id"),
  description: text("description"),
  startDate: text("start_date"),
  endDate: text("end_date"),
  annualCost: real("annual_cost"),
  notes: text("notes"),
  centerId: integer("center_id")
    .notNull()
    .default(1)
    .references(() => centers.id),
  createdAt: text("created_at").notNull(),
});

/** Maestro de proveedores (ERP): reutilizables en contratos y órdenes de compra. */
export const suppliers = sqliteTable("suppliers", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  cif: text("cif").notNull().unique(),
  contactName: text("contact_name"),
  email: text("email"),
  phone: text("phone"),
  address: text("address"),
  notes: text("notes"),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
  centerId: integer("center_id")
    .notNull()
    .default(1)
    .references(() => centers.id),
  createdAt: text("created_at").notNull(),
});

export const certificates = sqliteTable("certificates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  type: text("type", { enum: ["verificacion", "calibracion"] }).notNull(),
  refId: integer("ref_id").notNull(),
  refNo: text("ref_no"),
  signer: text("signer").notNull(),
  storedName: text("stored_name").notNull(),
  originalName: text("original_name").notNull(),
  size: integer("size").notNull(),
  createdAt: text("created_at").notNull(),
});
export const purchaseOrders = sqliteTable("purchase_orders", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  partId: integer("part_id")
    .notNull()
    .references(() => parts.id),
  poNumber: text("po_number").notNull(),
  supplierId: integer("supplier_id").references(() => suppliers.id),
  qty: integer("qty").notNull(),
  receivedQty: integer("received_qty").notNull().default(0),
  unitPrice: real("unit_price"),
  state: text("state", { enum: ["pedido", "recibido_parcial", "recibido", "cancelado"] })
    .notNull()
    .default("pedido"),
  costCenter: text("cost_center"),
  expectedDate: text("expected_date"),
  requestedBy: text("requested_by").notNull(),
  notes: text("notes"),
  createdAt: text("created_at").notNull(),
  receivedAt: text("received_at"),
  centerId: integer("center_id")
    .notNull()
    .default(1)
    .references(() => centers.id),
});

export const shareLinks = sqliteTable("share_links", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  token: text("token").notNull().unique(),
  label: text("label"),
  expiresAt: text("expires_at").notNull(),
  centerId: integer("center_id")
    .notNull()
    .default(1)
    .references(() => centers.id),
  createdAt: text("created_at").notNull(),
  createdBy: text("created_by").notNull(),
});

export const nonConformities = sqliteTable("non_conformities", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  code: text("code").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  severity: text("severity", { enum: ["alta", "media", "baja"] }).notNull().default("media"),
  source: text("source", { enum: ["manual", "incidencia", "verificacion", "auditoria"] }).notNull().default("manual"),
  equipmentId: integer("equipment_id"),
  workOrderId: integer("work_order_id"),
  state: text("state", { enum: ["abierta", "en_curso", "cerrada"] }).notNull().default("abierta"),
  foundAt: text("found_at").notNull(),
  reportedBy: text("reported_by").notNull(),
  cause: text("cause"),
  action: text("action"),
  correctiveOwner: text("corrective_owner"),
  correctiveDue: text("corrective_due"),
  closedAt: text("closed_at"),
  closedBy: text("closed_by"),
  notes: text("notes"),
  centerId: integer("center_id")
    .notNull()
    .default(1)
    .references(() => centers.id),
  // Verificación de eficacia de la acción correctiva (ISO 9001 §10.2)
  eficacia: text("eficacia", { enum: ["pendiente", "eficaz", "no_eficaz"] }).notNull().default("pendiente"),
  eficaciaNota: text("eficacia_nota"),
  eficaciaBy: text("eficacia_by"),
  eficaciaAt: text("eficacia_at"),
});
