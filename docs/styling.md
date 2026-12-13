# Styling

`apps/blog/src/styles/global.css` is the source of truth for design tokens and shared UI styles.

- Prefer semantic tokens such as `--color-foreground` and `--color-border-subtle` before adding new raw values.
- Use shared classes like `text-link`, `ui-badge`, and `ui-panel` when the same visual pattern appears more than once.
- Treat base tokens like `--color-blue-600` as palette primitives for token definitions, not as the default choice in components.
- Keep Tailwind configuration, including plugins and variants, in CSS.
- `apps/blog/src/components/Upvote.astro` uses self-contained styles inside its Shadow DOM.

## Typography

- Fonts are defined in `apps/blog/astro.config.ts` and rendered once in `Head.astro` through the Astro Fonts API. Text uses Inter Variable, the typeface Linear is built on, and code uses Recursive Mono Linear.
- Recursive Mono Linear is self-hosted from `apps/blog/src/assets/fonts/recursive/` (Regular / Medium / Bold) with its OFL license. Keep the license file next to the font files.
- Body text enables Inter's `cv01` and `ss03` OpenType features. The Latin font falls back to the platform CJK font for Japanese glyphs.
- Body text enables `text-autospace: normal`, so CJK and half-width characters get an automatic quarter-em gap. Code blocks (`pre`) and `<time>` reset it with `no-autospace`; inline code keeps the gap against the surrounding Japanese.
- Code blocks and inline code are flat inverse blocks with square corners: no border and no radius. Inline code keeps a transparent border so the link-hover outline does not shift layout.
- Inline code inverts on link hover/focus: the default inverse block flips to the opposite surface (dark to light in light mode, light to dark in dark mode) with a matching border.
- Code blocks use monochrome Shiki themes (`blog-code-light` / `blog-code-dark` in `astro.config.ts`) with `defaultColor: false`; `global.css` reads the resulting `--shiki-light*` / `--shiki-dark*` variables. Keep those colors in sync with the code tokens.
- Article styles are an explicit reading system in `global.css`: 16px / 1.85 body text. Do not reintroduce the Markdown heading prefixes (`#`, `##`, ...) or the `@tailwindcss/typography` prose defaults.
- Article headings use `text-wrap: balance` and body paragraphs/lists use `text-wrap: pretty`; both fall back to normal wrapping in unsupported browsers.
- Post pages constrain the reading measure in `apps/blog/src/pages/posts/[...slug].astro`. Keep new article blocks on the same vertical rhythm.

## Shape

- The interface is angular. The radius tokens (`--radius-badge`, `--radius-panel`, `--radius-content`) are `0`; keep new surfaces square.
- The `Upvote.astro` Shadow DOM and the Pagefind variables in `search.astro` carry their own radii, so update them when the shape policy changes.

## Dark mode

- Colors switch automatically from `prefers-color-scheme`; `html` declares `color-scheme: light dark` and `global.css` overrides the semantic tokens in the dark media query. Use semantic tokens in new styles instead of fixed colors.
- `Head.astro` declares `<meta name="color-scheme" content="light dark">` so the browser picks the canvas before CSS loads.
- Inline code uses the same inverse tokens, so it becomes a light block in dark mode and its link-hover inversion flips back automatically.
- The Pagefind variables in `search.astro` and the `Upvote.astro` Shadow DOM read the semantic tokens; keep them token-based when adding elements.
- In Forced Colors Mode, code, badges, panels, and callouts get explicit `CanvasText` borders, and active badges get an outline, so boundaries and state remain visible when author colors are removed.
