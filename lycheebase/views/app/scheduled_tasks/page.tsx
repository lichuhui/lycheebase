// Scheduled tasks: Waymark cron schedules (PRD M4/M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, Input, Label, Modal, confirmDialog } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { Pagination } from "../../components/pagination";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Schedule = {
  id: string;
  workflow_name: string;
  schedule_name: string;
  cron_expression: string;
  is_enabled: boolean;
  status?: string;
  next_run_at?: string | null;
  last_run_at?: string | null;
};

export default function ScheduledTasksPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [schedules, setSchedules] = useState<Schedule[]>([]);
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
    const [search, setSearch] = useState("");
  const [spinning, setSpinning] = useState(false);
  const filtered = schedules.filter((schedule_) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (schedule_.schedule_name ?? "").toLowerCase().includes(q) || (schedule_.workflow_name ?? "").toLowerCase().includes(q);
  });
const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const start = (curPage - 1) * pageSize;
const slice = filtered.slice(start, start + pageSize);
  const refresh = () => {
    setSpinning(true);
    load();
    setTimeout(() => setSpinning(false), 600);
  };
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [workflowNames, setWorkflowNames] = useState<string[]>([]);
  const [nWorkflow, setNWorkflow] = useState("");
  const [nName, setNName] = useState("");
  const [nCron, setNCron] = useState("0 * * * *");

  const createSchedule = async () => {
    if (!nWorkflow || !nName.trim()) return;
    try {
      await apiPost("/api/v1/schedules/create", { workflow: nWorkflow, schedule_name: nName.trim(), schedule: nCron });
      setCreateOpen(false);
      setNName("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    apiPost<{ workflows: { name: string; built_in?: boolean }[] }>("/api/v1/workflows/list", {})
      .then((r) => setWorkflowNames((r.workflows ?? []).filter((w) => !w.built_in).map((w) => w.name)))
      .catch(() => {});
  }, []);

  const load = () => {
    apiPost<{ schedules: Schedule[] }>("/api/v1/schedules/list", {})
      .then((r) => setSchedules(r.schedules ?? []))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(load, []);

  const pause = async (s: Schedule) => {
    try {
      await apiPost("/api/v1/schedules/pause", {
        workflow: s.workflow_name,
        schedule_name: s.schedule_name,
      });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const resume = async (s: Schedule) => {
    try {
      await apiPost("/api/v1/schedules/resume", {
        workflow: s.workflow_name,
        schedule_name: s.schedule_name,
      });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const runNow = async (s: Schedule) => {
    try {
      await apiPost("/api/v1/schedules/run", {
        workflow: s.workflow_name,
        schedule_name: s.schedule_name,
      });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const remove = async (s: Schedule) => {
    if (!(await confirmDialog(t('Delete schedule "{name}"?', { name: s.schedule_name })))) return;
    try {
      await apiPost("/api/v1/schedules/delete", {
        workflow: s.workflow_name,
        schedule_name: s.schedule_name,
      });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/scheduled_tasks">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
        
        <div className="flex-1 min-h-0 overflow-y-auto p-6">
          <Card title={`${t("Cron schedules")} (${schedules.length})`} actions={
            <>
              <button type="button" className="btn btn-outline btn-square rounded-xl" title={t("Refresh")} onClick={refresh}>
                <svg className={`w-4 h-4 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                </svg>
              </button>
              <button type="button" className="btn btn-primary rounded-xl btn-sm" onClick={() => setCreateOpen(true)}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
                {t("Create schedule")}
              </button>
            </>
          }>
            <div className="mb-4 flex items-center gap-2">
              <label className="input input-bordered rounded-xl flex-1 max-w-sm flex items-center gap-2.5">
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-base-content/40" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                </svg>
                <input data-lb-search type="text" className="grow" placeholder={t("Search schedules...")} aria-label={t("Search schedules...")} value={search} onChange={(e) => { setSearch(e.target.value); setCurPage(1); }} />
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t("Workflow")}</th>
                    <th>{t("Schedule")}</th>
                    <th>{t("Cron")}</th>
                    <th>{t("Status")}</th>
                    <th>{t("Next run")}</th>
                    <th className="w-56"></th>
                  </tr>
                </thead>
                <tbody>
                  {slice.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <code className="font-mono text-sm">{s.workflow_name}</code>
                      </td>
                      <td className="text-sm">{s.schedule_name}</td>
                      <td>
                        <code className="font-mono text-sm">{s.cron_expression}</code>
                      </td>
                      <td>
                        {(s.status ?? (s.is_enabled ? "active" : "paused")) === "active" ? (
                          <Badge kind="ok">{t("enabled")}</Badge>
                        ) : (
                          <Badge kind="warn">{t("paused")}</Badge>
                        )}
                      </td>
                      <td className="text-xs">
                        {s.next_run_at ? new Date(s.next_run_at).toLocaleString() : <span className="opacity-50">—</span>}
                        {s.last_run_at ? (
                          <div className="opacity-50">{t("Last")}: {new Date(s.last_run_at).toLocaleString()}</div>
                        ) : null}
                      </td>
                      <td>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            className="btn btn-outline rounded-xl btn-xs"
                            onClick={() => (s.is_enabled ? pause(s) : resume(s))}
                          >
                            {s.is_enabled ? t("Pause") : t("Resume")}
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline rounded-xl btn-xs"
                            onClick={() => runNow(s)}
                          >
                            {t("Run now")}
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs btn-square btn-error"
                            title={t("Delete")}
                            onClick={() => remove(s)}
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                            </svg>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {schedules.length === 0 ? (
                    <tr>
                      <td className="text-base-content/50" colSpan={6}>
                        {t("No schedules yet.")}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
                        {/* Pagination */}
<Pagination
  total={filtered.length}
  page={curPage}
  pageSize={pageSize}
  onPageChange={setCurPage}
  onPageSizeChange={setPageSize}
/>


          </Card>
        </div>
      </div>
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t("Create schedule")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setCreateOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-primary rounded-xl" onClick={createSchedule} disabled={!nWorkflow || !nName.trim()}>
              {t("Create")}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <Label htmlFor="sch-workflow">{t("Workflow")}</Label>
            <select id="sch-workflow" className="select select-bordered rounded-xl w-full mt-1" value={nWorkflow} onChange={(e) => setNWorkflow(e.target.value)}>
              <option value="">{t("Select workflow...")}</option>
              {workflowNames.map((w) => (
                <option key={w} value={w}>{w}</option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="sch-name">{t("Schedule name")}</Label>
            <Input id="sch-name" className="input-bordered rounded-xl" value={nName} onChange={(e) => setNName(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="sch-cron">{t("Cron expression")}</Label>
            <Input id="sch-cron" className="input-bordered rounded-xl font-mono" placeholder="0 * * * *" value={nCron} onChange={(e) => setNCron(e.target.value)} />
          </div>
        </div>
      </Modal>
    </ConsoleShell>
  );
}
