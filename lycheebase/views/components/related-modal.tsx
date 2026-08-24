// @ts-nocheck
// RelatedRecordsModal — reference 字段"查看关联记录"弹窗。
// 全量拉取目标集合 → 前端过滤关联 ids + 搜索 + FilterPanel + RecordsTable（前端分页）。
// ponytail: 全量拉取（list limit ≤1000 循环 cursor）；超千集合需服务端分页时再加。
import React, { useEffect, useMemo, useState } from "react";
import { useI18n } from "../lib/i18n";
import { apiPost } from "../lib/api";
import { FilterPanel, SearchBox, SEARCHABLE_TYPES, type FilterRow, type FilterField } from "./filters";
import { Modal } from "./ui";
import { RecordsTable } from "./records-table";

type Props = {
  open: boolean;
  onClose: () => void;
  fieldLabel: string;
  targetCollection: string;
  ids: string[];
};

export function RelatedRecordsModal({ open, onClose, fieldLabel, targetCollection, ids }: Props) {
  const { t } = useI18n();
  const [collection, setCollection] = useState<any>(null);
  const [records, setRecords] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<FilterRow[]>([]);
  const [draftFilters, setDraftFilters] = useState<FilterRow[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [error, setError] = useState("");
  const [refLabels, setRefLabels] = useState<Record<string, Record<string, string>>>({});

  useEffect(() => {
    if (!open) return;
    setError("");
    setSearch("");
    setFilters([]);
    setDraftFilters([]);
    setPage(1);
    apiPost<{ collections: Array<{ id: string; name: string; fields?: any[] }> }>("/api/v1/collections/list", {})
      .then(async (r) => {
        const c = r.collections.find((x) => x.name === targetCollection);
        setCollection(c ?? null);
        if (!c) return;
        const expandRefs = (c.fields ?? []).filter((f: any) => f.type === "reference").map((f: any) => f.name);
        const all: any[] = [];
        let cursor: string | undefined;
        for (;;) {
          const rr = await apiPost<{ records: any[]; next_cursor: string | null }>(
            `/api/v1/collections/${c.id}/records/list`,
            { limit: 1000, cursor, expand: expandRefs },
          );
          all.push(...rr.records);
          if (!rr.next_cursor) break;
          cursor = rr.next_cursor;
        }
        setRecords(all);
        // reference 目标集合 label 映射（badge 显示第一个非系统字段）
        const refs = (c.fields ?? []).filter((f: any) => f.type === "reference" && typeof f.options?.collection === "string");
        const labels: Record<string, Record<string, string>> = {};
        const sys = new Set(["id", "account_id", "created_by", "updated_by", "created_at", "updated_at"]);
        const labelOf = (rec: any, flds: any[]) => {
          const first = (flds ?? []).find((f: any) => !sys.has(f.name));
          const v = first ? rec[first.name] : undefined;
          if (v !== null && v !== undefined && v !== "") return String(v).slice(0, 60);
          for (const [k, val] of Object.entries(rec)) {
            if (sys.has(k)) continue;
            if (typeof val === "string" && val && val.length < 60) return val;
          }
          return rec.id;
        };
        for (const rf of refs) {
          const target = r.collections.find((x: any) => x.name === rf.options?.collection);
          if (!target) continue;
          try {
            const rr = await apiPost<{ records: any[] }>(`/api/v1/collections/${target.id}/records/list`, { limit: 500 });
            labels[rf.name] = Object.fromEntries(rr.records.map((rec) => [rec.id, labelOf(rec, target.fields)]));
          } catch {
            /* skip */
          }
        }
        setRefLabels(labels);
      })
      .catch((e: Error) => setError(e.message));
  }, [open, targetCollection]);

  const related = useMemo(() => {
    const set = new Set(ids);
    return records.filter((r) => set.has(r.id));
  }, [records, ids]);

  const fields = collection?.fields ?? [];
  const searchable = fields.filter((f: any) => SEARCHABLE_TYPES.has(f.type)).map((f: any) => f.name);
  const filterableFields: FilterField[] = useMemo(() => {
    const sys = [
      { key: "id", label: t("ID"), type: "text" },
      { key: "created_at", label: t("Created at"), type: "datetime" },
      { key: "updated_at", label: t("Updated at"), type: "datetime" },
    ];
    return [
      ...fields.map((f: any) => ({ key: f.name, label: f.label || f.name, type: f.type })),
      ...sys.filter((s) => !fields.some((f: any) => f.name === s.key)),
    ];
  }, [fields, t]);

  const filtered = useMemo(() => {
    let out = related;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      out = out.filter((r) => searchable.some((k) => typeof r[k] === "string" && r[k].toLowerCase().includes(q)));
    }
    if (filters.length) {
      out = out.filter((row) => {
        for (const f of filters) {
          if (!f.field || !f.op) return false;
          const v = row[f.field];
          const val = f.value;
          switch (f.op) {
            case "eq":
              if (String(v ?? "") !== val) return false;
              break;
            case "ne":
              if (String(v ?? "") === val) return false;
              break;
            case "ilike":
            case "like":
              if (!String(v ?? "").toLowerCase().includes(String(val ?? "").toLowerCase())) return false;
              break;
            case "is_null":
              if (v !== null && v !== undefined) return false;
              break;
            case "is_not_null":
              if (v === null || v === undefined) return false;
              break;
            case "gt":
            case "gte":
            case "lt":
            case "lte": {
              const n = Number(v);
              const target = Number(val);
              if (Number.isNaN(n) || Number.isNaN(target)) return false;
              if (f.op === "gt" && !(n > target)) return false;
              if (f.op === "gte" && !(n >= target)) return false;
              if (f.op === "lt" && !(n < target)) return false;
              if (f.op === "lte" && !(n <= target)) return false;
              break;
            }
            case "between": {
              const n = Number(v);
              const [a, b] = String(val).split(",").map(Number);
              if (Number.isNaN(n) || Number.isNaN(a) || Number.isNaN(b)) return false;
              if (!(n >= a && n <= b)) return false;
              break;
            }
            default:
              break;
          }
        }
        return true;
      });
    }
    return out;
  }, [related, search, filters, searchable]);

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const cur = Math.min(page, totalPages);
  const pageRecords = filtered.slice((cur - 1) * pageSize, cur * pageSize);

  // 只显示目标集合业务字段（首列为第一个非系统默认字段），不含系统列
  const columns = useMemo(() => {
    return fields.map((f: any) => ({ key: f.name, label: f.label || f.name, type: f.type, visible: true, pinned: false }));
  }, [fields]);

  const pad2 = (n: number) => String(n).padStart(2, "0");
  const formatCell = (value: unknown, type: string, key?: string) => {
    if (value === null || value === undefined) return "—";
    if (type === "reference" && Array.isArray(value) && key) {
      const labels = value.map((v) => refLabels[key]?.[String(v)] ?? String(v));
      const shown = labels.slice(0, 8);
      return (
        <span className="flex flex-wrap gap-1">
          {shown.map((v) => (
            <span key={v} className="badge badge-sm badge-neutral rounded-lg font-mono">{v}</span>
          ))}
          {labels.length > 8 ? <span className="badge badge-sm badge-outline">+{labels.length - 8}</span> : null}
        </span>
      );
    }
    if (Array.isArray(value)) {
      const shown = value.slice(0, 8);
      return (
        <span className="flex flex-wrap gap-1">
          {shown.map((v) => (
            <span key={String(v)} className="badge badge-sm badge-neutral rounded-lg font-mono">{String(v)}</span>
          ))}
          {value.length > 8 ? <span className="badge badge-sm badge-outline">+{value.length - 8}</span> : null}
        </span>
      );
    }
    if (typeof value === "object") {
      const o = value as Record<string, unknown>;
      for (const k of ["display_name", "name", "email", "device_name", "account_name", "title", "full_name"]) {
        if (typeof o[k] === "string") return o[k];
      }
      const first = Object.entries(o).find(([k, v]) => typeof v === "string" && !["id", "account_id"].includes(k));
      if (first) return String(first[1]);
      return JSON.stringify(value).slice(0, 60);
    }
    if (typeof value === "string" && ["datetime", "timestamp", "timestamptz"].includes(type)) {
      const d = new Date(value);
      if (!Number.isNaN(d.getTime())) {
        return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
      }
    }
    return String(value).slice(0, 60);
  };

  return (
    <Modal open={open} onClose={onClose} title={fieldLabel ? `${fieldLabel} — ${t("Related records")}` : t("Related records")} footer={null}>
      <div className="p-4 max-h-[70vh] overflow-y-auto overflow-x-hidden">
        {error ? <p className="text-error text-sm mb-2">{error}</p> : null}
        {!collection ? (
          <p className="text-base-content/50 text-sm">{t("Loading…")}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <SearchBox placeholder={t("Search")} aria-label={t("Search")} value={search} onChange={setSearch} minW="16rem" />
              <div className="flex-1" />
              <div className="relative">
                <button
                  type="button"
                  className={`btn btn-outline rounded-xl btn-sm ${filters.length ? "btn-neutral" : ""}`}
                  title={t("Filters")}
                  onClick={() => setFiltersOpen(!filtersOpen)}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 0 1-.659 1.591l-5.432 5.432a2.25 2.25 0 0 0-.659 1.591v2.927a2.25 2.25 0 0 1-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 0 0-.659-1.591L3.659 7.409A2.25 2.25 0 0 1 3 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0 1 12 3Z" />
                  </svg>
                  {t("Filters")}
                  {filters.length ? <span className="badge badge-sm">{filters.length}</span> : null}
                </button>
                {filtersOpen ? (
                  <FilterPanel
                    fields={filterableFields}
                    draft={draftFilters}
                    onChange={setDraftFilters}
                    onApply={(d) => {
                      setFilters([...d]);
                      setFiltersOpen(false);
                    }}
                    onCancel={() => setFiltersOpen(false)}
                  />
                ) : null}
              </div>
            </div>
            <RecordsTable
              columns={columns}
              records={pageRecords}
              total={total}
              formatCell={formatCell}
              orderBy=""
              orderDir="asc"
              onSort={() => {}}
              page={cur}
              pageSize={pageSize}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          </>
        )}
      </div>
    </Modal>
  );
}
