// SQL Macros: list + create stored macro fragments (PRD M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, Input, Label, Modal, PageHeader } from "../../components/ui";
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
  const [createOpen, setCreateOpen] = useState(false);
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
    if (!name.trim()) return;
    try {
      await apiPost("/api/v1/macros/create", { name, body });
      setName("");
      setBody("");
      setCreateOpen(false);
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/macros">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col -mx-6 -mt-2">
        <PageHeader
          title={t("SQL Macros")}
          subtitle={serverState.app_name}
          actions={
            <button type="button" className="btn btn-neutral rounded-xl btn-sm" onClick={() => setCreateOpen(true)}>
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
              </svg>
              {t("Create macro")}
            </button>
          }
        />
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {stats ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {Object.entries(stats.by_action).map(([action, n]) => (
                <div key={action} className="rounded-2xl border border-base-300 bg-base-100 p-4">
                  <strong className="text-2xl font-bold">{n}</strong>
                  <p className="mt-1 text-xs text-base-content/50 font-mono">{action}</p>
                </div>
              ))}
            </div>
          ) : null}

          <Card title={`${macros.length} ${t("macro(s)")}`}>
            <div className="overflow-x-auto">
              <table className="table">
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
                        <code className="font-mono text-sm">{m.name}</code>
                      </td>
                      <td className="text-sm text-base-content/50">{m.description ?? "—"}</td>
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
                      <td colSpan={3} className="text-base-content/50">
                        {t("No macros yet.")}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-base-content/50">
              {t("Fragments are inlined into rule WHERE clauses; DML/`;` rejected.")}
            </p>
          </Card>
        </div>
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t("Create macro")}
        subtitle={t("Store a reusable SQL fragment for rule conditions.")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setCreateOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-neutral rounded-xl" onClick={create}>
              {t("Create")}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <Label htmlFor="macro-name">{t("Name")}</Label>
            <Input
              id="macro-name"
              className="input-bordered rounded-xl font-mono"
              placeholder={t("e.g. @my_condition")}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="macro-body">{t("SQL fragment")}</Label>
            <textarea
              id="macro-body"
              className="textarea textarea-bordered textarea-sm rounded-xl w-full font-mono"
              rows={3}
              placeholder={'e.g. "status" = \'active\''}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
        </div>
      </Modal>
    </ConsoleShell>
  );
}
