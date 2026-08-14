// Audit Logs viewer (PRD M5, GxP entries with checksums).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type AuditEntry = {
  id: string;
  user_id: string;
  action: string;
  collection_name: string;
  record_id: string | null;
  checksum: string;
  created_at: string;
};

export default function AuditPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const totalPages = Math.max(1, Math.ceil(entries.length / pageSize));
  const start = (curPage - 1) * pageSize;
  const slice = entries.slice(start, start + pageSize);
  const [actionFilter, setActionFilter] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    apiPost<{ entries: AuditEntry[] }>("/api/v1/audit/list", {
      limit: 100,
      action: actionFilter || undefined,
    })
      .then((r) => setEntries(r.entries))
      .catch((err: Error) => setError(err.message))
      .finally(() => setLoading(false));
  }, [actionFilter]);

  return (
    <ConsoleShell active="/audit">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
        
        <div className="flex-1 min-h-0 overflow-y-auto p-6">
          <Card title={`${t("Audit trail")} (${entries.length} ${t("entries")})`}>
            <div className="mb-4 flex items-center gap-3">
              <label className="text-sm font-medium">{t("Action")}</label>
              <select
                className="select select-bordered select-sm rounded-xl w-40"
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
              >
                <option value="">{t("all")}</option>
                <option value="create">{t("create")}</option>
                <option value="update">{t("update")}</option>
                <option value="delete">{t("delete")}</option>
              </select>
              {!loading && entries.length === 0 ? (
                <span className="text-sm text-base-content/50">
                  {t("No entries (audit requires the admin role).")}
                </span>
              ) : null}
            </div>
            {entries.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      <th>{t("Action")}</th>
                      <th>{t("Collection")}</th>
                      <th>{t("Record")}</th>
                      <th>{t("Time")}</th>
                      <th>{t("Checksum")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {slice.map((entry) => (
                      <tr key={entry.id}>
                        <td>
                          <Badge kind={entry.action === "delete" ? "warn" : "info"}>{entry.action}</Badge>
                        </td>
                        <td className="text-sm">{entry.collection_name ?? "—"}</td>
                        <td className="text-sm text-base-content/50">
                          {entry.record_id ? entry.record_id.slice(0, 8) : "—"}
                        </td>
                        <td className="text-sm text-base-content/50 font-mono">
                          {String(entry.created_at).slice(0, 19)}
                        </td>
                        <td className="text-sm text-base-content/50 font-mono" title={entry.checksum}>
                          {entry.checksum.slice(0, 12)}…
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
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
                  {entries.length
                    ? `${t("Showing")} ${start + 1} ${t("to")} ${Math.min(start + pageSize, entries.length)} ${t("of")} ${entries.length} ${t("entries")}`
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
