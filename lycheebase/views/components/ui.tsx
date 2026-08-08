import { clsx } from "clsx";
import {
  BarChart3,
  Bell,
  BookMarked,
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronUp,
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
  Maximize2,
  Menu,
  Monitor,
  Moon,
  Palette,
  PanelLeftClose,
  Search,
  Server,
  Settings,
  Settings2,
  ShieldCheck,
  Sun,
  Table2,
  User,
  UserCog,
  Users,
  Webhook,
  Workflow,
  X,
  Zap,
} from "lucide-react";
// @ts-nocheck
// Shell components — Naive Admin style (Ant Design Pro dark layout), see
// ui/dashboard.html reference. Pure CSS (shell.css) + native JS interactions
// (lib/interactions.js) since Mountaineer SSR never hydrates.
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
    if (item.action === "theme-set") return { "data-theme-set": item.value };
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
  children?: Array<{ href: string; labelKey: string }>;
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
      {
        href: "/collections",
        labelKey: "collections",
        icon: Database,
        children: [
          { href: "/records", labelKey: "records" },
          { href: "/builder", labelKey: "builder" },
          { href: "/migrations", labelKey: "migrations" },
          { href: "/data_export", labelKey: "dataExport" },
        ],
      },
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
// Sidebar (Naive Admin style: dark #001529 + groups + submenus)
// ---------------------------------------------------------------------------
export function Sidebar({ active }: { active: string }) {
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    if (typeof window !== "undefined" && localStorage.getItem("lb_sidebar") === "collapsed") {
      setCollapsed(true);
    }
  }, []);
  return (
    <aside className={clsx("sidebar", collapsed && "collapsed")} data-sidebar>
      <div className="sidebar-logo">
        <div className="sidebar-logo-icon">L</div>
        <span className="sidebar-logo-text" data-account-name>
          {t("appName")}
        </span>
      </div>
      <nav className="sidebar-menu">
        {NAV_GROUPS.map((group) => (
          <div key={group.labelKey}>
            <div className="menu-group-title">{t(group.labelKey)}</div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive =
                active === item.href || (item.children?.some((c) => c.href === active) ?? false);
              if (item.children) {
                return (
                  <div key={item.href}>
                    <div className={clsx("menu-item", isActive && "active")} data-submenu-toggle>
                      <span className="menu-item-icon">
                        <Icon size={18} />
                      </span>
                      <span className="menu-item-text">{t(item.labelKey)}</span>
                      <span className={clsx("menu-item-arrow", isActive && "open")}>
                        <ChevronDown size={14} />
                      </span>
                      <span className="menu-item-tooltip">{t(item.labelKey)}</span>
                    </div>
                    <div className={clsx("submenu", isActive && "open")}>
                      {item.children.map((c) => (
                        <a
                          key={c.href}
                          href={c.href}
                          className={clsx("menu-item", active === c.href && "active")}
                        >
                          <span className="menu-item-text">{t(c.labelKey)}</span>
                        </a>
                      ))}
                    </div>
                  </div>
                );
              }
              return (
                <a
                  key={item.href}
                  href={item.href}
                  className={clsx("menu-item", active === item.href && "active")}
                >
                  <span className="menu-item-icon">
                    <Icon size={18} />
                  </span>
                  <span className="menu-item-text">{t(item.labelKey)}</span>
                  <span className="menu-item-tooltip">{t(item.labelKey)}</span>
                </a>
              );
            })}
          </div>
        ))}
      </nav>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// ConsoleShell: header toolbar + breadcrumbs + tabs bar + content
// ---------------------------------------------------------------------------
const THEME_COLORS = [
  { name: "#1890ff" },
  { name: "#722ed1" },
  { name: "#13c2c2" },
  { name: "#52c41a" },
  { name: "#fa8c16" },
  { name: "#f5222d" },
];

export function ConsoleShell({
  active,
  title,
  children,
}: { active: string; title?: string; children: React.ReactNode }) {
  const { t, locale } = useI18n();
  const pageTitle = title ?? active.split("/").pop()?.replace(/_/g, " ") ?? "";

  return (
    <div className="flex h-screen w-full overflow-hidden">
      <Sidebar active={active} />
      <div className="main-area">
        {/* ── header ── */}
        <header className="main-header">
          <div className="header-left">
            <div className="header-btn" data-sidebar-toggle title={t("navOverview")}>
              <Menu size={18} />
            </div>
            <div className="breadcrumb-container" data-breadcrumbs>
              <a href="/dashboard" className="breadcrumb-item">
                {t("dashboard")}
              </a>
              <span className="breadcrumb-sep">/</span>
              <span className="breadcrumb-item current">{t(pageTitle) || pageTitle}</span>
            </div>
          </div>
          <div className="header-right">
            {/* 搜索 */}
            <div className="header-btn" data-search-open title={t("search")}>
              <Search size={18} />
            </div>
            {/* 设置抽屉 */}
            <div className="header-btn" data-settings-open title={t("settings")}>
              <Settings2 size={18} />
            </div>
            {/* 主题循环 */}
            <div className="header-btn" data-theme-toggle title={t("theme")}>
              <Sun size={18} data-theme-icon="light" />
              <Moon size={18} data-theme-icon="dark" style={{ display: "none" }} />
              <Monitor size={18} data-theme-icon="system" style={{ display: "none" }} />
            </div>
            {/* 全屏 */}
            <div className="header-btn" data-fullscreen title={t("fullscreen")}>
              <Maximize2 size={18} />
            </div>
            {/* 语言下拉 */}
            <div className="header-btn" data-lang-open title={t("language")}>
              <Languages size={18} />
            </div>
            <div className="lang-dropdown" data-lang-menu>
              <div className={clsx("dropdown-item", locale === "zh" && "active")} data-lang="zh">
                🇨🇳 简体中文
              </div>
              <div className={clsx("dropdown-item", locale === "en" && "active")} data-lang="en">
                🇺🇸 English
              </div>
            </div>
            {/* 用户头像 */}
            <div className="avatar online" data-user-open title={t("profile")}>
              <span data-user-avatar>L</span>
            </div>
            <div className="user-dropdown" data-user-menu>
              <a href="/profile" className="dropdown-item">
                <User size={14} /> {t("profile")}
              </a>
              <a href="/configuration" className="dropdown-item">
                <Settings2 size={14} /> {t("settings")}
              </a>
              <div className="dropdown-item" data-signout>
                <LogOut size={14} /> {t("signOut")}
              </div>
            </div>
          </div>
        </header>

        {/* ── tabs bar (JS fills data-tabs) ── */}
        <div className="tabs-bar" data-tabs />

        {/* ── content ── */}
        <main className="main-content">{children}</main>
      </div>

      {/* ── search modal ── */}
      <div className="search-modal" data-search-modal>
        <div className="search-box">
          <div className="search-input-row">
            <Search size={16} />
            <input type="text" data-global-search placeholder={t("search")} autoComplete="off" />
            <kbd>ESC</kbd>
          </div>
          <div className="search-results" data-search-results>
            <div className="search-group-title">搜索导航</div>
            {[
              { href: "/dashboard", labelKey: "dashboard" },
              { href: "/analytics", labelKey: "analytics" },
              { href: "/collections", labelKey: "collections" },
              { href: "/users", labelKey: "users" },
              { href: "/audit", labelKey: "audit" },
              { href: "/workflows", labelKey: "workflows" },
            ].map((r) => (
              <a key={r.href} href={r.href} className="dropdown-item">
                <span className="search-result-icon">
                  <LayoutDashboard size={13} />
                </span>
                {t(r.labelKey)}
              </a>
            ))}
          </div>
        </div>
      </div>

      {/* ── settings drawer ── */}
      <div className="settings-overlay" data-settings-overlay />
      <div className="settings-drawer" data-settings-drawer>
        <div className="settings-drawer-header">
          <span>{t("settings")}</span>
          <div className="header-btn" data-settings-close title="Close">
            <X size={18} />
          </div>
        </div>
        <div className="settings-drawer-body">
          <div className="settings-group-title">主题模式</div>
          <div className="settings-options">
            <div className="settings-option" data-theme-set="light">
              <Sun size={15} /> 浅色
            </div>
            <div className="settings-option" data-theme-set="dark">
              <Moon size={15} /> 深色
            </div>
            <div className="settings-option" data-theme-set="system">
              <Monitor size={15} /> 跟随系统
            </div>
          </div>
          <div className="settings-group-title">主题色</div>
          <div className="theme-color-row">
            {THEME_COLORS.map((c, i) => (
              <div
                key={c.name}
                className={clsx("theme-color-btn", i === 0 && "active")}
                style={{ background: c.name }}
                data-theme-color={c.name}
              />
            ))}
          </div>
          <div className="settings-group-title">界面</div>
          <div className="settings-toggle-row">
            <span>显示标签页</span>
            <input
              type="checkbox"
              className="toggle toggle-primary toggle-sm"
              data-setting="tabs"
              checked
            />
          </div>
          <div className="settings-toggle-row">
            <span>显示面包屑</span>
            <input
              type="checkbox"
              className="toggle toggle-primary toggle-sm"
              data-setting="breadcrumbs"
              checked
            />
          </div>
        </div>
        <div className="settings-drawer-footer">
          <button type="button" className="btn btn-sm btn-primary" data-settings-close>
            确认
          </button>
        </div>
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
