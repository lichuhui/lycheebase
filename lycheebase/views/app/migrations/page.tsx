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
  const totalPages = Math.max(1, Math.ceil(migrations.length / pageSize));
  const start = (curPage - 1) * pageSize;
  const slice = migrations.slice(start, start + pageSize);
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
        
        <div className="flex-1 min-h-0 overflow-y-auto p-6">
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
                                ? `${t("Showing")} ${start + 1} ${t("to")} ${Math.min(start + pageSize, migrations.length)} ${t("of")} ${migrations.length} ${t("entries")}`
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
