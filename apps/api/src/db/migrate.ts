import { sqlite } from "./client.ts";

/**
 * Migraciones de esquema versionadas.
 *
 * Sustituye al antiguo script monolítico idempotente (CREATE IF NOT EXISTS +
 * ALTER ADD COLUMN) por una secuencia ordenada de migraciones con journal:
 * cada versión aplicada queda registrada en `schema_migrations` y solo se
 * ejecuta una vez, en orden. Para añadir un cambio de esquema en el futuro
 * basta con añadir una entrada con una versión mayor al final de MIGRATIONS.
 *
 * Se ejecuta con `npm run db:push` (Docker, dev y tests importan este módulo
 * para crear el esquema al arrancar). Es seguro ante reintentos: las
 * migraciones ya aplicadas se saltan.
 */

type Migration = {
  version: string;
  name: string;
  up: () => void;
};

function addColumnIfMissing(table: string, column: string, ddl: string) {
  const cols = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === column)) {
    sqlite.exec(`ALTER TABLE ${table} ADD COLUMN ${ddl}`);
    console.log(`   + columna ${table}.${column}`);
  }
}

const DDL_ESQUEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','tecnico','enfermeria')),
  active INTEGER NOT NULL DEFAULT 1,
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS equipment (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  brand TEXT NOT NULL,
  model TEXT NOT NULL,
  serial TEXT NOT NULL,
  inventory_no TEXT,
  category TEXT NOT NULL,
  risk_class TEXT NOT NULL CHECK (risk_class IN ('alto','medio','bajo')),
  status TEXT NOT NULL DEFAULT 'operativo' CHECK (status IN ('operativo','averiado','en_mantenimiento','fuera_de_servicio','baja')),
  department TEXT NOT NULL,
  location TEXT NOT NULL,
  gmdn TEXT,
  umdns TEXT,
  provider TEXT,
  purchase_date TEXT,
  warranty_until TEXT,
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS work_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id),
  type TEXT NOT NULL CHECK (type IN ('preventiva','correctiva','inspeccion','instalacion','retirada')),
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente','asignada','en_curso','en_espera_pieza','completada','cancelada')),
  priority TEXT NOT NULL DEFAULT 'media' CHECK (priority IN ('alta','media','baja')),
  assigned_to TEXT,
  opened_by TEXT NOT NULL,
  description TEXT NOT NULL,
  resolution TEXT,
  cost REAL,
  hours REAL,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','pm','aviso')),
  created_at TEXT NOT NULL,
  closed_at TEXT,
  signed_by TEXT,
  signed_at TEXT,
  signature_url TEXT
);
CREATE TABLE IF NOT EXISTS wo_checklist_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  work_order_id INTEGER NOT NULL REFERENCES work_orders(id),
  label TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  note TEXT
);
CREATE TABLE IF NOT EXISTS service_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id),
  reported_by TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'abierto' CHECK (status IN ('abierto','convertido','cerrado')),
  work_order_id INTEGER,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pm_schedules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id),
  title TEXT NOT NULL,
  interval_days INTEGER NOT NULL,
  last_run TEXT,
  next_due TEXT NOT NULL,
  template_checks TEXT NOT NULL DEFAULT '[]'
);
CREATE TABLE IF NOT EXISTS test_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id),
  tested_at TEXT NOT NULL,
  tester_brand TEXT NOT NULL,
  tester_model TEXT NOT NULL,
  standard TEXT NOT NULL DEFAULT 'IEC/EN 62353',
  method TEXT NOT NULL CHECK (method IN ('tierra','fuga_directa','fuga_diferencial','fuga_paciente','aislamiento','funcional','visual','otros')),
  value REAL,
  unit TEXT,
  "limit" REAL,
  passed INTEGER NOT NULL DEFAULT 1,
  notes TEXT,
  operator TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS calibration_instruments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  brand TEXT NOT NULL,
  model TEXT NOT NULL,
  serial TEXT NOT NULL,
  category TEXT NOT NULL,
  location TEXT NOT NULL,
  interval_days INTEGER NOT NULL,
  last_calibrated TEXT,
  next_due TEXT NOT NULL,
  certificate_no TEXT,
  accredited INTEGER NOT NULL DEFAULT 0,
  cert_lab TEXT,
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS calibration_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  instrument_id INTEGER NOT NULL REFERENCES calibration_instruments(id),
  calibrated_at TEXT NOT NULL,
  due_date TEXT NOT NULL,
  certificate_no TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('ok','no_ok')),
  accredited INTEGER NOT NULL DEFAULT 0,
  lab_name TEXT NOT NULL,
  accreditation_no TEXT,
  uncertainty TEXT,
  traceability TEXT,
  notes TEXT,
  operator TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('equipment','work_order')),
  entity_id INTEGER NOT NULL,
  filename TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  uploaded_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT,
  recipient TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente','enviado','error')),
  read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  sent_at TEXT
);
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id INTEGER,
  details TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS test_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  checks TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS parts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  part_number TEXT,
  category TEXT NOT NULL,
  stock INTEGER NOT NULL DEFAULT 0,
  min_stock INTEGER NOT NULL DEFAULT 0,
  unit_cost REAL,
  unit TEXT NOT NULL,
  location TEXT,
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS part_usages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  part_id INTEGER NOT NULL REFERENCES parts(id),
  work_order_id INTEGER,
  equipment_id INTEGER,
  qty INTEGER NOT NULL,
  operator TEXT NOT NULL,
  note TEXT,
  used_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS contracts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  supplier TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('mantenimiento','garantia','servicio')),
  equipment_id INTEGER,
  description TEXT,
  start_date TEXT,
  end_date TEXT,
  annual_cost REAL,
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS certificates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL CHECK (type IN ('verificacion','calibracion')),
  ref_id INTEGER NOT NULL,
  ref_no TEXT,
  signer TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  original_name TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS purchase_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  part_id INTEGER NOT NULL REFERENCES parts(id),
  qty INTEGER NOT NULL,
  unit_price REAL,
  state TEXT NOT NULL DEFAULT 'pedido' CHECK (state IN ('pedido','recibido','cancelado')),
  requested_by TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL,
  received_at TEXT
);
CREATE TABLE IF NOT EXISTS share_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token TEXT NOT NULL UNIQUE,
  label TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS non_conformities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'media' CHECK (severity IN ('alta','media','baja')),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','incidencia','verificacion','auditoria')),
  equipment_id INTEGER,
  work_order_id INTEGER,
  state TEXT NOT NULL DEFAULT 'abierta' CHECK (state IN ('abierta','en_curso','cerrada')),
  found_at TEXT NOT NULL,
  reported_by TEXT NOT NULL,
  cause TEXT,
  action TEXT,
  corrective_owner TEXT,
  corrective_due TEXT,
  closed_at TEXT,
  closed_by TEXT,
  notes TEXT,
  eficacia TEXT NOT NULL DEFAULT 'pendiente',
  eficacia_nota TEXT,
  eficacia_by TEXT,
  eficacia_at TEXT
);
`;

/**
 * Orden de aplicación. Las versiones son inmutables: una vez publicada una
 * migración no se modifica; los cambios nuevos van en versiones posteriores.
 */
const MIGRATIONS: Migration[] = [
  {
    version: "0001",
    name: "esquema_inicial",
    up: () => {
      sqlite.exec(DDL_ESQUEMA);
      // Actualizaciones in-situ para bases ya existentes (histórico)
      addColumnIfMissing("work_orders", "signed_by", "signed_by TEXT");
      addColumnIfMissing("work_orders", "signed_at", "signed_at TEXT");
      addColumnIfMissing("work_orders", "signature_url", "signature_url TEXT");
      addColumnIfMissing("work_orders", "signed_hash", "signed_hash TEXT");
      addColumnIfMissing("work_orders", "pm_schedule_id", "pm_schedule_id INTEGER");
      addColumnIfMissing("work_orders", "planned_date", "planned_date TEXT");
      addColumnIfMissing("notifications", "read", "read INTEGER NOT NULL DEFAULT 0");
      addColumnIfMissing("certificates", "ref_no", "ref_no TEXT");
      // Tanda 8a — revocación de sesiones: token_version invalida JWTs al cambiar la contraseña
      addColumnIfMissing("users", "token_version", "token_version INTEGER NOT NULL DEFAULT 0");
      // Tanda 7c — ISO 9001 verificación de eficacia en NC e ISO/IEC 17025 en calibración
      addColumnIfMissing("non_conformities", "eficacia", "eficacia TEXT NOT NULL DEFAULT 'pendiente'");
      addColumnIfMissing("non_conformities", "eficacia_nota", "eficacia_nota TEXT");
      addColumnIfMissing("non_conformities", "eficacia_by", "eficacia_by TEXT");
      addColumnIfMissing("non_conformities", "eficacia_at", "eficacia_at TEXT");
      addColumnIfMissing("calibration_events", "accreditation_no", "accreditation_no TEXT");
      addColumnIfMissing("calibration_events", "uncertainty", "uncertainty TEXT");
      addColumnIfMissing("calibration_events", "traceability", "traceability TEXT");
    },
  },
  {
    version: "0002",
    name: "push_subscriptions",
    up: () => {
      // Suscripciones Web Push por usuario (campanas push de la PWA instalada).
      sqlite.exec(`
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TEXT NOT NULL
);`);
    },
  },
  {
    version: "0003",
    name: "api_publica_webhooks",
    up: () => {
      // Claves de API pública (solo se guarda el hash) y suscripciones de webhook.
      sqlite.exec(`
CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  key_prefix TEXT NOT NULL,
  created_by TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  last_used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS webhook_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  events TEXT NOT NULL,
  secret TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  last_triggered_at TEXT,
  last_status INTEGER,
  succeeded_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);`);
    },
  },
  {
    version: "0004",
    name: "multi_centro",
    up: () => {
      // Centros: entidad raíz del multi-tenancy. El centro id 1 ("Centro
      // principal") acoge los datos históricos; el resto se crean desde la UI.
      sqlite.exec(`
CREATE TABLE IF NOT EXISTS centers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);`);
      const base = sqlite.prepare("SELECT id FROM centers WHERE id = 1").get() as { id: number } | undefined;
      if (!base) {
        sqlite
          .prepare("INSERT INTO centers (id, name, code, active, created_at) VALUES (1, 'Centro principal', 'principal', 1, ?)")
          .run(new Date().toISOString());
      }
      // Superadministrador global + pertenencia de los usuarios a un centro.
      addColumnIfMissing("users", "superadmin", "superadmin INTEGER NOT NULL DEFAULT 0");
      addColumnIfMissing("users", "center_id", "center_id INTEGER NOT NULL DEFAULT 1");
      // Entidades raíz por centro (los registros existentes pasan al centro 1).
      addColumnIfMissing("equipment", "center_id", "center_id INTEGER NOT NULL DEFAULT 1");
      addColumnIfMissing("work_orders", "center_id", "center_id INTEGER NOT NULL DEFAULT 1");
      addColumnIfMissing("service_requests", "center_id", "center_id INTEGER NOT NULL DEFAULT 1");
      addColumnIfMissing("pm_schedules", "center_id", "center_id INTEGER NOT NULL DEFAULT 1");
      addColumnIfMissing("parts", "center_id", "center_id INTEGER NOT NULL DEFAULT 1");
      addColumnIfMissing("contracts", "center_id", "center_id INTEGER NOT NULL DEFAULT 1");
      addColumnIfMissing("calibration_instruments", "center_id", "center_id INTEGER NOT NULL DEFAULT 1");
      addColumnIfMissing("non_conformities", "center_id", "center_id INTEGER NOT NULL DEFAULT 1");
      addColumnIfMissing("share_links", "center_id", "center_id INTEGER NOT NULL DEFAULT 1");
      addColumnIfMissing("api_keys", "center_id", "center_id INTEGER NOT NULL DEFAULT 1");
      addColumnIfMissing("webhook_subscriptions", "center_id", "center_id INTEGER NOT NULL DEFAULT 1");
      addColumnIfMissing("notifications", "center_id", "center_id INTEGER NOT NULL DEFAULT 1");
      // app_settings pasa a clave compuesta (key, center_id): cada centro tiene
      // sus propios ajustes (nombre, logo, …). SQLite no permite ALTER de PK, así
      // que se reconstruye la tabla conservando los valores con center_id = 1.
      const settingsCols = sqlite.prepare("PRAGMA table_info(app_settings)").all() as Array<{ name: string }>;
      if (!settingsCols.some((c) => c.name === "center_id")) {
        sqlite.exec(`
ALTER TABLE app_settings RENAME TO app_settings_old;
CREATE TABLE app_settings (
  key TEXT NOT NULL,
  center_id INTEGER NOT NULL DEFAULT 1,
  value TEXT NOT NULL,
  PRIMARY KEY (key, center_id)
);
INSERT INTO app_settings (key, center_id, value) SELECT key, 1, value FROM app_settings_old;
DROP TABLE app_settings_old;
`);
        console.log("   + app_settings reconstruida con clave (key, center_id)");
      }
    },
  },
  {
    version: "0005",
    name: "proveedores_erp",
    up: () => {
      // ── Maestro de proveedores (ERP) ────────────────────────────────
      // Proveedores por centro, reutilizables en contratos y órdenes de
      // compra. El CIF es único (identificador legal global).
      sqlite.exec(`
CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  cif TEXT NOT NULL UNIQUE,
  contact_name TEXT,
  email TEXT,
  phone TEXT,
  address TEXT,
  notes TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  center_id INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);`);
      console.log("   + tabla suppliers (maestro de proveedores)");

      // ── OCs ampliadas: número de OC por centro, proveedor y recepción ──
      addColumnIfMissing("contracts", "supplier_id", "supplier_id INTEGER");
      // SQLite no permite quitar un CHECK con ALTER: se reconstruye la tabla
      // purchase_orders ampliada (lógica + columnas ERP: po_number, supplier_id,
      // received_qty, cost_center, expected_date, center_id).
      const poDdl = (sqlite.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='purchase_orders'").get() as { sql: string } | undefined)?.sql ?? "";
      if (!poDdl.includes("recibido_parcial")) {
        sqlite.exec(`
ALTER TABLE purchase_orders RENAME TO purchase_orders_old;
CREATE TABLE purchase_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  part_id INTEGER NOT NULL REFERENCES parts(id),
  po_number TEXT NOT NULL DEFAULT '',
  supplier_id INTEGER,
  qty INTEGER NOT NULL,
  received_qty INTEGER NOT NULL DEFAULT 0,
  unit_price REAL,
  state TEXT NOT NULL DEFAULT 'pedido' CHECK (state IN ('pedido','recibido_parcial','recibido','cancelado')),
  cost_center TEXT,
  expected_date TEXT,
  requested_by TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL,
  received_at TEXT,
  center_id INTEGER NOT NULL DEFAULT 1
);
INSERT INTO purchase_orders (id, part_id, qty, unit_price, state, requested_by, notes, created_at, received_at)
  SELECT id, part_id, qty, unit_price, state, requested_by, notes, created_at, received_at FROM purchase_orders_old;
DROP TABLE purchase_orders_old;
`);
        console.log("   + purchase_orders reconstruida (recepción parcial + columnas ERP)");
      }

      // Los pedidos existentes arrastran el centro de su repuesto.
      sqlite.exec(`
UPDATE purchase_orders
SET center_id = (SELECT center_id FROM parts WHERE parts.id = purchase_orders.part_id)
WHERE center_id = 1;`);
      // Serie OC-<año>-<NNN> secuencial por centro para los pedidos previos.
      const year = new Date().getFullYear();
      const poRows = sqlite.prepare("SELECT id, center_id FROM purchase_orders ORDER BY center_id, id").all() as Array<{ id: number; center_id: number }>;
      const seq = new Map<number, number>();
      for (const r of poRows) {
        const n = (seq.get(r.center_id) ?? 0) + 1;
        seq.set(r.center_id, n);
        sqlite
          .prepare("UPDATE purchase_orders SET po_number = ? WHERE id = ?")
          .run(`OC-${year}-${String(n).padStart(3, "0")}`, r.id);
      }
      sqlite.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_purchase_orders_po_center ON purchase_orders (center_id, po_number);");
      console.log(`   + purchase_orders con po_number/supplier_id/received_qty/center_id (${poRows.length} OC con numeración)`);

      // ── Bootstrap del superadmin ────────────────────────────────────
      // Si existe exactamente un usuario admin activo y nadie es superadmin,
      // ese admin pasa a ser el administrador global (evita el paso manual de
      // promoverlo tras pasar a multi-centro).
      const activeAdmins = sqlite
        .prepare("SELECT id, name FROM users WHERE role = 'admin' AND active = 1")
        .all() as Array<{ id: number; name: string }>;
      const anySuper = sqlite.prepare("SELECT id FROM users WHERE superadmin = 1").get();
      if (activeAdmins.length === 1 && !anySuper) {
        sqlite.prepare("UPDATE users SET superadmin = 1 WHERE id = ?").run(activeAdmins[0].id);
        console.log(`   + ${activeAdmins[0].name} promovido a superadministrador global (único admin)`);
      }
    },
  },
  {
    version: "0006",
    name: "indices_consultas",
    up: () => {
      // Índices para los puntos calientes medidos en la prueba de concurrencia
      // (docs/RENDIMIENTO.md): filtrados por centro, listados paginados,
      // ordenaciones por fecha y estado, y la agenda de preventivo. Sin ellos
      // cada petición recorre la tabla completa (fine con 100 filas; con
      // decenas de miles domina el coste de la consulta).
      const idx = [
        "CREATE INDEX IF NOT EXISTS idx_equipment_center ON equipment (center_id);",
        "CREATE INDEX IF NOT EXISTS idx_equipment_center_status ON equipment (center_id, status);",
        "CREATE INDEX IF NOT EXISTS idx_equipment_department ON equipment (department);",
        "CREATE INDEX IF NOT EXISTS idx_work_orders_center_status ON work_orders (center_id, status);",
        "CREATE INDEX IF NOT EXISTS idx_work_orders_closed_at ON work_orders (closed_at);",
        "CREATE INDEX IF NOT EXISTS idx_work_orders_equipment ON work_orders (equipment_id);",
        "CREATE INDEX IF NOT EXISTS idx_service_requests_center_status ON service_requests (center_id, status);",
        "CREATE INDEX IF NOT EXISTS idx_pm_schedules_center_due ON pm_schedules (center_id, next_due);",
        "CREATE INDEX IF NOT EXISTS idx_notifications_recipient_read ON notifications (recipient, read);",
        "CREATE INDEX IF NOT EXISTS idx_notifications_center_created ON notifications (center_id, created_at);",
        "CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log (created_at);",
        "CREATE INDEX IF NOT EXISTS idx_audit_log_actor ON audit_log (actor);",
      ];
      for (const statement of idx) sqlite.exec(statement);
      console.log(`   + ${idx.length} índices para listados y agregados`);
    },
  },
  {
    version: "0007",
    name: "indices_notificaciones",
    up: () => {
      // La campana (/api/notifications/mine) consulta por centro + destinatario
      // ("role:<rol>") ordenando por fecha; sin un índice que combine ambas
      // cláusulas recorría las ~59.000 notificaciones acumuladas (~27 ms por
      // petición) y es el endpoint que la web sondea cada 60 s por usuario.
      const idx = [
        "CREATE INDEX IF NOT EXISTS idx_notifications_center_recipient_created ON notifications (center_id, recipient, created_at);",
        "CREATE INDEX IF NOT EXISTS idx_notifications_center_recipient_read ON notifications (center_id, recipient, read);",
      ];
      for (const statement of idx) sqlite.exec(statement);
      console.log(`   + ${idx.length} índices de notificaciones`);
    },
  },
  {
    version: "0008",
    name: "analyze_planificador",
    up: () => {
      // Estadísticas para el optimizador de SQLite: sin ellas el planificador
      // eligía recorrer la tabla completa en la campana (27 ms) en lugar de
      // usar los índices de la migración 0007 (0,17 ms). Con datos grandes se
      // recomienda repetirlo como mantenimiento (ver docs/RENDIMIENTO.md).
      sqlite.exec("ANALYZE");
    },
  },
  {
    version: "0009",
    name: "indices_pendientes_certificados",
    up: () => {
      // Índices para los endpoints reescritos en SQL (tanda 8, docs/RENDIMIENTO.md):
      // - /api/alerts ahora filtra repuestos, contratos, calibraciones y
      //   garantías por centro + fecha con COUNT(*) en SQL.
      // - /api/certificates/book pagina con ORDER BY created_at y la numeración
      //   secuencial busca por (type, ref_id) con JOIN.
      // - El informe TCO agrupa part_usages por equipo/repuesto.
      const idx = [
        "CREATE INDEX IF NOT EXISTS idx_parts_center ON parts (center_id);",
        "CREATE INDEX IF NOT EXISTS idx_contracts_center ON contracts (center_id);",
        "CREATE INDEX IF NOT EXISTS idx_contracts_end_date ON contracts (end_date);",
        "CREATE INDEX IF NOT EXISTS idx_calibration_instruments_center_due ON calibration_instruments (center_id, next_due);",
        "CREATE INDEX IF NOT EXISTS idx_equipment_warranty_until ON equipment (warranty_until);",
        "CREATE INDEX IF NOT EXISTS idx_certificates_created ON certificates (created_at);",
        "CREATE INDEX IF NOT EXISTS idx_certificates_type_ref ON certificates (type, ref_id);",
        "CREATE INDEX IF NOT EXISTS idx_part_usages_equipment ON part_usages (equipment_id);",
        "CREATE INDEX IF NOT EXISTS idx_part_usages_part ON part_usages (part_id);",
      ];
      for (const statement of idx) sqlite.exec(statement);
      console.log(`   + ${idx.length} índices para pendientes, certificados y TCO`);
    },
  },
  {
    version: "0010",
    name: "indices_share_contratos_adjuntos",
    up: () => {
      // Índices para los endpoints reescritos en SQL de la tanda 9:
      // - /api/share/* (resumen, equipo y libro de certificados) pagina y
      //   agrega por centro: share_links(center_id, …), equipment(center_id,
      //   department, name) para el ORDER BY del listado público.
      // - /api/contracts pagina por (center_id, end_date).
      // - Detalle de equipo: adjuntos, tests y eventos de calibración se
      //   buscan por su entidad.
      const idx = [
        "CREATE INDEX IF NOT EXISTS idx_share_links_center_created ON share_links (center_id, created_at);",
        "CREATE INDEX IF NOT EXISTS idx_share_links_center_expires ON share_links (center_id, expires_at);",
        "CREATE INDEX IF NOT EXISTS idx_equipment_center_dept_name ON equipment (center_id, department, name);",
        "CREATE INDEX IF NOT EXISTS idx_contracts_center_end ON contracts (center_id, end_date);",
        "CREATE INDEX IF NOT EXISTS idx_attachments_entity ON attachments (entity_type, entity_id);",
        "CREATE INDEX IF NOT EXISTS idx_test_results_equipment ON test_results (equipment_id);",
        "CREATE INDEX IF NOT EXISTS idx_calibration_events_instrument ON calibration_events (instrument_id);",
        // El scheduler (cada 6 h) filtra por vencimiento/stock sin recorrer tablas enteras:
        "CREATE INDEX IF NOT EXISTS idx_pm_schedules_next_due ON pm_schedules (next_due);",
        "CREATE INDEX IF NOT EXISTS idx_calibration_instruments_next_due ON calibration_instruments (next_due);",
        "CREATE INDEX IF NOT EXISTS idx_parts_stock ON parts (stock);",
        "CREATE INDEX IF NOT EXISTS idx_work_orders_pm_schedule ON work_orders (pm_schedule_id);",
      ];
      for (const statement of idx) sqlite.exec(statement);
      console.log(`   + ${idx.length} índices para share, contratos y detalle de equipo`);
    },
  },
  {
    version: "0011",
    name: "login_por_usuario",
    up: () => {
      // Login con usuario en lugar de email. El email se conserva como dato de
      // contacto. A las cuentas históricas se les deriva un usuario del correo
      // (parte local), desduplicando con sufijos numéricos.
      addColumnIfMissing("users", "username", "username TEXT NOT NULL DEFAULT ''");
      const rows = sqlite.prepare("SELECT id, email FROM users ORDER BY id").all() as Array<{ id: number; email: string }>;
      const used = new Set<string>();
      const update = sqlite.prepare("UPDATE users SET username = ? WHERE id = ?");
      const base = (email: string, id: number) => {
        const local = (email.split("@")[0] ?? "").toLowerCase().replace(/[^a-z0-9._-]/g, "");
        return local.length >= 3 ? local.slice(0, 32) : `usuario${id}`;
      };
      for (const row of rows) {
        const root = base(row.email, row.id);
        let candidate = root;
        let n = 1;
        while (used.has(candidate)) candidate = `${root.slice(0, 29)}${++n}`;
        used.add(candidate);
        update.run(candidate, row.id);
      }
      // Índice único parcial: las cuentas antiguas no pueden quedar sin usuario,
      // pero un valor vacío no bloquea inserciones de herramientas externas.
      sqlite.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username ON users (username) WHERE username <> '';");
      if (rows.length > 0) console.log(`   + usuarios con login por nombre (${rows.length} migrados)`);
    },
  },
];

/** Journal: registra qué versiones ya están aplicadas en esta BD. */
function ensureJournal() {
  sqlite.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       version TEXT PRIMARY KEY,
       name TEXT NOT NULL,
       applied_at TEXT NOT NULL
     )`
  );
}

export function getAppliedVersions(): Set<string> {
  ensureJournal();
  const rows = sqlite.prepare("SELECT version FROM schema_migrations").all() as Array<{ version: string }>;
  return new Set(rows.map((r) => r.version));
}

export function runMigrations(): string[] {
  ensureJournal();
  const applied = getAppliedVersions();
  const done: string[] = [];

  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    const apply = sqlite.transaction(() => {
      m.up();
      sqlite
        .prepare("INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)")
        .run(m.version, m.name, new Date().toISOString());
    });
    try {
      apply();
      done.push(`${m.version}_${m.name}`);
      console.log(`   ✓ migración ${m.version}_${m.name}`);
    } catch (err) {
      console.error(`   ✗ falló la migración ${m.version}_${m.name}:`, err);
      throw err;
    }
  }
  return done;
}

// Ejecuta las pendientes al importar (arranque de dev/Docker y tests)
runMigrations();
console.log(`✅ Esquema SQLite al día en data/biomed.db (${MIGRATIONS.length} migración(es) definida(s))`);