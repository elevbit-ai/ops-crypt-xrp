import { defineConfig } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";

export default defineConfig({
  root: "src",
  publicDir: "../public",
  build: {
    outDir: "../app",
    emptyOutDir: true,
    target: "esnext",
  },
  plugins: [
    nodePolyfills({
      include: ["buffer", "process", "stream", "util", "events"],
      globals: { Buffer: true, global: true, process: true },
    }),
  ],
  server: { port: 8090, host: true },
  define: {
    global: "globalThis",
  },
});
