// Webhooks: outbound event delivery + delivery stats (PRD M4/M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, Input, Label, Modal } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Webhook = { id: string; url: string; events: string[]; is_active: boolean };
type Stats = { by_status: Record<string, number> };

export default function WebhooksPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
    const [search, setSearch] = useState("");
  const [spinning, setSpinning] = useState(false);
  const filtered = webhooks.filter((webhook_) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (webhook_.url ?? "").toLowerCase().includes(q) || (webhook_.url ?? "").toLowerCase().includes(q);
  });
const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const start = (curPage - 1) * pageSize;
const slice = filtered.slice(start, start + pageSize);
  const refresh = () => {
    setSpinning(true);
    load();
    setTimeout(() => setSpinning(false), 600);
  };
  const [stats, setStats] = useState<Stats | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");

  const load = () => {
    apiPost<{ webhooks: Webhook[] }>("/api/v1/webhooks/list", {})
      .then((r) => setWebhooks(r.webhooks ?? []))
      .catch((err: Error) => setError(err.message));
    apiPost<Stats>("/api/v1/webhooks/stats", {})
      .then(setStats)
      .catch(() => {});
  };

  useEffect(load, []);

  const create = async () => {
    if (!url.trim()) return;
    try {
      await apiPost("/api/v1/webhooks/create", { url, events: [] });
      setUrl("");
      setCreateOpen(false);
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/webhooks">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
                

        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
          {stats ? (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {Object.entries(stats.by_status).map(([status, n]) => (
                <div key={status} className="rounded-2xl border border-base-300 bg-base-100 p-4">
                  <strong className="text-2xl font-bold">{n}</strong>
                  <p className="mt-1 text-xs text-base-content/50 font-mono">{status}</p>
                </div>
              ))}
            </div>
          ) : null}

          <Card title={`${t("Webhooks")} (${webhooks.length})`} actions={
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
                {t("New webhook")}
              </button>
            </>
          }>
            <div className="mb-4 flex items-center gap-2">
                <label className="input input-bordered rounded-xl flex-1 max-w-sm flex items-center gap-2.5">
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-base-content/40" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                  </svg>
                  <input type="text" className="grow" placeholder={t("Search...")} value={search} onChange={(e) => {{ setSearch(e.target.value); setCurPage(1); }}} />
                </label>
              </div>
<div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t("URL")}</th>
                    <th>{t("Events")}</th>
                    <th>{t("Status")}</th>
                  </tr>
                </thead>
                <tbody>
                  {slice.map((w) => (
                    <tr key={w.id}>
                      <td>
                        <code className="font-mono text-sm">{w.url}</code>
                      </td>
                      <td className="text-sm">
                        {w.events.length ? w.events.join(", ") : <span className="text-base-content/50">{t("all")}</span>}
                      </td>
                      <td>
                        {w.is_active ? (
                          <Badge kind="ok">{t("active")}</Badge>
                        ) : (
                          <Badge kind="warn">{t("paused")}</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                  {webhooks.length === 0 ? (
                    <tr>
                      <td className="text-base-content/50" colSpan={3}>
                        {t("No webhooks yet.")}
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
                              {webhooks.length
                                ? `${t("Showing")} ${start + 1} ${t("to")} ${Math.min(start + pageSize, filtered.length)} ${t("of")} ${webhooks.length} ${t("entries")}`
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
        title={t("New webhook")}
        subtitle={t("Deliver record events to an external endpoint.")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setCreateOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-neutral rounded-xl" onClick={create} disabled={!url}>
              {t("Create")}
            </button>
          </>
        }
      >
        <div>
          <Label htmlFor="wh-url">{t("URL")}</Label>
          <Input
            id="wh-url"
            className="input-bordered rounded-xl font-mono"
            placeholder={t("https://example.com/hook")}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </div>
      </Modal>
    </ConsoleShell>
  );
}
