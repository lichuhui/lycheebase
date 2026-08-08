import { clsx } from "clsx";
import {
  Activity,
  BarChart3,
  Bell,
  BookMarked,
  Boxes,
  Building2,
  CalendarClock,
  Code2,
  Cog,
  Database,
  Download,
  FileText,
  GitBranch,
  KeyRound,
  Languages,
  LayoutDashboard,
  Lock,
  LogOut,
  Mail,
  Monitor,
  Moon,
  Server,
  Settings,
  ShieldCheck,
  Sun,
  Table2,
  User,
  UserCog,
  Users,
  Webhook,
  Workflow,
  Zap,
} from "lucide-react";
// @ts-nocheck
// Shadcn-style UI kit (self-implemented — no Radix; Mountaineer's dev SSR
// bundler cannot inline Radix/TanStack deps). Tailwind tokens from globals.css.
import { useEffect, useRef, useState } from "react";
import { twMerge } from "tailwind-merge";
import { useI18n } from "../lib/i18n";
import { useTheme } from "../lib/theme";

export function cn(...inputs: (string | false | null | undefined)[]) {
  return twMerge(clsx(inputs));
}

// ---------------------------------------------------------------------------
// Button
// ---------------------------------------------------------------------------
const buttonVariants: Record<string, string> = {
  default: "bg-primary text-primary-foreground hover:bg-primary/90",
  secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/80",
  outline: "border border-input bg-background hover:bg-accent hover:text-accent-foreground",
  ghost: "hover:bg-accent hover:text-accent-foreground",
  destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
  link: "text-primary underline-offset-4 hover:underline",
};

export function Button({
  variant = "default",
  size = "md",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string; size?: string }) {
  const sizes: Record<string, string> = {
    sm: "h-8 px-3 text-xs",
    md: "h-9 px-4 text-sm",
    lg: "h-10 px-6 text-sm",
    icon: "h-9 w-9",
  };
  return (
    <button
      className={cn(
        "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
        buttonVariants[variant] ?? buttonVariants.default,
        sizes[size] ?? sizes.md,
        className,
      )}
      {...props}
    />
  );
}

// ---------------------------------------------------------------------------
// Card
// ---------------------------------------------------------------------------
export function Card({
  title,
  children,
  className,
}: { title?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-lg border bg-card text-card-foreground shadow-sm", className)}>
      {title ? (
        <div className="flex items-center justify-between border-b px-5 py-3">
          <h3 className="text-sm font-medium">{title}</h3>
        </div>
      ) : null}
      <div className="p-5">{children}</div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Badge
// ---------------------------------------------------------------------------
export function Badge({
  kind = "info",
  children,
}: { kind?: "ok" | "warn" | "info"; children: React.ReactNode }) {
  const styles: Record<string, string> = {
    ok: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30",
    warn: "bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30",
    info: "bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-500/30",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium",
        styles[kind],
      )}
    >
      {children}
    </span>
  );
}

// ---------------------------------------------------------------------------
// Input / Label
// ---------------------------------------------------------------------------
export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
      )}
      {...props}
    />
  );
}

export function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium">
      {children}
    </label>
  );
}

// ---------------------------------------------------------------------------
// Dropdown (self-implemented)
// ---------------------------------------------------------------------------
export function Dropdown({
  trigger,
  items,
  align = "right",
}: {
  trigger: React.ReactNode;
  items: Array<{
    label: React.ReactNode;
    onClick?: () => void;
    active?: boolean;
    icon?: React.ReactNode;
  }>;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen((o) => !o);
          }
        }}
        className="cursor-pointer border-0 bg-transparent p-0"
      >
        {trigger}
      </button>
      {open ? (
        <div
          className={cn(
            "absolute z-50 mt-1 min-w-[8rem] overflow-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md",
            align === "right" ? "right-0" : "left-0",
          )}
        >
          {items.map((item, i) => (
            <button
              key={i}
              className={cn(
                "flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-accent hover:text-accent-foreground",
                item.active && "bg-accent text-accent-foreground",
              )}
              onClick={() => {
                setOpen(false);
                item.onClick?.();
              }}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sidebar: categorized navigation (shadcn-admin style)
// ---------------------------------------------------------------------------
type NavItem = {
  href: string;
  labelKey: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
};

const NAV_GROUPS: Array<{ labelKey: string; items: NavItem[] }> = [
  {
    labelKey: "navOverview",
    items: [
      { href: "/dashboard", labelKey: "dashboard", icon: LayoutDashboard },
      { href: "/analytics", labelKey: "analytics", icon: BarChart3 },
      { href: "/notifications", labelKey: "notifications", icon: Bell },
    ],
  },
  {
    labelKey: "navData",
    items: [
      { href: "/collections", labelKey: "collections", icon: Database },
      { href: "/builder", labelKey: "builder", icon: Boxes },
      { href: "/records", labelKey: "records", icon: Table2 },
      { href: "/migrations", labelKey: "migrations", icon: GitBranch },
      { href: "/data_export", labelKey: "dataExport", icon: Download },
    ],
  },
  {
    labelKey: "navAccess",
    items: [
      { href: "/users", labelKey: "users", icon: Users },
      { href: "/roles", labelKey: "roles", icon: KeyRound },
      { href: "/permissions", labelKey: "permissions", icon: ShieldCheck },
      { href: "/groups", labelKey: "groups", icon: UserCog },
      { href: "/security", labelKey: "security", icon: Lock },
      { href: "/audit", labelKey: "audit", icon: FileText },
    ],
  },
  {
    labelKey: "navAutomation",
    items: [
      { href: "/workflows", labelKey: "workflows", icon: Workflow },
      { href: "/hooks", labelKey: "hooks", icon: Zap },
      { href: "/custom_endpoints", labelKey: "customEndpoints", icon: Webhook },
      { href: "/webhooks", labelKey: "webhooks", icon: Webhook },
      { href: "/scheduled_tasks", labelKey: "scheduledTasks", icon: CalendarClock },
    ],
  },
  {
    labelKey: "navSystem",
    items: [
      { href: "/macros", labelKey: "macros", icon: Code2 },
      { href: "/api_keys", labelKey: "apiKeys", icon: KeyRound },
      { href: "/email_templates", labelKey: "emailTemplates", icon: Mail },
      { href: "/workers", labelKey: "workers", icon: Server },
      { href: "/configuration", labelKey: "configuration", icon: Settings },
    ],
  },
  {
    labelKey: "navAccount",
    items: [
      { href: "/accounts", labelKey: "accounts", icon: Building2 },
      { href: "/profile", labelKey: "profile", icon: User },
      { href: "/api_docs", labelKey: "apiDocs", icon: BookMarked },
    ],
  },
];

function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const { t } = useI18n();
  const items = [
    {
      label: t("light"),
      icon: <Sun size={14} />,
      active: theme === "light",
      onClick: () => setTheme("light"),
    },
    {
      label: t("dark"),
      icon: <Moon size={14} />,
      active: theme === "dark",
      onClick: () => setTheme("dark"),
    },
    {
      label: t("system"),
      icon: <Monitor size={14} />,
      active: theme === "system",
      onClick: () => setTheme("system"),
    },
  ];
  return (
    <Dropdown
      align="right"
      trigger={
        <Button variant="ghost" size="icon" className="text-muted-foreground" title={t("theme")}>
          {theme === "dark" ? (
            <Moon size={16} />
          ) : theme === "light" ? (
            <Sun size={16} />
          ) : (
            <Monitor size={16} />
          )}
        </Button>
      }
      items={items}
    />
  );
}

function LanguageToggle() {
  const { locale, setLocale, t } = useI18n();
  return (
    <Dropdown
      align="right"
      trigger={
        <Button variant="ghost" size="icon" className="text-muted-foreground" title={t("language")}>
          <Languages size={16} />
        </Button>
      }
      items={[
        { label: "English", active: locale === "en", onClick: () => setLocale("en") },
        { label: "中文", active: locale === "zh", onClick: () => setLocale("zh") },
      ]}
    />
  );
}

export function Sidebar({ active }: { active: string }) {
  const { t } = useI18n();
  return (
    <aside className="flex h-full w-60 flex-col border-r bg-card">
      <div className="flex h-14 items-center gap-2 border-b px-5">
        <div className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground text-sm font-bold">
          L
        </div>
        <span className="font-semibold">{t("appName")}</span>
      </div>
      <nav className="flex-1 overflow-y-auto px-3 py-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.labelKey} className="mb-5">
            <p className="mb-1.5 px-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {t(group.labelKey)}
            </p>
            {group.items.map((item) => {
              const Icon = item.icon;
              return (
                <a
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "mb-0.5 flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm transition-colors",
                    active === item.href
                      ? "bg-accent font-medium text-accent-foreground"
                      : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                  )}
                >
                  <Icon size={15} className="shrink-0" />
                  {t(item.labelKey)}
                </a>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="border-t p-3">
        <div className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground">
          <LogOut size={15} />
          {t("signOut")}
        </div>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// ConsoleShell: sidebar + header + content (shadcn-admin style)
// ---------------------------------------------------------------------------
export function ConsoleShell({
  active,
  title,
  children,
}: { active: string; title?: string; children: React.ReactNode }) {
  const { t } = useI18n();
  const pageTitle = title ?? active.split("/").pop()?.replace(/_/g, " ") ?? "";
  return (
    <div className="flex h-screen w-full overflow-hidden bg-background text-foreground">
      <Sidebar active={active} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between border-b bg-card px-5">
          <h1 className="text-sm font-medium capitalize">{t(pageTitle) || pageTitle}</h1>
          <div className="flex items-center gap-1">
            <ThemeToggle />
            <LanguageToggle />
          </div>
        </header>
        <main className="flex-1 overflow-y-auto p-5">{children}</main>
      </div>
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  if (!message) return null;
  return (
    <div className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-2 text-sm text-destructive">
      {message}
    </div>
  );
}
