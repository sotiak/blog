/**
 * Worker environment configuration.
 *
 * Values come from cloudflare.config.ts bindings. This module is the only
 * place that reads raw environment strings, so tests can construct the same
 * config objects without a real Worker environment.
 */

import {
  BASE_BRANCH,
  GITHUB_REPOSITORY,
  type ImageContentType,
} from "../shared/contracts";
import type { GitHubAppCredentials } from "./services/github/types";

export type StudioEnvironment = "development" | "preview" | "production";

export type StudioConfig = {
  environment: StudioEnvironment;
  devAuthEnabled: boolean;
  allowedHosts: readonly string[];
  access: {
    teamDomain: string | null;
    audience: string | null;
  };
  github: GitHubAppCredentials | null;
  githubRepository: string;
  baseBranch: string;
  /** False for Preview builds, which must never write to GitHub. */
  githubWritesEnabled: boolean;
};

const csv = (value: string | undefined): string[] =>
  (value ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

const parseRepository = (
  value: string | undefined,
): GitHubAppCredentials["repository"] | null => {
  const repository = value?.trim() || GITHUB_REPOSITORY;
  const [owner, name, ...rest] = repository.split("/");
  if (!owner || !name || rest.length > 0) {
    return null;
  }

  return { owner, name };
};

const asEnvironment = (value: string | undefined): StudioEnvironment => {
  if (value === "production" || value === "preview") {
    return value;
  }

  return "development";
};

/** Builds the typed Studio configuration from Worker bindings. */
export const readConfig = (env: Env): StudioConfig => {
  const repository =
    parseRepository(env.GITHUB_REPOSITORY) ??
    parseRepository(GITHUB_REPOSITORY);
  const appId = env.GITHUB_APP_ID?.trim();
  const privateKeyPem = env.GITHUB_APP_PRIVATE_KEY?.trim();
  const installationId = env.GITHUB_INSTALLATION_ID?.trim();

  const github =
    repository && appId && privateKeyPem && installationId
      ? {
          appId,
          privateKeyPem,
          installationId,
          repository,
        }
      : null;

  return {
    environment: asEnvironment(env.STUDIO_ENVIRONMENT),
    devAuthEnabled:
      env.STUDIO_ENVIRONMENT === "development" &&
      env.STUDIO_DEV_AUTH === "true",
    allowedHosts: csv(env.ALLOWED_HOSTS),
    access: {
      teamDomain: env.ACCESS_TEAM_DOMAIN?.trim() || null,
      audience: env.ACCESS_AUD?.trim() || null,
    },
    github,
    githubRepository: repository
      ? `${repository.owner}/${repository.name}`
      : GITHUB_REPOSITORY,
    baseBranch: BASE_BRANCH,
    githubWritesEnabled: env.STUDIO_GITHUB_WRITES === "true",
  };
};

/** Returns the GitHub credentials or throws a configuration error message. */
export const requireGitHub = (config: StudioConfig): GitHubAppCredentials => {
  if (!config.github) {
    throw new Error("GitHub integration is not configured.");
  }

  return config.github;
};

/** Type guard for image content types. */
export const IMAGE_CONTENT_TYPE_SET: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "image/avif",
] satisfies ImageContentType[]);
