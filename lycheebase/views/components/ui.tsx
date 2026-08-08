import { clsx } from "clsx";
import {
  BarChart3,
  Bell,
  BookMarked,
  Boxes,
  Building2,
  CalendarClock,
  Check,
  ChevronsUpDown,
  CircleUserRound,
  Code2,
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
  PanelLeftClose,
  PanelLeftOpen,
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
// daisyUI 5 component kit (Tailwind 4 + daisyUI classes — pure CSS, no JS
// runtime, SSR-safe). Interactions (theme/sidebar/tenant) driven by
// lib/interactions.js native handlers or native HTML (details/drawer).
import { useEffect, useState } from "react";
import { twMerge } from "tailwind-merge";
import { useI18n } from "../lib/i18n";

export function cn(...inputs: (string | false | null | undefined)[]) {
  return twMerge(clsx(inputs));
}

// ---------------------------------------------------------------------------
// Button
// ---------------------------------------------------------------------------
export function Button({
  variant = "neutral",
  size = "md",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "neutral" | "primary" | "secondary" | "accent" | "ghost" | "outline" | "error";
  size?: "xs" | "sm" | "md" | "lg";
}) {
  const variants: Record<string, string> = {
    neutral: "btn-neutral",
    primary: "btn-primary",
    secondary: "btn-secondary",
    accent: "btn-accent",
    ghost: "btn-ghost",
    outline: "btn-outline",
    error: "btn-error",
  };
  const sizes: Record<string, string> = { xs: "btn-xs", sm: "btn-sm", md: "btn-md", lg: "btn-lg" };
  return <button className={cn("btn", variants[variant], sizes[size], className)} {...props} />;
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
    <div className={cn("card border border-base-300 bg-base-100", className)}>
      {title ? (
        <div className="flex items-center justify-between border-b border-base-200 px-5 py-3">
          <h3 className="card-title text-sm">{title}</h3>
        </div>
      ) : null}
      <div className="card-body">{children}</div>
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
    ok: "badge-success",
    warn: "badge-warning",
    info: "badge-info",
  };
  return <span className={cn("badge badge-sm", styles[kind])}>{children}</span>;
}

// ---------------------------------------------------------------------------
// Input / Label
// ---------------------------------------------------------------------------
export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cn("input w-full", props.className)} {...props} />;
}

export function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium">
      {children}
    </label>
  );
}

// ---------------------------------------------------------------------------
// Dropdown (daisyUI details-based — native open/close, no JS)
// ---------------------------------------------------------------------------
export function Dropdown({
  trigger,
  items,
  align = "right",
  summaryClassName,
}: {
  trigger: React.ReactNode;
  items: Array<{
    label: React.ReactNode;
    active?: boolean;
    icon?: React.ReactNode;
    href?: string;
    action?: string;
    value?: string;
  }>;
  align?: "left" | "right";
  summaryClassName?: string;
}) {
  const actionAttr = (item: (typeof items)[number]) => {
    if (item.action === "signout") return { "data-signout": "" };
    if (item.action === "switch") return { "data-switch-account": item.value };
    if (item.action === "lang") return { "data-lang": item.value };
    return {};
  };
  return (
    <details className={cn("dropdown", align === "right" ? "dropdown-end" : "dropdown-start")}>
      <summary className={summaryClassName ?? "btn btn-ghost btn-sm cursor-pointer list-none"}>
        {trigger}
      </summary>
      <ul className="menu dropdown-content z-50 w-56 rounded-box border border-base-300 bg-base-100 p-1 shadow-lg">
        {items.map((item, i) =>
          item.href ? (
            <li key={i}>
              <a href={item.href} className={cn(item.active && "menu-active")}>
                {item.icon}
                {item.label}
              </a>
            </li>
          ) : (
            <li key={i}>
              <button
                type="button"
                className={cn(item.active && "menu-active")}
                {...actionAttr(item)}
              >
                {item.icon}
                {item.label}
              </button>
            </li>
          ),
        )}
      </ul>
    </details>
  );
}

// ---------------------------------------------------------------------------
// Sidebar navigation data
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

// ---------------------------------------------------------------------------
// Theme / language toggles
// ---------------------------------------------------------------------------
function ThemeToggle() {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="btn btn-ghost btn-sm text-base-content/70"
      title={t("theme")}
      data-theme-toggle
    >
      <Sun size={16} data-theme-icon="light" />
      <Moon size={16} data-theme-icon="dark" style={{ display: "none" }} />
      <Monitor size={16} data-theme-icon="system" style={{ display: "none" }} />
    </button>
  );
}

function LanguageToggle() {
  const { locale, t } = useI18n();
  return (
    <Dropdown
      summaryClassName="cursor-pointer list-none rounded-md p-2 text-base-content/70 hover:bg-base-200"
      trigger={<Languages size={16} />}
      items={[
        { label: "English", active: locale === "en", action: "lang", value: "en" },
        { label: "中文", active: locale === "zh", action: "lang", value: "zh" },
      ]}
    />
  );
}

// ---------------------------------------------------------------------------
// Workspace switcher (tenant) + user nav — static placeholders; the native
// script (lib/interactions.js) fills account name / email / switch items
// since React never hydrates under Mountaineer SSR.
// ---------------------------------------------------------------------------
function WorkspaceSwitcher({ collapsed }: { collapsed: boolean }) {
  const { t } = useI18n();
  return (
    <details className={cn("dropdown dropdown-start w-full", collapsed && "flex justify-center")}>
      <summary className="cursor-pointer list-none rounded-md px-1 py-1 hover:bg-base-200">
        <span className="flex w-full items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary text-sm font-bold text-primary-content">
            L
          </span>
          {!collapsed ? (
            <>
              <span
                className="min-w-0 flex-1 truncate text-left text-sm font-semibold"
                data-account-name
              >
                {t("appName")}
              </span>
              <ChevronsUpDown size={14} className="shrink-0 opacity-60" />
            </>
          ) : null}
        </span>
      </summary>
      <ul
        className="menu dropdown-content z-50 w-56 rounded-box border border-base-300 bg-base-100 p-1 shadow-lg"
        data-account-menu
      >
        <li>
          <span className="opacity-60">{t("settings")}</span>
        </li>
      </ul>
    </details>
  );
}

function UserNav({ collapsed }: { collapsed: boolean }) {
  const { t } = useI18n();
  return (
    <Dropdown
      summaryClassName="cursor-pointer list-none w-full rounded-md px-2 py-1.5 hover:bg-base-200"
      trigger={
        <span className="flex w-full items-center gap-2">
          <CircleUserRound size={20} className="shrink-0 text-base-content/60" />
          {!collapsed ? (
            <span
              className="min-w-0 flex-1 truncate text-left text-sm text-base-content/70"
              data-user-email
            >
              {t("signOut")}
            </span>
          ) : null}
        </span>
      }
      items={[
        { label: t("profile"), icon: <User size={14} />, href: "/profile" },
        { label: t("settings"), icon: <Settings size={14} />, href: "/configuration" },
        { label: t("signOut"), icon: <LogOut size={14} />, action: "signout" },
      ]}
    />
  );
}

// ---------------------------------------------------------------------------
// Sidebar + ConsoleShell
// ---------------------------------------------------------------------------
export function Sidebar({ active }: { active: string }) {
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem("lb_sidebar") === "collapsed";
  });

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem("lb_sidebar", collapsed ? "collapsed" : "expanded");
    }
  }, [collapsed]);

  return (
    <aside
      className={cn(
        "flex h-full flex-col border-r border-base-300 bg-base-100 transition-[width] duration-200",
        collapsed ? "w-16" : "w-60",
      )}
      data-sidebar
    >
      <div
        className={cn(
          "flex h-14 items-center border-b border-base-200",
          collapsed ? "justify-center" : "px-2",
        )}
      >
        <div className="w-full">
          <WorkspaceSwitcher collapsed={collapsed} />
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto p-2">
        <ul className="menu menu-sm w-full gap-0.5">
          {NAV_GROUPS.map((group) => (
            <li key={group.labelKey}>
              {!collapsed ? (
                <p className="menu-title mt-3 text-xs uppercase tracking-wide opacity-50">
                  {t(group.labelKey)}
                </p>
              ) : null}
              <ul>
                {group.items.map((item) => {
                  const Icon = item.icon;
                  return (
                    <li key={item.href}>
                      <a
                        href={item.href}
                        title={!collapsed ? undefined : t(item.labelKey)}
                        className={cn(
                          "gap-2.5",
                          collapsed && "justify-center px-2",
                          active === item.href && "menu-active",
                        )}
                      >
                        <Icon size={15} className="shrink-0" />
                        {!collapsed ? t(item.labelKey) : null}
                      </a>
                    </li>
                  );
                })}
              </ul>
            </li>
          ))}
        </ul>
      </nav>

      <div className="border-t border-base-200 p-2">
        <UserNav collapsed={collapsed} />
      </div>
    </aside>
  );
}

export function ConsoleShell({
  active,
  title,
  children,
}: { active: string; title?: string; children: React.ReactNode }) {
  const { t } = useI18n();
  const pageTitle = title ?? active.split("/").pop()?.replace(/_/g, " ") ?? "";
  return (
    <div className="flex h-screen w-full overflow-hidden bg-base-100 text-base-content">
      <Sidebar active={active} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="navbar h-14 border-b border-base-200 bg-base-100 px-5">
          <button
            type="button"
            data-sidebar-toggle
            onClick={() => {
              const aside = document.querySelector("aside[data-sidebar]");
              if (aside) aside.classList.toggle("w-16");
              if (aside) aside.classList.toggle("w-60");
            }}
            className="btn btn-ghost btn-sm btn-square text-base-content/60 mr-3"
            title={t("navOverview")}
          >
            <PanelLeftClose size={16} />
          </button>
          <h1 className="text-sm font-medium capitalize">{t(pageTitle) || pageTitle}</h1>
          <div className="ml-auto flex items-center gap-1">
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
    <div className="mb-4 rounded-box border border-error/40 bg-error/10 px-4 py-2 text-sm text-error">
      {message}
    </div>
  );
}
