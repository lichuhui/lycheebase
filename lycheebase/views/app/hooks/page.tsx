// Hooks: record-event -> workflow triggers (PRD M4/M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, Input, Label, Modal } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
type Collection = { id: string; name: string };
import { useI18n } from "../../lib/i18n";

type Hook = {
  id: string;
  collection_id: string;
  event: string;
  workflow: string;
  is_active: boolean;
};

export default function HooksPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [hooks, setHooks] = useState<Hook[]>([]);
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
    const [search, setSearch] = useState("");
  const [spinning, setSpinning] = useState(false);
  const filtered = hooks.filter((hook_) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (hook_.event ?? "").toLowerCase().includes(q) || (hook_.workflow ?? "").toLowerCase().includes(q);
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
  const [collections, setCollections] = useState<Collection[]>([]);
  const [workflowNames, setWorkflowNames] = useState<string[]>([]);
  const [nCollection, setNCollection] = useState("");
  const [nEvent, setNEvent] = useState("create");
  const [nWorkflow, setNWorkflow] = useState("");

  const createHook = async () => {
    if (!nCollection || !nWorkflow) return;
    try {
      await apiPost("/api/v1/hooks/create", { collection_id: nCollection, event: nEvent, workflow: nWorkflow });
      setCreateOpen(false);
      setNWorkflow("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    apiPost<{ collections: Collection[] }>("/api/v1/collections/list", {})
      .then((r) => setCollections(r.collections ?? []))
      .catch(() => {});
    apiPost<{ workflows: string[] }>("/api/v1/workflows/list", {})
      .then((r) => setWorkflowNames(r.workflows ?? []))
      .catch(() => {});
  }, []);

  const load = () => {
    apiPost<{ hooks: Hook[] }>("/api/v1/hooks/list", {})
      .then((r) => setHooks(r.hooks ?? []))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(load, []);

  const remove = async (hook: Hook) => {
    if (!window.confirm(t('Delete hook "{workflow}"?', { workflow: hook.workflow }))) return;
    try {
      await apiPost("/api/v1/hooks/delete", { id: hook.id });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/hooks">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
        
        <div className="flex-1 min-h-0 overflow-y-auto p-6">
          <Card title={`${t("Record hooks")} (${hooks.length})`} actions={
            <>
              <button type="button" className="btn btn-outline btn-square rounded-xl" title={t("Refresh")} onClick={refresh}>
                <svg className={`w-4 h-4 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                </svg>
              </button>
              <button type="button" className="btn btn-neutral rounded-xl btn-sm" onClick={() => setCreateOpen(true)}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
                {t("Create hook")}
              </button>
            </>
          }>
            <div className="mb-4 flex items-center gap-2">
              <label className="input input-bordered rounded-xl flex-1 max-w-sm flex items-center gap-2.5">
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-base-content/40" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                </svg>
                <input type="text" className="grow" placeholder={t("Search hooks...")} value={search} onChange={(e) => { setSearch(e.target.value); setCurPage(1); }} />
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t("Event")}</th>
                    <th>{t("Workflow")}</th>
                    <th>{t("Status")}</th>
                    <th className="w-20"></th>
                  </tr>
                </thead>
                <tbody>
                  {slice.map((h) => (
                    <tr key={h.id}>
                      <td>
                        <Badge kind="info">{h.event}</Badge>
                      </td>
                      <td>
                        <code className="font-mono text-sm">{h.workflow}</code>
                      </td>
                      <td>
                        {h.is_active ? (
                          <Badge kind="ok">{t("active")}</Badge>
                        ) : (
                          <Badge kind="warn">{t("paused")}</Badge>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs btn-square btn-error"
                          title={t("Delete")}
                          onClick={() => remove(h)}
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                          </svg>
                        </button>
                      </td>
                    </tr>
                  ))}
                  {hooks.length === 0 ? (
                    <tr>
                      <td className="text-base-content/50" colSpan={4}>
                        {t("No hooks yet.")}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
                        {/* Pagination */}
                        <div className="flex flex-wrap items-center justify-between gap-4 mt-4">
                          <div className="flex items-center gap-3">
                            <span className="text-sm text-base-content/50">{t("Rows per page")}</span>
                            <select className="select select-bordered select-sm rounded-lg" style={{ width: "4.5rem" }} value={pageSize} onChange={(e) => { setPageSize(parseInt(e.target.value, 10)); setCurPage(1); }}>
                              {[10, 25, 50, 100].map((s) => (
                                <option key={s}>{s}</option>
                              ))}
                            </select>
                            <span className="text-sm text-base-content/50 ml-2 whitespace-nowrap">
                              {hooks.length
                                ? `${t("Showing")} ${start + 1} ${t("to")} ${Math.min(start + pageSize, filtered.length)} ${t("of")} ${hooks.length} ${t("entries")}`
                                : `${t("Showing")} 0 ${t("to")} 0 ${t("of")} 0 ${t("entries")}`}
                            </span>
                          </div>
                          <div className="join">
                            <button type="button" className="join-item btn btn-sm" disabled={curPage <= 1} onClick={() => setCurPage(curPage - 1)}>‹ {t("Previous")}</button>
                            {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                              <button key={p} type="button" className={`join-item btn btn-sm ${p === curPage ? "btn-active btn-neutral" : ""}`} onClick={() => setCurPage(p)}>
                                {p}
                              </button>
                            ))}
                            <button type="button" className="join-item btn btn-sm" disabled={curPage >= totalPages} onClick={() => setCurPage(curPage + 1)}>{t("Next")} ›</button>
                          </div>
                        </div>

          </Card>
        </div>
      </div>
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t("Create hook")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setCreateOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-neutral rounded-xl" onClick={createHook} disabled={!nCollection || !nWorkflow}>
              {t("Create")}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <Label htmlFor="hook-collection">{t("Collection")}</Label>
            <select id="hook-collection" className="select select-bordered rounded-xl w-full mt-1" value={nCollection} onChange={(e) => setNCollection(e.target.value)}>
              <option value="">{t("Select collection...")}</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <Label htmlFor="hook-event">{t("Event")}</Label>
            <select id="hook-event" className="select select-bordered rounded-xl w-full mt-1" value={nEvent} onChange={(e) => setNEvent(e.target.value)}>
              <option value="create">{t("create")}</option>
              <option value="update">{t("update")}</option>
              <option value="delete">{t("delete")}</option>
            </select>
          </div>
          <div>
            <Label htmlFor="hook-workflow">{t("Workflow")}</Label>
            <select id="hook-workflow" className="select select-bordered rounded-xl w-full mt-1" value={nWorkflow} onChange={(e) => setNWorkflow(e.target.value)}>
              <option value="">{t("Select workflow...")}</option>
              {workflowNames.map((w) => (
                <option key={w} value={w}>{w}</option>
              ))}
            </select>
          </div>
        </div>
      </Modal>
    </ConsoleShell>
  );
}
