// @ts-nocheck
// Audit Logs viewer (PRD M5, GxP entries with checksums).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type AuditEntry = {
  id: string;
  user_id: string;
  action: string;
  collection_name: string;
  record_id: string | null;
  checksum: string;
  created_at: string;
};

export default function AuditPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [actionFilter, setActionFilter] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    apiPost<{ entries: AuditEntry[] }>("/api/v1/audit/list", {
      limit: 100,
      action: actionFilter || undefined,
    })
      .then((r) => setEntries(r.entries))
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, [actionFilter]);

  return (
    <ConsoleShell active="/audit">
      <h1>{t("Audit Logs")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <Card title={`Audit trail (${entries.length} entries)`}>
        <div className="form-row">
          <label htmlFor="action-filter">{t("Action")}</label>
          <select
            id="action-filter"
            value={actionFilter}
            onChange={(e) => setActionFilter(e.target.value)}
          >
            <option value="">{t("all")}</option>
            <option value="create">{t("create")}</option>
            <option value="update">{t("update")}</option>
            <option value="delete">{t("delete")}</option>
          </select>
          {!loading && entries.length === 0 ? (
            <span className="muted">{t("No entries (audit requires the admin role).")}</span>
          ) : null}
        </div>
        {entries.length > 0 ? (
          <table>
            <thead>
              <tr>
                <th>{t("Action")}</th>
                <th>{t("Collection")}</th>
                <th>{t("Record")}</th>
                <th>{t("Time")}</th>
                <th>{t("Checksum")}</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr key={entry.id}>
                  <td>
                    <Badge kind={entry.action === "delete" ? "warn" : "info"}>{entry.action}</Badge>
                  </td>
                  <td>{entry.collection_name ?? "—"}</td>
                  <td className="muted">{entry.record_id ? entry.record_id.slice(0, 8) : "—"}</td>
                  <td className="muted">{String(entry.created_at).slice(0, 19)}</td>
                  <td className="muted" title={entry.checksum}>
                    {entry.checksum.slice(0, 12)}…
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </Card>
    </ConsoleShell>
  );
}
