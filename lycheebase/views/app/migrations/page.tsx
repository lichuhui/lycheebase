// Migrations Viewer: Iceaxe revision history (PRD M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Migration = { file: string; revision: string; applied: boolean };

export default function MigrationsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [migrations, setMigrations] = useState<Migration[]>([]);
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
    const [search, setSearch] = useState("");
  const [spinning, setSpinning] = useState(false);
  const filtered = migrations.filter((migration_) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (migration_.file ?? "").toLowerCase().includes(q) || (migration_.revision ?? "").toLowerCase().includes(q);
  });
const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const start = (curPage - 1) * pageSize;
const slice = filtered.slice(start, start + pageSize);
  const refresh = () => {
    setSpinning(true);
    load();
    setTimeout(() => setSpinning(false), 600);
  };
  const [activeRevision, setActiveRevision] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = () => {
    apiPost<{ migrations: Migration[]; active_revision: string | null }>(
      "/api/v1/migrations/list",
      {},
    )
      .then((r) => {
        setMigrations(r.migrations);
        setActiveRevision(r.active_revision);
      })
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <ConsoleShell active="/migrations">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
        
        <div className="flex-1 min-h-0 overflow-y-auto p-6">
          <Card title={`${migrations.length} ${t("revision(s)")}`} actions={
            <>
              <button type="button" className="btn btn-outline btn-square rounded-xl" title={t("Refresh")} onClick={refresh}>
                <svg className={`w-4 h-4 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                </svg>
              </button>
            </>
          }>
            <div className="mb-4 flex items-center gap-3 flex-wrap">
              <span className="badge badge-success badge-outline rounded-full px-3">
                {t("Applied")}: {migrations.filter((m) => m.applied).length}
              </span>
              <span className="badge badge-warning badge-outline rounded-full px-3">
                {t("Pending")}: {migrations.filter((m) => !m.applied).length}
              </span>
            </div>
            <div className="mb-4 flex items-center gap-2">
              <label className="input input-bordered rounded-xl flex-1 max-w-sm flex items-center gap-2.5">
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-base-content/40" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                </svg>
                <input type="text" className="grow" placeholder={t("Search migrations...")} value={search} onChange={(e) => { setSearch(e.target.value); setCurPage(1); }} />
              </label>
            </div>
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
                  {slice.map((m) => (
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
                              {migrations.length
                                ? `${t("Showing")} ${start + 1} ${t("to")} ${Math.min(start + pageSize, filtered.length)} ${t("of")} ${migrations.length} ${t("entries")}`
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
    </ConsoleShell>
  );
}
