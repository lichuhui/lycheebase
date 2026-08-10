// @ts-nocheck
// API reference: endpoint inventory + system status (PRD M6).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Status = {
  api_version: string;
  active_collections: number;
  users: number;
  db_time: string;
};

const ENDPOINTS: Array<[string, string, string]> = [
  ["POST", "/api/v1/collections/create", "Create a collection"],
  ["POST", "/api/v1/collections/list", "List collections"],
  ["POST", "/api/v1/collections/{id}/records/create", "Create a record"],
  ["POST", "/api/v1/collections/{id}/records/list", "List records"],
  ["POST", "/api/v1/collections/{id}/records/get", "Get a record"],
  ["POST", "/api/v1/collections/{id}/records/update", "Update a record"],
  ["POST", "/api/v1/collections/{id}/records/delete", "Delete a record"],
  ["POST", "/api/v1/collections/{id}/records/aggregate", "Aggregate records"],
  ["POST", "/api/v1/collections/{id}/records/search", "Search records"],
  ["POST", "/api/v1/collections/{id}/records/upsert", "Upsert a record"],
  ["POST", "/api/v1/users/list", "List account users"],
  ["POST", "/api/v1/roles/list", "List roles"],
  ["POST", "/api/v1/audit/list", "List audit entries"],
  ["POST", "/api/v1/api_keys/create", "Create an API key"],
  ["POST", "/api/v1/webhooks/create", "Create a webhook"],
  ["POST", "/api/v1/schedules/create", "Create a schedule"],
  ["POST", "/api/v1/files/upload", "Upload a file"],
  ["POST", "/api/v1/stream", "Realtime event stream (SSE)"],
];

export default function ApiDocsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiPost<Status>("/api/v1/system/status", {})
      .then(setStatus)
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <ConsoleShell active="/api_docs">
      <h1>{t("API Reference")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      {status ? (
        <div className="stat-grid">
          <div className="stat">
            <strong>{status.active_collections}</strong>
            <span className="muted">{t("collections")}</span>
          </div>
          <div className="stat">
            <strong>{status.users}</strong>
            <span className="muted">{t("users")}</span>
          </div>
          <div className="stat">
            <strong>v{status.api_version}</strong>
            <span className="muted">{t("api version")}</span>
          </div>
        </div>
      ) : null}

      <Card title={`Common endpoints (${ENDPOINTS.length} shown)`}>
        <table>
          <thead>
            <tr>
              <th>{t("Method")}</th>
              <th>{t("Path")}</th>
              <th>{t("Purpose")}</th>
            </tr>
          </thead>
          <tbody>
            {ENDPOINTS.map(([method, path, purpose]) => (
              <tr key={path}>
                <td>
                  <Badge kind="info">{method}</Badge>
                </td>
                <td>
                  <code>{path}</code>
                </td>
                <td className="muted">{purpose}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
