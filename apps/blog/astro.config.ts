import cloudflare from "@astrojs/cloudflare";
import { satteri } from "@astrojs/markdown-satteri";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig, fontProviders } from "astro/config";
import createPagefindIndex from "./src/integrations/create-pagefind-index";
import { externalLinksPlugin } from "./src/lib/markdown/external-links";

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
      provider: fontProviders.npm({ remote: false }),
      name: "Noto Sans Variable",
      cssVariable: "--font-noto-sans",
      weights: ["100 900"],
      styles: ["normal"],
      subsets: ["latin", "latin-ext"],
      fallbacks: [],
    },
    {
      provider: fontProviders.npm({ remote: false }),
      name: "Noto Sans JP Variable",
      cssVariable: "--font-noto-sans-jp",
      weights: ["100 900"],
      styles: ["normal"],
      subsets: ["japanese", "latin"],
      fallbacks: [],
    },
    {
      provider: fontProviders.npm({ remote: false }),
      name: "Recursive Variable",
      cssVariable: "--font-recursive",
      weights: ["300 1000"],
      styles: ["normal"],
      subsets: ["latin", "latin-ext", "vietnamese", "extra"],
      variationSettings: "'MONO' 1",
      fallbacks: [],
      options: {
        package: "@fontsource-variable/recursive",
        file: "mono.css",
      },
    },
  ],
  build: {
    format: "file",
  },
  image: {
    layout: "constrained",
    responsiveStyles: true,
  },
  output: "static",
  session: false,
  integrations: [sitemap(), createPagefindIndex()],
  markdown: {
    shikiConfig: {
      themes: codeThemes,
      defaultColor: false,
    },
    processor: satteri({
      hastPlugins: [externalLinksPlugin],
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
