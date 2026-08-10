// @ts-nocheck
// Records Browser: pick a collection, browse/create/delete records (M5).
import { useEffect, useState } from "react";
import { Card, ConsoleShell, ErrorNote } from "../../components/ui";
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
      setError("");
      loadRecords();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async (recordId: string) => {
    try {
      await apiPost(`/api/v1/collections/${collectionId}/records/delete`, { record_id: recordId });
      setRecords(records.filter((r) => r.id !== recordId));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/records">
      <h1>{t("Records Browser")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <Card title={t("Collection")}>
        <div className="form-row">
          <label htmlFor="collection-select">{t("Collection")}</label>
          <select
            id="collection-select"
            value={collectionId}
            onChange={(e) => setCollectionId(e.target.value)}
          >
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </Card>

      {selected ? (
        <Card title={t("Create record in {name}", { name: selected.name })}>
          {selected.fields.length === 0 ? (
            <p className="muted">{t("This collection has no user-defined fields.")}</p>
          ) : null}
          {selected.fields.map((field) => (
            <div className="form-row" key={field.name}>
              <label htmlFor={`f-${field.name}`}>
                {field.name}
                {field.required ? " *" : ""}
              </label>
              <input
                id={`f-${field.name}`}
                value={form[field.name] ?? ""}
                placeholder={jsonTypes.has(field.type) ? "JSON" : field.type}
                onChange={(e) => setForm({ ...form, [field.name]: e.target.value })}
              />
            </div>
          ))}
          <button type="button" onClick={submit}>
            Create
          </button>
        </Card>
      ) : null}

      <Card title={t("Records ({n})", { n: records.length })}>
        {records.length === 0 ? <p className="muted">{t("No records.")}</p> : null}
        {records.length > 0 ? (
          <table>
            <thead>
              <tr>
                {Object.keys(records[0]).map((key) => (
                  <th key={key}>{key}</th>
                ))}
                <th>{t("Actions")}</th>
              </tr>
            </thead>
            <tbody>
              {records.map((record) => (
                <tr key={record.id}>
                  {Object.entries(record).map(([key, value]) => (
                    <td key={key} className="muted">
                      {typeof value === "object" && value !== null
                        ? JSON.stringify(value)
                        : String(value).slice(0, 40)}
                    </td>
                  ))}
                  <td>
                    <button type="button" className="danger" onClick={() => remove(record.id)}>
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {nextCursor ? (
          <div style={{ marginTop: 10 }}>
            <button type="button" className="secondary" onClick={() => loadRecords(nextCursor)}>
              Next page →
            </button>
          </div>
        ) : null}
      </Card>
    </ConsoleShell>
  );
}
