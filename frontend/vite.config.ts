import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The API's address while developing. The built application is served by
// the reverse proxy on the API's own origin (design 8.6).
const API = process.env.LTDB_API ?? "http://127.0.0.1:8000";

export default defineConfig({
  // The application lives under /app/; every other path is the API's.
  base: "/app/",
  plugins: [react()],
  build: {
    // The Content Security Policy allows no data: address, so nothing is
    // inlined, and source maps are not deployed.
    assetsInlineLimit: 0,
    sourcemap: false,
    // The licences of the packages in the bundle go out with it: their
    // notices are not in the minified files.
    license: { fileName: "third-party-licenses.md" },
  },
  server: {
    proxy: { "^/(?!app(/|$)).*": API },
  },
  test: {
    include: ["src/**/*.test.ts", "src/**/*.test.tsx", "scripts/**/*.test.mjs"],
  },
});
