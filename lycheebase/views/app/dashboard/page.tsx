import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  Database,
  Download,
  FileText,
  HardDrive,
  KeyRound,
  MoreHorizontal,
  Plus,
  Settings,
  Share2,
  Users,
} from "lucide-react";
// @ts-nocheck
// Dashboard — Nexus Growth Dashboard layout (daisyUI 5)
// Breadcrumbs → 5 stat cards → chart card → 2-column cards → activity table
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";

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
type StatsResponse = {
  collections: number;
  records: number;
  users: number;
  api_keys: number;
};

const TABS = ["Overview", "Collections", "Records", "API"] as const;

export default function DashboardPage() {
  const serverState = useServer();
  const [collections, setCollections] = useState<CollectionsResponse | null>(null);
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [activeTab, setActiveTab] = useState<string>("Overview");
  const [error, setError] = useState("");

  useEffect(() => {
    apiPost<CollectionsResponse>("/api/v1/collections/list", {})
      .then(setCollections)
      .catch((err: Error) => setError(err.message));
    apiPost<AuditResponse>("/api/v1/audit/list", { limit: 10 })
      .then(setAudit)
      .catch(() => setError((prev) => prev || "Audit requires admin role."));
  }, []);

  const statCards = [
    {
      label: "Collections",
      value: collections?.collections?.length ?? null,
      icon: Database,
      trend: "active",
      trendLabel: "Active",
      color: "primary",
    },
    {
      label: "API Keys",
      value: null,
      icon: KeyRound,
      trend: "neutral",
      trendLabel: "Configured",
      color: "secondary",
    },
    {
      label: "Audit Events",
      value: audit?.entries?.length ?? null,
      icon: Activity,
      trend: "up",
      trendLabel: "Recent",
      color: "accent",
    },
    {
      label: "Users",
      value: null,
      icon: Users,
      trend: "up",
      trendLabel: "Online",
      color: "info",
    },
    {
      label: "Storage",
      value: null,
      icon: HardDrive,
      trend: "neutral",
      trendLabel: "Available",
      color: "warning",
    },
  ];

  const trendIcon = (trend: string) => {
    if (trend === "up") return <ArrowUpRight size={12} />;
    if (trend === "down") return <ArrowDownRight size={12} />;
    return null;
  };

  const trendColor = (trend: string) => {
    if (trend === "up") return "text-success";
    if (trend === "down") return "text-error";
    return "text-base-content/50";
  };

  const actionItems = [
    { icon: Plus, label: "New Collection", href: "/collections" },
    { icon: Settings, label: "Configure", href: "/configuration" },
    { icon: BookOpen, label: "API Docs", href: "/api_docs" },
    { icon: KeyRound, label: "API Keys", href: "/api_keys" },
  ];

  return (
    <ConsoleShell active="/dashboard">
      {/* ── Breadcrumbs ── */}
      <div className="breadcrumbs mb-4 text-sm">
        <ul>
          <li>
            <a href="/dashboard" className="text-base-content/60 hover:text-base-content">
              Home
            </a>
          </li>
          <li className="font-medium">Dashboard</li>
        </ul>
      </div>

      {/* ── Stat Cards Row ── */}
      <div className="mb-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {statCards.map((stat) => {
          const Icon = stat.icon;
          return (
            <div key={stat.label} className="card border border-base-300 bg-base-100">
              <div className="card-body gap-2 p-5">
                <div className="flex items-center gap-3">
                  <span
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                      stat.color === "primary"
                        ? "bg-primary/10 text-primary"
                        : stat.color === "secondary"
                          ? "bg-secondary/10 text-secondary"
                          : stat.color === "accent"
                            ? "bg-accent/10 text-accent"
                            : stat.color === "info"
                              ? "bg-info/10 text-info"
                              : "bg-warning/10 text-warning"
                    }`}
                  >
                    <Icon size={20} />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm text-base-content/60">{stat.label}</p>
                    <p className="text-2xl font-bold tabular-nums">
                      {stat.value !== null ? stat.value.toLocaleString() : "…"}
                    </p>
                  </div>
                </div>
                <div className={`flex items-center gap-1 text-xs ${trendColor(stat.trend)}`}>
                  {trendIcon(stat.trend)}
                  <span>{stat.trendLabel}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* ── Chart / Overview Card (full width, tabbed) ── */}
      <Card title="System Overview" className="mb-6">
        <div className="flex items-center gap-1">
          {TABS.map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`btn btn-sm ${activeTab === tab ? "btn-neutral" : "btn-ghost"}`}
            >
              {tab}
            </button>
          ))}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-box border border-base-300 bg-base-200 p-4 text-center">
            <p className="text-sm text-base-content/60">App Name</p>
            <p className="text-lg font-semibold">{serverState.app_name}</p>
          </div>
          <div className="rounded-box border border-base-300 bg-base-200 p-4 text-center">
            <p className="text-sm text-base-content/60">Version</p>
            <p className="text-lg font-semibold">v{serverState.version}</p>
          </div>
          <div className="rounded-box border border-base-300 bg-base-200 p-4 text-center">
            <p className="text-sm text-base-content/60">Collections</p>
            <p className="text-lg font-semibold">{collections?.collections?.length ?? "…"}</p>
          </div>
        </div>
      </Card>

      {/* ── Two-Column Row ── */}
      <div className="mb-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Recent Collections */}
        <Card
          title={
            <div className="flex w-full items-center justify-between">
              <span>Collections</span>
              <a href="/collections" className="btn btn-ghost btn-xs text-primary">
                View All
              </a>
            </div>
          }
        >
          <div className="divide-y divide-base-200">
            {(collections?.collections ?? []).slice(0, 5).map((c: any) => (
              <div
                key={c.id}
                className="flex items-center justify-between py-2.5 first:pt-0 last:pb-0"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary">
                    <Database size={15} />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{c.name}</p>
                    <p className="truncate text-xs text-base-content/50">{c.physical_table}</p>
                  </div>
                </div>
                <Badge kind={c.is_public ? "info" : "ok"}>
                  {c.is_public ? "public" : "private"}
                </Badge>
              </div>
            ))}
            {collections && collections.collections.length === 0 && (
              <p className="py-4 text-center text-sm text-base-content/50">No collections yet.</p>
            )}
          </div>
        </Card>

        {/* Quick Actions */}
        <Card title="Quick Actions">
          <div className="grid grid-cols-2 gap-3">
            {actionItems.map((item) => {
              const Icon = item.icon;
              return (
                <a
                  key={item.label}
                  href={item.href}
                  className="flex flex-col items-center gap-2 rounded-box border border-base-300 p-4 text-center hover:border-primary/50 hover:bg-primary/5 transition-colors"
                >
                  <Icon size={22} className="text-primary" />
                  <span className="text-sm font-medium">{item.label}</span>
                </a>
              );
            })}
          </div>
        </Card>
      </div>

      {/* ── Activity Table ── */}
      <Card
        title={
          <div className="flex w-full items-center justify-between">
            <span>Recent Activity</span>
            <div className="flex items-center gap-1">
              <button type="button" className="btn btn-ghost btn-xs btn-square" title="Download">
                <Download size={14} />
              </button>
              <button type="button" className="btn btn-ghost btn-xs btn-square" title="Share">
                <Share2 size={14} />
              </button>
              <button type="button" className="btn btn-ghost btn-xs btn-square" title="More">
                <MoreHorizontal size={14} />
              </button>
            </div>
          </div>
        }
      >
        <div className="overflow-x-auto">
          <table className="table table-zebra table-sm">
            <thead>
              <tr>
                <th>Action</th>
                <th>Collection</th>
                <th>User</th>
                <th className="text-right">Time</th>
              </tr>
            </thead>
            <tbody>
              {(audit?.entries ?? []).map((entry: any) => (
                <tr key={entry.id}>
                  <td>
                    <Badge
                      kind={
                        entry.action === "delete"
                          ? "warn"
                          : entry.action === "create"
                            ? "ok"
                            : "info"
                      }
                    >
                      {entry.action}
                    </Badge>
                  </td>
                  <td className="text-sm">{entry.collection_name || "—"}</td>
                  <td className="text-sm text-base-content/60">{entry.user_id || "—"}</td>
                  <td className="text-right text-sm text-base-content/50 tabular-nums">
                    {String(entry.created_at).slice(0, 19).replace("T", " ")}
                  </td>
                </tr>
              ))}
              {audit && audit.entries.length === 0 && (
                <tr>
                  <td colSpan={4} className="text-center text-base-content/50">
                    No activity yet.
                  </td>
                </tr>
              )}
              {!audit && (
                <tr>
                  <td colSpan={4} className="text-center text-base-content/50">
                    Loading…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </ConsoleShell>
  );
}
