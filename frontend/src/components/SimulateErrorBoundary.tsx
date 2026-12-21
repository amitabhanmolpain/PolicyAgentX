import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export default class SimulateErrorBoundary extends Component<Props, State> {
  state: State = {
    hasError: false,
    message: "",
  };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || "Unexpected rendering error",
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("SimulateErrorBoundary caught an error:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="rounded-md border border-destructive/30 bg-danger-subtle p-4">
          <p className="text-[11px] uppercase tracking-[0.08em] text-destructive font-semibold mb-1.5">
            Render Error Recovered
          </p>
          <p className="text-sm text-foreground mb-1">
            Part of the analysis view failed to render, but the application is still running.
          </p>
          <p className="text-xs font-mono text-muted-foreground">{this.state.message}</p>
        </div>
      );
    }

    return this.props.children;
  }
}
