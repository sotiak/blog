## blog.736b.moe

ブログです。

## 開発

```sh
pnpm install
pnpm dev:blog
```

検索は Pagefind のインデックスを使います。インデックスは `pnpm build:blog` の実行時に生成されるため、初回はビルドしてから `pnpm dev:blog` を起動してください。dev サーバーは直近のビルドで生成されたインデックスを配信します。コンテンツを変更した場合は再ビルドしてください。インデックスがないときは、検索ページに案内が表示されます。

## テスト

ユニットテストは対象モジュールの隣（`foo.ts` → `foo.test.ts`）、インテグレーションテストは対象機能の隣（`.integration.test.ts`）、E2E は各アプリの `e2e/` に置きます。

```sh
pnpm test
pnpm test:e2e
```
