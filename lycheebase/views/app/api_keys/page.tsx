// API Keys: issue (plaintext shown once), list, revoke (PRD M5/M10).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, Input, Label, Modal } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type ApiKey = {
  id: string;
  name: string;
  scopes: string[];
  is_revoked: boolean;
  created_at: string;
};

export default function ApiKeysPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
    const [search, setSearch] = useState("");
  const [spinning, setSpinning] = useState(false);
  const filtered = keys.filter((key_) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (key_.name ?? "").toLowerCase().includes(q);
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
  const [issueOpen, setIssueOpen] = useState(false);
  const [name, setName] = useState("");
  const [issued, setIssued] = useState<string | null>(null);

  const load = () => {
    apiPost<{ api_keys: ApiKey[] }>("/api/v1/api_keys/list", {})
      .then((r) => setKeys(r.api_keys))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => {
    load();
  }, []);

  const create = async () => {
    if (!name.trim()) return;
    try {
      const response = await apiPost<{ key: string; id: string }>("/api/v1/api_keys/create", {
        name,
      });
      setIssued(response.key);
      setName("");
      setIssueOpen(false);
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const revoke = async (key: ApiKey) => {
    if (!window.confirm(t('Revoke key "{name}"?', { name: key.name }))) return;
    try {
      await apiPost("/api/v1/api_keys/revoke", { key_id: key.id });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/api_keys">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
                

        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
          {issued ? (
            <div className="rounded-2xl border border-warning/40 bg-warning/10 p-5">
              <h3 className="font-bold text-sm">{t("Key issued — copy it now (not shown again)")}</h3>
              <code className="mt-2 block rounded-xl bg-base-200 px-3 py-2 font-mono text-sm break-all">{issued}</code>
              <p className="mt-2 text-xs text-base-content/50">{t("Only the SHA-256 hash is stored. Prefix: lb_sk_")}</p>
            </div>
          ) : null}

          <Card title={`${keys.length} ${t("key(s)")}`} actions={
            <>
              <button type="button" className="btn btn-outline btn-square rounded-xl" title={t("Refresh")} onClick={refresh}>
                <svg className={`w-4 h-4 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                </svg>
              </button>
              <button type="button" className="btn btn-neutral rounded-xl btn-sm" onClick={() => setIssueOpen(true)}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
                {t("Issue new key")}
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
                    <th>{t("Name")}</th>
                    <th>{t("Scopes")}</th>
                    <th>{t("Created")}</th>
                    <th>{t("Status")}</th>
                    <th className="w-32">{t("Actions")}</th>
                  </tr>
                </thead>
                <tbody>
                  {slice.map((k) => (
                    <tr key={k.id}>
                      <td className="font-mono">{k.name}</td>
                      <td className="text-sm text-base-content/50">
                        {k.scopes?.length ? k.scopes.join(", ") : "all"}
                      </td>
                      <td className="text-sm text-base-content/50">{String(k.created_at).slice(0, 10)}</td>
                      <td>
                        {k.is_revoked ? (
                          <Badge kind="warn">{t("revoked")}</Badge>
                        ) : (
                          <Badge kind="ok">{t("active")}</Badge>
                        )}
                      </td>
                      <td>
                        {!k.is_revoked ? (
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs btn-error"
                            title={t("Revoke")}
                            onClick={() => revoke(k)}
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9 15 3 9m0 0 6-6M3 9h12a6 6 0 0 1 0 12h-3" />
                            </svg>
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                  {keys.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-base-content/50">
                        {t("No API keys yet.")}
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
                              {keys.length
                                ? `${t("Showing")} ${start + 1} ${t("to")} ${Math.min(start + pageSize, filtered.length)} ${t("of")} ${keys.length} ${t("entries")}`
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
        open={issueOpen}
        onClose={() => setIssueOpen(false)}
        title={t("Issue new key")}
        subtitle={t("The plaintext key is shown exactly once after creation.")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setIssueOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-neutral rounded-xl" onClick={create}>
              {t("Issue")}
            </button>
          </>
        }
      >
        <div>
          <Label htmlFor="key-name">{t("Name")}</Label>
          <Input
            id="key-name"
            className="input-bordered rounded-xl font-mono"
            placeholder={t("e.g. ci-deploy")}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
      </Modal>
    </ConsoleShell>
  );
}
