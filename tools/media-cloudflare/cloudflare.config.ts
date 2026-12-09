import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "slytxt-media",
    compatibilityDate: "2025-06-01",
    entrypoint: "src/index.mjs",
    workersDev: false,
    domains: ["media.slytxt.dev"],
    env: {
      MEDIA: bindings.r2({
        name: "slytxt-writer-media"
      })
    }
  }
});
