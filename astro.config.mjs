import { satteri } from "@astrojs/markdown-satteri";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import { embedMdastPlugin } from "./src/lib/remark-embed.mjs";
import { externalLinkPlugin } from "./src/lib/remark-external-link.mjs";
import { figureHastPlugin, lazyImageHastPlugin } from "./src/lib/rehype-figure.mjs";

const siteHost = new URL(process.env.SITE_URL ?? "https://slytxt.dev").hostname;

export default defineConfig({
  site: process.env.SITE_URL ?? "https://slytxt.dev",
  markdown: {

    processor: satteri({
      mdastPlugins: [embedMdastPlugin, externalLinkPlugin(siteHost)],

      hastPlugins: [figureHastPlugin, lazyImageHastPlugin]
    }),
    shikiConfig: {
      themes: {
        light: "github-light",
        dark: "github-dark"
      },
      wrap: true
    }
  },
  vite: {
    plugins: [tailwindcss()]
  }
});
