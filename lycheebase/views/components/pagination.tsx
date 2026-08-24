// @ts-nocheck
// Pagination — 列表分页（方案 A 第 4 步）：Rows per page + Showing + join 页码
// records-table 与 users 等实体列表页共用。
import React from "react";
import { useI18n } from "../lib/i18n";

type PaginationProps = {
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (p: number) => void;
  onPageSizeChange: (n: number) => void;
};

export function Pagination({ total, page, pageSize, onPageChange, onPageSizeChange }: PaginationProps) {
  const { t } = useI18n();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const cur = Math.min(page, totalPages);
  const start = (cur - 1) * pageSize;
  return (
    <div className="mt-4 flex items-center gap-3 flex-wrap">
      <span className="text-sm text-base-content/50">{t("Rows per page")}</span>
      <select aria-label={t("Rows per page")}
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
  );
}
