// @ts-nocheck
// SQL Macros: list + create stored macro fragments (PRD M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Macro = { name: string; description: string | null; is_active: boolean };
type AuditStats = { by_action: Record<string, number> };
export default function MacrosPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [macros, setMacros] = useState<Macro[]>([]);
  const [stats, setStats] = useState<AuditStats | null>(null);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [body, setBody] = useState("");

  const load = () => {
    apiPost<{ macros: Macro[] }>("/api/v1/macros/list", {})
      .then((r) => setMacros(r.macros))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => {
    load();
    apiPost<AuditStats>("/api/v1/audit/stats", {})
      .then(setStats)
      .catch(() => {});
  }, []);

  const create = async () => {
    try {
      await apiPost("/api/v1/macros/create", { name, body });
      setName("");
      setBody("");
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/macros">
      <h1>{t("SQL Macros")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      {stats ? (
        <Card title={t("Audit activity")}>
          <div className="stat-grid">
            {Object.entries(stats.by_action).map(([action, n]) => (
              <div key={action} className="stat">
                <strong>{n}</strong>
                <span className="muted">{action}</span>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <Card title={t("Create macro")}>
        <div className="form-row">
          <label htmlFor="macro-name">{t("Name")}</label>
          <input
            id="macro-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("e.g. @my_condition")}
          />
        </div>
        <div className="form-row">
          <label htmlFor="macro-body">{t("SQL fragment")}</label>
          <input
            id="macro-body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={"e.g. \"status\" = 'active'"}
          />
        </div>
        <button type="button" onClick={create}>
          Create
        </button>
        <p className="muted">Fragments are inlined into rule WHERE clauses; DML/`;` rejected.</p>
      </Card>

      <Card title={`${macros.length} macro(s)`}>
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
                  <code>{m.name}</code>
                </td>
                <td className="muted">{m.description ?? "—"}</td>
                <td>
                  {m.is_active ? (
                    <Badge kind="ok">{t("active")}</Badge>
                  ) : (
                    <Badge kind="warn">{t("inactive")}</Badge>
                  )}
                </td>
              </tr>
            ))}
            {macros.length === 0 ? (
              <tr>
                <td colSpan={3} className="muted">
                  No macros yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
