import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { createApi } from "./server.mjs";

const host = process.env.HUB_TEST_MODE === "1" ? "127.0.0.1" : "0.0.0.0";
const session: Plugin = {
  name: "sparkle-session",
  configureServer(server) {
    server.middlewares.use(createApi());
  },
  configurePreviewServer(server) {
    server.middlewares.use(createApi());
  },
};
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  plugins: [session, react(), tailwind()],
  server: {
    host,
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem}",
        "**/.git/**",
        "**/.hub/**",
        "**/server.mjs",
        "**/*.spec.ts",
      ],
    },
  },
  preview: { host },
});
