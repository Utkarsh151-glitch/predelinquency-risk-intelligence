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
