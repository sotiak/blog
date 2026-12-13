/// <reference path="../.astro/types.d.ts" />
/// <reference path="../.cloudflare/types/index.d.ts" />
/// <reference types="astro/client" />

declare module "@pagefind/default-ui" {
  class PagefindUI {
    constructor(opts: {
      element?: string | HTMLElement;
      showSubResults?: boolean;
    });
  }
}
