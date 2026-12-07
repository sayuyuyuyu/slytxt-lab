import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const articleSchema = z.object({
  title: z.string(),

  description: z.string().optional(),
  published: z.coerce.date(),
  updated: z.coerce.date().optional(),
  tags: z.array(z.string()).default([]),

  cover: z.string().optional(),
  draft: z.boolean().default(false),
  adult: z.boolean().default(false)
});

const projectSchema = z.object({
  title: z.string(),
  description: z.string(),
  started: z.coerce.date(),
  updated: z.coerce.date().optional(),
  status: z.enum(["planning", "active", "maintenance", "paused", "completed"]),
  repo: z.url({ protocol: /^https?$/ }).optional(),
  demo: z.url({ protocol: /^https?$/ }).optional(),
  tags: z.array(z.string()).default([]),
  draft: z.boolean().default(false)
});

export const collections = {
  tech: defineCollection({
    loader: glob({ pattern: "**/*.md", base: "./src/content/tech" }),
    schema: articleSchema
  }),
  misc: defineCollection({
    loader: glob({ pattern: "**/*.md", base: "./src/content/misc" }),
    schema: articleSchema
  }),
  comic: defineCollection({
    loader: glob({ pattern: "**/*.md", base: "./src/content/comic" }),
    schema: articleSchema
  }),
  game: defineCollection({
    loader: glob({ pattern: "**/*.md", base: "./src/content/game" }),
    schema: articleSchema
  }),
  anime: defineCollection({
    loader: glob({ pattern: "**/*.md", base: "./src/content/anime" }),
    schema: articleSchema
  }),
  projects: defineCollection({
    loader: glob({ pattern: "**/*.md", base: "./src/content/projects" }),
    schema: projectSchema
  })
};
