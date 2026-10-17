// Generador de carga para Biomed CMMS (sin dependencias externas).
//
// Uso (ver docs/RENDIMIENTO.md para las mediciones y conclusiones):
//   # 1) API aislada con una copia de la BD (no toca la de desarrollo)
//   BIOMED_DATA_DIR=/tmp/perftest npm run db:push -w @biomed/api
//   BIOMED_DATA_DIR=/tmp/perftest npm run db:seed -w @biomed/api
//   BIOMED_DATA_DIR=/tmp/perftest PORT=4011 RATE_LIMIT_MAX=10000000 npx tsx apps/api/src/server.ts
//   # 2) token + ejecución
//   TOKEN=$(curl -s -X POST localhost:4011/api/auth/login -H 'Content-Type: application/json' \
//     -d '{"email":"admin@demo.local","password":"admin123"}' | grep -oE '"token":"[^"]+' | cut -d\" -f4)
//   PERF_PID=$(ss -ltnp | grep :4011 | grep -oE 'pid=[0-9]+' | cut -d= -f2) \
//     TOKEN=$TOKEN LEVELS=1,10,25,50,100,200 DUR=5000 node scripts/loadtest.mjs
//
// Variables: BASE (url), TOKEN, LEVELS (concurrencias), DUR (ms por nivel),
//            PERF_PID (pid del servidor para medir su CPU), TARGET (filtrar un objetivo),
//            EQUIP (id de equipo para los POST).
import fs from "node:fs";
import os from "node:os";

const BASE = process.env.BASE ?? "http://localhost:4011";
const TOKEN = process.env.TOKEN ?? "";
const DUR = Number(process.env.DUR ?? 5000);
const LEVELS = (process.env.LEVELS ?? "1,5,10,25,50,100,200").split(",").map(Number);

// ── CPU del proceso servidor (para saber si saturamos la máquina) ──
const NCPU = os.cpus().length;
const serverPids = process.env.PERF_PID
  ? [Number(process.env.PERF_PID)]
  : (() => {
      const pids = [];
      for (const d of fs.readdirSync("/proc")) {
        if (!/^\d+$/.test(d)) continue;
        try {
          const cl = fs.readFileSync(`/proc/${d}/cmdline`, "utf8");
          if (cl.includes("server.ts")) pids.push(Number(d));
        } catch {}
      }
      return pids;
    })();
function cpuSeconds() {
  let total = 0;
  for (const pid of serverPids) {
    try {
      const st = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
      const rest = st.slice(st.lastIndexOf(")") + 2).split(" ");
      const utime = Number(rest[11]), stime = Number(rest[12]);
      total += (utime + stime) / 100; // ticks → segundos (CLK_TCK=100)
    } catch {}
  }
  return total;
}

// ── Objetivos ──
const writeBody = { equipmentId: Number(process.env.EQUIP ?? 5), reportedBy: "Load test", description: "Aviso generado durante la prueba de concurrencia" };
// Carga mixta: lo que haría un hospital real (mayoría de lecturas, escrituras ocasionales)
const mix = [
  { method: "GET", path: "/api/dashboard", w: 30 },
  { method: "GET", path: "/api/equipment", w: 30 },
  { method: "GET", path: "/api/work-orders", w: 20 },
  { method: "GET", path: "/api/notifications", w: 5 },
  { method: "POST", path: "/api/requests", w: 15, json: writeBody },
];
function pickMix() {
  let r = Math.random() * 100;
  for (const m of mix) { r -= m.w; if (r <= 0) return m; }
  return mix[0];
}

const targets = [
  { name: "GET  /api/health      ", method: "GET", path: "/api/health" },
  { name: "GET  /api/dashboard   ", method: "GET", path: "/api/dashboard", auth: true },
  { name: "GET  /api/equipment   ", method: "GET", path: "/api/equipment", auth: true },
  { name: "POST /api/requests    ", method: "POST", path: "/api/requests", auth: true, json: writeBody },
  { name: "MIXTO 30/30/20/5/15   ", mix: true, auth: true },
];

async function once(t) {
  const s = t.mix ? pickMix() : t;
  const t0 = performance.now();
  const res = await fetch(BASE + s.path, {
    method: s.method,
    signal: AbortSignal.timeout(20000),
    headers: {
      ...(t.auth ? { authorization: `Bearer ${TOKEN}`, "x-centro": "1" } : {}),
      ...(s.json ? { "content-type": "application/json" } : {}),
    },
    body: s.json ? JSON.stringify(s.json) : undefined,
  });
  await res.arrayBuffer();
  return { ms: performance.now() - t0, status: res.status };
}

async function run(t, concurrency, durationMs) {
  const lat = [];
  const byStatus = {};
  let ok = 0, errors = 0;
  const end = Date.now() + durationMs;
  const cpu0 = cpuSeconds(), wall0 = performance.now();

  const worker = async () => {
    while (Date.now() < end) {
      try {
        const r = await once(t);
        lat.push(r.ms);
        byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
        if (r.status >= 400) errors++;
        else ok++;
      } catch {
        errors++;
        byStatus["timeout/red"] = (byStatus["timeout/red"] ?? 0) + 1;
      }
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));

  const wall = (performance.now() - wall0) / 1000;
  const cpu = cpuSeconds() - cpu0;
  lat.sort((a, b) => a - b);
  const p = (q) => (lat.length ? lat[Math.min(lat.length - 1, Math.floor(q * lat.length))] : 0);
  const r = (v) => Math.round(v * 10) / 10;
  return {
    conc: concurrency,
    rps: Math.round((ok + errors) / wall),
    p50: r(p(0.5)),
    p95: r(p(0.95)),
    p99: r(p(0.99)),
    max: r(lat.at(-1) ?? 0),
    errors,
    cpu: Math.round((cpu / wall / Math.max(1, 1)) * 100), // % de UN núcleo
    statuses: Object.entries(byStatus).map(([k, v]) => `${k}:${v}`).join(" "),
  };
}

// ── Ejecución ──
console.error(`pid servidor: ${serverPids.join(",")} | núcleos: ${NCPU} | duración: ${DUR}ms`);
const only = process.env.TARGET;
const results = [];
for (const t of targets) {
  if (only && !t.name.includes(only)) continue;
  console.error(`\n— ${t.name} —`);
  // calentamiento (JIT, pools de conexiones)
  await run(t, 2, 1500).catch(() => {});
  for (const c of LEVELS) {
    const r = await run(t, c, DUR);
    results.push({ target: t.name.trim(), ...r });
    console.error(
      `  conc=${String(r.conc).padStart(3)}  ${String(r.rps).padStart(5)} req/s  ` +
        `p50=${String(r.p50).padStart(6)}ms p95=${String(r.p95).padStart(6)}ms p99=${String(r.p99).padStart(7)}ms  ` +
        `err=${r.errors}  cpu=${r.cpu}%  [${r.statuses}]`
    );
  }
}
const outPath = process.env.OUT ?? "/tmp/biomed-load-results.json";
fs.writeFileSync(outPath, JSON.stringify(results, null, 2));
console.error(`\nresults → ${outPath}`);
