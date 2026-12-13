import type { StudioConfig } from "../../env";
import type { GitHubClient, GitHubRepository } from "../github/types";

/**
 * Dependencies shared by publication services.
 *
 * Explicit dependencies (instead of reading globals) keep the publication
 * flow testable with a fake GitHub client and a local D1/R2 pair.
 */
export type PublicationContext = {
  db: D1Database;
  bucket: R2Bucket;
  github: GitHubClient;
  repository: GitHubRepository;
  config: StudioConfig;
  now: () => Date;
  randomUUID: () => string;
};
