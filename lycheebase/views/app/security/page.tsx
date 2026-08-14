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
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const totalPages = Math.max(1, Math.ceil(macros.length / pageSize));
  const start = (curPage - 1) * pageSize;
  const slice = macros.slice(start, start + pageSize);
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
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
        
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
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

          <Card title={`SQL macros (${macros.length})`}>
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
                  {slice.map((m) => (
                    <tr key={m.name}>
                      <td>
                        <code className="font-mono text-sm">@{m.name}</code>
                      </td>
                      <td className="text-sm text-base-content/50">{m.description ?? "—"}</td>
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
                      <td className="text-base-content/50" colSpan={3}>
                        {t("No macros defined.")}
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
                              {macros.length
                                ? `${t("Showing")} ${start + 1} ${t("to")} ${Math.min(start + pageSize, macros.length)} ${t("of")} ${macros.length} ${t("entries")}`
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
