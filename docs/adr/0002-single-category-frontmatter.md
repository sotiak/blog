# 0002: frontmatter のカテゴリを配列から単一値へ移行する

- Status: Accepted
- Date: 2026-12-14
- Supersedes: none
- Related: 0001 (Octokit アダプタ)

## Context

投稿の frontmatter は `categories: string[]` として複数カテゴリを表現していた。
しかし実際の運用では各投稿は必ず 1 カテゴリしか持たず、リポジトリ内の全投稿
（25 件）を調査しても常に単一値だった。

- `tech`: 17 件
- `journal`: 8 件
- 複数カテゴリを持つ投稿: 0 件

（投稿 25 件に加えて、テンプレート `content/posts/_template.md` は `journal`）

配列モデルは次のコストを生んでいた。

1. URL が `categories: string[]` であることを前提にした重複チェック・空配列
   チェックが schema、Studio のフォーム、API contract の各所に分散していた。
2. Studio のカテゴリピッカーは実質単一選択（`PropertyZone` が
   `categories[0]` を表示し、選択時に `[value]` へ置き換える）なのに、
   データモデルとフォーム検証だけが配列のままだった。
3. カテゴリ件数の集計（Web の `/categories` と Studio の taxonomy 候補）が
   「1 投稿 = 1 カテゴリ」を暗黙の前提にしていた。

カテゴリは今後も 1 投稿 1 カテゴリというプロダクト決定がなされたため、
モデルをデータの実態に合わせる。

## Decision

frontmatter のカテゴリを単一の必須フィールド `category: string` に変更する。
これは一方向のモデル変更であり、後方互換は提供しない。

- `@blog/content` の `postSchema` / `serializedFrontmatterSchema` は
  `category: taxonomyIdSchema`（必須・単一）を持つ。
- `categoriesSchema` と `categories` 配列は削除する。旧形式
  `categories: [x]` を含む frontmatter はスキーマ検証で明示的に失敗する
  （黙って 1 つに潰すことはしない）。
- カテゴリ件数は `countCategories()`（`@blog/content` の taxonomy）に集約し、
  Web と Studio で同じ数え方を使う。
- 検索・フィルタ用の `data-categories` 属性（Web の `/` のタブ）は
  e2e が見る DOM 契約として維持し、値だけを単一カテゴリにする。
- Studio の API contract から旧 `tags` フィールドの除去処理も削除し、
  content の schema を直接使う。

### データ移行

このリポジトリは個人プロジェクトであり、旧形式データの読み取り互換は
不要と判断した。移行は次の 3 点のみ。

1. **リポジトリ内の投稿**: `content/posts/*/index.md` 全 25 件
   （17 tech / 8 journal）と `content/posts/_template.md` の frontmatter を
   `categories: [x]` → `category: x` に書き換える。本文は変更しない。
   新規投稿の生成（`scripts/new.ts` → `renderPostTemplate`）はテンプレートを
   通るため自動的に新形式になる。published content はこのリポジトリ内の
   コミットで移行が完結する。
2. **ローカルの IndexedDB / D1 の状態**: 移行処理は実装しない。開発者の
   ローカル状態は operator が `pnpm dev:studio:reset`（`/studio-reset`）で
   リセットする前提とし、旧形式の draft はそのままでは読めない。
3. **API の作成リクエスト**: `category` のみを受理する。旧 `categories` は
   `createDraftRequestSchema` に存在しない（未知キーは無視され、既定値
   `tech` が使われる）。

## Consequences

- モデル・フォーム・API・集計が「1 投稿 1 カテゴリ」で一致し、
  重複チェックや空配列の分岐が不要になった。
- リポジトリ内の published content はこの変更で完全に移行される。
- 旧形式のローカル draft を保持している開発者は、リセットが必要になる。
  ただし保存済みの published content は失われない。
- 将来また複数カテゴリが必要になった場合は、`category` を配列へ戻すのでは
  なく関連テーブル/フィールドを追加する（この ADR を supersede する）。

## Rejected alternatives

- **配列のまま維持する**: データ実態（全投稿が単一値）と乖離し、Studio の
  単一選択 UI と schema の不整合が残る。バリデーションと集計の分岐も
  残り続けるため却下。
- **`categories: [x]` のままで「1 要素必須」を強制する**: 表現が実態より
  広く、URL 生成・表示・フォームのすべてで `[0]` アクセスが残るため却下。
- **旧形式データの読み取り互換（preprocess / Dexie upgrade）を実装する**:
  個人プロジェクトでローカル状態は operator がリセットできるため、
  コードとテストの複雑さに見合わない。却下。
