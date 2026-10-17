import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

// Destino del proxy API en desarrollo. Por defecto :4000; se puede cambiar con
// BIOMED_API_URL si ese puerto ya lo usa otro proyecto (p. ej.
// `BIOMED_API_URL=http://localhost:4010 PORT=4010 npm run dev`).
const apiTarget = process.env.BIOMED_API_URL ?? "http://localhost:4000";

const apiProxy = {
  "/api": {
    target: apiTarget,
    changeOrigin: true,
  },
  "/uploads": {
    target: apiTarget,
    changeOrigin: true,
  },
};

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      // SW personalizado (precache + NetworkFirst /api + push): se compila con
      // injectManifest desde src/pwa/sw.ts. Sin SW en dev: la verificación
      // offline y las notificaciones se prueban con `vite preview` (build).
      strategies: "injectManifest",
      srcDir: "src/pwa",
      filename: "sw.ts",
      injectManifest: {
        globPatterns: ["**/*.{js,css,html,svg,png,ico,woff2}"],
      },
      manifest: {
        name: "Biomed CMMS",
        short_name: "Biomed CMMS",
        description: "Gestión del mantenimiento de equipos electromédicos (CMMS) — RD 1616/2009, UNE-EN 62353, ISO/IEC 17025 e ISO 9001.",
        lang: "es",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "any",
        theme_color: "#0f172a",
        background_color: "#0f172a",
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
    proxy: apiProxy,
  },
  preview: {
    port: 4173,
    proxy: apiProxy,
  },
});