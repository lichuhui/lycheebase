// @ts-nocheck
// Security overview: SQL macros + audit activity (PRD M3/M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Macro = { name: string; description: string | null; is_active: boolean };
type AuditStats = { by_action: Record<string, number> };

export default function SecurityPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [macros, setMacros] = useState<Macro[]>([]);
  const [stats, setStats] = useState<AuditStats | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiPost<{ macros: Macro[] }>("/api/v1/macros/list", {})
      .then((r) => setMacros(r.macros ?? []))
      .catch((err: Error) => setError(err.message));
    apiPost<AuditStats>("/api/v1/audit/stats", {})
      .then(setStats)
      .catch(() => {});
  }, []);

  return (
    <ConsoleShell active="/security">
      <h1>{t("Security")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      {stats ? (
        <div className="stat-grid">
          {Object.entries(stats.by_action).map(([action, n]) => (
            <div key={action} className="stat">
              <strong>{n}</strong>
              <span className="muted">{action}</span>
            </div>
          ))}
        </div>
      ) : null}

      <Card title={`SQL macros (${macros.length})`}>
        <table>
          <thead>
            <tr>
              <th>{t("Name")}</th>
              <th>{t("Description")}</th>
              <th>{t("Status")}</th>
            </tr>
          </thead>
          <tbody>
            {macros.map((m) => (
              <tr key={m.name}>
                <td>
                  <code>@{m.name}</code>
                </td>
                <td className="muted">{m.description ?? "—"}</td>
                <td>
                  {m.is_active ? (
                    <Badge kind="ok">{t("active")}</Badge>
                  ) : (
                    <Badge kind="warn">{t("disabled")}</Badge>
                  )}
                </td>
              </tr>
            ))}
            {macros.length === 0 ? (
              <tr>
                <td className="muted" colSpan={3}>
                  No macros defined.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
