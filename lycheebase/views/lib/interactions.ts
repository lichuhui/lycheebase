// @ts-nocheck
// Inlined by layout.tsx — native interactivity (see interactions.js for docs).
export const INTERACTIONS_JS = `
// @ts-nocheck
// Native interactivity layer — Vben Admin clone (ui/vben-k3-复刻.html).
// Mountaineer's SSR hydration is broken in this dependency combo, so React
// onClick/useState never attach. All shell behavior is vanilla JS: menus
// (collapse/flyout/accordion), multi-tabs (+ right-click ops, pin, close
// others), breadcrumbs, ⌘K search, settings drawer (theme mode/color/UI
// toggles), notifications, lock screen, profile popover, confirm + toast.
//
// NOTE: this file is the source of truth; lib/interactions.ts holds a
// transpiled copy inlined by app/layout.tsx — keep both in sync.

(() => {
  // ============ 提前应用主题/折叠/主题色（body 顶部同步执行，消除导航闪动） ============
  try {
    const lbC = JSON.parse(localStorage.getItem("lb_vben_config") || "{}");
    let th = lbC.theme || "dark";
    if (th === "system") {
      th = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    document.documentElement.setAttribute("data-theme", th);
    if (lbC.color) {
      document.documentElement.style.setProperty("--color-primary", lbC.color);
      document.documentElement.style.setProperty("--p", lbC.color);
    }
    if (lbC.collapsed) document.documentElement.classList.add("lb-pre-collapsed");
  } catch (_) {}
  function $all(s, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(s));
  }
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];

  // ================= 菜单数据（id = href，label 用内联词典） =================
  const MENUS = [
    { group: "g_overview" },
    { id: "/dashboard" },
    { id: "/analytics" },
    { id: "/notifications" },
    { group: "g_data" },
    { id: "/collections", children: ["/records", "/builder", "/migrations", "/data_export"] },
    { group: "g_access" },
    { id: "/users" },
    { id: "/roles" },
    { id: "/permissions" },
    { id: "/groups" },
    { id: "/security" },
    { id: "/audit" },
    { group: "g_automation" },
    { id: "/workflows" },
    { id: "/hooks" },
    { id: "/custom_endpoints" },
    { id: "/webhooks" },
    { id: "/scheduled_tasks" },
    { group: "g_system" },
    { id: "/macros" },
    { id: "/api_keys" },
    { id: "/email_templates" },
    { id: "/workers" },
    { id: "/configuration" },
    { group: "g_account" },
    { id: "/accounts" },
    { id: "/profile" },
    { id: "/api_docs" },
  ];
  const GROUP_OF = {};
  MENUS.forEach((m) => {
    if (m.group) return;
    GROUP_OF[m.id] = m.id;
    (m.children || []).forEach((c) => (GROUP_OF[c] = m.id));
  });

  const T = {
    zh: {
      g_overview: "概览",
      g_data: "数据",
      g_access: "访问控制",
      g_automation: "自动化",
      g_system: "系统",
      g_account: "账户",
      "/dashboard": "仪表盘",
      "/analytics": "分析页",
      "/notifications": "通知",
      "/collections": "集合",
      "/records": "记录",
      "/builder": "集合构建器",
      "/migrations": "迁移",
      "/data_export": "数据导出",
      "/users": "用户",
      "/roles": "角色",
      "/permissions": "权限",
      "/groups": "分组",
      "/security": "安全",
      "/audit": "审计",
      "/workflows": "工作流",
      "/hooks": "钩子",
      "/custom_endpoints": "自定义端点",
      "/webhooks": "Webhooks",
      "/scheduled_tasks": "定时任务",
      "/macros": "宏",
      "/api_keys": "API 密钥",
      "/email_templates": "邮件模板",
      "/workers": "工作线程",
      "/configuration": "配置",
      "/accounts": "账户管理",
      "/profile": "个人资料",
      "/api_docs": "API 文档",
    },
    en: {
      g_overview: "Overview",
      g_data: "Data",
      g_access: "Access",
      g_automation: "Automation",
      g_system: "System",
      g_account: "Account",
      "/dashboard": "Dashboard",
      "/analytics": "Analytics",
      "/notifications": "Notifications",
      "/collections": "Collections",
      "/records": "Records",
      "/builder": "Builder",
      "/migrations": "Migrations",
      "/data_export": "Data Export",
      "/users": "Users",
      "/roles": "Roles",
      "/permissions": "Permissions",
      "/groups": "Groups",
      "/security": "Security",
      "/audit": "Audit",
      "/workflows": "Workflows",
      "/hooks": "Hooks",
      "/custom_endpoints": "Custom Endpoints",
      "/webhooks": "Webhooks",
      "/scheduled_tasks": "Scheduled Tasks",
      "/macros": "Macros",
      "/api_keys": "API Keys",
      "/email_templates": "Email Templates",
      "/workers": "Workers",
      "/configuration": "Configuration",
      "/accounts": "Accounts",
      "/profile": "Profile",
      "/api_docs": "API Docs",
    },
  };
  const t = (k) => (T[state.lang] && T[state.lang][k]) || T.zh[k] || k;

  // ================= 状态 / 配置持久化 =================
  const DEFAULTS = {
    theme: "dark",
    color: "#2d8cf0",
    collapsed: false,
    accordion: false,
    showTabs: true,
    showCrumb: true,
    showFooter: true,
    gray: false,
    weak: false,
    lang: "zh",
  };
  const state = { ...DEFAULTS, lang: (localStorage.getItem("lb_locale") || "zh"), expanded: {}, locked: false, contentFull: false, mobileOpen: false };
  const CFG_KEY = "lb_vben_config";
  function saveConfig() {
    const c = {};
    Object.keys(DEFAULTS).forEach((k) => (c[k] = state[k]));
    localStorage.setItem(CFG_KEY, JSON.stringify(c));
  }
  function loadConfig() {
    try {
      const c = JSON.parse(localStorage.getItem(CFG_KEY) || "{}");
      Object.keys(DEFAULTS).forEach((k) => {
        if (c[k] !== undefined) state[k] = c[k];
      });
    } catch (e) {}
  }
  loadConfig();

  // ================= 工具 =================
  function toast(msg, type = "info") {
    const box = $("#toastBox");
    if (!box) return;
    const el = document.createElement("div");
    el.className = \`alert alert-\${type} shadow-lg py-2 px-4 text-sm w-auto fade-in\`;
    el.innerHTML = \`<span>\${msg}</span>\`;
    box.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity .3s";
      setTimeout(() => el.remove(), 300);
    }, 2400);
  }
  let confirmResolver = null;
  function confirmDialog(text) {
    return new Promise((resolve) => {
      confirmResolver = resolve;
      $("#confirmTitle").textContent = "提示";
      $("#confirmText").textContent = text;
      $("#confirmModal").classList.remove("hidden");
    });
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("#confirmOk")) {
      $("#confirmModal").classList.add("hidden");
      confirmResolver?.(true);
    }
    if (e.target.closest("#confirmCancel")) {
      $("#confirmModal").classList.add("hidden");
      confirmResolver?.(false);
    }
  });

  function findMenu(id) {
    for (const m of MENUS) {
      if (m.id === id) return m;
      for (const c of m.children || []) if (c === id) return m;
    }
    return null;
  }
  function pathOf(id) {
    for (const m of MENUS) {
      if (m.group) continue;
      if (m.id === id) {
        const gi = MENUS.findIndex((x) => x === m);
        const g = [...MENUS.slice(0, gi)].reverse().find((x) => x.group);
        return [g ? g.group : "", m.id];
      }
      for (const c of m.children || []) {
        if (c === id) {
          return [m.id, c];
        }
      }
    }
    return [id];
  }
  const flatLeaves = () => {
    const out = [];
    MENUS.forEach((m) => {
      if (m.group) return;
      if (m.children) m.children.forEach((c) => out.push(c));
      else out.push(m.id);
    });
    return out;
  };

  // ================= 主题 =================
  function resolveTheme(mode) {
    if (mode === "system") {
      return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    }
    return mode;
  }
  function applyTheme() {
    const mode = state.theme;
    document.documentElement.setAttribute("data-theme", resolveTheme(mode));
    $all("[data-theme-icon]").forEach((icon) => {
      icon.style.display = icon.getAttribute("data-theme-icon") === mode ? "" : "none";
    });
    $$(".theme-mode-btn").forEach((b) =>
      b.classList.toggle("btn-primary", b.dataset.themeSet === mode),
    );
  }
  function applyColor() {
    // 主题色 → 覆盖 daisyUI primary 变量（vben 行为）
    document.documentElement.style.setProperty("--color-primary", state.color);
    document.documentElement.style.setProperty("--p", state.color);
    $$("#colorPresets .color-dot").forEach((d) => {
      const on = d.dataset.color === state.color;
      d.classList.toggle("ring-2", on);
      d.classList.toggle("ring-base-content", on);
    });
  }
  const PRESETS = ["#2d8cf0", "#5b8ff9", "#13c2c2", "#52c41a", "#fa8c16", "#f5222d", "#722ed1"];
  function renderPresets() {
    $("#colorPresets").innerHTML = PRESETS.map(
      (c) =>
        \`<button type="button" class="color-dot w-6 h-6 rounded-full transition hover:scale-110 \${c === state.color ? "ring-2 ring-base-content" : ""}" style="background:\${c}" data-color="\${c}"></button>\`,
    ).join("");
  }
  const TOGGLES = [
    { key: "collapsed", zh: "折叠菜单", en: "Collapse sidebar" },
    { key: "accordion", zh: "手风琴模式", en: "Accordion menu" },
    { key: "showTabs", zh: "显示多标签", en: "Show tabs" },
    { key: "showCrumb", zh: "显示面包屑", en: "Show breadcrumb" },
    { key: "showFooter", zh: "显示页脚", en: "Show footer" },
    { key: "gray", zh: "灰色模式", en: "Gray mode" },
    { key: "weak", zh: "色弱模式", en: "Color weak mode" },
  ];
  function renderToggles() {
    $("#settingToggles").innerHTML = TOGGLES.map(
      (g) => \`
      <label class="flex items-center justify-between py-1.5 cursor-pointer">
        <span>\${state.lang === "zh" ? g.zh : g.en}</span>
        <input type="checkbox" class="toggle toggle-primary toggle-sm" data-key="\${g.key}" \${state[g.key] ? "checked" : ""}>
      </label>\`,
    ).join("");
    $$("#settingToggles input").forEach(
      (i) =>
        (i.onchange = () => {
          state[i.dataset.key] = i.checked;
          saveConfig();
          applyUiSwitches();
        }),
    );
  }
  function applyUiSwitches() {
    document.documentElement.classList.toggle("gray-mode", state.gray);
    document.documentElement.classList.toggle("weak-mode", state.weak);
    $("#tabsBar").style.display = state.showTabs ? "" : "none";
    $("#breadcrumb").style.display = state.showCrumb ? "" : "none";
    $("#footer").style.display = state.showFooter ? "" : "none";
    if (state.collapsed) applyCollapsed(true);
  }

  // ================= 侧栏折叠 + 子菜单 + flyout =================
  function applyCollapsed(collapsed) {
    const sb = $("#sidebar");
    if (!sb) return;
    state.collapsed = collapsed;
    const wide = collapsed && innerWidth >= 1024;
    sb.classList.toggle("collapsed", wide);
    sb.style.width = wide ? "var(--sidebar-w-c)" : "var(--sidebar-w)";
    document.documentElement.classList.toggle("lb-pre-collapsed", wide);
    const lt = $("#logoText");
    if (lt) lt.style.display = wide ? "none" : "";
    saveConfig();
    if (!collapsed) hideFlyout();
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("#collapseBtn")) {
      if (innerWidth < 1024) {
        state.mobileOpen ? closeMobileSidebar() : openMobileSidebar();
      } else {
        applyCollapsed(!state.collapsed);
      }
    }
    if (e.target.closest("#sidebarMask")) closeMobileSidebar();
  });
  function openMobileSidebar() {
    state.mobileOpen = true;
    $("#sidebar").classList.remove("-translate-x-full");
    $("#sidebarMask").classList.remove("hidden");
  }
  function closeMobileSidebar() {
    state.mobileOpen = false;
    if (innerWidth < 1024) $("#sidebar").classList.add("-translate-x-full");
    $("#sidebarMask").classList.add("hidden");
  }

  // 子菜单展开/收起（SSR 结构：button[data-submenu-toggle] + .submenu）
  function syncSubmenus() {
    const current = location.pathname;
    $$("#menuBox [data-submenu-toggle]").forEach((btn) => {
      const host = btn.parentElement;
      const sub = btn.nextElementSibling;
      if (!sub || !sub.classList.contains("submenu")) return;
      const activeChild = sub.querySelector(".menu-item.active");
      if (state.expanded[host.dataset.group] === undefined) {
        state.expanded[host.dataset.group] = !!activeChild;
      }
      sub.style.maxHeight = state.expanded[host.dataset.group] ? \`\${sub.scrollHeight}px\` : "0";
    });
  }
  document.addEventListener("click", (e) => {
    const btn = e.target.closest?.("[data-submenu-toggle]");
    if (!btn) return;
    const host = btn.parentElement;
    const sub = btn.nextElementSibling;
    if (state.collapsed || innerWidth < 1024) return;
    if (state.accordion) {
      Object.keys(state.expanded).forEach((k) => (state.expanded[k] = false));
    }
    state.expanded[host.dataset.group] = !state.expanded[host.dataset.group];
    saveConfig();
    $$("#menuBox [data-submenu-toggle]").forEach((b) => {
      const s = b.nextElementSibling;
      if (!s || !s.classList.contains("submenu")) return;
      s.style.maxHeight = state.expanded[b.parentElement.dataset.group]
        ? \`\${s.scrollHeight}px\`
        : "0";
    });
  });

  // 折叠态 flyout（hover 显示子菜单）
  let flyHideTimer = null;
  function showFlyout(anchorEl, items, title) {
    if (!state.collapsed || innerWidth < 1024) return;
    clearTimeout(flyHideTimer);
    const f = $("#menuFlyout");
    f.innerHTML =
      (title ? \`<div class="flyout-title">\${title}</div>\` : "") +
      items
        .map(
          (it) =>
            \`<a href="\${it}" class="menu-item" data-flyout-nav="\${it}"><span class="mi-text">\${t(it)}</span></a>\`,
        )
        .join("");
    const r = anchorEl.getBoundingClientRect();
    f.classList.remove("hidden");
    const fh = f.offsetHeight;
    let top = r.top - 6;
    if (top + fh > innerHeight - 8) top = Math.max(8, innerHeight - fh - 8);
    f.style.top = \`\${top}px\`;
    f.style.left = \`\${r.right - 4}px\`;
  }
  function scheduleHideFlyout() {
    clearTimeout(flyHideTimer);
    flyHideTimer = setTimeout(hideFlyout, 350);
  }
  function hideFlyout() {
    $("#menuFlyout").classList.add("hidden");
  }
  document.addEventListener("mouseover", (e) => {
    const li = e.target.closest?.("#menuBox [data-submenu-toggle]");
    if (!li) return;
    const sub = li.nextElementSibling;
    if (!sub || !sub.classList.contains("submenu")) return;
    const items = [...sub.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    showFlyout(li, items, li.querySelector(".mi-text").textContent.trim());
  });
  document.addEventListener("mouseover", (e) => {
    if (e.target.closest?.("#menuFlyout")) clearTimeout(flyHideTimer);
  });
  document.addEventListener("mouseout", (e) => {
    if (e.target.closest?.("#menuFlyout")) {
      if (!e.relatedTarget?.closest?.("#menuFlyout, #menuBox")) hideFlyout();
      return;
    }
    if (e.relatedTarget?.closest?.("#menuFlyout")) return;
    if (e.target.closest?.("#menuBox")) scheduleHideFlyout();
  });

  // ============ 导航进度条（整页导航的顶部滑动条，缓解白屏闪动） ============
  let navBarEl = null;
  function navBar(show) {
    if (!navBarEl) {
      navBarEl = document.createElement("div");
      navBarEl.id = "navBar";
      document.body.appendChild(navBarEl);
    }
    navBarEl.style.display = show ? "block" : "none";
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.('a[href^="/"], a[href^="http"]');
    if (!a || a.target === "_blank" || a.hasAttribute("data-no-bar")) return;
    if (a.pathname === location.pathname) return;
    navBar(true);
  });
  window.addEventListener("load", () => navBar(false));

  // ================= 面包屑 =================
  function renderBreadcrumb() {
    const ids = pathOf(location.pathname).filter((id) => id.startsWith("/") && id !== "/dashboard");
    const home = \`<a href="/dashboard" class="opacity-50 hover:opacity-100 transition-colors">\${t("/dashboard")}</a>\`;
    const sep = \`<span class="opacity-30">/</span>\`;
    const parts = ids.map((id, i) => {
      const label = t(id);
      return i === ids.length - 1
        ? \`<span class="font-medium">\${label}</span>\`
        : \`<a href="\${id}" class="opacity-50 hover:opacity-100 transition-colors">\${label}</a>\${sep}\`;
    });
    $("#breadcrumb").innerHTML = home + (parts.length ? sep : "") + parts.join("");
  }

  // ================= 多标签页 =================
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
  function pushTab(href) {
    const tabs = getTabs();
    if (!tabs.some((x) => x.href === href)) {
      tabs.push({ href, label: t(href), pinned: false });
      saveTabs(tabs);
      renderTabs();
    }
  }
  function renderTabs() {
    const box = $("#tabsScroll");
    if (!box) return;
    const tabs = getTabs();
    const current = location.pathname;
    box.innerHTML = "";
    tabs.forEach((tab) => {
      const chip = document.createElement("div");
      chip.className = \`tab-chip\${tab.href === current ? " active" : ""}\`;
      chip.innerHTML = \`
        <span class="tab-dot"></span>
        <a href="\${tab.href}" class="whitespace-nowrap no-underline" style="color:inherit">\${(T[state.lang] && T[state.lang][tab.href]) || tab.label}</a>
        \${tab.pinned ? \`<span class="tab-pin" data-unpin="\${tab.href}" title="取消固定">\${ctxSvg("pin")}</span>\` : \`<span class="tab-close" data-close="\${tab.href}"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg></span>\`}
      \`;
      chip.onclick = (e) => {
        const c = e.target.closest("[data-close]");
        if (c) {
          e.preventDefault();
          e.stopPropagation();
          closeTab(c.dataset.close);
          return;
        }
        const p = e.target.closest("[data-unpin]");
        if (p) {
          e.preventDefault();
          e.stopPropagation();
          togglePin(p.dataset.unpin);
          return;
        }
      };
      chip.oncontextmenu = (e) => {
        e.preventDefault();
        openCtxMenu(e.clientX, e.clientY, tab.href);
      };
      box.appendChild(chip);
    });
    // 关闭其它 / 全部（右键 + tabActionMenu 共用）
    renderTabActions();
    updateScrollBtns();
  }
  // tabs 滚动按钮可用状态（无溢出/到边界时禁用）
  function updateScrollBtns() {
    const box = $("#tabsScroll");
    const L = $("#tabScrollL");
    const R = $("#tabScrollR");
    if (!box || !L || !R) return;
    const canL = box.scrollLeft > 0;
    const canR = box.scrollLeft + box.clientWidth < box.scrollWidth - 1;
    L.disabled = !canL;
    R.disabled = !canR;
  }
  // tabs 横向滚动按钮（点击两侧箭头平滑滚动）
  document.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-tab-scroll]");
    if (!b) return;
    $("#tabsScroll").scrollBy({
      left: Number.parseInt(b.dataset.tabScroll, 10) * 240,
      behavior: "smooth",
    });
  });
  function closeTab(id) {
    const tabs = getTabs();
    const i = tabs.findIndex((x) => x.href === id);
    if (i < 0 || tabs[i].pinned) return;
    const wasActive = location.pathname === id;
    tabs.splice(i, 1);
    saveTabs(tabs);
    if (wasActive) {
      const next = tabs[Math.min(i, tabs.length - 1)] || { href: "/dashboard" };
      window.location.href = next.href;
    } else {
      renderTabs();
    }
  }
  function closeTabs(dir, targetId) {
    const tabs = getTabs();
    const i = tabs.findIndex((x) => x.href === targetId);
    if (i < 0) return;
    const keep = (tb) => tb.pinned;
    let kept;
    if (dir === "left") kept = tabs.filter((tb, idx) => idx >= i || keep(tb));
    if (dir === "right") kept = tabs.filter((tb, idx) => idx <= i || keep(tb));
    if (dir === "other") kept = tabs.filter((tb, idx) => idx === i || keep(tb));
    if (dir === "all") kept = tabs.filter(keep);
    if (!kept.length) kept = [{ href: "/dashboard", label: t("/dashboard"), pinned: true }];
    saveTabs(kept);
    renderTabs();
  }
  function togglePin(id) {
    const tabs = getTabs();
    const tb = tabs.find((x) => x.href === id);
    if (tb) {
      tb.pinned = !tb.pinned;
      saveTabs(tabs);
      renderTabs();
    }
  }
  const CTX_ICONS = {
    refresh: '<path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/>',
    pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
    pinOff:
      '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/><path d="m2 2 20 20"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    chevL: '<path d="m15 18-6-6 6-6"/>',
    chevR: '<path d="m9 18 6-6-6-6"/>',
  };
  function ctxSvg(ic, size = 13) {
    return \`<svg width="\${size}" height="\${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="flex-none">\${CTX_ICONS[ic]}</svg>\`;
  }
  function ctxItems(targetId) {
    const tabs = getTabs();
    const i = tabs.findIndex((x) => x.href === targetId);
    const tb = tabs[i];
    return [
      { op: "refresh", label: "刷新当前", ic: "refresh", disabled: false },
      {
        op: "pin",
        label: tb?.pinned ? "取消固定" : "固定标签",
        ic: tb?.pinned ? "pinOff" : "pin",
        disabled: false,
      },
      { op: "close", label: "关闭当前", ic: "x", disabled: !!tb?.pinned },
      {
        op: "left",
        label: "关闭左侧",
        ic: "chevL",
        disabled: !tabs.slice(0, i).some((x) => !x.pinned),
      },
      {
        op: "right",
        label: "关闭右侧",
        ic: "chevR",
        disabled: !tabs.slice(i + 1).some((x) => !x.pinned),
      },
      {
        op: "other",
        label: "关闭其它",
        ic: "x",
        disabled: !tabs.some((x) => !x.pinned && x.href !== targetId),
      },
      { op: "all", label: "关闭全部", ic: "x", disabled: !tabs.some((x) => !x.pinned) },
    ];
  }
  function runCtxOp(op, targetId) {
    if (op === "refresh") window.location.reload();
    if (op === "pin") togglePin(targetId);
    if (op === "close") closeTab(targetId);
    if (["left", "right", "other", "all"].includes(op)) closeTabs(op, targetId);
  }
  function openCtxMenu(x, y, targetId) {
    const m = $("#ctxMenu");
    m.innerHTML = ctxItems(targetId)
      .map(
        (it, idx) =>
          \`<button type="button" class="ctx-item \${it.disabled ? "disabled" : ""}" data-i="\${idx}">\${ctxSvg(it.ic)}<span>\${it.label}</span></button>\`,
      )
      .join("");
    m.classList.remove("hidden");
    const mw = 170;
    const mh = m.offsetHeight || 280;
    let left = x;
    let top = y;
    if (left + mw > innerWidth - 8) left = innerWidth - mw - 8;
    if (top + mh > innerHeight - 8) top = innerHeight - mh - 8;
    m.style.left = \`\${left}px\`;
    m.style.top = \`\${top}px\`;
    m.querySelectorAll(".ctx-item").forEach((b) => {
      const item = ctxItems(targetId)[+b.dataset.i];
      if (!item) return;
      b.onclick = () => {
        m.classList.add("hidden");
        if (!item.disabled) runCtxOp(item.op, targetId);
      };
    });
  }
  function renderTabActions() {
    const current = location.pathname;
    $("#tabActionMenu").innerHTML = ctxItems(current)
      .map(
        (it, idx) =>
          \`<li><a class="flex items-center gap-2 \${it.disabled ? "pointer-events-none opacity-35" : ""}" data-i="\${idx}">\${ctxSvg(it.ic)}<span>\${it.label}</span></a></li>\`,
      )
      .join("");
    $$("#tabActionMenu a[data-i]").forEach((a) => {
      const item = ctxItems(current)[+a.dataset.i];
      if (item) a.onclick = () => runCtxOp(item.op, current);
    });
  }
  document.addEventListener("click", (e) => {
    if (!e.target.closest("#ctxMenu")) $("#ctxMenu").classList.add("hidden");
    // 点击 sidebar / flyout 菜单项 → 先记录标签页，再由浏览器默认导航
    const link = e.target.closest?.("#menuBox a[href^='/'], #menuFlyout a[href^='/']");
    if (link) pushTab(link.getAttribute("href"));
  });
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "w") {
      e.preventDefault();
      closeTab(location.pathname);
    }
  });

  // ================= 搜索（⌘K） =================
  let searchIdx = 0;
  function searchResults() {
    const q = $("#searchInput").value.trim().toLowerCase();
    return flatLeaves()
      .filter((id) => !q || t(id).toLowerCase().includes(q) || id.toLowerCase().includes(q))
      .slice(0, 8);
  }
  function renderSearch() {
    const list = searchResults();
    $("#searchResult").innerHTML = list.length
      ? list
          .map(
            (m, i) => \`<li class="\${i === searchIdx ? "bg-base-200" : ""} rounded-lg">
              <a href="\${m}" class="flex items-center gap-2 px-3 py-2 text-sm" data-search-nav="\${m}">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01"/></svg>
                \${t(m)}
              </a></li>\`,
          )
          .join("")
      : \`<li class="px-3 py-4 text-center text-sm opacity-50">无匹配结果</li>\`;
  }
  function openSearch() {
    $("#searchModal").classList.remove("hidden");
    $("#searchInput").value = "";
    searchIdx = 0;
    renderSearch();
    setTimeout(() => $("#searchInput").focus(), 30);
  }
  function closeSearch() {
    $("#searchModal").classList.add("hidden");
  }
  document.addEventListener("keydown", (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      openSearch();
    }
    if (e.key === "Escape") {
      closeSearch();
      closeSetting();
      if (state.contentFull) toggleContentFull();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.target.id !== "searchInput") return;
    const list = searchResults();
    if (e.key === "ArrowDown") {
      e.preventDefault();
      searchIdx = Math.min(searchIdx + 1, list.length - 1);
      renderSearch();
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      searchIdx = Math.max(searchIdx - 1, 0);
      renderSearch();
    }
    if (e.key === "Enter" && list[searchIdx]) {
      closeSearch();
      pushTab(list[searchIdx]);
      window.location.href = list[searchIdx];
    }
  });

  // ================= 设置抽屉 =================
  let settingTimer = null;
  function openSetting() {
    clearTimeout(settingTimer);
    $("#settingWrap").classList.remove("hidden");
    requestAnimationFrame(() => $("#settingPanel").classList.remove("translate-x-full"));
  }
  function closeSetting() {
    $("#settingPanel").classList.add("translate-x-full");
    clearTimeout(settingTimer);
    settingTimer = setTimeout(() => $("#settingWrap").classList.add("hidden"), 300);
  }

  // ================= 通知 =================
  const NOTICES = [
    { title: "系统更新", time: "5 分钟前" },
    { title: "新的审计事件", time: "1 小时前" },
    { title: "工作流执行完成", time: "3 小时前" },
  ];
  function renderNotices() {
    const box = $("#noticeList");
    if (!box) return;
    box.innerHTML = NOTICES.length
      ? NOTICES.map(
          (n) =>
            \`<li><a class="flex items-start gap-2"><span class="mt-1.5 w-1.5 h-1.5 rounded-full bg-primary flex-none"></span><span class="flex-1"><span class="block text-[13px]">\${n.title}</span><span class="block text-xs opacity-50">\${n.time}</span></span></a></li>\`,
        ).join("")
      : \`<li class="px-3 py-4 text-center text-sm opacity-50">暂无通知</li>\`;
  }

  // ================= 锁屏 =================
  let lockTimer = null;
  function lockScreen() {
    state.locked = true;
    $("#lockScreen").classList.remove("hidden");
    $("#lockScreen").classList.add("flex");
    tick();
    clearInterval(lockTimer);
    lockTimer = setInterval(tick, 1000);
  }
  function tick() {
    const d = new Date();
    $("#lockClock").textContent =
      \`\${String(d.getHours()).padStart(2, "0")}:\${String(d.getMinutes()).padStart(2, "0")}\`;
    $("#lockDate").textContent = d.toLocaleDateString("zh-CN", {
      year: "numeric",
      month: "long",
      day: "numeric",
      weekday: "long",
    });
  }
  function unlock() {
    if (!$("#unlockInput").value) {
      toast("请输入密码", "warning");
      return;
    }
    state.locked = false;
    $("#lockScreen").classList.add("hidden");
    $("#lockScreen").classList.remove("flex");
    $("#unlockInput").value = "";
    clearInterval(lockTimer);
    toast("屏幕已解锁");
  }
  document.addEventListener("keydown", (e) => {
    if (state.locked && e.key === "Enter") unlock();
    if (state.locked && e.key.toLowerCase() === "l" && (e.metaKey || e.ctrlKey)) e.preventDefault();
  });

  // ================= 个人资料弹出 =================
  function openProfile(from) {
    const w = $("#profileWrap");
    const p = $("#profilePanel");
    w.classList.remove("hidden");
    const pw = Math.min(330, innerWidth * 0.92);
    const ph = p.offsetHeight;
    let left;
    let top;
    if (from === "header") {
      const r = $("#profileBtn").getBoundingClientRect();
      left = Math.min(r.left, innerWidth - pw - 8);
      top = r.bottom + 8;
    } else {
      const r = $("#sidebarUserBtn").getBoundingClientRect();
      left = r.right + 8;
      if (left + pw > innerWidth - 8) left = innerWidth - pw - 8;
      top = r.top - 8;
    }
    if (top + ph > innerHeight - 8) top = innerHeight - ph - 8;
    p.style.left = \`\${left}px\`;
    p.style.top = \`\${Math.max(8, top)}px\`;
  }
  function closeProfile() {
    $("#profileWrap").classList.add("hidden");
  }
  document.addEventListener("click", (e) => {
    const openBtn = e.target.closest?.("[data-profile-open]");
    const closeBtn = e.target.closest?.("[data-profile-close]");
    if (openBtn) {
      openProfile(openBtn.dataset.profileOpen);
      return;
    }
    if (closeBtn) closeProfile();
  });
  $$("#profilePanel [data-profile-act]").forEach(
    (b) =>
      (b.onclick = () => {
        const act = b.dataset.profileAct;
        if (act === "settings") openSetting();
        if (act === "lock") lockScreen();
        if (act === "profile") window.location.href = "/profile";
        closeProfile();
      }),
  );

  // ================= 全屏 / 内容全屏 / 刷新 =================
  function applyFullIcon() {
    $("#fullBtn").innerHTML = document.fullscreenElement
      ? '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/></svg>'
      : '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>';
  }
  function toggleContentFull() {
    const m = $("#main");
    state.contentFull = !state.contentFull;
    if (state.contentFull) {
      m.classList.remove("p-4");
      m.classList.add("p-0");
      toast("内容区已全屏，按 Esc 或点击按钮退出");
    } else {
      m.classList.add("p-4");
      m.classList.remove("p-0");
    }
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-fullscreen]")) {
      if (document.fullscreenElement) document.exitFullscreen?.();
      else document.documentElement.requestFullscreen?.();
    }
    if (e.target.closest("[data-content-full]")) toggleContentFull();
    if (e.target.closest("[data-refresh]")) {
      const ic = $("#refreshIcon") || $("#tabRefreshBtn svg");
      if (ic) {
        ic.classList.remove("spin-once");
        void ic.offsetWidth;
        ic.classList.add("spin-once");
      }
      setTimeout(() => window.location.reload(), 250);
    }
    if (e.target.closest("[data-lock]")) lockScreen();
    if (e.target.closest("[data-unlock]")) unlock();
    if (e.target.closest("[data-reset-config]")) {
      Object.keys(DEFAULTS).forEach((k) => (state[k] = DEFAULTS[k]));
      saveConfig();
      toast("配置已重置");
      setTimeout(() => window.location.reload(), 400);
    }
    if (e.target.closest("[data-copy-config]")) {
      const c = {};
      Object.keys(DEFAULTS).forEach((k) => (c[k] = state[k]));
      navigator.clipboard?.writeText(JSON.stringify(c)).then(() => toast("配置已拷贝"));
    }
  });

  // ================= 主题 / 语言 / 搜索 / 设置按钮 =================
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-theme-toggle]")) {
      const order = ["dark", "light", "system"];
      state.theme = order[(order.indexOf(state.theme) + 1) % order.length];
      saveConfig();
      applyTheme();
    }
    if (e.target.closest("[data-theme-set]")) {
      state.theme = e.target.closest("[data-theme-set]").dataset.themeSet;
      saveConfig();
      applyTheme();
    }
    if (e.target.closest("[data-lang-open]")) {
        const dd = e.target.closest(".dropdown");
        if (dd) dd.classList.toggle("dropdown-open");
      } else if (!e.target.closest("[data-lang]") && !e.target.closest(".dropdown")) {
        document.querySelectorAll(".dropdown.dropdown-open").forEach((d) => d.classList.remove("dropdown-open"));
      }
      if (e.target.closest("[data-search-open]")) openSearch();
    if (e.target.closest("[data-search-close]")) closeSearch();
    if (e.target.closest("[data-settings-open]")) openSetting();
    if (e.target.closest("[data-settings-close]")) closeSetting();
    if (e.target.closest("[data-lang]")) {
      const lang = e.target.closest("[data-lang]").dataset.lang;
      state.lang = lang;
      localStorage.setItem("lb_locale", lang);
      saveConfig();
      window.location.reload();
    }
  });
  document.addEventListener("change", (e) => {
    if (e.target.matches?.("#colorPresets .color-dot")) return;
  });
  document.addEventListener("click", (e) => {
    const dot = e.target.closest?.(".color-dot");
    if (!dot) return;
    state.color = dot.dataset.color;
    saveConfig();
    applyColor();
  });

  // ================= 移动端 / 初始化 =================
  function initShell() {
    applyTheme();
    applyColor();
    renderPresets();
    renderToggles();
    applyUiSwitches();
    renderBreadcrumb();
    renderTabs();
    renderNotices();
    // 首次进入：当前页作为第一个标签
    if (getTabs().length === 0) pushTab(location.pathname);
    else renderTabs();
    syncSubmenus();
    const tsBox = $("#tabsScroll");
    if (tsBox) {
      tsBox.addEventListener("scroll", updateScrollBtns);
      window.addEventListener("resize", updateScrollBtns);
    }
    // 用户数据：lb_user 缓存优先（首帧即显示，无导航闪现），postJson 刷新并回写
    function applyUser(u) {
      if (!u) return;
      const nameEls = document.querySelectorAll(
        "[data-user-name], [data-user-name2], [data-profile-name], [data-lock-name]",
      );
      nameEls.forEach((el) => (el.textContent = u.name || ""));
      const emailEls = document.querySelectorAll(
        "[data-user-email], [data-user-email2], [data-profile-email]",
      );
      emailEls.forEach((el) => (el.textContent = u.email || ""));
    }
    try {
      const cachedUser = JSON.parse(localStorage.getItem("lb_user") || "null");
      if (cachedUser) applyUser(cachedUser);
    } catch (_) {}
    postJson("/api/v1/accounts/list").then((d) => {
      if (!d || !d.accounts || !d.accounts.length) return;
      const current = d.accounts.find((a) => a.is_default) || d.accounts[0];
      localStorage.setItem("lb_user", JSON.stringify({ name: current.name }));
      applyUser({ name: current.name });
    });
    postJson("/api/v1/auth/me").then((d) => {
      if (!d || !d.email) return;
      let prev = {};
      try {
        prev = JSON.parse(localStorage.getItem("lb_user") || "null") || {};
      } catch (_) {}
      localStorage.setItem("lb_user", JSON.stringify({ ...prev, email: d.email }));
      applyUser({ email: d.email });
    });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initShell);
  } else {
    initShell();
  }
  // React hydration (deferred module, concurrent) 用空 vdom 覆盖 JS 填充的
  // breadcrumb/tabs（mismatch → 清空），且 hydration 在 load 之后异步完成。
  // MutationObserver 在 React 替换 DOM 后重新填充（防抖 120ms，天然防循环——
  // 填充改 innerHTML 不触发 childList）；load 兜底。
const TRANSLATE = {
    "Name": "\u540d\u79f0",
    "Status": "\u72b6\u6001",
    "active": "\u542f\u7528",
    "Delete": "\u5220\u9664",
    "Create": "\u521b\u5efa",
    "Workflow": "\u5de5\u4f5c\u6d41",
    "Collection": "\u96c6\u5408",
    "Actions": "\u64cd\u4f5c",
    "Loading\u2026": "\u52a0\u8f7d\u4e2d\u2026",
    "inactive": "\u505c\u7528",
    "paused": "\u5df2\u6682\u505c",
    "Event": "\u4e8b\u4ef6",
    "Subject": "\u4e3b\u9898",
    "Collections": "\u96c6\u5408",
    "Action": "\u64cd\u4f5c",
    "Description": "\u63cf\u8ff0",
    "Created": "\u521b\u5efa\u65f6\u95f4",
    "Fields": "\u5b57\u6bb5",
    "Email": "\u90ae\u7bb1",
    "Role": "\u89d2\u8272",
    "Record": "\u8bb0\u5f55",
    "URL": "URL",
    "Events": "\u4e8b\u4ef6",
    "all": "\u5168\u90e8",
    "Body": "\u5185\u5bb9",
    "Slug": "\u6807\u8bc6",
    "No collections yet.": "\u6682\u65e0\u96c6\u5408\u3002",
    "Time": "\u65f6\u95f4",
    "Visibility": "\u53ef\u89c1\u6027",
    "public": "\u516c\u5f00",
    "private": "\u79c1\u6709",
    "API Keys": "API \u5bc6\u94a5",
    "Only the SHA-256 hash is stored. Prefix: lb_sk_": "\u4ec5\u5b58\u50a8 SHA-256 \u54c8\u5e0c\u3002\u524d\u7f00\uff1alb_sk_",
    "Issue": "\u7b7e\u53d1",
    "Scopes": "\u6743\u9650\u8303\u56f4",
    "revoked": "\u5df2\u540a\u9500",
    "Revoke": "\u540a\u9500",
    "No API keys yet.": "\u6682\u65e0 API \u5bc6\u94a5\u3002",
    "Collection Builder": "\u96c6\u5408\u6784\u5efa\u5668",
    "+ Field": "+ \u5b57\u6bb5",
    "Create collection": "\u521b\u5efa\u96c6\u5408",
    "Workers & Queue": "\u5de5\u4f5c\u8282\u70b9\u4e0e\u961f\u5217",
    "Queue depth": "\u961f\u5217\u6df1\u5ea6",
    "Workers": "\u5de5\u4f5c\u8282\u70b9",
    "Instances": "\u5b9e\u4f8b",
    "Schedules": "\u8ba1\u5212\u4efb\u52a1",
    "No workers connected (start \`lycheebase workflow-worker\`).": "\u65e0\u5de5\u4f5c\u8282\u70b9\u8fde\u63a5\uff08\u8fd0\u884c \`lycheebase workflow-worker\` \u542f\u52a8\uff09\u3002",
    "Worker": "\u5de5\u4f5c\u8282\u70b9",
    "Throughput/min": "\u541e\u5410\u91cf/\u5206\u949f",
    "Completed": "\u5df2\u5b8c\u6210",
    "Dequeue ms": "\u51fa\u961f\u8017\u65f6(ms)",
    "Handling ms": "\u5904\u7406\u8017\u65f6(ms)",
    "No workflow instances yet.": "\u6682\u65e0\u5de5\u4f5c\u6d41\u5b9e\u4f8b\u3002",
    "Count": "\u6570\u91cf",
    "Scheduled Tasks": "\u5b9a\u65f6\u4efb\u52a1",
    "Schedule": "\u8ba1\u5212",
    "Cron": "Cron",
    "enabled": "\u5df2\u542f\u7528",
    "No schedules yet.": "\u6682\u65e0\u8ba1\u5212\u4efb\u52a1\u3002",
    "Profile": "\u4e2a\u4eba\u8d44\u6599",
    "User ID": "\u7528\u6237 ID",
    "Account": "\u8d26\u6237",
    "Update password": "\u66f4\u65b0\u5bc6\u7801",
    "Accounts": "\u8d26\u6237",
    "Code": "\u7f16\u7801",
    "Mode": "\u6a21\u5f0f",
    "Default": "\u9ed8\u8ba4",
    "default": "\u9ed8\u8ba4",
    "Make default": "\u8bbe\u4e3a\u9ed8\u8ba4",
    "No memberships.": "\u6682\u65e0\u6210\u5458\u5173\u7cfb\u3002",
    "Roles & Permissions": "\u89d2\u8272\u4e0e\u6743\u9650",
    "Permission": "\u6743\u9650",
    "Granted": "\u5df2\u6388\u4e88",
    "No roles yet.": "\u6682\u65e0\u89d2\u8272\u3002",
    "Notifications": "\u901a\u77e5",
    "live": "\u5b9e\u65f6",
    "connecting": "\u8fde\u63a5\u4e2d",
    "Webhooks": "Webhooks",
    "No webhooks yet.": "\u6682\u65e0 Webhooks\u3002",
    "Email Templates": "\u90ae\u4ef6\u6a21\u677f",
    "Edit": "\u7f16\u8f91",
    "No templates yet.": "\u6682\u65e0\u6a21\u677f\u3002",
    "Save": "\u4fdd\u5b58",
    "Cancel": "\u53d6\u6d88",
    "Custom Endpoints": "\u81ea\u5b9a\u4e49\u7aef\u70b9",
    "off": "\u5173\u95ed",
    "No endpoints yet.": "\u6682\u65e0\u7aef\u70b9\u3002",
    "App Name": "\u5e94\u7528\u540d\u79f0",
    "Version": "\u7248\u672c",
    "View All": "\u67e5\u770b\u5168\u90e8",
    "Recent Activity": "\u6700\u8fd1\u6d3b\u52a8",
    "User": "\u7528\u6237",
    "No activity yet.": "\u6682\u65e0\u6d3b\u52a8\u3002",
    "Groups": "\u7528\u6237\u7ec4",
    "Add member": "\u6dfb\u52a0\u6210\u5458",
    "\u2014 select user \u2014": "\u2014 \u9009\u62e9\u7528\u6237 \u2014",
    "Add": "\u6dfb\u52a0",
    "No groups yet.": "\u6682\u65e0\u7528\u6237\u7ec4\u3002",
    "Automation": "\u81ea\u52a8\u5316",
    "Schedule name": "\u8ba1\u5212\u540d\u79f0",
    "Expression": "\u8868\u8fbe\u5f0f",
    "Migrations": "\u8fc1\u79fb",
    "Revision": "\u4fee\u8ba2\u53f7",
    "File": "\u6587\u4ef6",
    "applied": "\u5df2\u5e94\u7528",
    "pending": "\u5f85\u5904\u7406",
    "No migrations found.": "\u672a\u627e\u5230\u8fc1\u79fb\u3002",
    "Records Browser": "\u8bb0\u5f55\u6d4f\u89c8\u5668",
    "This collection has no user-defined fields.": "\u8be5\u96c6\u5408\u6ca1\u6709\u81ea\u5b9a\u4e49\u5b57\u6bb5\u3002",
    "No records.": "\u6682\u65e0\u8bb0\u5f55\u3002",
    "Next page \u2192": "\u4e0b\u4e00\u9875 \u2192",
    "Analytics": "\u5206\u6790",
    "Aggregate": "\u805a\u5408",
    "Group by": "\u5206\u7ec4\u4f9d\u636e",
    "\u2014 none \u2014": "\u2014 \u65e0 \u2014",
    "Run": "\u8fd0\u884c",
    "No rows.": "\u65e0\u7ed3\u679c\u884c\u3002",
    "API Reference": "API \u53c2\u8003",
    "collections": "\u96c6\u5408",
    "users": "\u7528\u6237",
    "api version": "API \u7248\u672c",
    "Method": "\u65b9\u6cd5",
    "Path": "\u8def\u5f84",
    "Purpose": "\u7528\u9014",
    "Workflows": "\u5de5\u4f5c\u6d41",
    "Run once": "\u8fd0\u884c\u4e00\u6b21",
    "No workflows registered.": "\u672a\u6ce8\u518c\u5de5\u4f5c\u6d41\u3002",
    "all statuses": "\u5168\u90e8\u72b6\u6001",
    "Refresh": "\u5237\u65b0",
    "Export JSON": "\u5bfc\u51fa JSON",
    "Error": "\u9519\u8bef",
    "error": "\u9519\u8bef",
    "Detail": "\u8be6\u60c5",
    "Requeue": "\u91cd\u65b0\u6392\u961f",
    "No invocations yet.": "\u6682\u65e0\u8c03\u7528\u8bb0\u5f55\u3002",
    "Load more": "\u52a0\u8f7d\u66f4\u591a",
    "Hooks": "\u94a9\u5b50",
    "No hooks yet.": "\u6682\u65e0\u94a9\u5b50\u3002",
    "Welcome to the LycheeBase admin console (M0 scaffold).": "\u6b22\u8fce\u4f7f\u7528 LycheeBase \u7ba1\u7406\u63a7\u5236\u53f0\u3002",
    "SQL Macros": "SQL \u5b8f",
    "SQL fragment": "SQL \u7247\u6bb5",
    "No macros yet.": "\u6682\u65e0\u5b8f\u3002",
    "Users": "\u7528\u6237",
    "No members.": "\u6682\u65e0\u6210\u5458\u3002",
    "Data Export": "\u6570\u636e\u5bfc\u51fa",
    "No collections.": "\u6682\u65e0\u96c6\u5408\u3002",
    "Security": "\u5b89\u5168",
    "disabled": "\u5df2\u7981\u7528",
    "No macros defined.": "\u672a\u5b9a\u4e49\u5b8f\u3002",
    "Permissions": "\u6743\u9650",
    "Roles granting": "\u6388\u4e88\u89d2\u8272",
    "Configuration": "\u914d\u7f6e",
    "Audit Logs": "\u5ba1\u8ba1\u65e5\u5fd7",
    "create": "\u521b\u5efa",
    "update": "\u66f4\u65b0",
    "delete": "\u5220\u9664",
    "No entries (audit requires the admin role).": "\u6682\u65e0\u8bb0\u5f55\uff08\u5ba1\u8ba1\u9700\u8981\u7ba1\u7406\u5458\u89d2\u8272\uff09\u3002",
    "Checksum": "\u6821\u9a8c\u548c",
    "+ Add field": "+ \u6dfb\u52a0\u5b57\u6bb5",
      "authentication required": "\u9700\u8981\u8eab\u4efd\u9a8c\u8bc1",
  "Unauthorized": "\u672a\u6388\u6743",
  "Forbidden": "\u7981\u6b62\u8bbf\u95ee",
  "Not found": "\u672a\u627e\u5230",
  "Bad request": "\u8bf7\u6c42\u65e0\u6548",
"Table": "\u8868",
    "Active": "\u6d3b\u8dc3",
  "Online": "\u5728\u7ebf",
  "System Overview": "\u7cfb\u7edf\u6982\u89c8",
  "Configured": "\u5df2\u914d\u7f6e",
  "Audit Events": "\u5ba1\u8ba1\u4e8b\u4ef6",
  "Recent Users": "\u6700\u8fd1\u7528\u6237",
  "Available": "\u53ef\u7528",
  "Download": "\u4e0b\u8f7d",
  "More": "\u66f4\u591a",
  "New Collection": "\u65b0\u5efa\u96c6\u5408",
  "Configure": "\u914d\u7f6e",
  "Overview": "\u6982\u89c8",
  "API Docs": "API \u6587\u6863",
  "trend": "\u8d8b\u52bf",
  "up": "\u4e0a\u5347",
  "down": "\u4e0b\u964d",
  "Recent": "\u6700\u8fd1",
  "Storage": "\u5b58\u50a8",
  "Quick Actions": "\u5feb\u6377\u64cd\u4f5c",
  "View Details": "\u67e5\u770b\u8be6\u60c5",
  "View": "\u67e5\u770b",
  "Details": "\u8be6\u60c5",
  "Records": "\u8bb0\u5f55",
  "Members": "\u6210\u5458",
  "Templates": "\u6a21\u677f",
  "Schedules": "\u8ba1\u5212",
  "Workflows": "\u5de5\u4f5c\u6d41",
  "Hooks": "\u94a9\u5b50",
  "Endpoints": "\u7aef\u70b9",
  "Macros": "\u5b8f",
  "Entries": "\u8bb0\u5f55",
  "New collection": "\u65b0\u5efa\u96c6\u5408",
  "New endpoint": "\u65b0\u5efa\u7aef\u70b9",
  "Aggregation query": "\u805a\u5408\u67e5\u8be2",
  "Issue new key": "\u7b7e\u53d1\u65b0\u5bc6\u94a5",
  "Create group": "\u521b\u5efa\u7528\u6237\u7ec4",
  "Create macro": "\u521b\u5efa\u5b8f",
  "Create template": "\u521b\u5efa\u6a21\u677f",
  "Create role": "\u521b\u5efa\u89d2\u8272",
  "Fragments are inlined into rule WHERE clauses; DML/\`;\` rejected.": "\u7247\u6bb5\u5185\u8054\u5230\u89c4\u5219 WHERE \u5b50\u53e5\uff1b\u62d2\u7edd DML/\`;\`\u3002",
  "Invocations": "\u8c03\u7528\u8bb0\u5f55",
  "Cron schedules": "Cron \u8ba1\u5212",
  "Resume": "\u6062\u590d",
  "Pause": "\u6682\u505c",
  "Audit trail": "\u5ba1\u8ba1\u8f68\u8ff9",
  "No permissions registered in the registry.": "\u6ce8\u518c\u8868\u4e2d\u672a\u6ce8\u518c\u6743\u9650\u3002",
  "SQL macros": "SQL \u5b8f",
  "Identity": "\u8eab\u4efd",
  "Change password": "\u4fee\u6539\u5bc6\u7801",
  "Hooks \u2014 fire workflows on record events": "\u94a9\u5b50 \u2014 \u5728\u8bb0\u5f55\u4e8b\u4ef6\u65f6\u89e6\u53d1\u5de5\u4f5c\u6d41",
  "Record hooks": "\u8bb0\u5f55\u94a9\u5b50",
  "realtime record events": "\u5b9e\u65f6\u8bb0\u5f55\u4e8b\u4ef6",
  "Recent events": "\u6700\u8fd1\u4e8b\u4ef6",
  "Waiting for record mutations\u2026": "\u7b49\u5f85\u8bb0\u5f55\u53d8\u66f4\u2026",
  "Instances by status": "\u6309\u72b6\u6001\u7edf\u8ba1\u5b9e\u4f8b",
  "Common endpoints": "\u901a\u7528\u7aef\u70b9",
  "Application": "\u5e94\u7528",
  "App name": "\u5e94\u7528\u540d\u79f0",
  "Tenancy": "\u79df\u6237\u6a21\u5f0f",
  "Package": "\u5305",
  "Database host": "\u6570\u636e\u5e93\u4e3b\u673a",
  "Database port": "\u6570\u636e\u5e93\u7aef\u53e3",
  "Database name": "\u6570\u636e\u5e93\u540d\u79f0",
  "account member": "\u8d26\u6237\u6210\u5458",
  "permission matrix": "\u6743\u9650\u77e9\u9635",
  "trend": "\u8d8b\u52bf",
  "collection": "\u96c6\u5408",
  "key": "\u5bc6\u94a5",
  "group": "\u7528\u6237\u7ec4",
  "member": "\u6210\u5458",
  "macro": "\u5b8f",
  "template": "\u6a21\u677f",
  "endpoint": "\u7aef\u70b9",
  "role": "\u89d2\u8272",
  "workflow": "\u5de5\u4f5c\u6d41",
  "hook": "\u94a9\u5b50",
  "schedule": "\u8ba1\u5212",
  "entry": "\u8bb0\u5f55",
  "permission": "\u6743\u9650",
  "invocation": "\u8c03\u7528",
  "worker": "\u5de5\u4f5c\u8282\u70b9",
  "instance": "\u5b9e\u4f8b",
  "user": "\u7528\u6237",
  "account member": "\u8d26\u6237\u6210\u5458",
  "record": "\u8bb0\u5f55",
  "field": "\u5b57\u6bb5",
  "New collection": "\u65b0\u5efa\u96c6\u5408",
  "Create endpoint": "\u521b\u5efa\u7aef\u70b9",
  "Create schedule": "\u521b\u5efa\u8ba1\u5212",
  "New endpoint": "\u65b0\u5efa\u7aef\u70b9",
  "Select": "\u9009\u62e9",
  "None": "\u65e0",
  "active revision": "\u5f53\u524d\u4fee\u8ba2\u53f7",
  "revision": "\u4fee\u8ba2\u53f7",
  "entries": "\u8bb0\u5f55",
  "schedule name": "\u8ba1\u5212\u540d\u79f0",
  "visibility": "\u53ef\u89c1\u6027",
  "workflow name": "\u5de5\u4f5c\u6d41\u540d\u79f0",
  "cron": "Cron",
  "expression": "\u8868\u8fbe\u5f0f",
  "authentication required": "\u9700\u8981\u8eab\u4efd\u9a8c\u8bc1",
  "Unauthorized": "\u672a\u6388\u6743",
  "Forbidden": "\u7981\u6b62\u8bbf\u95ee",
  "Not found": "\u672a\u627e\u5230",
  "Bad request": "\u8bf7\u6c42\u65e0\u6548",
};

  // ================= 内容区 i18n（zh 模式 DOM 级翻译） =================
  // 页面正文为英文硬编码（SSR/React），切换 zh 时按精确词替换文本节点。
  // 只匹配独立文本节点（整词），跳过表单/代码/脚本元素，避免误翻数据。
  // 改 textContent 不触发 childList observer（characterData），无循环。
  function translateContent() {
    if (state.lang !== "zh") return;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) {
      const n = walker.currentNode;
      const parent = n.parentElement;
      if (!parent) continue;
      if (parent.closest("input, textarea, code, script, style, pre, kbd")) continue;
      const v = n.nodeValue.trim();
    if (!v) continue;
    if (TRANSLATE[v] && n.nodeValue !== TRANSLATE[v]) {
      nodes.push([n, TRANSLATE[v]]);
    } else {
      // "+ New collection" → strip leading "+ "
      const plus = v.match(/^\\+\\s*(.+)$/);
      if (plus && TRANSLATE[plus[1]]) nodes.push([n, TRANSLATE[plus[1]]]);
      const pm = v.match(/^(.*?)\\s*\\((\\d+)\\)$/);
      if (pm && TRANSLATE[pm[1]]) nodes.push([n, TRANSLATE[pm[1]] + " (" + pm[2] + ")"]);
      // "2 collection(s)" → "2 个集合"
      const cs = v.match(/^(\\d+)\\s+(.+?)\\(s\\)$/);
      if (cs && TRANSLATE[cs[2]]) nodes.push([n, cs[1] + " 个" + TRANSLATE[cs[2]]]);
      // "Audit trail (9 entries)" → "审计轨迹 (9)"
      const ew = v.match(/^(.*?)\\s*\\((\\d+)\\s+\\w+\\)$/);
      if (ew && TRANSLATE[ew[1]]) nodes.push([n, TRANSLATE[ew[1]] + " (" + ew[2] + ")"]);
    }
    }
    for (const [n, v] of nodes) n.nodeValue = v;
  }
  
  let fillTimer = null;
  const refill = () => {
    if (fillTimer) return;
    fillTimer = setTimeout(() => {
      fillTimer = null;
      // 折叠状态与子菜单 maxHeight 同样被 hydration 覆盖——一并恢复
      if (state.collapsed) applyCollapsed(true);
      syncSubmenus();
      renderBreadcrumb();
      renderTabs();
      renderNotices();
      translateContent();
    }, 120);
  };
  new MutationObserver(refill).observe(document.body, { childList: true, subtree: true });
  window.addEventListener("load", refill);
  // React 状态更新覆盖动态计数/组合文本的翻译（characterData 不触发 childList observer）——
  // 低频轮询兜底，保持 zh 模式翻译一致（en 模式直接 return，零开销）。
  setInterval(translateContent, 2000);
  function postJson(path) {
    return fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: "{}",
    }).then((r) => (r.ok ? r.json() : null));
  }

  // 退出登录
  document.addEventListener("click", (e) => {
    const t = e.target.closest?.("[data-signout]");
    if (t) {
      if (confirmResolver) return;
      confirmDialog("确定要退出登录吗？").then((ok) => {
        if (ok) window.location.href = "/auth/logout";
      });
    }
  });
})();
`;
