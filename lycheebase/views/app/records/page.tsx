// Records Browser: pick a collection, browse/create/delete records (M5).
import { useEffect, useState } from "react";
import { Card, ConsoleShell, ErrorNote, Label, Modal, PageHeader } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Collection = {
  id: string;
  name: string;
  physical_table: string;
  fields: Array<{ name: string; type: string; required?: boolean }>;
};

type RecordRow = Record<string, unknown> & { id: string };

export default function RecordsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [collections, setCollections] = useState<Collection[]>([]);
  const [collectionId, setCollectionId] = useState("");
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});

  const selected = collections.find((c) => c.id === collectionId);

  const loadRecords = (cursor?: string) => {
    if (!collectionId) return;
    apiPost<{ records: RecordRow[]; next_cursor: string | null }>(
      `/api/v1/collections/${collectionId}/records/list`,
      { limit: 20, cursor },
    )
      .then((r) => {
        setRecords(cursor ? [...records, ...r.records] : r.records);
        setNextCursor(r.next_cursor);
      })
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => {
    apiPost<{ collections: Collection[] }>("/api/v1/collections/list", {})
      .then((r) => {
        setCollections(r.collections);
        if (r.collections.length) setCollectionId(r.collections[0].id);
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  useEffect(() => {
    if (collectionId) loadRecords();
  }, [collectionId]);

  const jsonTypes = new Set(["json", "jsonb", "file"]);
  const submit = async () => {
    const data: Record<string, unknown> = {};
    for (const field of selected?.fields ?? []) {
      const raw = form[field.name];
      if (raw === undefined || raw === "") continue;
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
      await apiPost(`/api/v1/collections/${collectionId}/records/create`, { data });
      setForm({});
      setCreateOpen(false);
      setError("");
      loadRecords();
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

  return (
    <ConsoleShell active="/records">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
        <PageHeader
          title={t("Records Browser")}
          subtitle={serverState.app_name}
          actions={
            <div className="flex items-center gap-2">
              <select
                className="select select-bordered select-sm rounded-xl"
                value={collectionId}
                onChange={(e) => setCollectionId(e.target.value)}
              >
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              {selected ? (
                <button
                  type="button"
                  className="btn btn-neutral rounded-xl btn-sm"
                  onClick={() => setCreateOpen(true)}
                  disabled={selected.fields.length === 0}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                  </svg>
                  {t("Create record")}
                </button>
              ) : null}
            </div>
          }
        />
        <div className="flex-1 overflow-y-auto p-6">
          <Card title={t("Records ({n})", { n: records.length })}>
            {records.length === 0 ? <p className="text-base-content/50">{t("No records.")}</p> : null}
            {records.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="table">
                  <thead>
                    <tr>
                      {Object.keys(records[0]).map((key) => (
                        <th key={key}>{key}</th>
                      ))}
                      <th className="w-20">{t("Actions")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.map((record) => (
                      <tr key={record.id}>
                        {Object.entries(record).map(([key, value]) => (
                          <td key={key} className="font-mono text-sm text-base-content/70">
                            {typeof value === "object" && value !== null
                              ? JSON.stringify(value)
                              : String(value).slice(0, 40)}
                          </td>
                        ))}
                        <td>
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
            {nextCursor ? (
              <div className="mt-4">
                <button
                  type="button"
                  className="btn btn-outline rounded-xl btn-sm"
                  onClick={() => loadRecords(nextCursor)}
                >
                  {t("Next page")} →
                </button>
              </div>
            ) : null}
          </Card>
        </div>
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={selected ? t("Create record in {name}", { name: selected.name }) : ""}
        subtitle={t("Fill in the collection fields.")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setCreateOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-neutral rounded-xl" onClick={submit}>
              {t("Create")}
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
                {field.name}
                {field.required ? " *" : ""}
              </Label>
              <input
                id={`f-${field.name}`}
                className="input input-bordered w-full rounded-xl font-mono"
                value={form[field.name] ?? ""}
                placeholder={jsonTypes.has(field.type) ? "JSON" : field.type}
                onChange={(e) => setForm({ ...form, [field.name]: e.target.value })}
              />
            </div>
          ))}
        </div>
      </Modal>
    </ConsoleShell>
  );
}
