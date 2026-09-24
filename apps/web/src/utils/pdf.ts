import type { jsPDF } from "jspdf";
import type { CalibrationEvent, CalibrationInstrument, CenterSettings, Equipment, TestResult } from "@biomed/shared";

interface CenterLine {
  hospitalName: string;
  hospitalSubtitle: string;
}

/** Cabecera hospitalaria + marco común de certificado A4. */
function frame(doc: jsPDF, title: string, ref: string, center: CenterLine) {
  doc.setFillColor(13, 148, 136); // teal
  doc.rect(0, 0, 210, 30, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(14);
  doc.text("Servicio de Electromedicina y Reparaciones", 20, 13);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(
    center.hospitalName ? `${center.hospitalName}${center.hospitalSubtitle ? ` · ${center.hospitalSubtitle}` : ""}` : "Hospital General Universitario · Departamento de Ingeniería Biomédica",
    20,
    19
  );
  doc.text("ISO 9001 · RD 1616/2009 · UNE-EN 62353 · ISO/IEC 17025", 20, 24);

  doc.setTextColor(30, 41, 59);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(15);
  doc.text(title, 105, 46, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(`Referencia: ${ref}`, 105, 52, { align: "center" });

  doc.setDrawColor(203, 213, 225);
  doc.line(20, 57, 190, 57);
}

function field(doc: jsPDF, label: string, value: string | null | undefined, x: number, y: number) {
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(label.toUpperCase(), x, y);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(30, 41, 59);
  doc.text(value ?? "—", x, y + 5);
}

function blockTitle(doc: jsPDF, text: string, y: number) {
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(20, y - 5, 170, 7, 1, 1, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  doc.text(text, 24, y);
}

function signatureBlock(doc: jsPDF, signer: string, signatureUrl: string | null, y: number, extra: string[] = []) {
  const yy = y + extra.length * 5;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  let cx = yy;
  for (const line of extra) {
    doc.text(line, 20, cx);
    cx += 5;
  }
  if (signatureUrl) {
    try {
      doc.addImage(signatureUrl, "PNG", 120, cx - 4, 55, 16);
    } catch {
      /* firma no incrustable */
    }
  }
  doc.setDrawColor(100, 116, 139);
  doc.line(120, cx + 16, 185, cx + 16);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(signer, 152, cx + 22, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text("Firma y sello del responsable", 152, cx + 27, { align: "center" });
}

function methodLabel(method: string): string {
  const map: Record<string, string> = {
    tierra: "Resistencia de tierra (PE)",
    fuga_directa: "Corriente de fuga de equipo",
    fuga_diferencial: "Corriente de fuga diferencial",
    fuga_paciente: "Corriente de fuga del paciente",
    aislamiento: "Resistencia de aislamiento",
    funcional: "Prueba funcional",
    visual: "Inspección visual",
    otros: "Otra comprobación",
  };
  return map[method] ?? method;
}

const passthrough = (raw: string) => raw.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Certificado de verificación de seguridad eléctrica UNE-EN 62353. */
export async function verificationCertificate(opts: {
  equipment: Equipment;
  test: TestResult;
  signer: string;
  signatureUrl: string | null;
  ref?: string;
  center?: CenterSettings;
}): Promise<jsPDF> {
  const { jsPDF } = await import("jspdf");
  const { equipment: e, test, signer, signatureUrl } = opts;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const ref = opts.ref ?? `VER-${String(test.id).padStart(4, "0")}-${new Date(test.testedAt).getFullYear()}`;
  frame(doc, "CERTIFICADO DE VERIFICACIÓN DE SEGURIDAD ELÉCTRICA", ref, opts.center ?? { hospitalName: "", hospitalSubtitle: "" });
  doc.text("Norma de referencia: UNE-EN 62353 (ensayos en servicio de equipos eléctricos médicos)", 105, 60, { align: "center" });

  blockTitle(doc, "EQUIPO VERIFICADO", 74);
  // fila A
  field(doc, "Equipo", e.name, 20, 80);
  field(doc, "Marca / Modelo", `${e.brand} ${e.model}`, 80, 80);
  field(doc, "Nº de serie", e.serial, 145, 80);
  // fila B
  field(doc, "Nº de inventario", e.inventoryNo, 20, 92);
  field(doc, "Servicio", e.department, 80, 92);
  field(doc, "Ubicación", e.location, 145, 92);

  blockTitle(doc, "MEDIOS Y CONDICIONES DE ENSAYO", 105.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  doc.text(`Analizador de seguridad eléctrica: ${test.testerBrand} ${test.testerModel}`, 22, 113);
  doc.text(`Norma: ${test.standard} · Fecha de ensayo: ${new Date(test.testedAt).toLocaleDateString("es-ES")}`, 22, 119);
  doc.text(`Técnico responsable: ${test.operator}${test.notes ? ` · Nota: ${passthrough(test.notes)}` : ""}`, 22, 125);

  blockTitle(doc, "RESULTADOS DE LAS PRUEBAS", 134.5);
  // tabular cabecera
  let y = 143;
  doc.setFillColor(30, 41, 59);
  doc.rect(20, y - 5.5, 170, 7, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(255, 255, 255);
  doc.text("Ensayo", 22, y);
  doc.text("Valor medido", 92, y);
  doc.text("Límite", 124, y);
  doc.text("Umbral", 142, y);
  doc.text("Resultado", 162, y);
  y += 5.5;
  doc.setFont("helvetica", "normal");
  doc.setDrawColor(226, 232, 240);
  doc.setTextColor(30, 41, 59);
  doc.text(methodLabel(test.method), 22, y + 3);
  doc.text(test.value != null ? String(test.value) : "—", 94, y + 3);
  doc.text(test.limit != null ? String(test.limit) : "—", 126, y + 3);
  doc.text(`${test.unit ?? "—"}${test.limit != null ? " (máx./mín.)" : ""}`, 142, y + 3);
  if (test.passed) doc.setTextColor(5, 150, 105);
  else doc.setTextColor(225, 29, 72);
  doc.setFont("helvetica", "bold");
  doc.text(test.passed ? "CONFORME" : "NO CONFORME", 158, y + 3);
  y += 11;
  doc.setDrawColor(203, 213, 225);
  doc.line(20, y, 190, y);
  if (test.passed) doc.setFillColor(236, 253, 245);
  else doc.setFillColor(254, 242, 242);
  doc.roundedRect(20, y + 2, 170, 9, 1.5, 1.5, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  if (test.passed) doc.setTextColor(5, 150, 105);
  else doc.setTextColor(225, 29, 72);
  doc.text(
    `RESULTADO GLOBAL: ${test.passed ? "EQUIPO CONFORME (apto para uso clínico)" : "EQUIPO NO CONFORME (retirado del servicio hasta subsanación)"}`,
    105,
    y + 8,
    { align: "center" }
  );

  signatureBlock(doc, signer, signatureUrl, y + 22, [
    `Firmado el ${new Date().toLocaleDateString("es-ES")} como responsable de la verificación.`,
    "La verificación cubre las condiciones de uso previstas; recomiéndese repetir según el plan de mantenimiento del equipo.",
  ]);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    "Documento generado electrónicamente por Biomed CMMS. Los instrumentos utilizados están calibrados conforme a ISO/IEC 17025 según registros del servicio.",
    105,
    288,
    { align: "center" }
  );

  return doc;
}

/** Certificado de calibración de instrumento de medida (ISO/IEC 17025). */
export async function calibrationCertificate(opts: {
  instrument: CalibrationInstrument;
  event: CalibrationEvent;
  signer: string;
  signatureUrl: string | null;
  ref?: string;
  center?: CenterSettings;
}): Promise<jsPDF> {
  const { jsPDF } = await import("jspdf");
  const { instrument: i, event, signer, signatureUrl } = opts;
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const ref = opts.ref ?? event.certificateNo ?? `CAL-${String(event.id).padStart(4, "0")}`;
  frame(doc, "CERTIFICADO DE CALIBRACIÓN DE INSTRUMENTO", ref, opts.center ?? { hospitalName: "", hospitalSubtitle: "" });
  doc.text("Trazabilidad metrológica conforme a ISO/IEC 17025", 105, 60, { align: "center" });

  blockTitle(doc, "INSTRUMENTO CALIBRADO", 74);
  field(doc, "Instrumento", i.name, 20, 80);
  field(doc, "Marca / Modelo", `${i.brand} ${i.model}`, 80, 80);
  field(doc, "Nº de serie", i.serial, 145, 80);
  field(doc, "Categoría", i.category, 20, 92);
  field(doc, "Ubicación", i.location, 80, 92);
  field(doc, "Periodicidad", `${i.intervalDays} días`, 145, 92);

  blockTitle(doc, "DATOS DE LA CALIBRACIÓN", 105.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  doc.text(`Fecha de calibración: ${new Date(event.calibratedAt).toLocaleDateString("es-ES")}`, 22, 113);
  doc.text(`Nº de certificado: ${event.certificateNo ?? "—"}`, 22, 119);
  doc.text(
    `Laboratorio: ${event.labName ?? "—"}${event.accredited ? " (acreditado ENAC)" : " (no acreditado)"}`,
    22,
    125
  );
  doc.text(`Próxima calibración recomendada: ${event.dueDate ? new Date(event.dueDate).toLocaleDateString("es-ES") : "—"}`, 22, 131);
  doc.text(`Técnico: ${event.operator}${event.notes ? ` · Nota: ${passthrough(event.notes)}` : ""}`, 22, 137);

  blockTitle(doc, "RESULTADO", 146.5);
  const ok = event.result === "ok";
  if (ok) doc.setFillColor(236, 253, 245);
  else doc.setFillColor(254, 242, 242);
  doc.roundedRect(20, 152, 170, 12, 1.5, 1.5, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  if (ok) doc.setTextColor(5, 150, 105);
  else doc.setTextColor(225, 29, 72);
  doc.text(
    ok ? "INSTRUMENTO CONFORME — apto para su uso en verificación" : "INSTRUMENTO NO CONFORME — retirado del servicio",
    105,
    159.5,
    { align: "center" }
  );

  signatureBlock(doc, signer, signatureUrl, 178, [
    `Emitido el ${new Date().toLocaleDateString("es-ES")} por el servicio de electromedicina.`,
    "El certificado ampara la trazabilidad de las mediciones realizadas con este instrumento hasta la próxima calibración.",
  ]);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    "Documento generado electrónicamente por Biomed CMMS a partir del registro de calibración del servicio.",
    105,
    288,
    { align: "center" }
  );

  return doc;
}