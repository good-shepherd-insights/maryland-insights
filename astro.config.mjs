import mdx from "@astrojs/mdx";
import react from "@astrojs/react";
import sitemap from "@astrojs/sitemap";
import partytown from "@astrojs/partytown";
import vercel from "@astrojs/vercel";
import tailwindcss from "@tailwindcss/vite";
import AutoImport from "astro-auto-import";
import { defineConfig } from "astro/config";
import remarkCollapse from "remark-collapse";
import remarkToc from "remark-toc";
import sharp from "sharp";
import config from "./src/config/config.json";
import frontman from "@frontman-ai/astro";
import { createClient } from "@sanity/client";
import { ALL_QUERY } from "./src/lib/seo/contract.mjs";
import { sitemapEntries } from "./src/lib/seo/graph.mjs";
import { buildFault, isUnpublished, onUnhandled, startCounting } from "./src/lib/brokenLimit.mjs";
import { imageExists } from "./src/lib/seo/files.mjs";
import { plainify } from "./src/lib/utils/plainify.mjs";
import { resolveAll } from "./src/lib/seo/resolve.mjs";
import { formatProblems } from "./src/lib/seo/validate.mjs";

// Share Sanity reads across pages, in a build only (see src/lib/sanity/client.ts).
if (process.argv.includes("build")) {
  globalThis.__sanityBuildReads = new Map();
  startCounting();
  process.on("unhandledRejection", onUnhandled);
}

// Sitemap dates and noindex come from each page's `seo` object in Sanity.
const sanity = createClient({ projectId: "089yj83f", dataset: "production", apiVersion: "2026-01-01", useCdn: false });
const seoData = await sanity.fetch(ALL_QUERY);
const seo = resolveAll(seoData, { toText: plainify, fileExists: imageExists });
if (seo.stop.length) throw new Error(`Site-wide SEO problems:\n${formatProblems(seo.stop)}`);
if (seo.report.length) console.warn(`Pages needing SEO attention (the build continues):\n${formatProblems(seo.report)}`);
const seoEntries = sitemapEntries(seo.pages, seoData.site.seoUrl);
const seoEntry = (url) => seoEntries.get(url.replace(/\/$/, ""));

// https://astro.build/config
export default defineConfig({
  site: config.site.base_url ? config.site.base_url : "http://examplesite.com",
  base: config.site.base_path ? config.site.base_path : "/",
  trailingSlash: config.site.trailing_slash ? "always" : "never",
  output: "server",
  adapter: vercel(),
  image: { service: sharp() },
  vite: {
    // Social cards are drawn at build, so their addresses change at build and not between.
    define: { __CARD_BUILD__: JSON.stringify(Date.now().toString(36)) },
    plugins: [tailwindcss()],
    server: {
      allowedHosts: [
        "mouthwatering-hettie-openairish.ngrok-free.dev",
        "dev.marylandinsights.com",
        ".dev.marylandinsights.com",
      ],
    },
  },
  redirects: {
    "/sitemap.xml": { status: 301, destination: "/sitemap-index.xml" },
    // Free tools moved to short addresses that match their names (2026-11-30); the old addresses forward.
    "/tools/beps-buildings": { status: 301, destination: "/tools/beps-covered-buildings" },
    "/tools/beps-help": { status: 301, destination: "/tools/beps-covered-buildings" },
    "/tools/local-seo-checks": { status: 301, destination: "/tools/google-profile-audit" },
    "/tools/visibility-audit": { status: 301, destination: "/tools/local-seo-audit" },
    "/tools/local-post-drafts": { status: 301, destination: "/tools/google-post-generator" },
    "/tools/zip-demand-report": { status: 301, destination: "/tools/zip-code-housing-data" },
    "/tools/town-page-planner": { status: 301, destination: "/tools/service-area-page-planner" },
    "/tools/local-pr-angles": { status: 301, destination: "/tools/local-news-planner" },
  },
  integrations: [
    {
      name: "content-faults",
      hooks: {
        "astro:build:done": () => {
          const fault = buildFault(globalThis.__contentCounts, process.env.VERCEL_ENV === "preview");
          if (fault) throw new Error(fault);
        },
      },
    },
    frontman({
      projectRoot: import.meta.dirname,
      host: process.env.FRONTMAN_HOST || "frontman-dev.marylandinsights.com",
      // TLS terminates at the Cloudflare tunnel; the dev server itself is plain
      // HTTP on 127.0.0.1:4400, so the client would otherwise derive a mixed-
      // content entrypoint from the request origin. Pin the public https URL.
      entrypointUrl: "https://dev.marylandinsights.com/frontman/",
      clientUrl: "https://frontman-dev.marylandinsights.com/frontman-client/frontman.es.js?clientName=astro&host=frontman-dev.marylandinsights.com",
      clientCssUrl: "https://frontman-dev.marylandinsights.com/frontman-client/frontman.css",
    }),
    react(),
    partytown({
      config: {
        forward: ["trackingFunctions.onLoad", "dataLayer.push"],
      },
    }),
    sitemap({
      filter: (page) =>
        !page.includes("/elements") &&
        !page.includes("/get-started") &&
        !page.includes("/start-for-free") &&
        !page.includes("/enterprise-support") &&
        !page.includes("/search") &&
        !seoEntry(page)?.exclude &&
        !isUnpublished(new URL(page).pathname),
      serialize: (item) => {
        const lastmod = seoEntry(item.url)?.lastmod;
        return lastmod ? { ...item, lastmod } : item;
      },
    }),
    AutoImport({
      imports: [
        "@/shortcodes/Button",
        "@/shortcodes/Accordion",
        "@/shortcodes/Notice",
        "@/shortcodes/Video",
        "@/shortcodes/Youtube",
        "@/shortcodes/Tabs",
        "@/shortcodes/Tab",
      ],
    }),
    mdx(),
  ],
  markdown: {
    remarkPlugins: [remarkToc, [remarkCollapse, { test: "Table of contents" }]],
    shikiConfig: { theme: "one-dark-pro", wrap: true },
    extendDefaultPlugins: true,
  },
});
