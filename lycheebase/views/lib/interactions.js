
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
    if (lbC.font) document.documentElement.setAttribute("data-font", lbC.font);
    if (lbC.dir === "rtl") document.dir = "rtl";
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
    font: "dmsans",
    dir: "ltr",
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
    el.className = `alert alert-${type} shadow-lg py-2 px-4 text-sm w-auto fade-in`;
    el.innerHTML = `<span>${msg}</span>`;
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
  // 6 主题 + system（skill: light/contrast/material/dark/dim/material-dark）
  const DARK_THEMES = ["dark", "dim", "material-dark"];
  function isDarkish() {
    return (
      DARK_THEMES.includes(state.theme) ||
      (state.theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches)
    );
  }
  function resolveTheme(mode) {
    if (mode === "system") return isDarkish() ? "dark" : "light";
    return mode;
  }
  function applyTheme() {
    document.documentElement.setAttribute("data-theme", resolveTheme(state.theme));
    $all("[data-theme-icon]").forEach((icon) => {
      const show =
        state.theme === "system"
          ? icon.getAttribute("data-theme-icon") === "system"
          : icon.getAttribute("data-theme-icon") === (isDarkish() ? "dark" : "light");
      icon.style.display = show ? "" : "none";
    });
    // 主题高亮由 CSS html[data-theme] 属性选择器负责（hydration 会重置 JS class）
  }
  function applyFont() {
    document.documentElement.setAttribute("data-font", state.font);
    const sel = $("#fontSelect");
    if (sel) sel.value = state.font;
  }
  function applyDir() {
    document.dir = state.dir;
    $$("#dirJoin [data-dir]").forEach((b) =>
      b.classList.toggle("btn-active", b.dataset.dir === state.dir),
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
      // active 判定含 query（/records?name=xxx）：.active class 只匹配 pathname，
      // 集合二级菜单项靠 data-nav 与 pathname+search 对比才能命中
      const activeChild =
        sub.querySelector(".menu-item.active") ||
        [...sub.querySelectorAll("a[data-nav]")].some(
          (a) => a.getAttribute("data-nav") === location.pathname + location.search,
        );
      // 集合菜单客户端异步渲染，首跑时可能未加载导致 expanded 误判为 false；
      // 当前 URL 命中子项时强制展开（覆盖已锁定的 false）
      if (activeChild) state.expanded[host.dataset.group] = true;
      if (state.expanded[host.dataset.group] === undefined) {
        state.expanded[host.dataset.group] = !!activeChild;
      }
      sub.style.maxHeight = state.expanded[host.dataset.group] ? `${sub.scrollHeight}px` : "0";
    });
  }

  // 选中高亮（含 query 匹配）：集合子项 active 判断不含 query（/records），
  // 这里按 data-nav/flyout-nav 与 pathname+search 对比补 .active，并同步展开
  function syncActive() {
    const cur = location.pathname + location.search;
    $$("a[data-nav], a[data-flyout-nav]").forEach((a) => {
      const target = a.getAttribute("data-nav") || a.getAttribute("data-flyout-nav");
      a.classList.toggle("active", target === cur);
    });
    syncSubmenus();
  }
  window.__lbSyncActive = syncActive;

  // 集合记录页内切换：客户端导航（pushState + popstate），避免整页刷新闪烁。
  // 仅当前已在 /records 时生效（跨页进入仍走 SSR 导航）。
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.('a[data-nav^="/records?name="], a[data-flyout-nav^="/records?name="]');
    if (!a || location.pathname !== "/records") return;
    const href = a.getAttribute("data-nav") || a.getAttribute("data-flyout-nav");
    if (!href || href === location.pathname + location.search) {
      e.preventDefault();
      return;
    }
    e.preventDefault();
    history.pushState(null, "", href);
    window.dispatchEvent(new PopStateEvent("popstate"));
    syncActive();
    hideFlyout();
  });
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
        ? `${s.scrollHeight}px`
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
      (title ? `<div class="flyout-title">${title}</div>` : "") +
      items
        .map(
          (it) =>
            `<a href="${it.href}" class="menu-item" data-flyout-nav="${it.href}"><span class="mi-text">${it.text}</span></a>`,
        )
        .join("");
    const r = anchorEl.getBoundingClientRect();
    f.classList.remove("hidden");
    const fh = f.offsetHeight;
    let top = r.top - 6;
    if (top + fh > innerHeight - 8) top = Math.max(8, innerHeight - fh - 8);
    f.style.top = `${top}px`;
    f.style.left = `${r.right - 4}px`;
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
    const items = [...sub.querySelectorAll("a")].map((a) => ({
      href: a.getAttribute("href"),
      text: a.textContent.trim() || a.getAttribute("href"),
    }));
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
            (m, i) => `<li class="${i === searchIdx ? "bg-base-200" : ""} rounded-lg">
              <a href="${m}" class="flex items-center gap-2 px-3 py-2 text-sm" data-search-nav="${m}">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 8h.01"/></svg>
                ${t(m)}
              </a></li>`,
          )
          .join("")
      : `<li class="px-3 py-4 text-center text-sm opacity-50">无匹配结果</li>`;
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
      closeCustom();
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
      window.location.href = list[searchIdx];
    }
  });

  function closeCustom() {
    const p = $("#customPanel");
    if (p && !p.classList.contains("hidden")) p.classList.add("hidden");
  }
  // ================= 通知（ui/dashboard.html 复刻） =================
  let NOTICES = [
    { cat: "team", seed: "Lena", text: "Lena 提交了一份草稿待审核", time: "15 分钟前" },
    { cat: "ai", seed: "AI", text: "AI 助手已完成报告生成", time: "32 分钟前" },
    { cat: "mention", seed: "Marco", text: "Marco 在 #schema-design 中提到了你", time: "1 小时前" },
    { cat: "team", seed: "Sophia", text: "Sophia 邀请你加入 Acme 工作区", time: "3 小时前" },
    { cat: "ai", seed: "AI", text: "基于近期查询的新宏建议", time: "昨天" },
  ];
  let noticeCat = "all";
  function renderNotices() {
    const list = $("#noticeList");
    if (!list) return;
    const items = NOTICES.filter((n) => noticeCat === "all" || n.cat === noticeCat);
    list.innerHTML = items.length
      ? items
          .map(
            (n) => `<div class="flex gap-3 p-4 hover:bg-base-200 transition-colors cursor-pointer border-b border-base-200/60 last:border-0">
        <div class="avatar placeholder flex-none"><div class="w-10 rounded-full bg-primary/15 text-primary text-sm font-semibold flex items-center justify-center">${(n.seed[0] || "?").toUpperCase()}</div></div>
        <div class="flex-1 min-w-0">
          <p class="text-sm font-medium leading-snug">${n.text}</p>
          <p class="text-xs text-base-content/60 mt-1">${n.time}</p>
        </div>
        ${n.cat === "ai" ? '<span class="badge badge-primary badge-xs mt-1">AI</span>' : ""}
      </div>`,
          )
          .join("")
      : `<div class="py-12 text-center text-sm text-base-content/40">暂无通知</div>`;
    const badge = $("#noticeBadge");
    if (badge) {
      badge.textContent = NOTICES.length;
      badge.style.display = NOTICES.length ? "" : "none";
    }
  }
  document.addEventListener("click", (e) => {
    const tab = e.target.closest?.("#noticeTabs .tab");
    if (tab) {
      e.preventDefault();
      e.stopPropagation();
      noticeCat = tab.dataset.cat;
      $$("#noticeTabs .tab").forEach((x) => x.classList.toggle("tab-active", x === tab));
      renderNotices();
      return;
    }
    if (e.target.closest?.("#clearNotice")) {
      NOTICES = [];
      renderNotices();
      return;
    }
    const inNotice = e.target.closest?.("#noticePanel");
    const onNoticeBtn = e.target.closest?.("[data-notice-open]");
    if (onNoticeBtn) {
      e.stopPropagation();
      renderNotices();
      $("#noticePanel").classList.toggle("hidden");
    } else if (!inNotice) {
      const p = $("#noticePanel");
      if (p && !p.classList.contains("hidden")) p.classList.add("hidden");
    }
  });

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
      `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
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
    p.style.left = `${left}px`;
    p.style.top = `${Math.max(8, top)}px`;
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
  document.addEventListener("click", (e) => {
    const actBtn = e.target.closest?.("#profilePanel [data-profile-act]");
    if (!actBtn) return;
    const act = actBtn.dataset.profileAct;
    if (act === "settings") { e.stopImmediatePropagation(); closeProfile(); $("#customPanel").classList.remove("hidden"); return; }
    if (act === "lock") lockScreen();
    if (act === "profile") window.location.href = "/profile";
    closeProfile();
  });

  // ================= 全屏 / 内容全屏 / 刷新 =================
  function applyFullIcon() {
    $("#fullBtn").innerHTML = document.fullscreenElement
      ? '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/></svg>'
      : '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/></svg>';
  }
  document.addEventListener("fullscreenchange", applyFullIcon);
  function toggleContentFull() {
    state.contentFull = !state.contentFull;
    document.documentElement.classList.toggle("lb-content-full", state.contentFull);
    if (state.contentFull) ensureFullExitBtn();
    else removeFullExitBtn();
    saveConfig();
    toast(
      state.contentFull
        ? "内容区已全屏：仅保留标签栏与页面，按 Esc 或点击右下角退出"
        : "已退出内容全屏",
    );
  }
  // 内容全屏的浮动退出按钮（header 已隐藏，必须提供退出入口）
  let fullExitBtn = null;
  function ensureFullExitBtn() {
    if (fullExitBtn) return;
    fullExitBtn = document.createElement("button");
    fullExitBtn.id = "lbFullExit";
    fullExitBtn.type = "button";
    fullExitBtn.innerHTML =
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg> 退出全屏';
    fullExitBtn.style.cssText =
      "position:fixed;bottom:24px;right:24px;z-index:120;display:flex;align-items:center;gap:6px;padding:8px 14px;font-size:13px;border-radius:10px;cursor:pointer;border:1px solid var(--color-base-300);background:var(--color-base-100);color:var(--color-base-content);box-shadow:0 4px 16px rgba(0,0,0,0.18)";
    fullExitBtn.addEventListener("click", toggleContentFull);
    document.body.appendChild(fullExitBtn);
  }
  function removeFullExitBtn() {
    fullExitBtn?.remove();
    fullExitBtn = null;
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.contentFull) toggleContentFull();
  });

  // ================= 标签菜单（右键 + 右下角下拉） =================
  // 标签菜单 7 项（右键 + 右下角下拉共用），按标签实际状态禁用
  function tabChips() {
    return [...document.querySelectorAll("#tabsScroll .tab-chip")].map((c) => ({
      href: c.querySelector("a")?.getAttribute("href") || "",
      pinned: !!c.querySelector(".tab-pin"),
      active: c.classList.contains("active"),
    }));
  }
  // 菜单项图标（lucide 风格内联 SVG，15px）
  function tabMenuIcon(op) {
    const S =
      '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">';
    const paths = {
      refresh:
        '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
      pin: '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1z"/>',
      close: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
      "close-left":
        '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m16 15-3-3 3-3"/>',
      "close-right":
        '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/><path d="m8 9 3 3-3 3"/>',
      "close-others":
        '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
      "close-all":
        '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>',
    };
    return S + (paths[op] || "") + "</svg>";
  }
  function tabMenuItem(op, label, href, disabled) {
    return `<div class="ctx-item${disabled ? " disabled" : ""}" data-tabop="${op}" data-href="${href}">${tabMenuIcon(op)}<span>${label}</span></div>`;
  }
  function tabMenuHTML(href) {
    const tabs = tabChips();
    const idx = tabs.findIndex((t) => t.href === href);
    const t = idx >= 0 ? tabs[idx] : null;
    const last = tabs.length - 1;
    // 智能禁用：固定标签不可被关闭——左侧/右侧/其它全为固定时对应项禁用
    const left = tabs.slice(0, idx);
    const right = tabs.slice(idx + 1);
    const leftAllPinned = left.length > 0 && left.every((x) => x.pinned);
    const rightAllPinned = right.length > 0 && right.every((x) => x.pinned);
    const others = tabs.filter((x) => x.href !== href);
    return [
      tabMenuItem("refresh", "刷新当前", href, false),
      tabMenuItem("pin", t?.pinned ? "取消固定" : "固定标签", href, !t),
      tabMenuItem("close", "关闭当前", href, !t || tabs.length <= 1),
      tabMenuItem("close-left", "关闭左侧", href, !t || idx <= 0 || leftAllPinned),
      tabMenuItem("close-right", "关闭右侧", href, !t || idx >= last || rightAllPinned),
      tabMenuItem("close-others", "关闭其它", href, !t || others.length === 0 || others.every((x) => x.pinned)),
      tabMenuItem("close-all", "关闭全部", href, tabs.length <= 1 || tabs.every((x) => x.pinned)),
    ].join("");
  }
  function hideTabMenus() {
    $("#ctxMenu").classList.add("hidden");
    document.querySelectorAll("#tabActionMenu .dropdown-open, .dropdown.dropdown-open").forEach((d) =>
      d.classList.remove("dropdown-open"),
    );
    const dd = document.querySelector("#tabActionMenu")?.closest(".dropdown");
    dd?.classList.remove("dropdown-open");
  }
  // 标签右键菜单
  document.addEventListener("contextmenu", (e) => {
    const chip = e.target.closest?.("#tabsScroll .tab-chip");
    if (!chip) return;
    e.preventDefault();
    const href = chip.querySelector("a")?.getAttribute("href") || "";
    const menu = $("#ctxMenu");
    menu.innerHTML = tabMenuHTML(href);
    menu.classList.remove("hidden");
    menu.style.top = `${Math.min(e.clientY, innerHeight - menu.offsetHeight - 8)}px`;
    menu.style.left = `${Math.min(e.clientX, innerWidth - 170)}px`;
  });
  // 右下角标签操作下拉（#tabActionMenu 由 ui.tsx 渲染空壳，点击时填充）
  document.addEventListener("click", (e) => {
    const actionsBtn = e.target.closest?.("[data-tab-actions]");
    if (actionsBtn) {
      const menu = $("#tabActionMenu");
      const activeHref =
        document.querySelector("#tabsScroll .tab-chip.active a")?.getAttribute("href") || "";
      // 下拉与右键共用 7 项菜单（针对激活标签）
      menu.innerHTML = tabMenuHTML(activeHref);
      actionsBtn.closest(".dropdown")?.classList.add("dropdown-open");
      e.stopPropagation();
      return;
    }
    // 菜单项执行
    const item = e.target.closest?.("[data-tabop]");
    if (item) {
      if (item.classList.contains("disabled")) return;
      const op = item.getAttribute("data-tabop");
      const href = item.getAttribute("data-href") || "";
      const ops = window.__lbTabOps;
      if (op === "refresh") {
        if (typeof window.__lbRefreshTab === "function") window.__lbRefreshTab();
        else window.location.reload();
      } else if (ops) {
        if (op === "pin") ops.pin(href);
        else if (op === "close") ops.close(href);
        else if (op === "close-others") ops.closeOthers(href);
        else if (op === "close-left") ops.closeLeft(href);
        else if (op === "close-right") ops.closeRight(href);
        else if (op === "close-all") ops.closeAll();
      }
      hideTabMenus();
      e.stopPropagation();
      return;
    }
    // 点外部关闭标签菜单
    if (!e.target.closest?.("#ctxMenu") && !e.target.closest?.(".dropdown")) hideTabMenus();
  });

  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-fullscreen]")) {
      const p = document.fullscreenElement
        ? document.exitFullscreen?.()
        : document.documentElement.requestFullscreen?.();
      Promise.resolve(p).catch(() => toast("全屏不可用（需用户手势或浏览器限制）", "warning"));
    }
    if (e.target.closest("[data-content-full]")) toggleContentFull();
    if (e.target.closest("[data-refresh]")) {
      const ic = $("#refreshIcon") || $("#tabRefreshBtn svg");
      if (ic) {
        ic.classList.remove("spin-once");
        void ic.offsetWidth;
        ic.classList.add("spin-once");
      }
      // 只刷新当前标签：集合记录页走客户端刷新（__lbRefreshTab，无整页重载），
      // 其余页面 fallback 跳回激活标签 URL 再 reload
      setTimeout(() => {
        if (typeof window.__lbRefreshTab === "function") {
          window.__lbRefreshTab();
          return;
        }
        const activeHref = document.querySelector("#tabsScroll .tab-chip.active a")?.getAttribute("href");
        const cur = location.pathname + location.search;
        if (activeHref && activeHref !== cur) location.href = activeHref;
        else window.location.reload();
      }, 250);
    }
    if (e.target.closest("[data-lock]")) lockScreen();
    if (e.target.closest("[data-unlock]")) unlock();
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
    // Customization 面板（ui/dashboard.html 复刻）：开关 + 外部点击关闭
    const inPanel = e.target.closest("#customPanel");
    const onCustomBtn = e.target.closest("[data-custom-open]");
    if (onCustomBtn) {
      e.stopPropagation();
      $("#customPanel").classList.toggle("hidden");
    } else if (!inPanel) {
      closeCustom();
    }
    if (e.target.closest("#dirJoin [data-dir]")) {
      state.dir = e.target.closest("#dirJoin [data-dir]").dataset.dir;
      saveConfig();
      applyDir();
    }
    if (e.target.closest("[data-lang]")) {
      const lang = e.target.closest("[data-lang]").dataset.lang;
      state.lang = lang;
      localStorage.setItem("lb_locale", lang);
      saveConfig();
      window.dispatchEvent(new CustomEvent("lb-locale", { detail: lang }));
    }
  });
  document.addEventListener("change", (e) => {
    if (e.target.id === "fontSelect") {
      state.font = e.target.value;
      saveConfig();
      applyFont();
    }
  });

  // ================= 移动端 / 初始化 =================
  function initShell() {
    applyTheme();
    applyFont();
    applyDir();
    applyUiSwitches();
    renderNotices();
    // 首次进入：当前页作为第一个标签
    syncActive();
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
    "Name": "名称",
    "Status": "状态",
    "active": "启用",
    "Delete": "删除",
    "Create": "创建",
    "Workflow": "工作流",
    "Collection": "集合",
    "Actions": "操作",
    "Loading…": "加载中…",
    "inactive": "停用",
    "paused": "已暂停",
    "Event": "事件",
    "Subject": "主题",
    "Collections": "集合",
    "Action": "操作",
    "Description": "描述",
    "Created": "创建时间",
    "Fields": "字段",
    "Email": "邮箱",
    "Role": "角色",
    "Record": "记录",
    "URL": "URL",
    "Events": "事件",
    "all": "全部",
    "Body": "内容",
    "Slug": "标识",
    "No collections yet.": "暂无集合。",
    "Time": "时间",
    "Visibility": "可见性",
    "public": "公开",
    "private": "私有",
    "API Keys": "API 密钥",
    "Only the SHA-256 hash is stored. Prefix: lb_sk_": "仅存储 SHA-256 哈希。前缀：lb_sk_",
    "Issue": "签发",
    "Scopes": "权限范围",
    "revoked": "已吊销",
    "Revoke": "吊销",
    "No API keys yet.": "暂无 API 密钥。",
    "Collection Builder": "集合构建器",
    "+ Field": "+ 字段",
    "Create collection": "创建集合",
    "Workers & Queue": "工作节点与队列",
    "Queue depth": "队列深度",
    "Workers": "工作节点",
    "Instances": "实例",
    "Schedules": "计划任务",
    "No workers connected (start `lycheebase workflow-worker`).": "无工作节点连接（运行 `lycheebase workflow-worker` 启动）。",
    "Worker": "工作节点",
    "Throughput/min": "吞吐量/分钟",
    "Completed": "已完成",
    "Dequeue ms": "出队耗时(ms)",
    "Handling ms": "处理耗时(ms)",
    "No workflow instances yet.": "暂无工作流实例。",
    "Count": "数量",
    "Scheduled Tasks": "定时任务",
    "Schedule": "计划",
    "Cron": "Cron",
    "enabled": "已启用",
    "No schedules yet.": "暂无计划任务。",
    "Profile": "个人资料",
    "User ID": "用户 ID",
    "Account": "账户",
    "Update password": "更新密码",
    "Accounts": "账户",
    "Code": "编码",
    "Mode": "模式",
    "Default": "默认",
    "default": "默认",
    "Make default": "设为默认",
    "No memberships.": "暂无成员关系。",
    "Roles & Permissions": "角色与权限",
    "Permission": "权限",
    "Granted": "已授予",
    "No roles yet.": "暂无角色。",
    "Notifications": "通知",
    "live": "实时",
    "connecting": "连接中",
    "Webhooks": "Webhooks",
    "No webhooks yet.": "暂无 Webhooks。",
    "Email Templates": "邮件模板",
    "Edit": "编辑",
    "No templates yet.": "暂无模板。",
    "Save": "保存",
    "Cancel": "取消",
    "Custom Endpoints": "自定义端点",
    "off": "关闭",
    "No endpoints yet.": "暂无端点。",
    "App Name": "应用名称",
    "Version": "版本",
    "View All": "查看全部",
    "Recent Activity": "最近活动",
    "User": "用户",
    "No activity yet.": "暂无活动。",
    "Groups": "用户组",
    "Add member": "添加成员",
    "— select user —": "— 选择用户 —",
    "Add": "添加",
    "No groups yet.": "暂无用户组。",
    "Automation": "自动化",
    "Schedule name": "计划名称",
    "Expression": "表达式",
    "Migrations": "迁移",
    "Revision": "修订号",
    "File": "文件",
    "applied": "已应用",
    "pending": "待处理",
    "No migrations found.": "未找到迁移。",
    "Records Browser": "记录浏览器",
    "This collection has no user-defined fields.": "该集合没有自定义字段。",
    "No records.": "暂无记录。",
    "Next page →": "下一页 →",
    "Analytics": "分析",
    "Aggregate": "聚合",
    "Group by": "分组依据",
    "— none —": "— 无 —",
    "Run": "运行",
    "No rows.": "无结果行。",
    "API Reference": "API 参考",
    "collections": "集合",
    "users": "用户",
    "api version": "API 版本",
    "Method": "方法",
    "Path": "路径",
    "Purpose": "用途",
    "Workflows": "工作流",
    "Run once": "运行一次",
    "No workflows registered.": "未注册工作流。",
    "all statuses": "全部状态",
    "Refresh": "刷新",
    "Export JSON": "导出 JSON",
    "Error": "错误",
    "error": "错误",
    "Detail": "详情",
    "Requeue": "重新排队",
    "No invocations yet.": "暂无调用记录。",
    "Load more": "加载更多",
    "Hooks": "钩子",
    "No hooks yet.": "暂无钩子。",
    "Welcome to the LycheeBase admin console (M0 scaffold).": "欢迎使用 LycheeBase 管理控制台。",
    "SQL Macros": "SQL 宏",
    "SQL fragment": "SQL 片段",
    "No macros yet.": "暂无宏。",
    "Users": "用户",
    "No members.": "暂无成员。",
    "Data Export": "数据导出",
    "No collections.": "暂无集合。",
    "Security": "安全",
    "disabled": "已禁用",
    "No macros defined.": "未定义宏。",
    "Permissions": "权限",
    "Roles granting": "授予角色",
    "Configuration": "配置",
    "Audit Logs": "审计日志",
    "create": "创建",
    "update": "更新",
    "delete": "删除",
    "No entries (audit requires the admin role).": "暂无记录（审计需要管理员角色）。",
    "Checksum": "校验和",
    "+ Add field": "+ 添加字段",
      "authentication required": "需要身份验证",
  "Unauthorized": "未授权",
  "Forbidden": "禁止访问",
  "Not found": "未找到",
  "Bad request": "请求无效",
"Table": "表",
    "Active": "活跃",
  "Online": "在线",
  "System Overview": "系统概览",
  "Configured": "已配置",
  "Audit Events": "审计事件",
  "Recent Users": "最近用户",
  "Available": "可用",
  "Download": "下载",
  "More": "更多",
  "New Collection": "新建集合",
  "Configure": "配置",
  "Overview": "概览",
  "API Docs": "API 文档",
  "trend": "趋势",
  "up": "上升",
  "down": "下降",
  "Recent": "最近",
  "Storage": "存储",
  "Quick Actions": "快捷操作",
  "View Details": "查看详情",
  "View": "查看",
  "Details": "详情",
  "Records": "记录",
  "Members": "成员",
  "Templates": "模板",
  "Schedules": "计划",
  "Workflows": "工作流",
  "Hooks": "钩子",
  "Endpoints": "端点",
  "Macros": "宏",
  "Entries": "记录",
  "New collection": "新建集合",
  "New endpoint": "新建端点",
  "Aggregation query": "聚合查询",
  "Issue new key": "签发新密钥",
  "Create group": "创建用户组",
  "Create macro": "创建宏",
  "Create template": "创建模板",
  "Create role": "创建角色",
  "Fragments are inlined into rule WHERE clauses; DML/`;` rejected.": "片段内联到规则 WHERE 子句；拒绝 DML/`;`。",
  "Invocations": "调用记录",
  "Cron schedules": "Cron 计划",
  "Resume": "恢复",
  "Pause": "暂停",
  "Audit trail": "审计轨迹",
  "No permissions registered in the registry.": "注册表中未注册权限。",
  "SQL macros": "SQL 宏",
  "Identity": "身份",
  "Change password": "修改密码",
  "Hooks — fire workflows on record events": "钩子 — 在记录事件时触发工作流",
  "Record hooks": "记录钩子",
  "realtime record events": "实时记录事件",
  "Recent events": "最近事件",
  "Waiting for record mutations…": "等待记录变更…",
  "Instances by status": "按状态统计实例",
  "Common endpoints": "通用端点",
  "Application": "应用",
  "App name": "应用名称",
  "Tenancy": "租户模式",
  "Package": "包",
  "Database host": "数据库主机",
  "Database port": "数据库端口",
  "Database name": "数据库名称",
  "account member": "账户成员",
  "permission matrix": "权限矩阵",
  "trend": "趋势",
  "collection": "集合",
  "key": "密钥",
  "group": "用户组",
  "member": "成员",
  "macro": "宏",
  "template": "模板",
  "endpoint": "端点",
  "role": "角色",
  "workflow": "工作流",
  "hook": "钩子",
  "schedule": "计划",
  "entry": "记录",
  "permission": "权限",
  "invocation": "调用",
  "worker": "工作节点",
  "instance": "实例",
  "user": "用户",
  "account member": "账户成员",
  "record": "记录",
  "field": "字段",
  "New collection": "新建集合",
  "Create endpoint": "创建端点",
  "Create schedule": "创建计划",
  "New endpoint": "新建端点",
  "Select": "选择",
  "None": "无",
  "active revision": "当前修订号",
  "revision": "修订号",
  "entries": "记录",
  "schedule name": "计划名称",
  "visibility": "可见性",
  "workflow name": "工作流名称",
  "cron": "Cron",
  "expression": "表达式",
  "authentication required": "需要身份验证",
  "Unauthorized": "未授权",
  "Forbidden": "禁止访问",
  "Not found": "未找到",
  "Bad request": "请求无效",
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
      if (parent.closest("input, textarea, select, option, code, script, style, pre, kbd")) continue;
      const v = n.nodeValue.trim();
    if (!v) continue;
    if (TRANSLATE[v] && n.nodeValue !== TRANSLATE[v]) {
      nodes.push([n, TRANSLATE[v]]);
    } else {
      // "+ New collection" → strip leading "+ "
      const plus = v.match(/^\+\s*(.+)$/);
      if (plus && TRANSLATE[plus[1]]) nodes.push([n, TRANSLATE[plus[1]]]);
      const pm = v.match(/^(.*?)\s*\((\d+)\)$/);
      if (pm && TRANSLATE[pm[1]]) nodes.push([n, TRANSLATE[pm[1]] + " (" + pm[2] + ")"]);
      // "2 collection(s)" → "2 个集合"
      const cs = v.match(/^(\d+)\s+(.+?)\(s\)$/);
      if (cs && TRANSLATE[cs[2]]) nodes.push([n, cs[1] + " 个" + TRANSLATE[cs[2]]]);
      // "Audit trail (9 entries)" → "审计轨迹 (9)"
      const ew = v.match(/^(.*?)\s*\((\d+)\s+\w+\)$/);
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
      syncActive();
      // renderNotices 不在此处：重写列表会产生 childList → 再次触发本 observer，
      // 形成"hover → 列表重写 → 闪烁"的自循环。列表只在打开面板时渲染。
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
