import { cloudflareTest } from "@cloudflare/vitest-pool-workers";
import { defineConfig } from "vitest/config";

const include = ["test/**/*.test.{ts,mjs}"];

export default defineConfig({
  test: {
    projects: [
      {
        plugins: [
          cloudflareTest({
            miniflare: {
              compatibilityDate: "2026-08-15",
              modulesRules: [{ include: ["**/*.wasm"], type: "CompiledWasm" }],
            },
          }),
        ],
        test: { include, name: "workers" },
      },
      {
        test: { environment: "node", include, name: "node" },
      },
    ],
  },
});
