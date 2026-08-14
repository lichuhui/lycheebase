// Profile: identity + password change (PRD M2/M5).
import { useEffect, useState } from "react";
import { Card, ConsoleShell, ErrorNote, Input, Label, PageHeader } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Me = { id: string; email: string; account_id: string | null };

export default function ProfilePage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [me, setMe] = useState<Me | null>(null);
  const [oldPw, setOldPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    apiPost<Me>("/api/v1/auth/me", {})
      .then(setMe)
      .catch((err: Error) => setError(err.message));
  }, []);

  const changePassword = async () => {
    try {
      await apiPost("/api/v1/auth/change_password", {
        old_password: oldPw,
        new_password: newPw,
      });
      setMessage(t("Password updated."));
      setOldPw("");
      setNewPw("");
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/profile">
      <ErrorNote message={error} />
      {message ? (
        <div className="mb-4 rounded-box border border-success/40 bg-success/10 px-4 py-2 text-sm text-success">
          {message}
        </div>
      ) : null}
      <div className="flex h-[calc(100vh-120px)] flex-col overflow-hidden -mx-6 -mt-2">
        <PageHeader title={t("Profile")} subtitle={serverState.app_name} />
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <Card title={t("Identity")}>
            {me ? (
              <table className="table">
                <tbody>
                  <tr>
                    <td className="w-40 font-medium">{t("Email")}</td>
                    <td>
                      <code className="font-mono text-sm">{me.email}</code>
                    </td>
                  </tr>
                  <tr>
                    <td className="font-medium">{t("User ID")}</td>
                    <td>
                      <code className="font-mono text-sm">{me.id}</code>
                    </td>
                  </tr>
                  <tr>
                    <td className="font-medium">{t("Account")}</td>
                    <td>
                      <code className="font-mono text-sm">{me.account_id ?? "—"}</code>
                    </td>
                  </tr>
                </tbody>
              </table>
            ) : (
              <p className="text-base-content/50">{t("Loading…")}</p>
            )}
          </Card>

          <Card title={t("Change password")}>
            <div className="space-y-4">
              <div>
                <Label htmlFor="pw-old">{t("Current password")}</Label>
                <Input
                  id="pw-old"
                  type="password"
                  className="input-bordered rounded-xl"
                  value={oldPw}
                  onChange={(e) => setOldPw(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="pw-new">{t("New password")}</Label>
                <Input
                  id="pw-new"
                  type="password"
                  className="input-bordered rounded-xl"
                  value={newPw}
                  onChange={(e) => setNewPw(e.target.value)}
                />
              </div>
              <button
                type="button"
                className="btn btn-neutral rounded-xl"
                onClick={changePassword}
                disabled={!oldPw || !newPw}
              >
                {t("Update password")}
              </button>
            </div>
          </Card>
        </div>
      </div>
    </ConsoleShell>
  );
}
