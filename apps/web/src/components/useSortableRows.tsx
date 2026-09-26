import { useMemo, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";

export type SortDir = "asc" | "desc";

function cellValue<T>(row: T, key: string): string | number {
  const v = (row as Record<string, unknown>)[key];
  if (typeof v === "string" || typeof v === "number") return v;
  return v == null ? "" : String(v);
}

/**
 * Ordenación client-side de filas por una clave ("asc" ↔ "desc" al re-tocar la misma columna).
 * Ideal para listados que ya están en memoria (equipos, repuestos, verificaciónes, usuarios).
 */
export function useSortableRows<T>(rows: T[], options: { key?: string; dir?: SortDir } = {}) {
  const [sortKey, setSortKey] = useState<string | null>(options.key ?? null);
  const [dir, setDir] = useState<SortDir>(options.dir ?? "asc");

  const sorted = useMemo(() => {
    if (!sortKey) return rows;
    const arr = [...rows];
    arr.sort((a, b) => {
      const va = cellValue(a, sortKey);
      const vb = cellValue(b, sortKey);
      if (va === vb) return 0;
      if (va === "" || va == null) return 1;
      if (vb === "" || vb == null) return -1;
      const cmp =
        typeof va === "number" || typeof vb === "number"
          ? Number(va) - Number(vb)
          : String(va).localeCompare(String(vb), "es", { sensitivity: "base" });
      return dir === "asc" ? cmp : -cmp;
    });
    return arr;
  }, [rows, sortKey, dir]);

  const toggle = (key: string) => {
    if (sortKey === key) setDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setDir("asc");
    }
  };

  return { sorted, sortKey, dir, toggle };
}

/** Cabecera de tabla clicable con indicador de dirección. Usa la misma línea de estilo `thCls`. */
export function SortableTh({
  k,
  children,
  sortKey,
  dir,
  onToggle,
  className = "px-4 py-3 text-left",
}: {
  k: string;
  children: ReactNode;
  sortKey: string | null;
  dir: SortDir;
  onToggle: (k: string) => void;
  className?: string;
}) {
  const active = sortKey === k;
  return (
    <th className={className}>
      <button
        type="button"
        onClick={() => onToggle(k)}
        className={`inline-flex items-center gap-1 font-semibold uppercase tracking-wide transition ${
          active ? "text-blue-700 dark:text-blue-400" : "text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
        }`}
        title={`Ordenar por ${String(children).toLowerCase()}`}
      >
        {children}
        {active ? (
          dir === "asc" ? (
            <ArrowUp size={12} />
          ) : (
            <ArrowDown size={12} />
          )
        ) : (
          <ArrowUpDown size={12} className="opacity-40" />
        )}
      </button>
    </th>
  );
}