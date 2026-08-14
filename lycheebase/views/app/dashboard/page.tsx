// Dashboard — ui/dashboard.html 复刻: header + 4 stat cards + quick links / recent activity / usage.
import { useEffect, useState } from "react";
import {
  ArrowUp,
  Clock,
  Code2,
  Database,
  ExternalLink,
  KeyRound,
  Plus,
  RefreshCw,
  Users,
} from "lucide-react";
import { ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type CollectionsResponse = { collections: Array<Record<string, unknown>> };
type AuditResponse = {
  entries: Array<{
    id: string;
    action: string;
    collection_name: string;
    created_at: string;
    user_id?: string;
  }>;
};

const AVATAR_COLORS = ["bg-primary/15 text-primary", "bg-secondary/15 text-secondary", "bg-accent/15 text-accent", "bg-info/15 text-info", "bg-warning/15 text-warning"];
const initials = (name: string) => (name ? name.slice(0, 2).toUpperCase() : "??");

const timeAgo = (ts: string) => {
  const d = new Date(ts).getTime();
  if (Number.isNaN(d)) return "—";
  const mins = Math.round((Date.now() - d) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  return `${Math.round(hrs / 24)} d ago`;
};

export default function DashboardPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [collections, setCollections] = useState<CollectionsResponse | null>(null);
  const [macros, setMacros] = useState<Array<{ name: string }> | null>(null);
  const [users, setUsers] = useState<Array<{ id: string }> | null>(null);
  const [apiKeys, setApiKeys] = useState<Array<{ id: string }> | null>(null);
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [error, setError] = useState("");

  const load = () => {
    apiPost<CollectionsResponse>("/api/v1/collections/list", {}).then(setCollections).catch((err: Error) => setError(err.message));
    apiPost<{ macros: Array<{ name: string }> }>("/api/v1/macros/list", {}).then((r) => setMacros(r.macros)).catch(() => {});
    apiPost<{ users: Array<{ id: string }> }>("/api/v1/users/list", {}).then((r) => setUsers(r.users)).catch(() => {});
    apiPost<{ api_keys: Array<{ id: string }> }>("/api/v1/api_keys/list_detailed", {}).then((r) => setApiKeys(r.api_keys)).catch(() => {});
    apiPost<AuditResponse>("/api/v1/audit/list", { limit: 10 })
      .then(setAudit)
      .catch(() => setError((prev) => prev || "Audit requires admin role."));
  };

  useEffect(() => {
    load();
  }, []);

  const refresh = () => {
    setSpinning(true);
    load();
    setTimeout(() => setSpinning(false), 700);
  };

  // ponytail: delta 为 demo 静态文案（对齐 ui/dashboard.html），接入历史快照后替换
  const stats = [
    { label: t("Collections"), n: collections?.collections?.length ?? "…", icon: Database, href: "/collections", delta: "+1 this week", up: true },
    { label: t("Macros"), n: macros?.length ?? "…", icon: Code2, href: "/macros", delta: "+2 this week", up: true },
    { label: t("Users"), n: users?.length ?? "…", icon: Users, href: "/users", delta: "+5 this month", up: true },
    { label: t("API Keys"), n: apiKeys?.length ?? "…", icon: KeyRound, href: "/api_keys", delta: "No change", up: false },
  ];

  const usage = [
    { label: t("Database storage"), pct: "62%", cls: "progress-primary", v: 62 },
    { label: t("File storage"), pct: "38%", cls: "progress-secondary", v: 38 },
    { label: t("Bandwidth (monthly)"), pct: "81%", cls: "progress-warning", v: 81 },
  ];

  return (
    <ConsoleShell active="/dashboard">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
        {/* Page header */}
        <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
          <div>
            <h1 className="text-2xl font-bold">{t("Dashboard")}</h1>
            <div className="text-sm mt-1 flex items-center gap-1.5">
              <span className="text-base-content/50">{t("Overview")}</span>
              <span className="text-base-content/30">/</span>
              <span className="text-base-content/80">{t("Dashboard")}</span>
            </div>
          </div>
          <div className="flex gap-2">
            <button type="button" className="btn btn-outline btn-sm" onClick={refresh}>
              <RefreshCw size={15} className={spinning ? "spin-once" : ""} />
              {t("Refresh")}
            </button>
            <a href="/collections" className="btn btn-primary btn-sm">
              <Plus size={15} />
              {t("New Collection")}
            </a>
          </div>
        </div>

        {/* Stat cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {stats.map((s) => {
            const Icon = s.icon;
            return (
              <a key={s.label} href={s.href} className="card bg-base-100 shadow-sm border border-base-200 card-hover">
                <div className="card-body p-4">
                  <div className="flex items-center justify-between text-base-content/60">
                    <span className="text-sm font-medium">{s.label}</span>
                    <span className="inline-flex p-1.5 rounded-lg bg-primary/10 text-primary">
                      <Icon size={16} />
                    </span>
                  </div>
                  <div className="text-3xl font-bold mt-1 tabular-nums">{s.n}</div>
                  <div className={`text-xs mt-1 ${s.up ? "text-success" : "text-base-content/40"} flex items-center gap-1`}>
                    {s.up && <ArrowUp size={12} />}
                    {s.delta}
                  </div>
                </div>
              </a>
            );
          })}
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4 mt-4">
          {/* Quick links */}
          <div className="card bg-base-100 shadow-sm border border-base-200 card-hover">
            <div className="card-body p-5">
              <h3 className="card-title text-base font-semibold">{t("Quick Links")}</h3>
              <p className="text-sm text-base-content/70">{t("Jump to frequently used management pages")}</p>
              <div className="flex flex-col gap-2 mt-3">
                {[
                  ["/collections", t("Open Collections")],
                  ["/macros", t("Open Macros")],
                  ["/users", t("Open Users")],
                ].map(([href, label]) => (
                  <a key={href} href={href} className="btn btn-outline btn-sm justify-between font-normal">
                    {label}
                    <ExternalLink size={14} />
                  </a>
                ))}
              </div>
            </div>
          </div>

          {/* Recent activity */}
          <div className="card bg-base-100 shadow-sm border border-base-200 card-hover">
            <div className="card-body p-5">
              <h3 className="card-title text-base font-semibold">{t("Recent Activity")}</h3>
              <ul className="mt-2 space-y-3 text-sm">
                {(audit?.entries ?? []).map((entry, i) => (
                  <li key={entry.id} className="flex items-center gap-3">
                    <span className={`w-8 h-8 rounded-full ring-1 ring-base-300 overflow-hidden flex-none inline-flex items-center justify-center text-xs font-semibold ${AVATAR_COLORS[i % AVATAR_COLORS.length]}`}>
                      {initials(entry.user_id ?? "SYSTEM")}
                    </span>
                    <span className="flex-1">
                      <b className="font-medium">{entry.user_id ?? "System"}</b>{" "}
                      <span className="text-base-content/70">
                        {entry.action} {entry.collection_name || ""}
                      </span>
                    </span>
                    <span className="text-xs text-base-content/40 whitespace-nowrap">{timeAgo(entry.created_at)}</span>
                  </li>
                ))}
                {audit && audit.entries.length === 0 && <li className="text-sm text-base-content/50">No activity yet.</li>}
                {!audit && <li className="text-sm text-base-content/50">Loading…</li>}
              </ul>
            </div>
          </div>

          {/* Usage */}
          <div className="card bg-base-100 shadow-sm border border-base-200 card-hover">
            <div className="card-body p-5">
              <h3 className="card-title text-base font-semibold">{t("Workspace Usage")}</h3>
              {/* ponytail: demo 静态占位数值，接入真实用量 API 后替换 */}
              <div className="mt-3 space-y-4 text-sm">
                {usage.map((u) => (
                  <div key={u.label}>
                    <div className="flex justify-between mb-1.5">
                      <span className="text-base-content/70">{u.label}</span>
                      <span className="font-medium">{u.pct}</span>
                    </div>
                    <progress className={`progress ${u.cls} w-full`} value={u.v} max={100} />
                  </div>
                ))}
              </div>
              <p className="text-xs text-base-content/40 mt-4 flex items-center gap-1.5">
                <Clock size={13} /> {t("Last Sync")}: {t("just now")}
              </p>
              <p className="text-xs text-base-content/40 mt-1.5">
                {t("App")}: {serverState.app_name} · v{serverState.version}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
    </ConsoleShell>
  );
}
