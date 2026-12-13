export const SITE = {
  TITLE: "blog.736b.moe",
  DESCRIPTION: "Blog by @shiomiyan.",
} as const;

type FooterLink = {
  href: string;
  label: string;
  external: boolean;
  emoji?: string;
  icon?: "bluesky";
};

export const FOOTER_LINKS: readonly FooterLink[] = [
  { href: "/rss.xml", label: "Feed", emoji: "📡", external: false },
  {
    href: "https://bsky.app/profile/736b.moe",
    label: "Bluesky",
    icon: "bluesky",
    external: true,
  },
  {
    href: "https://github.com/shiomiyan",
    label: "GitHub",
    emoji: "🐙",
    external: true,
  },
  {
    href: "https://twitter.com/shiomiyan",
    label: "Twitter",
    emoji: "🐦",
    external: true,
  },
  { href: "/search", label: "Search", emoji: "🔍", external: false },
];
