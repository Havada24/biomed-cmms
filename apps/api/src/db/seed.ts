import bcrypt from "bcryptjs";
import { randomBytes } from "node:crypto";
import { db, now, addDays } from "./client.ts";
import {
  users,
  centers,
  equipment,
  workOrders,
  serviceRequests,
  pmSchedules,
  testResults,
  calibrationInstruments,
  calibrationEvents,
  notifications,
  appSettings,
  woChecklistItems,
  testTemplates,
  parts,
  partUsages,
  contracts,
  suppliers,
  purchaseOrders,
  shareLinks,
  auditLog,
} from "./schema.ts";
import { sql } from "drizzle-orm";

async function seed() {
  // En producción no se siembra una contraseña por defecto: exige SEED_ADMIN_PASSWORD
  // (y opcionalmente SEED_ADMIN_EMAIL) para crear el primer usuario administrador.
  const isProd = process.env.NODE_ENV === "production";
  const adminEmail = process.env.SEED_ADMIN_EMAIL?.toLowerCase() || "admin@demo.local";
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || (isProd ? "" : "admin123");
  if (isProd && !adminPassword) {
    console.error("⛔ En producción la siembra exige SEED_ADMIN_PASSWORD (y opcionalmente SEED_ADMIN_EMAIL) en el entorno.");
    process.exit(1);
  }

  // Limpia (solo si no hay usuarios) para no pisar datos reales
  const existing = db.select({ id: users.id }).from(users).all();
  if (existing.length > 0) {
    console.log("ℹ️  Ya hay usuarios; no se re-siembra.");
    return;
  }

  const t = now();
  const pass = (p: string) => bcrypt.hashSync(p, 10);

  // ── Centros (multi-centro) ───────────────────────────────────────
  // La migración 0004 ya crea el centro base id 1; aquí se renombra con un
  // nombre demo y se añade un segundo centro para probar el aislamiento.
  const baseCenter = db.select().from(centers).where(sql`${centers.id} = 1`).get();
  if (baseCenter) {
    db.update(centers).set({ name: "Hospital General", code: "general" }).where(sql`${centers.id} = 1`).run();
  }
  const satellite = db
    .insert(centers)
    .values({ name: "Hospital Satélite", code: "satellite", active: true, createdAt: t })
    .onConflictDoNothing()
    .returning()
    .get();
  const satId = satellite?.id ?? 2;
  console.log("🏥 Centros: Hospital General (principal) + Hospital Satélite");
  // Firma de ejemplo (trazo SVG en data URL) para los registros demo
  const SIG_DATA_URL =
    "data:image/svg+xml;utf8," +
    encodeURIComponent(
      "<svg xmlns='http://www.w3.org/2000/svg' width='300' height='90'>" +
        "<path d='M18,65 C34,28 48,20 66,52 S86,74 104,46 S124,22 146,58 S172,76 196,44 S228,24 258,62 S276,60 284,38' " +
        "stroke='%23475569' stroke-width='2.6' fill='none' stroke-linecap='round'/>" +
        "</svg>"
    );
  const [admin, tec, enf] = db
    .insert(users)
    .values([
      { name: "Ana Admin", username: "admin", email: adminEmail, passwordHash: pass(adminPassword), role: "admin", active: true, superadmin: true, centerId: 1, createdAt: t },
      { name: "Luis Técnico", username: "tecnico", email: "tecnico@demo.local", passwordHash: pass("tecnico123"), role: "tecnico", active: true, centerId: 1, createdAt: t },
      { name: "Marta Enfermería", username: "enfermeria", email: "enfermeria@demo.local", passwordHash: pass("enfermeria123"), role: "enfermeria", active: true, centerId: 1, createdAt: t },
    ])
    .returning()
    .all();

  console.log(`👤 Usuarios: ${admin.username}${isProd ? "" : " / admin123"} · ${tec.username}${isProd ? "" : " / tecnico123"}`);

  // Usuarios del segundo centro (demostración de aislamiento multi-centro)
  const satAdmin = db
    .insert(users)
    .values([
      { name: "Sara Admin", username: "admin2", email: "admin2@demo.local", passwordHash: pass("admin123"), role: "admin", active: true, superadmin: false, centerId: satId, createdAt: t },
      { name: "Pablo Técnico", username: "tecnico2", email: "tecnico2@demo.local", passwordHash: pass("tecnico123"), role: "tecnico", active: true, superadmin: false, centerId: satId, createdAt: t },
    ])
    .returning()
    .all();
  console.log(`🏥 ${satAdmin.length} usuarios del Hospital Satélite: admin2 / tecnico2 (admin123 / tecnico123)`);

  const eqs = db
    .insert(equipment)
    .values([
      { name: "Monitor multiparamétrico", brand: "Philips", model: "IntelliVue MX450", serial: "MX450-78231", inventoryNo: "HM-0001", category: "Monitorización", riskClass: "alto", status: "operativo", department: "UCI", location: "UCI-3", gmdn: "47436", umdns: "11-352", provider: "Philips Health", purchaseDate: "2021-03-15", warrantyUntil: "2024-03-15", notes: null, createdAt: t },
      { name: "Desfibrilador", brand: "ZOLL", model: "R Series", serial: "RS-04-88210", inventoryNo: "HM-0002", category: "Resucitación", riskClass: "alto", status: "operativo", department: "Urgencias", location: "URG-1", gmdn: "40253", umdns: "11-365", provider: "ZOLL Iberia", purchaseDate: "2020-11-02", warrantyUntil: "2026-11-02", notes: null, createdAt: t },
      { name: "Bomba de infusión", brand: "B.Braun", model: "Perfusor Space", serial: "PS-33910", inventoryNo: "HM-0003", category: "Infusión", riskClass: "medio", status: "operativo", department: "Hospitalización", location: "PLA-2-14", gmdn: "82404", umdns: "17-198", provider: "B.Braun Medical", purchaseDate: "2022-06-10", warrantyUntil: "2025-06-10", notes: null, createdAt: t },
      { name: "Ventilador mecánico", brand: "Dräger", model: "Evita V300", serial: "EV300-55210", inventoryNo: "HM-0004", category: "Soporte respiratorio", riskClass: "alto", status: "en_mantenimiento", department: "UCI", location: "UCI-1", gmdn: "48207", umdns: "16-017", provider: "Dräger España", purchaseDate: "2019-09-20", warrantyUntil: "2024-09-20", notes: "Avería recurrente en placa de gas", createdAt: t },
      { name: "Electrocardiógrafo", brand: "GE", model: "MAC 2000", serial: "MAC2-77341", inventoryNo: "HM-0005", category: "Cardiología", riskClass: "medio", status: "operativo", department: "Cardiología", location: "CAR-2", gmdn: "56500", umdns: "11-373", provider: "GE Healthcare", purchaseDate: "2021-01-08", warrantyUntil: "2024-01-08", notes: null, createdAt: t },
      { name: "Analizador de gases", brand: "Radiometer", model: "ABL90 FLEX", serial: "ABL90-11820", inventoryNo: "HM-0006", category: "Laboratorio", riskClass: "alto", status: "averiado", department: "Laboratorio", location: "LAB-1", gmdn: "45216", umdns: "14-737", provider: "Radiometer Ibérica", purchaseDate: "2022-02-01", warrantyUntil: "2025-02-01", notes: "Alarma de calibración", createdAt: t },
      { name: "Lámpara de quirófano", brand: "Maquet", model: "Volista 700", serial: "VOL-2210", inventoryNo: "HM-0007", category: "Quirófano", riskClass: "medio", status: "operativo", department: "Quirófano", location: "Q-2", gmdn: "57157", umdns: "13-571", provider: "Getinge", purchaseDate: "2018-05-12", warrantyUntil: "2023-05-12", notes: null, createdAt: t },
      { name: "Autoclave", brand: "Tuttnauer", model: "E2632", serial: "E2632-0991", inventoryNo: "HM-0008", category: "Esterilización", riskClass: "medio", status: "operativo", department: "Esterilización", location: "CYE-1", gmdn: "46372", umdns: "16-056", provider: "Tuttnauer España", purchaseDate: "2020-08-25", warrantyUntil: "2025-08-25", notes: null, createdAt: t },
      { name: "Ecógrafo", brand: "Canon", model: "Aplio i800", serial: "APL-66110", inventoryNo: "HM-0009", category: "Imagen", riskClass: "medio", status: "operativo", department: "Radiología", location: "RAD-3", gmdn: "47039", umdns: "11-390", provider: "Canon Medical", purchaseDate: "2021-10-03", warrantyUntil: "2027-10-03", notes: null, createdAt: t },
      { name: "Cama articulada", brand: "Hill-Rom", model: "VersaCare", serial: "VC-2211", inventoryNo: "HM-0010", category: "Hostelería clínica", riskClass: "bajo", status: "operativo", department: "Hospitalización", location: "PLA-1-06", gmdn: "49074", umdns: "13-685", provider: "Hill-Rom", purchaseDate: "2019-12-01", warrantyUntil: "2024-12-01", notes: null, createdAt: t },
      { name: "Pulsioxímetro de mano", brand: "Masimo", model: "Rad-97", serial: "R97-88310", inventoryNo: "HM-0011", category: "Monitorización", riskClass: "medio", status: "operativo", department: "Pediatría", location: "PED-2", gmdn: "42797", umdns: "11-376", provider: "Masimo España", purchaseDate: "2022-04-14", warrantyUntil: "2025-04-14", notes: null, createdAt: t },
      { name: "Bisturí eléctrico", brand: "Erbe", model: "VIO 300D", serial: "VIO-55120", inventoryNo: "HM-0012", category: "Quirófano", riskClass: "alto", status: "operativo", department: "Quirófano", location: "Q-1", gmdn: "42542", umdns: "11-589", provider: "Erbe España", purchaseDate: "2020-03-30", warrantyUntil: "2025-03-30", notes: "Placa neutra a revisar", createdAt: t },
    ])
    .returning()
    .all();

  console.log(`🩺 ${eqs.length} equipos sembrados`);

  const start = addDays(t, -120);

  const wos = db.insert(workOrders).values([
    { equipmentId: eqs[3].id, type: "correctiva", status: "en_curso", priority: "alta", assignedTo: "Luis Técnico", openedBy: "Ana Admin", description: "Fallo de placa de gas — sustitución de electroválvula", resolution: null, cost: 420, hours: 6, source: "manual", createdAt: addDays(start, 2), closedAt: null },
    { equipmentId: eqs[5].id, type: "correctiva", status: "pendiente", priority: "alta", assignedTo: null, openedBy: "Ana Admin", description: "Alarma de calibración persistente en analizador de gases", resolution: null, cost: null, hours: null, source: "aviso", createdAt: addDays(start, 5), closedAt: null },
    { equipmentId: eqs[0].id, type: "preventiva", status: "completada", priority: "media", assignedTo: "Luis Técnico", openedBy: "Sistema PM", description: "PM semestral: seguridad eléctrica + funcional", resolution: "Aprobado. Sin anomalías.", cost: 60, hours: 2, source: "pm", createdAt: addDays(start, 30), closedAt: addDays(start, 30), signedBy: "Luis Técnico", signedAt: addDays(start, 30), signatureUrl: SIG_DATA_URL },
    { equipmentId: eqs[1].id, type: "inspeccion", status: "completada", priority: "media", assignedTo: "Luis Técnico", openedBy: "Ana Admin", description: "Verificación: carga de batería y descarga simulada 200J", resolution: "Batería ok, energía 204J ±2%.", cost: 0, hours: 1.5, source: "manual", createdAt: addDays(start, 45), closedAt: addDays(start, 45), signedBy: "Luis Técnico", signedAt: addDays(start, 45), signatureUrl: SIG_DATA_URL },
    { equipmentId: eqs[2].id, type: "correctiva", status: "completada", priority: "media", assignedTo: "Luis Técnico", openedBy: "Marta Enfermería", description: "Alarma de oclusión falsa — retirada de suciedad en cámara", resolution: "Limpieza de sensor de presión.", cost: 0, hours: 1, source: "aviso", createdAt: addDays(start, 60), closedAt: addDays(start, 60), signedBy: "Luis Técnico", signedAt: addDays(start, 60), signatureUrl: SIG_DATA_URL },
    { equipmentId: eqs[8].id, type: "preventiva", status: "en_espera_pieza", priority: "baja", assignedTo: "Luis Técnico", openedBy: "Sistema PM", description: "PM anual: revisión de sonda y calibración de consola", resolution: null, cost: null, hours: null, source: "pm", createdAt: addDays(start, 20), closedAt: null },
  ]).returning().all();

  // Checklist para las OTs abiertas (PM/ejecución)
  db.insert(woChecklistItems).values([
    // OT ventilador en curso
    { workOrderId: wos[0].id, label: "Cortar suministro de gas", done: true, note: null },
    { workOrderId: wos[0].id, label: "Sustituir electroválvula", done: true, note: "Ref. 80210" },
    { workOrderId: wos[0].id, label: "Prueba de fugas del circuito", done: false, note: null },
    { workOrderId: wos[0].id, label: "Verificación funcional y calibración de sensores", done: false, note: null },
    // OT ecógrafo en espera de pieza
    { workOrderId: wos[5].id, label: "Revisar sonda abdominal C5-1", done: false, note: null },
    { workOrderId: wos[5].id, label: "Calibrar consola y monitor", done: false, note: null },
    { workOrderId: wos[5].id, label: "Sustituir filtros de ventilación", done: false, note: null },
  ]).run();

  db.insert(serviceRequests).values([
    { equipmentId: eqs[5].id, reportedBy: "Marta Enfermería", description: "El analizador da error de calibración al abrir", status: "convertido", workOrderId: 2, createdAt: addDays(start, 5) },
    { equipmentId: eqs[2].id, reportedBy: "Marta Enfermería", description: "Alarma de oclusión sin causa aparente", status: "convertido", workOrderId: 5, createdAt: addDays(start, 60) },
    { equipmentId: eqs[4].id, reportedBy: "P. Consultas", description: "No imprime el papel de la prueba", status: "abierto", workOrderId: null, createdAt: addDays(start, 1) },
  ]).run();

  db.insert(pmSchedules).values([
    { equipmentId: eqs[0].id, title: "PM monitor multiparamétrico", intervalDays: 180, lastRun: addDays(start, 30), nextDue: addDays(start, 210), templateChecks: ["Seguridad eléctrica (62353)", "Verificación funcional ECG/SpO2/NIBP", "Estado de batería"] },
    { equipmentId: eqs[1].id, title: "PM desfibrilador", intervalDays: 90, lastRun: addDays(start, 45), nextDue: addDays(start, 135), templateChecks: ["Descarga simulada ±2%", "Batería y cargador", "Electrodos y caducidad"] },
    { equipmentId: eqs[2].id, title: "PM bomba de infusión", intervalDays: 365, lastRun: addDays(start, 80), nextDue: addDays(start, 445), templateChecks: ["Precisión de flujo ±5%", "Alarmas y oclusión", "Limpieza interna"] },
    { equipmentId: eqs[3].id, title: "PM ventilador", intervalDays: 180, lastRun: null, nextDue: addDays(start, 10), templateChecks: ["Seguridad eléctrica", "Flujo tidal y sensor", "Batería interna"] },
    { equipmentId: eqs[8].id, title: "PM ecógrafo", intervalDays: 365, lastRun: addDays(start, 20), nextDue: addDays(start, 395), templateChecks: ["Sonda y conectores", "Calibración de consola", "Filtros de ventilación"] },
  ]).run();

  db.insert(testResults).values([
    { equipmentId: eqs[0].id, testedAt: addDays(start, 30), testerBrand: "Rigel", testerModel: "62353+", standard: "IEC/EN 62353", method: "fuga_directa", value: 86, unit: "µA", limit: 500, passed: true, notes: "Corriente de fuga de equipo OK", operator: "Luis Técnico" },
    { equipmentId: eqs[0].id, testedAt: addDays(start, 30), testerBrand: "Rigel", testerModel: "62353+", standard: "IEC/EN 62353", method: "tierra", value: 0.12, unit: "Ω", limit: 0.2, passed: true, notes: null, operator: "Luis Técnico" },
    { equipmentId: eqs[1].id, testedAt: addDays(start, 45), testerBrand: "Fluke", testerModel: "Impulse 7000DP", standard: "IEC/EN 62353", method: "funcional", value: 204, unit: "J", limit: 200, passed: true, notes: "Descarga simulada", operator: "Luis Técnico" },
    { equipmentId: eqs[4].id, testedAt: addDays(start, 10), testerBrand: "Rigel", testerModel: "288+", standard: "IEC/EN 62353", method: "aislamiento", value: 12, unit: "MΩ", limit: 2, passed: true, notes: null, operator: "Luis Técnico" },
  ]).run();

  // Instrumentos de verificación del propio servicio (calibración ISO/IEC 17025)
  const calInsts = db
    .insert(calibrationInstruments)
    .values([
      { name: "Analizador de seguridad eléctrica", brand: "Rigel", model: "62353+", serial: "R623-4401", category: "Seguridad eléctrica", location: "Taller electromedicina", intervalDays: 365, lastCalibrated: addDays(start, 60), nextDue: addDays(start, 425), certificateNo: "ENAC-2025-1184", accredited: true, certLab: "Applus+ Gometrics", notes: null, createdAt: t },
      { name: "Simulador de signos vitales", brand: "Fluke", model: "ProSim 8", serial: "PS8-7712", category: "Simulación fisiológica", location: "Taller electromedicina", intervalDays: 365, lastCalibrated: addDays(start, 220), nextDue: addDays(start, 590), certificateNo: "FLK-2025-231", accredited: true, certLab: "Trescal", notes: "Uso interno", createdAt: t },
      { name: "Analizador de desfibriladores", brand: "Fluke", model: "Impulse 7000DP", serial: "I7-0912", category: "Desfibrilación", location: "Taller electromedicina", intervalDays: 730, lastCalibrated: addDays(start, 5), nextDue: addDays(start, 35), certificateNo: "FLK-2024-889", accredited: false, certLab: "Fabricante", notes: "Próxima calibración próxima", createdAt: t },
      { name: "Multímetro de referencia", brand: "Keysight", model: "34461A", serial: "3446-22091", category: "Metrología eléctrica", location: "Taller electromedicina", intervalDays: 365, lastCalibrated: addDays(start, 400), nextDue: addDays(start, 20), certificateNo: "ENAC-2024-3321", accredited: true, certLab: "ENAC lab. Madrid", notes: null, createdAt: t },
    ])
    .returning()
    .all();

  db.insert(calibrationEvents).values([
    { instrumentId: calInsts[0].id, calibratedAt: addDays(start, 60), dueDate: addDays(start, 425), certificateNo: "ENAC-2025-1184", result: "ok", accredited: true, labName: "Applus+ Gometrics", notes: "ET, corrientes de fuga, aislamiento", operator: "Luis Técnico" },
    { instrumentId: calInsts[1].id, calibratedAt: addDays(start, 220), dueDate: addDays(start, 590), certificateNo: "FLK-2025-231", result: "ok", accredited: true, labName: "Trescal", notes: null, operator: "Luis Técnico" },
    { instrumentId: calInsts[2].id, calibratedAt: addDays(start, 5), dueDate: addDays(start, 35), certificateNo: "FLK-2024-889", result: "ok", accredited: false, labName: "Fabricante", notes: null, operator: "Luis Técnico" },
    { instrumentId: calInsts[3].id, calibratedAt: addDays(start, 400), dueDate: addDays(start, 20), certificateNo: "ENAC-2024-3321", result: "ok", accredited: true, labName: "ENAC lab. Madrid", notes: "Magnitudes: V, I, R", operator: "Luis Técnico" },
  ]).run();

  console.log(`🔬 ${calInsts.length} instrumentos de calibración sembrados`);

  // Notificaciones de ejemplo (sin SMTP configurado → quedan pendientes)
  db.insert(notifications).values([
    {
      type: "aviso",
      title: `Nuevo aviso de avería: ${eqs[5].name}`,
      message: `Equipo: ${eqs[5].name} (${eqs[5].brand} ${eqs[5].model})\n\nAlarma de calibración en pantalla.\n\nNotificado por: Quirófano 1`,
      recipient: tec.email,
      status: "pendiente",
      createdAt: addDays(t, -3),
      sentAt: null,
    },
    {
      type: "sistema",
      title: "Bienvenida a Biomed CMMS",
      message: "El servicio de electromedicina está operativo. Configura el correo SMTP en Configuración para recibir avisos por email.",
      recipient: admin.email,
      status: "pendiente",
      createdAt: t,
      sentAt: null,
    },
  ]).run();

  db.insert(appSettings)
    .values({ key: "smtp", centerId: 1, value: JSON.stringify({ host: "", port: 587, user: "", pass: "", from: "", secure: false }) })
    .onConflictDoNothing()
    .run();

  // ── Plantillas de verificación IEC/EN 62353 por familia ──────────
  db.insert(testTemplates).values([
    {
      name: "Monitor multiparamétrico", category: "Monitorización", description: "Verificación periódica de seguridad eléctrica y funcional",
      checks: [
        { label: "Resistencia de tierra (conductor PE)", method: "tierra", unit: "Ω", limit: 0.2, direction: "max" },
        { label: "Corriente de fuga de equipo (fuga directa)", method: "fuga_directa", unit: "µA", limit: 500, direction: "max" },
        { label: "Corriente de fuga diferencial", method: "fuga_diferencial", unit: "µA", limit: 500, direction: "max" },
        { label: "Aislamiento red ↔ parte aplicada", method: "aislamiento", unit: "MΩ", limit: 2, direction: "min" },
        { label: "Verificación funcional ECG/SpO2/NIBP", method: "funcional", unit: null, limit: null, direction: "max" },
        { label: "Inspección visual y estado de cables", method: "visual", unit: null, limit: null, direction: "max" },
      ],
      createdAt: t,
    },
    {
      name: "Desfibrilador", category: "Resucitación", description: "Verificación de seguridad y energía de descarga",
      checks: [
        { label: "Resistencia de tierra", method: "tierra", unit: "Ω", limit: 0.2, direction: "max" },
        { label: "Corriente de fuga de equipo", method: "fuga_directa", unit: "µA", limit: 500, direction: "max" },
        { label: "Aislamiento red ↔ parte aplicada", method: "aislamiento", unit: "MΩ", limit: 2, direction: "min" },
        { label: "Descarga simulada 200 J (±15%)", method: "funcional", unit: "J", limit: 230, direction: "max" },
        { label: "Descarga simulada 360 J (±15%)", method: "funcional", unit: "J", limit: 414, direction: "max" },
        { label: "Electrodos y fechas de caducidad", method: "visual", unit: null, limit: null, direction: "max" },
      ],
      createdAt: t,
    },
    {
      name: "Bomba de infusión", category: "Infusión", description: "Precisión de flujo y alarmas",
      checks: [
        { label: "Resistencia de tierra", method: "tierra", unit: "Ω", limit: 0.2, direction: "max" },
        { label: "Corriente de fuga de equipo", method: "fuga_directa", unit: "µA", limit: 500, direction: "max" },
        { label: "Precisión de flujo (±5%)", method: "funcional", unit: "%", limit: 5, direction: "max" },
        { label: "Alarma de oclusión", method: "funcional", unit: null, limit: null, direction: "max" },
        { label: "Alarmas de batería y aire", method: "funcional", unit: null, limit: null, direction: "max" },
        { label: "Inspección visual", method: "visual", unit: null, limit: null, direction: "max" },
      ],
      createdAt: t,
    },
    {
      name: "Ventilador mecánico", category: "Soporte respiratorio", description: "Seguridad eléctrica y funcionamiento respiratorio",
      checks: [
        { label: "Resistencia de tierra", method: "tierra", unit: "Ω", limit: 0.2, direction: "max" },
        { label: "Corriente de fuga de equipo", method: "fuga_directa", unit: "µA", limit: 500, direction: "max" },
        { label: "Aislamiento red ↔ parte aplicada", method: "aislamiento", unit: "MΩ", limit: 2, direction: "min" },
        { label: "Volumen tidal y alarmas de presión", method: "funcional", unit: null, limit: null, direction: "max" },
        { label: "Batería interna y cargador", method: "funcional", unit: null, limit: null, direction: "max" },
        { label: "Inspección visual de circuito", method: "visual", unit: null, limit: null, direction: "max" },
      ],
      createdAt: t,
    },
    {
      name: "Electrocardiógrafo", category: "Cardiología", description: "Seguridad y calidad de señal ECG",
      checks: [
        { label: "Resistencia de tierra", method: "tierra", unit: "Ω", limit: 0.2, direction: "max" },
        { label: "Corriente de fuga de equipo", method: "fuga_directa", unit: "µA", limit: 500, direction: "max" },
        { label: "Aislamiento red ↔ parte aplicada", method: "aislamiento", unit: "MΩ", limit: 2, direction: "min" },
        { label: "Verificación de señal ECG (simulador)", method: "funcional", unit: null, limit: null, direction: "max" },
        { label: "Impresora de trazado", method: "funcional", unit: null, limit: null, direction: "max" },
      ],
      createdAt: t,
    },
    {
      name: "Bisturí eléctrico", category: "Quirófano", description: "Seguridad eléctrica y potencia de corte/coagulación",
      checks: [
        { label: "Resistencia de tierra", method: "tierra", unit: "Ω", limit: 0.2, direction: "max" },
        { label: "Corriente de fuga de equipo", method: "fuga_directa", unit: "µA", limit: 500, direction: "max" },
        { label: "Fuga del paciente (HF)", method: "fuga_paciente", unit: "µA", limit: 100, direction: "max" },
        { label: "Aislamiento red ↔ parte aplicada", method: "aislamiento", unit: "MΩ", limit: 2, direction: "min" },
        { label: "Modo corte/coagulación (carga)", method: "funcional", unit: "W", limit: null, direction: "max" },
        { label: "Placa neutra y cable de retorno", method: "visual", unit: null, limit: null, direction: "max" },
      ],
      createdAt: t,
    },
  ]).run();
  console.log("📋 6 plantillas 62353 sembradas");

  // ── Stock de repuestos ───────────────────────────────────────────
  const partRows = db
    .insert(parts)
    .values([
      { name: "Batería monitor MX450", partNumber: "45XL001", category: "Baterías", stock: 2, minStock: 3, unitCost: 210, unit: "ud", location: "Taller A3", notes: "Compat. IntelliVue MX450", createdAt: t },
      { name: "Sensor de SpO2 Masimo", partNumber: "MAS-LNCS", category: "Sensores", stock: 12, minStock: 5, unitCost: 95, unit: "ud", location: "Almacén 1", notes: null, createdAt: t },
      { name: "Electrodos de desfibrilación (pediátricos)", partNumber: "ZOL-8900", category: "Electrodos", stock: 4, minStock: 6, unitCost: 18, unit: "par", location: "Almacén 1", notes: null, createdAt: t },
      { name: "Electroválvula de gas ventilador", partNumber: "DRA-84-21", category: "Componentes", stock: 0, minStock: 1, unitCost: 340, unit: "ud", location: "Taller A2", notes: "Pedido pendiente al proveedor", createdAt: t },
      { name: "Cable de paciente ECG (5 derivaciones)", partNumber: "GE-MAC-5L", category: "Cables", stock: 9, minStock: 4, unitCost: 65, unit: "ud", location: "Almacén 1", notes: null, createdAt: t },
      { name: "Sonda ecográfica abdominal C5-1", partNumber: "C5-1", category: "Sondas", stock: 1, minStock: 1, unitCost: 2400, unit: "ud", location: "Taller A1", notes: "Bajo pedido especial", createdAt: t },
      { name: "Papel térmico ECG 210mm", partNumber: "PAP-210", category: "Consumibles", stock: 40, minStock: 10, unitCost: 3.5, unit: "rollo", location: "Almacén 2", notes: null, createdAt: t },
      { name: "Filtro de ventilación ecógrafo", partNumber: "CAN-AIR-F", category: "Filtros", stock: 2, minStock: 3, unitCost: 28, unit: "ud", location: "Almacén 2", notes: null, createdAt: t },
    ])
    .returning()
    .all();

  db.insert(partUsages).values([
    { partId: partRows[3].id, workOrderId: wos[0].id, equipmentId: eqs[3].id, qty: 1, operator: "Luis Técnico", note: "Sustitución en OT ventilador", usedAt: addDays(start, 4) },
    { partId: partRows[5].id, workOrderId: wos[5].id, equipmentId: eqs[8].id, qty: 1, operator: "Luis Técnico", note: "Pedida para PM ecógrafo", usedAt: addDays(start, 6) },
  ]).run();
  console.log(`🔧 ${partRows.length} repuestos sembrados`);

  // ── Contratos y garantías ────────────────────────────────────────
  db.insert(contracts).values([
    { supplier: "Philips Health Service", type: "mantenimiento", equipmentId: null, description: "Contrato integral del parque de monitorización", startDate: "2025-01-01", endDate: addDays(t, 25), annualCost: 45000, notes: "Incluye 4 visitas preventivas", createdAt: t },
    { supplier: "ZOLL Iberia", type: "garantia", equipmentId: eqs[1].id, description: "Garantía ampliada desfibriladores R Series", startDate: "2024-11-02", endDate: addDays(t, 300), annualCost: 3200, notes: null, createdAt: t },
    { supplier: "Cromasa (gases medicinales)", type: "servicio", equipmentId: eqs[3].id, description: "Soporte técnico de ventilación Dräger", startDate: "2025-03-01", endDate: addDays(t, 80), annualCost: 12000, notes: null, createdAt: t },
  ]).run();
  console.log("📄 3 contratos sembrados");

  // ── Proveedores (ERP) ───────────────────────────────────────────
  db.insert(suppliers).values([
    { name: "Philips Health Service", cif: "B82047123", contactName: "Marta Iglesias", email: "servicio@philips.es", phone: "913 480 200", address: "C/ María de Portugal 1, Madrid", notes: "Contrato marco de mantenimiento", centerId: 1, createdAt: t },
    { name: "Zoll Medical España", cif: "B85440987", contactName: "Javier Ruiz", email: "comercial@zoll.es", phone: "914 025 100", address: "Parque Empresarial Las Mercedes, Madrid", notes: "Repuestos y garantías desfibriladores", centerId: 1, createdAt: t },
    { name: "Cromasa Gases Medicinales", cif: "A28215634", contactName: "Carmen Ortiz", email: "ventas@cromasa.es", phone: "916 588 340", address: "C/ Verano 10, Alcalá de Henares", notes: null, centerId: 1, createdAt: t },
  ]).run();
  console.log("🏭 3 proveedores sembrados");

  // ── Pedidos de compra de repuestos ───────────────────────────────
  const poYear = new Date(t).getFullYear();
  db.insert(purchaseOrders).values([
    { partId: partRows[4].id, poNumber: `OC-${poYear}-001`, qty: 2, unitPrice: 340, state: "pedido", requestedBy: "Ana Admin", notes: "Reposición electroválvula (stock 0)", createdAt: addDays(t, 3), receivedAt: null },
    { partId: partRows[1].id, poNumber: `OC-${poYear}-002`, qty: 10, unitPrice: 18, state: "recibido", receivedQty: 10, requestedBy: "Luis Técnico", notes: "Electrodos pediátricos", createdAt: addDays(t, 12), receivedAt: addDays(t, 10) },
  ]).run();
  console.log("🛒 2 pedidos de compra sembrados");

  // ── Enlace de auditoría externa demo (caduca en 30 días) ─────────
  // Token aleatorio (imposible de adivinar como el anterior 'demo-auditor-2026')
  const shareToken = `demo-${randomBytes(6).toString("hex")}`;
  db.insert(shareLinks).values([
    { token: shareToken, label: "Auditoría externa demo", expiresAt: addDays(t, 30), createdAt: t, createdBy: "Ana Admin" },
  ]).run();
  console.log(`🔗 1 enlace de auditoría sembrado (token: ${shareToken}); compártelo por certificados → "Compartir enlace"`);

  // ── Log de auditoría demo ────────────────────────────────────────
  db.insert(auditLog).values([
    { actor: "Ana Admin", action: "equipo_creado", entityType: "equipment", entityId: eqs[0].id, details: JSON.stringify({ name: "Monitor multiparamétrico", inventoryNo: "HM-0001" }), createdAt: addDays(t, -120) },
    { actor: "Luis Técnico", action: "ot_completada_firmada", entityType: "work_order", entityId: wos[2].id, details: JSON.stringify({ signedBy: "Luis Técnico", cost: 60, hours: 2 }), createdAt: addDays(start, 30) },
    { actor: "Luis Técnico", action: "repuesto_consumido", entityType: "part", entityId: partRows[3].id, details: JSON.stringify({ qty: 1, workOrderId: wos[0].id, remaining: 0 }), createdAt: addDays(start, 4) },
    { actor: "Sistema", action: "pm_ejecutado", entityType: "pm_schedule", entityId: 3, details: JSON.stringify({ workOrderId: wos[5].id }), createdAt: addDays(start, 20) },
  ]).run();
  console.log("🕵️ 4 entradas de auditoría sembradas");

  // ── Segundo centro (demo de aislamiento multi-centro) ────────────
  const satEqs = db
    .insert(equipment)
    .values([
      { name: "Bomba de jeringa", brand: "B.Braun", model: "Perfusor Compact", serial: "PC-11023", inventoryNo: "ST-0001", category: "Infusión", riskClass: "medio", status: "operativo", department: "Hospitalización", location: "HS-PLA-1", gmdn: "82404", umdns: "17-198", provider: "B.Braun Medical", purchaseDate: "2023-05-01", warrantyUntil: "2026-05-01", notes: null, centerId: satId, createdAt: t },
      { name: "Carro de paradas", brand: "Baxter", model: "Epic", serial: "EP-9912", inventoryNo: "ST-0002", category: "Resucitación", riskClass: "alto", status: "operativo", department: "Urgencias", location: "HS-URG-2", gmdn: "43933", umdns: "11-450", provider: "Baxter Iberia", purchaseDate: "2022-09-12", warrantyUntil: "2025-09-12", notes: null, centerId: satId, createdAt: t },
    ])
    .returning()
    .all();

  const satWo = db
    .insert(workOrders)
    .values([
      { equipmentId: satEqs[0].id, type: "preventiva", status: "completada", priority: "media", plannedDate: null, assignedTo: "Pablo Técnico", openedBy: "Sara Admin", description: "PM anual bomba de jeringa: flujo y alarmas", resolution: "Precisión de flujo OK (±3%)", cost: 45, hours: 1, source: "pm", centerId: satId, createdAt: addDays(start, 15), closedAt: addDays(start, 15), signedBy: "Pablo Técnico", signedAt: addDays(start, 15), signatureUrl: SIG_DATA_URL },
    ])
    .returning()
    .all();

  db.insert(parts)
    .values([
      { name: "Jeringa desechable 50 ml", partNumber: "JER-50", category: "Consumibles", stock: 60, minStock: 20, unitCost: 0.4, unit: "ud", location: "Almacén HS-1", notes: null, centerId: satId, createdAt: t },
    ])
    .run();

  db.insert(contracts)
    .values([
      { supplier: "B.Braun Medical", type: "mantenimiento", equipmentId: null, description: "Contrato de mantenimiento del parque de infusión del satélite", startDate: "2025-06-01", endDate: addDays(t, 240), annualCost: 6500, notes: null, centerId: satId, createdAt: t },
    ])
    .run();

  db.insert(appSettings)
    .values({
      key: "center",
      centerId: satId,
      value: JSON.stringify({ hospitalName: "Hospital Satélite", hospitalSubtitle: "Unidad de electromedicina", regNumber: "REG-SAT-01", techManager: "Sara Admin", logo: "" }),
    })
    .onConflictDoNothing()
    .run();

  console.log(`🏥 Datos demo del Hospital Satélite: ${satEqs.length} equipos, 1 OT, 1 repuesto, 1 contrato`);

  console.log("✅ Seed completado. Ejecuta `npm run dev` para arrancar.");
}

seed().catch((e) => {
  console.error(e);
  process.exit(1);
});