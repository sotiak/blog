import { env } from "cloudflare:workers";

const DEFAULT_UPVOTE_COUNT = 1;

export const parseUpvoteCount = (rawUpvoteCount: string | null): number => {
  const upvoteCount = Number.parseInt(
    rawUpvoteCount ?? String(DEFAULT_UPVOTE_COUNT),
    10,
  );

  if (Number.isNaN(upvoteCount)) {
    throw new Error("Invalid upvote count");
  }

  return upvoteCount;
};

export const getUpvoteCount = async (postId: string): Promise<number> =>
  parseUpvoteCount(await env.BLOG_736B_MOE_UPVOTE_COUNTER.get(postId));

export const incrementUpvote = async (postId: string): Promise<number> => {
  const upvotes = (await getUpvoteCount(postId)) + 1;
  await env.BLOG_736B_MOE_UPVOTE_COUNTER.put(postId, String(upvotes));
  return upvotes;
};
