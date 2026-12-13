import type { AppType } from "../app";
import { getPublishedPost, listPublishedPosts } from "../services/posts";

/** Published content routes, read from GitHub (spec §13.1, §10.3). */
export const registerPostRoutes = (app: AppType) => {
  app.get("/api/posts", async (context) => {
    const runtime = context.get("runtime");
    const github = await runtime.github();
    const posts = await listPublishedPosts({
      github,
      repository: github.getRepository(),
    });

    return context.json({ posts });
  });

  app.get("/api/posts/:dirName", async (context) => {
    const runtime = context.get("runtime");
    const github = await runtime.github();
    const post = await getPublishedPost({
      github,
      repository: github.getRepository(),
      dirName: context.req.param("dirName"),
    });

    return context.json({ post });
  });
};
