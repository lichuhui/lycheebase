// @ts-nocheck
// Theme: dark / light / system via CSS class + localStorage + matchMedia.
import { createContext, useContext, useEffect, useState } from "react";

export type ThemeMode = "dark" | "light" | "system";

const ThemeContext = createContext<{ theme: ThemeMode; setTheme: (t: ThemeMode) => void }>({
  theme: "system",
  setTheme: () => {},
});

function resolve(theme: ThemeMode): "dark" | "light" {
  if (theme === "system") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return theme;
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    if (typeof window === "undefined") return "system"; // SSR
    const saved = window.localStorage.getItem("lb_theme");
    return saved === "dark" || saved === "light" || saved === "system" ? saved : "system";
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem("lb_theme", theme);
    document.documentElement.classList.toggle("dark", resolve(theme) === "dark");
  }, [theme]);

  // Follow OS changes while in system mode.
  useEffect(() => {
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const handler = () => document.documentElement.classList.toggle("dark", mq.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, [theme]);

  return (
    <ThemeContext.Provider value={{ theme, setTheme: setThemeState }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
