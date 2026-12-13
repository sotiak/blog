/**
 * GitHub integration contract.
 *
 * Publication code depends on this narrow interface instead of raw HTTP so
 * behavior can be tested with a fake client. The real implementation uses a
 * GitHub App installation token minted inside the Worker; the browser never
 * sees the token or the App private key.
 */

/** Repository coordinates. */
export type GitHubRepository = {
  owner: string;
  name: string;
};

/** Credentials used to mint an installation access token (spec §14.1). */
export type GitHubAppCredentials = {
  appId: string;
  /** PEM-encoded RSA private key. */
  privateKeyPem: string;
  installationId: string;
  repository: GitHubRepository;
};

/** A file to add or update in a commit. */
export type GitHubFileAddition = {
  /** Repository-relative POSIX path. Must pass the Studio write allowlist. */
  path: string;
  /** Base64-encoded file contents. */
  contentsBase64: string;
};

/** Input for a single atomic commit (GraphQL `createCommitOnBranch`). */
export type GitHubCommitInput = {
  branch: string;
  /** Head SHA the commit is based on; GitHub rejects a stale value. */
  expectedHeadOid: string;
  headline: string;
  body?: string;
  additions: GitHubFileAddition[];
  /** Repository-relative paths to delete. */
  deletions: string[];
};

export type GitHubCommitResult = {
  commitSha: string;
  url: string | null;
  /** Head SHA after the commit. */
  headSha: string;
};

export type GitHubPullRequestInput = {
  title: string;
  body: string;
  head: string;
  base: string;
  draft: boolean;
};

export type GitHubPullRequestResult = {
  number: number;
  url: string;
  headSha: string;
  isDraft: boolean;
};

export type GitHubUpdatePullRequestInput = {
  number: number;
  title?: string;
  body?: string;
};

export type GitHubPullRequestState = {
  number: number;
  url: string;
  state: "open" | "closed";
  isDraft: boolean;
  merged: boolean;
  mergeCommitSha: string | null;
  headSha: string;
  autoMergeEnabled: boolean;
};

export type GitHubCheckRun = {
  name: string;
  status:
    | "queued"
    | "in_progress"
    | "completed"
    | "waiting"
    | "requested"
    | "pending";
  conclusion:
    | "success"
    | "failure"
    | "neutral"
    | "cancelled"
    | "skipped"
    | "timed_out"
    | "action_required"
    | null;
  detailsUrl: string | null;
  /** External ID surfaced by checks (for example a deployment ID). */
  externalId: string | null;
  appSlug: string | null;
};

export type GitHubDirectoryEntry = {
  name: string;
  path: string;
  type: "file" | "dir" | "symlink" | "submodule";
  sha: string;
};

export type GitHubRepositoryFile = {
  path: string;
  sha: string;
  contentBase64: string;
};

/** Error raised by the GitHub integration. */
export class GitHubError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryable: boolean;

  constructor(
    message: string,
    options: { status?: number; code?: string; retryable?: boolean } = {},
  ) {
    super(message);
    this.name = "GitHubError";
    this.status = options.status ?? 502;
    this.code = options.code ?? "github_error";
    this.retryable = options.retryable ?? false;
  }
}

/**
 * Narrow GitHub client used by publication services.
 *
 * Every mutating method is commit/PR oriented: there is no generic "write
 * file" method, which keeps the write surface auditable.
 */
export interface GitHubClient {
  getRepository(): GitHubRepository;

  /** Returns the current head SHA of a branch, or null when missing. */
  getBranchHead(branch: string): Promise<string | null>;

  /** Creates a commit on a branch using `expectedHeadOid` for conflict detection. */
  createCommitOnBranch(input: GitHubCommitInput): Promise<GitHubCommitResult>;

  createPullRequest(
    input: GitHubPullRequestInput,
  ): Promise<GitHubPullRequestResult>;

  updatePullRequest(
    input: GitHubUpdatePullRequestInput,
  ): Promise<GitHubPullRequestResult>;

  markPullRequestReadyForReview(
    pullRequestNumber: number,
  ): Promise<GitHubPullRequestState>;

  /** Enables auto-merge, but only for the approved head SHA. */
  enableAutoMerge(input: {
    pullRequestNumber: number;
    expectedHeadSha: string;
    mergeMethod: "SQUASH";
  }): Promise<void>;

  disableAutoMerge(pullRequestNumber: number): Promise<void>;

  getPullRequest(pullRequestNumber: number): Promise<GitHubPullRequestState>;

  getCheckRuns(ref: string): Promise<GitHubCheckRun[]>;

  listDirectory(path: string, ref?: string): Promise<GitHubDirectoryEntry[]>;

  getFile(path: string, ref?: string): Promise<GitHubRepositoryFile | null>;
}
