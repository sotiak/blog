import { getAllPosts } from "@lib/posts";
import { incrementUpvote } from "@lib/upvotes";
import { z } from "astro/zod";
import { ActionError, defineAction } from "astro:actions";

export const server = {
  upvote: defineAction({
    input: z.object({ post_id: z.string().min(1) }),
    handler: async ({ post_id: postId }) => {
      const knownPostIds = new Set(
        (await getAllPosts()).map((post) => post.data.id),
      );

      if (!knownPostIds.has(postId)) {
        throw new ActionError({
          code: "NOT_FOUND",
          message: "Invalid post ID",
        });
      }

      const upvotes = await incrementUpvote(postId);

      return { post_id: postId, upvotes };
    },
  }),
};
