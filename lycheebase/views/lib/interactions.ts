// @ts-nocheck
// Inlined by layout.tsx — native interactivity (see interactions.js for docs).
export const INTERACTIONS_JS = `
// @ts-nocheck
// Native interactivity layer — Mountaineer's SSR hydration is broken in this
// dependency combo (bundler emits \`i().hydrateRoot\` against react-dom/client's
// named exports → "hydrateRoot is not a function"), so React onClick/useState
// never attach. These tiny vanilla handlers drive the Naive Admin style shell
// (ui/dashboard.html): sidebar collapse, submenus, breadcrumbs/tabs, search
// modal, settings drawer, dropdowns, theme, tenant switch, fullscreen.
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
    $all(".settings-option[data-theme-set]").forEach((opt) => {
      opt.classList.toggle("active", opt.getAttribute("data-theme-set") === mode);
    });
  }
  let savedTheme = localStorage.getItem("lb_theme") || "dark";
  applyTheme(savedTheme);
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-theme-toggle]");
    if (!t) return;
    const order = ["dark", "light", "system"];
    const next = order[(order.indexOf(savedTheme) + 1) % order.length];
    savedTheme = next;
    applyTheme(next);
  });
  // theme set (settings drawer: light / dark / system)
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

  // ---- language ----
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-lang]");
    if (!t) return;
    localStorage.setItem("lb_locale", t.getAttribute("data-lang"));
    window.location.reload();
  });

  // ---- sidebar collapse (Naive Admin: .sidebar.collapsed) ----
  function getAside() {
    return document.querySelector("aside.sidebar");
  }
  function applyCollapsed(collapsed) {
    const aside = getAside();
    if (!aside) return;
    aside.classList.toggle("collapsed", collapsed);
    localStorage.setItem("lb_sidebar", collapsed ? "collapsed" : "expanded");
  }
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-sidebar-toggle]");
    if (!t) return;
    const aside = getAside();
    applyCollapsed(!aside.classList.contains("collapsed"));
  });
  document.addEventListener("DOMContentLoaded", () => {
    if (localStorage.getItem("lb_sidebar") === "collapsed") applyCollapsed(true);
  });

  // ---- submenu toggle ----
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-submenu-toggle]");
    if (!t) return;
    t.classList.toggle("active");
    const arrow = t.querySelector(".menu-item-arrow");
    if (arrow) arrow.classList.toggle("open");
    const sub = t.nextElementSibling;
    if (sub && sub.classList.contains("submenu")) sub.classList.toggle("open");
  });

  // ---- header dropdowns (language / user) ----
  function closeDropdowns(except) {
    $all(".lang-dropdown, .user-dropdown").forEach((m) => {
      if (m !== except) m.classList.remove("open");
    });
  }
  document.addEventListener("click", (e) => {
    const langBtn = e.target.closest?.("[data-lang-open]");
    const userBtn = e.target.closest?.("[data-user-open]");
    const inMenu = e.target.closest?.(".lang-dropdown, .user-dropdown");
    if (langBtn) {
      closeDropdowns(document.querySelector(".lang-dropdown"));
      document.querySelector(".lang-dropdown")?.classList.toggle("open");
    } else if (userBtn) {
      closeDropdowns(document.querySelector(".user-dropdown"));
      document.querySelector(".user-dropdown")?.classList.toggle("open");
    } else if (!inMenu) {
      closeDropdowns(null);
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

  // ---- search modal ----
  function openSearch() {
    document.querySelector("[data-search-modal]")?.classList.add("open");
    const input = document.querySelector("[data-global-search]");
    if (input) setTimeout(() => input.focus(), 50);
  }
  function closeSearch() {
    document.querySelector("[data-search-modal]")?.classList.remove("open");
  }
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-search-open]");
    if (t) {
      openSearch();
      return;
    }
    if (e.target.closest?.("[data-search-modal]") === e.target) closeSearch();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeSearch();
      closeSettings();
    }
    // Enter in search input → 跳记录搜索
    if (e.key === "Enter" && e.target.matches?.("[data-global-search]")) {
      const q = e.target.value.trim();
      if (q) window.location.href = "/records?search=" + encodeURIComponent(q);
    }
  });
  // Ctrl/Cmd+K 打开搜索
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openSearch();
    }
  });

  // ---- settings drawer ----
  function openSettings() {
    document.querySelector("[data-settings-drawer]")?.classList.add("open");
    document.querySelector("[data-settings-overlay]")?.classList.add("open");
  }
  function closeSettings() {
    document.querySelector("[data-settings-drawer]")?.classList.remove("open");
    document.querySelector("[data-settings-overlay]")?.classList.remove("open");
  }
  document.addEventListener("click", (e) => {
    const openBtn = e.target.closest?.("[data-settings-open]");
    const closeBtn = e.target.closest?.("[data-settings-close]");
    const overlay = e.target.closest?.("[data-settings-overlay]");
    if (openBtn) openSettings();
    else if (closeBtn || overlay) closeSettings();
  });

  // ---- settings toggles (tabs / breadcrumbs visibility) ----
  document.addEventListener("change", (e) => {
    const t = e.target.closest?.("[data-setting]");
    if (!t) return;
    const key = t.getAttribute("data-setting");
    const on = t.checked;
    localStorage.setItem("lb_setting_" + key, on ? "1" : "0");
    if (key === "tabs") {
      const bar = document.querySelector(".tabs-bar");
      if (bar) bar.style.display = on ? "" : "none";
    }
    if (key === "breadcrumbs") {
      const bc = document.querySelector("[data-breadcrumbs]");
      if (bc) bc.style.display = on ? "" : "none";
    }
  });
  document.addEventListener("DOMContentLoaded", () => {
    if (localStorage.getItem("lb_setting_tabs") === "0") {
      const bar = document.querySelector(".tabs-bar");
      if (bar) bar.style.display = "none";
      const t = document.querySelector('[data-setting="tabs"]');
      if (t) t.checked = false;
    }
    if (localStorage.getItem("lb_setting_breadcrumbs") === "0") {
      const bc = document.querySelector("[data-breadcrumbs]");
      if (bc) bc.style.display = "none";
      const t = document.querySelector('[data-setting="breadcrumbs"]');
      if (t) t.checked = false;
    }
  });

  // ---- theme color (visual only) ----
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-theme-color]");
    if (!t) return;
    $all("[data-theme-color]").forEach((c) => c.classList.remove("active"));
    t.classList.add("active");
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
      item.className = "tab-item" + (active ? " active" : "");
      const a = document.createElement("a");
      a.href = tab.href;
      a.textContent = tab.label;
      a.style.textDecoration = "none";
      a.style.color = "inherit";
      const close = document.createElement("span");
      close.className = "tab-close";
      close.textContent = "×";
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
  // 点击 sidebar 菜单项 → 新增标签页
  document.addEventListener("click", (e) => {
    const link = e.target.closest?.("aside a[href^='/']");
    if (!link) return;
    pushTab(link.getAttribute("href"));
  });
  // 关闭标签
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
  // 关闭其它 / 关闭全部 —— tabs 右键菜单与快捷键（Ctrl+W）
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "w") {
      e.preventDefault();
      const current = window.location.pathname;
      const tabs = getTabs().filter((t) => t.href !== current);
      saveTabs(tabs);
      renderTabs();
      const next = tabs[tabs.length - 1] || { href: "/dashboard" };
      window.location.href = next.href;
    }
  });
  // 首次进入：把当前页作为第一个标签；否则恢复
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
    });
    postJson("/api/v1/auth/me").then((d) => {
      if (!d || !d.email) return;
      const avatar = document.querySelector("[data-user-avatar]");
      if (avatar) avatar.textContent = (d.email || "U").charAt(0).toUpperCase();
    });
  });
})();
`;
