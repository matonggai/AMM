import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    // 允许在前端代码里直接 import workspace 根目录的 artifacts/
    fs: {
      allow: [".."],
    },
  },
});

