import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "slytxt-feed",
    compatibilityDate: "2025-06-01",
    entrypoint: "src/index.mjs",
    workersDev: false,
    domains: ["feed.slytxt.dev"],
    env: {
      FEED: bindings.d1({
        name: "slytxt-feed",
        id: "570b8c9d-6ef3-4733-9de3-cf4b70f67c4f"
      }),
      MEDIA: bindings.r2({
        name: "slytxt-writer-media"
      }),
      ASSETS: bindings.assets()
    }
  }
});
