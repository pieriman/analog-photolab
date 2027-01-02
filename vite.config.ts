import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  base: "/analog-photolab/",
  build: {
    outDir: "dist",
    sourcemap: false,
    target: "es2022"
  },
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true
  },
  plugins: [
    VitePWA({
      registerType: "prompt",
      manifest: {
        id: "/analog-photolab/",
        name: "GRANA",
        short_name: "GRANA",
        description: "Polaroid, Usa & Getta ('40–'90) e Pellicole 35mm con motore WebGL, Camera Oscura e Ingranditore.",
        theme_color: "#f3ece0",
        background_color: "#151829",
        display: "standalone",
        orientation: "portrait",
        scope: "/analog-photolab/",
        start_url: "/analog-photolab/",
        lang: "it",
        icons: [
          {
            src: "icons/icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any"
          },
          {
            src: "icons/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any"
          },
          {
            src: "icons/icon-maskable-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable"
          }
        ]
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,woff2,m4a,webm,json}"],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        cleanupOutdatedCaches: true
      }
    })
  ]
});
