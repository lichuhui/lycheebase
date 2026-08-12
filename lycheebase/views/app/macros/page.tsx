// SQL Macros: list + create/edit/test/delete stored macro fragments (M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, Input, Label, Modal, PageHeader } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Macro = { name: string; description: string | null; is_active: boolean };
type AuditStats = { by_action: Record<string, number> };
type TestResult = { sql: string; params: string[] };

export default function MacrosPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [macros, setMacros] = useState<Macro[]>([]);
  const [stats, setStats] = useState<AuditStats | null>(null);
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [description, setDescription] = useState("");
  const [edit, setEdit] = useState<Macro | null>(null);
  const [editBody, setEditBody] = useState("");
  const [editDesc, setEditDesc] = useState("");
  const [editActive, setEditActive] = useState(true);
  const [test, setTest] = useState<{ name: string } | null>(null);
  const [testArgs, setTestArgs] = useState("");
  const [testResult, setTestResult] = useState<TestResult | null>(null);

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
    if (!name.trim() || !body.trim()) return;
    try {
      await apiPost("/api/v1/macros/create", { name, body, description: description || null });
      setName("");
      setBody("");
      setDescription("");
      setCreateOpen(false);
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const openEdit = (m: Macro) => {
    apiPost<{ macro: Macro & { body: string } }>("/api/v1/macros/get", { name: m.name })
      .then((r) => {
        setEdit(r.macro);
        setEditBody(r.macro.body);
        setEditDesc(r.macro.description ?? "");
        setEditActive(r.macro.is_active);
      })
      .catch((err: Error) => setError(err.message));
  };

  const saveEdit = async () => {
    if (!edit) return;
    try {
      await apiPost("/api/v1/macros/update", {
        name: edit.name,
        body: editBody,
        description: editDesc || null,
        is_active: editActive,
      });
      setEdit(null);
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async (m: Macro) => {
    if (!window.confirm(`${t("Delete macro")} ${m.name}?`)) return;
    try {
      await apiPost("/api/v1/macros/delete", { name: m.name });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const runTest = async () => {
    if (!test) return;
    try {
      const args = testArgs
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const r = await apiPost<TestResult>("/api/v1/macros/test", { name: test.name, args });
      setTestResult(r);
      setError("");
    } catch (err) {
      setError((err as Error).message);
      setTestResult(null);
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
                    <th className="w-52"></th>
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
                      <td>
                        <div className="flex items-center gap-1">
                          <button type="button" className="btn btn-outline rounded-xl btn-xs" onClick={() => { setTest({ name: m.name }); setTestArgs(""); setTestResult(null); }}>
                            {t("Test")}
                          </button>
                          <button type="button" className="btn btn-outline rounded-xl btn-xs" onClick={() => openEdit(m)}>
                            {t("Edit")}
                          </button>
                          <button type="button" className="btn btn-outline rounded-xl btn-xs btn-error" onClick={() => remove(m)}>
                            {t("Delete")}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {macros.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="text-base-content/50">
                        {t("No macros yet.")}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-base-content/50">
              {t("Fragments are inlined into rule WHERE clauses; DML/`;` rejected. Use $1..$N for args and @request.auth.id/account_id/role for context.")}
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
            <Label htmlFor="macro-desc">{t("Description")}</Label>
            <Input
              id="macro-desc"
              className="input-bordered rounded-xl"
              placeholder={t("What does this macro check?")}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="macro-body">{t("SQL fragment")}</Label>
            <textarea
              id="macro-body"
              className="textarea textarea-bordered textarea-sm rounded-xl w-full font-mono"
              rows={3}
              placeholder={'e.g. "status" = $1'}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={!!edit}
        onClose={() => setEdit(null)}
        title={edit ? `${t("Edit")} ${edit.name}` : ""}
        subtitle={t("Update the fragment, description, or active state.")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setEdit(null)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-neutral rounded-xl" onClick={saveEdit}>
              {t("Save")}
            </button>
          </>
        }
      >
        {edit ? (
          <div className="space-y-4">
            <div>
              <Label htmlFor="edit-body">{t("SQL fragment")}</Label>
              <textarea
                id="edit-body"
                className="textarea textarea-bordered textarea-sm rounded-xl w-full font-mono"
                rows={4}
                value={editBody}
                onChange={(e) => setEditBody(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="edit-desc">{t("Description")}</Label>
              <Input
                id="edit-desc"
                className="input-bordered rounded-xl"
                value={editDesc}
                onChange={(e) => setEditDesc(e.target.value)}
              />
            </div>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                className="checkbox checkbox-sm rounded"
                checked={editActive}
                onChange={(e) => setEditActive(e.target.checked)}
              />
              {t("Active")}
            </label>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={!!test}
        onClose={() => setTest(null)}
        title={test ? `${t("Test")} ${test.name}` : ""}
        subtitle={t("Compile the fragment with argument values.")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setTest(null)}>
              {t("Close")}
            </button>
            <button type="button" className="btn btn-neutral rounded-xl" onClick={runTest}>
              {t("Run test")}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <Label htmlFor="test-args">{t("Arguments (comma-separated)")}</Label>
            <Input
              id="test-args"
              className="input-bordered rounded-xl font-mono"
              placeholder={t("e.g. gadget, admin")}
              value={testArgs}
              onChange={(e) => setTestArgs(e.target.value)}
            />
          </div>
          {testResult ? (
            <div className="space-y-2">
              <div>
                <Label>{t("Compiled SQL")}</Label>
                <pre className="rounded-xl bg-base-200 p-3 text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all">
                  {testResult.sql}
                </pre>
              </div>
              <div>
                <Label>{t("Bound params")}</Label>
                <pre className="rounded-xl bg-base-200 p-3 text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all">
                  {testResult.params.length ? testResult.params.join(", ") : "—"}
                </pre>
              </div>
            </div>
          ) : null}
        </div>
      </Modal>
    </ConsoleShell>
  );
}
