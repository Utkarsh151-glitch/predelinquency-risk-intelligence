import { useState } from "react";

/** index.html sets the first theme before anything is drawn, so the page never flashes. */
export function ThemeToggle() {
  const [theme, setTheme] = useState(() => document.documentElement.dataset.theme);
  const next = theme === "dark" ? "light" : "dark";
  const change = () => {
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("theme", next);
    } catch {
      // Storage can be blocked. The theme then lasts until the page is closed.
    }
    setTheme(next);
  };
  return (
    <button type="button" className="button" onClick={change}>
      {next === "dark" ? "Dark" : "Light"} theme
    </button>
  );
}
