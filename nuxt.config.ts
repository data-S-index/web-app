// https://nuxt.com/docs/api/configuration/nuxt-config

// Update these after running `pnpm scripts:generate:sitemaps` and uploading
// the output to cdn.scholardata.io/sitemaps/
const DATASET_SITEMAP_CHUNKS = 1407;
const USER_SITEMAP_CHUNKS = 82;
const ORG_SITEMAP_CHUNKS = 5;

function cdnIndex(prefix: string, chunks: number) {
  return Array.from({ length: chunks }, (_, i) => ({
    sitemap: `https://cdn.scholardata.io/sitemaps/${prefix}-${i}.xml`,
  }));
}

const sitemapIndex = [
  ...cdnIndex("datasets", DATASET_SITEMAP_CHUNKS),
  ...cdnIndex("users", USER_SITEMAP_CHUNKS),
  ...cdnIndex("orgs", ORG_SITEMAP_CHUNKS),
];

// Flip to true before doing risky database work, then back to false when done.
// Blocks the "add dataset" flow and auth (login/signup/forgot/reset password).
const MAINTENANCE_MODE = false;

export default defineNuxtConfig({
  compatibilityDate: "2025-01-16",
  css: ["~/assets/css/main.css"],
  devtools: { enabled: true },
  dayjs: {
    defaultLocale: "en",
    defaultTimezone: "America/Los_Angeles",
    plugins: ["relativeTime", "utc", "timezone"],
  },
  modules: [
    "@nuxt/ui",
    "nuxt-auth-utils",
    "dayjs-nuxt",
    "@nuxt/eslint",
    "@nuxt/image",
    "nuxt-echarts",
    "@nuxtjs/robots",
    "@nuxtjs/sitemap",
    // Must load after @nuxtjs/sitemap so its content-collection integration
    // (sitemap: false frontmatter, etc.) registers correctly.
    "@nuxt/content",
    "nuxt-schema-org",
    "nuxt-link-checker",
  ],
  runtimeConfig: {
    public: {
      baseUrl: process.env.NUXT_SITE_URL,
      environment: process.env.NUXT_SITE_ENV,
      maintenanceMode: MAINTENANCE_MODE,
    },
  },
  eslint: {},
  // Prefetch route chunks when a link scrolls into view and also on hover/focus.
  experimental: {
    defaults: {
      nuxtLink: {
        prefetchOn: { visibility: true, interaction: true },
      },
    },
  },
  // Light mode only: turns off @nuxtjs/color-mode so no `dark` class is ever applied.
  ui: {
    colorMode: false,
  },
  icon: {
    // Embed every icon used in the app into the client bundle. Also scan .ts/.js
    // so icons set in app.config.ts or nav link arrays aren't missed.
    clientBundle: {
      scan: {
        globInclude: ["**/*.{vue,jsx,tsx,md,mdc,mdx,yml,yaml,ts,js}"],
      },
    },
  },
  echarts: {
    charts: ["BarChart", "PieChart", "LineChart"],
    components: [
      "DatasetComponent",
      "GridComponent",
      "TooltipComponent",
      "ToolboxComponent",
      "TitleComponent",
      "LegendComponent",
    ],
  },
  image: {
    // Options
  },
  site: {
    url: process.env.NUXT_SITE_URL,
    name: "Scholar Data",
    description:
      "Get credit for the data you share - clearly, fairly, and publicly.",
    defaultLocale: "en",
  },
  schemaOrg: {
    identity: {
      type: "Organization",
      name: "Scholar Data",
      description:
        "Scholar Data measures, improves, and showcases the impact of shared research datasets through the NIH S-index.",
      logo: "/apple-touch-icon.png",
      award: "Winner, NIH Data Sharing S-index Challenge",
    },
  },
  linkChecker: {
    failOnError: true,
  },
  sitemap: {
    sitemapsPathPrefix: "/",
    sitemaps: {
      pages: {
        includeAppSources: true,
        exclude: ["/au/**", "/ao/**", "/datasets/**", "/users/**", "/embed/**"],
        defaults: { changefreq: "monthly", priority: 0.7 },
      },
      ...(sitemapIndex.length > 0 && { index: sitemapIndex }),
    },
  },
  robots: {
    groups: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/api/",
          "/login",
          "/signup",
          "/forgot-password",
          "/reset-password",
          "/profile",
          "/embed/",
          "/fuji",
          "/job-status",
        ],
        contentUsage: {
          bots: "y",
          "train-ai": "n",
          "ai-output": "y",
          search: "y",
        },
        contentSignal: {
          search: "yes",
          "ai-input": "yes",
          "ai-train": "no",
        },
      },
      {
        // Cloudflare AI Search crawls via Browser Run /crawl, which declares
        // search + ai-input + ai-train by default and rejects the job if any
        // is "no". Allow all three for Cloudflare's crawlers only.
        userAgent: [
          "CloudflareBrowserRenderingCrawler",
          "Cloudflare-AI-Search",
          "Cloudflare-AutoRAG",
        ],
        allow: "/",
        disallow: [
          "/api/",
          "/login",
          "/signup",
          "/forgot-password",
          "/reset-password",
          "/profile",
          "/embed/",
          "/fuji",
          "/job-status",
        ],
        contentSignal: {
          search: "yes",
          "ai-input": "yes",
          "ai-train": "yes",
        },
      },
    ],
  },
});
