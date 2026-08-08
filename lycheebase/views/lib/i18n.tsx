// @ts-nocheck
// Lightweight i18n: zh/en dictionaries + React context + localStorage.
import { createContext, useContext, useEffect, useState } from "react";

const DICT = {
  en: {
    appName: "LycheeBase",
    dashboard: "Dashboard",
    collections: "Collections",
    builder: "Collection Builder",
    records: "Records",
    permissions: "Permissions",
    security: "Security",
    audit: "Audit Logs",
    notifications: "Notifications",
    groups: "Groups",
    users: "Users",
    roles: "Roles",
    macros: "Macros",
    hooks: "Hooks",
    customEndpoints: "Custom Endpoints",
    webhooks: "Webhooks",
    scheduledTasks: "Scheduled Tasks",
    workflows: "Workflows",
    migrations: "Migrations",
    accounts: "Accounts",
    apiKeys: "API Keys",
    apiDocs: "API Docs",
    dataExport: "Data Export",
    emailTemplates: "Email Templates",
    profile: "Profile",
    analytics: "Analytics",
    configuration: "Configuration",
    workers: "Workers",
    automation: "Automation",
    navOverview: "Overview",
    navData: "Data",
    navAccess: "Access & Security",
    navAutomation: "Automation",
    navSystem: "System",
    navAccount: "Account",
    theme: "Theme",
    language: "Language",
    light: "Light",
    dark: "Dark",
    system: "System",
    signOut: "Sign out",
    settings: "Settings",
    search: "Search…",
    fullscreen: "Fullscreen",
    closeOthers: "Close others",
    closeAll: "Close all",
  },
  zh: {
    appName: "LycheeBase",
    dashboard: "仪表盘",
    collections: "集合",
    builder: "集合构建器",
    records: "记录",
    permissions: "权限",
    security: "安全",
    audit: "审计日志",
    notifications: "通知",
    groups: "用户组",
    users: "用户",
    roles: "角色",
    macros: "宏",
    hooks: "钩子",
    customEndpoints: "自定义端点",
    webhooks: "Webhooks",
    scheduledTasks: "定时任务",
    workflows: "工作流",
    migrations: "迁移",
    accounts: "账户",
    apiKeys: "API 密钥",
    apiDocs: "API 文档",
    dataExport: "数据导出",
    emailTemplates: "邮件模板",
    profile: "个人资料",
    analytics: "分析",
    configuration: "配置",
    workers: "工作节点",
    automation: "自动化",
    navOverview: "概览",
    navData: "数据",
    navAccess: "访问与安全",
    navAutomation: "自动化",
    navSystem: "系统",
    navAccount: "账户",
    theme: "主题",
    language: "语言",
    light: "浅色",
    dark: "深色",
    system: "跟随系统",
    signOut: "退出登录",
    settings: "设置",
    search: "搜索…",
    fullscreen: "全屏",
    closeOthers: "关闭其它",
    closeAll: "关闭全部",
  },
};

type Locale = "en" | "zh";
const I18nContext = createContext<{
  locale: Locale;
  t: (k: string) => string;
  setLocale: (l: Locale) => void;
}>({
  locale: "en",
  t: (k: string) => k,
  setLocale: () => {},
});

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    if (typeof window === "undefined") return "en"; // SSR
    const saved = window.localStorage.getItem("lb_locale");
    return saved === "zh" ? "zh" : "en";
  });
  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem("lb_locale", locale);
    document.documentElement.lang = locale;
  }, [locale]);
  const t = (k: string) => DICT[locale][k] ?? k;
  return (
    <I18nContext.Provider value={{ locale, t, setLocale: setLocaleState }}>
      {children}
    </I18nContext.Provider>
  );
}

export function useI18n() {
  return useContext(I18nContext);
}
