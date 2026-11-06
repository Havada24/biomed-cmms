/* Asistente de configuración de Biomed CMMS Desktop (proceso renderer local). */
const api = window.biomedDesktop;
const $ = (id) => document.getElementById(id);

let lastServer = null;

function setStatus(el, text, kind, spinner) {
  el.hidden = false;
  el.className = `status ${kind || ""}`;
  el.textContent = "";
  if (spinner) {
    const s = document.createElement("span");
    s.className = "spin";
    el.appendChild(s);
  }
  el.appendChild(document.createTextNode(text));
}

function setBadge(text, ok) {
  const badge = $("modeBadge");
  badge.textContent = text;
  badge.classList.toggle("ok", Boolean(ok));
}

async function showServerResult(status) {
  if (!status || !status.url) return;
  lastServer = status;
  $("serverResult").hidden = false;
  $("localUrl").textContent = status.url || "";
  $("lanUrl").textContent = status.lanUrl || "";
  if (status.qr) {
    $("qr").src = status.qr;
  } else if (status.lanUrl) {
    try {
      $("qr").src = await api.qr(status.lanUrl);
    } catch {
      /* el QR es opcional */
    }
  }
}

function renderProfiles(profiles) {
  const box = $("profiles");
  const list = $("profileList");
  list.textContent = "";
  box.hidden = profiles.length === 0;
  for (const p of profiles) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "profile";
    const name = document.createElement("b");
    name.textContent = p.name;
    const url = document.createElement("small");
    url.textContent = p.url;
    button.append(name, url);
    button.addEventListener("click", async () => {
      button.disabled = true;
      setStatus($("clientStatus"), "Conectando…", "busy", true);
      await api.activateProfile(p.id);
    });
    list.appendChild(button);
  }
}

async function refresh() {
  const state = await api.getState();
  $("version").textContent = `Biomed CMMS ${state.version}`;
  $("dataDir").textContent = state.dataDir;
  $("dataDir").title = state.dataDir;

  if (state.mode === "server") {
    setBadge(state.server.state === "ready" ? "Servidor activo" : "Modo servidor", state.server.state === "ready");
  } else if (state.mode === "client") {
    setBadge("Modo cliente", true);
    if (state.client.activeUrl) $("serverUrl").value = state.client.activeUrl;
  } else {
    setBadge("Sin configurar", false);
  }

  if (state.server && state.server.port) $("port").value = state.server.port;
  // Solo se piden el centro y el administrador en una instalación sin base de datos.
  $("adminBlock").hidden = state.hasDatabase !== false;
  if (state.hasDatabase === false) $("centerName").focus();
  renderProfiles(state.client.profiles || []);

  if (state.mode === "server" && state.server.state === "ready") {
    setStatus($("serverStatus"), `Servidor en marcha en el puerto ${state.server.port}.`, "ok");
    await showServerResult(state.server);
  }
  return state;
}

$("startServer").addEventListener("click", async () => {
  const port = Number($("port").value) || 4000;
  const needsAdmin = !$("adminBlock").hidden;
  const admin = needsAdmin
    ? {
        name: $("adminName").value.trim(),
        username: $("adminUsername").value.trim().toLowerCase(),
        email: $("adminEmail").value.trim(),
        password: $("adminPassword").value,
        centerName: $("centerName").value.trim(),
      }
    : undefined;

  if (needsAdmin) {
    if (admin.centerName.length < 2) {
      setStatus($("serverStatus"), "Indica el nombre del hospital o centro de salud.", "err");
      $("centerName").focus();
      return;
    }
    if (!/^[a-z0-9._-]{3,32}$/.test(admin.username)) {
      setStatus($("serverStatus"), "El usuario debe tener entre 3 y 32 caracteres (letras, números, punto, guion o guion bajo).", "err");
      $("adminUsername").focus();
      return;
    }
    if (admin.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(admin.email)) {
      setStatus($("serverStatus"), "El correo electrónico no es válido (puedes dejarlo vacío).", "err");
      $("adminEmail").focus();
      return;
    }
    if (admin.password.length < 8) {
      setStatus($("serverStatus"), "La contraseña debe tener al menos 8 caracteres.", "err");
      $("adminPassword").focus();
      return;
    }
  }

  const button = $("startServer");
  button.disabled = true;
  setStatus($("serverStatus"), "Iniciando servidor…", "busy", true);
  $("serverResult").hidden = true;
  try {
    const result = await api.startServer(port, admin);
    if (result.state === "ready") {
      const center = admin && admin.centerName ? ` · Centro: ${admin.centerName}` : "";
      setStatus($("serverStatus"), `Servidor listo en el puerto ${result.port}${center}.`, "ok");
      setBadge("Servidor activo", true);
      $("port").value = result.port;
      $("adminBlock").hidden = true;
      $("adminPassword").value = "";
      await showServerResult(result);
    } else {
      setStatus($("serverStatus"), result.error || "No se pudo iniciar el servidor.", "err");
    }
  } catch (err) {
    setStatus($("serverStatus"), err && err.message ? err.message : String(err), "err");
  } finally {
    button.disabled = false;
  }
});

$("openServer").addEventListener("click", () => api.openApp());

$("firewall").addEventListener("click", async () => {
  if (!lastServer || !lastServer.port) return;
  const port = lastServer.port;
  setStatus($("firewallMsg"), "Esperando permiso de administrador…", "busy", true);
  $("firewallMsg").className = "hint";
  try {
    const result = await api.allowFirewall(port);
    $("firewallMsg").textContent = result.message;
    $("firewallMsg").className = result.ok ? "hint" : "hint err";
  } catch (err) {
    $("firewallMsg").textContent = String(err);
  }
});

$("testServer").addEventListener("click", async () => {
  const url = $("serverUrl").value;
  const button = $("testServer");
  button.disabled = true;
  setStatus($("clientStatus"), "Comprobando…", "busy", true);
  try {
    const result = await api.testServer(url);
    if (result.ok) {
      setStatus($("clientStatus"), `Conexión correcta${result.version ? ` · versión ${result.version}` : ""}.`, "ok");
    } else {
      setStatus($("clientStatus"), result.error || "No se pudo conectar.", "err");
    }
  } catch (err) {
    setStatus($("clientStatus"), String(err), "err");
  } finally {
    button.disabled = false;
  }
});

$("saveClient").addEventListener("click", async () => {
  const url = $("serverUrl").value;
  const name = $("serverName").value;
  const button = $("saveClient");
  button.disabled = true;
  setStatus($("clientStatus"), "Conectando con el servidor…", "busy", true);
  try {
    const result = await api.saveClient({ url, name });
    if (result.ok) {
      if (result.restarting) {
        setStatus($("clientStatus"), "Conectado. Reiniciando la aplicación para habilitar cámara y modo offline…", "ok");
      } else {
        setStatus($("clientStatus"), "Conectado. Abriendo la aplicación…", "ok");
      }
      setBadge("Modo cliente", true);
    } else {
      setStatus($("clientStatus"), result.error || "No se pudo conectar.", "err");
      button.disabled = false;
    }
  } catch (err) {
    setStatus($("clientStatus"), String(err), "err");
    button.disabled = false;
  }
});

for (const button of document.querySelectorAll("[data-copy]")) {
  button.addEventListener("click", async () => {
    const target = $(button.dataset.copy);
    if (!target || !target.textContent) return;
    await api.copyUrl(target.textContent);
    const original = button.textContent;
    button.textContent = "Copiado";
    setTimeout(() => {
      button.textContent = original;
    }, 1200);
  });
}

$("openData").addEventListener("click", () => api.openDataDir());
$("quit").addEventListener("click", () => api.quit());

$("serverUrl").addEventListener("keydown", (event) => {
  if (event.key === "Enter") $("testServer").click();
});
$("port").addEventListener("keydown", (event) => {
  if (event.key === "Enter") $("startServer").click();
});

refresh().catch((err) => {
  setStatus($("serverStatus"), `Error al leer la configuración: ${err}`, "err");
});
