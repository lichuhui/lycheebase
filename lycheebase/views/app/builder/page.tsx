// @ts-nocheck
// Collection builder: create a collection with fields (PRD M5/M9).
import { useEffect, useState } from "react";
import { Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type FieldDef = { name: string; type: string; required: boolean };
type Collection = { id: string; name: string; fields_count: number };

const FIELD_TYPES = [
  "text",
  "integer",
  "float",
  "boolean",
  "date",
  "datetime",
  "jsonb",
  "uuid",
  "inet",
];

export default function BuilderPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [collections, setCollections] = useState<Collection[]>([]);
  const [name, setName] = useState("");
  const [fields, setFields] = useState<FieldDef[]>([{ name: "", type: "text", required: false }]);
  const [error, setError] = useState("");

  const load = () => {
    apiPost<{ collections: Collection[] }>("/api/v1/collections/list", {})
      .then((r) => setCollections(r.collections ?? []))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(load, []);

  const addField = () => setFields([...fields, { name: "", type: "text", required: false }]);
  const setField = (i: number, patch: Partial<FieldDef>) =>
    setFields(fields.map((f, idx) => (idx === i ? { ...f, ...patch } : f)));

  const create = async () => {
    try {
      await apiPost("/api/v1/collections/create", {
        name,
        fields: fields.filter((f) => f.name).map((f) => ({ ...f, type: f.type })),
      });
      setName("");
      setFields([{ name: "", type: "text", required: false }]);
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/builder">
      <h1>{t("Collection Builder")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <Card title={t("New collection")}>
        <div className="form-row">
          <input
            placeholder={t("collection name (e.g. orders)")}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        {fields.map((f, i) => (
          <div className="form-row" key={i}>
            <input
              placeholder={t("field name")}
              value={f.name}
              onChange={(e) => setField(i, { name: e.target.value })}
            />
            <select value={f.type} onChange={(e) => setField(i, { type: e.target.value })}>
              {FIELD_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <label>
              <input
                type="checkbox"
                checked={f.required}
                onChange={(e) => setField(i, { required: e.target.checked })}
              />{" "}
              required
            </label>
          </div>
        ))}
        <div className="form-row">
          <button className="btn" onClick={addField}>
            + Field
          </button>
          <button className="btn" onClick={create} disabled={!name}>
            Create collection
          </button>
        </div>
      </Card>

      <Card title={`Collections (${collections.length})`}>
        <table>
          <thead>
            <tr>
              <th>{t("Name")}</th>
              <th>{t("Fields")}</th>
            </tr>
          </thead>
          <tbody>
            {collections.map((c) => (
              <tr key={c.id}>
                <td>
                  <code>{c.name}</code>
                </td>
                <td>{c.fields_count ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
