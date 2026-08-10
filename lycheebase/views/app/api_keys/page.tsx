// @ts-nocheck
// API Keys: issue (plaintext shown once), list, revoke (PRD M5/M10).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type ApiKey = {
  id: string;
  name: string;
  scopes: string[];
  is_revoked: boolean;
  created_at: string;
};

export default function ApiKeysPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [issued, setIssued] = useState<string | null>(null);

  const load = () => {
    apiPost<{ api_keys: ApiKey[] }>("/api/v1/api_keys/list", {})
      .then((r) => setKeys(r.api_keys))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => {
    load();
  }, []);

  const create = async () => {
    try {
      const response = await apiPost<{ key: string; id: string }>("/api/v1/api_keys/create", {
        name,
      });
      setIssued(response.key);
      setName("");
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const revoke = async (keyId: string) => {
    try {
      await apiPost("/api/v1/api_keys/revoke", { key_id: keyId });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/api_keys">
      <h1>{t("API Keys")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      {issued ? (
        <Card title={t("Key issued \u2014 copy it now (not shown again)")}>
          <code style={{ fontSize: 14 }}>{issued}</code>
          <p className="muted">{t("Only the SHA-256 hash is stored. Prefix: lb_sk_")}</p>
        </Card>
      ) : null}

      <Card title={t("Issue new key")}>
        <div className="form-row">
          <label htmlFor="key-name">{t("Name")}</label>
          <input
            id="key-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("e.g. ci-deploy")}
          />
          <button type="button" onClick={create}>
            Issue
          </button>
        </div>
      </Card>

      <Card title={`${keys.length} key(s)`}>
        <table>
          <thead>
            <tr>
              <th>{t("Name")}</th>
              <th>{t("Scopes")}</th>
              <th>{t("Created")}</th>
              <th>{t("Status")}</th>
              <th>{t("Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => (
              <tr key={k.id}>
                <td>{k.name}</td>
                <td className="muted">{k.scopes?.length ? k.scopes.join(", ") : "all"}</td>
                <td className="muted">{String(k.created_at).slice(0, 10)}</td>
                <td>
                  {k.is_revoked ? (
                    <Badge kind="warn">{t("revoked")}</Badge>
                  ) : (
                    <Badge kind="ok">{t("active")}</Badge>
                  )}
                </td>
                <td>
                  {!k.is_revoked ? (
                    <button type="button" className="danger" onClick={() => revoke(k.id)}>
                      Revoke
                    </button>
                  ) : null}
                </td>
              </tr>
            ))}
            {keys.length === 0 ? (
              <tr>
                <td colSpan={5} className="muted">
                  No API keys yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </ConsoleShell>
  );
}
