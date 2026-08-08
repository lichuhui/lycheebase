// @ts-nocheck
// Inlined by layout.tsx — native interactivity (see interactions.js for docs).
export const INTERACTIONS_JS = `
// @ts-nocheck
// Native interactivity layer — Mountaineer's SSR hydration is broken in this
// dependency combo (bundler emits \`i().hydrateRoot\` against react-dom/client's
// named exports → "hydrateRoot is not a function"), so React onClick/useState
// never attach. These tiny vanilla handlers drive the shell interactions
// (theme, sidebar collapse, dropdowns, tenant switch, multi-tabs, fullscreen,
// global search) directly on the DOM. Component markup exposes data-* hooks.
// This script runs once on load.
//
// NOTE: this file is the source of truth; lib/interactions.ts holds a
// transpiled copy inlined by app/layout.tsx — keep both in sync.

(() => {
  function $all(sel, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(sel));
  }

  // ---- theme (dark / light / system) ----
  function resolveTheme(mode) {
    if (mode === "system") {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    return mode;
  }
  function applyTheme(mode) {
    document.documentElement.setAttribute("data-theme", resolveTheme(mode));
    localStorage.setItem("lb_theme", mode);
    $all("[data-theme-icon]").forEach((icon) => {
      icon.style.display = icon.getAttribute("data-theme-icon") === mode ? "" : "none";
    });
  }
  let savedTheme = localStorage.getItem("lb_theme") || "system";
  applyTheme(savedTheme);
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-theme-toggle]");
    if (!t) return;
    const order = ["light", "dark", "system"];
    const next = order[(order.indexOf(savedTheme) + 1) % order.length];
    savedTheme = next;
    applyTheme(next);
  });
  // theme set (dropdown: pick a specific theme)
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-theme-set]");
    if (!t) return;
    savedTheme = t.getAttribute("data-theme-set");
    applyTheme(savedTheme);
  });
  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      if (savedTheme === "system") applyTheme("system");
    });
  }

  // ---- language (en / zh) ----
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-lang]");
    if (!t) return;
    const locale = t.getAttribute("data-lang");
    localStorage.setItem("lb_locale", locale);
    window.location.reload();
  });

  // ---- sidebar collapse ----
  // The script runs before SSR markup is in the DOM, so resolve the aside
  // lazily inside handlers (a top-level querySelector would be null here).
  function getAside() {
    return document.querySelector("aside[data-sidebar]");
  }
  function applyCollapsed(collapsed) {
    const aside = getAside();
    if (!aside) return;
    aside.classList.toggle("w-16", collapsed);
    aside.classList.toggle("w-60", !collapsed);
    localStorage.setItem("lb_sidebar", collapsed ? "collapsed" : "expanded");
    $all("[data-collapse-text]", aside).forEach((el) => {
      el.style.display = collapsed ? "none" : "";
    });
  }
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-sidebar-toggle]");
    if (!t) return;
    const aside = getAside();
    applyCollapsed(!aside.classList.contains("w-16"));
  });
  document.addEventListener("DOMContentLoaded", () => {
    if (localStorage.getItem("lb_sidebar") === "collapsed") applyCollapsed(true);
  });

  // ---- dropdowns ----
  document.addEventListener("click", (e) => {
    const trigger = e.target.closest?.("[data-dropdown-trigger]");
    $all("[data-dropdown-menu]").forEach((menu) => {
      const owner = menu.closest("[data-dropdown]");
      if (!trigger || !owner || !owner.contains(menu) || !owner.contains(trigger)) {
        menu.style.display = "none";
      }
    });
    if (trigger) {
      const menu = trigger.closest("[data-dropdown]").querySelector("[data-dropdown-menu]");
      const open = menu.style.display !== "none";
      menu.style.display = open ? "none" : "block";
    }
  });

  // ---- tenant switch ----
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-switch-account]");
    if (!t) return;
    fetch("/api/v1/accounts/switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ id: t.getAttribute("data-switch-account") }),
    }).then((r) => {
      if (r.ok) window.location.reload();
    });
  });

  // ---- sign out ----
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-signout]");
    if (t) window.location.href = "/auth/logout";
  });

  // ---- fullscreen ----
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-fullscreen]");
    if (!t) return;
    if (document.fullscreenElement) {
      document.exitFullscreen?.();
    } else {
      document.documentElement.requestFullscreen?.();
    }
  });

  // ---- global search (Enter → /records?search=) ----
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches?.("[data-global-search]")) {
      const q = e.target.value.trim();
      if (q) window.location.href = "/records?search=" + encodeURIComponent(q);
    }
  });

  // ---- multi-tabs (localStorage-backed, native DOM) ----
  const TABS_KEY = "lb_tabs";
  function getTabs() {
    try {
      return JSON.parse(localStorage.getItem(TABS_KEY) || "[]");
    } catch (_) {
      return [];
    }
  }
  function saveTabs(tabs) {
    localStorage.setItem(TABS_KEY, JSON.stringify(tabs));
  }
  function tabLabel(href) {
    // 优先从 sidebar 菜单取 SSR 渲染的本地化 label；失败则用路径最后一段
    const a = document.querySelector(\`aside a[href="\${href}"]\`);
    if (a && a.textContent.trim()) return a.textContent.trim();
    const seg = decodeURIComponent(href.split("/").filter(Boolean).pop() || "");
    return seg ? seg.charAt(0).toUpperCase() + seg.slice(1).replace(/_/g, " ") : "Dashboard";
  }
  function renderTabs() {
    const bar = document.querySelector("[data-tabs]");
    if (!bar) return;
    const tabs = getTabs();
    const current = window.location.pathname;
    const frag = document.createDocumentFragment();
    tabs.forEach((tab) => {
      const active = tab.href === current;
      const item = document.createElement("div");
      item.className =
        "group flex shrink-0 items-center gap-0.5 rounded-md py-1 pl-2.5 pr-1 text-xs " +
        (active ? "bg-base-200 font-medium" : "text-base-content/60 hover:bg-base-200/60");
      const a = document.createElement("a");
      a.href = tab.href;
      a.textContent = tab.label;
      a.className = "whitespace-nowrap";
      const close = document.createElement("button");
      close.type = "button";
      close.className = "rounded p-0.5 opacity-40 hover:opacity-100 hover:bg-base-300";
      close.textContent = "×";
      close.title = "Close";
      close.setAttribute("data-tab-close", tab.href);
      item.appendChild(a);
      item.appendChild(close);
      frag.appendChild(item);
    });
    bar.innerHTML = "";
    bar.appendChild(frag);
  }
  function pushTab(href) {
    const tabs = getTabs();
    if (!tabs.some((t) => t.href === href)) {
      tabs.push({ href, label: tabLabel(href) });
      saveTabs(tabs);
      renderTabs();
    }
  }
  // 点击 sidebar 导航链接 → 新增标签页（浏览器默认导航继续）
  document.addEventListener("click", (e) => {
    const link = e.target.closest?.("aside a[href^='/']");
    if (!link) return;
    pushTab(link.getAttribute("href"));
  });
  // 关闭当前标签
  document.addEventListener("click", (e) => {
    const close = e.target.closest?.("[data-tab-close]");
    if (!close) return;
    e.preventDefault();
    const href = close.getAttribute("data-tab-close");
    const tabs = getTabs().filter((t) => t.href !== href);
    saveTabs(tabs);
    renderTabs();
    if (window.location.pathname === href) {
      const next = tabs[tabs.length - 1] || { href: "/dashboard" };
      window.location.href = next.href;
    }
  });
  // 关闭其它（保留当前）
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-tab-close-others]");
    if (!t) return;
    const current = window.location.pathname;
    saveTabs([{ href: current, label: tabLabel(current) }]);
    renderTabs();
  });
  // 关闭全部 → 回到 dashboard
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-tab-close-all]");
    if (!t) return;
    saveTabs([]);
    renderTabs();
    window.location.href = "/dashboard";
  });
  // 首次进入：把当前页作为第一个标签；否则恢复已有标签
  document.addEventListener("DOMContentLoaded", () => {
    const cur = window.location.pathname;
    if (getTabs().length === 0) pushTab(cur);
    else renderTabs();
  });

  // ---- account / user data (React never hydrates, so fetch natively) ----
  function postJson(path) {
    return fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: "{}",
    }).then((r) => (r.ok ? r.json() : null));
  }
  document.addEventListener("DOMContentLoaded", () => {
    postJson("/api/v1/accounts/list").then((d) => {
      if (!d || !d.accounts || !d.accounts.length) return;
      const current = d.accounts.find((a) => a.is_default) || d.accounts[0];
      const nameEl = document.querySelector("[data-account-name]");
      if (nameEl) nameEl.textContent = current.name;
      const menu = document.querySelector("[data-account-menu]");
      if (menu) {
        menu.innerHTML = "";
        d.accounts.forEach((a) => {
          const li = document.createElement("li");
          const btn = document.createElement("button");
          btn.type = "button";
          btn.setAttribute("data-switch-account", a.id);
          btn.textContent = \`\${a.name}  \${a.code}\${a.is_default ? "  ✓" : ""}\`;
          li.appendChild(btn);
          menu.appendChild(li);
        });
      }
    });
    postJson("/api/v1/auth/me").then((d) => {
      if (!d || !d.email) return;
      const el = document.querySelector("[data-user-email]");
      if (el) el.textContent = d.email;
    });
  });
})();
`;
