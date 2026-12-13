import { Component, type ErrorInfo, type ReactNode } from "react";
import { Card } from "./ui";
import { Button } from "./ui/button";

/** Last-resort error boundary (kept as a class: React requirement). */
type ErrorBoundaryProps = {
  children: ReactNode;
};

type ErrorBoundaryState = {
  error: Error | null;
};

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Studio rendering error", error, info.componentStack);
  }

  override render(): ReactNode {
    if (this.state.error) {
      return (
        <main className="flex min-h-dvh items-center justify-center p-6">
          <Card className="w-full max-w-md">
            <Card.Header>
              <Card.Title>画面の表示に失敗しました</Card.Title>
              <Card.Description>
                下書きは端末に保存されています。ページを再読み込みしてください。
              </Card.Description>
            </Card.Header>
            <Card.Content>
              <p className="text-danger text-xs">{this.state.error.message}</p>
            </Card.Content>
            <Card.Footer>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => window.location.reload()}
              >
                再読み込み
              </Button>
            </Card.Footer>
          </Card>
        </main>
      );
    }

    return this.props.children;
  }
}
