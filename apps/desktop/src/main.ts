import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  session,
  shell,
  Tray,
} from "electron";
import QRCode from "qrcode";
import {
  activeClientUrl,
  dataDir,
  hasDatabase,
  loadConfig,
  logsDir,
  updateConfig,
  type ClientProfile,
} from "./config";
import {
  createInitialAdmin,
  findFreePort,
  lanAddress,
  onServerStatus,
  serverStatus,
  startServer,
  stopServer,
  testConnection,
  type AdminInput,
  type ServerStatus,
} from "./server-manager";

const SMOKE = process.argv.includes("--smoke");
const HIDDEN = process.argv.includes("--hidden");

// El smoke test usa un perfil aislado para no tocar los datos reales.
if (SMOKE) {
  app.setPath("userData", path.join(os.tmpdir(), `biomed-smoke-${process.pid}`));
} else if (!app.isPackaged) {
  // En desarrollo se conserva el perfil histórico. Así los datos de pruebas no
  // se mezclan con la instalación real, que usa %APPDATA%\Biomed CMMS.
  app.setPath("userData", path.join(app.getPath("appData"), "@biomed", "desktop"));
}

/**
 * Versiones anteriores (sin `productName`) guardaban el perfil en
 * `%APPDATA%\@biomed\desktop`. En el primer arranque tras actualizar se copian
 * configuración, base de datos/adjuntos y logs al nuevo perfil, sin tocar el
 * original. En desarrollo no se hace: su perfil sigue siendo el histórico.
 */
function migrateLegacyProfile(): void {
  if (!app.isPackaged) return;
  const current = app.getPath("userData");
  const legacy = path.join(app.getPath("appData"), "@biomed", "desktop");
  if (legacy === current || !fs.existsSync(legacy)) return;
  if (fs.existsSync(path.join(current, "config.json")) || fs.existsSync(path.join(current, "data", "biomed.db"))) {
    return; // ya hay un perfil propio: no se sobrescribe
  }
  try {
    fs.mkdirSync(current, { recursive: true });
    for (const name of ["config.json", "data", "logs"]) {
      const from = path.join(legacy, name);
      if (fs.existsSync(from)) fs.cpSync(from, path.join(current, name), { recursive: true, force: true });
    }
  } catch (err) {
    console.warn("No se pudo migrar el perfil anterior:", err);
  }
}
migrateLegacyProfile();

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;

const startClientUrl = activeClientUrl();

// ── Contexto seguro para el servidor de la LAN ─────────────────────────
// Chromium desactiva cámara (escáner QR), service worker y notificaciones en
// orígenes http:// que no son localhost. El cliente de escritorio debe cargar
// el servidor en red, así que se marcan esos orígenes como seguros. El switch
// solo se lee al arrancar Chromium: hay que declararlo antes de `ready` y
// reiniciar la app cuando se añade un servidor nuevo.
const appliedOrigins = new Set<string>();
for (const profile of loadConfig().client.profiles) {
  const origin = secureOriginFor(profile.url);
  if (origin) appliedOrigins.add(origin);
}
const initialOrigin = secureOriginFor(startClientUrl);
if (initialOrigin) appliedOrigins.add(initialOrigin);
if (appliedOrigins.size > 0) {
  app.commandLine.appendSwitch("unsafely-treat-insecure-origin-as-secure", [...appliedOrigins].join(","));
}
// Orígenes declarados al arrancar: si se añade uno nuevo en caliente hay que
// reiniciar para que Chromium lo trate como seguro.
const startupOrigins = new Set(appliedOrigins);

function secureOriginFor(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== "http:") return null;
    if (u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "::1") return null;
    return u.origin;
  } catch {
    return null;
  }
}

function appOrigin(): string | null {
  const cfg = loadConfig();
  if (cfg.mode === "server") return serverStatus().url ?? null;
  return activeClientUrl();
}

function isTrustedOrigin(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol === "file:") return true;
    const allowed = appOrigin();
    if (!allowed) return false;
    return u.origin === new URL(allowed).origin;
  } catch {
    return false;
  }
}

// Una sola instancia: el segundo arranque enfoca la ventana existente.
if (!SMOKE && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => showWindow());
}

function iconPath(): string {
  return path.join(__dirname, "..", "renderer", "icon.png");
}

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: "#020617",
    title: "Biomed CMMS",
    icon: fs.existsSync(iconPath()) ? iconPath() : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });

  window.on("close", (event) => {
    if (!isQuitting) {
      event.preventDefault();
      window.hide();
    }
  });
  window.on("closed", () => {
    win = null;
  });
  window.once("ready-to-show", () => {
    if (!HIDDEN) window.show();
  });

  // Enlaces externos al navegador; el resto se queda en la app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (!isTrustedOrigin(url)) {
      event.preventDefault();
      if (/^https?:/i.test(url)) void shell.openExternal(url);
    }
  });
  // Servidor caído / red perdida → pantalla de reconexión amable.
  window.webContents.on("did-fail-load", (_e, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === -3) return; // -3 = navegación cancelada
    showOffline(url || appOrigin() || "", description);
  });

  win = window;
  return window;
}

function showWindow(): void {
  if (!win) {
    createWindow();
    if (needsSetup()) loadWizard();
    else loadApp();
  }
  const window = win;
  if (!window) return;
  window.show();
  window.focus();
}

function needsSetup(): boolean {
  const cfg = loadConfig();
  if (!cfg.mode) return true;
  if (cfg.mode === "client") return !activeClientUrl();
  return false;
}

function loadWizard(): void {
  if (!win) return;
  void win.loadFile(path.join(__dirname, "..", "renderer", "wizard.html"));
}

function loadApp(): void {
  if (!win) return;
  const cfg = loadConfig();
  const url = cfg.mode === "server" ? serverStatus().url : activeClientUrl();
  if (!url) {
    loadWizard();
    return;
  }
  void win.loadURL(url);
}

function showOffline(targetUrl: string, detail: string): void {
  if (!win) return;
  const file = path.join(__dirname, "..", "renderer", "offline.html");
  void win.loadFile(file, { query: { target: targetUrl, detail } });
}

// ── Bandeja del sistema ────────────────────────────────────────────────
function trayImage(): Electron.NativeImage {
  const file = iconPath();
  try {
    // createFromBuffer funciona igual dentro de app.asar (createFromPath no
    // siempre resuelve rutas del archivo empaquetado).
    const img = nativeImage.createFromBuffer(fs.readFileSync(file));
    if (!img.isEmpty()) return img.resize({ width: 20, height: 20 });
  } catch {
    /* sin icono: la bandeja queda vacía pero la app funciona */
  }
  return nativeImage.createEmpty();
}

function createTray(): void {
  if (tray) return;
  tray = new Tray(trayImage());
  tray.setToolTip("Biomed CMMS");
  tray.on("click", () => showWindow());
  refreshTrayMenu();
  onServerStatus(() => refreshTrayMenu());
}

function refreshTrayMenu(): void {
  if (!tray) return;
  const cfg = loadConfig();
  const st = serverStatus();
  const statusLabel =
    cfg.mode === "server"
      ? st.state === "ready"
        ? `Servidor activo · ${st.lanUrl ?? st.url ?? ""}`
        : `Servidor: ${st.state === "starting" ? "iniciando…" : st.state === "error" ? "error" : "detenido"}`
      : cfg.mode === "client"
        ? "Cliente de servidor en red"
        : "Sin configurar";

  const template: Electron.MenuItemConstructorOptions[] = [
    { label: "Abrir Biomed CMMS", click: () => showWindow() },
    { label: statusLabel, enabled: false },
    { type: "separator" },
    {
      label: "Copiar dirección del servidor",
      enabled: Boolean(cfg.mode === "server" ? st.lanUrl : activeClientUrl()),
      click: () => {
        const url = cfg.mode === "server" ? st.lanUrl : activeClientUrl();
        if (url) clipboard.writeText(url);
      },
    },
    {
      label: "Reiniciar servidor",
      visible: cfg.mode === "server",
      click: () => void startServer(),
    },
    { label: "Configuración / cambiar de modo", click: () => { showWindow(); loadWizard(); } },
    {
      label: "Arrancar con Windows",
      type: "checkbox",
      checked: app.isPackaged ? app.getLoginItemSettings().openAtLogin : cfg.autoStart,
      click: (item) => setAutoStart(item.checked),
    },
    { type: "separator" },
    { label: "Abrir carpeta de datos", click: () => void shell.openPath(dataDir()) },
    { label: "Ver logs del servidor", click: () => void shell.openPath(logsDir()) },
    { type: "separator" },
    { label: "Salir", click: () => quitApp() },
  ];
  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function setAutoStart(enabled: boolean): void {
  updateConfig({ autoStart: enabled });
  if (app.isPackaged) {
    app.setLoginItemSettings({ openAtLogin: enabled, args: ["--hidden"] });
  }
  refreshTrayMenu();
}

function quitApp(): void {
  // No se marca isQuitting aquí: `before-quit` debe interceptar el cierre una
  // vez para pedir al sidecar un apagado ordenado (SQLite/WAL) y después salir.
  app.quit();
}

// ── Estado para la interfaz ────────────────────────────────────────────
interface DesktopState {
  configured: boolean;
  mode: "server" | "client" | null;
  autoStart: boolean;
  isPackaged: boolean;
  version: string;
  dataDir: string;
  /** Instalación nueva: el asistente pide crear el primer administrador. */
  hasDatabase: boolean;
  server: ServerStatus;
  client: { activeUrl: string | null; profiles: ClientProfile[] };
  lanIp: string;
}

function desktopState(): DesktopState {
  const cfg = loadConfig();
  return {
    configured: needsSetup() === false,
    mode: cfg.mode,
    autoStart: cfg.autoStart,
    isPackaged: app.isPackaged,
    version: app.getVersion(),
    dataDir: dataDir(),
    hasDatabase: hasDatabase(),
    server: serverStatus(),
    client: { activeUrl: activeClientUrl(), profiles: cfg.client.profiles },
    lanIp: lanAddress(),
  };
}

async function qrDataUrl(text: string): Promise<string> {
  return QRCode.toDataURL(text, {
    margin: 1,
    width: 240,
    errorCorrectionLevel: "M",
    color: { dark: "#0f172a", light: "#ffffff" },
  });
}

// ── Firewall de Windows (requiere UAC) ─────────────────────────────────
function allowFirewall(port: number): Promise<{ ok: boolean; message: string }> {
  if (process.platform !== "win32") {
    return Promise.resolve({ ok: false, message: "Solo aplicable en Windows" });
  }
  const netshArgs = `advfirewall firewall add rule name="Biomed CMMS" dir=in action=allow protocol=TCP localport=${port} profile=private,domain`;
  // -EncodedCommand evita problemas de comillas al elevar el proceso.
  const script = `$p = Start-Process -FilePath netsh.exe -ArgumentList '${netshArgs}' -Verb RunAs -Wait -PassThru; exit $p.ExitCode`;
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  return new Promise((resolve) => {
    const proc = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], {
      windowsHide: true,
    });
    let stderr = "";
    proc.stderr?.on("data", (d: Buffer) => (stderr += d.toString()));
    proc.on("error", (err) => resolve({ ok: false, message: err.message }));
    proc.on("exit", (code) => {
      if (code === 0) resolve({ ok: true, message: "Regla de firewall añadida para el puerto " + port });
      else resolve({ ok: false, message: `No se pudo añadir la regla (código ${code}). ${stderr}`.trim() });
    });
  });
}

// ── IPC ────────────────────────────────────────────────────────────────
function setupIpc(): void {
  ipcMain.handle("desktop:state", () => desktopState());

  ipcMain.handle(
    "desktop:start-server",
    async (_e, payload: { port?: number; admin?: AdminInput } = {}) => {
      const cfg = loadConfig();
      // Se busca el primer puerto libre a partir del solicitado: si el usuario
      // eligió 4000 y está ocupado, el asistente muestra el puerto real.
      const basePort = payload.port && payload.port > 0 ? payload.port : cfg.server.port;
      const preferred = await findFreePort(basePort);

      // Instalación nueva: crear el hospital/centro y el primer administrador
      // antes de abrir el servidor (sin endpoint público de setup ni carrera
      // por la 1.ª cuenta). Si la BD no existe y no llegan los datos, no arranca.
      if (
        !hasDatabase() &&
        (!payload.admin || !payload.admin.username || !payload.admin.password || !payload.admin.centerName)
      ) {
        return {
          state: "error" as const,
          port: null,
          error: "Falta crear el hospital o centro de salud y el administrador inicial.",
          needsAdmin: true,
        };
      }
      if (payload.admin) {
        const admin = payload.admin;
        if (!/^[a-z0-9._-]{3,32}$/i.test(admin.username.trim())) {
          return {
            state: "error" as const,
            port: null,
            error: "El usuario debe tener entre 3 y 32 caracteres (letras, números, punto, guion o guion bajo).",
            needsAdmin: !hasDatabase(),
          };
        }
        if (admin.centerName.trim().length < 2) {
          return {
            state: "error" as const,
            port: null,
            error: "Indica el nombre del hospital o centro de salud (mínimo 2 caracteres).",
            needsAdmin: !hasDatabase(),
          };
        }
        if (admin.password.length < 8) {
          return {
            state: "error" as const,
            port: null,
            error: "La contraseña del administrador debe tener al menos 8 caracteres.",
            needsAdmin: !hasDatabase(),
          };
        }
        if (admin.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(admin.email.trim())) {
          return {
            state: "error" as const,
            port: null,
            error: "El correo electrónico del administrador no es válido.",
            needsAdmin: !hasDatabase(),
          };
        }
        const created = await createInitialAdmin(admin);
        if (!created.ok) {
          return {
            state: "error" as const,
            port: null,
            error: created.error ?? "No se pudo crear el administrador inicial.",
            needsAdmin: !hasDatabase(),
          };
        }
      }

      const status = await startServer(preferred);
      if (status.state === "ready") {
        updateConfig({ mode: "server", server: { port: status.port ?? preferred, host: cfg.server.host } });
        refreshTrayMenu();
      }
      return { ...status, qr: status.lanUrl ? await qrDataUrl(status.lanUrl) : null };
    }
  );

  ipcMain.handle("desktop:test-server", (_e, payload: { url: string }) => testConnection(payload.url));

  ipcMain.handle("desktop:save-client", async (_e, payload: { url: string; name?: string }) => {
    const test = await testConnection(payload.url);
    if (!test.ok || !test.url) return test;
    const cfg = loadConfig();
    const existing = cfg.client.profiles.find((p) => p.url === test.url);
    const profile: ClientProfile = existing ?? {
      id: `srv_${Date.now().toString(36)}`,
      name: payload.name?.trim() || new URL(test.url).hostname,
      url: test.url,
    };
    const profiles = existing ? cfg.client.profiles : [...cfg.client.profiles, profile];
    updateConfig({ mode: "client", client: { profiles, activeId: profile.id } });
    refreshTrayMenu();

    // El origen del servidor debe marcarse como seguro antes de navegar. Si no
    // estaba entre los declarados al arrancar, se reinicia la app (Chromium ya
    // leyó el switch y sin él no habría cámara, PWA ni notificaciones).
    const origin = secureOriginFor(test.url);
    if (origin && !startupOrigins.has(origin)) {
      void stopServer().finally(() => {
        app.relaunch();
        app.exit(0);
      });
      return { ...test, profile, restarting: true };
    }

    setTimeout(() => loadApp(), 150);
    return { ...test, profile };
  });

  ipcMain.handle("desktop:activate-profile", (_e, payload: { id: string }) => {
    const cfg = loadConfig();
    const profile = cfg.client.profiles.find((p) => p.id === payload.id);
    if (!profile) return { ok: false };
    updateConfig({ mode: "client", client: { ...cfg.client, activeId: profile.id } });
    loadApp();
    return { ok: true };
  });

  ipcMain.handle("desktop:open-app", () => {
    loadApp();
    return { ok: true };
  });
  ipcMain.handle("desktop:open-setup", () => {
    loadWizard();
    return { ok: true };
  });
  ipcMain.handle("desktop:retry", () => {
    loadApp();
    return { ok: true };
  });
  ipcMain.handle("desktop:restart-server", () => startServer());
  ipcMain.handle("desktop:stop-server", async () => {
    await stopServer();
    return serverStatus();
  });
  ipcMain.handle("desktop:set-autostart", (_e, enabled: boolean) => {
    setAutoStart(Boolean(enabled));
    return { ok: true, autoStart: loadConfig().autoStart };
  });
  ipcMain.handle("desktop:copy-url", (_e, text: string) => {
    clipboard.writeText(text);
    return { ok: true };
  });
  ipcMain.handle("desktop:allow-firewall", (_e, port: number) => allowFirewall(port || loadConfig().server.port));
  ipcMain.handle("desktop:open-data-dir", () => shell.openPath(dataDir()));
  ipcMain.handle("desktop:open-logs-dir", () => shell.openPath(logsDir()));
  ipcMain.handle("desktop:qr", (_e, text: string) => qrDataUrl(text));
  ipcMain.handle("desktop:quit", () => quitApp());
  ipcMain.handle("desktop:config-path", () => app.getPath("userData"));
}

// ── Permisos de la sesión ──────────────────────────────────────────────
function setupPermissions(): void {
  session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => {
    const url = contents.getURL();
    const allowed = isTrustedOrigin(url) && ["media", "notifications", "clipboard-sanitized-write"].includes(permission);
    callback(allowed);
  });
  session.defaultSession.setPermissionCheckHandler((_contents, permission, requestingOrigin) => {
    return isTrustedOrigin(requestingOrigin) && ["media", "notifications", "clipboard-sanitized-write"].includes(permission);
  });
}

// ── Smoke test (CI / verificación sin interfaz) ────────────────────────
async function runSmoke(): Promise<never> {
  updateConfig({ mode: "server" });
  const adminUsername = "smoke";
  const adminEmail = "smoke@biomed.local";
  const adminPassword = "smoke-test-123";

  // 1) Alta del centro + primer administrador en una instalación vacía.
  const admin = await createInitialAdmin({
    name: "Smoke",
    username: adminUsername,
    email: adminEmail,
    password: adminPassword,
    centerName: "Hospital Smoke",
  });

  // 2) Arranque del sidecar + salud.
  const status = await startServer();
  let health: unknown = null;
  let login: unknown = null;
  let spa: unknown = null;
  let center: string | null = null;
  let qrOk = false;
  let clientProbe: unknown = null;
  const offlinePage = fs.existsSync(path.join(__dirname, "..", "renderer", "offline.html"));
  if (status.state === "ready" && status.url) {
    try {
      health = await (await fetch(`${status.url}/api/health`)).json();
    } catch {
      health = null;
    }
    // 3) La SPA se sirve desde el mismo origen (y el router profundo cae en index.html).
    try {
      const root = await fetch(`${status.url}/`);
      const deep = await fetch(`${status.url}/equipos`);
      const rootHtml = await root.text();
      const deepHtml = await deep.text();
      spa = {
        rootStatus: root.status,
        rootHasApp: rootHtml.includes('id="root"'),
        deepStatus: deep.status,
        deepHasApp: deepHtml.includes('id="root"'),
      };
    } catch (err) {
      spa = { error: err instanceof Error ? err.message : String(err) };
    }
    // 4) La cuenta creada puede iniciar sesión (bcrypt + JWT + rutas).
    try {
      const res = await fetch(`${status.url}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: adminUsername, password: adminPassword }),
      });
      const body = (await res.json()) as { token?: string; user?: { email?: string; username?: string; superadmin?: boolean } };
      login = { status: res.status, email: body.user?.email, username: body.user?.username, superadmin: body.user?.superadmin, hasToken: Boolean(body.token) };
      if (body.token) {
        // 5) El centro creado en el asistente encabeza la app (barra lateral/PDF).
        try {
          const res2 = await fetch(`${status.url}/api/settings/public`, {
            headers: { Authorization: `Bearer ${body.token}` },
          });
          const settings = (await res2.json()) as { center?: { hospitalName?: string } };
          center = settings.center?.hospitalName ?? null;
        } catch {
          center = null;
        }
      }
    } catch (err) {
      login = { error: err instanceof Error ? err.message : String(err) };
    }
    // 6) El QR de conexión se genera a partir de la URL de red.
    try {
      qrOk = Boolean(status.lanUrl) && (await qrDataUrl(status.lanUrl!)).startsWith("data:image/png;base64,");
    } catch {
      qrOk = false;
    }
    // 7) El modo cliente valida el mismo servidor con el mismo chequeo que el asistente.
    try {
      clientProbe = await testConnection(status.url);
    } catch (err) {
      clientProbe = { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  process.stdout.write(JSON.stringify({ admin, status, health, spa, login, center, qrOk, clientProbe, offlinePage }, null, 2) + "\n");
  await stopServer();
  const spaOk = (spa as { rootHasApp?: boolean; deepHasApp?: boolean } | null)?.rootHasApp === true &&
    (spa as { deepHasApp?: boolean }).deepHasApp === true;
  const ok =
    status.state === "ready" &&
    admin.ok &&
    spaOk &&
    center === "Hospital Smoke" &&
    qrOk &&
    offlinePage &&
    (clientProbe as { ok?: boolean } | null)?.ok === true &&
    (login as { hasToken?: boolean } | null)?.hasToken === true;
  app.exit(ok ? 0 : 1);
  return undefined as never;
}

// ── Arranque ───────────────────────────────────────────────────────────
app.on("before-quit", (event) => {
  if (isQuitting) return;
  event.preventDefault();
  isQuitting = true;
  void stopServer().finally(() => app.quit());
});

app.on("window-all-closed", () => {
  // La app vive en la bandeja (servidor en segundo plano).
});

void app.whenReady().then(async () => {
  if (SMOKE) {
    await runSmoke();
    return;
  }
  Menu.setApplicationMenu(null);
  setupIpc();
  setupPermissions();
  createTray();
  createWindow();

  const cfg = loadConfig();
  if (cfg.mode === "server") {
    // Arranca el sidecar y espera; si falla, la UI muestra el error.
    await startServer();
  }
  if (needsSetup()) loadWizard();
  else loadApp();
});

process.on("uncaughtException", (err) => {
  try {
    fs.appendFileSync(path.join(logsDir(), "main.log"), `[${new Date().toISOString()}] ${err.stack ?? err}\n`);
  } catch {
    /* sin logs */
  }
  dialog.showErrorBox("Biomed CMMS", err.message);
});
