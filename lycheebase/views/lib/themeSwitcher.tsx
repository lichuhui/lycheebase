// Theme switcher for standalone pages (login/signup — no console shell).
// Reads/writes the same lb_vben_config key as the shell, so the choice
// carries over after login; sets data-theme on <html> (daisyUI).
import { useEffect, useState } from "react";
import { useI18n } from "./i18n";

const CFG_KEY = "lb_vben_config";
type ThemeMode = "light" | "dark" | "system";

function initialTheme(): ThemeMode {
  try {
    const c = JSON.parse(window.localStorage.getItem(CFG_KEY) || "{}");
    if (c.theme === "dark" || c.theme === "system") return c.theme;
  } catch (_) {}
  return "light";
}

export function ThemeSwitcher({ style }: { style?: React.CSSProperties }) {
  const { t } = useI18n();
  const [theme, setTheme] = useState<ThemeMode>(initialTheme);

  useEffect(() => {
    const resolved =
      theme === "system"
        ? window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : theme;
    document.documentElement.setAttribute("data-theme", resolved);
    try {
      const c = JSON.parse(window.localStorage.getItem(CFG_KEY) || "{}");
      c.theme = theme;
      window.localStorage.setItem(CFG_KEY, JSON.stringify(c));
    } catch (_) {}
  }, [theme]);

  return (
    <select
      aria-label={t("theme")}
      value={theme}
      onChange={(e) => setTheme(e.target.value as ThemeMode)}
      style={style}
    >
      <option value="light">{t("light")}</option>
      <option value="dark">{t("dark")}</option>
      <option value="system">{t("system")}</option>
    </select>
  );
}
