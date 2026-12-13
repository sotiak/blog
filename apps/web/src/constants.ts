export const SITE = {
  TITLE: "blog.736b.moe",
  DESCRIPTION: "Blog by @shiomiyan.",
} as const;

export const NAV_LINKS = [
  { href: "/about", label: "About" },
  { href: "/tags", label: "Tags" },
  { href: "/search", label: "Search" },
  { href: "/rss.xml", label: "Feed" },
] as const;

export const SOCIALS = [
  {
    NAME: "GitHub",
    HREF: "https://github.com/shiomiyan",
  },
  {
    NAME: "Twitter",
    HREF: "https://twitter.com/shiomiyan",
  },
  {
    NAME: "Bluesky",
    HREF: "https://bsky.app/profile/736b.moe",
  },
] as const;
