// @ts-nocheck
// Collections: list, create (schema builder), and two-phase delete (M5).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Collection = {
  id: string;
  name: string;
  physical_table: string;
  is_public: boolean;
  created_at: string;
};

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

export default function CollectionsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [collections, setCollections] = useState<Collection[]>([]);
  const [error, setError] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState("");
  const [isPublic, setIsPublic] = useState(false);
  const [fields, setFields] = useState<Array<{ name: string; type: string }>>([
    { name: "", type: "text" },
  ]);

  const load = () =>
    apiPost<{ collections: Collection[] }>("/api/v1/collections/list", {})
      .then((r) => setCollections(r.collections))
      .catch((err: Error) => setError(err.message));

  useEffect(() => {
    load();
  }, []);

  const addField = () => setFields([...fields, { name: "", type: "text" }]);
  const updateField = (index: number, patch: Partial<{ name: string; type: string }>) =>
    setFields(fields.map((f, i) => (i === index ? { ...f, ...patch } : f)));

  const createCollection = async () => {
    setError("");
    try {
      const body = {
        name,
        is_public: isPublic,
        fields: fields
          .filter((f) => f.name.trim())
          .map((f) => ({ name: f.name.trim(), type: f.type })),
      };
      await apiPost("/api/v1/collections/create", body);
      setName("");
      setFields([{ name: "", type: "text" }]);
      setShowCreate(false);
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const deleteCollection = async (c: Collection) => {
    if (!window.confirm(`Delete collection "${c.name}"? Records stay until finalized.`)) return;
    try {
      await apiPost("/api/v1/collections/delete", { collection_id: c.id });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/collections">
      <h1>{t("Collections")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <button onClick={() => setShowCreate(!showCreate)}>
        {showCreate ? t("Cancel") : "+ " + t("New collection")}
      </button>

      {showCreate ? (
        <Card title={t("Create collection")}>
          <div className="form-row">
            <label>{t("Name")}</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t("e.g. customers")}
            />
            <label>
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
              />{" "}
              public
            </label>
          </div>
          <h3 className="muted">{t("Fields")}</h3>
          {fields.map((field, i) => (
            <div className="form-row" key={i}>
              <label>Field {i + 1}</label>
              <input
                value={field.name}
                placeholder={t("field_name")}
                onChange={(e) => updateField(i, { name: e.target.value })}
              />
              <select value={field.type} onChange={(e) => updateField(i, { type: e.target.value })}>
                {FIELD_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          ))}
          <button className="secondary" onClick={addField}>
            + Add field
          </button>
          <div style={{ height: 10 }} />
          <button onClick={createCollection}>{t("Create")}</button>
        </Card>
      ) : null}

      <Card title={t("{n} collection(s)", { n: collections.length })}>
        <table>
          <thead>
            <tr>
              <th>{t("Name")}</th>
              <th>{t("Table")}</th>
              <th>{t("Visibility")}</th>
              <th>{t("Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {collections.map((c) => (
              <tr key={c.id}>
                <td>{c.name}</td>
                <td className="muted">{c.physical_table}</td>
                <td>
                  {c.is_public ? (
                    <Badge kind="info">{t("public")}</Badge>
                  ) : (
                    <Badge kind="ok">{t("private")}</Badge>
                  )}
                </td>
                <td>
                  <button className="danger" onClick={() => deleteCollection(c)}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
            {collections.length === 0 ? (
              <tr>
                <td colSpan={4} className="muted">
                  {t("No collections yet.")}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
