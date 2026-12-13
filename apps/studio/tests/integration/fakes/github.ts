import { gitBlobSha } from "../../../src/server/lib/hash";
import type {
  GitHubCheckRun,
  GitHubClient,
  GitHubCommitInput,
  GitHubCommitResult,
  GitHubDirectoryEntry,
  GitHubPullRequestInput,
  GitHubPullRequestResult,
  GitHubPullRequestState,
  GitHubRepository,
  GitHubRepositoryFile,
  GitHubUpdatePullRequestInput,
} from "../../../src/server/services/github/types";
import { GitHubError } from "../../../src/server/services/github/types";

/**
 * In-memory GitHub client used by integration tests.
 *
 * It models branches, trees, commits, pull requests, check runs and auto-merge
 * so the publication pipeline can be exercised without network access. Every
 * mutation is recorded so tests can assert that read-only flows never write.
 */

type Tree = Map<string, Uint8Array>;

type PullRequestState = {
  number: number;
  url: string;
  state: "open" | "closed";
  isDraft: boolean;
  merged: boolean;
  mergeCommitSha: string | null;
  headSha: string | null;
  title: string;
  body: string;
  head: string;
  base: string;
};

const encodeBase64 = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
};

const toSnapshot = (pr: PullRequestState): GitHubPullRequestState => ({
  number: pr.number,
  url: pr.url,
  state: pr.state,
  isDraft: pr.isDraft,
  merged: pr.merged,
  mergeCommitSha: pr.mergeCommitSha,
  headSha: pr.headSha ?? "",
  autoMergeEnabled: false,
});

export class FakeGitHubClient implements GitHubClient {
  readonly repository: GitHubRepository = { owner: "sotiak", name: "blog" };

  /** Mutating calls, for "no GitHub write" assertions. */
  readonly mutations: string[] = [];

  private readonly branchHeads = new Map<string, string>();
  private readonly commits = new Map<string, Tree>();
  private readonly checkRuns = new Map<string, GitHubCheckRun[]>();
  private readonly pullRequests = new Map<number, PullRequestState>();
  private readonly autoMerge = new Set<number>();
  private shaCounter = 0;
  private prCounter = 0;
  private error: GitHubError | null = null;
  private writeError: GitHubError | null = null;

  constructor(
    input: { files?: Record<string, string>; baseHead?: string } = {},
  ) {
    const tree: Tree = new Map();
    for (const [path, content] of Object.entries(input.files ?? {})) {
      tree.set(path, new TextEncoder().encode(content));
    }

    const baseHead = input.baseHead ?? "1".repeat(40);
    this.branchHeads.set("master", baseHead);
    this.commits.set(baseHead, tree);
  }

  // ----- helpers used by tests -----

  private nextSha(): string {
    this.shaCounter += 1;
    return this.shaCounter.toString(16).padStart(40, "0");
  }

  /** Makes every subsequent GitHub call throw. */
  failWith(error: GitHubError | null): void {
    this.error = error;
  }

  /** Makes mutating GitHub calls throw while reads keep working. */
  failWritesWith(error: GitHubError | null): void {
    this.writeError = error;
  }

  private assertWriteAllowed(): void {
    if (this.writeError) throw this.writeError;
  }

  setCheckRuns(ref: string, checks: GitHubCheckRun[]): void {
    this.checkRuns.set(ref, checks);
  }

  getAutoMerge(prNumber: number): boolean {
    return this.autoMerge.has(prNumber);
  }

  getPullRequestRecord(prNumber: number): PullRequestState | undefined {
    return this.pullRequests.get(prNumber);
  }

  async getFileText(path: string, ref = "master"): Promise<string | null> {
    const file = await this.getFile(path, ref);
    if (!file) return null;
    const binary = atob(file.contentBase64.replace(/\s+/g, ""));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return new TextDecoder().decode(bytes);
  }

  getBranch(branch: string): string | null {
    return this.branchHeads.get(branch) ?? null;
  }

  /** Simulates an external commit moving the base branch forward. */
  advanceBaseBranch(): string {
    const head = this.nextSha();
    const tree =
      this.commits.get(this.branchHeads.get("master") ?? "") ?? new Map();
    this.commits.set(head, new Map(tree));
    this.branchHeads.set("master", head);
    return head;
  }

  /** Simulates checks being published for a commit. */
  simulateMerge(prNumber: number): string {
    const pr = this.pullRequests.get(prNumber);
    if (!pr) throw new Error("Unknown PR");
    const mergeSha = this.nextSha();
    const tree = this.commits.get(pr.headSha ?? "") ?? new Map();
    this.commits.set(mergeSha, new Map(tree));
    pr.merged = true;
    pr.mergeCommitSha = mergeSha;
    pr.state = "closed";
    return mergeSha;
  }

  // ----- GitHubClient implementation -----

  getRepository(): GitHubRepository {
    return this.repository;
  }

  private async resolveTree(ref: string): Promise<Tree | undefined> {
    return (
      this.commits.get(ref) ?? this.commits.get(this.branchHeads.get(ref) ?? "")
    );
  }

  async getBranchHead(branch: string): Promise<string | null> {
    if (this.error) throw this.error;
    return this.branchHeads.get(branch) ?? null;
  }

  async createCommitOnBranch(
    input: GitHubCommitInput,
  ): Promise<GitHubCommitResult> {
    if (this.error) throw this.error;
    this.assertWriteAllowed();
    this.mutations.push(`commit:${input.branch}`);

    const currentHead = this.branchHeads.get(input.branch) ?? null;
    let baseTree: Tree;

    if (currentHead === null) {
      const baseTreeFromExpected = this.commits.get(input.expectedHeadOid);
      if (!baseTreeFromExpected) {
        throw new GitHubError("Stale base commit", {
          status: 409,
          code: "stale",
        });
      }
      baseTree = new Map(baseTreeFromExpected);
    } else {
      if (currentHead !== input.expectedHeadOid) {
        throw new GitHubError("Stale head OID", {
          status: 409,
          code: "stale",
        });
      }
      baseTree = new Map(this.commits.get(currentHead) ?? []);
    }

    const tree = new Map(baseTree);
    for (const addition of input.additions) {
      const binary = atob(addition.contentsBase64);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
      }
      tree.set(addition.path, bytes);
    }
    for (const deletion of input.deletions) {
      tree.delete(deletion);
    }

    const commitSha = this.nextSha();
    this.commits.set(commitSha, tree);
    this.branchHeads.set(input.branch, commitSha);

    return {
      commitSha,
      headSha: commitSha,
      url: `https://github.com/sotiak/blog/commit/${commitSha}`,
    };
  }

  async createPullRequest(
    input: GitHubPullRequestInput,
  ): Promise<GitHubPullRequestResult> {
    if (this.error) throw this.error;
    this.assertWriteAllowed();
    this.mutations.push("create_pr");

    this.prCounter += 1;
    const number = this.prCounter;
    const record: PullRequestState = {
      number,
      url: `https://github.com/sotiak/blog/pull/${number}`,
      state: "open",
      isDraft: input.draft,
      merged: false,
      mergeCommitSha: null,
      headSha: this.branchHeads.get(input.head) ?? null,
      title: input.title,
      body: input.body,
      head: input.head,
      base: input.base,
    };
    this.pullRequests.set(number, record);

    return {
      number,
      url: record.url,
      headSha: record.headSha ?? "",
      isDraft: record.isDraft,
    };
  }

  async updatePullRequest(
    input: GitHubUpdatePullRequestInput,
  ): Promise<GitHubPullRequestResult> {
    if (this.error) throw this.error;
    this.assertWriteAllowed();
    this.mutations.push("update_pr");
    const pr = this.pullRequests.get(input.number);
    if (!pr) throw new GitHubError("PR not found", { status: 404 });
    if (input.title !== undefined) pr.title = input.title;
    if (input.body !== undefined) pr.body = input.body;

    return {
      number: pr.number,
      url: pr.url,
      headSha: pr.headSha ?? "",
      isDraft: pr.isDraft,
    };
  }

  async markPullRequestReadyForReview(
    pullRequestNumber: number,
  ): Promise<GitHubPullRequestState> {
    if (this.error) throw this.error;
    this.assertWriteAllowed();
    this.mutations.push("mark_ready");
    const pr = this.pullRequests.get(pullRequestNumber);
    if (!pr) throw new GitHubError("PR not found", { status: 404 });
    pr.isDraft = false;
    return {
      ...toSnapshot(pr),
      autoMergeEnabled: this.autoMerge.has(pr.number),
    };
  }

  async enableAutoMerge(input: {
    pullRequestNumber: number;
    expectedHeadSha: string;
    mergeMethod: "SQUASH";
  }): Promise<void> {
    if (this.error) throw this.error;
    this.assertWriteAllowed();
    this.mutations.push("enable_auto_merge");
    const pr = this.pullRequests.get(input.pullRequestNumber);
    if (!pr) throw new GitHubError("PR not found", { status: 404 });
    if (pr.headSha !== input.expectedHeadSha) {
      throw new GitHubError("Head SHA does not match the approved snapshot", {
        code: "head_mismatch",
      });
    }
    this.autoMerge.add(pr.number);
  }

  async disableAutoMerge(pullRequestNumber: number): Promise<void> {
    if (this.error) throw this.error;
    this.assertWriteAllowed();
    this.mutations.push("disable_auto_merge");
    this.autoMerge.delete(pullRequestNumber);
  }

  async getPullRequest(
    pullRequestNumber: number,
  ): Promise<GitHubPullRequestState> {
    if (this.error) throw this.error;
    const pr = this.pullRequests.get(pullRequestNumber);
    if (!pr) throw new GitHubError("PR not found", { status: 404 });
    return {
      ...toSnapshot(pr),
      autoMergeEnabled: this.autoMerge.has(pr.number),
    };
  }

  async getCheckRuns(ref: string): Promise<GitHubCheckRun[]> {
    if (this.error) throw this.error;
    return this.checkRuns.get(ref) ?? [];
  }

  async listDirectory(
    path: string,
    ref?: string,
  ): Promise<GitHubDirectoryEntry[]> {
    if (this.error) throw this.error;
    const tree = await this.resolveTree(ref ?? "master");
    if (!tree) return [];

    const prefix = path.endsWith("/") ? path : `${path}/`;
    const entries = new Map<string, GitHubDirectoryEntry>();

    for (const [filePath, bytes] of tree) {
      if (!filePath.startsWith(prefix)) continue;
      const rest = filePath.slice(prefix.length);
      const [first, ...remaining] = rest.split("/");
      if (!first) continue;

      if (remaining.length > 0) {
        entries.set(first, {
          name: first,
          path: `${path}/${first}`,
          type: "dir",
          sha: "",
        });
      } else {
        entries.set(first, {
          name: first,
          path: filePath,
          type: "file",
          sha: await gitBlobSha(bytes),
        });
      }
    }

    return [...entries.values()].sort((left, right) =>
      left.name.localeCompare(right.name),
    );
  }

  async getFile(
    path: string,
    ref?: string,
  ): Promise<GitHubRepositoryFile | null> {
    if (this.error) throw this.error;
    const tree = await this.resolveTree(ref ?? "master");
    const bytes = tree?.get(path);
    if (!bytes) return null;

    return {
      path,
      sha: await gitBlobSha(bytes),
      contentBase64: encodeBase64(bytes),
    };
  }
}
