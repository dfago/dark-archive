import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  build: { cssCodeSplit: false, rollupOptions: { output: {
    entryFileNames: "assets/archive-app.js",
    assetFileNames: asset => asset.names?.some(name => name.endsWith(".css")) ? "assets/archive.css" : "assets/[name]-[hash][extname]",
  } } },
  server: { proxy: { "/api": "http://127.0.0.1:3001" } },
});
