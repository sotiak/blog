import cloudflare from "@astrojs/cloudflare";
import { unified } from "@astrojs/markdown-remark";
import sitemap from "@astrojs/sitemap";
import { remarkCallout } from "@blog/content";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, fontProviders } from "astro/config";
import rehypeExternalLinks from "rehype-external-links";
import createPagefindIndex from "./src/integrations/create-pagefind-index";

// Match the flat inverse code surface in `global.css` and skip token colors.
// The light/dark pair flips the code surface with the color scheme.
const codeThemes = {
  light: {
    name: "blog-code-light",
    type: "light" as const,
    colors: {
      "editor.background": "#111111",
      "editor.foreground": "#f7f9fc",
    },
    tokenColors: [],
  },
  dark: {
    name: "blog-code-dark",
    type: "dark" as const,
    colors: {
      "editor.background": "#fafafa",
      "editor.foreground": "#121212",
    },
    tokenColors: [],
  },
};

// https://astro.build/config
export default defineConfig({
  site: "https://blog.736b.moe",
  adapter: cloudflare(),
  fonts: [
    {
      provider: fontProviders.google(),
      name: "Inter",
      cssVariable: "--font-inter",
      weights: ["100 900"],
      styles: ["normal", "italic"],
      subsets: ["latin", "latin-ext"],
      // Keep CJK glyphs on the platform UI font; Inter only covers Latin text.
      fallbacks: [
        "Hiragino Sans",
        "Hiragino Kaku Gothic ProN",
        "Noto Sans JP",
        "Yu Gothic UI",
        "Yu Gothic",
        "Meiryo",
        "Apple Color Emoji",
        "Segoe UI Emoji",
        "Noto Color Emoji",
        "system-ui",
        "sans-serif",
      ],
    },
    {
      provider: fontProviders.local(),
      name: "Recursive Mono",
      cssVariable: "--font-recursive",
      options: {
        variants: [
          {
            weight: 400,
            style: "normal",
            src: [
              "./src/assets/fonts/recursive/RecursiveMonoLnrSt-Regular.woff2",
            ],
          },
          {
            weight: 500,
            style: "normal",
            src: [
              "./src/assets/fonts/recursive/RecursiveMonoLnrSt-Medium.woff2",
            ],
          },
          {
            weight: 700,
            style: "normal",
            src: ["./src/assets/fonts/recursive/RecursiveMonoLnrSt-Bold.woff2"],
          },
        ],
      },
      fallbacks: [
        "ui-monospace",
        "SFMono-Regular",
        "Menlo",
        "Consolas",
        "Hiragino Sans",
        "Noto Sans JP",
        "Yu Gothic",
        "monospace",
      ],
    },
  ],
  build: {
    format: "file",
  },
  output: "server",
  session: false,
  integrations: [sitemap(), createPagefindIndex()],
  markdown: {
    shikiConfig: {
      themes: codeThemes,
      defaultColor: false,
    },
    processor: unified({
      remarkPlugins: [remarkCallout],
      rehypePlugins: [
        [
          rehypeExternalLinks,
          { target: "_blank", rel: ["noopener", "noreferrer"] },
        ],
      ],
    }),
  },
  vite: {
    plugins: [tailwindcss()],
  },
  experimental: {
    contentIntellisense: true,
  },
  devToolbar: {
    enabled: false,
  },
});
