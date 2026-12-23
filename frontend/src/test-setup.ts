import { configure } from "@testing-library/react";

/** Pages load on demand. The first load of a fresh copy can take longer than the usual second. */
configure({ asyncUtilTimeout: 10_000 });

/** jsdom has no layout. Charts need a width to draw, so every element reports one. */
if (typeof window !== "undefined") {
  window.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  window.matchMedia = () => ({ matches: true }) as MediaQueryList;
  Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 800 });
}
