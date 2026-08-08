// @ts-nocheck
// LycheeBase admin console shared UI kit (M5).
import type { ReactNode } from "react";

export function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="card">
      {title ? <h2>{title}</h2> : null}
      {children}
    </div>
  );
}

export function Badge({ kind, children }: { kind: "ok" | "warn" | "info"; children: ReactNode }) {
  return <span className={`badge ${kind}`}>{children}</span>;
}

export function Sidebar({ active }: { active: string }) {
  const links = [
    ["/dashboard", "Dashboard"],
    ["/collections", "Collections"],
    ["/builder", "Collection Builder"],
    ["/records", "Records"],
    ["/permissions", "Permissions"],
    ["/security", "Security"],
    ["/audit", "Audit Logs"],
    ["/notifications", "Notifications"],
    ["/groups", "Groups"],
    ["/users", "Users"],
    ["/roles", "Roles"],
    ["/macros", "Macros"],
    ["/hooks", "Hooks"],
    ["/custom_endpoints", "Custom Endpoints"],
    ["/webhooks", "Webhooks"],
    ["/scheduled_tasks", "Scheduled Tasks"],
    ["/workflows", "Workflows"],
    ["/migrations", "Migrations"],
    ["/accounts", "Accounts"],
    ["/api_keys", "API Keys"],
    ["/api_docs", "API Docs"],
    ["/data_export", "Data Export"],
    ["/email_templates", "Email Templates"],
    ["/profile", "Profile"],
    ["/analytics", "Analytics"],
    ["/configuration", "Configuration"],
    ["/workers", "Workers"],
    ["/automation", "Automation"],
  ];
  return (
    <aside className="sidebar">
      <h1>LycheeBase</h1>
      {links.map(([href, label]) => (
        <a key={href} href={href} className={active === href ? "active" : ""}>
          {label}
        </a>
      ))}
    </aside>
  );
}

export function ConsoleShell({ active, children }: { active: string; children: ReactNode }) {
  return (
    <div className="shell">
      <Sidebar active={active} />
      <main className="content">{children}</main>
    </div>
  );
}

export function ErrorNote({ message }: { message: string }) {
  return message ? <p className="error">{message}</p> : null;
}
