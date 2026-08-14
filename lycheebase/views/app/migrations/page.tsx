// Migrations Viewer: Iceaxe revision history (PRD M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, PageHeader } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Migration = { file: string; revision: string; applied: boolean };

export default function MigrationsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [migrations, setMigrations] = useState<Migration[]>([]);
  const [activeRevision, setActiveRevision] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiPost<{ migrations: Migration[]; active_revision: string | null }>(
      "/api/v1/migrations/list",
      {},
    )
      .then((r) => {
        setMigrations(r.migrations);
        setActiveRevision(r.active_revision);
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <ConsoleShell active="/migrations">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
        <PageHeader
          title={t("Migrations")}
          subtitle={`${serverState.app_name} · active revision: ${activeRevision ?? "none"}`}
        />
        <div className="flex-1 overflow-y-auto p-6">
          <Card title={`${migrations.length} ${t("revision(s)")}`}>
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t("Revision")}</th>
                    <th>{t("File")}</th>
                    <th>{t("Status")}</th>
                  </tr>
                </thead>
                <tbody>
                  {migrations.map((m) => (
                    <tr key={m.revision}>
                      <td>
                        <code className="font-mono text-sm">{m.revision}</code>
                      </td>
                      <td className="text-sm text-base-content/50 font-mono">{m.file}</td>
                      <td>
                        {m.applied ? (
                          <Badge kind="ok">{t("applied")}</Badge>
                        ) : (
                          <Badge kind="warn">{t("pending")}</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                  {migrations.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="text-base-content/50">
                        {t("No migrations found.")}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
    </ConsoleShell>
  );
}
