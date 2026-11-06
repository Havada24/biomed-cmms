import { contextBridge, ipcRenderer } from "electron";

/**
 * Puente único entre el proceso principal y las pantallas locales
 * (asistente de configuración y aviso de reconexión). La SPA remota se carga
 * en otra ventana sin este preload, así que no tiene acceso a la API nativa.
 */
const bridge = {
  getState: () => ipcRenderer.invoke("desktop:state"),
  startServer: (
    port?: number,
    admin?: { name?: string; username: string; email?: string; password: string; centerName: string; centerCode?: string }
  ) => ipcRenderer.invoke("desktop:start-server", { port, admin }),
  testServer: (url: string) => ipcRenderer.invoke("desktop:test-server", { url }),
  saveClient: (payload: { url: string; name?: string }) => ipcRenderer.invoke("desktop:save-client", payload),
  activateProfile: (id: string) => ipcRenderer.invoke("desktop:activate-profile", { id }),
  openApp: () => ipcRenderer.invoke("desktop:open-app"),
  openSetup: () => ipcRenderer.invoke("desktop:open-setup"),
  retry: () => ipcRenderer.invoke("desktop:retry"),
  restartServer: () => ipcRenderer.invoke("desktop:restart-server"),
  stopServer: () => ipcRenderer.invoke("desktop:stop-server"),
  setAutoStart: (enabled: boolean) => ipcRenderer.invoke("desktop:set-autostart", enabled),
  copyUrl: (text: string) => ipcRenderer.invoke("desktop:copy-url", text),
  allowFirewall: (port: number) => ipcRenderer.invoke("desktop:allow-firewall", port),
  openDataDir: () => ipcRenderer.invoke("desktop:open-data-dir"),
  openLogsDir: () => ipcRenderer.invoke("desktop:open-logs-dir"),
  qr: (text: string) => ipcRenderer.invoke("desktop:qr", text),
  quit: () => ipcRenderer.invoke("desktop:quit"),
  configPath: () => ipcRenderer.invoke("desktop:config-path"),
};

contextBridge.exposeInMainWorld("biomedDesktop", bridge);

export type BiomedDesktopBridge = typeof bridge;
