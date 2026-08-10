// @ts-nocheck
// Analytics: group-by aggregation explorer over collections (PRD M5).
import { useEffect, useState } from "react";
import { Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Collection = { id: string; name: string; fields: Array<{ name: string; type: string }> };

const AGGREGATES = ["count", "sum", "avg", "min", "max"];

export default function AnalyticsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [collections, setCollections] = useState<Collection[]>([]);
  const [collectionId, setCollectionId] = useState("");
  const [groupBy, setGroupBy] = useState("");
  const [op, setOp] = useState("count");
  const [field, setField] = useState("*");
  const [rows, setRows] = useState<Array<Record<string, unknown>>>([]);
  const [error, setError] = useState("");
  const [ran, setRan] = useState(false);

  useEffect(() => {
    apiPost<{ collections: Collection[] }>("/api/v1/collections/list", {})
      .then((r) => {
        setCollections(r.collections);
        if (r.collections.length) setCollectionId(r.collections[0].id);
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  const selected = collections.find((c) => c.id === collectionId);
  const numericFields = (selected?.fields ?? []).filter((f) =>
    ["number", "datetime", "date"].includes(f.type),
  );

  const run = async () => {
    setError("");
    setRan(true);
    try {
      const response = await apiPost<{ rows: Array<Record<string, unknown>> }>(
        `/api/v1/collections/${collectionId}/records/aggregate`,
        {
          aggregates: [{ op, field: op === "count" ? "*" : field, alias: "value" }],
          group_by: groupBy ? [groupBy] : undefined,
        },
      );
      setRows(response.rows);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/analytics">
      <h1>{t("Analytics")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <Card title={t("Aggregation query")}>
        <div className="form-row">
          <label htmlFor="an-col">{t("Collection")}</label>
          <select
            id="an-col"
            value={collectionId}
            onChange={(e) => {
              setCollectionId(e.target.value);
              setGroupBy("");
              setRows([]);
            }}
          >
            {collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="form-row">
          <label htmlFor="an-op">{t("Aggregate")}</label>
          <select id="an-op" value={op} onChange={(e) => setOp(e.target.value)}>
            {AGGREGATES.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          {op !== "count" ? (
            <select value={field} onChange={(e) => setField(e.target.value)}>
              <option value="*">*</option>
              {numericFields.map((f) => (
                <option key={f.name} value={f.name}>
                  {f.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
        <div className="form-row">
          <label htmlFor="an-group">{t("Group by")}</label>
          <select id="an-group" value={groupBy} onChange={(e) => setGroupBy(e.target.value)}>
            <option value="">{t("\u2014 none \u2014")}</option>
            {(selected?.fields ?? []).map((f) => (
              <option key={f.name} value={f.name}>
                {f.name}
              </option>
            ))}
          </select>
          <button type="button" onClick={run}>
            Run
          </button>
        </div>
      </Card>

      {ran ? (
        <Card title={`Result (${rows.length} row(s))`}>
          {rows.length === 0 ? <p className="muted">{t("No rows.")}</p> : null}
          {rows.length > 0 ? (
            <table>
              <thead>
                <tr>
                  {Object.keys(rows[0]).map((key) => (
                    <th key={key}>{key}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={i}>
                    {Object.values(row).map((value, j) => (
                      <td key={j}>{String(value)}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : null}
        </Card>
      ) : null}
    </ConsoleShell>
  );
}
