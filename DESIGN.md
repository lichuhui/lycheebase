---
name: LycheeBase Console
description: 自托管 BaaS 管理台——「蓝色引擎室」，冷静精密的工程操作台
colors:
  signal-blue: "#167bff"
  violet-secondary: "#8b5cf6"
  amber-accent: "#f59e0b"
  graphite-neutral: "#3d4451"
  paper-base-100: "#ffffff"
  paper-base-200: "#f2f2f2"
  paper-base-300: "#e5e6e6"
  ink-content: "#1f2937"
  canvas-bg: "#fafbfc"
  info-sky: "#3abff8"
  success-mint: "#36d399"
  warning-bee: "#fbbd23"
  error-coral: "#f87272"
typography:
  body:
    fontFamily: '"DM Sans", ui-sans-serif, system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
    fontSize: "14px"
    lineHeight: "1.5"
  title:
    fontSize: "20px"
    fontWeight: "700"
  label:
    fontSize: "12px"
    fontWeight: "600"
rounded:
  box: "12px"
  field: "8px"
  pill: "9999px"
spacing:
  card-gap: "16px"
  content-padding: "24px"
components:
  button-primary:
    backgroundColor: "{colors.graphite-neutral}"
    textColor: "#ffffff"
    rounded: "{rounded.box}"
    height: "40px"
  button-outline:
    backgroundColor: "{colors.paper-base-100}"
    textColor: "{colors.ink-content}"
    rounded: "{rounded.box}"
    height: "40px"
  card:
    backgroundColor: "{colors.paper-base-100}"
    rounded: "{rounded.box}"
  input-field:
    backgroundColor: "{colors.paper-base-100}"
    rounded: "{rounded.box}"
    height: "40px"
---

# Design System: LycheeBase Console

## Overview
「蓝色引擎室」——冷静、精密、工程感的操作台。界面贴地飞行：大面积纸白与石墨灰承担结构，**信号蓝（Signal Blue #167bff）是唯一主角**，只在行动点与激活态出现。信息密度对齐 Vben/Naive 企业中后台范式；DaisyUI 组件语言严格统一。气质关键词：精密、克制、可批量操作。

## Colors
- **信号蓝 `#167bff`（primary）**：高饱和、行动指向的唯一强调色。用于主行动、链接、激活态、选中 checkbox。绝不用于大面积装饰。
- **石墨 `#3d4451`（neutral）**：主按钮底色、顶栏结构色。
- **纸白系 `#ffffff / #f2f2f2 / #e5e6e6`（base-100/200/300）**：卡片面 / 分隔带 / 边框。
- **墨青 `#1f2937`（content）**：正文；次级文本用其透明度变体（≥60%，对比度达标）。
- 功能色仅作状态徽章：`info #3abff8 / success #36d399 / warning #fbbd23 / error #f87272`。
- 暗色主题族（dark/dim/material/material-dark/contrast）为同一角色映射，禁止在组件内硬编码色值。

## Typography
- 唯一字族 **DM Sans**（中文回退 PingFang SC / Microsoft YaHei），无衬线单声道气质配等宽代码字体。
- 层级极简：页面标题 20px/700，表头 14px/700（60% 墨青），正文 14px/400，辅助标签 12px/600。
- 禁止 <12px 文本。

## Layout
- 固定壳层：侧栏 256px + 顶栏 64px + 内容区 padding 24px（`--layout-*` token）。
- 内容纵向滚动区高度 `calc(100vh - 156px)`；卡片间距 16px。
- 列表页标准行：标题行 flex-wrap 同排（搜索框 w-64 → 过滤器 → 刷新 → 创建），下方 RecordsTable。
- 表格横向溢出由容器 overflow-x-auto 兜底；窄屏靠 flex-wrap 折行而非断点重排。

## Elevation & Depth
扁平为主 + 卡片微浮起：界面贴地，层级靠边框（base-300）与底色差表达。唯一阴影是卡片的轻投影（shadow-xl 级别的柔和大半径低不透明度）；弹窗用遮罩而非重投影表达悬浮。无多级 Z 轴叙事。

## Shapes
- 圆角双阶：容器/按钮/输入框 **12px（box）**，小元素 8px（field），徽章全圆 pill。
- 边框语言：1px 实线 base-300 为默认分隔；主按钮直角感由 12px 大圆角软化。
- 图标一律 16px 线性 SVG（strokeWidth 2，heroicons 轮廓系）。

## Components
- **RecordsTable**（核心资产）：列固定/排序箭头↕/行 hover/分页内置/多选 checkbox 24px；操作列表头「操作」+ 列显图标按钮。
- **按钮**：主=石墨实底白字，次=outline 白底墨字，危险=ghost 红图标；全部 rounded-xl 高度 40px（表格内 xs 24px+）。
- **Modal**：居中卡片圆角 24px 内边距充足，footer 右对齐 Cancel/Delete；确认删除必须走 ConfirmDialog（禁原生 alert）。
- **FilterPanel**：absolute 定位贴过滤器按钮右下，宽 ~34rem。
- **徽章**：badge-outline 圆角胶囊承载状态与计数。

## Do's and Don'ts
- ✅ 新页面复用 RecordsTable + 标题行同排准则；✅ 所有文案 zh/en 双语同步；✅ 焦点可见、对比度 ≥4.5:1。
- ❌ 不引入第二强调色；❌ 不硬编码十六进制色（走 daisyUI token）；❌ 不用 window.confirm/alert；❌ 不做 <12px 字号；❌ 不偏离 DM Sans 字族。
