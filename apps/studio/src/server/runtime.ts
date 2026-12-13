import { readConfig, requireGitHub, type StudioConfig } from "./env";
import { forbidden, internalError } from "./lib/errors";
import type { AccessVerifier } from "./services/access";
import { createGitHubClient } from "./services/github/client";
import type {
  GitHubAppCredentials,
  GitHubClient,
} from "./services/github/types";
import type { PublicationContext } from "./services/publication/context";

/**
 * Per-request runtime.
 *
 * The GitHub client is created lazily and memoized for the request; routes
 * that do not touch GitHub (draft CRUD, assets, health) keep working when the
 * GitHub App is not configured.
 */

export type GitHubClientFactory = (
  credentials: GitHubAppCredentials,
) => Promise<GitHubClient>;

export type AppDependencies = {
  verifyAccess?: AccessVerifier;
  createGitHubClient?: GitHubClientFactory;
  now?: () => Date;
  randomUUID?: () => string;
};

export type StudioRuntime = {
  config: StudioConfig;
  db: D1Database;
  bucket: R2Bucket;
  now: () => Date;
  randomUUID: () => string;
  github: () => Promise<GitHubClient>;
  publicationContext: (github: GitHubClient) => PublicationContext;
};

/** Builds the request-scoped runtime from Worker bindings. */
export const createRuntime = (
  env: Env,
  dependencies: AppDependencies = {},
): StudioRuntime => {
  const config = readConfig(env);
  const now = dependencies.now ?? (() => new Date());
  const randomUUID = dependencies.randomUUID ?? (() => crypto.randomUUID());
  const factory =
    dependencies.createGitHubClient ??
    ((credentials: GitHubAppCredentials) =>
      getDefaultGitHubClient(credentials));

  let githubPromise: Promise<GitHubClient> | null = null;

  const getGitHub = (): Promise<GitHubClient> => {
    if (!githubPromise) {
      const credentials = requireGitHub(config);
      githubPromise = factory(credentials).catch((error: unknown) => {
        githubPromise = null;
        throw error;
      });
    }

    return githubPromise;
  };

  return {
    config,
    db: env.DB,
    bucket: env.ASSETS,
    now,
    randomUUID,
    github: getGitHub,
    publicationContext: (github) => ({
      db: env.DB,
      bucket: env.ASSETS,
      github,
      repository: github.getRepository(),
      config,
      now,
      randomUUID,
    }),
  };
};

/**
 * Isolate-level cache for the default GitHub client.
 *
 * Installation tokens are cached inside the client, so re-creating the client
 * for every request would mint a token on every request. Tests inject their
 * own factory and are unaffected by this cache.
 */
const defaultGitHubClients = new Map<string, Promise<GitHubClient>>();

const getDefaultGitHubClient = (
  credentials: GitHubAppCredentials,
): Promise<GitHubClient> => {
  const key = [
    credentials.appId,
    credentials.installationId,
    credentials.repository.owner,
    credentials.repository.name,
  ].join(":");

  const cached = defaultGitHubClients.get(key);
  if (cached) return cached;

  const client = Promise.resolve(createGitHubClient(credentials)).catch(
    (error: unknown) => {
      defaultGitHubClients.delete(key);
      throw error;
    },
  );
  defaultGitHubClients.set(key, client);
  return client;
};

/** Throws unless this deployment is allowed to write to GitHub. */
export const requireGitHubWrites = (runtime: StudioRuntime): void => {
  if (!runtime.config.githubWritesEnabled) {
    throw forbidden(
      "GitHubへの書き込みは本番環境でのみ有効です。Preview では公開操作を実行できません。",
    );
  }
};

/** Builds a publication context, surfacing a clear error when unconfigured. */
export const requirePublicationContext = async (
  runtime: StudioRuntime,
): Promise<PublicationContext> => {
  try {
    return runtime.publicationContext(await runtime.github());
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "GitHub integration is not configured."
    ) {
      throw internalError("GitHub integration is not configured.");
    }
    throw error;
  }
};
