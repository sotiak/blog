import rss from "@astrojs/rss";
import { getPostUrlPath } from "@blog/content";
import { SITE } from "@constants";
import { getPublishedPosts } from "@lib/posts";
import type { APIContext } from "astro";

export const prerender = true;

export const GET = async (context: APIContext) => {
  const posts = await getPublishedPosts();

  return rss({
    title: SITE.TITLE,
    description: SITE.DESCRIPTION,
    site: context.site ?? context.url.origin,
    items: posts.map((post) => ({
      title: post.data.title,
      description: post.data.description,
      pubDate: post.data.created,
      // Keep the trailing slash used by existing feed links.
      link: `${getPostUrlPath(post.id)}/`,
      content: post.rendered?.html ?? "",
    })),
  });
};
