import { Component, type ReactNode } from "react";

/** Catches a page that fails to download or to draw, so the menu and footer keep working. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="message" role="alert">
        <h1>This page couldn’t be shown</h1>
        <p>Part of it failed to load. Reload the page, or pick another one from the menu.</p>
      </div>
    );
  }
}
