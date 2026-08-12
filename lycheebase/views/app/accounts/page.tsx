// Accounts: current + membership accounts, switch default (M5 / M1 多账户).
import { useEffect, useState } from "react";
import { Badge, Card, ConsoleShell, ErrorNote, PageHeader } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Account = {
  id: string;
  code: string;
  name: string;
  is_single_tenant: boolean;
  role: string;
  is_default: boolean;
};

export default function AccountsPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [error, setError] = useState("");

  const load = () => {
    apiPost<{ accounts: Account[] }>("/api/v1/accounts/list", {})
      .then((r) => setAccounts(r.accounts))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => {
    load();
  }, []);

  const switchAccount = async (id: string) => {
    try {
      await apiPost("/api/v1/accounts/switch", { id });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/accounts">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-120px)] flex-col -mx-6 -mt-2">
        <PageHeader title={t("Accounts")} subtitle={serverState.app_name} />
        <div className="flex-1 overflow-y-auto p-6">
          <Card title={`${accounts.length} ${t("account membership(s)")}`}>
            <div className="overflow-x-auto">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t("Code")}</th>
                    <th>{t("Name")}</th>
                    <th>{t("Role")}</th>
                    <th>{t("Mode")}</th>
                    <th>{t("Default")}</th>
                  </tr>
                </thead>
                <tbody>
                  {accounts.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <code className="font-mono text-sm">{a.code}</code>
                      </td>
                      <td className="font-medium">{a.name}</td>
                      <td>
                        <Badge kind={a.role === "admin" ? "info" : "ok"}>{a.role}</Badge>
                      </td>
                      <td className="text-sm text-base-content/50">{a.is_single_tenant ? "single-tenant" : "multi"}</td>
                      <td>
                        {a.is_default ? (
                          <Badge kind="ok">{t("default")}</Badge>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-outline rounded-xl btn-xs"
                            onClick={() => switchAccount(a.id)}
                          >
                            {t("Make default")}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {accounts.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="text-base-content/50">
                        {t("No memberships.")}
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
