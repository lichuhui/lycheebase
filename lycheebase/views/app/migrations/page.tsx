// @ts-nocheck
// Migrations Viewer: Iceaxe revision history (PRD M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";

type Migration = { file: string; revision: string; applied: boolean };

export default function MigrationsPage() {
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
      <h1>Migrations</h1>
      <p className="muted">
        {serverState.app_name} · active revision: {activeRevision ?? "none"}
      </p>
      <ErrorNote message={error} />

      <Card title={`${migrations.length} revision(s)`}>
        <table>
          <thead>
            <tr>
              <th>Revision</th>
              <th>File</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {migrations.map((m) => (
              <tr key={m.revision}>
                <td>
                  <code>{m.revision}</code>
                </td>
                <td className="muted">{m.file}</td>
                <td>
                  {m.applied ? (
                    <Badge kind="ok">applied</Badge>
                  ) : (
                    <Badge kind="warn">pending</Badge>
                  )}
                </td>
              </tr>
            ))}
            {migrations.length === 0 ? (
              <tr>
                <td colSpan={3} className="muted">
                  No migrations found.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
