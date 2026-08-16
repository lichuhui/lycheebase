// @ts-nocheck
// RecordsTable — 集合记录表格（可复用组件，方案 A 第 1 步）
// 纯展示 + 排序 + 分页 + 选择；搜索/过滤器/列设置留在使用方。
import React from "react";
import { useI18n } from "../lib/i18n";

export type RecordsTableColumn = {
  key: string;
  label: string;
  type: string;
  visible: boolean;
  pinned: boolean;
};

type RecordRow = Record<string, unknown> & { id: string };

type RecordsTableProps = {
  columns: RecordsTableColumn[]; // displayCols（pinned 已排最左）
  records: RecordRow[]; // 当前页数据
  total: number; // 总条数
  formatCell: (value: unknown, type: string) => React.ReactNode;
  // 排序
  orderBy: string;
  orderDir: "asc" | "desc";
  onSort: (key: string) => void;
  onTogglePin?: (key: string) => void;
  // 选择：none（纯浏览/行点击）/ many（checkbox 多选）
  selectionMode?: "none" | "many";
  selectedIds?: Set<string>;
  onToggleOne?: (id: string) => void;
  onToggleAll?: () => void;
  onRowClick?: (record: RecordRow) => void;
  // 操作列（slot）
  renderActions?: (record: RecordRow) => React.ReactNode;
  renderActionsHeader?: () => React.ReactNode;
  // 分页
  page: number;
  pageSize: number;
  onPageChange: (p: number) => void;
  onPageSizeChange: (n: number) => void;
};

export function RecordsTable({
  columns,
  records,
  total,
  formatCell,
  orderBy,
  orderDir,
  onSort,
  onTogglePin,
  selectionMode = "none",
  selectedIds,
  onToggleOne,
  onToggleAll,
  onRowClick,
  renderActions,
  renderActionsHeader,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: RecordsTableProps) {
  const { t } = useI18n();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const cur = Math.min(page, totalPages);
  const start = (cur - 1) * pageSize;
  const pageIds = records.map((r) => r.id);
  const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds?.has(id) ?? false);

  return (
    <div>
      <div className="overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              {selectionMode === "many" ? (
                <th className="w-10">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm"
                    checked={allSelected}
                    onChange={onToggleAll}
                    title={t("Select all")}
                  />
                </th>
              ) : null}
              {columns.map((c) => (
                <th key={c.key} className={`${c.pinned ? "lb-col-pin" : ""} whitespace-nowrap`}>
                  <span className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      className={`btn btn-ghost btn-xs btn-square p-0.5 ${c.pinned ? "text-primary" : "text-base-content/35"}`}
                      title={t("Pin column")}
                      onClick={(e) => {
                        e.stopPropagation();
                        onTogglePin?.(c.key);
                      }}
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" className="w-3 h-3" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6h1a2 2 0 0 0 0-4H8a2 2 0 0 0 0 4h1z" />
                      </svg>
                    </button>
                    <span className="cursor-pointer select-none" onClick={() => onSort(c.key)}>
                      {c.label}
                      {orderBy === c.key ? (
                        <span className="ml-1 text-primary">{orderDir === "asc" ? "↑" : "↓"}</span>
                      ) : (
                        <span className="ml-1 opacity-30">↕</span>
                      )}
                    </span>
                  </span>
                </th>
              ))}
              {renderActionsHeader ? (
                <th className="w-36 lb-col-actions">
                  <span className="inline-flex items-center gap-1">{renderActionsHeader()}</span>
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {records.map((record) => (
              <tr
                key={record.id}
                className={`${selectedIds?.has(record.id) ? "bg-primary/5" : ""} ${onRowClick ? "cursor-pointer hover:bg-base-200" : ""}`}
                onClick={onRowClick ? () => onRowClick(record) : undefined}
              >
                {selectionMode === "many" ? (
                  <td>
                    <input
                      type="checkbox"
                      className="checkbox checkbox-sm"
                      checked={selectedIds?.has(record.id) ?? false}
                      onChange={() => onToggleOne?.(record.id)}
                    />
                  </td>
                ) : null}
                {columns.map((c) => (
                  <td key={c.key} className={`${c.pinned ? "lb-col-pin" : ""} font-mono text-sm text-base-content/70 whitespace-nowrap`}>
                    {formatCell(record[c.key], c.type)}
                  </td>
                ))}
                {renderActions ? <td className="whitespace-nowrap lb-col-actions">{renderActions(record)}</td> : null}
              </tr>
            ))}
            {records.length === 0 ? (
              <tr>
                <td colSpan={columns.length + (selectionMode === "many" ? 1 : 0) + (renderActions ? 1 : 0)} className="text-center text-base-content/50 py-6">
                  {t("No records.")}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="mt-4 flex items-center gap-3 flex-wrap">
        <span className="text-sm text-base-content/50">{t("Rows per page")}</span>
        <select
          className="select select-bordered select-sm rounded-lg"
          style={{ width: "4.5rem" }}
          value={pageSize}
          onChange={(e) => {
            onPageSizeChange(parseInt(e.target.value, 10));
            onPageChange(1);
          }}
        >
          {[10, 20, 50, 100].map((n) => (
            <option key={n} value={n}>{n}</option>
          ))}
        </select>
        <span className="text-sm text-base-content/50 whitespace-nowrap">
          {total > 0
            ? `${t("Showing")} ${start + 1} ${t("to")} ${Math.min(start + pageSize, total)} ${t("of")} ${total} ${t("entries")}`
            : `${t("Showing")} 0 ${t("to")} 0 ${t("of")} 0 ${t("entries")}`}
        </span>
        <div className="join ml-auto">
          <button type="button" className="join-item btn btn-sm" disabled={cur <= 1} onClick={() => onPageChange(cur - 1)}>
            ‹ {t("Previous")}
          </button>
          {Array.from({ length: Math.min(totalPages, 7) }, (_, i) => {
            const p = i + Math.max(1, Math.min(cur - 3, totalPages - 6));
            return (
              <button
                key={p}
                type="button"
                className={`join-item btn btn-sm ${p === cur ? "btn-active btn-neutral" : ""}`}
                onClick={() => onPageChange(p)}
              >
                {p}
              </button>
            );
          })}
          <button type="button" className="join-item btn btn-sm" disabled={cur >= totalPages} onClick={() => onPageChange(cur + 1)}>
            {t("Next")} ›
          </button>
        </div>
      </div>
    </div>
  );
}
