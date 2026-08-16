// Records Browser: browse/search/filter records per collection (M5+).
// - 显示规则：默认隐藏 id；reference 字段显示关联名称（expand）；时间统一 YYYY-MM-DD HH:MM:SS
// - 动态过滤器：任意字段 + 按类型生成操作符（文本 等于/包含/不包含/空/非空；数字 比较/范围；时间 比较/区间）
// - 列设置：显示/隐藏 + 固定列；每列排序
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

type ColDef = { key: string; label: string; type: string; visible: boolean; pinned: boolean };
type FilterRow = { id: number; field: string; op: string; value: string };

// 系统列（id 默认隐藏；关联字段 expand 显示名称；时间统一格式）
const SYSTEM_COLS: { name: string; labelKey: string; type: string }[] = [
  { name: "id", labelKey: "ID", type: "id" },
  { name: "account_id", labelKey: "Account", type: "reference" },
  { name: "created_by", labelKey: "Created by", type: "reference" },
  { name: "created_at", labelKey: "Created at", type: "datetime" },
  { name: "updated_by", labelKey: "Updated by", type: "reference" },
  { name: "updated_at", labelKey: "Updated at", type: "datetime" },
];

// 字段类型 → 可用操作符（值对比类型按字段类型动态生成）
// 操作符按数据库字段类型实际支持的比对方式动态生成
const OP_BY_GROUP: Record<string, [string, string][]> = {
  text: [
    ["eq", "等于"], ["ne", "不等于"], ["like", "模糊匹配"], ["ilike", "包含"], ["not_ilike", "不包含"],
    ["is_null", "为空"], ["is_not_null", "非空"],
  ],
  net: [
    ["eq", "等于"], ["ne", "不等于"], ["ilike", "包含"], ["not_ilike", "不包含"],
    ["is_null", "为空"], ["is_not_null", "非空"],
  ],
  number: [
    ["eq", "等于"], ["ne", "不等于"], ["gt", "大于"], ["gte", "大于等于"], ["lt", "小于"], ["lte", "小于等于"],
    ["between", "范围"], ["in", "在列表中"], ["not_in", "不在列表中"], ["is_null", "为空"], ["is_not_null", "非空"],
  ],
  time: [
    ["eq", "等于"], ["gt", "大于"], ["gte", "大于等于"], ["lt", "小于"], ["lte", "小于等于"],
    ["between", "范围"], ["is_null", "为空"], ["is_not_null", "非空"],
  ],
  boolean: [["eq", "等于"], ["ne", "不等于"], ["is_null", "为空"], ["is_not_null", "非空"]],
  uuid: [["eq", "等于"], ["ne", "不等于"], ["in", "在列表中"], ["not_in", "不在列表中"], ["is_null", "为空"], ["is_not_null", "非空"]],
  json: [["contains", "包含"], ["is_null", "为空"], ["is_not_null", "非空"]],
  range: [["contains", "包含"], ["eq", "等于"], ["is_null", "为空"], ["is_not_null", "非空"]],
  ref: [["eq", "等于"], ["ne", "不等于"], ["is_null", "为空"], ["is_not_null", "非空"]],
};

const typeGroup = (type: string) => {
  if (["text", "varchar", "email", "url", "xml", "tsvector"].includes(type)) return "text";
  if (["inet", "cidr", "macaddr", "macaddr8"].includes(type)) return "net";
  if (["number", "integer", "float", "decimal", "bigint", "smallint", "double", "money"].includes(type)) return "number";
  if (["datetime", "date", "time", "timestamp", "timestamptz", "interval"].includes(type)) return "time";
  if (type === "boolean") return "boolean";
  if (type === "uuid") return "uuid";
  if (type === "reference") return "ref";
  if (type.endsWith("range")) return "range";
  return "json";
};

const isNullOp = (op: string) => op === "is_null" || op === "is_not_null";
// between 等需要类型化输入的 op（按字段类型给输入框 type）
const betweenType = (type: string) => {
  const g = typeGroup(type);
  if (g === "time") return type === "date" ? "date" : "datetime-local";
  if (g === "number") return "number";
  return "text";
};

const SEARCHABLE_TYPES = new Set(["text", "varchar", "email", "url", "xml", "tsvector", "inet", "cidr", "macaddr", "macaddr8", "uuid"]);

const OP_LABELS: Record<string, string> = {
  eq: "=", ne: "!=", gt: ">", gte: ">=", lt: "<", lte: "<=",
  like: "模糊匹配", ilike: "包含", not_ilike: "不包含", between: "∈", in: "∈ 列表", not_in: "∉ 列表",
  is_null: "为空", is_not_null: "非空", contains: "包含",
};

export default function RecordsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [collections, setCollections] = useState<Collection[]>([]);
  const nameParam = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("name") : null;
  const [collectionId, setCollectionId] = useState("");
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState<FilterRow[]>([]);
  const [draftFilters, setDraftFilters] = useState<FilterRow[]>([]);
  const filterSeq = useRef(0);
  const [search, setSearch] = useState("");
  const [columns, setColumns] = useState<ColDef[]>([]);
  const [colPanel, setColPanel] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [viewRecord, setViewRecord] = useState<RecordRow | null>(null);
  const [refOptions, setRefOptions] = useState<Record<string, Array<{ id: string; label: string }>>>({});
  const [refPicker, setRefPicker] = useState<{ field: string; label: string; target: Collection | null } | null>(null);
  const [pickerRecords, setPickerRecords] = useState<RecordRow[]>([]);
  const [pickerSearch, setPickerSearch] = useState("");
  const [pickerPage, setPickerPage] = useState(1);
  const [pickerPageSize, setPickerPageSize] = useState(10);
  const [pickerFilters, setPickerFilters] = useState<FilterRow[]>([]);
  const [pickerDraft, setPickerDraft] = useState<FilterRow[]>([]);
  const [pickerFiltersOpen, setPickerFiltersOpen] = useState(false);
  const [orderBy, setOrderBy] = useState("id");
  const [orderDir, setOrderDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});

  const selected = collections.find((c) => c.id === collectionId);

  const camelize = (s: string) => s.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

  const filterableFields = [
    ...(selected?.fields ?? [])
      .filter((f) => !(f.options as { encrypted?: boolean } | undefined)?.encrypted)
      .map((f) => ({ key: f.name, label: f.label || camelize(f.name), type: f.type })),
    ...SYSTEM_COLS.map((c) => ({ key: c.name, label: t(c.labelKey), type: c.type })),
  ];

  // 集合切换 → 重置列设置（显示全部非 id 列）
  useEffect(() => {
    if (!selected) return;
    setColumns([
      ...selected.fields.map((f) => ({
        key: f.name,
        label: f.label || camelize(f.name),
        type: f.type,
        visible: true,
        pinned: false,
      })),
      ...SYSTEM_COLS.filter((c) => c.name !== "id").map((c) => ({
        key: c.name,
        label: t(c.labelKey),
        type: c.type,
        visible: true,
        pinned: false,
      })),
    ]);
    setFilters([]);
    setDraftFilters([]);
    setSearch("");
    setOrderBy("id");
    setOrderDir("asc");
  }, [selected]);

  // 搜索：仅集合字段显式勾选了"默认搜索"才启用（否则只走过滤器）
  const searchFields = () =>
    (selected?.fields ?? []).filter((f) => f.options?.support_default_search === true);

  // 搜索框 placeholder：根据支持模糊搜索的字段名称动态生成
  const searchPlaceholder = (() => {
    const sf = searchFields();
    if (!sf.length) return t("Search records…");
    const labels = sf.slice(0, 4).map((f) => f.label || camelize(f.name));
    return t("Keyword search fuzzy match: {fields}", {
      fields: labels.join(" / ") + (sf.length > 4 ? " …" : ""),
    });
  })();
  // 搜索框宽度随 placeholder 长度自适应（中文按 2ch 估算）
  const phChars = [...searchPlaceholder].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 2 : 1), 0);

  const buildSearchFilters = (kw: string) => {
    const q = kw.trim();
    if (!q) return null;
    const sf = searchFields();
    if (!sf.length) return null;
    const children = sf.map((f) => ({ field: f.name, op: "ilike", value: `%${q}%` }));
    return children.length === 1 ? children[0] : { op: "or", children };
  };

  const buildFilters = () => {
    const parts: unknown[] = [];
    const searchFilter = buildSearchFilters(search);
    if (searchFilter) parts.push(searchFilter);
    const active = filters.filter(
      (f) => f.field && f.op && (isNullOp(f.op) || f.value.trim() !== ""),
    );
    if (active.length) {
      const children = active.map((f) => {
        const metaType = filterableFields.find((x) => x.key === f.field)?.type ?? "text";
        const normTime = (v: string) => {
          if (typeGroup(metaType) === "time" && v && /^\d{4}-\d{2}-\d{2}/.test(v)) {
            const d = new Date(v);
            return Number.isNaN(d.getTime()) ? v : d.toISOString();
          }
          return v;
        };
        if (f.op === "between") {
          const parts2 = f.value.split(",").map((s) => s.trim());
          const lo = normTime(parts2[0] ?? "");
          const hi = normTime(parts2[1] ?? parts2[0] ?? "");
          return { field: f.field, op: "between", value: [lo, hi] };
        }
        if (f.op === "ilike" || f.op === "not_ilike") return { field: f.field, op: f.op, value: `%${f.value}%` };
        if (f.op === "like") return { field: f.field, op: "like", value: `%${f.value}%` };
        return { field: f.field, op: f.op, value: normTime(f.value) };
      });
      parts.push(children.length === 1 ? children[0] : { op: "and", children });
    }
    if (!parts.length) return undefined;
    return parts.length === 1 ? parts[0] : { op: "and", children: parts };
  };

  // ponytail: 全量拉取（list API limit ≤ 1000，循环 cursor）以支持页码分页；
  // 数据量超千的集合未来需要服务端 offset 分页。
  const loadAll = async () => {
    if (!collectionId) return;
    const filtersSpec = buildFilters();
    const expandRefs = [
      ...(selected?.fields ?? []).filter((f) => f.type === "reference").map((f) => f.name),
      "account_id", "created_by", "updated_by",
    ];
    const all: RecordRow[] = [];
    let cursor: string | undefined;
    try {
      for (;;) {
        const r = await apiPost<{ records: RecordRow[]; next_cursor: string | null }>(
          `/api/v1/collections/${collectionId}/records/list`,
          { limit: 1000, cursor, filters: filtersSpec, expand: expandRefs, order_by: orderBy, order: orderDir },
        );
        all.push(...r.records);
        if (!r.next_cursor) break;
        cursor = r.next_cursor;
      }
      setRecords(all);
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
    if (collectionId) loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collectionId, orderBy, orderDir]);

  // 客户端导航（侧边栏集合子项点击 pushState+popstate）：URL 变化 → 切换集合，不整页刷新
  useEffect(() => {
    const onPop = () => {
      const name = new URLSearchParams(window.location.search).get("name");
      const target = collections.find((c) => c.name === name);
      if (target) {
        setCollectionId(target.id);
        setFilters([]);
        setDraftFilters([]);
        setSearch("");
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [collections]);

  // 过滤器/搜索变化 → 300ms 防抖重新加载
  useEffect(() => {
    if (!collectionId) return;
    const timer = setTimeout(() => loadAll(), 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, search]);

  // 暴露客户端刷新（标签栏刷新按钮 / 菜单"刷新当前"调用，避免整页重载）
  useEffect(() => {
    const refresh = () => {
      if (collectionId) loadAll();
    };
    (window as unknown as Record<string, unknown> & { __lbRefreshTab?: () => void }).__lbRefreshTab = refresh;
    return () => {
      (window as unknown as Record<string, unknown> & { __lbRefreshTab?: () => void }).__lbRefreshTab = undefined;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [collectionId, orderBy, orderDir, filters, search]);

  const jsonTypes = new Set(["json", "jsonb", "file"]);

  const openCreate = () => {
    setEditId(null);
    setForm({});
    setError("");
    setModalOpen(true);
    loadRefOptions();
  };

  // 引用字段目标记录（id + 名称）——渲染下拉/弹出选择器
  const pickLabel = (rec: RecordRow) => {
    for (const k of ["display_name", "name", "email", "device_name", "title", "label"]) {
      const v = rec[k];
      if (typeof v === "string" && v) return v;
    }
    for (const [k, v] of Object.entries(rec)) {
      if (["id", "account_id", "created_by", "updated_by", "created_at", "updated_at"].includes(k)) continue;
      if (typeof v === "string" && v && v.length < 60) return v;
    }
    return rec.id;
  };
  // 弹出目标集合只读页面：全量拉记录 + 前端搜索/分页，点击行回填
  const openRefPicker = async (fieldName: string, fieldLabel: string, targetName: unknown) => {
    const target = typeof targetName === "string" ? collections.find((c) => c.name === targetName) ?? null : null;
    setRefPicker({ field: fieldName, label: fieldLabel, target });
    setPickerSearch("");
    setPickerPage(1);
    setPickerFilters([]);
    setPickerDraft([]);
    setPickerFiltersOpen(false);
    if (!target) {
      setPickerRecords([]);
      return;
    }
    try {
      const all: RecordRow[] = [];
      let cursor: string | undefined;
      for (;;) {
        const r = await apiPost<{ records: RecordRow[]; next_cursor: string | null }>(
          `/api/v1/collections/${target.id}/records/list`,
          { limit: 1000, cursor },
        );
        all.push(...r.records);
        if (!r.next_cursor) break;
        cursor = r.next_cursor;
      }
      setPickerRecords(all);
    } catch {
      setPickerRecords([]);
    }
  };

  // 选择器前端过滤：单个条件匹配（内存 records 全量已拉取）
  const pickerMatch = (rec: RecordRow, f: FilterRow): boolean => {
    const raw = rec[f.field];
    const s = raw === null || raw === undefined ? "" : String(raw);
    switch (f.op) {
      case "eq": return s === f.value.trim();
      case "ne": return s !== f.value.trim();
      case "gt": return Number(s) > Number(f.value);
      case "gte": return Number(s) >= Number(f.value);
      case "lt": return Number(s) < Number(f.value);
      case "lte": return Number(s) <= Number(f.value);
      case "like":
      case "ilike": return s.toLowerCase().includes(f.value.trim().toLowerCase());
      case "not_ilike": return !s.toLowerCase().includes(f.value.trim().toLowerCase());
      case "is_null": return raw === null || raw === undefined || s === "";
      case "not_null": return raw !== null && raw !== undefined && s !== "";
      case "in": return f.value.split(",").map((x) => x.trim()).includes(s);
      case "not_in": return !f.value.split(",").map((x) => x.trim()).includes(s);
      case "between": {
        const [lo, hi] = f.value.split(",").map((x) => x.trim());
        return Number(s) >= Number(lo) && Number(s) <= Number(hi);
      }
      default: return true;
    }
  };

  // 已选引用的显示名（refOptions 反查）
  const refLabel = (fieldName: string, id: string) =>
    refOptions[fieldName]?.find((o) => o.id === id)?.label ?? id;

  const loadRefOptions = async () => {
    const refs = (selected?.fields ?? []).filter(
      (f) => f.type === "reference" && typeof f.options?.collection === "string",
    );
    if (!refs.length) {
      setRefOptions({});
      return;
    }
    const map: Record<string, Array<{ id: string; label: string }>> = {};
    await Promise.all(
      refs.map(async (f) => {
        const target = collections.find((c) => c.name === f.options?.collection);
        if (!target) return;
        try {
          const r = await apiPost<{ records: RecordRow[] }>(`/api/v1/collections/${target.id}/records/list`, { limit: 500 });
          map[f.name] = r.records.map((rec) => ({ id: rec.id, label: pickLabel(rec) }));
        } catch {
          map[f.name] = [];
        }
      }),
    );
    setRefOptions(map);
  };

  const openEdit = (record: RecordRow) => {
    const f: Record<string, string> = {};
    for (const field of selected?.fields ?? []) {
      const v = record[field.name];
      if (v === null || v === undefined) {
        f[field.name] = "";
      } else if (typeof v === "object") {
        f[field.name] = v && "id" in v ? String((v as { id: unknown }).id) : JSON.stringify(v);
      } else {
        f[field.name] = String(v);
      }
    }
    setEditId(record.id);
    setForm(f);
    setError("");
    setModalOpen(true);
    loadRefOptions();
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
      loadAll();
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

  // 全选 / 批量删除（当前页全选）
  const pageIds = pageSlice.map((r) => r.id);
  const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
  const toggleAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) pageIds.forEach((id) => next.delete(id));
      else pageIds.forEach((id) => next.add(id));
      return next;
    });
  };
  const toggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const batchDelete = async () => {
    const ids = [...selectedIds];
    if (!ids.length) return;
    if (!window.confirm(t("Delete {n} records?", { n: ids.length }))) return;
    try {
      // ponytail: 逐条删除（无批量端点），选中量通常很小
      for (const id of ids) {
        await apiPost(`/api/v1/collections/${collectionId}/records/delete`, { record_id: id });
      }
      setSelectedIds(new Set());
      setError("");
      loadAll();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  // 固定列自动排到最左（pinned 优先，其余按原顺序）
  const displayCols = [
    ...columns.filter((c) => c.pinned && c.visible),
    ...columns.filter((c) => !c.pinned && c.visible),
  ];

  const pad2 = (n: number) => String(n).padStart(2, "0");
  const formatCell = (value: unknown, type: string) => {
    if (value === null || value === undefined) return "—";
    if (typeof value === "object") {
      const o = value as Record<string, unknown>;
      // reference expand 对象 → 取名称字段（display_name/name/email/常见业务名），
      // 否则第一个字符串值（排除 id/account_id）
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
    if (typeof value === "string" && type === "date") {
      return value.slice(0, 10);
    }
    return String(value).slice(0, 60);
  };

  const toggleSort = (key: string) => {
    if (orderBy === key) setOrderDir(orderDir === "asc" ? "desc" : "asc");
    else {
      setOrderBy(key);
      setOrderDir("asc");
    }
  };

  const addFilter = () => {
    const f = filterableFields[0];
    setDraftFilters((prev) => [
      ...prev,
      { id: ++filterSeq.current, field: f?.key ?? "", op: OP_BY_GROUP[typeGroup(f?.type ?? "text")][0][0], value: "" },
    ]);
  };
  const updateFilter = (id: number, patch: Partial<FilterRow>) =>
    setDraftFilters((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const removeFilter = (id: number) => setDraftFilters((prev) => prev.filter((f) => f.id !== id));
  const applyFilters = () => {
    setFilters([...draftFilters]);
    setFiltersOpen(false);
  };
  const clearFilters = () => {
    setFilters([]);
    setDraftFilters([]);
  };

  return (
    <ConsoleShell active={nameParam ? `/records?name=${nameParam}` : "/records"}>
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">


        <div className="flex-1 min-h-0 overflow-y-auto p-6">
          <Card
            bodyClassName="p-0"
            title={
              <div className="flex items-center gap-3 w-full">
                {selected ? (
                  <div className="flex items-baseline gap-2 shrink-0">
                    <h2 className="text-base font-bold">{selected.display_name || selected.name}</h2>
                    {selected.data_source === "system" ? (
                      <span className="badge badge-sm badge-info">System</span>
                    ) : null}
                  </div>
                ) : null}
                {searchFields().length > 0 ? (
                  <>
                    <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-base-content/50 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                    </svg>
                    <input
                      type="text"
                      className="input input-bordered input-sm rounded-xl"
                      style={{ width: `${Math.max(26, phChars + 5)}ch` }}
                      placeholder={searchPlaceholder}
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </>
                ) : null}
                <div className="flex-1" />
                {selected?.data_source === "system" ? null : (
                <button type="button" className="btn btn-neutral rounded-xl btn-sm" onClick={openCreate}>
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                  </svg>
                  {t("Create record")}
                </button>
                )}
              </div>
            }
          >
            {/* 过滤器区（搜索框下方） */}
            {selected ? (
              <div className="flex items-center gap-2 flex-wrap px-5 py-1.5 border-b border-base-200">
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
                    <div className="absolute left-0 top-full mt-2 card bg-base-100 w-[38rem] max-h-[70vh] overflow-y-auto shadow-xl border border-base-300 z-50 p-4">
                      <div className="flex items-center justify-between mb-3">
                        <span className="text-sm font-semibold">{t("Filters")}</span>
                        <button type="button" className="btn btn-xs btn-neutral rounded-lg" onClick={addFilter}>
                          + {t("Add filter")}
                        </button>
                      </div>
                      {draftFilters.length === 0 ? (
                        <p className="text-sm text-base-content/50 py-2">{t("No filters yet.")}</p>
                      ) : (
                        <div className="space-y-2">
                          {draftFilters.map((f) => {
                            const fieldMeta = filterableFields.find((x) => x.key === f.field);
                            const group = typeGroup(fieldMeta?.type ?? "text");
                            const [v1, v2] = f.value.split(",");
                            return (
                              <div key={f.id} className="flex items-center gap-2">
                                <select
                                  className="select select-bordered select-sm rounded-lg w-44"
                                  value={f.field}
                                  onChange={(e) => {
                                    const meta = filterableFields.find((x) => x.key === e.target.value);
                                    updateFilter(f.id, { field: e.target.value, op: OP_BY_GROUP[typeGroup(meta?.type ?? "text")][0][0] });
                                  }}
                                >
                                  {filterableFields.map((x) => (
                                    <option key={x.key} value={x.key}>{x.label}</option>
                                  ))}
                                </select>
                                <select
                                  className="select select-bordered select-sm rounded-lg w-28"
                                  value={f.op}
                                  onChange={(e) => updateFilter(f.id, { op: e.target.value })}
                                >
                                  {OP_BY_GROUP[group].map(([op, label]) => (
                                    <option key={op} value={op}>{label}</option>
                                  ))}
                                </select>
                                {isNullOp(f.op) ? (
                                  <div className="flex-1" />
                                ) : f.op === "between" ? (
                                  <div className="flex items-center gap-1 flex-1">
                                    <input
                                      type={betweenType(fieldMeta?.type ?? "text")}
                                      className="input input-bordered input-sm rounded-lg flex-1 font-mono"
                                      value={v1 ?? ""}
                                      onChange={(e) => updateFilter(f.id, { value: e.target.value + "," + (v2 ?? "") })}
                                    />
                                    <span className="text-base-content/50 shrink-0">—</span>
                                    <input
                                      type={betweenType(fieldMeta?.type ?? "text")}
                                      className="input input-bordered input-sm rounded-lg flex-1 font-mono"
                                      value={v2 ?? ""}
                                      onChange={(e) => updateFilter(f.id, { value: (v1 ?? "") + "," + e.target.value })}
                                    />
                                  </div>
                                ) : (
                                  <input
                                    type="text"
                                    className="input input-bordered input-sm rounded-lg flex-1 font-mono"
                                    value={f.value}
                                    onChange={(e) => updateFilter(f.id, { value: e.target.value })}
                                  />
                                )}
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs btn-square"
                                  title={t("Delete")}
                                  onClick={() => removeFilter(f.id)}
                                >
                                  <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                                  </svg>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <div className="flex justify-end gap-2 mt-4 border-t border-base-200 pt-3">
                        <button type="button" className="btn btn-ghost rounded-xl btn-sm" onClick={() => setFiltersOpen(false)}>
                          {t("Cancel")}
                        </button>
                        <button type="button" className="btn btn-neutral rounded-xl btn-sm" onClick={applyFilters}>
                          {t("Apply")}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
                {filters.map((f) => {
                  const meta = filterableFields.find((x) => x.key === f.field);
                  const opLabel = OP_LABELS[f.op] ?? f.op;
                  const val = isNullOp(f.op) ? "" : f.op === "ilike" || f.op === "not_ilike" ? `%${f.value}%` : f.value;
                  return (
                    <span key={f.id} className="badge badge-outline badge-sm gap-1 px-2.5 py-2 font-mono">
                      {meta?.label ?? f.field}
                      <span className="text-primary">{opLabel}</span>
                      {val}
                    </span>
                  );
                })}
                {filters.length ? (
                  <button type="button" className="btn btn-ghost btn-xs rounded-lg text-error" onClick={clearFilters}>
                    <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                    </svg>
                    {t("Clear filters")}
                  </button>
                ) : null}
              </div>
            ) : null}
            {!selected ? (
              <p className="text-base-content/50">{t("Select a collection from the left menu.")}</p>
            ) : records.length === 0 ? (
              <p className="text-base-content/50">{t("No records.")}</p>
            ) : null}
            {records.length > 0 && selectedIds.size > 0 ? (
              <div className="flex items-center gap-3 px-6 py-2 bg-error/5 border-b border-base-200 text-sm">
                <span className="text-base-content/70">
                  {t("Selected {n} records", { n: selectedIds.size })}
                </span>
                <button type="button" className="btn btn-error btn-xs rounded-lg" onClick={batchDelete}>
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
                  </svg>
                  {t("Delete selected")}
                </button>
                <button type="button" className="btn btn-ghost btn-xs rounded-lg" onClick={() => setSelectedIds(new Set())}>
                  {t("Clear selection")}
                </button>
              </div>
            ) : null}
              <div className="p-6">
            {records.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      <th className="w-10">
                        <input
                          type="checkbox"
                          className="checkbox checkbox-sm"
                          checked={allSelected}
                          onChange={toggleAll}
                          title={t("Select all")}
                        />
                      </th>
                      {displayCols.map((c) => (
                        <th
                          key={c.key}
                          className={`${c.pinned ? "lb-col-pin" : ""} whitespace-nowrap`}
                        >
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              className={`btn btn-ghost btn-xs btn-square p-0.5 ${c.pinned ? "text-primary" : "text-base-content/35"}`}
                              title={t("Pin column")}
                              onClick={(e) => {
                                e.stopPropagation();
                                setColumns((cols) => cols.map((x) => (x.key === c.key ? { ...x, pinned: !x.pinned } : x)));
                              }}
                            >
                              <svg xmlns="http://www.w3.org/2000/svg" className="w-3 h-3" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                                <path strokeLinecap="round" strokeLinejoin="round" d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1z" />
                              </svg>
                            </button>
                            <span
                              className="cursor-pointer select-none"
                              onClick={() => toggleSort(c.key)}
                            >
                              {c.label}
                              {orderBy === c.key ? (
                                <span className="ml-1 text-primary">{orderDir === "asc" ? "↑" : "↓"}</span>
                              ) : (
                                <span className="ml-1 opacity-30">↕</span>
                              )}
                            </span>
                          </span>
                        </th>
                      ))}
                      <th className="w-36 lb-col-actions">
                        <span className="inline-flex items-center gap-1">
                          {t("Actions")}
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs btn-square"
                            title={t("Column display")}
                            onClick={() => setColPanel(true)}
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15m-10.875 0h15.75c.621 0 1.125-.504 1.125-1.125V5.625c0-.621-.504-1.125-1.125-1.125H4.125C3.504 4.5 3 5.004 3 5.625v12.75c0 .621.504 1.125 1.125 1.125Z" />
                            </svg>
                          </button>
                        </span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageSlice.map((record) => (
                      <tr key={record.id} className={selectedIds.has(record.id) ? "bg-primary/5" : ""}>
                        <td>
                          <input
                            type="checkbox"
                            className="checkbox checkbox-sm"
                            checked={selectedIds.has(record.id)}
                            onChange={() => toggleOne(record.id)}
                          />
                        </td>
                        {displayCols.map((c) => (
                          <td key={c.key} className={`${c.pinned ? "lb-col-pin" : ""} font-mono text-sm text-base-content/70 whitespace-nowrap`}>
                            {formatCell(record[c.key], c.type)}
                          </td>
                        ))}
                        <td className="whitespace-nowrap lb-col-actions">
                          <button
                            type="button"
                            className="btn btn-ghost btn-xs btn-square"
                            title={t("View")}
                            onClick={() => setViewRecord(record)}
                          >
                            <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                              <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178Z" />
                              <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
                            </svg>
                          </button>
                          {selected?.data_source !== "system" ? (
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
                          ) : null}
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
              </div>
          </Card>
        </div>
      </div>


      <Modal
        open={!!viewRecord}
        onClose={() => setViewRecord(null)}
        title={t("View record")}
        footer={null}
      >
        <div className="p-4 space-y-2.5 max-h-[70vh] overflow-y-auto">
          {columns.filter((c) => c.visible).map((c) => (
            <div key={c.key} className="flex gap-3 items-start">
              <span className="w-36 shrink-0 text-sm text-base-content/50 pt-0.5">{c.label}</span>
              <span className="flex-1 font-mono text-sm text-base-content/80 break-all">
                {viewRecord ? formatCell(viewRecord[c.key], c.type) : ""}
              </span>
            </div>
          ))}
        </div>
      </Modal>

      <Modal
        open={colPanel}
        onClose={() => setColPanel(false)}
        title={t("Column display")}
        footer={null}
      >
        <div className="space-y-1 max-h-[70vh] overflow-y-auto">
          {columns.map((c) => (
            <div key={c.key} className="flex items-center gap-2 py-1 px-1 rounded-lg hover:bg-base-200/60">
              <input
                type="checkbox"
                className="checkbox checkbox-sm"
                checked={c.visible}
                onChange={() =>
                  setColumns((cols) => cols.map((x) => (x.key === c.key ? { ...x, visible: !x.visible } : x)))
                }
              />
              <span className="flex-1 text-sm truncate">{c.label}</span>
              {c.pinned ? (
                <span className="badge badge-xs badge-primary gap-1" title={t("Pinned")}>
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1z" />
                  </svg>
                </span>
              ) : null}
            </div>
          ))}
        </div>
      </Modal>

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
              {field.type === "reference" ? (
                <div className="flex gap-2 items-center">
                  <div className="flex-1 flex items-center gap-2 px-3 py-2 rounded-xl bg-base-200/50 font-mono text-sm min-h-[2.5rem] truncate">
                    {form[field.name] ? (
                      <span title={form[field.name]}>{refLabel(field.name, form[field.name])}</span>
                    ) : (
                      <span className="text-base-content/40">—</span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn btn-outline rounded-xl btn-sm"
                    title={t("Pick from {collection}", { collection: String(field.options?.collection ?? "") })}
                    onClick={() => openRefPicker(field.name, field.label || camelize(field.name), field.options?.collection)}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
                    </svg>
                  </button>
                  {form[field.name] ? (
                    <button
                      type="button"
                      className="btn btn-ghost btn-outline rounded-xl btn-sm"
                      title={t("Clear")}
                      onClick={() => setForm((prev) => ({ ...prev, [field.name]: "" }))}
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                      </svg>
                    </button>
                  ) : null}
                </div>
              ) : (
              <input
                id={`f-${field.name}`}
                className="input input-bordered w-full rounded-xl font-mono"
                value={form[field.name] ?? ""}
                placeholder={jsonTypes.has(field.type) ? "JSON" : field.type}
                maxLength={field.type === "varchar" ? (field.options?.max_length ? Number(field.options.max_length) : 255) : undefined}
                onChange={(e) => setForm({ ...form, [field.name]: e.target.value })}
              />
              )}
            </div>
          ))}
        </div>
      </Modal>

      <Modal
        open={!!refPicker}
        onClose={() => setRefPicker(null)}
        title={refPicker ? t("Select {label}", { label: refPicker.label }) : ""}
        footer={null}
        maxW="max-w-3xl"
      >
        <div className="p-4">
          {(() => {
            // 目标集合默认搜索字段 → placeholder（同目标集合页面）
            const tgt = refPicker?.target;
            const tgtFields = (tgt?.fields ?? []).filter((f) =>
              f.options?.support_default_search === true ||
              (f.options?.support_default_search === undefined && SEARCHABLE_TYPES.has(f.type)),
            );
            const ph =
              tgtFields.length > 0
                ? t("Keyword search fuzzy match: {fields}", {
                    fields: tgtFields.slice(0, 4).map((f) => f.label || camelize(f.name)).join(" / ") +
                      (tgtFields.length > 4 ? " …" : ""),
                  })
                : t("Search…");
            const phChars = [...ph].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 2 : 1), 0);
            return (
              <div className="relative flex gap-2 mb-3">
                <input
                  type="text"
                  className="input input-bordered input-sm rounded-xl"
                  style={{ width: `${Math.max(26, phChars + 5)}ch` }}
                  placeholder={ph}
                  value={pickerSearch}
                  onChange={(e) => {
                    setPickerSearch(e.target.value);
                    setPickerPage(1);
                  }}
                />
                <div>
                  <button
                    type="button"
                    className={`btn btn-outline rounded-xl btn-sm ${pickerFilters.length ? "btn-neutral" : ""}`}
                    title={t("Filters")}
                    onClick={() => setPickerFiltersOpen(!pickerFiltersOpen)}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 0 1-.659 1.591l-5.432 5.432a2.25 2.25 0 0 0-.659 1.591v2.927a2.25 2.25 0 0 1-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 0 0-.659-1.591L3.659 7.409A2.25 2.25 0 0 1 3 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0 1 12 3Z" />
                    </svg>
                    {t("Filters")}
                    {pickerFilters.length ? <span className="badge badge-sm">{pickerFilters.length}</span> : null}
                  </button>
                  {pickerFiltersOpen ? (
                    <div
                      className="absolute left-0 top-full mt-2 card bg-base-100 w-[30rem] max-h-[70vh] overflow-y-auto shadow-xl border border-base-300 z-50 p-4"
                      style={{ position: "absolute" }}
                    >
                      <div className="flex items-center justify-between mb-3">
                        <span className="text-sm font-semibold">{t("Filters")}</span>
                        <button
                          type="button"
                          className="btn btn-xs btn-neutral rounded-lg"
                          onClick={() =>
                            setPickerDraft((prev) => {
                              const t = refPicker?.target?.fields ?? [];
                              const f0 = t.filter((f) => !["id", "account_id", "created_by", "updated_by", "created_at", "updated_at"].includes(f.name))[0];
                              return [
                                ...prev,
                                { id: ++filterSeq.current, field: f0?.name ?? "", op: OP_BY_GROUP[typeGroup(f0?.type ?? "text")][0][0], value: "" },
                              ];
                            })
                          }
                        >
                          + {t("Add filter")}
                        </button>
                      </div>
                      {pickerDraft.length === 0 ? (
                        <p className="text-sm text-base-content/50 py-2">{t("No filters yet.")}</p>
                      ) : (
                        <div className="space-y-2">
                          {pickerDraft.map((f) => {
                            const tgtFieldsAll = (refPicker?.target?.fields ?? []).filter((x) => !["id", "account_id", "created_by", "updated_by", "created_at", "updated_at"].includes(x.name));
                            const meta = tgtFieldsAll.find((x) => x.name === f.field);
                            const group = typeGroup(meta?.type ?? "text");
                            const [v1, v2] = f.value.split(",");
                            return (
                              <div key={f.id} className="flex items-center gap-2">
                                <select
                                  className="select select-bordered select-sm rounded-lg w-44"
                                  value={f.field}
                                  onChange={(e) => {
                                    const m = tgtFieldsAll.find((x) => x.name === e.target.value);
                                    setPickerDraft((prev) =>
                                      prev.map((x) => (x.id === f.id ? { ...x, field: e.target.value, op: OP_BY_GROUP[typeGroup(m?.type ?? "text")][0][0] } : x)),
                                    );
                                  }}
                                >
                                  {tgtFieldsAll.map((x) => (
                                    <option key={x.name} value={x.name}>{x.label || camelize(x.name)}</option>
                                  ))}
                                </select>
                                <select
                                  className="select select-bordered select-sm rounded-lg w-28"
                                  value={f.op}
                                  onChange={(e) =>
                                    setPickerDraft((prev) => prev.map((x) => (x.id === f.id ? { ...x, op: e.target.value } : x)))
                                  }
                                >
                                  {OP_BY_GROUP[group].map(([op, label]) => (
                                    <option key={op} value={op}>{label}</option>
                                  ))}
                                </select>
                                {isNullOp(f.op) ? (
                                  <div className="flex-1" />
                                ) : f.op === "between" ? (
                                  <div className="flex items-center gap-1 flex-1">
                                    <input
                                      type={betweenType(meta?.type ?? "text")}
                                      className="input input-bordered input-sm rounded-lg flex-1 font-mono"
                                      value={v1 ?? ""}
                                      onChange={(e) => setPickerDraft((prev) => prev.map((x) => (x.id === f.id ? { ...x, value: e.target.value + "," + (v2 ?? "") } : x)))}
                                    />
                                    <span className="text-base-content/50 shrink-0">—</span>
                                    <input
                                      type={betweenType(meta?.type ?? "text")}
                                      className="input input-bordered input-sm rounded-lg flex-1 font-mono"
                                      value={v2 ?? ""}
                                      onChange={(e) => setPickerDraft((prev) => prev.map((x) => (x.id === f.id ? { ...x, value: (v1 ?? "") + "," + e.target.value } : x)))}
                                    />
                                  </div>
                                ) : (
                                  <input
                                    type={betweenType(meta?.type ?? "text") === "datetime-local" ? "text" : betweenType(meta?.type ?? "text")}
                                    className="input input-bordered input-sm rounded-lg flex-1 font-mono"
                                    value={f.value}
                                    onChange={(e) => setPickerDraft((prev) => prev.map((x) => (x.id === f.id ? { ...x, value: e.target.value } : x)))}
                                  />
                                )}
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs btn-square"
                                  onClick={() => setPickerDraft((prev) => prev.filter((x) => x.id !== f.id))}
                                >
                                  <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                                  </svg>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <div className="flex justify-end gap-2 mt-4 border-t border-base-200 pt-3">
                        <button
                          type="button"
                          className="btn btn-ghost rounded-xl btn-sm"
                          onClick={() => {
                            setPickerDraft([...pickerFilters]);
                            setPickerFiltersOpen(false);
                          }}
                        >
                          {t("Cancel")}
                        </button>
                        <button
                          type="button"
                          className="btn btn-neutral rounded-xl btn-sm"
                          onClick={() => {
                            setPickerFilters([...pickerDraft]);
                            setPickerFiltersOpen(false);
                            setPickerPage(1);
                          }}
                        >
                          {t("Apply")}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
                {pickerFilters.length ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs rounded-xl"
                    onClick={() => {
                      setPickerFilters([]);
                      setPickerDraft([]);
                    }}
                  >
                    {t("Clear filters")}
                  </button>
                ) : null}
              </div>
            );
          })()}
          {(() => {
            const q = pickerSearch.toLowerCase();
            const filtered = pickerRecords.filter(
              (rec) =>
                (!q || Object.values(rec).some((v) => typeof v === "string" && v.toLowerCase().includes(q))) &&
                pickerFilters.every((f) => pickerMatch(rec, f)),
            );
            const cols = (refPicker?.target?.fields ?? [])
              .filter((f) => !["id", "account_id", "created_by", "updated_by", "created_at", "updated_at"].includes(f.name))
              .slice(0, 5);
            const pages = Math.max(1, Math.ceil(filtered.length / pickerPageSize));
            const cur = Math.min(pickerPage, pages);
            const startP = (cur - 1) * pickerPageSize;
            const rows = filtered.slice(startP, startP + pickerPageSize);
            return (
              <div>
                <div className="overflow-x-auto max-h-[55vh]">
                  <table className="table table-xs">
                    <thead className="sticky top-0 bg-base-100">
                      <tr>
                        <th className="text-base-content/50">#</th>
                        {cols.map((c) => (
                          <th key={c.name} className="text-base-content/50 whitespace-nowrap">{c.label || c.name}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((rec, i) => (
                        <tr
                          key={rec.id}
                          className="cursor-pointer hover:bg-base-200"
                          onClick={() => {
                            if (!refPicker) return;
                            setForm((prev) => ({ ...prev, [refPicker.field]: rec.id }));
                            setRefPicker(null);
                          }}
                        >
                          <td className="text-base-content/40">{(cur - 1) * pageSize + i + 1}</td>
                          {cols.map((c) => (
                            <td key={c.name} className="font-mono text-sm whitespace-nowrap max-w-[16rem] truncate">
                              {formatCell(rec[c.name], c.type)}
                            </td>
                          ))}
                        </tr>
                      ))}
                      {rows.length === 0 ? (
                        <tr>
                          <td colSpan={cols.length + 1} className="text-center text-base-content/50 py-6">
                            {t("No records to reference.")}
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
                <div className="mt-4 flex items-center gap-3 flex-wrap">
                  <span className="text-sm text-base-content/50">{t("Rows per page")}</span>
                  <select
                    className="select select-bordered select-sm rounded-lg"
                    style={{ width: "4.5rem" }}
                    value={pickerPageSize}
                    onChange={(e) => {
                      setPickerPageSize(parseInt(e.target.value, 10));
                      setPickerPage(1);
                    }}
                  >
                    {[10, 20, 50, 100].map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                  <span className="text-sm text-base-content/50 whitespace-nowrap">
                    {filtered.length > 0
                      ? `${t("Showing")} ${startP + 1} ${t("to")} ${Math.min(startP + pickerPageSize, filtered.length)} ${t("of")} ${filtered.length} ${t("entries")}`
                      : `${t("Showing")} 0 ${t("to")} 0 ${t("of")} 0 ${t("entries")}`}
                  </span>
                  <div className="join ml-auto">
                    <button type="button" className="join-item btn btn-sm" disabled={cur <= 1} onClick={() => setPickerPage(cur - 1)}>
                      ‹ {t("Previous")}
                    </button>
                    {Array.from({ length: Math.min(pages, 7) }, (_, i) => {
                      const p = i + Math.max(1, Math.min(cur - 3, pages - 6));
                      return (
                        <button
                          key={p}
                          type="button"
                          className={`join-item btn btn-sm ${p === cur ? "btn-active btn-neutral" : ""}`}
                          onClick={() => setPickerPage(p)}
                        >
                          {p}
                        </button>
                      );
                    })}
                    <button type="button" className="join-item btn btn-sm" disabled={cur >= pages} onClick={() => setPickerPage(cur + 1)}>
                      {t("Next")} ›
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      </Modal>
    </ConsoleShell>
  );
}
