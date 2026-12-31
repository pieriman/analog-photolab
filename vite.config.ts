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
    host: true,
    port: 5173
  },
  plugins: [
    VitePWA({
      registerType: "prompt",
      includeAssets: ["icons/icon.svg"],
      manifest: {
        name: "Analog Lab",
        short_name: "Analog Lab",
        description: "Polaroid, Usa & Getta ('40–'90) e Pellicole 35mm con motore WebGL, Camera Oscura e Ingranditore.",
        theme_color: "#f4efe6",
        background_color: "#0b0b0d",
        display: "standalone",
        orientation: "portrait",
        scope: "/analog-photolab/",
        start_url: "/analog-photolab/",
        lang: "it",
        icons: [
          {
            src: "icons/icon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any maskable"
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
