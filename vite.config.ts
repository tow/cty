import { defineConfig } from "vite";

export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true },
  // Unminified: an error report's function names and lines (D22) then read
  // straight off the released bundle; loaded from disk, size barely matters.
  build: { target: "es2022", minify: false },
});
