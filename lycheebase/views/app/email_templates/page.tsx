// @ts-nocheck
// Email Templates: list/create/update/delete (PRD M5).
import { useEffect, useState } from "react";
import { Card, ConsoleShell, ErrorNote } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Template = { id: string; name: string; subject: string; body: string };

export default function EmailTemplatesPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState<Template | null>(null);
  const [editSubject, setEditSubject] = useState("");
  const [editBody, setEditBody] = useState("");

  const load = () => {
    apiPost<{ templates: Template[] }>("/api/v1/email_templates/list", {})
      .then((r) => setTemplates(r.templates))
      .catch((err: Error) => setError(err.message));
  };

  useEffect(() => {
    load();
  }, []);

  const create = async () => {
    try {
      await apiPost("/api/v1/email_templates/create", { name, subject, body });
      setName("");
      setSubject("");
      setBody("");
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    try {
      await apiPost("/api/v1/email_templates/update", {
        template_id: editing.id,
        subject: editSubject,
        body: editBody,
      });
      setEditing(null);
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const remove = async (templateId: string) => {
    try {
      await apiPost("/api/v1/email_templates/delete", { template_id: templateId });
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/email_templates">
      <h1>{t("Email Templates")}</h1>
      <p className="muted">{serverState.app_name}</p>
      <ErrorNote message={error} />

      <Card title={t("Create template")}>
        <div className="form-row">
          <label htmlFor="et-name">{t("Name")}</label>
          <input
            id="et-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("welcome")}
          />
        </div>
        <div className="form-row">
          <label htmlFor="et-subject">{t("Subject")}</label>
          <input id="et-subject" value={subject} onChange={(e) => setSubject(e.target.value)} />
        </div>
        <div className="form-row">
          <label htmlFor="et-body">{t("Body")}</label>
          <textarea
            id="et-body"
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            style={{ width: 420 }}
          />
        </div>
        <button type="button" onClick={create}>
          Create
        </button>
      </Card>

      <Card title={`${templates.length} template(s)`}>
        <table>
          <thead>
            <tr>
              <th>{t("Name")}</th>
              <th>{t("Subject")}</th>
              <th>{t("Actions")}</th>
            </tr>
          </thead>
          <tbody>
            {templates.map((t) => (
              <tr key={t.id}>
                <td>
                  <code>{t.name}</code>
                </td>
                <td>{t.subject}</td>
                <td>
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setEditing(t);
                      setEditSubject(t.subject);
                      setEditBody(t.body);
                    }}
                  >
                    Edit
                  </button>{" "}
                  <button type="button" className="danger" onClick={() => remove(t.id)}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
            {templates.length === 0 ? (
              <tr>
                <td colSpan={3} className="muted">
                  No templates yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>

      {editing ? (
        <Card title={`Edit ${editing.name}`}>
          <div className="form-row">
            <label htmlFor="et-edit-subject">{t("Subject")}</label>
            <input
              id="et-edit-subject"
              value={editSubject}
              onChange={(e) => setEditSubject(e.target.value)}
            />
          </div>
          <div className="form-row">
            <label htmlFor="et-edit-body">{t("Body")}</label>
            <textarea
              id="et-edit-body"
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
              rows={4}
              style={{ width: 420 }}
            />
          </div>
          <button type="button" onClick={saveEdit}>
            Save
          </button>{" "}
          <button type="button" className="secondary" onClick={() => setEditing(null)}>
            Cancel
          </button>
        </Card>
      ) : null}
    </ConsoleShell>
  );
}
