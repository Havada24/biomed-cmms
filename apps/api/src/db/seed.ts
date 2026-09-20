import bcrypt from "bcryptjs";
import { db, now, addDays } from "./client.ts";
import { users, equipment, workOrders, serviceRequests, pmSchedules, testResults, calibrationInstruments, calibrationEvents, notifications, appSettings } from "./schema.ts";
import { sql } from "drizzle-orm";

async function seed() {
  // Limpia (solo si no hay usuarios) para no pisar datos reales
  const existing = db.select({ id: users.id }).from(users).all();
  if (existing.length > 0) {
    console.log("ℹ️  Ya hay usuarios; no se re-siembra.");
    return;
  }

  const t = now();
  const pass = (p: string) => bcrypt.hashSync(p, 10);
  const [admin, tec, enf] = db
    .insert(users)
    .values([
      { name: "Ana Admin", email: "admin@demo.local", passwordHash: pass("admin123"), role: "admin", active: true, createdAt: t },
      { name: "Luis Técnico", email: "tecnico@demo.local", passwordHash: pass("tecnico123"), role: "tecnico", active: true, createdAt: t },
      { name: "Marta Enfermería", email: "enfermeria@demo.local", passwordHash: pass("enfermeria123"), role: "enfermeria", active: true, createdAt: t },
    ])
    .returning()
    .all();

  console.log("👤 Usuarios:", admin.email, "/ admin123", "·", tec.email, "/ tecnico123");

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

  db.insert(workOrders).values([
    { equipmentId: eqs[3].id, type: "correctiva", status: "en_curso", priority: "alta", assignedTo: "Luis Técnico", openedBy: "Ana Admin", description: "Fallo de placa de gas — sustitución de electroválvula", resolution: null, cost: 420, hours: 6, source: "manual", createdAt: addDays(start, 2), closedAt: null },
    { equipmentId: eqs[5].id, type: "correctiva", status: "pendiente", priority: "alta", assignedTo: null, openedBy: "Ana Admin", description: "Alarma de calibración persistente en analizador de gases", resolution: null, cost: null, hours: null, source: "aviso", createdAt: addDays(start, 5), closedAt: null },
    { equipmentId: eqs[0].id, type: "preventiva", status: "completada", priority: "media", assignedTo: "Luis Técnico", openedBy: "Sistema PM", description: "PM semestral: seguridad eléctrica + funcional", resolution: "Aprobado. Sin anomalías.", cost: 60, hours: 2, source: "pm", createdAt: addDays(start, 30), closedAt: addDays(start, 30) },
    { equipmentId: eqs[1].id, type: "inspeccion", status: "completada", priority: "media", assignedTo: "Luis Técnico", openedBy: "Ana Admin", description: "Verificación: carga de batería y descarga simulada 200J", resolution: "Batería ok, energía 204J ±2%.", cost: 0, hours: 1.5, source: "manual", createdAt: addDays(start, 45), closedAt: addDays(start, 45) },
    { equipmentId: eqs[2].id, type: "correctiva", status: "completada", priority: "media", assignedTo: "Luis Técnico", openedBy: "Marta Enfermería", description: "Alarma de oclusión falsa — retirada de suciedad en cámara", resolution: "Limpieza de sensor de presión.", cost: 0, hours: 1, source: "aviso", createdAt: addDays(start, 60), closedAt: addDays(start, 60) },
    { equipmentId: eqs[8].id, type: "preventiva", status: "en_espera_pieza", priority: "baja", assignedTo: "Luis Técnico", openedBy: "Sistema PM", description: "PM anual: revisión de sonda y calibración de consola", resolution: null, cost: null, hours: null, source: "pm", createdAt: addDays(start, 20), closedAt: null },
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
    .values({ key: "smtp", value: JSON.stringify({ host: "", port: 587, user: "", pass: "", from: "", secure: false }) })
    .onConflictDoNothing()
    .run();

  console.log("✅ Seed completado. Ejecuta `npm run dev` para arrancar.");
}

seed().catch((e) => {
  console.error(e);
  process.exit(1);
});