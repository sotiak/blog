# Styling

`apps/blog/src/styles/global.css` is the source of truth for design tokens and shared UI styles.

- Prefer semantic tokens such as `--color-foreground` and `--color-border-subtle` before adding new raw values.
- Use shared classes like `text-link` and `ui-panel` when the same visual pattern appears more than once.
- Treat base tokens like `--color-blue-600` as palette primitives for token definitions, not as the default choice in components.
- Keep Tailwind configuration, including plugins and variants, in CSS.
- `apps/blog/src/components/Upvote.astro` uses self-contained scoped styles.

## Typography

- UI and body text use Noto Sans Variable for Latin and Noto Sans JP Variable for Japanese, self-hosted through the Astro Fonts API from the installed Fontsource packages. Noto Sans JP is the Google release of Source Han Sans. Code uses Recursive Mono Linear.
- Recursive Mono Linear comes from `@fontsource-variable/recursive` through the Astro Fonts API npm provider. The `mono.css` axis bundle provides the `MONO` and `wght` axes. `astro.config.ts` sets `MONO` to `1`, and `global.css` applies `font-variation-settings` on code elements as a fallback for browsers without the `@font-face` descriptor. The `--font-mono` stack keeps system monospace before the Japanese fallback so box-drawing characters stay on the monospace grid.
- Noto Sans Variable covers Latin glyphs and Noto Sans JP Variable covers Japanese; the platform UI font remains the final fallback.
- Body text enables `text-autospace: normal`, so CJK and half-width characters get an automatic quarter-em gap. Code blocks (`pre`) and `<time>` reset it with `no-autospace`; inline code keeps the gap against the surrounding Japanese.
- Code blocks and inline code are flat inverse blocks with square corners: no border and no radius. Inline code keeps a transparent border so the link-hover outline does not shift layout.
- Inline code inverts on link hover/focus: the default inverse block flips to the opposite surface (dark to light in light mode, light to dark in dark mode) with a matching border.
- Code blocks use monochrome Shiki themes (`blog-code-light` / `blog-code-dark` in `astro.config.ts`) with `defaultColor: false`; `global.css` reads the resulting `--shiki-light*` / `--shiki-dark*` variables. Keep those colors in sync with the code tokens.
- Article styles are an explicit reading system in `global.css`: 16px / 1.85 body text. Do not reintroduce the Markdown heading prefixes (`#`, `##`, ...) or the `@tailwindcss/typography` prose defaults.
- Article headings use `text-wrap: balance` and body paragraphs/lists use `text-wrap: pretty`; both fall back to normal wrapping in unsupported browsers.
- Post pages constrain the reading measure in `apps/blog/src/pages/posts/[...slug].astro`. Keep new article blocks on the same vertical rhythm.

## View transitions

- Entry card titles and dates share `view-transition-name` values with their post detail heading and date through the shared `PostHeader.astro` component and `transition:name`, using `getPostTitleTransitionName()` and `getPostDateTransitionName()` in `apps/blog/src/lib/posts.ts`. The title and date morph between the list and the post header during client-side navigation.
- Title and date elements use `width: fit-content` so the browser keeps each text snapshot's aspect ratio stable while it scales.
- `global.css` sets the view transition group timing with `--duration-view-transition` and `--ease-standard`; the root cross-fade keeps `--duration-slow` and `--ease-standard`. Reduced motion disables the view transition animations.

## Shape

- The interface is angular. The radius tokens (`--radius-panel`, `--radius-content`) are `0`; keep new surfaces square.
- The `Upvote.astro` scoped styles and the Pagefind variables in `search.astro` carry their own radii, so update them when the shape policy changes.

## Dark mode

- Semantic tokens in `global.css` use `light-dark()` pairs. `html` declares `color-scheme: light dark`, and the `color-scheme` meta is the source of truth for the resolved scheme: `light dark` follows the system preference, while `light` or `dark` pins the override. `global.css` maps those meta values back to the CSS `color-scheme` property with `:has()`. Use semantic tokens in new styles instead of fixed colors or new `prefers-color-scheme` branches.
- `Head.astro` declares `<meta name="color-scheme" content="light dark">` and immediately applies a stored override from `localStorage` before paint. The value is also kept in sync across tabs and client-side navigations by `apps/blog/src/scripts/theme.ts`.
- `Header.astro` renders `ThemeSwitch.astro` at the bottom right of the site header. It is a two-state switch over the resolved scheme: toggling stores the opposite literal scheme, and removes the stored value when the target matches the current system preference. The switch's visual state follows the meta-driven color scheme in CSS, so it renders correctly before the script runs.
- Inline code uses the same inverse tokens, so it becomes a light block in dark mode and its link-hover inversion flips back automatically.
- The Pagefind variables in `search.astro` and the `Upvote.astro` scoped styles read the semantic tokens; keep them token-based when adding elements.
- In Forced Colors Mode, code and panels get explicit `CanvasText` borders so boundaries remain visible when author colors are removed.
