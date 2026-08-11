// @ts-nocheck
// Collections: two-pane manager (sidebar list + detail) with full CRUD —
// collection create/edit/delete, field add/remove/toggle, record
// list/create/update/delete + cursor pagination (collection.html clone).
import { useEffect, useRef, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Collection = {
  id: string;
  name: string;
  physical_table: string;
  description: string | null;
  is_public: boolean;
  created_at: string;
  fields?: Field[];
};

type Field = {
  id?: string;
  name: string;
  field_type: string;
  required: boolean;
  unique: boolean;
};

type RecordRow = Record<string, unknown> & { id: string };

const FIELD_TYPES = [
  "text",
  "number",
  "boolean",
  "datetime",
  "date",
  "email",
  "url",
  "json",
  "jsonb",
  "reference",
  "file",
  "inet",
  "cidr",
  "macaddr",
  "uuid",
  "money",
  "interval",
];

const SYSTEM_FIELDS = ["id", "account_id", "created_by", "created_at", "updated_at", "updated_by"];

const fmt = (v: unknown): string => {
  if (v === null || v === undefined) return "—";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
};

export default function CollectionsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [collections, setCollections] = useState<Collection[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Field[]>([]);
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [cursorStack, setCursorStack] = useState<string[]>([]);
  const [loadingRecs, setLoadingRecs] = useState(false);
  // create/edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [isPublic, setIsPublic] = useState(false);
  const [newFields, setNewFields] = useState<Array<{ name: string; type: string; required: boolean; unique: boolean }>>([
    { name: "", type: "text", required: false, unique: false },
  ]);
  // add-field row
  const [addField, setAddField] = useState({ name: "", type: "text", required: false, unique: false });
  // record form
  const [recForm, setRecForm] = useState<Record<string, string>>({});
  const [editingRec, setEditingRec] = useState<string | null>(null);
  const [recFormError, setRecFormError] = useState("");
  const listLoading = useRef(false);

  const loadCollections = async (keepSelection = true) => {
    try {
      const r = await apiPost<{ collections: Collection[] }>("/api/v1/collections/list", {});
      setCollections(r.collections);
      if (!keepSelection || !r.collections.some((c) => c.id === selectedId)) {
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

  const loadFields = async (collectionId: string) => {
    // Always fetch the latest field list from the API — reading from the
    // `collections` state here races with async setCollections updates.
    try {
      const r = await apiPost<{ collections: Collection[] }>("/api/v1/collections/list", {});
      const col = r.collections.find((c) => c.id === collectionId);
      setFields(col?.fields ?? []);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const loadRecords = async (collectionId: string, cursor?: string | null, back = false) => {
    setLoadingRecs(true);
    try {
      const r = await apiPost<{ records: RecordRow[]; next_cursor: string | null }>(
        `/api/v1/collections/${collectionId}/records/list`,
        { limit: 50, cursor: cursor ?? undefined }
      );
      setRecords(r.records);
      setNextCursor(r.next_cursor);
      if (back) {
        setCursorStack((s) => s.slice(0, -1));
      } else if (cursor) {
        setCursorStack((s) => [...s, cursor]);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoadingRecs(false);
    }
  };

  const selectCollection = async (id: string) => {
    setSelectedId(id);
    setError("");
    await loadFields(id);
    setCursorStack([]);
    await loadRecords(id, null);
  };

  // ---- collection CRUD ----
  const openCreate = () => {
    setEditId(null);
    setName("");
    setDescription("");
    setIsPublic(false);
    setNewFields([{ name: "", type: "text", required: false, unique: false }]);
    setModalOpen(true);
  };

  const openEdit = () => {
    if (!selected) return;
    setEditId(selected.id);
    setName(selected.name);
    setDescription(selected.description ?? "");
    setIsPublic(selected.is_public);
    setNewFields(
      (selected.fields ?? []).map((f) => ({
        name: f.name,
        type: f.field_type,
        required: f.required,
        unique: f.unique,
      }))
    );
    setModalOpen(true);
  };

  const saveCollection = async () => {
    setError("");
    try {
      if (editId) {
        await apiPost(`/api/v1/collections/${editId}/update`, {
          name: name || undefined,
          description: description || undefined,
          is_public: isPublic,
        });
      } else {
        await apiPost("/api/v1/collections/create", {
          name,
          description: description || undefined,
          is_public: isPublic,
          fields: newFields.filter((f) => f.name.trim()).map((f) => ({ name: f.name.trim(), type: f.type, required: f.required, unique: f.unique })),
        });
      }
      setModalOpen(false);
      await loadCollections();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const deleteCollection = async (c: Collection) => {
    if (!window.confirm(`Delete collection "${c.name}"?`)) return;
    try {
      await apiPost("/api/v1/collections/delete", { collection_id: c.id });
      if (selectedId === c.id) setSelectedId(null);
      await loadCollections();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  // ---- field ops ----
  const addFieldToCollection = async () => {
    if (!selected || !addField.name.trim()) return;
    try {
      await apiPost(`/api/v1/collections/${selected.id}/fields/add`, {
        fields: [{ name: addField.name.trim(), type: addField.type, required: addField.required, unique: addField.unique }],
      });
      setAddField({ name: "", type: "text", required: false, unique: false });
      await loadCollections();
      await loadFields(selected.id);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const removeField = async (f: Field) => {
    if (!selected) return;
    if (!window.confirm(`Remove field "${f.name}"? Data in this column is dropped.`)) return;
    try {
      await apiPost(`/api/v1/collections/${selected.id}/fields/remove`, { field_name: f.name });
      await loadCollections();
      await loadFields(selected.id);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const toggleField = async (f: Field, key: "required" | "unique") => {
    if (!selected) return;
    try {
      await apiPost(`/api/v1/collections/${selected.id}/fields/update`, {
        field_name: f.name,
        [key]: !f[key],
      });
      await loadCollections();
      await loadFields(selected.id);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  // ---- record CRUD ----
  const resetRecForm = () => {
    setRecForm({});
    setEditingRec(null);
    setRecFormError("");
  };

  const startCreateRecord = () => {
    setEditingRec("");
    setRecForm({});
    setRecFormError("");
  };

  const startEditRecord = (r: RecordRow) => {
    setEditingRec(r.id);
    const form: Record<string, string> = {};
    for (const f of fields) {
      const v = r[f.name];
      form[f.name] = v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
    }
    setRecForm(form);
    setRecFormError("");
  };

  const saveRecord = async () => {
    if (!selected) return;
    setRecFormError("");
    try {
      const data: Record<string, unknown> = {};
      for (const f of fields) {
        const raw = recForm[f.name] ?? "";
        if (!raw) continue;
        if (f.field_type === "number" || f.field_type === "money" || f.field_type === "interval") data[f.name] = Number(raw);
        else if (f.field_type === "boolean") data[f.name] = raw === "true" || raw === "1";
        else if (f.field_type === "json" || f.field_type === "jsonb") {
          try {
            data[f.name] = JSON.parse(raw);
          } catch {
            setRecFormError(`${f.name}: invalid JSON`);
            return;
          }
        } else data[f.name] = raw;
      }
      if (editingRec) {
        await apiPost(`/api/v1/collections/${selected.id}/records/update`, { data: { ...data, id: editingRec } });
      } else {
        await apiPost(`/api/v1/collections/${selected.id}/records/create`, { data });
      }
      resetRecForm();
      await loadRecords(selected.id, null);
      setCursorStack([]);
    } catch (err) {
      setRecFormError((err as Error).message);
    }
  };

  const deleteRecord = async (r: RecordRow) => {
    if (!selected) return;
    if (!window.confirm("Delete this record?")) return;
    try {
      await apiPost(`/api/v1/collections/${selected.id}/records/delete`, { record_id: r.id });
      await loadRecords(selected.id, null);
      setCursorStack([]);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const filtered = collections.filter((c) => c.name.toLowerCase().includes(search.toLowerCase()));
  const visibleFields = fields.filter((f) => !SYSTEM_FIELDS.includes(f.name));

  const sidebarItem = (c: Collection) => (
    <div
      key={c.id}
      className={`group flex items-center justify-between rounded-lg px-3 py-2 cursor-pointer text-sm ${
        c.id === selectedId ? "bg-primary/10 text-primary font-medium" : "hover:bg-base-200"
      }`}
      onClick={() => selectCollection(c.id)}
    >
      <span className="truncate">{c.name}</span>
      <button
        type="button"
        className="opacity-0 group-hover:opacity-100 btn btn-ghost btn-xs btn-square text-error"
        title={t("Delete")}
        onClick={(e) => {
          e.stopPropagation();
          deleteCollection(c);
        }}
      >
        ✕
      </button>
    </div>
  );

  return (
    <ConsoleShell active="/collections">
      <h1>{t("Collections")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <div className="flex gap-4 items-start mt-4">
        {/* sidebar */}
        <div className="w-64 shrink-0 border border-base-300 rounded-2xl bg-base-100 p-3 flex flex-col gap-2">
          <div className="flex gap-2">
            <input
              className="input input-sm input-bordered flex-1"
              placeholder={t("Search…")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button type="button" className="btn btn-sm btn-primary" onClick={openCreate} title={t("New collection")}>
              +
            </button>
          </div>
          <div className="flex flex-col gap-1 max-h-[50vh] overflow-y-auto">
            {filtered.map(sidebarItem)}
            {filtered.length === 0 ? <p className="text-sm opacity-50 px-2 py-4">{t("No collections yet.")}</p> : null}
          </div>
        </div>

        {/* detail */}
        <div className="flex-1 min-w-0 flex flex-col gap-4">
          {!selected ? (
            <Card>
              <p className="muted">{t("Select a collection to manage fields and records.")}</p>
            </Card>
          ) : (
            <>
              {/* header */}
              <Card>
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-bold text-lg">{selected.name}</h3>
                      {selected.is_public ? <Badge kind="info">{t("public")}</Badge> : <Badge kind="ok">{t("private")}</Badge>}
                    </div>
                    <p className="muted text-sm mt-1">
                      {t("Table")}: <code>{selected.physical_table}</code>
                      {selected.description ? <> · {selected.description}</> : null}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" className="btn btn-sm btn-ghost" onClick={openEdit}>
                      {t("Edit")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => {
                        loadCollections();
                        loadFields(selected.id);
                        loadRecords(selected.id, null);
                      }}
                    >
                      {t("Refresh")}
                    </button>
                  </div>
                </div>
              </Card>

              {/* fields */}
              <Card title={t("{n} field(s)", { n: visibleFields.length })}>
                <table>
                  <thead>
                    <tr>
                      <th>{t("Name")}</th>
                      <th>{t("Type")}</th>
                      <th>{t("Required")}</th>
                      <th>{t("Unique")}</th>
                      <th>{t("Actions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleFields.map((f) => (
                      <tr key={f.name}>
                        <td>
                          <code>{f.name}</code>
                        </td>
                        <td className="muted">{f.field_type}</td>
                        <td>
                          <input type="checkbox" checked={f.required} onChange={() => toggleField(f, "required")} />
                        </td>
                        <td>
                          <input type="checkbox" checked={f.unique} onChange={() => toggleField(f, "unique")} />
                        </td>
                        <td>
                          <button type="button" className="btn btn-ghost btn-xs text-error" onClick={() => removeField(f)}>
                            {t("Delete")}
                          </button>
                        </td>
                      </tr>
                    ))}
                    {visibleFields.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="muted">
                          {t("No fields yet.")}
                        </td>
                      </tr>
                    ) : null}
                  </tbody>
                </table>
                <div className="form-row mt-3">
                  <input
                    className="input input-sm input-bordered flex-1"
                    placeholder={t("field_name")}
                    value={addField.name}
                    onChange={(e) => setAddField({ ...addField, name: e.target.value })}
                  />
                  <select className="select select-sm select-bordered" value={addField.type} onChange={(e) => setAddField({ ...addField, type: e.target.value })}>
                    {FIELD_TYPES.map((ft) => (
                      <option key={ft} value={ft}>
                        {ft}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={addField.required} onChange={(e) => setAddField({ ...addField, required: e.target.checked })} /> {t("Required")}
                  </label>
                  <label className="flex items-center gap-1 text-sm">
                    <input type="checkbox" checked={addField.unique} onChange={(e) => setAddField({ ...addField, unique: e.target.checked })} /> {t("Unique")}
                  </label>
                  <button type="button" className="btn btn-sm btn-primary" onClick={addFieldToCollection}>
                    + {t("Add")}
                  </button>
                </div>
              </Card>

              {/* records */}
              <Card title={t("{n} record(s)", { n: records.length })}>
                <div className="flex items-center justify-between mb-2 flex-wrap gap-2">
                  <div className="flex gap-1">
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      disabled={cursorStack.length === 0 || loadingRecs}
                      onClick={() => loadRecords(selected.id, cursorStack[cursorStack.length - 1], true)}
                    >
                      ←
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      disabled={!nextCursor || loadingRecs}
                      onClick={() => loadRecords(selected.id, nextCursor)}
                    >
                      →
                    </button>
                  </div>
                  {editingRec === null ? (
                    <button type="button" className="btn btn-xs btn-primary" onClick={startCreateRecord}>
                      + {t("New record")}
                    </button>
                  ) : null}
                </div>

                {editingRec !== null ? (
                  <div className="border border-base-300 rounded-xl p-3 mb-3 space-y-2">
                    <p className="text-sm font-medium">{editingRec === "" ? t("New record") : t("Edit record")}</p>
                    <div className="grid grid-cols-2 gap-2">
                      {fields.map((f) => (
                        <label key={f.name} className="text-xs">
                          <span className="opacity-60">{f.name}</span>
                          {f.field_type === "boolean" ? (
                            <select
                              className="input input-xs input-bordered w-full"
                              value={recForm[f.name] ?? ""}
                              onChange={(e) => setRecForm({ ...recForm, [f.name]: e.target.value })}
                            >
                              <option value="">—</option>
                              <option value="true">true</option>
                              <option value="false">false</option>
                            </select>
                          ) : (
                            <input
                              className="input input-xs input-bordered w-full"
                              value={recForm[f.name] ?? ""}
                              placeholder={f.field_type}
                              onChange={(e) => setRecForm({ ...recForm, [f.name]: e.target.value })}
                            />
                          )}
                        </label>
                      ))}
                    </div>
                    {recFormError ? <p className="text-error text-xs">{recFormError}</p> : null}
                    <div className="flex gap-2">
                      <button type="button" className="btn btn-xs btn-primary" onClick={saveRecord}>
                        {t("Save")}
                      </button>
                      <button type="button" className="btn btn-xs btn-ghost" onClick={resetRecForm}>
                        {t("Cancel")}
                      </button>
                    </div>
                  </div>
                ) : null}

                <div className="overflow-x-auto">
                  <table>
                    <thead>
                      <tr>
                        <th>id</th>
                        {fields.map((f) => (
                          <th key={f.name}>{f.name}</th>
                        ))}
                        <th>{t("Updated")}</th>
                        <th>{t("Actions")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {records.map((r) => (
                        <tr key={r.id}>
                          <td className="muted font-mono text-xs">{r.id.slice(-8)}</td>
                          {fields.map((f) => (
                            <td key={f.name}>{fmt(r[f.name])}</td>
                          ))}
                          <td className="muted text-xs">{r.updated_at ? String(r.updated_at).slice(0, 16) : "—"}</td>
                          <td>
                            <div className="flex gap-1">
                              <button type="button" className="btn btn-ghost btn-xs" onClick={() => startEditRecord(r)}>
                                {t("Edit")}
                              </button>
                              <button type="button" className="btn btn-ghost btn-xs text-error" onClick={() => deleteRecord(r)}>
                                {t("Delete")}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                      {records.length === 0 ? (
                        <tr>
                          <td colSpan={fields.length + 3} className="muted">
                            {t("No records yet.")}
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}
        </div>
      </div>

      {/* create/edit modal */}
      {modalOpen ? (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/40 p-4">
          <div className="w-full max-w-lg bg-base-100 border border-base-300 rounded-2xl p-5 space-y-3">
            <h3 className="font-bold text-lg">{editId ? t("Edit collection") : t("New collection")}</h3>
            <div className="form-row">
              <label>{t("Name")}</label>
              <input className="input input-sm input-bordered" value={name} onChange={(e) => setName(e.target.value)} placeholder="customers" />
            </div>
            <div className="form-row">
              <label>{t("Description")}</label>
              <input className="input input-sm input-bordered" value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} /> {t("public")}
            </label>
            {!editId ? (
              <>
                <h4 className="font-semibold text-sm">{t("Fields")}</h4>
                {newFields.map((f, i) => (
                  <div key={i} className="form-row">
                    <input
                      className="input input-xs input-bordered flex-1"
                      placeholder={t("field_name")}
                      value={f.name}
                      onChange={(e) => setNewFields(newFields.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                    />
                    <select
                      className="select select-xs select-bordered"
                      value={f.type}
                      onChange={(e) => setNewFields(newFields.map((x, j) => (j === i ? { ...x, type: e.target.value } : x)))}
                    >
                      {FIELD_TYPES.map((ft) => (
                        <option key={ft} value={ft}>
                          {ft}
                        </option>
                      ))}
                    </select>
                    <button type="button" className="btn btn-ghost btn-xs" onClick={() => setNewFields(newFields.filter((_, j) => j !== i))}>
                      ✕
                    </button>
                  </div>
                ))}
                <button type="button" className="btn btn-xs btn-outline" onClick={() => setNewFields([...newFields, { name: "", type: "text", required: false, unique: false }])}>
                  + {t("Add field")}
                </button>
              </>
            ) : null}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setModalOpen(false)}>
                {t("Cancel")}
              </button>
              <button type="button" className="btn btn-sm btn-primary" onClick={saveCollection}>
                {t("Save")}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </ConsoleShell>
  );
}
