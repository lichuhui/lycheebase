// @ts-nocheck
// 过滤器共享模块（方案 A 第 3 步）：操作符常量 + FilterPanel + SearchBox
// 主列表页与目标集合选择器共用同一套过滤 UI。
import React from "react";
import { useI18n } from "../lib/i18n";

export type FilterRow = { id: number; field: string; op: string; value: string };
export type FilterField = { key: string; label: string; type: string };

// 字段类型 → 可用操作符（按数据库字段类型实际支持的比对方式动态生成）
export const OP_BY_GROUP: Record<string, [string, string][]> = {
  text: [
    ["eq", "等于"], ["ne", "不等于"], ["like", "模糊匹配"], ["ilike", "包含"], ["not_ilike", "不包含"],
    ["is_null", "为空"], ["is_not_null", "非空"],
  ],
  net: [
    ["eq", "等于"], ["ne", "不等于"], ["ilike", "包含"], ["not_ilike", "不包含"],
    ["is_null", "为空"], ["is_not_null", "非空"],
  ],
  number: [
    ["eq", "等于"], ["ne", "不等于"], ["gt", "大于"], ["gte", "大于等于"], ["lt", "小于"], ["lte", "小于等于"],
    ["between", "范围"], ["in", "在列表中"], ["not_in", "不在列表中"], ["is_null", "为空"], ["is_not_null", "非空"],
  ],
  time: [
    ["eq", "等于"], ["gt", "大于"], ["gte", "大于等于"], ["lt", "小于"], ["lte", "小于等于"],
    ["between", "范围"], ["is_null", "为空"], ["is_not_null", "非空"],
  ],
  boolean: [["eq", "等于"], ["ne", "不等于"], ["is_null", "为空"], ["is_not_null", "非空"]],
  uuid: [["eq", "等于"], ["ne", "不等于"], ["in", "在列表中"], ["not_in", "不在列表中"], ["is_null", "为空"], ["is_not_null", "非空"]],
  json: [["contains", "包含"], ["is_null", "为空"], ["is_not_null", "非空"]],
  range: [["contains", "包含"], ["eq", "等于"], ["is_null", "为空"], ["is_not_null", "非空"]],
  ref: [["eq", "等于"], ["ne", "不等于"], ["is_null", "为空"], ["is_not_null", "非空"]],
};

export const typeGroup = (type: string) => {
  if (["text", "varchar", "email", "url", "xml", "tsvector"].includes(type)) return "text";
  if (["inet", "cidr", "macaddr", "macaddr8"].includes(type)) return "net";
  if (["number", "integer", "float", "decimal", "bigint", "smallint", "double", "money"].includes(type)) return "number";
  if (["datetime", "date", "time", "timestamp", "timestamptz", "interval"].includes(type)) return "time";
  if (type === "boolean") return "boolean";
  if (type === "uuid") return "uuid";
  if (type === "reference") return "ref";
  if (type.endsWith("range")) return "range";
  return "json";
};

export const isNullOp = (op: string) => op === "is_null" || op === "is_not_null";

// 值输入类型（between 等按字段类型给输入框 type）
export const betweenType = (type: string) => {
  const g = typeGroup(type);
  if (g === "time") return type === "date" ? "date" : "datetime-local";
  if (g === "number") return "number";
  return "text";
};

export const SEARCHABLE_TYPES = new Set(["text", "varchar", "email", "url", "xml", "tsvector", "inet", "cidr", "macaddr", "macaddr8", "uuid"]);

// 操作符 → 中文标签（chips 显示用）
export const OP_LABELS: Record<string, string> = Object.fromEntries(Object.values(OP_BY_GROUP).flat());

const SYSTEM_FIELD_NAMES = ["id", "account_id", "created_by", "updated_by", "created_at", "updated_at"];

export const nonSystemFields = <T extends { name: string }>(fields: T[]): T[] =>
  fields.filter((f) => !SYSTEM_FIELD_NAMES.includes(f.name));

type FilterPanelProps = {
  fields: FilterField[]; // 可过滤字段（主列表：当前集合 + 系统列；选择器：目标集合字段）
  draft: FilterRow[];
  onChange: (draft: FilterRow[]) => void; // 任意 draft 变更
  onApply: (draft: FilterRow[]) => void; // 应用 → 父存 active + 关面板
  onCancel: () => void;
};

// 过滤器弹出面板（absolute 定位，父需 relative 容器）
export function FilterPanel({ fields, draft, onChange, onApply, onCancel }: FilterPanelProps) {
  const { t } = useI18n();
  const add = () =>
    onChange([
      ...draft,
      { id: Date.now(), field: fields[0]?.key ?? "", op: OP_BY_GROUP[typeGroup(fields[0]?.type ?? "text")][0][0], value: "" },
    ]);
  const update = (id: number, patch: Partial<FilterRow>) =>
    onChange(draft.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const remove = (id: number) => onChange(draft.filter((f) => f.id !== id));

  return (
    <div
      className="card bg-base-100 w-[34rem] max-h-[70vh] overflow-y-auto shadow-xl border border-base-300 z-50 p-4"
      style={{ position: "absolute", top: "calc(100% + 4px)", right: 0, zIndex: 80 }}
    >
      <div className="flex items-center justify-between mb-3">
        <span className="text-sm font-semibold">{t("Filters")}</span>
        <button type="button" className="btn btn-xs btn-neutral rounded-lg" onClick={add}>
          + {t("Add filter")}
        </button>
      </div>
      {draft.length === 0 ? (
        <p className="text-sm text-base-content/50 py-2">{t("No filters yet.")}</p>
      ) : (
        <div className="space-y-2">
          {draft.map((f) => {
            const meta = fields.find((x) => x.key === f.field);
            const group = typeGroup(meta?.type ?? "text");
            const [v1, v2] = f.value.split(",");
            return (
              <div key={f.id} className="flex items-center gap-2">
                <select aria-label={t("Field")}
                  className="select select-bordered select-sm rounded-lg w-44"
                  value={f.field}
                  onChange={(e) => {
                    const m = fields.find((x) => x.key === e.target.value);
                    update(f.id, { field: e.target.value, op: OP_BY_GROUP[typeGroup(m?.type ?? "text")][0][0] });
                  }}
                >
                  {fields.map((x) => (
                    <option key={x.key} value={x.key}>{x.label}</option>
                  ))}
                </select>
                <select aria-label={t("Operator")}
                  className="select select-bordered select-sm rounded-lg w-28"
                  value={f.op}
                  onChange={(e) => update(f.id, { op: e.target.value })}
                >
                  {OP_BY_GROUP[group].map(([op, label]) => (
                    <option key={op} value={op}>{label}</option>
                  ))}
                </select>
                {isNullOp(f.op) ? (
                  <div className="flex-1" />
                ) : f.op === "between" ? (
                  <div className="flex items-center gap-1 flex-1">
                    <input
                      type={betweenType(meta?.type ?? "text")}
                      className="input input-bordered input-sm rounded-lg flex-1 font-mono"
                      value={v1 ?? ""}
                      onChange={(e) => update(f.id, { value: e.target.value + "," + (v2 ?? "") })}
                    />
                    <span className="text-base-content/50 shrink-0">—</span>
                    <input
                      type={betweenType(meta?.type ?? "text")}
                      className="input input-bordered input-sm rounded-lg flex-1 font-mono"
                      value={v2 ?? ""}
                      onChange={(e) => update(f.id, { value: (v1 ?? "") + "," + e.target.value })}
                    />
                  </div>
                ) : (
                  <input
                    type={betweenType(meta?.type ?? "text") === "datetime-local" ? "text" : betweenType(meta?.type ?? "text")}
                    className="input input-bordered input-sm rounded-lg flex-1 font-mono"
                    value={f.value}
                    onChange={(e) => update(f.id, { value: e.target.value })}
                  />
                )}
                <button type="button" className="btn btn-ghost btn-xs btn-square" onClick={() => remove(f.id)}>
                  <svg xmlns="http://www.w3.org/2000/svg" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            );
          })}
        </div>
      )}
      <div className="flex justify-end gap-2 mt-4 border-t border-base-200 pt-3">
        <button type="button" className="btn btn-ghost rounded-xl btn-sm" onClick={onCancel}>
          {t("Cancel")}
        </button>
        <button type="button" className="btn btn-primary rounded-xl btn-sm" onClick={() => onApply(draft)}>
          {t("Apply")}
        </button>
      </div>
    </div>
  );
}

type SearchBoxProps = {
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  hint?: string;
  minW?: string;
};

// 关键字搜索框（图标 + 宽度随 placeholder 自适应，中文按 2ch 估算）
export function SearchBox({ placeholder, value, onChange, disabled, hint, minW = "35rem" }: SearchBoxProps) {
  const phChars = [...placeholder].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 2 : 1), 0);
  return (
    <div className="flex items-center gap-2">
      <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-base-content/50 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
        <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
      </svg>
      <input
        type="text"
        disabled={disabled}
        className="input input-bordered input-sm rounded-xl disabled:opacity-60"
        style={{ width: `${Math.max(26, phChars + 5)}ch`, minWidth: minW }}
        placeholder={placeholder} aria-label={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint ? (
        <span className="tooltip tooltip-bottom" data-tip={hint}>
          <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4 text-base-content/40 shrink-0 cursor-help" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M9.879 7.519c1.171-1.025 3.071-1.025 4.242 0 1.172 1.025 1.172 2.687 0 3.712-.203.179-.43.326-.67.442-.745.361-1.45.999-1.45 1.827v.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 5.25h.008v.008H12v-.008Z" />
          </svg>
        </span>
      ) : null}
    </div>
  );
}
