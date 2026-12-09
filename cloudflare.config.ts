import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "slytxt-site",
    compatibilityDate: "2025-06-01",
    entrypoint: "worker/index.ts",
    workersDev: true,
    observability: {
      enabled: false,
      headSamplingRate: 1,
      redactQueryString: true,
      logs: {
        enabled: true,
        headSamplingRate: 1,
        invocationLogs: true,
        persist: true
      },
      traces: {
        enabled: true,
        headSamplingRate: 1,
        persist: true
      },
      issues: {
        enabled: false
      }
    },
    assets: {
      notFoundHandling: "404-page",
      runWorkerFirst: true
    },
    domains: ["slytxt.dev"],
    env: {
      FEED: bindings.d1({
        name: "slytxt-feed",
        id: "570b8c9d-6ef3-4733-9de3-cf4b70f67c4f"
      }),
      BOOKMARKS: bindings.kv({
        id: "b5a233b39e1c4c15b294f3c222326c5d"
      }),
      ASSETS: bindings.assets()
    }
  }
});
