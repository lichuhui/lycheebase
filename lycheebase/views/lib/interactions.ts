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
  const state = { ...DEFAULTS, expanded: {}, locked: false, contentFull: false, mobileOpen: false };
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
    const path = pathOf(location.pathname).map(t);
    $("#breadcrumb").innerHTML = path
      .map((p, i, arr) => {
        const home = \`<a href="/dashboard" class="opacity-50 hover:opacity-100 transition-colors">\${t("/dashboard")}</a>\`;
        const sep = \`<span class="opacity-30">/</span>\`;
        if (i === 0) return home + (arr.length > 1 ? sep : "");
        const isLast = i === arr.length - 1;
        return isLast
          ? \`<span class="font-medium">\${p}</span>\`
          : \`<span class="opacity-50">\${p}</span>\${sep}\`;
      })
      .join("");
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
        <a href="\${tab.href}" class="whitespace-nowrap no-underline" style="color:inherit">\${tab.label}</a>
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
    }, 120);
  };
  new MutationObserver(refill).observe(document.body, { childList: true, subtree: true });
  window.addEventListener("load", refill);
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
