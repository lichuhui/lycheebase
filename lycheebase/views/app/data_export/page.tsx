// Data export: per-collection JSON/CSV export (PRD M6).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, PageHeader } from "../../components/ui";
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
      setError("");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setExporting("");
    }
  };

  return (
    <ConsoleShell active="/data_export">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
        <PageHeader title={t("Data Export")} subtitle={serverState.app_name} />
        <div className="flex-1 overflow-y-auto p-6">
          <Card title={`${t("Collections")} (${collections.length})`}>
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t("Name")}</th>
                    <th>{t("Visibility")}</th>
                    <th className="w-40"></th>
                  </tr>
                </thead>
                <tbody>
                  {collections.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <code className="font-mono text-sm">{c.name}</code>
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
                          type="button"
                          className="btn btn-outline rounded-xl btn-sm"
                          onClick={() => exportJson(c.id, c.name)}
                          disabled={exporting === c.name}
                        >
                          <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5m-13.5-9L12 3m0 0 4.5 4.5M12 3v13.5" />
                          </svg>
                          {exporting === c.name ? t("Exporting…") : t("Export JSON")}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {collections.length === 0 ? (
                    <tr>
                      <td className="text-base-content/50" colSpan={3}>
                        {t("No collections.")}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      </div>
    </ConsoleShell>
  );
}
