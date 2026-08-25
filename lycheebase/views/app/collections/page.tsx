// @ts-nocheck
// Collections — full clone of ui/collection.html: sidebar list + detail
// pane, modal-based create/edit schema (field editor table with
// REFERENCE/COMPUTED expansion, PII/Encrypted toggles, drag reorder),
// import/export JSON, toast feedback. Backed by the collections APIs.
import { useEffect, useRef, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, confirmDialog } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Field = {
  _id?: string;
  name: string;
  type: string;
  label?: string;
  tips?: string;
  maxLength?: string;
  pattern?: string;
  required: boolean;
  unique: boolean;
  indexed?: boolean;
  defaultValue?: string;
  pii?: boolean;
  maskType?: string;
  encrypted?: boolean;
  supportDefaultSearch?: boolean;
  refCollection?: string;
  onDelete?: string;

relation?: string;

linkTable?: string;
  compositeUnique?: string;
  expression?: string;
  returnType?: string;
};

type Collection = {
  id: string;
  name: string;
  physical_table: string;
  category?: string;
  display_name?: string | null;
  data_source?: string;
  description: string | null;
  is_public: boolean;
  created_at: string;
  fields?: Array<{ name: string; type: string; field_type?: string; label?: string | null; tips?: string | null; required: boolean; unique: boolean; options?: Record<string, unknown> }>;
};

const UPPER_TYPES = ["TEXT", "VARCHAR", "NUMBER", "BOOLEAN", "DATETIME", "DATE", "EMAIL", "URL", "JSON", "JSONB", "FILE", "INET", "CIDR", "MACADDR", "MACADDR8", "UUID", "MONEY", "BIT", "INTERVAL", "XML", "INT4RANGE", "NUMRANGE", "TSRANGE", "TSTZRANGE", "DATERANGE", "TSVECTOR", "TSQUERY", "REFERENCE", "COMPUTED", "INT_ARRAY", "BIGINT_ARRAY", "NUMBER_ARRAY", "BOOLEAN_ARRAY", "TEXT_ARRAY", "DATETIME_ARRAY", "DATE_ARRAY", "UUID_ARRAY", "INET_ARRAY"];
const SEARCHABLE_TYPES = new Set(["TEXT", "VARCHAR", "EMAIL", "URL", "XML", "TSVECTOR", "INET", "CIDR", "MACADDR", "MACADDR8", "UUID"]);
const TYPE_LABELS: Record<string, string> = {
  TEXT: "Text", VARCHAR: "Varchar", NUMBER: "Number", BOOLEAN: "Boolean", DATE: "Date", DATETIME: "Datetime",
  EMAIL: "Email", URL: "URL", JSON: "JSON", JSONB: "JSONB", FILE: "File",
  INET: "INET", CIDR: "CIDR", MACADDR: "MACADDR", MACADDR8: "MACADDR8", UUID: "UUID",
  MONEY: "Money", BIT: "Bit", INTERVAL: "Interval", XML: "XML",
  INT4RANGE: "Int4range", NUMRANGE: "Numrange", TSRANGE: "Tsrange", TSTZRANGE: "Tstzrange",
  DATERANGE: "Daterange", TSVECTOR: "TSVector", TSQUERY: "TSQuery",
REFERENCE: "Reference", COMPUTED: "Computed",
  INT_ARRAY: "Int Array", BIGINT_ARRAY: "Bigint Array", NUMBER_ARRAY: "Number Array",
  BOOLEAN_ARRAY: "Boolean Array", TEXT_ARRAY: "Text Array", DATETIME_ARRAY: "Datetime Array",
  DATE_ARRAY: "Date Array", UUID_ARRAY: "UUID Array", INET_ARRAY: "INET Array",
};
const ON_DELETE_OPTIONS: Array<[string, string]> = [["RESTRICT", "Restrict"], ["CASCADE", "Cascade"], ["SET_NULL", "Set Null"]];
const MASK_TYPE_OPTIONS: Array<[string, string]> = [["email", "Email"], ["ssn", "SSN"], ["phone", "Phone"], ["name", "Name"], ["full", "Full"]];
const RETURN_TYPES = ["TEXT", "NUMBER", "BOOLEAN", "DATE", "DATETIME", "JSON"];
const SYSTEM_FIELDS = [
  { name: "id", type: "TEXT", notes: "Primary key" },
  { name: "account_id", type: "TEXT", notes: "Tenant isolation (NOT NULL)" },
  { name: "created_at", type: "DATETIME", notes: "Audit" },
  { name: "created_by", type: "TEXT", notes: "Audit" },
  { name: "updated_at", type: "DATETIME", notes: "Audit" },
  { name: "updated_by", type: "TEXT", notes: "Audit" },
];

const toUpper = (t: string) => (t ? t.toUpperCase() : "TEXT");
const toLower = (t: string) => (t ? t.toLowerCase() : "text");

const lockSvg = (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="inline mr-1.5 text-base-content/50 -mt-0.5">
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </svg>
);
const dbSvg = (cls: string) => (
  <svg xmlns="http://www.w3.org/2000/svg" className={cls} fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor">
    <ellipse cx="12" cy="5" rx="9" ry="3" />
    <path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3" />
    <path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5" />
  </svg>
);
const plusSvg = (
  <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
  </svg>
);
const editSvg = (
  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125" />
  </svg>
);
const trashSvg = (
  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" d="M14.74 9l-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" />
  </svg>
);
const gripSvg = (
  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-base-content/30" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
    <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" />
  </svg>
);

let uid = 0;
const nextId = () => `f${++uid}`;

export default function CollectionsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [collections, setCollections] = useState<Collection[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [toasts, setToasts] = useState<Array<{ id: number; msg: string; type: string }>>([]);
  const [sidebarHidden, setSidebarHidden] = useState(false);
  const [colMenuOpen, setColMenuOpen] = useState(false);
  const [colMenuPos, setColMenuPos] = useState<{ x: number; y: number } | null>(null);
  const colBtnRef = useRef<HTMLButtonElement>(null);
  // modal
  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<"create" | "edit">("create");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [dataSource, setDataSource] = useState<"user" | "system">("user");
  const [sysOpen, setSysOpen] = useState(false);
  const [nameError, setNameError] = useState(false);
  const [categoryError, setCategoryError] = useState(false);
  const [displayNameError, setDisplayNameError] = useState(false);
  const [modalFields, setModalFields] = useState<Field[]>([]);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<{ id: string; before: boolean } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const toast = (msg: string, type = "success") => {
    const id = Date.now() + Math.random();
    setToasts((s) => [...s, { id, msg, type }]);
    setTimeout(() => setToasts((s) => s.filter((x) => x.id !== id)), 2600);
  };

  const loadCollections = async (keepSelection = true) => {
    try {
      const r = await apiPost<{ collections: Collection[] }>("/api/v1/collections/list", {});
      setCollections(r.collections);
      const nameParam = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("name") : null;
      if (nameParam) {
        const target = r.collections.find((c) => c.name === nameParam);
        if (target) setSelectedId(target.id);
        else setSelectedId(r.collections[0]?.id ?? null);
      } else if (!keepSelection || !r.collections.some((c) => c.id === selectedId)) {
        setSelectedId(r.collections[0]?.id ?? null);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  useEffect(() => {
    loadCollections(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selected = collections.find((c) => c.id === selectedId) ?? null;
  const filtered = collections.filter((c) => c.name.toLowerCase().includes(search.toLowerCase()));

  // ---- modal ----
  const openCreate = () => {
    setModalMode("create");
    setEditingId(null);
    setName("");
    setCategory("");
    setDisplayName("");
    setDataSource("user");
    setNameError(false);
    setCategoryError(false);
    setDisplayNameError(false);
    setModalFields([]);
    setExpandedIds(new Set());
    setModalOpen(true);
  };

  const openEdit = (id: string) => {
    const col = collections.find((c) => c.id === id);
    if (!col) return;
    setModalMode("edit");
    setEditingId(id);
    setName(col.name);
    setCategory(col.category ?? "General");
    setDisplayName(col.display_name ?? col.name);
    setDataSource((col.data_source as "user" | "system") ?? "user");
    setNameError(false);
    setCategoryError(false);
    setDisplayNameError(false);
    setModalFields(
      (col.fields ?? []).map((f) => ({
        _id: nextId(),
        name: f.name,
        type: toUpper(f.type || f.field_type || "TEXT"),
        label: f.label ?? "",
        tips: f.tips ?? "",
        maxLength: f.options?.max_length != null ? String(f.options.max_length) : "",
        pattern: f.options?.pattern ? String(f.options.pattern) : "",
        required: f.required,
        unique: f.unique,
        defaultValue: f.options?.default_value != null ? String(f.options.default_value) : "",
        refCollection: f.options?.collection ? String(f.options.collection) : "",
        relation: f.options?.relation ? String(f.options.relation) : "", linkTable: f.options?.link_table ? String(f.options.link_table) : "reference_link",
    compositeUnique: Array.isArray((f.options as { composite_unique?: unknown } | undefined)?.composite_unique) ? String((f.options as { composite_unique?: string[] } | undefined)!.composite_unique!.join(", ")) : "",
        onDelete: f.options?.on_delete ? String(f.options.on_delete) : "",
        expression: f.options?.expression ? String(f.options.expression) : "",
        supportDefaultSearch: (f.options as { support_default_search?: boolean } | undefined)?.support_default_search === true,
      }))
    );
    setExpandedIds(new Set());
    setModalOpen(true);
  };

  const addFieldRow = () =>
    setModalFields([...modalFields, { _id: nextId(), name: "", type: "TEXT", label: "", tips: "", required: false, unique: false }]);

  const updateField = (id: string, patch: Partial<Field>) =>
    setModalFields(modalFields.map((f) => (f._id === id ? { ...f, ...patch } : f)));

  const removeFieldRow = (id: string) => setModalFields(modalFields.filter((f) => f._id !== id));

  const toggleExpanded = (id: string) => {
    const next = new Set(expandedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setExpandedIds(next);
  };

  const changeFieldType = (id: string, type: string) => {
    updateField(id, { type, refCollection: undefined, expression: undefined, returnType: undefined });
  };

  // drag reorder (HTML5 DnD)
  const moveField = (from: number, to: number) => {
    const arr = [...modalFields];
    const [item] = arr.splice(from, 1);
    arr.splice(to, 0, item);
    setModalFields(arr);
  };

  // ---- save (create / edit diff) ----
  const saveCollection = async () => {
    const trimmed = name.trim();
    const categoryTrimmed = category.trim();
    const displayNameTrimmed = displayName.trim();
    if (!trimmed) {
      setNameError(true);
      return;
    }
    if (!categoryTrimmed) {
      setCategoryError(true);
      return;
    }
    if (!displayNameTrimmed) {
      setDisplayNameError(true);
      return;
    }
    if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(trimmed)) {
      toast(t("Name must start with a letter/underscore and contain only letters, numbers, underscores"), "error");
      return;
    }
    if (collections.some((c) => c.name === trimmed && c.id !== editingId)) {
      toast(t('A collection named "{name}" already exists', { name: trimmed }), "error");
      return;
    }
    const fields = modalFields.filter((f) => f.name.trim());
    const names = fields.map((f) => f.name.trim());
    if (new Set(names).size !== names.length) {
      toast(t("Field names must be unique"), "error");
      return;
    }
    if (names.some((n) => SYSTEM_FIELDS.some((s) => s.name === n))) {
      toast(t('"{name}" is a reserved system field name', { name: names.find((n) => SYSTEM_FIELDS.some((s) => s.name === n)) }), "error");
      return;
    }
    for (const f of fields) {
      if (f.type === "REFERENCE" && !f.refCollection) {
        toast(t('Reference field "{name}" requires a target collection', { name: f.name }), "error");
        return;
      }
      if (f.type === "COMPUTED" && !(f.expression || "").trim()) {
        toast(t('Computed field "{name}" requires an expression', { name: f.name }), "error");
        return;
      }
    }
    try {
      if (modalMode === "edit" && editingId) {
        const oldFields = selected?.fields ?? [];
        const oldNames = oldFields.map((f) => f.name);
        const newNames = names;
        // renames / type changes are not supported by the backend — block them
        const changedType = fields.find((f) => {
          const old = oldFields.find((o) => o.name === f.name.trim());
          return old && toLower(f.type) !== (old.type || old.field_type);
        });
        if (changedType) {
          toast(t("Changing a field type is not supported — delete and re-add the field."), "error");
          return;
        }
        await apiPost(`/api/v1/collections/${editingId}/update`, {
          name: trimmed,
          category: categoryTrimmed,
          display_name: displayNameTrimmed,
          data_source: dataSource,
          description: selected?.description || undefined,
          is_public: selected?.is_public,
        });
        // diff: removed, added, toggled
        const removed = oldNames.filter((n) => !newNames.includes(n));
        for (const n of removed) {
          await apiPost(`/api/v1/collections/${editingId}/fields/remove`, { field_name: n });
        }
        const added = fields.filter((f) => !oldNames.includes(f.name.trim()));
        if (added.length) {
          await apiPost(`/api/v1/collections/${editingId}/fields/add`, {
            fields: added.map((f) => ({
              name: f.name.trim(),
              type: toLower(f.type),
              label: f.label?.trim() || undefined,
              tips: f.tips?.trim() || undefined,
              required: f.required,
              unique: f.unique,
              default: f.defaultValue || undefined,
              options: {
                ...(f.type === "VARCHAR" ? { max_length: f.maxLength ? Number(f.maxLength) : undefined, pattern: f.pattern?.trim() || undefined } : {}),
                ...(f.type === "REFERENCE" ? { collection: f.refCollection, on_delete: f.onDelete, relation: f.relation || undefined, link_table: f.relation === "many_to_many" ? f.linkTable || "reference_link" : undefined } : {}),
                ...(f.type === "COMPUTED" ? { expression: f.expression, return_type: f.returnType } : {}),
                ...(f.encrypted ? { encrypted: true } : {}),
        composite_unique: f.compositeUnique ? f.compositeUnique.split(",").map((s) => s.trim()).filter(Boolean) : undefined,
              },
            })),
          });
        }
        for (const f of fields) {
          const old = oldFields.find((o) => o.name === f.name.trim());
          const oldSds = (old?.options as { support_default_search?: boolean } | undefined)?.support_default_search === true;
          const oldEnc = (old?.options as { encrypted?: boolean } | undefined)?.encrypted === true;
          const oldRef = (old?.options as { collection?: string; relation?: string; on_delete?: string; link_table?: string } | undefined) || {};
    const oldCmp = Array.isArray((old?.options as { composite_unique?: unknown } | undefined)?.composite_unique) ? String((old?.options as { composite_unique?: string[] } | undefined)!.composite_unique!.join(", ")) : "";
    const optsChanged = (oldRef.collection || "") !== (f.refCollection || "") || (oldRef.relation || "") !== (f.relation || "") || (oldRef.on_delete || "RESTRICT") !== (f.onDelete || "RESTRICT") || (oldRef.link_table || "reference_link") !== (f.linkTable || "reference_link") || oldCmp !== (f.compositeUnique || "");
    if (old && (old.required !== f.required || old.unique !== f.unique || oldSds !== !!f.supportDefaultSearch || oldEnc !== !!f.encrypted || (old.label ?? "") !== (f.label ?? "") || (old.tips ?? "") !== (f.tips ?? "") || optsChanged)) {
            await apiPost(`/api/v1/collections/${editingId}/fields/update`, {
              field_name: f.name.trim(),
              required: f.required,
              unique: f.unique,
              support_default_search: f.supportDefaultSearch ?? undefined,
              encrypted: f.encrypted || undefined,
              label: f.label?.trim() || undefined,
              tips: f.tips?.trim() || undefined,
        options: optsChanged
          ? {
              ...(f.type === "REFERENCE"
                ? {
                    collection: f.refCollection,
                    on_delete: f.onDelete || "RESTRICT",
                    relation: f.relation || undefined,
                    link_table: f.relation === "many_to_many" ? f.linkTable || "reference_link" : undefined,
                    composite_unique: f.compositeUnique ? f.compositeUnique.split(",").map((s) => s.trim()).filter(Boolean) : undefined,
                  }
                : {}),
            }
          : undefined});
          }
        }
        toast(t('Collection "{name}" updated', { name: trimmed }));
      } else {
        await apiPost("/api/v1/collections/create", {
          name: trimmed,
          category: categoryTrimmed,
          display_name: displayNameTrimmed,
          data_source: dataSource,
          is_public: false,
          fields: fields.map((f) => ({
            name: f.name.trim(),
            type: toLower(f.type),
            label: f.label?.trim() || undefined,
            tips: f.tips?.trim() || undefined,
            required: f.required,
            unique: f.unique,
            default: f.defaultValue || undefined,
            options: {
              ...(f.type === "VARCHAR" ? { max_length: f.maxLength ? Number(f.maxLength) : undefined, pattern: f.pattern?.trim() || undefined } : {}),
              ...(f.type === "REFERENCE" ? { collection: f.refCollection, on_delete: f.onDelete, relation: f.relation || undefined, link_table: f.relation === "many_to_many" ? f.linkTable || "reference_link" : undefined } : {}),
              ...(f.type === "COMPUTED" ? { expression: f.expression, return_type: f.returnType } : {}),
            },
          })),
        });
        toast(t('Collection "{name}" created', { name: trimmed }));
      }
      setModalOpen(false);
      await loadCollections();
    } catch (err) {
      setError((err as Error).message);
      toast((err as Error).message, "error");
    }
  };

  const deleteCollection = async (c: Collection) => {
    if (!(await confirmDialog(t("Delete collection \"{name}\"?", { name: c.name })))) return;
    try {
      await apiPost("/api/v1/collections/delete", { collection_id: c.id });
      if (selectedId === c.id) setSelectedId(null);
      await loadCollections();
      toast(t('Collection "{name}" deleted', { name: c.name }), "info");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  // ---- import / export JSON ----
  const exportJSON = () => {
    const payload = { version: 1, collections };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "collections.json";
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJSON = async (file: File) => {
    try {
      const data = JSON.parse(await file.text());
      const list: Collection[] = Array.isArray(data) ? data : data.collections ?? [];
      for (const c of list) {
        await apiPost("/api/v1/collections/create", {
          name: c.name,
          description: c.description || undefined,
          is_public: c.is_public ?? false,
          fields: (c.fields ?? []).map((f: Record<string, unknown>) => ({
            name: f.name,
            type: toLower(String(f.type ?? "TEXT")),
            required: !!f.required,
            unique: !!f.unique,
            default: f.defaultValue || f.default || undefined,
            options: typeof f.options === "object" && f.options ? f.options : undefined,
          })),
        });
      }
      await loadCollections();
      toast(t("Imported {n} collection(s)", { n: list.length }));
    } catch (err) {
      toast(t("Import failed: {msg}", { msg: (err as Error).message }), "error");
    }
  };

  // ---- render pieces ----
  const systemTable = () => (
    <div className="overflow-x-auto mt-4">
      <table className="table">
        <thead>
          <tr className="border-b border-base-300">
            <th className="text-sm font-bold">{t("Name")}</th>
            <th className="text-sm font-bold">{t("Type")}</th>
            <th className="text-sm font-bold">{t("Notes")}</th>
          </tr>
        </thead>
        <tbody>
          {SYSTEM_FIELDS.map((f) => (
            <tr key={f.name} className="border-b border-base-200 last:border-0">
              <td className="py-3.5">
                {lockSvg}
                <span className="font-mono text-sm">{f.name}</span>
              </td>
              <td className="py-3.5">
                <span className="font-mono text-sm text-base-content/70">{f.type}</span>
              </td>
              <td className="py-3.5 text-sm text-base-content/70">{f.notes}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  const fieldsHeader = () => (
    <div className="flex items-center gap-2 px-3 pb-1.5 border-b border-base-200 mb-1">
      <div className="w-4 shrink-0" />
      <div className="w-7 shrink-0" />
      {["Name", "Type", "Default", "Required", "Unique", "Index", "PII", "Encrypted", "Default search"].map((h, i) => (
        <div
          key={h}
          className={`text-xs font-semibold text-base-content/50 whitespace-nowrap shrink-0 ${
            i < 3 ? (i === 0 ? "w-48" : "w-36") : "w-14 text-center"
          }`}
        >
          {t(h)}
        </div>
      ))}
      <div className="flex-1" />
      <div className="w-16 shrink-0" />
    </div>
  );

  const fieldRow = (f: Field, i: number) => {
    const isRef = f.type === "REFERENCE";
    const isComp = f.type === "COMPUTED";
    const open = expandedIds.has(f._id!);
    const typeSel = (
      <div className="w-36 shrink-0">
 <select aria-label={t("Type")} 
          className="select select-bordered select-sm rounded-xl w-full"
          value={f.type}
          onChange={(e) => changeFieldType(f._id!, e.target.value)}
        >
          {UPPER_TYPES.map((tp) => (
            <option key={tp} value={tp}>
              {TYPE_LABELS[tp]}
            </option>
          ))}
        </select>
      </div>
    );
    return (
      <div key={f._id} className="flex flex-col">
        <div
          className={`field-card flex items-center gap-2 px-3 py-2 rounded-xl border transition-colors ${
            open ? "border-primary/40 bg-primary/5" : "border-base-200 hover:border-base-300"
          } ${dragIndex === i ? "opacity-40" : ""} ${
            dragOver?.id === f._id && dragOver.before ? "ring-2 ring-primary" : ""
          } ${dragOver?.id === f._id && !dragOver.before ? "border-2 border-primary" : ""}`}
          draggable
          onDragStart={() => setDragIndex(i)}
          onDragEnd={() => {
            setDragIndex(null);
            setDragOver(null);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            const rect = e.currentTarget.getBoundingClientRect();
            const before = e.clientY - rect.top < rect.height / 2;
            setDragOver({ id: f._id!, before });
          }}
          onDragLeave={() => setDragOver((d) => (d?.id === f._id! ? null : d))}
          onDrop={() => {
            if (dragIndex !== null && dragIndex !== i) moveField(dragIndex, i);
            setDragIndex(null);
            setDragOver(null);
          }}
        >
          <div className="w-4 shrink-0">{gripSvg}</div>
          <div className="flex flex-col -space-y-1 w-7 shrink-0">
            <button
              type="button"
              className={`btn btn-ghost btn-xs btn-square ${i === 0 ? "invisible" : ""}`}
              title={t("Move up")}
              onClick={() => moveField(i, i - 1)}
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth="2.5" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 19.5v-15m0 0-6.75 6.75M12 4.5l6.75 6.75" />
              </svg>
            </button>
            <button
              type="button"
              className={`btn btn-ghost btn-xs btn-square ${i === modalFields.length - 1 ? "invisible" : ""}`}
              title={t("Move down")}
              onClick={() => moveField(i, i + 1)}
            >
              <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth="2.5" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m0 0 6.75-6.75M12 19.5l-6.75-6.75" />
              </svg>
            </button>
          </div>
          <div className="w-48 shrink-0">
            <input
              className="input input-bordered input-sm rounded-xl w-full font-mono"
              placeholder="field_name"
              value={f.name}
              onChange={(e) => updateField(f._id!, { name: e.target.value })}
            />
          </div>
          {typeSel}
          <div className="w-36 shrink-0">
            <input
              className={`input input-bordered input-sm rounded-xl w-full ${isRef || isComp ? "opacity-40 pointer-events-none bg-base-100" : ""}`}
              placeholder={isRef ? "—" : isComp ? "computed" : ""} aria-label={isRef ? "—" : isComp ? "computed" : ""}
              disabled={isRef || isComp}
              value={isRef || isComp ? "" : (f.defaultValue ?? "")}
              onChange={(e) => updateField(f._id!, { defaultValue: e.target.value })}
            />
          </div>
          <div className="w-14 shrink-0 flex justify-center">
            <input type="checkbox" className="checkbox checkbox-sm" checked={f.required} onChange={(e) => updateField(f._id!, { required: e.target.checked })} />
          </div>
          <div className="w-14 shrink-0 flex justify-center">
            <input
              type="checkbox"
              className={`checkbox checkbox-sm ${f.encrypted ? "opacity-40" : ""}`}
              disabled={!!f.encrypted}
              title={f.encrypted ? t("Not available for encrypted fields") : t("Unique")}
              checked={!!f.unique && !f.encrypted}
              onChange={(e) => updateField(f._id!, { unique: e.target.checked })}
            />
          </div>
          <div className="w-14 shrink-0 flex justify-center">
            <input
              type="checkbox"
              className={`checkbox checkbox-sm ${f.encrypted ? "opacity-40" : ""}`}
              disabled={!!f.encrypted}
              title={f.encrypted ? t("Not available for encrypted fields") : t("Indexed")}
              checked={!!f.indexed && !f.encrypted}
              onChange={(e) => updateField(f._id!, { indexed: e.target.checked })}
            />
          </div>
          <div className="w-14 shrink-0 flex justify-center">
            <input type="checkbox" className="checkbox checkbox-sm checkbox-warning" checked={!!f.pii} onChange={(e) => updateField(f._id!, { pii: e.target.checked })} />
          </div>
          <div className="w-14 shrink-0 flex justify-center">
            <input
              type="checkbox"
              className={`checkbox checkbox-sm checkbox-info ${isRef || isComp || !!f.supportDefaultSearch ? "opacity-40" : ""}`}
              disabled={isRef || isComp || !!f.supportDefaultSearch}
              title={f.supportDefaultSearch ? t("Not available when default search is set") : t("Encrypted")}
              checked={!!f.encrypted}
              onChange={(e) => updateField(f._id!, { encrypted: e.target.checked })}
            />
          </div>
          <div className="w-14 shrink-0 flex justify-center">
            <input
              type="checkbox"
              className={`checkbox checkbox-sm checkbox-secondary ${!SEARCHABLE_TYPES.has(f.type) || !!f.encrypted ? "opacity-40" : ""}`}
              disabled={!SEARCHABLE_TYPES.has(f.type) || !!f.encrypted}
              title={f.encrypted ? t("Not available for encrypted fields") : SEARCHABLE_TYPES.has(f.type) ? t("Default search field") : t("Only text-like fields can be searched")}
              checked={!!f.supportDefaultSearch}
              onChange={(e) => updateField(f._id!, { supportDefaultSearch: e.target.checked })}
            />
          </div>
          <div className="flex-1" />
          <div className="flex gap-1 w-16 shrink-0 justify-end pr-1.5">
            <button
              type="button"
              className="btn btn-ghost btn-xs btn-square"
              title={t("More options")}
              onClick={() => toggleExpanded(f._id!)}
            >
              <svg xmlns="http://www.w3.org/2000/svg" className={`w-4 h-4 transition-transform ${open ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
              </svg>
            </button>
            <button type="button" className="btn btn-ghost btn-xs btn-square text-error" onClick={() => removeFieldRow(f._id!)}>
              {trashSvg}
            </button>
          </div>
        </div>
        {open ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-4 px-4 pb-1 pt-2 ml-9">
            <div>
              <label className="text-sm font-medium">
                {t("Label")} <span className="text-base-content/40 font-normal">({t("optional")})</span>
              </label>
              <input
                type="text"
                placeholder={f.name || "field_name"} aria-label={f.name || "field_name"}
                className="input input-bordered input-sm rounded-xl w-full mt-2"
                value={f.label ?? ""}
                onChange={(e) => updateField(f._id!, { label: e.target.value })}
              />
              <p className="text-xs text-base-content/50 mt-1.5">{t("Shown in record forms, table headers and search. Falls back to the field name in camelCase.")}</p>
            </div>
            <div>
              <label className="text-sm font-medium">
                {t("Tips")} <span className="text-base-content/40 font-normal">({t("optional")})</span>
              </label>
              <input
                type="text"
                placeholder={t("e.g. Enter a unique identifier")} aria-label={t("e.g. Enter a unique identifier")}
                className="input input-bordered input-sm rounded-xl w-full mt-2"
                value={f.tips ?? ""}
                onChange={(e) => updateField(f._id!, { tips: e.target.value })}
              />
              <p className="text-xs text-base-content/50 mt-1.5">{t("Shown as a tooltip next to the label when adding a record.")}</p>
            </div>
          </div>
        ) : null}
        {open && f.type === "VARCHAR" ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-4 px-4 pb-1 pt-2 ml-9">
            <div>
              <label className="text-sm font-medium">
                {t("Max length")} <span className="text-base-content/40 font-normal">({t("optional, default 255")})</span>
              </label>
              <input
                type="number"
                min={1}
                max={65535}
                placeholder="255"
                className="input input-bordered input-sm rounded-xl w-full mt-2 font-mono"
                value={f.maxLength ?? ""}
                onChange={(e) => updateField(f._id!, { maxLength: e.target.value })}
              />
            </div>
            <div>
              <label className="text-sm font-medium">
                {t("Pattern")} <span className="text-base-content/40 font-normal">({t("optional regex")})</span>
              </label>
              <input
                type="text"
                placeholder='^[A-Z]{3}\d{2}$'
                className="input input-bordered input-sm rounded-xl w-full mt-2 font-mono"
                value={f.pattern ?? ""}
                onChange={(e) => updateField(f._id!, { pattern: e.target.value })}
              />
              <p className="text-xs text-base-content/50 mt-1.5">{t("Full-match regex enforced in record forms and the API.")}</p>
            </div>
          </div>
        ) : null}
        {open ? (
          <div className="px-4 pb-1 pt-1 ml-9">
            <label className="text-sm font-medium">
              {t("Composite Unique")}{" "}
              <span className="text-base-content/40 font-normal">({t("field names, comma separated")})</span>
            </label>
            <input
              type="text"
              placeholder="field_a, field_b"
              className="input input-bordered input-sm rounded-xl w-full mt-2 font-mono"
              value={f.compositeUnique ?? ""}
              onChange={(e) => updateField(f._id!, { compositeUnique: e.target.value })}
            />
          </div>
        ) : null}
        {isRef && open ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-4 px-4 pb-3 pt-2 ml-9">
            <div>
              <label className="text-sm font-medium">
                {t("Target Collection")} <span className="text-error">*</span>
              </label>
              <select aria-label={t("Target Collection")}
                className="select select-bordered select-sm rounded-xl w-full mt-2"
                value={f.refCollection ?? ""}
                onChange={(e) => updateField(f._id!, { refCollection: e.target.value })}
              >
                <option value="" disabled>
                  {t("Select collection")}
                </option>
                {collections.map((c) => (
                  <option key={c.id} value={c.name} selected={f.refCollection === c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-sm font-medium">{t("On Delete")}</label>
              <select aria-label={t("On Delete")}
                className="select select-bordered select-sm rounded-xl w-full mt-2"
                value={f.onDelete || "RESTRICT"}
                onChange={(e) => updateField(f._id!, { onDelete: e.target.value })}
              >
                {ON_DELETE_OPTIONS.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
                        </select>
          <div>
            <label className="text-sm font-medium">{t("Relation")}</label>
            <select aria-label={t("Relation")}
              className="select select-bordered select-sm rounded-xl w-full mt-2"
              value={f.relation || ""}
              onChange={(e) => updateField(f._id!, { relation: e.target.value })}
            >
              <option value="">{t("Single (one-to-one/many)")}</option>
              <option value="many_to_many">{t("Many-to-many")}</option>
            </select>
                    </div>
          {f.relation === "many_to_many" ? (
            <div>
              <label className="text-sm font-medium">{t("Link Table")}</label>
              <input
                type="text"
                className="input input-bordered input-sm rounded-xl w-full mt-2 font-mono"
                value={f.linkTable || "reference_link"}
                onChange={(e) => updateField(f._id!, { linkTable: e.target.value })}
              />
            </div>
          ) : null}
            </div>
          </div>
        ) : null}
        {isComp && open ? (
          <div className="px-4 pb-3 pt-2 ml-9">
            <div>
              <label className="text-sm font-medium">
                {t("Expression")} <span className="text-error">*</span>
              </label>
              <textarea
                rows={3}
                placeholder="concat(first_name, ' ', last_name)"
                className="textarea textarea-bordered textarea-sm rounded-xl w-full mt-2 font-mono text-sm"
                value={f.expression ?? ""}
                onChange={(e) => updateField(f._id!, { expression: e.target.value })}
              />
            </div>
            <div className="mt-4 max-w-xs">
              <label className="text-sm font-medium">
                {t("Return Type")} <span className="text-error">*</span>
              </label>
              <select aria-label={t("Return Type")}
                className="select select-bordered select-sm rounded-xl w-full mt-2"
                value={f.returnType ?? "TEXT"}
                onChange={(e) => updateField(f._id!, { returnType: e.target.value })}
              >
                {RETURN_TYPES.map((rt) => (
                  <option key={rt} value={rt}>
                    {TYPE_LABELS[rt]}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : null}
        {!isRef && !isComp && open ? (
          <div className="border-t border-base-200 px-6 py-5">
            {f.pii ? (
              <div className="max-w-md">
                <label className="text-sm font-medium">
                  {t("Mask Type")} <span className="text-error">*</span>
                </label>
                <select aria-label={t("Mask Type")}
                  className="select select-bordered select-sm rounded-xl w-full mt-2"
                  value={f.maskType ?? "full"}
                  onChange={(e) => updateField(f._id!, { maskType: e.target.value })}
                >
                  {MASK_TYPE_OPTIONS.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-base-content/50 mt-1.5">{t("PII fields are masked in API responses according to the selected mask type.")}</p>
              </div>
            ) : null}
            {f.encrypted ? (
              <div className={`mt-4 rounded-lg bg-info/10 border border-info/20 px-3 py-2 max-w-md ${f.pii ? "" : "mt-0"}`}>
                <p className="text-xs font-medium text-info">{t("Encrypted field (server-only)")}</p>
                <p className="text-xs text-base-content/60 mt-1 leading-relaxed">
                  {t("Values are encrypted at rest and returned as")}{" "}
                  <span className="font-mono">••••••••</span>{" "}
                  {t("in normal API responses.")} {t("Encrypted fields cannot be filtered, sorted, searched, indexed, or unique.")}{" "}
                  {t("Plaintext is only available via a service API key with the")}{" "}
                  <code className="font-mono bg-base-200 px-1 rounded">records:secrets:read</code>{" "}
                  {t("scope.")}
                </p>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <ConsoleShell active="/collections">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-132px)] overflow-hidden -mx-4 -mt-4 -mb-4">
        {/* sidebar */}
        <aside className={`${sidebarHidden ? "w-14" : "w-72"} shrink-0 border-r border-base-300 flex flex-col transition-all duration-200 bg-base-100 overflow-hidden`}>
          {sidebarHidden ? (
            <div className="flex flex-col items-center gap-1 py-2 border-b border-base-300">
              <button type="button" className="btn btn-ghost btn-sm btn-square" title={t("Expand sidebar")} onClick={() => setSidebarHidden(false)}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
                </svg>
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between px-4 h-14 border-b border-base-300">
              <span className="font-bold text-lg">{t("Collections")}</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-square"
                  title={t("Refresh")}
                  onClick={() => loadCollections()}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                  </svg>
                </button>
                <button type="button" className="btn btn-ghost btn-sm btn-square" title={t("Collapse sidebar")} onClick={() => setSidebarHidden(true)}>
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
                  </svg>
                </button>
              </div>
            </div>
          )}
          {sidebarHidden ? (
            <div className="flex flex-col items-center gap-1 py-2">
              <button type="button" className="btn btn-primary btn-sm btn-square" title={t("Create blank collection")} onClick={openCreate}>
                {plusSvg}
              </button>
            </div>
          ) : (
            <div className="px-4 pt-4 space-y-4">
              <label className="input input-bordered flex items-center gap-2 w-full rounded-xl bg-base-100 h-10">
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 opacity-50" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                </svg>
                <input data-lb-search type="text" className="grow bg-transparent outline-none" placeholder={t("Search collections...")} aria-label={t("Search collections...")} value={search} onChange={(e) => setSearch(e.target.value)} />
              </label>
              <button type="button" className="btn btn-primary w-full rounded-xl h-11" onClick={openCreate}>
                {plusSvg} {t("Create blank collection")}
              </button>
            </div>
          )}
          {sidebarHidden ? (
            <div className="flex-1 min-h-0 overflow-y-auto flex flex-col items-center gap-1 py-2">
              <button
                ref={colBtnRef}
                type="button"
                className={`btn btn-ghost btn-sm btn-square ${colMenuOpen ? "bg-base-200" : ""}`}
                title={t("Collections")}
                onClick={() => {
                  const r = colBtnRef.current?.getBoundingClientRect();
                  if (r) setColMenuPos({ x: r.right + 6, y: r.top });
                  setColMenuOpen((v) => !v);
                }}
              >
                {dbSvg("w-5 h-5 text-base-content/60")}
              </button>
            </div>
          ) : (
            <div className="flex-1 min-h-0 overflow-y-auto px-3 py-4 space-y-1">
              {filtered.length === 0 ? (
                <div className="flex flex-col items-center justify-center pt-16 text-center">
                  {dbSvg("w-14 h-14 text-base-300")}
                  <p className="mt-3 text-base-content/50">{collections.length ? t("No matches found") : t("No collections yet")}</p>
                </div>
              ) : (
                filtered.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedId(c.id)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${
                      c.id === selectedId ? "bg-neutral text-neutral-content" : "hover:bg-base-200"
                    }`}
                  >
                    {dbSvg(`w-5 h-5 ${c.id === selectedId ? "text-neutral-content/80" : "text-base-content/50"}`)}
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium truncate">{c.display_name || c.name}</span>
                      <span className={`block text-xs ${c.id === selectedId ? "text-neutral-content/60" : "text-base-content/50"}`}>
                        {c.name} · {c.fields?.length ?? 0} {t("field(s)")}
                      </span>
                    </span>
                  </button>
                ))
              )}
            </div>
          )}
        </aside>
        {colMenuOpen && colMenuPos ? (
          <>
            <div className="fixed inset-0 z-40" onClick={() => setColMenuOpen(false)} />
            <div className="fixed z-50 w-56 bg-base-100 border border-base-300 rounded-xl shadow-xl p-1.5 max-h-80 overflow-y-auto" style={{ left: colMenuPos.x, top: colMenuPos.y }}>
              {filtered.length === 0 ? (
                <p className="px-3 py-2 text-sm text-base-content/50">{collections.length ? t("No matches found") : t("No collections yet")}</p>
              ) : (
                filtered.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(c.id);
                      setColMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left transition-colors ${
                      c.id === selectedId ? "bg-neutral text-neutral-content" : "hover:bg-base-200"
                    }`}
                  >
                    {dbSvg(`w-4 h-4 ${c.id === selectedId ? "text-neutral-content/80" : "text-base-content/50"}`)}
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium truncate">{c.display_name || c.name}</span>
                    </span>
                    {c.id === selectedId ? <span className="text-xs opacity-60">✓</span> : null}
                  </button>
                ))
              )}
            </div>
          </>
        ) : null}



        {/* main */}
        <main className="flex-1 flex flex-col min-w-0 relative">
          <div className="flex items-center justify-end gap-3 h-14 px-6 border-b border-base-300">
            <button type="button" className="btn btn-outline rounded-xl btn-sm" onClick={exportJSON}>
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5" />
              </svg>
              {t("Export JSON")}
            </button>
            <button type="button" className="btn btn-outline rounded-xl btn-sm" onClick={() => fileRef.current?.click()}>
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 8.25H7.5a2.25 2.25 0 0 0-2.25 2.25v9a2.25 2.25 0 0 0 2.25 2.25h9a2.25 2.25 0 0 0 2.25-2.25v-9a2.25 2.25 0 0 0-2.25-2.25H15m0-3-3-3m0 0-3 3m3-3V15" />
              </svg>
              {t("Import JSON")}
            </button>
            <input ref={fileRef} type="file" accept=".json,application/json" style={{ display: "none" }} onChange={(e) => e.target.files?.[0] && importJSON(e.target.files[0])} />
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
            {!selected ? (
              <div className="flex flex-col items-center justify-center h-full text-center">
                {dbSvg("w-16 h-16 text-base-300")}
                <h2 className="mt-4 text-xl font-bold">{t("No collection selected")}</h2>
                <p className="mt-1 text-base-content/50">{t("Select a collection from the sidebar or create a new one.")}</p>
                <div className="flex items-center gap-3 mt-6">
                  <button type="button" className="btn btn-primary rounded-xl" onClick={openCreate}>
                    {plusSvg} {t("Create blank collection")}
                  </button>
                  <button type="button" className="btn btn-outline rounded-xl" onClick={() => fileRef.current?.click()}>
                    {t("Import from JSON")}
                  </button>
                </div>
              </div>
            ) : (
              <div className="mx-auto px-10 py-10 space-y-8">
                {/* header */}
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-3">
                      <h1 className="text-3xl font-bold font-mono">{selected.name}</h1>
                      <span className="badge badge-neutral badge-outline rounded-full">Global · multi-tenant</span>
                    </div>
                    <p className="text-base-content/60 mt-2">
                      {t("Rows are isolated by")}{" "}
                      <code className="font-mono text-sm bg-base-200 px-1.5 py-0.5 rounded">account_id</code>. {t("Created")} {String(selected.created_at ?? "").slice(0, 10)}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" className="btn btn-outline rounded-xl" onClick={() => openEdit(selected.id)}>
                      {editSvg} {t("Edit schema")}
                    </button>
                    <button type="button" className="btn btn-outline btn-error rounded-xl" onClick={() => deleteCollection(selected)}>
                      {trashSvg} {t("Delete")}
                    </button>
                  </div>
                </div>

                {/* system fields */}
                <section className="border border-dashed border-base-300 rounded-2xl p-6">
                  <div className="flex items-center gap-2.5">
                    <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5 text-base-content/70" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor">
                      <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                      <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                    </svg>
                    <span className="font-bold text-lg">{t("System fields")}</span>
                  </div>
                  <div className="overflow-x-auto mt-4">
                    <table className="table">
                      <thead>
                        <tr className="border-b border-base-300">
                          <th className="text-sm font-bold">{t("Name")}</th>
                          <th className="text-sm font-bold">{t("Type")}</th>
                          <th className="text-sm font-bold">{t("Notes")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {SYSTEM_FIELDS.map((f) => (
                          <tr key={f.name} className="border-b border-base-200 last:border-0">
                            <td className="py-3">
                              {lockSvg}
                              <span className="font-mono text-sm">{f.name}</span>
                            </td>
                            <td className="py-3">
                              <span className="font-mono text-sm text-base-content/70">{f.type}</span>
                            </td>
                            <td className="py-3 text-sm text-base-content/70">{f.notes}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* columns */}
                <section>
                  <h4 className="font-bold text-lg">
                    {t("Columns")} <span className="text-base-content/50 font-normal text-sm">({selected.fields?.length ?? 0})</span>
                  </h4>
                  {(selected.fields ?? []).length === 0 ? (
                    <div className="mt-4 border border-dashed border-base-300 rounded-2xl h-36 flex items-center justify-center">
                      <p className="text-base-content/50">{t("No user-defined columns. Click \"Edit schema\" to add fields.")}</p>
                    </div>
                  ) : (
                    <div className="overflow-x-auto mt-4 border border-base-300 rounded-2xl">
                      <table className="table">
                        <thead>
                          <tr className="border-b border-base-300 bg-base-100">
                            <th className="text-sm font-bold">{t("Name")}</th>
                            <th className="text-sm font-bold">{t("Type")}</th>
                            <th className="text-sm font-bold">{t("Constraints")}</th>
                            <th className="text-sm font-bold text-right">{t("Actions")}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(selected.fields ?? []).map((f) => (
                            <tr key={f.name} className="border-b border-base-200 last:border-0">
                              <td className="py-3">
                                <span className="font-mono text-sm">{f.name}</span>
                              </td>
                              <td className="py-3">
                                <span className="font-mono text-sm text-base-content/70">{toUpper(f.type || f.field_type)}</span>
                              </td>
                              <td className="py-3 text-sm text-base-content/70">
                                {[f.required ? "Required" : "", f.unique ? "Unique" : ""].filter(Boolean).join(" · ") || "—"}
                              </td>
                              <td className="py-3 text-right">
                                <button type="button" className="btn btn-ghost btn-xs" onClick={() => openEdit(selected.id)}>
                                  {t("Edit")}
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>
        </main>
      </div>

      {/* create/edit modal */}
      <dialog className="modal" open={modalOpen}>
        <div className="modal-box max-w-7xl w-11/12 p-0 rounded-2xl">
          <div className="flex items-start justify-between px-8 pt-7 pb-5 border-b border-base-300">
            <div className="w-full pr-6">
              <h3 className="text-xl font-bold">{modalMode === "edit" ? `${t("Edit schema")} — ${name}` : t("Create collection")}</h3>
              <p className="text-sm text-base-content/60 mt-1">{t("Define the schema for a global, multi-tenant table.")}</p>
              <div className="mt-4 grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="text-sm font-medium">
                    {t("Collection name")} <span className="text-error">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. posts"
                    className={`input input-bordered w-full rounded-xl mt-1.5 font-mono ${nameError ? "input-error" : ""}`}
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      setNameError(false);
                    }}
                  />
                  {nameError ? <p className="text-error text-xs mt-1.5">{t("Collection name is required.")}</p> : null}
                </div>
                <div>
                  <label className="text-sm font-medium">
                    {t("Category")} <span className="text-error">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder={t("e.g. Content")} aria-label={t("e.g. Content")}
                    className={`input input-bordered w-full rounded-xl mt-1.5 ${categoryError ? "input-error" : ""}`}
                    value={category}
                    onChange={(e) => {
                      setCategory(e.target.value);
                      setCategoryError(false);
                    }}
                  />
                  {categoryError ? <p className="text-error text-xs mt-1.5">{t("Category is required.")}</p> : null}
                </div>
                <div>
                  <label className="text-sm font-medium">
                    {t("Display name")} <span className="text-error">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder={t("e.g. Blog Posts")} aria-label={t("e.g. Blog Posts")}
                    className={`input input-bordered w-full rounded-xl mt-1.5 ${displayNameError ? "input-error" : ""}`}
                    value={displayName}
                    onChange={(e) => {
                      setDisplayName(e.target.value);
                      setDisplayNameError(false);
                    }}
                  />
                  {displayNameError ? <p className="text-error text-xs mt-1.5">{t("Display name is required.")}</p> : null}
                </div>
                <div>
                  <label className="text-sm font-medium">
                    {t("Data source")}
                  </label>
                  <select aria-label={t("Data source")}
                    className="select select-bordered w-full rounded-xl mt-1.5"
                    value={dataSource}
                    onChange={(e) => setDataSource(e.target.value as "user" | "system")}
                  >
                    <option value="user">{t("User")}</option>
                    <option value="system">{t("System")}</option>
                  </select>
                  <p className="text-xs text-base-content/50 mt-1.5">{t("System collections are managed by the platform.")}</p>
                </div>
              </div>
            </div>
            <button type="button" className="btn btn-ghost btn-sm btn-square" onClick={() => setModalOpen(false)}>
              <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
              </svg>
            </button>
          </div>

          <div className="px-8 py-6 max-h-[63vh] overflow-y-auto space-y-8">
            <section>
              <div className="flex items-end justify-between">
                <div>
                  <h4 className="font-bold text-lg">{t("Columns")}</h4>
                  <p className="text-sm text-base-content/60 mt-1">{t("User-defined fields. Expand a row for reference, computed, or PII options.")}</p>
                </div>
                <button type="button" className="btn btn-outline rounded-xl" onClick={addFieldRow}>
                  {plusSvg} {t("Add Field")}
                </button>
              </div>
              <div className="mt-5">
                {modalFields.length === 0 ? (
                  <div className="border border-dashed border-base-300 rounded-2xl h-44 flex items-center justify-center">
                    <p className="text-base-content/50 text-lg">{t("No fields yet. Click \"Add Field\" to get started.")}</p>
                  </div>
                ) : (
                  <>
                    {fieldsHeader()}
                    <div className="space-y-2">{modalFields.map((f, i) => fieldRow(f, i))}</div>
                  </>
                )}
              </div>
            </section>

            <section className="border border-dashed border-base-300 rounded-2xl">
              <button
                type="button"
                className="w-full flex items-center gap-2.5 p-6 text-left cursor-pointer"
                onClick={() => setSysOpen((v) => !v)}
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="w-5 h-5 text-base-content/70" fill="none" viewBox="0 0 24 24" strokeWidth="1.8" stroke="currentColor">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                </svg>
                <span className="font-bold text-lg">{t("System fields")}</span>
                <span className="text-sm text-base-content/60">{t("Always applied by the platform. Not editable and not part of your schema payload.")}</span>
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  className={`w-4 h-4 ml-auto text-base-content/50 transition-transform ${sysOpen ? "rotate-180" : ""}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth="2"
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
                </svg>
              </button>
              {sysOpen ? (
                <div className="overflow-x-auto px-6 pb-6">
                  <table className="table">
                    <thead>
                      <tr className="border-b border-base-300">
                        <th className="text-sm font-bold">{t("Name")}</th>
                        <th className="text-sm font-bold">{t("Type")}</th>
                        <th className="text-sm font-bold">{t("Notes")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {SYSTEM_FIELDS.map((f) => (
                        <tr key={f.name} className="border-b border-base-200 last:border-0">
                          <td className="py-3.5">
                            {lockSvg}
                            <span className="font-mono text-sm">{f.name}</span>
                          </td>
                          <td className="py-3.5">
                            <span className="font-mono text-sm text-base-content/70">{f.type}</span>
                          </td>
                          <td className="py-3.5 text-sm text-base-content/70">{f.notes}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </section>
          </div>

          <div className="flex items-center justify-end gap-3 px-8 py-5 border-t border-base-300">
            <button type="button" className="btn btn-outline rounded-xl" onClick={() => setModalOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-primary rounded-xl px-6" onClick={saveCollection}>
              {modalMode === "edit" ? t("Save changes") : t("Create collection")}
            </button>
          </div>
        </div>
      </dialog>

      {/* toast */}
      <div className="toast toast-top toast-end z-[95]">
        {toasts.map((toastItem) => (
          <div key={toastItem.id} className={`alert alert-${toastItem.type} shadow-lg rounded-xl py-2 anim-fade-in`}>
            <span>{toastItem.msg}</span>
          </div>
        ))}
      </div>
    </ConsoleShell>
  );
}
