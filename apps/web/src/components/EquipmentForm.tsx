import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { Equipment, EquipmentInput } from "@biomed/shared";
import { apiPost, apiPut } from "../api";
import { Button, Field, inputCls } from "./ui";

const empty: EquipmentInput = {
  name: "", brand: "", model: "", serial: "", inventoryNo: "", category: "", riskClass: "medio",
  status: "operativo", department: "", location: "", gmdn: null, umdns: null, provider: null,
  purchaseDate: null, warrantyUntil: null, notes: null,
};

export default function EquipmentForm({ equipment, onDone }: { equipment?: Equipment; onDone: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState<EquipmentInput>(equipment ? { ...pick(equipment) } : empty);
  const [error, setError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (payload: EquipmentInput) =>
      equipment ? apiPut<Equipment>(`/api/equipment/${equipment.id}`, payload) : apiPost<Equipment>("/api/equipment", payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["equipment"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      onDone();
    },
    onError: (e) => setError(e instanceof Error ? e.message : "Error al guardar"),
  });

  function set<K extends keyof EquipmentInput>(k: K, v: EquipmentInput[K]) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    mutation.mutate(form);
  }

  return (
    <form onSubmit={onSubmit} className="grid grid-cols-2 gap-4">
      <Field label="Nombre del equipo" required><input className={inputCls} value={form.name} onChange={(e) => set("name", e.target.value)} /></Field>
      <Field label="Categoría" required><input className={inputCls} placeholder="Monitorización, Cirugía…" value={form.category} onChange={(e) => set("category", e.target.value)} /></Field>
      <Field label="Marca" required><input className={inputCls} value={form.brand} onChange={(e) => set("brand", e.target.value)} /></Field>
      <Field label="Modelo" required><input className={inputCls} value={form.model} onChange={(e) => set("model", e.target.value)} /></Field>
      <Field label="Nº serie" required><input className={inputCls} value={form.serial} onChange={(e) => set("serial", e.target.value)} /></Field>
      <Field label="Nº inventario"><input className={inputCls} value={form.inventoryNo ?? ""} onChange={(e) => set("inventoryNo", e.target.value || null)} /></Field>
      <Field label="Servicio" required>
        <input className={inputCls} placeholder="UCI, Quirófano…" value={form.department} onChange={(e) => set("department", e.target.value)} />
      </Field>
      <Field label="Ubicación" required><input className={inputCls} placeholder="UCI-3" value={form.location} onChange={(e) => set("location", e.target.value)} /></Field>
      <Field label="Clase de riesgo" required>
        <select className={inputCls} value={form.riskClass} onChange={(e) => set("riskClass", e.target.value as EquipmentInput["riskClass"])}>
          <option value="alto">Alto</option><option value="medio">Medio</option><option value="bajo">Bajo</option>
        </select>
      </Field>
      <Field label="Estado" required>
        <select className={inputCls} value={form.status} onChange={(e) => set("status", e.target.value as EquipmentInput["status"])}>
          {["operativo", "averiado", "en_mantenimiento", "fuera_de_servicio", "baja"].map((s) => <option key={s} value={s}>{s.replace(/_/g, " ")}</option>)}
        </select>
      </Field>
      <Field label="Fecha de adquisición"><input type="date" className={inputCls} value={form.purchaseDate ?? ""} onChange={(e) => set("purchaseDate", e.target.value || null)} /></Field>
      <Field label="Garantía hasta"><input type="date" className={inputCls} value={form.warrantyUntil ?? ""} onChange={(e) => set("warrantyUntil", e.target.value || null)} /></Field>
      <Field label="GMDN"><input className={inputCls} value={form.gmdn ?? ""} onChange={(e) => set("gmdn", e.target.value || null)} /></Field>
      <Field label="UMDNS (ECRI)"><input className={inputCls} value={form.umdns ?? ""} onChange={(e) => set("umdns", e.target.value || null)} /></Field>
      <Field label="Proveedor"><input className={inputCls} value={form.provider ?? ""} onChange={(e) => set("provider", e.target.value || null)} /></Field>
      <Field label="Notas"><input className={inputCls} value={form.notes ?? ""} onChange={(e) => set("notes", e.target.value || null)} /></Field>

      {error && <p className="col-span-2 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}
      <div className="col-span-2 flex justify-end gap-2">
        <Button type="submit" variant="primary" disabled={mutation.isPending}>
          {equipment ? "Guardar cambios" : "Registrar equipo"}
        </Button>
      </div>
    </form>
  );
}

function pick(e: Equipment): EquipmentInput {
  return {
    name: e.name, brand: e.brand, model: e.model, serial: e.serial, inventoryNo: e.inventoryNo,
    category: e.category, riskClass: e.riskClass, status: e.status, department: e.department,
    location: e.location, gmdn: e.gmdn, umdns: e.umdns, provider: e.provider,
    purchaseDate: e.purchaseDate, warrantyUntil: e.warrantyUntil, notes: e.notes,
  };
}