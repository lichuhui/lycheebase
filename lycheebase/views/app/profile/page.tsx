// @ts-nocheck
// Profile: identity + password change (PRD M2/M5).
import { useEffect, useState } from "react";
import { Card, ConsoleShell, ErrorNote } from "../../components/ui";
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
      setMessage("Password updated.");
      setOldPw("");
      setNewPw("");
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/profile">
      <h1>{t("Profile")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />
      {message ? <p className="muted">{message}</p> : null}

      <Card title={t("Identity")}>
        {me ? (
          <table>
            <tbody>
              <tr>
                <td style={{ width: 160 }}>{t("Email")}</td>
                <td>
                  <code>{me.email}</code>
                </td>
              </tr>
              <tr>
                <td>{t("User ID")}</td>
                <td>
                  <code>{me.id}</code>
                </td>
              </tr>
              <tr>
                <td>{t("Account")}</td>
                <td>
                  <code>{me.account_id ?? "—"}</code>
                </td>
              </tr>
            </tbody>
          </table>
        ) : (
          <p className="muted">{t("Loading\u2026")}</p>
        )}
      </Card>

      <Card title={t("Change password")}>
        <div className="form-row">
          <input
            type="password"
            placeholder={t("Current password")}
            value={oldPw}
            onChange={(e) => setOldPw(e.target.value)}
          />
        </div>
        <div className="form-row">
          <input
            type="password"
            placeholder={t("New password")}
            value={newPw}
            onChange={(e) => setNewPw(e.target.value)}
          />
        </div>
        <div className="form-row">
          <button className="btn" onClick={changePassword} disabled={!oldPw || !newPw}>
            Update password
          </button>
        </div>
      </Card>
    </ConsoleShell>
  );
}
