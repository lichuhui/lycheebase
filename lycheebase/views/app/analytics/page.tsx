// Analytics: group-by aggregation explorer over collections (PRD M5).
import { useEffect, useState } from "react";
import { Card, ConsoleShell, ErrorNote, PageHeader } from "../../components/ui";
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
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
        <PageHeader title={t("Analytics")} subtitle={serverState.app_name} />
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <Card title={t("Aggregation query")}>
            <div className="space-y-4">
              <div className="flex items-center gap-3">
                <label htmlFor="an-col" className="w-28 text-sm font-medium shrink-0">
                  {t("Collection")}
                </label>
                <select
                  id="an-col"
                  className="select select-bordered select-sm rounded-xl flex-1"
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
              <div className="flex items-center gap-3">
                <label htmlFor="an-op" className="w-28 text-sm font-medium shrink-0">
                  {t("Aggregate")}
                </label>
                <select
                  id="an-op"
                  className="select select-bordered select-sm rounded-xl flex-1"
                  value={op}
                  onChange={(e) => setOp(e.target.value)}
                >
                  {AGGREGATES.map((a) => (
                    <option key={a} value={a}>
                      {a}
                    </option>
                  ))}
                </select>
                {op !== "count" ? (
                  <select
                    className="select select-bordered select-sm rounded-xl flex-1"
                    value={field}
                    onChange={(e) => setField(e.target.value)}
                  >
                    <option value="*">*</option>
                    {numericFields.map((f) => (
                      <option key={f.name} value={f.name}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                ) : null}
              </div>
              <div className="flex items-center gap-3">
                <label htmlFor="an-group" className="w-28 text-sm font-medium shrink-0">
                  {t("Group by")}
                </label>
                <select
                  id="an-group"
                  className="select select-bordered select-sm rounded-xl flex-1"
                  value={groupBy}
                  onChange={(e) => setGroupBy(e.target.value)}
                >
                  <option value="">{t("— none —")}</option>
                  {(selected?.fields ?? []).map((f) => (
                    <option key={f.name} value={f.name}>
                      {f.name}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn btn-neutral rounded-xl btn-sm" onClick={run}>
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="m5.25 4.5 7.5 7.5-7.5 7.5m6-15 7.5 7.5-7.5 7.5" />
                  </svg>
                  {t("Run")}
                </button>
              </div>
            </div>
          </Card>

          {ran ? (
            <Card title={`${t("Result")} (${rows.length} ${t("row(s)")})`}>
              {rows.length === 0 ? <p className="text-base-content/50">{t("No rows.")}</p> : null}
              {rows.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="table">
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
                            <td key={j} className="font-mono text-sm">
                              {String(value)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </Card>
          ) : null}
        </div>
      </div>
    </ConsoleShell>
  );
}
