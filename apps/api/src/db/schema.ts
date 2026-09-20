import { sqliteTable, integer, text, real } from "drizzle-orm/sqlite-core";

export const users = sqliteTable("users", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: text("role", { enum: ["admin", "tecnico", "enfermeria"] }).notNull(),
  active: integer("active", { mode: "boolean" }).notNull().default(true),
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
  assignedTo: text("assigned_to"),
  openedBy: text("opened_by").notNull(),
  description: text("description").notNull(),
  resolution: text("resolution"),
  cost: real("cost"),
  hours: real("hours"),
  source: text("source", { enum: ["manual", "pm", "aviso"] }).notNull().default("manual"),
  createdAt: text("created_at").notNull(),
  closedAt: text("closed_at"),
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
    enum: ["tierra", "fuga_directa", "fuga_diferencial", "aislamiento", "funcional", "visual", "otros"],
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
  createdAt: text("created_at").notNull(),
  sentAt: text("sent_at"),
});

export const appSettings = sqliteTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});