# 0001: GitHub App クライアントを Octokit アダプタへ置き換える

- Status: Accepted
- Date: 2026-12-14
- Supersedes: `apps/studio/src/server/services/github/client.ts` 冒頭の
  「GitHub SDK を使わない」というコード内の判断記録
- Related: 0002 (frontmatter 単一カテゴリ)

## Context

Studio Worker の GitHub 連携は、これまで GitHub SDK を使わず `jose` で
RS256 の App JWT を署名し、installation access token を自前でキャッシュし、
REST/GraphQL の送受信・GraphQL 5 ドキュメント・check run のページング・
contents API の base64 展開と 1MB 超の raw 取得・値の narrowing・redaction を
`client.ts` 1,065 行で実装していた。当時の判断理由は「GitHub SDK の Node 依存を
Worker バンドルに持ち込まないこと」と「`fetch` を注入してテスト可能にすること」
だった。

この判断を見直した理由:

1. **前提が変わった**。Studio Worker は `nodejs_compat` が有効で、Octokit は
   universal をうたう（`@octokit/rest@22` / `@octokit/auth-app@8`）。
   `@octokit/auth-app` の JWT 署名は `globalThis.crypto.subtle` を使うため
   workerd で動き、実際に本リポジトリの integration tests（Workers ランタイム）
   と `cf build` が通ることを確認した。
2. **実装の大半が汎用プロトコル作業**だった。リポジトリ固有の policy は
   パス許可リスト・エラーコード対応・mark-ready/auto-merge の冪等処理・
   最小限の redaction だけであり、残りは Octokit が所有する領域。
3. **wire テスト 1,908 行 + fixtures 234 行**が、ヘッダ名・URL エンコード・
   ページ数といった SDK 内部の実装詳細をピンしていた。振る舞いのオラクルは
   `routes/publications.integration.test.ts` + `snapshots.integration.test.ts` +
   `middleware/security.integration.test.ts` で十分に担保できる。

## Decision

`GitHubClient` インターフェース（実装と integration 用 fake の 2 アダプタが
存在する本物の seam）は維持し、実装だけを Octokit 上の薄いアダプタへ置き換える。
`jose` 依存を削除し、`@octokit/auth-app` / `@octokit/graphql` / `@octokit/rest`
を追加する。

- 認証: `createAppAuth` を `authStrategy` として渡す。installation token は
  auth-app が isolate 内で mint・キャッシュする（長時間トークンは保存しない）。
- REST: `octokit.rest.*`（git refs, pulls, checks, contents）を使う。
- GraphQL: `octokit.graphql` にドキュメントと variables を渡す。
- fetch 注入: Octokit の `request: { fetch }` を維持し、単体テストは
  ネットワークなしで動く。App JWT の取得も同じ fetch を通る。
- API バージョンは従来どおり `2022-11-28` にピン留めする。
- 未使用だった `updatePullRequest` をインターフェース・実装・fake から削除する
  （production の呼び出しは無い）。

### 残したセキュリティ不変条件

1. **書き込みパスの許可リスト**: `createCommitOnBranch` の additions /
   deletions は `isPostContentPath`（`content/posts` 配下のみ）を通す。
   汎用の「ファイル書き込み」メソッドは存在しない。
2. **エラー/ステータス対応**: REST の 401/403/404/409/422/429/5xx、
   rate limit 判定（ヘッダとメッセージ）、retryable フラグ。GraphQL の
   `head_mismatch`(409) / `already_exists`(409) / `not_found`(404) /
   `auto_merge_not_allowed`(422) / `rate_limited`(429, retryable)。
3. **stale head の拒否**: commit は `expectedHeadOid` を、auto-merge は
   `expectedHeadOid` と事前の head SHA 照合を必須にする（不一致は 409
   `head_mismatch` で mutation を送らない）。
4. **mark-ready / auto-merge の冪等性**: 既に ready / enabled なら mutation を
   送らない。競合時の「already ready」「already enabled」「not enabled」
   エラーも成功扱いにする。
5. **秘密情報の redaction**: 秘密鍵 PEM・JWT・GitHub トークン形状をエラー
   メッセージから除去する。Octokit のリクエストログは debug レベルで
   Authorization ヘッダを出力するため logger を無効化する。
6. **読み取りの互換性**: 存在しないブランチは `null`、存在しないファイルは
   `null`、ファイルは `contentBase64` で返す。check runs は最大 5 ページ ×
   100 件で打ち切る。

### テストの担当

- 削除: wire テスト 7 本（auto-merge / commit / contents / errors /
  pull-requests / repository / token）と `testing/github-fixtures.ts`。
- 追加: `services/github/client.test.ts`。トークン漏洩なし・REST/GraphQL の
  エラーコード・stale head 拒否・auto-merge / mark-ready の冪等性・check run
  ページ上限・存在しないファイル/ブランチ・書き込みパス許可リストをピンする。
- 振る舞いのオラクル: `routes/publications.integration.test.ts`、
  `snapshots.integration.test.ts`、`middleware/security.integration.test.ts`
  は無変更で green を維持する。

## 検証 (2026-12-14)

- `pnpm --filter @blog/studio run typecheck`: pass
- `pnpm --filter @blog/studio run test:unit`: pass（adapter test を含む 313 件）
- `pnpm --filter @blog/studio run test:integration`: pass（Workers ランタイム、
  6 ファイル 27 件）
- `pnpm --filter @blog/studio run build`（`cf build`）: pass。
  Worker バンドル 893.90 kB / gzip 230.79 kB
- 行数: `client.ts` 1,065 → 693 行、wire テスト + fixtures 2,142 行 →
  adapter test 458 行

## 却下した代替案

- **手書きクライアントを維持する**: 汎用プロトコルコードと wire テストの
  維持コストが利点を上回る。Node 依存回避という当初の理由は `nodejs_compat`
  有効化と Octokit の universal 化で失効した。ただし workerd 非互換・bundle
  失敗が判明した場合はこの決定を再検討する（今回は検証済み）。
- **グローバル `fetch` に依存する**: 単体テストがネットワークに依存するため、
  従来どおり注入可能性を維持する。
- **`@octokit/core` のみを使う**: REST エンドポイントメソッドと App 認証を
  自前で配線することになり、SDK に委譲する目的に反する。

## Consequences

- 依存が `jose` から Octokit 3 パッケージへ変わる。Worker バンドルは増える
  （検証時 gzip 232 kB）が、Workers のサイズ上限内。
- Octokit がヘッダ・メディアタイプ・ページング・base64 を所有するため、
  GitHub API の細部への追従は依存更新で済む。
- 401 応答時、auth-app は installation token の複製遅延を考慮して最大約 5 秒
  リトライする（従来は即時失敗）。SDK の挙動として受け入れる。
- パス許可・エラー対応・冪等処理・redaction は引き続き 1 モジュールに集中し、
  インターフェースと fake は不変のため publication 側の変更は不要。
