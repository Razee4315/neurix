import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import react from "@vitejs/plugin-react";
import type { Plugin, UserConfig } from "vite";
import { defineConfig } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(path.resolve(__dirname, "package.json"), "utf-8"));
const host = process.env.TAURI_DEV_HOST || "localhost";

/**
 * KaTeX ships every font as woff2, woff and ttf. Each web view the app runs
 * in reads woff2, so the other two copies would only make the app bigger.
 */
function katexWoff2Only(): Plugin {
  return {
    name: "katex-woff2-only",
    enforce: "pre",
    transform(code, id) {
      if (!/katex(\.min)?\.css/.test(id)) return null;
      return code.replace(/,\s*url\([^)]*\.(?:woff|ttf)\)\s*format\("(?:woff|truetype)"\)/g, "");
    },
  };
}

export default defineConfig(({ mode }): UserConfig => {
  // Readable styled-components class names help in development; in a
  // production build they are only extra bytes.
  const readableClassNames = mode !== "production";
  return {
    plugins: [
      katexWoff2Only(),
      react({
        babel: {
          plugins: [
            [
              "babel-plugin-styled-components",
              { displayName: readableClassNames, fileName: readableClassNames },
            ],
          ],
        },
      }),
    ],
    define: {
      "import.meta.env.VITE_APP_VERSION": JSON.stringify(pkg.version),
    },
    clearScreen: false,
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
    },
    server: {
      port: 1420,
      strictPort: true,
      host: "0.0.0.0",
      hmr: { protocol: "ws", host, port: 1421 },
      watch: { ignored: ["**/src-tauri/**"] },
    },
    build: {
      target: process.env.TAURI_PLATFORM === "windows" ? "chrome105" : "safari13",
      minify: !process.env.TAURI_DEBUG ? "esbuild" : false,
      sourcemap: !!process.env.TAURI_DEBUG,
      rollupOptions: {
        output: {
          manualChunks: {
            "react-vendor": ["react", "react-dom", "react-router-dom"],
            "styled-vendor": ["styled-components"],
          },
        },
      },
    },
  };
});
