import { ApiClientError } from "../api";

/**
 * Japanese user-facing messages for API failures.
 *
 * Server error messages are already Japanese for user-visible publication
 * cases; generic transport failures get a stable local message instead of
 * leaking a bare browser error to the UI.
 */
export const describeApiError = (error: unknown): string => {
  if (error instanceof ApiClientError) {
    switch (error.code) {
      case "network_error":
        return "サーバーに接続できません。ネットワークを確認してください。";
      case "unauthorized":
        return "認証が必要です。ページを再読み込みしてください。";
      case "forbidden":
        return "この操作は許可されていません。";
      case "not_found":
        return "対象のデータが見つかりませんでした。";
      case "offline_required_online":
        return "この操作はオンラインでのみ実行できます。";
      case "rate_limited":
        return "GitHub のレート制限に達しました。しばらく待ってから再試行してください。";
      case "payload_too_large":
        return "データが大きすぎます。";
      case "unsupported_media_type":
        return "対応していないファイル形式です。";
      default:
        return error.message.length > 0
          ? error.message
          : "サーバーでエラーが発生しました。";
    }
  }

  if (error instanceof Error && error.message.length > 0) {
    return error.message;
  }

  return "不明なエラーが発生しました。";
};
