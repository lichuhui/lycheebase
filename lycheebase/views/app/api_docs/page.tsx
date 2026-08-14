// API reference: endpoint inventory + system status (PRD M6).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, PageHeader } from "../../components/ui";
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
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
        <PageHeader title={t("API Reference")} subtitle={serverState.app_name} />
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {status ? (
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
                <strong className="text-2xl font-bold">{status.active_collections}</strong>
                <p className="mt-1 text-xs text-base-content/50">{t("collections")}</p>
              </div>
              <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
                <strong className="text-2xl font-bold">{status.users}</strong>
                <p className="mt-1 text-xs text-base-content/50">{t("users")}</p>
              </div>
              <div className="rounded-2xl border border-base-300 bg-base-100 p-4">
                <strong className="text-2xl font-bold">v{status.api_version}</strong>
                <p className="mt-1 text-xs text-base-content/50">{t("api version")}</p>
              </div>
            </div>
          ) : null}

          <Card title={`${t("Common endpoints")} (${ENDPOINTS.length} ${t("shown")})`}>
            <div className="overflow-x-auto">
              <table className="table">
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
                        <code className="font-mono text-sm">{path}</code>
                      </td>
                      <td className="text-sm text-base-content/50">{purpose}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
    </ConsoleShell>
  );
}
