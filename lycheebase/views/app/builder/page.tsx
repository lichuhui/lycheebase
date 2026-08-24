// Collection builder: create a collection with fields (PRD M5/M9).
import { useEffect, useState } from "react";
import { Card, ConsoleShell, ErrorNote, Input, Label } from "../../components/ui";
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
    if (!name.trim()) return;
    try {
      await apiPost("/api/v1/collections/create", {
        name,
        fields: fields.filter((f) => f.name).map((f) => ({ ...f, type: f.type })),
      });
      setName("");
      setFields([{ name: "", type: "text", required: false }]);
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/builder">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
        
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-6">
          <Card title={t("New collection")}>
            <div className="space-y-3">
              <div>
                <Label htmlFor="bld-name">{t("Collection name")}</Label>
                <Input
                  id="bld-name"
                  className="input-bordered rounded-xl font-mono"
                  placeholder={t("collection name (e.g. orders)")} aria-label={t("collection name (e.g. orders)")}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                {fields.map((f, i) => (
                  <div className="flex items-center gap-2" key={i}>
                    <input
                      className="input input-bordered input-sm rounded-xl font-mono flex-1"
                      placeholder={t("field name")} aria-label={t("field name")}
                      value={f.name}
                      onChange={(e) => setField(i, { name: e.target.value })}
                    />
                    <select aria-label={t("field name")}
                      className="select select-bordered select-sm rounded-xl"
                      value={f.type}
                      onChange={(e) => setField(i, { type: e.target.value })}
                    >
                      {FIELD_TYPES.map((ft) => (
                        <option key={ft} value={ft}>
                          {ft}
                        </option>
                      ))}
                    </select>
                    <label className="flex items-center gap-1.5 text-sm whitespace-nowrap">
                      <input
                        type="checkbox"
                        className="checkbox checkbox-sm"
                        checked={f.required}
                        onChange={(e) => setField(i, { required: e.target.checked })}
                      />
                      {t("required")}
                    </label>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <button type="button" className="btn btn-outline rounded-xl btn-sm" onClick={addField}>
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                  </svg>
                  {t("Add field")}
                </button>
                <button type="button" className="btn btn-primary rounded-xl btn-sm" onClick={create} disabled={!name}>
                  {t("Create collection")}
                </button>
              </div>
            </div>
          </Card>

          <Card title={`${t("Collections")} (${collections.length})`}>
            <div className="overflow-x-auto">
              <table className="table">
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
                        <code className="font-mono text-sm">{c.name}</code>
                      </td>
                      <td className="font-mono">{c.fields_count ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
    </ConsoleShell>
  );
}
