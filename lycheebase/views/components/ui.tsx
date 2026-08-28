import { clsx } from "clsx";
import { apiPost } from "../lib/api";
import {
  BarChart3,
  Bell,
  BookMarked,
  Building2,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  CircleUserRound,
  Code2,
  Database,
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
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Server,
  Settings,
  Settings2,
  ShieldCheck,
  Sun,
  User,
  UserCog,
  Users,
  Webhook,
  Workflow,
  X,
  Zap,
  SlidersHorizontal,
} from "lucide-react";
// @ts-nocheck
// Shell components — Vben Admin clone (ui/vben-k3-复刻.html), daisyUI 5
// classes + native JS interactions (lib/interactions.js). React never
// hydrates under Mountaineer SSR, so all behavior is vanilla JS; this file
// only emits the SSR markup skeleton (ids/classes match the JS hooks).
import { useEffect, useState } from "react";
import { twMerge } from "tailwind-merge";
import { DEFAULT_AVATAR } from "../lib/avatar";
import { LOCALES, useI18n } from "../lib/i18n";

// ---------------------------------------------------------------------------
// ConfirmDialog (promise-based, mounted once in ConsoleShell)
// ---------------------------------------------------------------------------
let __confirmResolve: ((v: boolean) => void) | null = null;
export function confirmDialog(message: string): Promise<boolean> {
  return new Promise((resolve) => {
    __confirmResolve = resolve;
    window.dispatchEvent(new CustomEvent("lb-confirm", { detail: message }));
  });
}
export function GlobalConfirmHost() {
  const { t } = useI18n();
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    const h = (e: Event) => setMsg((e as CustomEvent).detail as string);
    window.addEventListener("lb-confirm", h);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const el = document.querySelector<HTMLElement>("[data-lb-search]");
      if (el) { e.preventDefault(); el.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("lb-confirm", h); window.removeEventListener("keydown", onKey); };
  }, []);
  const done = (v: boolean) => { setMsg(null); __confirmResolve?.(v); __confirmResolve = null; };
  return (
    <Modal open={msg !== null} onClose={() => done(false)} title={t("Confirm")} footer={
      <>
        <button type="button" className="btn btn-ghost rounded-xl" onClick={() => done(false)}>{t("Cancel")}</button>
        <button type="button" className="btn btn-error rounded-xl" onClick={() => done(true)} autoFocus>{t("Delete")}</button>
      </>
    }>
      <p className="whitespace-pre-line">{msg}</p>
    </Modal>
  );
}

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
  actions,
  children,
  className,
  bodyClassName,
}: { title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string; bodyClassName?: string }) {
  return (
    <div className={cn("card border border-base-300 bg-base-100", className)}>
      {title ? (
        <div className="flex items-center justify-between border-b border-base-200 px-5 py-3">
          <h3 className="card-title text-sm">{title}</h3>
          {actions ? <div className="flex flex-wrap items-center gap-2 flex-1 justify-end">{actions}</div> : null}
        </div>
      ) : null}
      <div className={cn("card-body", bodyClassName)}>{children}</div>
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
  const aria = props["aria-label"] ?? (props.placeholder != null ? String(props.placeholder) : undefined);
 return <input className={cn("input w-full", props.className)} aria-label={aria} {...props} />;
}

export function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium">
      {children}
    </label>
  );
}

// ---------------------------------------------------------------------------
// Sidebar navigation data (mirrors ui/vben-k3-复刻.html MENUS)
// ---------------------------------------------------------------------------
type NavItem = {
  href: string;
  labelKey: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  children?: Array<{ href: string; labelKey: string }>;
};

const NAV_GROUPS: Array<{ group: string; labelKey: string; items: NavItem[] }> = [
  {
    group: "g_overview",
    labelKey: "navOverview",
    items: [
      { href: "/dashboard", labelKey: "dashboard", icon: LayoutDashboard },
      { href: "/analytics", labelKey: "analytics", icon: BarChart3 },
      { href: "/notifications", labelKey: "notifications", icon: Bell },
    ],
  },
  {
    group: "g_data",
    labelKey: "navData",
    items: [
      { href: "/collections", labelKey: "collections", icon: Database },
      { href: "/macros", labelKey: "macros", icon: Code2 },
    ],
  },
  {
    group: "g_access",
    labelKey: "navAccess",
    items: [
      { href: "/users", labelKey: "users", icon: Users },
      { href: "/roles", labelKey: "roles", icon: KeyRound },
      { href: "/permissions", labelKey: "permissions", icon: ShieldCheck },
      { href: "/groups", labelKey: "groups", icon: UserCog },
      { href: "/accounts", labelKey: "accounts", icon: Building2 },
      { href: "/api_keys", labelKey: "apiKeys", icon: KeyRound },
    ],
  },
  {
    group: "g_automation",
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
    group: "g_system",
    labelKey: "navSystem",
    items: [
      { href: "/migrations", labelKey: "migrations", icon: GitBranch },
      { href: "/audit", labelKey: "audit", icon: FileText },
      { href: "/api_docs", labelKey: "apiDocs", icon: BookMarked },
      { href: "/email_templates", labelKey: "emailTemplates", icon: Mail },
      { href: "/workers", labelKey: "workers", icon: Server },
      { href: "/configuration", labelKey: "configuration", icon: Settings },
    ],
  },
];

// ---------------------------------------------------------------------------
// TabsBar — component-level multi-tabs (state + localStorage, t() labels)
// ---------------------------------------------------------------------------
type TabItem = { href: string; pinned: boolean };
const TABS_KEY = "lb_tabs";

const pinSvg = (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
    <path d="M12 17v5" />
    <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1z" />
  </svg>
);
const closeSvg = (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
    <path d="M18 6 6 18M6 6l12 12" />
  </svg>
);

export function TabsBar({ active }: { active: string }) {
  const { t } = useI18n();
  // current 含 query：集合记录页标签按 ?name 区分（每个集合独立标签）
const [current, setCurrent] = useState(() =>
      typeof window !== "undefined" ? location.pathname + location.search : active,
    );
  useEffect(() => {
    const onPop = () => setCurrent(location.pathname + location.search);
    window.addEventListener("popstate", onPop);
    setCurrent(location.pathname + location.search);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
const [tabs, setTabs] = useState<TabItem[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(TABS_KEY) || "[]");
    } catch {
      return [];
    }
  });
  // 标签标题：/records?name=X → 集合 display_name（lb_collections 缓存）；其余走 i18n
  const tabLabel = (href: string) => {
    const m = href.match(/^\/records\?name=([^&]+)/);
    if (m) {
      try {
        const cols = JSON.parse(sessionStorage.getItem("lb_collections") || "[]") as Array<{
          name: string;
          display_name: string;
        }>;
        const hit = cols.find((c) => c.name === decodeURIComponent(m[1]));
        if (hit) return hit.display_name || hit.name;
      } catch {
        /* cache miss → fallback */
      }
    }
    return t(href);
  };
  // 首次挂载：当前页作为标签（等价旧 pushTab）
  useEffect(() => {
    setTabs((prev) => (prev.some((x) => x.href === current) ? prev : [...prev, { href: current, pinned: false }]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);
  useEffect(() => {
    localStorage.setItem(TABS_KEY, JSON.stringify(tabs));
  }, [tabs]);
  const closeTab = (href: string) => {
    setTabs((prev) => {
      const next = prev.filter((x) => x.href !== href);
      if (href === current && next.length) location.href = next[next.length - 1].href;
      return next;
    });
  };
  const togglePin = (href: string) =>
    setTabs((prev) => prev.map((x) => (x.href === href ? { ...x, pinned: !x.pinned } : x)));

  // 标签定位：当前标签滚入可视区（标签多时）
  useEffect(() => {
    document
      .querySelector("#tabsScroll .tab-chip.active")
      ?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [current]);

  // 暴露标签操作给 vanilla 层（右键菜单 / 右下角下拉）
  useEffect(() => {
    const ops = {
      close: closeTab,
      pin: togglePin,
      closeOthers: (href: string) =>
        setTabs((prev) => {
          if (current !== href) location.href = href;
          return prev.filter((x) => x.href === href);
        }),
      closeAll: () =>
        setTabs((prev) => {
          const keep = prev.filter((x) => x.pinned);
          if (!keep.some((x) => x.href === current)) {
            location.href = keep.length ? keep[keep.length - 1].href : "/dashboard";
          }
          return keep;
        }),
      closeLeft: (href: string) =>
        setTabs((prev) => {
          const idx = prev.findIndex((x) => x.href === href);
          return prev.filter((x, i) => i >= idx || x.pinned);
        }),
      closeRight: (href: string) =>
        setTabs((prev) => {
          const idx = prev.findIndex((x) => x.href === href);
          return prev.filter((x, i) => i <= idx || x.pinned);
        }),
    };
    (window as unknown as Record<string, unknown> & { __lbTabOps?: typeof ops }).__lbTabOps = ops;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, tabs]);
  return (
    <div id="tabsScroll" className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto h-full" data-tabs>
      {tabs.map((tab) => (
        <div key={tab.href} className={`tab-chip${tab.href === current ? " active" : ""}`}>
          <span className="tab-dot" />
          <a href={tab.href} className="whitespace-nowrap no-underline" style={{ color: "inherit" }}>
            {tabLabel(tab.href)}
          </a>
          {tab.pinned ? (
            <span className="tab-pin" title={t("unpin")} onClick={() => togglePin(tab.href)}>
              {pinSvg}
            </span>
          ) : (
            <span
              className="tab-close"
              title={t("close")}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                closeTab(tab.href);
              }}
            >
              {closeSvg}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sidebar (Vben Admin style: daisyUI surfaces, submenus, collapse, flyout)
// ---------------------------------------------------------------------------
type SidebarCollection = { name: string; category: string; display_name: string | null };

export function Sidebar({ active }: { active: string }) {
  const { t } = useI18n();
  const [collapsed, setCollapsed] = useState(false);
  const [collectionsList, setCollectionsList] = useState<SidebarCollection[]>([]);
  useEffect(() => {
    if (typeof window !== "undefined" && localStorage.getItem("lb_sidebar") === "collapsed") {
      setCollapsed(true);
    }
    // 左侧菜单二级：category → display_name（按登录用户可见集合）
    // 缓存到 sessionStorage：跨页 SSR 导航后首帧即可渲染完整分组，
    // 避免「集合管理 → 完整分组」的跳变（重新渲染闪烁）
    const cacheKey = "lb_collections";
    if (typeof window !== "undefined") {
      const cached = sessionStorage.getItem(cacheKey);
      if (cached) {
        try {
          const parsed = JSON.parse(cached) as Array<{
            name: string;
            category: string;
            display_name: string;
          }>;
          if (parsed.length) setCollectionsList(parsed);
        } catch {
          /* ignore stale cache */
        }
      }
    }
    apiPost<{ collections?: Array<{ name: string; category?: string; display_name?: string | null }> }>(
      "/api/v1/collections/list",
      {},
    )
      .then((d) => {
        const cols = (d.collections ?? [])
          .filter((c) => c && c.name)
          .map((c) => ({
            name: c.name,
            category: c.category || "General",
            display_name: c.display_name || c.name,
          }));
        setCollectionsList(cols);
        if (typeof window !== "undefined") sessionStorage.setItem(cacheKey, JSON.stringify(cols));
        (window as unknown as Record<string, unknown> & { __lbSyncActive?: () => void }).__lbSyncActive?.();
      })
      .catch(() => {});
  }, []);
  const openGroups = new Set<string>();
  NAV_GROUPS.forEach((g) => {
    const groupActive = g.items.some(
      (it) => it.href === active || (it.children?.some((c) => c.href === active) ?? false),
    );
    if (groupActive) openGroups.add(g.group);
  });
  return (
    <aside
      id="sidebar"
      className={clsx(
        "fixed lg:static z-40 h-full bg-base-100 border-r border-base-300 flex flex-col",
        "-translate-x-full lg:translate-x-0",
        collapsed && "collapsed",
      )}
    >
      <div
        id="logoBox"
        className="h-12 flex items-center gap-2 px-4 border-b border-base-300/60 flex-none cursor-pointer overflow-hidden"
      >
        <span className="flex-none inline-flex">
          <svg width="28" height="28" viewBox="0 0 28 28" fill="none">
            <path d="M4 7.5 14 3l10 4.5v13L14 25l-10-4.5v-13Z" fill="url(#lg1)" />
            <path
              d="M14 3v22M4 7.5l10 4.5 10-4.5M14 12v13"
              stroke="white"
              strokeOpacity="0.5"
              strokeWidth="1"
            />
            <defs>
              <linearGradient id="lg1" x1="4" y1="3" x2="24" y2="25">
                <stop stopColor="oklch(var(--p))" />
                <stop offset="1" stopColor="oklch(calc(var(--p) * 0.7))" />
              </linearGradient>
            </defs>
          </svg>
        </span>
        <span id="logoText" className="font-semibold text-[15px] whitespace-nowrap fade-item">
          LycheeBase
        </span>
      </div>

      <nav id="menuBox" className="flex-1 overflow-y-auto overflow-x-hidden px-2 py-2">
        {NAV_GROUPS.map((group) => {
          const groupActive = group.items.some(
            (it) => it.href === active || (it.children?.some((c) => c.href === active) ?? false),
          );
          return (
            <div key={group.group}>
              <div className="group-title">
                <span className="fade-item">{t(group.labelKey)}</span>
              </div>
              {group.items.map((item) => {
                const Icon = item.icon;
                const isActive =
                  active === item.href || (item.children?.some((c) => c.href === active) ?? false);
                if (item.href === "/collections") {
                  const byCategory = new Map<string, SidebarCollection[]>();
                  for (const c of collectionsList) {
                    const list = byCategory.get(c.category) ?? [];
                    list.push(c);
                    byCategory.set(c.category, list);
                  }
                  const cats = [...byCategory.entries()];
                  const Icon = item.icon;
                  const isActive = active === item.href;
                  return (
                    <div key={item.href} className={clsx((isActive || cats.length > 0) && "open")}>
                      <button
                        type="button"
                        className={clsx("menu-item", isActive && "active")}
                        data-submenu-toggle
                        data-group={item.href}
                      >
                        <span className="mi-icon">
                          <Icon size={17} />
                        </span>
                        <span className="mi-text fade-item">{t(item.labelKey)}</span>
                        <span className="chev ml-auto">
                          <ChevronDown size={14} />
                        </span>
                      </button>
                      <div className="submenu">
                        <a
                          href="/collections"
                          className={clsx("menu-item", active === "/collections" && "active")}
                          data-nav="/collections"
                        >
                          <span className="mi-text fade-item">{t("Collection management")}</span>
                        </a>
                        {cats.length === 0 ? null : (
                          cats.map(([cat, cols]) => (
                            <div key={cat}>
                              <div className="group-title submenu-group-title">
                                <span className="fade-item">{cat}</span>
                              </div>
                              {cols.map((c) => (
                                <a
                                  key={c.name}
                                  href={`/records?name=${encodeURIComponent(c.name)}`}
                                  className={clsx("menu-item", active === `/records?name=${c.name}` && "active")}
                                  data-nav={`/records?name=${c.name}`}
                                >
                                  <span className="mi-text fade-item">{c.display_name}</span>
                                </a>
                              ))}
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  );
                }
                if (item.children) {
                  return (
                    <div key={item.href} className={clsx(groupActive && "open")}>
                      <button
                        type="button"
                        className={clsx("menu-item", isActive && "active")}
                        data-submenu-toggle
                        data-group={item.href}
                      >
                        <span className="mi-icon">
                          <Icon size={17} />
                        </span>
                        <span className="mi-text fade-item">{t(item.labelKey)}</span>
                        <span className="chev ml-auto">
                          <ChevronDown size={14} />
                        </span>
                      </button>
                      <div className="submenu">
                        {item.children.map((c) => (
                          <a
                            key={c.href}
                            href={c.href}
                            className={clsx("menu-item", active === c.href && "active")}
                            data-nav={c.href}
                          >
                            <span className="mi-text fade-item">{t(c.labelKey)}</span>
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
                    data-nav={item.href}
                  >
                    <span className="mi-icon">
                      <Icon size={17} />
                    </span>
                    <span className="mi-text fade-item">{t(item.labelKey)}</span>
                  </a>
                );
              })}
            </div>
          );
        })}
      </nav>

      <div className="flex-none border-t border-dashed border-base-300 p-2">
        <button
          id="sidebarUserBtn"
          type="button"
          data-profile-open="sidebar"
          className="w-full flex items-center gap-2.5 p-2 rounded-xl border border-base-300 bg-base-200/40 hover:bg-base-200/70 transition"
        >
          <span className="w-9 h-9 rounded-lg flex-none flex items-center justify-center bg-primary text-primary-content font-semibold">
            <img
              src={DEFAULT_AVATAR}
              alt=""
              data-user-avatar
              className="w-full h-full object-cover rounded-[inherit]"
            />
          </span>
          <span className="mi-text flex-1 text-left leading-[1.2] overflow-hidden">
            <span className="block text-sm font-medium truncate" data-user-name />
            <span className="block text-xs opacity-50 truncate" data-user-email />
          </span>
          <ChevronRight size={14} className="mi-text flex-none opacity-50" />
        </button>
      </div>
    </aside>
  );
}

// ---------------------------------------------------------------------------
// Breadcrumb — component-level i18n (t() on route ids)
// ---------------------------------------------------------------------------
function pathOf2(id: string): string[] {
  for (const g of NAV_GROUPS) {
    for (const it of g.items) {
      if (it.href === id) return [id];
      if (it.children?.some((c) => c.href === id)) return [it.href, id];
    }
  }
  return [id];
}

export function Breadcrumb({ active }: { active: string }) {
  const { t } = useI18n();
  // 集合记录页：末级显示集合 display_name（客户端从 lb_collections 缓存解析，SSR fallback 表名）
  let lastLabel: string | null = null;
  if (active.startsWith("/records") && active.includes("name=")) {
    let cname = "";
    try {
      cname = new URLSearchParams(active.split("?")[1]).get("name") ?? "";
    } catch {
      /* ignore */
    }
    if (typeof window !== "undefined" && cname) {
      try {
        const cols = JSON.parse(sessionStorage.getItem("lb_collections") || "[]") as Array<{ name: string; display_name: string }>;
        lastLabel = cols.find((c) => c.name === cname)?.display_name || cname;
      } catch {
        lastLabel = cname;
      }
    }
    // 面包屑：仪表盘 / 记录 / 集合名（上级"记录"可点）
    return (
      <nav
        id="breadcrumb"
        className="hidden sm:flex items-center gap-1.5 text-sm ml-1 whitespace-nowrap"
        data-breadcrumbs
      >
        <a href="/dashboard" className="opacity-50 hover:opacity-100 transition-colors">
          {t("/dashboard")}
        </a>
        <span className="opacity-30">/</span>
        <a href="/records" className="opacity-50 hover:opacity-100 transition-colors">
          {t("/records")}
        </a>
        <span className="opacity-30">/</span>
        <span className="font-medium">{lastLabel ?? cname}</span>
      </nav>
    );
  }
  const ids = pathOf2(active).filter((id) => id !== "/dashboard");
  const home = (
    <a href="/dashboard" className="opacity-50 hover:opacity-100 transition-colors">
      {t("/dashboard")}
    </a>
  );
  const sep = <span className="opacity-30">/</span>;
  return (
    <nav
      id="breadcrumb"
      className="hidden sm:flex items-center gap-1.5 text-sm ml-1 whitespace-nowrap"
      data-breadcrumbs
    >
      {home}
      {ids.length ? sep : null}
      {ids.map((id, i) =>
        i === ids.length - 1 ? (
          <span key={id} className="font-medium">
            {t(id)}
          </span>
        ) : (
          <span key={id} className="flex items-center gap-1.5">
            <a href={id} className="opacity-50 hover:opacity-100 transition-colors">
              {t(id)}
            </a>
            {sep}
          </span>
        ),
      )}
    </nav>
  );
}

// ---------------------------------------------------------------------------
// ConsoleShell — full Vben Admin clone skeleton
// ---------------------------------------------------------------------------
const PRESET_COLORS = ["#2d8cf0", "#5b8ff9", "#13c2c2", "#52c41a", "#fa8c16", "#f5222d", "#722ed1"];

export function ConsoleShell({
  active,
  title,
  children,
}: { active: string; title?: string; children: React.ReactNode }) {
  const { t, locale } = useI18n();
  const pageTitle = title ?? active.split("/").pop()?.replace(/_/g, " ") ?? "";

  return (
    
      <div id="app" className="flex h-screen w-screen overflow-hidden">
<GlobalConfirmHost />

      <div id="sidebarMask" className="fixed inset-0 bg-black/50 z-30 hidden lg:hidden" />
      <Sidebar active={active} />

      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* ── header ── */}
        <header
          id="header"
          className="h-12 flex-none bg-base-100 border-b border-base-300 flex items-center gap-1 px-2"
        >
          <button
            id="collapseBtn"
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            title={t("navOverview")}
          >
            <PanelLeftClose size={17} />
          </button>
          <Breadcrumb active={active} />
          <div className="flex-1" />

          <button
            id="searchBtn"
            type="button"
            className="btn btn-ghost btn-sm h-8 rounded-lg border border-base-300 bg-base-200/60 font-normal opacity-90 hover:opacity-100 px-2.5 gap-2"
            data-search-open
          >
            <Search size={14} />
            <span className="hidden md:inline">{t("search")}</span>
            <kbd className="kbd kbd-sm hidden md:inline">⌘K</kbd>
          </button>
          <button
            id="searchBtnSm"
 aria-label="Search"
            type="button"
            className="btn btn-ghost btn-sm btn-square md:hidden"
            data-search-open
          >
            <Search size={15} />
          </button>


          {/* Customization — ui/dashboard.html 复刻: Theme / Font Family / Direction (skill: Theme Customization Panel) */}
          <div className="relative">
            <button
              id="customBtn"
              type="button"
              className="btn btn-ghost btn-sm btn-square"
              data-custom-open
              title={t("customization")}
            >
              <SlidersHorizontal size={17} />
            </button>
            <div
              id="customPanel"
              className="popover-panel hidden absolute end-0 top-full mt-2 card bg-base-100 w-80 shadow-xl border border-base-200 z-50"
            >
              <div className="card-body p-4">
                <h4 className="card-title text-sm font-semibold">{t("customization")}</h4>
                {/* Theme */}
                <div className="form-control mt-2">
                  <label className="label py-1">
                    <span className="label-text font-medium text-xs opacity-60">{t("theme")}</span>
                  </label>
                  <div className="grid grid-cols-3 gap-2" id="themeGrid">
                    {[
                      ["light", "#167bff"],
                      ["contrast", "#003ecb"],
                      ["material", "#65558f"],
                      ["dark", "#1d232a"],
                      ["dim", "#2b323d"],
                      ["material-dark", "#d0bcff"],
                    ].map(([name, dot]) => (
                      <button
                        key={name}
                        type="button"
                        className="btn btn-sm btn-outline theme-btn"
                        data-theme-set={name}
                      >
                        <span className="dot" style={{ background: dot }} />
                        {name === "material-dark" ? "Mat. Dark" : name[0].toUpperCase() + name.slice(1)}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline theme-btn w-full mt-2"
                    data-theme-set="system"
                  >
                    <span
                      className="dot"
                      style={{ background: "linear-gradient(135deg,#167bff 50%,#1d232a 50%)" }}
                    />
                    {t("system")}
                  </button>
                </div>
                {/* Font Family */}
                <div className="form-control mt-4">
                  <label className="label py-1">
                    <span className="label-text font-medium text-xs opacity-60">{t("fontFamily")}</span>
                  </label>
                  <select className="select select-bordered select-sm w-full" id="fontSelect">
                    <option value="dmsans">DM Sans</option>
                    <option value="wix">Wix</option>
                    <option value="inclusive">Inclusive</option>
                    <option value="arone">AR One</option>
                  </select>
                </div>
                {/* Direction */}
                <div className="form-control mt-4">
                  <label className="label py-1">
                    <span className="label-text font-medium text-xs opacity-60">{t("direction")}</span>
                  </label>
                  <div className="join w-full" id="dirJoin">
                    <button type="button" className="join-item btn btn-sm flex-1" data-dir="ltr">
                      LTR
                    </button>
                    <button type="button" className="join-item btn btn-sm flex-1" data-dir="rtl">
                      RTL
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <button
            id="themeBtn"
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            data-theme-toggle
            title={t("theme")}
          >
            <Sun size={17} data-theme-icon="light" />
            <Moon size={17} data-theme-icon="dark" style={{ display: "none" }} />
            <Monitor size={17} data-theme-icon="system" style={{ display: "none" }} />
          </button>

          <div className="dropdown dropdown-end">
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square"
              data-lang-open
              title={t("language")}
            >
              <Languages size={17} />
            </button>
            <ul className="dropdown-content menu bg-base-100 border border-base-300 rounded-box z-50 w-36 p-1.5 shadow-xl">
              {LOCALES.map((l) => (
                <li key={l.code}>
                  <a
                    className={clsx("lang-item", locale === l.code && "active")}
                    data-lang={l.code}
                  >
                    {l.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <button
            id="fullBtn"
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            data-fullscreen
            title={t("fullscreen")}
          >
            <Maximize2 size={17} />
          </button>
          <button
            id="refreshBtn"
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            data-refresh
            title={t("navOverview")}
          >
            <svg
              id="refreshIcon"
              width="17"
              height="17"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
          </button>

          <div className="relative">
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-square indicator"
              data-notice-open
              title={t("notifications")}
            >
              <span
                id="noticeBadge"
                className="indicator-item badge badge-primary badge-xs px-1 min-w-4 h-4"
              >
                5
              </span>
              <Bell size={17} />
            </button>
            <div
              id="noticePanel"
              className="popover-panel hidden absolute end-0 top-full mt-2 card bg-base-100 w-80 shadow-xl border border-base-200 z-50"
            >
              <div className="card-body p-0">
                <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-base-200">
                  <h4 className="font-semibold text-sm flex-none">{t("notifications")}</h4>
                  <div className="tabs tabs-boxed tabs-sm" id="noticeTabs">
                    <a className="tab tab-active" data-cat="all">{t("catAll")}</a>
                    <a className="tab" data-cat="team">{t("catTeam")}</a>
                    <a className="tab" data-cat="ai">AI</a>
                    <a className="tab" data-cat="mention">@mention</a>
                  </div>
                </div>
                <div className="max-h-[30rem] overflow-y-auto" id="noticeList"></div>
                <div className="border-t border-base-200 px-4 py-2 flex justify-end">
                  <button className="btn btn-ghost btn-xs" id="clearNotice">{t("clearAll")}</button>
                </div>
              </div>
            </div>
          </div>
          
          <button
            type="button"
            className="btn btn-ghost btn-sm h-9 gap-1.5 px-2.5 text-base-content/60 hover:text-base-content"
            data-search-open
            title={`${t("search")} (Ctrl+K)`}
          >
            <Search size={16} />
            <kbd className="kbd kbd-sm">⌘K</kbd>
          </button>
          <button
            id="lockBtn"
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            data-lock
            title={t("settings")}
          >
            <Lock size={17} />
          </button>
          <button
            id="logoutBtn"
            type="button"
            className="btn btn-ghost btn-sm btn-square"
            data-signout
            title={t("signOut")}
          >
            <LogOut size={17} />
          </button>

          <button
            id="profileBtn"
            type="button"
            className="flex items-center gap-2.5 ml-1 pl-1.5 pr-2 h-10 rounded-xl hover:bg-base-200/70 transition"
            data-profile-open="header"
          >
            <span className="w-8 h-8 rounded-lg ring-1 ring-base-300 flex-none flex items-center justify-center bg-primary text-primary-content text-sm font-semibold">
              <img
                src={DEFAULT_AVATAR}
                alt=""
                data-user-avatar2
                className="w-full h-full object-cover rounded-[inherit]"
              />
            </span>
          </button>
        </header>

        {/* ── tabs bar ── */}
        <div
          id="tabsBar"
          className="h-12 flex-none bg-base-100 border-b border-base-300 flex items-center gap-1 px-2"
        >
          <button
            id="tabScrollL"
            type="button"
            className="btn btn-ghost btn-xs btn-square flex-none"
            data-tab-scroll="-1"
            title="向左滚动"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <TabsBar active={active} />
          <button
            id="tabScrollR"
            type="button"
            className="btn btn-ghost btn-xs btn-square flex-none"
            data-tab-scroll="1"
            title="向右滚动"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m9 18 6-6-6-6" />
            </svg>
          </button>
          <div className="flex-none flex items-center gap-0.5 pl-1 border-l border-base-300">
            <button
              id="tabRefreshBtn"
              type="button"
              className="btn btn-ghost btn-xs btn-square"
              data-refresh
              title={t("navOverview")}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <path d="M21 3v6h-6" />
              </svg>
            </button>
            <button
              id="tabFullBtn"
              type="button"
              className="btn btn-ghost btn-xs btn-square"
              data-content-full
              title={t("fullscreen")}
            >
              <Maximize2 size={14} />
            </button>
            <div className="dropdown dropdown-end">
              <button type="button" className="btn btn-ghost btn-xs btn-square" data-tab-actions>
                <ChevronDown size={14} />
              </button>
              <ul
                id="tabActionMenu"
                className="dropdown-content menu bg-base-100 border border-base-300 rounded-box z-50 w-40 p-1.5 shadow-xl"
              />
            </div>
          </div>
        </div>

        {/* ── content ── */}
        <main id="main" className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden bg-base-200">
          <div id="content" className="p-4 fade-in">
            {children}
          </div>
        </main>

        <footer
          id="footer"
          className="flex-none h-9 flex items-center justify-center text-xs opacity-50 border-t border-base-300"
          data-footer
        >
          LycheeBase · {t("dashboard")}
        </footer>
      </div>

      {/* ── search modal ── */}
      <div id="searchModal" className="fixed inset-0 z-[70] hidden">
        <div className="absolute inset-0 bg-black/50" data-search-close />
        <div className="relative mx-auto mt-[12vh] w-[92%] max-w-xl bg-base-100 border border-base-300 rounded-2xl">
          <div className="flex items-center gap-2 px-4 border-b border-base-300">
            <Search size={16} className="opacity-50" />
            <input
              id="searchInput"
              type="text"
              className="input input-ghost w-full h-12 focus:outline-none focus:bg-transparent border-none text-sm"
              placeholder={t("search")}
              autoComplete="off"
            aria-label={t("search")} />
            <kbd className="kbd kbd-sm flex-none">ESC</kbd>
          </div>
          <ul id="searchResult" className="max-h-80 overflow-auto p-2" />
          <div className="flex items-center gap-4 px-4 py-2 border-t border-base-300 text-xs opacity-50">
            <span className="flex items-center gap-1">
              <kbd className="kbd kbd-sm">↑↓</kbd> 切换
            </span>
            <span className="flex items-center gap-1">
              <kbd className="kbd kbd-sm">↵</kbd> 打开
            </span>
            <span className="flex items-center gap-1">
              <kbd className="kbd kbd-sm">ESC</kbd> 关闭
            </span>
          </div>
        </div>
      </div>


      {/* ── profile popover ── */}
      <div id="profileWrap" className="fixed inset-0 z-[88] hidden">
        <div className="absolute inset-0" data-profile-close />
        <div
          id="profilePanel"
          className="absolute w-[330px] max-w-[92vw] bg-base-100 border border-base-300 rounded-2xl shadow-2xl fade-in"
        >
          <button
            type="button"
            className="btn btn-ghost btn-xs btn-square absolute top-3 left-3 z-10"
            data-profile-close
          >
            <X size={15} />
          </button>
          <div className="flex flex-col items-center pt-10 pb-5 px-5">
            <div className="relative">
              <span className="w-20 h-20 rounded-full ring-1 ring-base-300 flex items-center justify-center bg-primary text-primary-content text-2xl font-semibold">
                <img
                  src={DEFAULT_AVATAR}
                  alt=""
                  data-user-avatar3
                  className="w-full h-full object-cover rounded-[inherit]"
                />
              </span>
            </div>
            <div className="mt-3 text-lg font-semibold" data-profile-name />
            <div className="text-sm opacity-50" data-profile-email />
            <div className="flex items-center gap-2 mt-4" />
          </div>
          <div className="border-t border-dashed border-base-300 mx-3" />
          <div className="p-3">
            <div className="px-2 pt-1 pb-1.5 text-xs font-medium opacity-45">账户</div>
            <button type="button" className="p-item" data-profile-act="profile">
              <CircleUserRound size={16} /> 查看资料
            </button>
            <button type="button" className="p-item" data-profile-act="settings">
              <Settings2 size={16} /> 设置
            </button>
            <button type="button" className="p-item" data-profile-act="lock">
              <Lock size={16} /> 锁定屏幕
              <kbd className="kbd kbd-sm ml-auto">L</kbd>
            </button>
            <div className="px-2 pt-3 pb-1.5 text-xs font-medium opacity-45">平台</div>
            <button type="button" className="p-item" data-profile-act="billing">
              <FileText size={16} /> 账单
            </button>
            <button type="button" className="p-item" data-profile-act="support">
              <CircleUserRound size={16} /> 支持
            </button>
            <button type="button" className="p-item p-item-danger" data-signout>
              <LogOut size={16} /> {t("signOut")}
            </button>
          </div>
        </div>
      </div>

      {/* ── lock screen ── */}
      <div
        id="lockScreen"
        className="fixed inset-0 z-[100] hidden flex-col items-center justify-center gap-6 select-none"
      >
        <div className="text-center">
          <div id="lockClock" className="text-6xl font-light tracking-widest">
            00:00
          </div>
          <div id="lockDate" className="opacity-60 mt-2 text-sm" />
        </div>
        <div className="flex flex-col items-center gap-3 bg-base-100/70 border border-base-300 rounded-2xl p-6 shadow-lg">
          <span className="w-16 h-16 rounded-full ring ring-primary/50 ring-offset-2 ring-offset-base-100 flex items-center justify-center bg-primary text-primary-content text-xl font-semibold">
            <img
              src={DEFAULT_AVATAR}
              alt=""
              data-lock-avatar
              className="w-full h-full object-cover rounded-[inherit]"
            />
          </span>
          <div className="font-medium" data-lock-name />
          <input
            id="unlockInput"
            type="password"
            className="input input-bordered input-sm w-full bg-base-200"
            placeholder="密码"
          />
          <button
            id="unlockBtn"
            type="button"
            className="btn btn-primary btn-sm w-full"
            data-unlock
          >
            解锁
          </button>
        </div>
      </div>

      {/* ── overlays ── */}
      <div
        id="ctxMenu"
        className="fixed z-[90] hidden bg-base-100 border border-base-300 rounded-xl shadow-2xl p-1.5"
      />
      <div
        id="menuFlyout"
        className="fixed z-[85] hidden min-w-[150px] bg-base-100 border border-base-300 rounded-xl shadow-2xl"
      />
      <div id="toastBox" className="fixed bottom-6 right-6 z-[110] flex flex-col gap-2 items-end" />
      <div id="confirmModal" className="fixed inset-0 z-[105] hidden">
        <div className="absolute inset-0 bg-black/50" />
        <div className="relative mx-auto mt-[30vh] w-[90%] max-w-sm bg-base-100 border border-base-300 rounded-2xl p-5">
          <h3 id="confirmTitle" className="font-medium" />
          <p id="confirmText" className="text-sm opacity-70 mt-2" />
          <div className="flex justify-end gap-2 mt-5">
            <button id="confirmCancel" type="button" className="btn btn-ghost btn-sm">
              取消
            </button>
            <button id="confirmOk" type="button" className="btn btn-primary btn-sm">
              确定
            </button>
          </div>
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

// ---------------------------------------------------------------------------
// PageHeader — unified page header bar (matches collections main header)
// ---------------------------------------------------------------------------
export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 h-14 px-6 border-b border-base-300 flex-none">
      <div className="min-w-0">
        <h1 className="text-lg font-bold truncate">{title}</h1>
        {subtitle ? <p className="text-xs text-base-content/50 truncate">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex items-center gap-2 flex-none">{actions}</div> : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Modal — daisyUI dialog modal (matches collections create/edit modal)
// ---------------------------------------------------------------------------
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxW = "max-w-2xl",
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxW?: string;
}) {
    useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  return (
    <dialog className="modal" open={open} role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined}>
      <div className={`modal-box ${maxW} w-11/12 p-0 rounded-2xl`}>
        <div className="flex items-start justify-between px-6 pt-5 pb-4 border-b border-base-300">
          <div className="w-full pr-4">
            <h3 className="text-lg font-bold">{title}</h3>
            {subtitle ? <p className="text-sm text-base-content/60 mt-0.5">{subtitle}</p> : null}
          </div>
          <button type="button" aria-label="Close" className="btn btn-ghost btn-sm btn-square" onClick={onClose}>
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="px-6 py-5 max-h-[70vh] overflow-y-auto">{children}</div>
        {footer ? <div className="flex justify-end gap-2 px-6 py-4 border-t border-base-300">{footer}</div> : null}
      </div>
    </dialog>
  );
}


export function TagInput({
  value,
  onChange,
  placeholder,
}: {
  value: string[];
  onChange: (v: string[]) => void;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const v = raw.trim();
    if (!v) return;
    if (!value.includes(v)) onChange([...value, v]);
    setDraft("");
  };
  return (
    <div className="flex flex-wrap items-center gap-1.5 w-full px-2 py-1.5 rounded-xl bg-base-200/50 border border-base-300 focus-within:border-primary/50 min-h-[2.5rem]">
      {value.map((v) => (
        <span key={v} className="inline-flex items-center gap-1 badge badge-neutral badge-sm rounded-lg px-2 py-1.5">
          {v}
          <button
            type="button"
            aria-label={"Remove " + v}
            className="btn btn-ghost btn-xs btn-square p-0 h-3.5 min-h-0 w-3.5 rounded"
            onClick={() => onChange(value.filter((x) => x !== v))}
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" strokeWidth="2.5" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
        </span>
      ))}
      <input
        type="text"
        value={draft}
        placeholder={value.length ? "" : placeholder} aria-label={value.length ? "" : placeholder}
        className="flex-1 min-w-[6rem] bg-transparent outline-none text-sm px-1 py-0.5"
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add(draft);
          } else if (e.key === "Backspace" && !draft && value.length) {
            onChange(value.slice(0, -1));
          }
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => add(draft)}
      />
    </div>
  );
}
