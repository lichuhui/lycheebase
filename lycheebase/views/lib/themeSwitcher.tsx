// Theme switcher for standalone pages (login/signup — no console shell).
// Icon buttons (Sun/Moon/Monitor) instead of a 3-option dropdown; the
// choice writes the same lb_vben_config key as the shell, so it carries
// over after login. Sets data-theme on <html> AND drives the auth pages'
// palette via --auth-* CSS variables so switching is actually visible.
import { Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { useI18n } from "./i18n";

const CFG_KEY = "lb_vben_config";
type ThemeMode = "light" | "dark" | "system";

const MODES: { mode: ThemeMode; Icon: typeof Sun; label: string }[] = [
  { mode: "light", Icon: Sun, label: "light" },
  { mode: "dark", Icon: Moon, label: "dark" },
  { mode: "system", Icon: Monitor, label: "system" },
];

// [bg, card, border, text, sub, inputBg, inputBorder]
const PALETTES: Record<"light" | "dark", string[]> = {
  light: ["#f2f4f8", "#ffffff", "#e3e6ec", "#1f2328", "#6b7280", "#f9fafb", "#d1d5db"],
  dark: ["#0f1115", "#161a22", "#262c38", "#e6e8ee", "#8b93a3", "#10141b", "#303848"],
};

const VAR_NAMES = [
  "--auth-bg",
  "--auth-card",
  "--auth-border",
  "--auth-text",
  "--auth-sub",
  "--auth-input",
  "--auth-input-border",
];

function initialTheme(): ThemeMode {
  try {
    const c = JSON.parse(window.localStorage.getItem(CFG_KEY) || "{}");
    if (c.theme === "dark" || c.theme === "system") return c.theme;
  } catch (_) {}
  return "light";
}

function resolve(mode: ThemeMode): "light" | "dark" {
  return mode === "system"
    ? window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light"
    : mode;
}

function applyTheme(theme: ThemeMode) {
  const resolved = resolve(theme);
  const el = document.documentElement;
  el.setAttribute("data-theme", resolved);
  PALETTES[resolved].forEach((v, i) => el.style.setProperty(VAR_NAMES[i], v));
  try {
    const c = JSON.parse(window.localStorage.getItem(CFG_KEY) || "{}");
    c.theme = theme;
    window.localStorage.setItem(CFG_KEY, JSON.stringify(c));
  } catch (_) {}
}

export function ThemeSwitcher({ style }: { style?: React.CSSProperties }) {
  const { t } = useI18n();
  const [theme, setTheme] = useState<ThemeMode>(initialTheme);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const btnStyle = (active: boolean): React.CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    padding: "4px 7px",
    borderRadius: 6,
    border: active ? "1px solid #3b82f6" : "1px solid var(--auth-input-border, #303848)",
    background: active ? "rgba(59,130,246,.15)" : "var(--auth-input, #10141b)",
    color: active ? "var(--auth-text, #e6e8ee)" : "var(--auth-sub, #8b93a3)",
    cursor: "pointer",
    ...style,
  });

  return (
    <div style={{ display: "inline-flex", gap: 4 }} role="group" aria-label={t("theme")}>
      {MODES.map(({ mode, Icon, label }) => (
        <button
          key={mode}
          type="button"
          title={t(label)}
          aria-label={t(label)}
          style={btnStyle(theme === mode)}
          onClick={() => setTheme(mode)}
        >
          <Icon size={13} />
        </button>
      ))}
    </div>
  );
}
