import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const backendPort = process.env.AIMASCOT_BACKEND_PORT || "8000";

export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api/v1/live": {
        target: `http://127.0.0.1:${backendPort}`,
        ws: true,
      },
    },
  },
});
