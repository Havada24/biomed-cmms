import { z } from "zod";

/** Fecha en ISO textual cuyo valor debe ser parseable (bloquea fechas inválidas → 500) */
export const zDateString = z.string().refine((s) => !Number.isNaN(Date.parse(s)), {
  message: "Fecha inválida",
});

// ── Usuarios y roles ──────────────────────────────────────────────
export const USER_ROLES = ["admin", "tecnico", "enfermeria"] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** Nombre de usuario para el acceso (minúsculas, sin espacios). */
export const usernameSchema = z
  .string()
  .trim()
  .min(3, "El usuario debe tener al menos 3 caracteres")
  .max(32, "El usuario no puede superar 32 caracteres")
  .regex(/^[a-zA-Z0-9._-]+$/, "El usuario solo admite letras, números, puntos, guiones y guion bajo")
  .transform((v) => v.toLowerCase());

export const userSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  username: z.string(),
  email: z.string().email(),
  role: z.enum(USER_ROLES),
  active: z.boolean(),
  centerId: z.number().int().nullable(),
  superadmin: z.boolean(),
  createdAt: z.string(),
});
export type User = z.infer<typeof userSchema>;

// ── Centros (multi‑centro, tanda 5) ───────────────────────────────
export const centerSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  code: z.string(),
  active: z.boolean(),
  createdAt: z.string(),
});
export type Center = z.infer<typeof centerSchema>;

export const centerInputSchema = z.object({
  name: z.string().min(2).max(120),
  code: z.string().min(2).max(40).regex(/^[a-z0-9_-]+$/, "El código solo admite minúsculas, números, guiones y guion bajo"),
});
export type CenterInput = z.infer<typeof centerInputSchema>;

/**
 * Acceso: el identificador habitual es `username`. Se acepta `email` como
 * alias para no romper clientes/integraciones anteriores; el API resuelve
 * cualquiera de los dos contra la cuenta.
 */
export const loginRequestSchema = z
  .object({
    username: z.string().trim().min(1).max(255).optional(),
    email: z.string().email().max(255).optional(),
    password: z.string().min(1).max(128),
  })
  .refine((v) => Boolean(v.username || v.email), {
    message: "Introduce tu usuario",
    path: ["username"],
  });
export type LoginRequest = z.infer<typeof loginRequestSchema>;

// ── Inventario ────────────────────────────────────────────────────
export const EQUIPMENT_STATUS = [
  "operativo",
  "averiado",
  "en_mantenimiento",
  "fuera_de_servicio",
  "baja",
] as const;
export type EquipmentStatus = (typeof EQUIPMENT_STATUS)[number];

export const RISK_CLASS = ["alto", "medio", "bajo"] as const;
export type RiskClass = (typeof RISK_CLASS)[number];

export const equipmentSchema = z.object({
  id: z.number().int(),
  name: z.string().max(200),
  brand: z.string().max(120),
  model: z.string().max(120),
  serial: z.string().max(120),
  inventoryNo: z.string().max(120).nullable(),
  category: z.string().max(120),
  riskClass: z.enum(RISK_CLASS),
  status: z.enum(EQUIPMENT_STATUS),
  department: z.string().max(120),
  location: z.string().max(120),
  gmdn: z.string().max(50).nullable(),
  umdns: z.string().max(50).nullable(),
  provider: z.string().max(120).nullable(),
  purchaseDate: z.string().max(20).nullable(),
  warrantyUntil: z.string().max(20).nullable(),
  notes: z.string().max(5000).nullable(),
  createdAt: z.string(),
});
export type Equipment = z.infer<typeof equipmentSchema>;

export const equipmentInputSchema = equipmentSchema.omit({
  id: true,
  createdAt: true,
});
export type EquipmentInput = z.infer<typeof equipmentInputSchema>;

// ── Órdenes de trabajo ────────────────────────────────────────────
export const WORK_ORDER_TYPES = [
  "preventiva",
  "correctiva",
  "inspeccion",
  "instalacion",
  "retirada",
] as const;
export type WorkOrderType = (typeof WORK_ORDER_TYPES)[number];

export const WORK_ORDER_STATUS = [
  "pendiente",
  "asignada",
  "en_curso",
  "en_espera_pieza",
  "completada",
  "cancelada",
] as const;
export type WorkOrderStatus = (typeof WORK_ORDER_STATUS)[number];

export const workOrderSchema = z.object({
  id: z.number().int(),
  equipmentId: z.number().int(),
  equipmentName: z.string(),
  type: z.enum(WORK_ORDER_TYPES),
  status: z.enum(WORK_ORDER_STATUS),
  priority: z.enum(["alta", "media", "baja"]),
  plannedDate: z.string().nullable(),
  assignedTo: z.string().max(120).nullable(),
  openedBy: z.string().max(120),
  description: z.string().min(1).max(5000),
  resolution: z.string().max(5000).nullable(),
  cost: z.number().nonnegative().nullable(),
  hours: z.number().nonnegative().nullable(),
  source: z.enum(["manual", "pm", "aviso"]),
  createdAt: z.string(),
  closedAt: z.string().nullable(),
  signedBy: z.string().nullable(),
  signedAt: z.string().nullable(),
  signatureUrl: z.string().nullable(),
});
export type WorkOrder = z.infer<typeof workOrderSchema>;

export const workOrderInputSchema = workOrderSchema
  .omit({
    id: true,
    equipmentName: true,
    openedBy: true,
    createdAt: true,
    closedAt: true,
    signedBy: true,
    signedAt: true,
    signatureUrl: true,
  })
  .partial({ status: true, priority: true, plannedDate: true });
export type WorkOrderInput = z.infer<typeof workOrderInputSchema>;

// ── Checklist de órdenes de trabajo ───────────────────────────────
export const woChecklistItemSchema = z.object({
  id: z.number().int(),
  workOrderId: z.number().int(),
  label: z.string(),
  done: z.boolean(),
  note: z.string().nullable(),
});
export type WoChecklistItem = z.infer<typeof woChecklistItemSchema>;

export const workOrderDetailSchema = workOrderSchema.extend({
  checklist: z.array(woChecklistItemSchema),
});
export type WorkOrderDetail = z.infer<typeof workOrderDetailSchema>;

// ── Avisos de avería (enfermería) ─────────────────────────────────
export const serviceRequestSchema = z.object({
  id: z.number().int(),
  equipmentId: z.number().int(),
  equipmentName: z.string(),
  reportedBy: z.string(),
  description: z.string(),
  status: z.enum(["abierto", "convertido", "cerrado"]),
  workOrderId: z.number().int().nullable(),
  createdAt: z.string(),
});
export type ServiceRequest = z.infer<typeof serviceRequestSchema>;

export const serviceRequestInputSchema = z.object({
  equipmentId: z.number().int(),
  reportedBy: z.string().min(1).max(60),
  description: z.string().min(5).max(2000),
});
export type ServiceRequestInput = z.infer<typeof serviceRequestInputSchema>;

// ── Mantenimiento preventivo ──────────────────────────────────────
export const pmScheduleSchema = z.object({
  id: z.number().int(),
  equipmentId: z.number().int(),
  equipmentName: z.string(),
  title: z.string(),
  intervalDays: z.number().int().positive(),
  lastRun: z.string().nullable(),
  nextDue: z.string(),
  templateChecks: z.array(z.string()),
});
export type PmSchedule = z.infer<typeof pmScheduleSchema>;

export const pmScheduleInputSchema = z.object({
  equipmentId: z.number().int(),
  title: z.string().min(1),
  intervalDays: z.number().int().positive().max(3650),
  templateChecks: z.array(z.string()).min(1),
});
export type PmScheduleInput = z.infer<typeof pmScheduleInputSchema>;

// ── Resultados de test / verificación ─────────────────────────────
export const TEST_METHOD = [
  "tierra",
  "fuga_directa",
  "fuga_diferencial",
  "fuga_paciente",
  "aislamiento",
  "funcional",
  "visual",
  "otros",
] as const;
export type TestMethod = (typeof TEST_METHOD)[number];

export const testResultSchema = z.object({
  id: z.number().int(),
  equipmentId: z.number().int(),
  equipmentName: z.string(),
  testedAt: z.string(),
  testerBrand: z.string(),
  testerModel: z.string(),
  standard: z.string(),
  method: z.enum(TEST_METHOD),
  value: z.number().nullable(),
  unit: z.string().nullable(),
  limit: z.number().nullable(),
  passed: z.boolean(),
  notes: z.string().nullable(),
  operator: z.string(),
});
export type TestResult = z.infer<typeof testResultSchema>;

export const testResultInputSchema = testResultSchema.omit({
  id: true,
  equipmentName: true,
});
export type TestResultInput = z.infer<typeof testResultInputSchema>;

// CSV genérico (mapeo de columnas) para importar de cualquier analizador
export const testImportRow = z.object({
  equipmentId: z.number().int(),
  testedAt: z.string(),
  tester: z.string(),
  method: z.enum(TEST_METHOD).default("otros"),
  value: z.number().nullable(),
  unit: z.string().nullable(),
  limit: z.number().nullable(),
  passed: z.boolean(),
  notes: z.string().nullable(),
  operator: z.string().default("import"),
});
export type TestImportRow = z.infer<typeof testImportRow>;

// ── Calibración de instrumentos de test (ISO/IEC 17025) ────────────
export const calibrationInstrumentSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  brand: z.string(),
  model: z.string(),
  serial: z.string(),
  category: z.string(),
  location: z.string(),
  intervalDays: z.number().int().positive(),
  lastCalibrated: z.string().nullable(),
  nextDue: z.string(),
  certificateNo: z.string().nullable(),
  accredited: z.boolean(),
  certLab: z.string().nullable(),
  notes: z.string().nullable(),
  createdAt: z.string(),
});
export type CalibrationInstrument = z.infer<typeof calibrationInstrumentSchema>;

export const calibrationInstrumentInputSchema = calibrationInstrumentSchema.omit({
  id: true,
  lastCalibrated: true,
  nextDue: true,
  certificateNo: true,
  createdAt: true,
});
export type CalibrationInstrumentInput = z.infer<typeof calibrationInstrumentInputSchema>;

export const calibrationEventSchema = z.object({
  id: z.number().int(),
  instrumentId: z.number().int(),
  instrumentName: z.string(),
  calibratedAt: z.string(),
  dueDate: z.string(),
  certificateNo: z.string(),
  result: z.enum(["ok", "no_ok"]),
  accredited: z.boolean(),
  labName: z.string(),
  accreditationNo: z.string().nullable(),
  uncertainty: z.string().nullable(),
  traceability: z.string().nullable(),
  notes: z.string().nullable(),
  operator: z.string(),
});
export type CalibrationEvent = z.infer<typeof calibrationEventSchema>;

export const calibrationRegisterSchema = z.object({
  instrumentId: z.number().int(),
  calibratedAt: zDateString,
  certificateNo: z.string().min(3).max(120),
  result: z.enum(["ok", "no_ok"]),
  accredited: z.boolean(),
  labName: z.string().min(2).max(200),
  // ISO/IEC 17025: nº de acreditación (ENAC), incertidumbre y trazabilidad
  accreditationNo: z.string().max(80).optional().nullable(),
  uncertainty: z.string().max(80).optional().nullable(),
  traceability: z.string().max(200).optional().nullable(),
  notes: z.string().max(2000).nullable().optional(),
  operator: z.string().min(2).max(120),
});
export type CalibrationRegister = z.infer<typeof calibrationRegisterSchema>;

// ── Informe / expediente del equipo ────────────────────────────────
export const equipmentReportSchema = z.object({
  equipment: equipmentSchema,
  pm: z.array(pmScheduleSchema),
  workOrders: z.array(workOrderSchema),
  tests: z.array(testResultSchema),
  requests: z.array(serviceRequestSchema),
  totals: z.object({
    cost: z.number(),
    hours: z.number(),
    lastWorkAt: z.string().nullable(),
    nextPmDue: z.string().nullable(),
  }),
});
export type EquipmentReport = z.infer<typeof equipmentReportSchema>;

// ── Alertas y panel de hoy ────────────────────────────────────────
export const alertItemSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  date: z.string().nullable(),
});
export type AlertItem = z.infer<typeof alertItemSchema>;

export const alertsSchema = z.object({
  pmVencidos: z.array(alertItemSchema),
  pmProximos: z.array(alertItemSchema),
  calVencidos: z.array(alertItemSchema),
  calProximos: z.array(alertItemSchema),
  avisosAbiertos: z.array(alertItemSchema),
  otAbiertas: z.array(alertItemSchema),
  partsBajoMinimo: z.array(alertItemSchema),
  garantiasVencidas: z.array(alertItemSchema),
  contratosProximos: z.array(alertItemSchema),
  counts: z.object({
    pmVencidos: z.number().int(),
    pmProximos: z.number().int(),
    calVencidos: z.number().int(),
    calProximos: z.number().int(),
    avisosAbiertos: z.number().int(),
    otAbiertas: z.number().int(),
    partsBajoMinimo: z.number().int(),
    garantiasVencidas: z.number().int(),
    contratosProximos: z.number().int(),
  }),
});
export type Alerts = z.infer<typeof alertsSchema>;

// ── Adjuntos (fotos y escaneos) ───────────────────────────────────
export const ATTACHMENT_ENTITY_TYPES = ["equipment", "work_order"] as const;
export type AttachmentEntityType = (typeof ATTACHMENT_ENTITY_TYPES)[number];

export const attachmentSchema = z.object({
  id: z.number().int(),
  entityType: z.enum(ATTACHMENT_ENTITY_TYPES),
  entityId: z.number().int(),
  filename: z.string(),
  url: z.string(),
  mime: z.string(),
  size: z.number().int(),
  uploadedBy: z.string(),
  createdAt: z.string(),
});
export type Attachment = z.infer<typeof attachmentSchema>;

// ── Notificaciones por email ──────────────────────────────────────
export const NOTIFICATION_STATUS = ["pendiente", "enviado", "error"] as const;
export type NotificationStatus = (typeof NOTIFICATION_STATUS)[number];

export const notificationSchema = z.object({
  id: z.number().int(),
  type: z.string(),
  title: z.string(),
  message: z.string().nullable(),
  recipient: z.string(),
  status: z.enum(NOTIFICATION_STATUS),
  createdAt: z.string(),
  sentAt: z.string().nullable(),
});
export type Notification = z.infer<typeof notificationSchema>;

export const smtpSettingsSchema = z.object({
  host: z.string().max(255),
  port: z.coerce.number().int().min(1).max(65535),
  user: z.string().max(255),
  pass: z.string().max(255),
  from: z.string().email().max(255),
  secure: z.boolean(),
});
export type SmtpSettings = z.infer<typeof smtpSettingsSchema>;
export const defaultSmtpSettings: SmtpSettings = { host: "", port: 587, user: "", pass: "", from: "", secure: false };

// ── Informes con gráficas ─────────────────────────────────────────
export const reportMonthPoint = z.object({
  key: z.string(),
  label: z.string(),
  completadas: z.number().int(),
  coste: z.number(),
  horas: z.number(),
});
export type ReportMonthPoint = z.infer<typeof reportMonthPoint>;

export const reportServiceRow = z.object({
  service: z.string(),
  ots: z.number().int(),
  coste: z.number(),
  averias: z.number().int(),
});
export type ReportServiceRow = z.infer<typeof reportServiceRow>;

export const reportsSchema = z.object({
  byMonth: z.array(reportMonthPoint),
  byService: z.array(reportServiceRow),
  cumplimientoPm: z.object({
    alDia: z.number().int(),
    proximo: z.number().int(),
    vencido: z.number().int(),
    pct: z.number(),
  }),
  totals: z.object({
    ots: z.number().int(),
    completadas: z.number().int(),
    coste: z.number(),
    horas: z.number(),
  }),
});
export type Reports = z.infer<typeof reportsSchema>;

// ── Auditoría ─────────────────────────────────────────────────────
export const auditLogSchema = z.object({
  id: z.number().int(),
  actor: z.string(),
  action: z.string(),
  entityType: z.string().nullable(),
  entityId: z.number().int().nullable(),
  details: z.string().nullable(),
  createdAt: z.string(),
});
export type AuditLog = z.infer<typeof auditLogSchema>;

// ── Plantillas de verificación 62353 ──────────────────────────────
export const testTemplateChecksSchema = z.object({
  label: z.string(),
  method: z.enum(TEST_METHOD),
  unit: z.string().nullable(),
  limit: z.number().nullable(),
  direction: z.enum(["max", "min"]).default("max"),
});
export type TestTemplateCheck = z.infer<typeof testTemplateChecksSchema>;

export const testTemplateSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  category: z.string(),
  description: z.string().nullable(),
  checks: z.array(testTemplateChecksSchema),
  createdAt: z.string(),
});
export type TestTemplate = z.infer<typeof testTemplateSchema>;

export const testTemplateInputSchema = testTemplateSchema.omit({ id: true, createdAt: true });
export type TestTemplateInput = z.infer<typeof testTemplateInputSchema>;

// Lote de resultados procedentes de una plantilla
export const testTemplateRunRow = testResultInputSchema.extend({
  label: z.string(),
  direction: z.enum(["max", "min"]).default("max"),
  notes: z.string().nullable().optional(),
});
export type TestTemplateRunRow = z.infer<typeof testTemplateRunRow>;

// ── Repuestos (stock) ─────────────────────────────────────────────
export const partSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  partNumber: z.string().nullable(),
  category: z.string(),
  stock: z.number().int().nonnegative(),
  minStock: z.number().int().nonnegative(),
  unitCost: z.number().nonnegative().nullable(),
  unit: z.string(),
  location: z.string().nullable(),
  notes: z.string().nullable(),
  createdAt: z.string(),
});
export type Part = z.infer<typeof partSchema>;

export const partInputSchema = partSchema.omit({ id: true, createdAt: true });
export type PartInput = z.infer<typeof partInputSchema>;

export const partUsageSchema = z.object({
  id: z.number().int(),
  partId: z.number().int(),
  partName: z.string(),
  workOrderId: z.number().int().nullable(),
  equipmentId: z.number().int().nullable(),
  qty: z.number().int().positive(),
  operator: z.string(),
  note: z.string().nullable(),
  usedAt: z.string(),
});
export type PartUsage = z.infer<typeof partUsageSchema>;

// ── Centro sanitario (configurable) ───────────────────────────────
export const centerSettingsSchema = z.object({
  hospitalName: z.string().default(""),
  hospitalSubtitle: z.string().default(""),
  regNumber: z.string().default(""),
  techManager: z.string().default(""),
  /** Logo del centro como data-URI (image/*). Se muestra en la barra lateral y cabeceras */
  logo: z.string().max(800_000).default(""),
});
export type CenterSettings = z.infer<typeof centerSettingsSchema>;
export const defaultCenterSettings: CenterSettings = {
  hospitalName: "",
  hospitalSubtitle: "",
  regNumber: "",
  techManager: "",
  logo: "",
};

export const publicSettingsSchema = z.object({
  center: centerSettingsSchema,
  requerirChecklistCierre: z.boolean(),
});
export type PublicSettings = z.infer<typeof publicSettingsSchema>;

// ── Respuesta paginada genérica ───────────────────────────────────
export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

// ── Contratos y garantías ─────────────────────────────────────────
export const CONTRACT_TYPES = ["mantenimiento", "garantia", "servicio"] as const;
export type ContractType = (typeof CONTRACT_TYPES)[number];

export const contractSchema = z.object({
  id: z.number().int(),
  supplier: z.string(),
  supplierId: z.number().int().nullable(),
  supplierName: z.string().nullable(),
  type: z.enum(CONTRACT_TYPES),
  equipmentId: z.number().int().nullable(),
  equipmentName: z.string().nullable(),
  description: z.string().nullable(),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
  annualCost: z.number().nonnegative().nullable(),
  notes: z.string().nullable(),
  createdAt: z.string(),
});
export type Contract = z.infer<typeof contractSchema>;

export const contractInputSchema = contractSchema
  .omit({
    id: true,
    equipmentName: true,
    supplierName: true,
    createdAt: true,
  })
  .extend({
    supplierId: z.number().int().positive().nullable().optional(),
  });
export type ContractInput = z.infer<typeof contractInputSchema>;

// ── Proveedores (ERP) ────────────────────────────────────────────
export const supplierSchema = z.object({
  id: z.number().int(),
  name: z.string().min(2).max(200),
  cif: z.string().min(3).max(20),
  contactName: z.string().max(120).nullable(),
  email: z.string().max(120).nullable(),
  phone: z.string().max(40).nullable(),
  address: z.string().max(300).nullable(),
  notes: z.string().max(2000).nullable(),
  active: z.boolean(),
  createdAt: z.string(),
});
export type Supplier = z.infer<typeof supplierSchema>;

export const supplierInputSchema = supplierSchema
  .omit({ id: true, active: true, createdAt: true })
  .extend({
    name: z.string().min(2).max(200),
    cif: z.string().min(3).max(20).toUpperCase(),
    contactName: z.string().max(120).nullable().optional(),
    email: z.string().max(120).nullable().optional(),
    phone: z.string().max(40).nullable().optional(),
    address: z.string().max(300).nullable().optional(),
    notes: z.string().max(2000).nullable().optional(),
    active: z.boolean().optional(),
  });
export type SupplierInput = z.infer<typeof supplierInputSchema>;

// ── Certificados (PDF firmados) ───────────────────────────────────
export const CERTIFICATE_TYPES = ["verificacion", "calibracion"] as const;
export type CertificateType = (typeof CERTIFICATE_TYPES)[number];

export const certificateSchema = z.object({
  id: z.number().int(),
  type: z.enum(CERTIFICATE_TYPES),
  refId: z.number().int(),
  refNo: z.string().nullable(),
  signer: z.string(),
  url: z.string(),
  size: z.number().int(),
  createdAt: z.string(),
});
export type Certificate = z.infer<typeof certificateSchema>;

// Fila del "libro de certificados" (listado completo con entidad asociada)
export const certificateBookRowSchema = certificateSchema.extend({
  entityName: z.string().nullable(),
});
export type CertificateBookRow = z.infer<typeof certificateBookRowSchema>;

// ── Informe de coste por equipo (TCO) ─────────────────────────────
export const costPerEquipmentSchema = z.object({
  equipmentId: z.number().int(),
  name: z.string(),
  inventoryNo: z.string().nullable(),
  department: z.string(),
  ots: z.number().int(),
  horas: z.number(),
  costeOts: z.number(),
  costeRepuestos: z.number(),
  costeTotal: z.number(),
});
export type CostPerEquipment = z.infer<typeof costPerEquipmentSchema>;

// ── Dashboard ─────────────────────────────────────────────────────
export const dashboardSchema = z.object({
  equipment: z.object({
    total: z.number().int(),
    operativo: z.number().int(),
    averiado: z.number().int(),
    enMantenimiento: z.number().int(),
    porServicio: z.record(z.string(), z.number().int()),
  }),
  workOrders: z.object({
    abiertas: z.number().int(),
    completadasMes: z.number().int(),
    mttrHoras: z.number(),
    mtbfDias: z.number(),
    costeMedio: z.number(),
  }),
  pm: z.object({
    cumplimiento: z.number(),
    alDia: z.number().int(),
    proximo: z.number().int(),
    vencido: z.number().int(),
  }),
  requests: z.object({
    abiertos: z.number().int(),
  }),
});
export type Dashboard = z.infer<typeof dashboardSchema>;
// ── Pedidos de compra de repuestos ────────────────────────────────
export const PURCHASE_ORDER_STATES = ["pedido", "recibido_parcial", "recibido", "cancelado"] as const;
export type PurchaseOrderState = (typeof PURCHASE_ORDER_STATES)[number];

export const purchaseOrderSchema = z.object({
  id: z.number().int(),
  poNumber: z.string(),
  partId: z.number().int(),
  partName: z.string().nullable(),
  supplierId: z.number().int().nullable(),
  supplierName: z.string().nullable(),
  qty: z.number().int().positive(),
  receivedQty: z.number().int(),
  unitPrice: z.number().nonnegative().nullable(),
  state: z.enum(PURCHASE_ORDER_STATES),
  costCenter: z.string().nullable(),
  expectedDate: z.string().nullable(),
  requestedBy: z.string(),
  notes: z.string().nullable(),
  createdAt: z.string(),
  receivedAt: z.string().nullable(),
  centerId: z.number().int(),
});
export type PurchaseOrder = z.infer<typeof purchaseOrderSchema>;
export const purchaseOrderInputSchema = z.object({
  partId: z.number().int(),
  qty: z.number().int().positive(),
  unitPrice: z.number().nonnegative().nullable().optional(),
  supplierId: z.number().int().positive().nullable().optional(),
  costCenter: z.string().max(200).nullable().optional(),
  expectedDate: z.string().max(20).nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
});
export type PurchaseOrderInput = z.infer<typeof purchaseOrderInputSchema>;

// ── Enlaces de auditoría externa (solo lectura) ───────────────────
export const shareLinkSchema = z.object({
  id: z.number().int(),
  token: z.string(),
  label: z.string().nullable(),
  expiresAt: z.string(),
  createdAt: z.string(),
  createdBy: z.string(),
});
export type ShareLink = z.infer<typeof shareLinkSchema>;

// ── Fiabilidad por clase de riesgo ────────────────────────────────
export const fiabilidadRowSchema = z.object({
  riskClass: z.string(),
  equipos: z.number().int(),
  averias: z.number().int(),
  otsCorrectivas: z.number().int(),
  horasMantenimiento: z.number(),
  mtbfDias: z.number().nullable(),
  mttrHoras: z.number().nullable(),
  tasaAverias: z.number(), // averías por equipo y año (estimado 1 año)
  costeRepuestos: z.number(),
});
export type FiabilidadRow = z.infer<typeof fiabilidadRowSchema>;

// ── Informe anual RD 1616/2009 ────────────────────────────────────
export const anualRd1616Schema = z.object({
  year: z.number().int(),
  porServicio: z.array(
    z.object({
      department: z.string(),
      total: z.number().int(),
      verificados: z.number().int(),
      pendientes: z.number().int(),
      pct: z.number(),
    })
  ),
  totales: z.object({
    total: z.number().int(),
    verificados: z.number().int(),
    pendientes: z.number().int(),
    pct: z.number(),
  }),
});
export type AnualRd1616 = z.infer<typeof anualRd1616Schema>;

// ── Informe de visita / cierre de servicio ────────────────────────
export const visitaOtsRowSchema = z.object({
  id: z.number().int(),
  equipmentId: z.number().int(),
  equipmentName: z.string(),
  inventoryNo: z.string().nullable(),
  department: z.string(),
  type: z.string(),
  priority: z.string().nullable(),
  description: z.string().nullable(),
  resolution: z.string().nullable(),
  signedBy: z.string().nullable(),
  hours: z.number().nullable(),
  cost: z.number().nullable(),
});
export type VisitaOtsRow = z.infer<typeof visitaOtsRowSchema>;

export const visitaRepuestoRowSchema = z.object({
  partName: z.string(),
  qty: z.number().int(),
  unitCost: z.number().nullable(),
  importe: z.number(),
});
export type VisitaRepuestoRow = z.infer<typeof visitaRepuestoRowSchema>;

export const visitaReportSchema = z.object({
  fecha: z.string(),
  centro: centerSettingsSchema,
  tecnico: z.string().nullable(),
  ots: z.array(visitaOtsRowSchema),
  repuestos: z.array(visitaRepuestoRowSchema),
  totales: z.object({
    ots: z.number().int(),
    horas: z.number(),
    costeOts: z.number(),
    costeRepuestos: z.number(),
    costeTotal: z.number(),
  }),
});
export type VisitaReport = z.infer<typeof visitaReportSchema>;

// ── No conformidades y acciones correctivas (ISO 9001) ────────────
export const NC_STATES = ["abierta", "en_curso", "cerrada"] as const;
export type NcState = (typeof NC_STATES)[number];
export const NC_SOURCES = ["manual", "incidencia", "verificacion", "auditoria"] as const;

export const ncSchema = z.object({
  id: z.number().int(),
  code: z.string(),
  title: z.string(),
  description: z.string(),
  severity: z.enum(["alta", "media", "baja"]),
  source: z.enum(NC_SOURCES),
  equipmentId: z.number().int().nullable(),
  workOrderId: z.number().int().nullable(),
  state: z.enum(NC_STATES),
  foundAt: z.string(),
  reportedBy: z.string(),
  cause: z.string().nullable(),
  action: z.string().nullable(),
  correctiveOwner: z.string().nullable(),
  correctiveDue: z.string().nullable(),
  closedAt: z.string().nullable(),
  closedBy: z.string().nullable(),
  notes: z.string().nullable(),
  eficacia: z.enum(["pendiente", "eficaz", "no_eficaz"]).default("pendiente"),
  eficaciaNota: z.string().nullable(),
  eficaciaBy: z.string().nullable(),
  eficaciaAt: z.string().nullable(),
});
export type Nc = z.infer<typeof ncSchema>;

export const ncInputSchema = z.object({
  title: z.string().min(3).max(200),
  description: z.string().min(3).max(5000),
  severity: z.enum(["alta", "media", "baja"]).default("media"),
  source: z.enum(NC_SOURCES).default("manual"),
  equipmentId: z.number().int().nullable().optional(),
  workOrderId: z.number().int().nullable().optional(),
  cause: z.string().max(2000).nullable().optional(),
  action: z.string().max(2000).nullable().optional(),
  correctiveOwner: z.string().max(120).nullable().optional(),
  correctiveDue: z.string().max(20).nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
});
export type NcInput = z.infer<typeof ncInputSchema>;

// Cierre formal con verificación de eficacia (ISO 9001 §10.2 c)
export const ncCloseSchema = z.object({
  eficacia: z.enum(["eficaz", "no_eficaz"]),
  nota: z.string().max(500).optional(),
});
export type NcClose = z.infer<typeof ncCloseSchema>;

// ── Importación masiva de equipos (CSV) ───────────────────────────
export const equipmentImportResultSchema = z.object({
  creados: z.number().int(),
  totales: z.number().int(),
  errores: z.array(z.object({ fila: z.number().int(), mensaje: z.string() })),
});
export type EquipmentImportResult = z.infer<typeof equipmentImportResultSchema>;
