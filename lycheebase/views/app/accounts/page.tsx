// Accounts: membership + switch default (ui/accounts.html 设计语言复刻 — 卡片头 + 搜索 + 表格 + 分页).
import { useEffect, useMemo, useState } from "react";
import { Badge, ConsoleShell, ErrorNote, Input, Label, Modal } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Account = {
  id: string;
  code: string;
  name: string;
  is_single_tenant: boolean;
  role: string;
  is_default: boolean;
};

const PAGE_SIZES = [10, 25, 50, 100];

export default function AccountsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [search, setSearch] = useState("");
  const [spinning, setSpinning] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [nName, setNName] = useState("");
  const [nCode, setNCode] = useState("");

  const createAccount = async () => {
    if (!nName.trim()) return;
    try {
      await apiPost("/api/v1/accounts/create", { name: nName.trim(), account_code: nCode.trim() || null });
      setCreateOpen(false);
      setNName("");
      setNCode("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const load = () => {
    apiPost<{ accounts: Account[] }>("/api/v1/accounts/list", {})
      .then((r) => setAccounts(r.accounts))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => {
    load();
  }, []);

  const refresh = () => {
    setSpinning(true);
    load();
    setTimeout(() => setSpinning(false), 700);
  };

  const switchAccount = async (id: string) => {
    try {
      await apiPost("/api/v1/accounts/switch", { id });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((a) => !q || a.code.toLowerCase().includes(q) || a.name.toLowerCase().includes(q));
  }, [accounts, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const curPage = Math.min(page, totalPages);
  const start = (curPage - 1) * pageSize;
  const slice = filtered.slice(start, start + pageSize);

  return (
    <ConsoleShell active="/accounts">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
        <div className="card bg-base-100 border border-base-300 rounded-2xl">
          <div className="card-body p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" />
                  </svg>
                  <span className="text-xl font-bold">{t("Account Management")}</span>
                </div>
                <p className="text-base-content/50 mt-1">
                  {t("View your account memberships and switch the default account")} · {serverState.app_name}
                </p>
              </div>
              <button type="button" className="btn btn-outline rounded-xl btn-square" title={t("Refresh")} onClick={refresh}>
                <svg className={`w-5 h-5 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                </svg>
              </button>
            </div>

            {/* search row */}
            <div className="flex items-center gap-3 mt-4">
              <label className="input input-bordered rounded-xl flex items-center gap-2 flex-1 bg-base-100">
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 opacity-40" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                </svg>
                <input type="text" className="grow" placeholder={t("Search by name or code...")} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
              </label>
            </div>

            {/* table */}
            <div className="overflow-x-auto mt-4 border border-base-300 rounded-xl">
              <table className="table">
                <thead>
                  <tr className="border-base-300">
                    <th className="text-base-content font-semibold">{t("Code")}</th>
                    <th className="text-base-content font-semibold">{t("Name")}</th>
                    <th className="text-base-content font-semibold">{t("Role")}</th>
                    <th className="text-base-content font-semibold">{t("Mode")}</th>
                    <th className="text-base-content font-semibold">{t("Default")}</th>
                  </tr>
                </thead>
                <tbody>
                  {slice.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-center text-base-content/60 py-20">
                        {t("No accounts found.")}
                      </td>
                    </tr>
                  ) : (
                    slice.map((a) => (
                      <tr key={a.id} className="border-base-200">
                        <td>
                          <code className="font-mono text-sm">{a.code}</code>
                        </td>
                        <td className="font-medium">{a.name}</td>
                        <td>
                          <Badge kind={a.role === "admin" ? "info" : "ok"}>{a.role}</Badge>
                        </td>
                        <td className="text-sm text-base-content/50">{a.is_single_tenant ? "single-tenant" : "multi"}</td>
                        <td>
                          {a.is_default ? (
                            <Badge kind="ok">{t("default")}</Badge>
                          ) : (
                            <button type="button" className="btn btn-outline rounded-xl btn-xs" onClick={() => switchAccount(a.id)}>
                              {t("Make default")}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* pagination */}
            <div className="flex flex-wrap items-center gap-4 mt-4">
              <span className="text-sm text-base-content/50">{t("Rows per page")}</span>
              <select className="select select-bordered select-sm rounded-lg w-20" value={pageSize} onChange={(e) => { setPageSize(parseInt(e.target.value, 10)); setPage(1); }}>
                {PAGE_SIZES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
              <span className="text-sm text-base-content/50">
                {filtered.length
                  ? `${t("Showing")} ${start + 1} ${t("to")} ${Math.min(start + pageSize, filtered.length)} ${t("of")} ${filtered.length} ${t("entries")}`
                  : `${t("Showing")} 0 ${t("to")} 0 ${t("of")} 0 ${t("entries")}`}
              </span>
              <div className="flex-1"></div>
              <div className="join">
                <button type="button" className="join-item btn btn-sm" disabled={curPage <= 1} onClick={() => setPage(curPage - 1)}>‹ {t("Previous")}</button>
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                  <button key={p} type="button" className={`join-item btn btn-sm ${p === curPage ? "btn-active btn-neutral" : ""}`} onClick={() => setPage(p)}>
                    {p}
                  </button>
                ))}
                <button type="button" className="join-item btn btn-sm" disabled={curPage >= totalPages} onClick={() => setPage(curPage + 1)}>{t("Next")} ›</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t("Create account")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setCreateOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-neutral rounded-xl" onClick={createAccount} disabled={!nName.trim()}>
              {t("Create")}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <Label htmlFor="acc-name">{t("Account name")}</Label>
            <Input id="acc-name" className="input-bordered rounded-xl" value={nName} onChange={(e) => setNName(e.target.value)} />
          </div>
          <div>
            <Label htmlFor="acc-code">{t("Account code")}</Label>
            <Input id="acc-code" className="input-bordered rounded-xl font-mono" placeholder="XX####" value={nCode} onChange={(e) => setNCode(e.target.value)} />
            <p className="text-xs text-base-content/50 mt-1">{t("Leave empty to auto-generate")}</p>
          </div>
        </div>
      </Modal>
    </ConsoleShell>
  );
}
