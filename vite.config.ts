import { defineConfig } from "vite";

// Relative base, so the build works at a domain root, in a subfolder or on GitHub Pages.
export default defineConfig({ base: "./", build: { chunkSizeWarningLimit: 900 } });
