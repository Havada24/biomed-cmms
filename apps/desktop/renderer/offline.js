/* Pantalla de reconexión: se muestra cuando la SPA remota no carga. */
const api = window.biomedDesktop;
const params = new URLSearchParams(window.location.search);
document.getElementById("target").textContent = params.get("target") || "";
const detail = params.get("detail");
if (detail) document.getElementById("detail").textContent = detail;

document.getElementById("retry").addEventListener("click", () => api.retry());
document.getElementById("setup").addEventListener("click", () => api.openSetup());
