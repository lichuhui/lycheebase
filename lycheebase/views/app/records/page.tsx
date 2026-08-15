// Records Browser: pick a collection, search/browse/create/edit/delete records (M5).
import { useEffect, useRef, useState } from "react";
import { Card, ConsoleShell, ErrorNote, Label, Modal } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Collection = {
  id: string;
  name: string;
  physical_table: string;
  category?: string;
  display_name?: string | null;
  data_source?: string;
  fields: Array<{ name: string; type: string; label?: string | null; tips?: string | null; required?: boolean; options?: Record<string, unknown> }>;
};

type RecordRow = Record<string, unknown> & { id: string };

const SEARCHABLE_TYPES = new Set(["text", "varchar", "email", "url", "reference", "xml", "tsvector"]);

export default function RecordsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [collections, setCollections] = useState<Collection[]>([]);
  const [collectionId, setCollectionId] = useState("");
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const selected = collections.find((c) => c.id === collectionId);

  const camelize = (s: string) => s.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

  const headerLabel = (key: string) => {
    const f = selected?.fields?.find((x) => x.name === key);
    if (f?.label) return f.label;
    if (f) return camelize(f.name);
    return key;
  };

  const buildFilters = (kw: string) => {
    const trimmed = kw.trim();
    if (!trimmed || !selected) return undefined;
    const children = (selected.fields ?? [])
      .filter((f) => SEARCHABLE_TYPES.has(f.type))
      .map((f) => ({ field: f.name, op: "ilike", value: `%${trimmed}%` }));
    if (children.length === 0) return undefined;
    return children.length === 1 ? children[0] : { op: "or", children };
  };

  // ponytail: 全量拉取（list API limit ≤ 1000，循环 cursor）以支持页码分页；
  // 数据量超千的集合未来需要服务端 offset 分页。
  const loadAll = async (kw?: string) => {
    if (!collectionId) return;
    const filters = buildFilters(kw ?? search);
    const all: RecordRow[] = [];
    let cursor: string | undefined;
    try {
      for (;;) {
        const r = await apiPost<{ records: RecordRow[]; next_cursor: string | null }>(
          `/api/v1/collections/${collectionId}/records/list`,
          { limit: 1000, cursor, filters },
        );
        all.push(...r.records);
        if (!r.next_cursor) break;
        cursor = r.next_cursor;
      }
      setRecords(all);
      setNextCursor(null);
      setPage(1);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    apiPost<{ collections: Collection[] }>("/api/v1/collections/list", {})
      .then((r) => {
        setCollections(r.collections);
        const nameParam = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("name") : null;
        const target = nameParam ? r.collections.find((c) => c.name === nameParam) : null;
        setCollectionId(target?.id ?? r.collections[0]?.id ?? "");
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  useEffect(() => {
    if (collectionId) loadAll("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collectionId]);
  // 客户端导航（侧边栏集合子项点击 pushState+popstate）：URL 变化 → 切换集合，不整页刷新
  useEffect(() => {
    const onPop = () => {
      const name = new URLSearchParams(window.location.search).get("name");
      const target = collections.find((c) => c.name === name);
      if (target) {
        setCollectionId(target.id);
        setSearch("");
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [collections]);

  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => {
      if (collectionId) loadAll(search);
    }, 300);
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  // 暴露客户端刷新（标签栏刷新按钮 / 菜单"刷新当前"调用，避免整页重载）
  useEffect(() => {
    const refresh = () => {
      if (collectionId) loadAll(search);
    };
    (window as unknown as Record<string, unknown> & { __lbRefreshTab?: () => void }).__lbRefreshTab = refresh;
    return () => {
      (window as unknown as Record<string, unknown> & { __lbRefreshTab?: () => void }).__lbRefreshTab = undefined;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collectionId, search]);

  const jsonTypes = new Set(["json", "jsonb", "file"]);

  const openCreate = () => {
    setEditId(null);
    setForm({});
    setError("");
    setModalOpen(true);
  };

  const openEdit = (record: RecordRow) => {
    const f: Record<string, string> = {};
    for (const field of selected?.fields ?? []) {
      const v = record[field.name];
      if (v === null || v === undefined) {
        f[field.name] = "";
      } else if (typeof v === "object") {
        f[field.name] = JSON.stringify(v);
      } else {
        f[field.name] = String(v);
      }
    }
    setEditId(record.id);
    setForm(f);
    setError("");
    setModalOpen(true);
  };

  const submit = async () => {
    const data: Record<string, unknown> = {};
    for (const field of selected?.fields ?? []) {
      const raw = form[field.name];
      if (raw === undefined || raw === "") continue;
      if (field.type === "varchar") {
        const maxLength = field.options?.max_length ? Number(field.options.max_length) : 255;
        if (raw.length > maxLength) {
          setError(t('Field "{name}" exceeds max length {n}', { name: field.label || camelize(field.name), n: maxLength }));
          return;
        }
        const pattern = field.options?.pattern as string | undefined;
        if (pattern) {
          try {
            if (!new RegExp(pattern).test(raw)) {
              setError(t('Field "{name}" does not match pattern', { name: field.label || camelize(field.name) }));
              return;
            }
          } catch {
            // invalid pattern on the field definition — skip client-side check, server will enforce
          }
        }
      }
      if (jsonTypes.has(field.type)) {
        try {
          data[field.name] = JSON.parse(raw);
        } catch {
          setError(`Field ${field.name} must be valid JSON`);
          return;
        }
      } else if (field.type === "number") {
        data[field.name] = Number(raw);
      } else if (field.type === "boolean") {
        data[field.name] = raw === "true";
      } else {
        data[field.name] = raw;
      }
    }
    try {
      if (editId) {
        await apiPost(`/api/v1/collections/${collectionId}/records/update`, {
          data: { id: editId, ...data },
        });
      } else {
        await apiPost(`/api/v1/collections/${collectionId}/records/create`, { data });
      }
      setForm({});
      setModalOpen(false);
      setError("");
      loadAll(search);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async (record: RecordRow) => {
    if (!window.confirm(t("Delete record?"))) return;
    try {
      await apiPost(`/api/v1/collections/${collectionId}/records/delete`, { record_id: record.id });
      setError("");
      setRecords(records.filter((r) => r.id !== record.id));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const totalPages = Math.max(1, Math.ceil(records.length / pageSize));
  const curPage = Math.min(page, totalPages);
  const start = (curPage - 1) * pageSize;
  const pageSlice = records.slice(start, start + pageSize);
  const gotoPage = (p: number) => setPage(Math.max(1, Math.min(p, totalPages)));

  const formatCell = (value: unknown) => {
    if (typeof value === "object" && value !== null) return JSON.stringify(value);
    return String(value).slice(0, 60);
  };

  return (
    <ConsoleShell active="/records">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">

        <div className="flex-none flex items-center gap-3 px-6 py-4 border-b border-base-300">
          {selected ? (
            <div className="flex items-baseline gap-2 shrink-0">
              <h2 className="text-lg font-bold">{selected.display_name || selected.name}</h2>
              <span className="badge badge-ghost badge-sm text-base-content/50 font-mono">{selected.name}</span>
              {selected.data_source === "system" ? (
                <span className="badge badge-sm badge-info">System</span>
              ) : null}
            </div>
          ) : null}
          <input
            type="text"
            className="input input-bordered input-sm rounded-xl flex-1 max-w-md"
            placeholder={t("Search records…")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <div className="flex-1" />
          <button type="button" className="btn btn-neutral rounded-xl btn-sm" onClick={openCreate}>
            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
            </svg>
            {t("Create record")}
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-6">
          <Card title={t("Records ({n})", { n: records.length })}>
            {!selected ? (
              <p className="text-base-content/50">{t("Select a collection from the left menu.")}</p>
            ) : records.length === 0 ? (
              <p className="text-base-content/50">{t("No records.")}</p>
            ) : null}
            {records.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      {Object.keys(pageSlice[0]).map((key) => (
                        <th key={key}>{headerLabel(key)}</th>
                      ))}
                      <th className="w-24">{t("Actions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageSlice.map((record) => (
                      <tr key={record.id}>
                        {Object.entries(record).map(([key, value]) => (
                          <td key={key} className="font-mono text-sm text-base-content/70">
                            {formatCell(value)}
                          </td>
                        ))}
                        <td className="whitespace-nowrap">
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs btn-square"
                            title={t("Edit")}
                            onClick={() => openEdit(record)}
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs btn-square btn-error"
                            title={t("Delete")}
                            onClick={() => remove(record)}
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                            </svg>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            <div className="mt-4 flex items-center gap-3 flex-wrap">
              <span className="text-sm text-base-content/50">{t("Rows per page")}</span>
              <select
                className="select select-bordered select-sm rounded-lg"
                style={{ width: "4.5rem" }}
                value={pageSize}
                onChange={(e) => {
                  setPageSize(parseInt(e.target.value, 10));
                  setPage(1);
                }}
              >
                {[10, 20, 50, 100].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
              <span className="text-sm text-base-content/50 whitespace-nowrap">
                {records.length > 0
                  ? `${t("Showing")} ${start + 1} ${t("to")} ${Math.min(start + pageSize, records.length)} ${t("of")} ${records.length} ${t("entries")}`
                  : `${t("Showing")} 0 ${t("to")} 0 ${t("of")} 0 ${t("entries")}`}
              </span>
              <div className="join ml-auto">
                <button type="button" className="join-item btn btn-sm" disabled={curPage <= 1} onClick={() => gotoPage(curPage - 1)}>‹ {t("Previous")}</button>
                {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => {
                  const p = i + Math.max(1, Math.min(curPage - 3, totalPages - 6));
                  return (
                    <button key={p} type="button" className={`join-item btn btn-sm ${p === curPage ? "btn-active btn-neutral" : ""}`} onClick={() => gotoPage(p)}>
                      {p}
                    </button>
                  );
                })}
                <button type="button" className="join-item btn btn-sm" disabled={curPage >= totalPages} onClick={() => gotoPage(curPage + 1)}>{t("Next")} ›</button>
              </div>
            </div>
          </Card>
        </div>
      </div>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={selected ? (editId ? t("Edit record in {name}", { name: selected.display_name || selected.name }) : t("Create record in {name}", { name: selected.display_name || selected.name })) : ""}
        subtitle={t("Fill in the collection fields.")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setModalOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-neutral rounded-xl" onClick={submit}>
              {editId ? t("Save") : t("Create")}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          {selected?.fields.length === 0 ? (
            <p className="text-base-content/50">{t("This collection has no user-defined fields.")}</p>
          ) : null}
          {selected?.fields.map((field) => (
            <div key={field.name}>
              <Label htmlFor={`f-${field.name}`}>
                {field.label || camelize(field.name)}
                {field.tips ? (
                  <span className="tooltip ml-1.5 align-middle" data-tip={field.tips}>
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      className="w-3.5 h-3.5 text-base-content/40"
                      fill="none"
                      viewBox="0 0 24 24"
                      strokeWidth="2"
                      stroke="currentColor"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 5.25h.008v.008H12v-.008Z" />
                    </svg>
                  </span>
                ) : null}
                {field.required ? " *" : ""}
              </Label>
              <input
                id={`f-${field.name}`}
                className="input input-bordered w-full rounded-xl font-mono"
                value={form[field.name] ?? ""}
                placeholder={jsonTypes.has(field.type) ? "JSON" : field.type}
                maxLength={field.type === "varchar" ? (field.options?.max_length ? Number(field.options.max_length) : 255) : undefined}
                onChange={(e) => setForm({ ...form, [field.name]: e.target.value })}
              />
            </div>
          ))}
        </div>
      </Modal>
    </ConsoleShell>
  );
}
