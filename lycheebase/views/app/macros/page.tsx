// SQL Macros: macro library (ui/macros.html 复刻) — list + search + create/edit/test/delete.
import { useEffect, useMemo, useState } from "react";
import { ConsoleShell, ErrorNote, Modal, confirmDialog } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { RecordsTable } from "../../components/records-table";
import { FilterPanel, OP_LABELS, isNullOp, type FilterRow, type FilterField } from "../../components/filters";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Macro = { name: string; body: string; description: string | null; is_active: boolean; updated_at: string };
type TestResult = { sql: string; params: string[] };

// Extract positional $N placeholders + @request.auth.* context vars from a fragment body.
const extractParams = (body: string): string[] => {
  const out = new Set<string>();
  for (const m of body.matchAll(/\$(\d+)/g)) out.add(`$${m[1]}`);
  for (const m of body.matchAll(/@request\.auth\.(id|account_id|role)/g)) out.add(`@request.auth.${m[1]}`);
  return [...out];
};

type Toast = { id: number; msg: string; kind: string };

export default function MacrosPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [macros, setMacros] = useState<Macro[]>([]);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [spinning, setSpinning] = useState(false);
  const [selIds, setSelIds] = useState<Set<string>>(new Set());
  const [toasts, setToasts] = useState<Toast[]>([]);

  // 表格态：排序 / 列固定 / 列显示 / 过滤
  const [orderBy, setOrderBy] = useState("");
  const [orderDir, setOrderDir] = useState<"asc" | "desc">("asc");
  const [filters, setFilters] = useState<FilterRow[]>([]);
  const [draftFilters, setDraftFilters] = useState<FilterRow[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [colPanel, setColPanel] = useState(false);
  const COL_DEFS = [
    { key: "name", label: t("Name"), type: "text" },
    { key: "description", label: t("Description"), type: "text" },
    { key: "parameters", label: t("Parameters"), type: "text" },
    { key: "updated_at", label: t("Last Updated"), type: "datetime" },
  ] as const;
  const loadCols = () => {
    let pinned: string[] = [];
    let hidden: string[] = [];
    try {
      pinned = JSON.parse(localStorage.getItem("lb_pin_mac") ?? "[]");
      hidden = JSON.parse(localStorage.getItem("lb_hide_mac") ?? "[]");
    } catch { /* ignore */ }
    return COL_DEFS.map((d) => ({ key: d.key, label: d.label, type: d.type, visible: !hidden.includes(d.key), pinned: pinned.includes(d.key) }));
  };
  const [cols, setColsState] = useState(loadCols);
  useEffect(() => {
    localStorage.setItem("lb_pin_mac", JSON.stringify(cols.filter((c) => c.pinned).map((c) => c.key)));
    localStorage.setItem("lb_hide_mac", JSON.stringify(cols.filter((c) => !c.visible).map((c) => c.key)));
  }, [cols]);
  const togglePin = (key: string) => setColsState((cs) => cs.map((c) => (c.key === key ? { ...c, pinned: !c.pinned } : c)));
  const toggleVisible = (key: string) => setColsState((cs) => cs.map((c) => (c.key === key ? { ...c, visible: !c.visible } : c)));
  const displayCols = [...cols.filter((c) => c.pinned), ...cols.filter((c) => !c.pinned)].filter((c) => c.visible);

  // create/edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Macro | null>(null);
  const [mName, setMName] = useState("");
  const [mDesc, setMDesc] = useState("");
  const [mSql, setMSql] = useState("");
  const [mActive, setMActive] = useState(true);
  const [mErrors, setMErrors] = useState<{ name?: string; sql?: string }>({});

  // test modal
  const [test, setTest] = useState<{ name: string } | null>(null);
  const [testArgs, setTestArgs] = useState("");
  const [testResult, setTestResult] = useState<TestResult | null>(null);

  const toast = (msg: string, kind = "success") => {
    const id = Date.now() + Math.random();
    setToasts((xs) => [...xs, { id, msg, kind }]);
    setTimeout(() => setToasts((xs) => xs.filter((x) => x.id !== id)), 3200);
  };

  const load = () => {
    apiPost<{ macros: Macro[] }>("/api/v1/macros/list", {})
      .then((r) => setMacros(r.macros))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => {
    load();
  }, []);

  const filterableFields: FilterField[] = [
    { key: "name", label: t("Name"), type: "text" },
    { key: "description", label: t("Description"), type: "text" },
  ];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let out = macros.filter(
      (m) => !q || m.name.toLowerCase().includes(q) || (m.description ?? "").toLowerCase().includes(q),
    );
    if (filters.length) {
      out = out.filter((m) =>
        filters.every((f) => {
          if (!f.field || !f.op) return false;
          const v = f.field === "name" ? (m.name ?? "") : (m.description ?? "");
          switch (f.op) {
            case "eq": return String(v) === f.value;
            case "ne": return String(v) !== f.value;
            case "ilike":
            case "like": return String(v).toLowerCase().includes(String(f.value).toLowerCase());
            case "is_null": return v === null || v === "";
            case "is_not_null": return v !== null && v !== "";
            default: return true;
          }
        }),
      );
    }
    if (orderBy) {
      out = [...out].sort((a, b) => {
        const av = String(a[orderBy as keyof Macro] ?? "");
        const bv = String(b[orderBy as keyof Macro] ?? "");
        return orderDir === "asc" ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    return out.map((m) => ({ ...m, id: m.name, parameters: extractParams(m.body) }));
  }, [macros, search, filters, orderBy, orderDir]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const start = (page - 1) * pageSize;
  const slice = filtered.slice(start, start + pageSize);

  const onSort = (k: string) => {
    if (orderBy === k) setOrderDir(orderDir === "asc" ? "desc" : "asc");
    else { setOrderBy(k); setOrderDir("asc"); }
    setPage(1);
  };

  const formatCell = (value: unknown, type: string, key?: string) => {
    if (key === "name") return <span className="font-mono text-sm font-medium">@{String(value).replace(/^@/, "")}</span>;
    if (key === "description") return <span className="text-base-content/70 truncate" title={String(value ?? "")}>{String(value ?? "") || "—"}</span>;
    if (key === "parameters") {
      const chips = (value as string[]) ?? [];
      if (!chips.length) return <span className="text-base-content/40">—</span>;
      return (
        <div className="flex flex-wrap gap-1.5">
          {chips.map((p) => (
            <span key={p} className="badge badge-outline badge-sm font-mono">{p}</span>
          ))}
        </div>
      );
    }
    if (key === "updated_at")
      return <span className="text-base-content/60 text-sm whitespace-nowrap">{value ? (() => {
        const d = new Date(String(value));
        if (Number.isNaN(d.getTime())) return String(value);
        const p2 = (n: number) => String(n).padStart(2, "0");
        return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
      })() : "—"}</span>;
    return String(value ?? "");
  };

  const renderActions = (rec: any) => (
    <div className="flex justify-end gap-0.5">
      <button type="button" className="btn btn-ghost btn-sm btn-square" title={t("Test")} onClick={() => { setTest({ name: rec.name }); setTestArgs(""); setTestResult(null); }}>
        <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9.75 3.104v5.714a2.25 2.25 0 0 1-.659 1.591L5 14.5M9.75 3.104c-.251.023-.501.05-.75.082m.75-.082a24.301 24.301 0 0 1 4.5 0m0 0v5.714c0 .597.237 1.17.659 1.591L19.8 15.3M14.25 3.104c.251.023.501.05.75.082M19.8 15.3l-1.57.393A9.065 9.065 0 0 1 12 15a9.065 9.065 0 0 0-6.23-.693L5 14.5m14.8.8 1.402 1.402c1.232 1.232.65 3.318-1.067 3.611A48.309 48.309 0 0 1 12 21c-2.773 0-5.491-.235-8.135-1.687C2.148 18.02 1.57 15.934 2.802 14.702L5 12.5" /></svg>
      </button>
      <button type="button" className="btn btn-ghost btn-sm btn-square" title={t("Edit")} onClick={() => openEdit(rec as unknown as Macro)}>
        <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10" /></svg>
      </button>
      <button type="button" className="btn btn-ghost btn-sm btn-square text-error" title={t("Delete")} onClick={() => remove(rec as unknown as Macro)}>
        <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L3.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg>
      </button>
    </div>
  );

  const refresh = () => {
    setSpinning(true);
    load();
    setTimeout(() => setSpinning(false), 700);
    setTimeout(() => toast(t("Macros refreshed"), "info"), 500);
  };

  const openCreate = () => {
    setEditing(null);
    setMName("");
    setMDesc("");
    setMSql("");
    setMActive(true);
    setMErrors({});
    setModalOpen(true);
  };

  const openEdit = (m: Macro) => {
    apiPost<{ macro: Macro }>("/api/v1/macros/get", { name: m.name })
      .then((r) => {
        setEditing(r.macro);
        setMName(r.macro.name.replace(/^@/, ""));
        setMDesc(r.macro.description ?? "");
        setMSql(r.macro.body);
        setMActive(r.macro.is_active);
        setMErrors({});
        setModalOpen(true);
      })
      .catch((err: Error) => setError(err.message));
  };

  const save = async () => {
    const errs: { name?: string; sql?: string } = {};
    const name = mName.trim();
    const sql = mSql.trim();
    if (!name) errs.name = t("Macro name is required");
    else if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name))
      errs.name = t("Use letters, digits and underscores; must not start with a digit");
    else if (macros.some((m) => m.name === `@${name}` && m.name !== editing?.name))
      errs.name = t("A macro with this name already exists");
    if (!sql) errs.sql = t("SQL fragment is required");
    if (errs.name || errs.sql) {
      setMErrors(errs);
      return;
    }
    try {
      if (editing) {
        await apiPost("/api/v1/macros/update", {
          name: editing.name,
          body: sql,
          description: mDesc.trim() || null,
          is_active: mActive,
        });
        toast(`Macro "@${name}" updated`);
      } else {
        await apiPost("/api/v1/macros/create", {
          name: `@${name}`,
          body: sql,
          description: mDesc.trim() || null,
        });
        toast(`Macro "@${name}" created`);
      }
      setModalOpen(false);
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async (m: Macro) => {
    if (!(await confirmDialog(t('Delete macro "{name}"?', { name: m.name.replace(/^@/, "") })))) return;
    try {
      await apiPost("/api/v1/macros/delete", { name: m.name });
      toast(`Macro "@${m.name.replace(/^@/, "")}" deleted`, "info");
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const removeMany = async () => {
    const names = [...selIds];
    if (!names.length) return;
    if (!(await confirmDialog(t("Delete {n} selected macro(s)?", { n: names.length })))) return;
    try {
      for (const n of names) {
        await apiPost("/api/v1/macros/delete", { name: n });
      }
      toast(`${names.length} macro(s) deleted`, "info");
      setSelIds(new Set());
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const runTest = async () => {
    if (!test) return;
    try {
      const args = testArgs
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const r = await apiPost<TestResult>("/api/v1/macros/test", { name: test.name, args });
      setTestResult(r);
      setError("");
    } catch (err) {
      setError((err as Error).message);
      setTestResult(null);
    }
  };

  const params = extractParams(mSql);

  return (
    <ConsoleShell active="/macros">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">

        {/* Macro Library card */}
        <div className="card bg-base-100 border border-base-300 rounded-2xl">
          <div className="card-body p-5">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="min-w-0">
                <h2 className="card-title text-xl font-bold">
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M17.25 6.75 22.5 12l-5.25 5.25m-10.5 0L1.5 12l5.25-5.25m7.5-3-4.5 16.5" /></svg>
                  {t("Macro Library")}
                </h2>
                <p className="text-base-content/50 mt-0.5 text-sm">
                  {t("Custom SQL snippets that can be referenced as")} <span className="font-mono">@macro_name</span> {t("in permission rules")}
                </p>
              </div>
              <div className="flex-1" />
              <label className="input input-bordered rounded-xl flex items-center gap-2.5 w-64 shrink-0">
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-base-content/40 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" /></svg>
                <input data-lb-search type="text" className="grow min-w-0" placeholder={t("Search macros by name or description...")} aria-label={t("Search macros by name or description...")} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
              </label>
              <div className="relative">
                <button type="button" className={`btn btn-outline rounded-xl ${filters.length ? "btn-neutral" : ""}`} title={t("Filters")} onClick={() => setFiltersOpen(!filtersOpen)}>
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 0 1-.659 1.591l-5.432 5.432a2.25 2.25 0 0 0-.659 1.591v2.927a2.25 2.25 0 0 1-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 0 0-.659-1.591L3.659 7.409A2.25 2.25 0 0 1 3 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0 1 12 3Z" /></svg>
                  {t("Filters")}
                  {filters.length ? <span className="badge badge-sm">{filters.length}</span> : null}
                </button>
                {filtersOpen ? (
                  <FilterPanel fields={filterableFields} draft={draftFilters} onChange={setDraftFilters} onApply={(d) => { setFilters([...d]); setFiltersOpen(false); setPage(1); }} onCancel={() => setFiltersOpen(false)} />
                ) : null}
              </div>
              <button type="button" className="btn btn-outline rounded-xl" onClick={refresh}>
                <svg className={`w-4 h-4 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" /></svg>
                {t("Refresh")}
              </button>
              <button type="button" className="btn btn-primary rounded-xl" onClick={openCreate}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2.5" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                {t("Create Macro")}
              </button>
            </div>


                                    {selIds.size > 0 ? (
              <div className="flex items-center gap-3 mt-3 px-3 py-2 bg-error/5 border border-base-200 rounded-xl text-sm">
                <span className="text-base-content/70">{t("Selected {n} records", { n: selIds.size })}</span>
                <button type="button" className="btn btn-error btn-xs rounded-lg" onClick={removeMany}>
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L3.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg>
                  {t("Delete selected")}
                </button>
                <button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={() => setSelIds(new Set())}>{t("Clear selection")}</button>
              </div>
            ) : null}
            {filters.length ? (
              <div className="flex items-center gap-2 flex-wrap mt-3">
                {filters.map((f) => {
                  const meta = filterableFields.find((x) => x.key === f.field);
                  const opLabel = OP_LABELS[f.op] ?? f.op;
                  const val = isNullOp(f.op) ? "" : f.value;
                  return (
                    <span key={f.id} className="badge badge-outline badge-sm gap-1 px-2.5 py-2 font-mono">
                      {meta?.label ?? f.field} <span className="text-primary">{opLabel}</span> {val}
                    </span>
                  );
                })}
                <button type="button" className="btn btn-ghost btn-xs rounded-lg text-error" onClick={() => setFilters([])}>
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
                  {t("Clear filters")}
                </button>
              </div>
            ) : null}

            <div className="mt-3">
              <RecordsTable
                columns={displayCols}
                records={slice}
                total={filtered.length}
                formatCell={formatCell}
                orderBy={orderBy}
                orderDir={orderDir}
                onSort={onSort}
                onTogglePin={togglePin}
                renderActions={renderActions}
                renderActionsHeader={() => (
                  <div className="flex items-center justify-end gap-1.5">
                    {t("Actions")}
                    <button type="button" className="btn btn-ghost btn-xs btn-square" title={t("Column display")} onClick={() => setColPanel(true)}>
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15M3 4.5h18M3 19.5h18" /></svg>
                    </button>
                  </div>
                )}
                selectionMode="many"
                selectedIds={selIds}
                onToggleOne={(id) => setSelIds((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; })}
                onToggleAll={() => setSelIds((prev) => (prev.size === slice.length ? new Set() : new Set(slice.map((r) => r.id))))}
                page={page}
                pageSize={pageSize}
                onPageChange={setPage}
                onPageSizeChange={setPageSize}
              />
            </div>

            <Modal open={colPanel} onClose={() => setColPanel(false)} title={t("Column display")} footer={null}>
              <div className="grid grid-cols-2 gap-x-4 max-h-[70vh] overflow-y-auto">
                {cols.map((c) => (
                  <div key={c.key} className="flex items-center gap-2 py-1 px-1 rounded-lg hover:bg-base-200/60">
                    <input type="checkbox" className="checkbox checkbox-sm" aria-label={c.label} checked={c.visible} onChange={() => toggleVisible(c.key)} />
                    <span className="flex-1 text-sm truncate">{c.label}</span>
                    {c.pinned ? <span className="badge badge-xs badge-primary">{t("Pinned")}</span> : null}
                  </div>
                ))}
              </div>
            </Modal>

          </div>
        </div>
      </div>

      {/* Create / Edit Macro modal (ui/macros.html 复刻) */}
      <dialog className="modal" open={modalOpen}>
        <div className="modal-box max-w-2xl p-8 rounded-2xl">
          <button
            type="button"
            className="btn btn-sm btn-circle btn-ghost absolute right-4 top-4"
            onClick={() => setModalOpen(false)}
            title="Close"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>

          <h3 className="text-2xl font-bold">{editing ? t("Edit Macro") : t("Create Macro")}</h3>
          <p className="text-base-content/50 mt-1.5">
            {t("Define a reusable SQL snippet for permission rules. Use")} <span className="font-mono">$1..$N</span>{" "}
            {t("for parameters.")}
          </p>

          <div className="grid grid-cols-2 gap-5 mt-6">
            <div>
              <label className="text-sm font-semibold">{t("Macro Name")}</label>
              <div className="relative mt-2">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-base-content/60 font-mono">@</span>
                <input
                  type="text"
                  placeholder="has_department_access"
                  className={`input input-bordered rounded-xl w-full pl-9 font-mono text-sm ${mErrors.name ? "input-error" : ""}`}
                  value={mName}
                  onChange={(e) => {
                    setMName(e.target.value);
                    setMErrors((er) => ({ ...er, name: undefined }));
                  }}
                />
              </div>
              <p className={`text-error text-xs mt-1.5 ${mErrors.name ? "" : "hidden"}`}>{mErrors.name}</p>
            </div>
            <div>
              <label className="text-sm font-semibold">
                {t("Description")} <span className="font-normal text-base-content/50">({t("Optional")})</span>
              </label>
              <input
                type="text"
                placeholder="Checks if user has access to a specific department"
                className="input input-bordered rounded-xl w-full mt-2"
                value={mDesc}
                onChange={(e) => setMDesc(e.target.value)}
              />
            </div>
          </div>

          <div className="mt-5">
            <label className="text-sm font-semibold">{t("SQL Query")}</label>
            <textarea
              rows={7}
              placeholder={'e.g. "department_id" = $1 AND "owner" = @request.auth.id'} aria-label={'e.g. "department_id" = $1 AND "owner" = @request.auth.id'}
              className={`textarea textarea-bordered rounded-xl w-full mt-2 font-mono text-sm leading-relaxed ${mErrors.sql ? "textarea-error" : ""}`}
              value={mSql}
              onChange={(e) => {
                setMSql(e.target.value);
                setMErrors((er) => ({ ...er, sql: undefined }));
              }}
            />
            <p className={`text-error text-xs mt-1.5 ${mErrors.sql ? "" : "hidden"}`}>{mErrors.sql}</p>
          </div>

          <div className="alert rounded-xl mt-4 bg-info/10 border border-info/20 text-sm py-3">
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5 text-info shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="m11.25 11.25.041-.02a.75.75 0 0 1 1.063.852l-.708 2.836a.75.75 0 0 0 1.063.853l.041-.021M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-3.75h.008v.008H12V8.25Z" />
            </svg>
            <span>
              {t("Available variables:")} <span className="font-mono">$1..$N</span>, <span className="font-mono">@request.auth.id</span>,{" "}
              <span className="font-mono">@request.auth.account_id</span>, <span className="font-mono">@request.auth.role</span>
            </span>
          </div>

          <div className="mt-6">
            <label className="text-sm font-semibold">{t("Parameters")}</label>
            <div id="paramList" className="mt-2.5 space-y-2">
              {params.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {params.map((p) => (
                    <span key={p} className="badge badge-outline badge-sm font-mono">
                      {p}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-base-content/40 italic text-sm mt-2.5">{t("No parameters defined")}</p>
              )}
            </div>
            <p className="text-base-content/40 text-xs mt-2">
              {t("Parameters are detected automatically from the SQL fragment.")}
            </p>
          </div>

          <label className="flex items-center gap-2 text-sm mt-5 cursor-pointer">
            <input
              type="checkbox"
              className="checkbox checkbox-sm rounded"
              checked={mActive}
              onChange={(e) => setMActive(e.target.checked)}
            />
            {t("Active")}
          </label>

          <div className="modal-action mt-8 -mb-2 -mx-2 px-2 pt-5 border-t border-base-200">
            <button type="button" className="btn btn-outline rounded-xl" onClick={() => setModalOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-primary rounded-xl px-6" onClick={save}>{editing ? t("Save Changes") : t("Create Macro")}</button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button onClick={() => setModalOpen(false)}>close</button>
        </form>
      </dialog>

      {/* Test modal */}
      <dialog className="modal" open={!!test}>
        <div className="modal-box max-w-2xl p-8 rounded-2xl">
          <button
            type="button"
            className="btn btn-sm btn-circle btn-ghost absolute right-4 top-4"
            onClick={() => setTest(null)}
            title="Close"
          >
            <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
            </svg>
          </button>
          <h3 className="text-2xl font-bold">
            {t("Test")} {test?.name ?? ""}
          </h3>
          <p className="text-base-content/50 mt-1.5">{t("Compile the fragment with argument values.")}</p>

          <div className="mt-6">
            <label className="text-sm font-semibold">{t("Arguments (comma-separated)")}</label>
            <input
              type="text"
              className="input input-bordered rounded-xl w-full mt-2 font-mono text-sm"
              placeholder="e.g. gadget, admin"
              value={testArgs}
              onChange={(e) => setTestArgs(e.target.value)}
            />
          </div>

          {testResult ? (
            <div className="mt-5 space-y-4">
              <div>
                <label className="text-sm font-semibold">{t("Compiled SQL")}</label>
                <pre className="rounded-xl bg-base-200 p-3 text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all mt-2">
                  {testResult.sql}
                </pre>
              </div>
              <div>
                <label className="text-sm font-semibold">{t("Bound params")}</label>
                <pre className="rounded-xl bg-base-200 p-3 text-xs font-mono overflow-x-auto whitespace-pre-wrap break-all mt-2">
                  {testResult.params.length ? testResult.params.join(", ") : "—"}
                </pre>
              </div>
            </div>
          ) : null}

          <div className="modal-action mt-8 -mb-2 -mx-2 px-2 pt-5 border-t border-base-200">
            <button type="button" className="btn btn-outline rounded-xl" onClick={() => setTest(null)}>
              {t("Close")}
            </button>
            <button type="button" className="btn btn-primary rounded-xl px-6" onClick={runTest}>{t("Run test")}</button>
          </div>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button onClick={() => setTest(null)}>close</button>
        </form>
      </dialog>

      {/* Toasts */}
      <div className="toast toast-top toast-end z-50">
        {toasts.map((x) => (
          <div key={x.id} className={`alert alert-${x.kind} rounded-xl shadow-lg text-sm py-3 anim-fade-in`}>
            {x.msg}
          </div>
        ))}
      </div>
    </div>
    </ConsoleShell>
  );
}

