// Email Templates: list/create/update/delete (PRD M5).
import { useEffect, useState } from "react";
import { Card, ConsoleShell, ErrorNote, Input, Label, Modal, confirmDialog } from "../../components/ui";
import { apiPost } from "../../lib/api";
import { FilterPanel, OP_LABELS, isNullOp, type FilterRow, type FilterField } from "../../components/filters";
import { RecordsTable } from "../../components/records-table";
import { useServer } from "./_server";
import { useI18n } from "../../lib/i18n";

type Template = { id: string; name: string; subject: string; body: string };

export default function EmailTemplatesPage() {
  const { t } = useI18n();
  const serverState = useServer();
  const [templates, setTemplates] = useState<Template[]>([]);
  const [curPage, setCurPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
    const [search, setSearch] = useState("");
  const [spinning, setSpinning] = useState(false);
  // 列设置 + 过滤器 + 排序（参照密钥页/工作流页）
  const TPL_COLS = [
    { key: "name", label: t("Name"), type: "text" },
    { key: "subject", label: t("Subject"), type: "text" },
  ];
  const loadCols = () => { let p: string[]=[]; let h: string[]=[]; try { p=JSON.parse(localStorage.getItem("lb_pin_tpls") ?? "[]"); h=JSON.parse(localStorage.getItem("lb_hide_tpls") ?? "[]"); } catch{} return TPL_COLS.map((d)=>({key:d.key,label:d.label,type:d.type,visible:!h.includes(d.key),pinned:p.includes(d.key)})); };
  const [cols,setColsState]=useState(loadCols);
  useEffect(()=>{ localStorage.setItem("lb_pin_tpls",JSON.stringify(cols.filter(c=>c.pinned).map(c=>c.key))); localStorage.setItem("lb_hide_tpls",JSON.stringify(cols.filter(c=>!c.visible).map(c=>c.key))); },[cols]);
  const togglePin=(k:string)=>setColsState(cs=>cs.map(c=>c.key===k?{...c,pinned:!c.pinned}:c));
  const toggleVisible=(k:string)=>setColsState(cs=>cs.map(c=>c.key===k?{...c,visible:!c.visible}:c));
  const displayCols=[...cols.filter(c=>c.pinned), ...cols.filter(c=>!c.pinned)].filter(c=>c.visible);
  const [colPanel, setColPanel] = useState(false);
  const [filters, setFilters] = useState<FilterRow[]>([]);
  const [draftFilters, setDraftFilters] = useState<FilterRow[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filterableFields: FilterField[] = [
    { key: "name", label: t("Name"), type: "text" },
    { key: "subject", label: t("Subject"), type: "text" },
  ];
  const [orderBy, setOrderBy] = useState("");
  const [orderDir, setOrderDir] = useState<"asc" | "desc">("asc");
  const filterPass = (rec: any, field: string | undefined) => { if (!field) return ""; return String(rec[field] ?? ""); };
  const filtered = templates.filter((template_) => {
  const q = search.trim().toLowerCase();
  if (q && !(template_.name ?? "").toLowerCase().includes(q) && !(template_.subject ?? "").toLowerCase().includes(q)) return false;
  if (filters.length) {
    return filters.every((f) => {
      if (!f.field || !f.op) return false;
      return filterPass(template_, f.field);
    });
  }
  return true;
});
const sorted = [...filtered].sort((a, b) => {
  if (!orderBy) return 0;
  const cmp = filterPass(a, orderBy).localeCompare(filterPass(b, orderBy));
  return orderDir === "asc" ? cmp : -cmp;
});
const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const start = (curPage - 1) * pageSize;
const slice = sorted.slice(start, start + pageSize);
  const refresh = () => {
    setSpinning(true);
    load();
    setTimeout(() => setSpinning(false), 600);
  };
  const [error, setError] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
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
    if (!name.trim()) return;
    try {
      await apiPost("/api/v1/email_templates/create", { name, subject, body });
      setName("");
      setSubject("");
      setBody("");
      setCreateOpen(false);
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

  const remove = async (template: Template) => {
    if (!(await confirmDialog(t('Delete template "{name}"?', { name: template.name })))) return;
    try {
      await apiPost("/api/v1/email_templates/delete", { template_id: template.id });
      setError("");
      load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <ConsoleShell active="/email_templates">
      <ErrorNote message={error} />
      <div className="flex h-[calc(100vh-156px)] flex-col overflow-hidden -mx-4 -mt-2">
                

        <div className="flex-1 min-h-0 overflow-y-auto p-6">
          <Card title={`${templates.length} ${t("template(s)")}`} actions={
            <>
              <label className="input input-bordered rounded-xl flex items-center gap-2.5 w-64 shrink-0">
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 opacity-40 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" /></svg>
              <input data-lb-search type="text" className="grow min-w-0" placeholder={t("Search...")} aria-label={t("Search...")} value={search} onChange={(e) => { setSearch(e.target.value); setCurPage(1); }} />
            </label>
            <div className="relative">
              <button type="button" className={`btn btn-outline rounded-xl ${filters.length ? "btn-neutral" : ""}`} title={t("Filters")} onClick={() => setFiltersOpen(!filtersOpen)}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3c2.755 0 5.455.232 8.083.678.533.09.917.556.917 1.096v1.044a2.25 2.25 0 0 1-.659 1.591l-5.432 5.432a2.25 2.25 0 0 0-.659 1.591v2.927a2.25 2.25 0 0 1-1.244 2.013L9.75 21v-6.568a2.25 2.25 0 0 0-.659-1.591L3.659 7.409A2.25 2.25 0 0 1 3 5.818V4.774c0-.54.384-1.006.917-1.096A48.32 48.32 0 0 1 12 3Z" /></svg>
                {t("Filters")}
                {filters.length ? <span className="badge badge-sm">{filters.length}</span> : null}
              </button>
              {filtersOpen ? (<FilterPanel fields={filterableFields} draft={draftFilters} onChange={setDraftFilters} onApply={(d) => { setFilters([...d]); setFiltersOpen(false); setCurPage(1); }} onCancel={() => setFiltersOpen(false)} />) : null}
            </div>
            <button type="button" className="btn btn-outline btn-square rounded-xl" title={t("Column display")} onClick={() => setColPanel(true)}>
              <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M9 4.5v15m6-15v15M3 4.5h18M3 19.5h18" /></svg>
            </button>
            <button type="button" className="btn btn-outline btn-square rounded-xl" title={t("Refresh")} onClick={refresh}>
                <svg className={`w-4 h-4 ${spinning ? "spin-once" : ""}`} xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182m0-4.991v4.99" />
                </svg>
              </button>
              <button type="button" className="btn btn-primary rounded-xl btn-sm" onClick={() => setCreateOpen(true)}>
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
                </svg>
                {t("Create template")}
              </button>
            </>
          }>
{filters.length ? (<div className="flex items-center gap-2 flex-wrap mb-3">{filters.map((f)=>{const meta=filterableFields.find(x=>x.key===f.field);const opLabel=OP_LABELS[f.op]??f.op;const val=isNullOp(f.op)?"":f.value;return (<span key={f.id} className="badge badge-outline badge-sm gap-1 px-2.5 py-2 font-mono">{meta?.label??f.field} <span className="text-primary">{opLabel}</span> {val}</span>);})}<button type="button" className="btn btn-ghost btn-xs rounded-lg text-error" onClick={()=>setFilters([])}>{t("Clear filters")}</button></div>):null}
<div className="overflow-x-auto">
              <RecordsTable
              columns={displayCols}
              records={slice}
              total={filtered.length}
              formatCell={(value: unknown, _type: string, key?: string) => {
                if (key === "name") return <code className="font-mono text-sm">{String(value ?? "")}</code>;
                if (key === "subject") return <span className="text-sm">{String(value ?? "")}</span>;
                return <span className="text-sm">{String(value ?? "")}</span>;
              }}
              orderBy={orderBy}
              orderDir={orderDir}
              onSort={(k) => { if (orderBy === k) setOrderDir(orderDir === "asc" ? "desc" : "asc"); else { setOrderBy(k); setOrderDir("asc"); } setCurPage(1); }}
              onTogglePin={togglePin}
              renderActions={(rec: any) => (
                <div className="flex items-center gap-1">
                  <button type="button" className="btn btn-outline rounded-xl btn-sm" onClick={() => { setEditing(rec); setEditSubject(rec.subject); setEditBody(rec.body); }}>
                    {t("Edit")}
                  </button>
                </div>
              )}
              renderActionsHeader={() => (
                <div className="flex items-center justify-end gap-1.5">{t("Actions")}</div>
              )}
              page={curPage}
              pageSize={pageSize}
              onPageChange={setCurPage}
              onPageSizeChange={setPageSize}
            />
            </div>
                        


          </Card>
        </div>
      </div>

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t("Create template")}
        subtitle={t("Email body supports variable placeholders.")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setCreateOpen(false)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-primary rounded-xl" onClick={create}>
              {t("Create")}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <Label htmlFor="et-name">{t("Name")}</Label>
            <Input
              id="et-name"
              className="input-bordered rounded-xl font-mono"
              placeholder={t("welcome")} aria-label={t("welcome")}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="et-subject">{t("Subject")}</Label>
            <Input
              id="et-subject"
              className="input-bordered rounded-xl"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="et-body">{t("Body")}</Label>
            <textarea
              id="et-body"
              className="textarea textarea-bordered textarea-sm rounded-xl w-full"
              rows={3}
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </div>
        </div>
      </Modal>

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        title={editing ? `${t("Edit template")} — ${editing.name}` : ""}
        subtitle={t("Update the subject and body.")}
        footer={
          <>
            <button type="button" className="btn btn-ghost rounded-xl" onClick={() => setEditing(null)}>
              {t("Cancel")}
            </button>
            <button type="button" className="btn btn-primary rounded-xl" onClick={saveEdit}>
              {t("Save")}
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <Label htmlFor="et-edit-subject">{t("Subject")}</Label>
            <Input
              id="et-edit-subject"
              className="input-bordered rounded-xl"
              value={editSubject}
              onChange={(e) => setEditSubject(e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="et-edit-body">{t("Body")}</Label>
            <textarea
              id="et-edit-body"
              className="textarea textarea-bordered textarea-sm rounded-xl w-full"
              rows={4}
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
            />
          </div>
        </div>
      </Modal>
    <Modal open={colPanel} onClose={() => setColPanel(false)} title={t("Column display")} footer={null}>
        <div className="grid grid-cols-2 gap-x-4 max-h-[70vh] overflow-y-auto">{cols.map((c)=>(<div key={c.key} className="flex items-center gap-2 py-1 px-1 rounded-lg hover:bg-base-200/60"><input type="checkbox" className="checkbox checkbox-sm" aria-label={c.label} checked={c.visible} onChange={()=>toggleVisible(c.key)} /><span className="flex-1 text-sm truncate">{c.label}</span>{c.pinned?<span className="badge badge-xs badge-primary">{t("Pinned")}</span>:null}</div>))}</div>
      </Modal>
      </ConsoleShell>
  );
}
