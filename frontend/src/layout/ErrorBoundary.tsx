import { Component, type ReactNode } from "react";
import { SiteDataError } from "../data/load";

/** Catches a page that fails to download or to draw, so the menu and footer keep working. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  render() {
    const { error } = this.state as { error: unknown };
    if (error === null) return this.props.children;
    return (
      <div className="message" role="alert">
        <h1>This page couldn’t be shown</h1>
        <p>{error instanceof SiteDataError ? error.message : "Part of it failed to load."} Reload the page, or pick another one from the menu.</p>
      </div>
    );
  }
}
