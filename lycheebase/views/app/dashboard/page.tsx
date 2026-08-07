// @ts-nocheck
// Dashboard: account overview with live stats from the headless API (M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";

type CollectionsResponse = { collections: Array<Record<string, unknown>> };
type AuditResponse = {
  entries: Array<{ action: string; collection_name: string; created_at: string }>;
};

export default function DashboardPage() {
  const serverState = useServer();
  const [collections, setCollections] = useState<CollectionsResponse | null>(null);
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiPost<CollectionsResponse>("/api/v1/collections/list", {})
      .then(setCollections)
      .catch((err: Error) => setError(err.message));
    apiPost<AuditResponse>("/api/v1/audit/list", { limit: 8 })
      .then(setAudit)
      .catch(() => setError((prev) => prev || "Audit requires admin role."));
  }, []);

  return (
    <ConsoleShell active="/dashboard">
      <h1>Dashboard</h1>
      <p className="muted">
        {serverState.app_name} v{serverState.version}
      </p>
      {error ? <p className="error">{error}</p> : null}

      <div className="stat-grid">
        <div className="stat">
          <div className="value">{collections?.collections?.length ?? "…"}</div>
          <div className="label">Collections</div>
        </div>
        <div className="stat">
          <div className="value">{audit?.entries?.length ?? "…"}</div>
          <div className="label">Recent events</div>
        </div>
      </div>

      <Card title="Collections">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Table</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {(collections?.collections ?? []).map((c: any) => (
              <tr key={c.id}>
                <td>{c.name}</td>
                <td className="muted">{c.physical_table}</td>
                <td>
                  {c.is_public ? (
                    <Badge kind="info">public</Badge>
                  ) : (
                    <Badge kind="ok">private</Badge>
                  )}
                </td>
              </tr>
            ))}
            {collections && collections.collections.length === 0 ? (
              <tr>
                <td colSpan={3} className="muted">
                  No collections yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>

      <Card title="Recent activity">
        <table>
          <thead>
            <tr>
              <th>Action</th>
              <th>Collection</th>
              <th>Time</th>
            </tr>
          </thead>
          <tbody>
            {(audit?.entries ?? []).map((entry: any) => (
              <tr key={entry.id}>
                <td>
                  <Badge kind={entry.action === "delete" ? "warn" : "info"}>{entry.action}</Badge>
                </td>
                <td>{entry.collection_name}</td>
                <td className="muted">{String(entry.created_at).slice(0, 19)}</td>
              </tr>
            ))}
            {audit && audit.entries.length === 0 ? (
              <tr>
                <td colSpan={3} className="muted">
                  No activity yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
