// @ts-nocheck
// Data export: per-collection JSON/CSV export (PRD M6).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Collection = { id: string; name: string; is_public: boolean };

export default function DataExportPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [collections, setCollections] = useState<Collection[]>([]);
  const [exporting, setExporting] = useState("");
  const [error, setError] = useState("");

  const load = () => {
    apiPost<{ collections: Collection[] }>("/api/v1/collections/list", {})
      .then((r) => setCollections(r.collections ?? []))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(load, []);

  const exportJson = async (id: string, name: string) => {
    try {
      setExporting(name);
      const data = await apiPost<{ records: unknown[] }>("/api/v1/collections/export", {
        collection_id: id,
      });
      const blob = new Blob([JSON.stringify(data.records, null, 2)], {
        type: "application/json",
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${name}.json`;
      a.click();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setExporting("");
    }
  };

  return (
    <ConsoleShell active="/data_export">
      <h1>{t("Data Export")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <Card title={`Collections (${collections.length})`}>
        <table>
          <thead>
            <tr>
              <th>{t("Name")}</th>
              <th>{t("Visibility")}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {collections.map((c) => (
              <tr key={c.id}>
                <td>
                  <code>{c.name}</code>
                </td>
                <td>
                  {c.is_public ? (
                    <Badge kind="info">{t("public")}</Badge>
                  ) : (
                    <Badge kind="ok">{t("private")}</Badge>
                  )}
                </td>
                <td>
                  <button
                    className="btn"
                    onClick={() => exportJson(c.id, c.name)}
                    disabled={exporting === c.name}
                  >
                    {exporting === c.name ? "Exporting…" : "Export JSON"}
                  </button>
                </td>
              </tr>
            ))}
            {collections.length === 0 ? (
              <tr>
                <td className="muted" colSpan={3}>
                  No collections.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
