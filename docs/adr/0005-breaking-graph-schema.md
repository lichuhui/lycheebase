# ADR-0005: workflow schema 破坏性升级为 nodes/edges 图结构

日期: 2026-08-26
状态: 已接受

## 背景

workflow_def{name, steps JSON} 为线性步骤列表。DAG 模型需要
nodes/edges 结构。存量数据仅含两条测试工作流。

## 决策

1. 新 schema：`workflow_def(name, graph JSONB)`，graph =
   `{nodes: [{id, action, args, join, run_on_skip}],
     edges: [{from, to, condition?, }], entry: [node_id...]}`
2. **不做数据迁移**：现有线性工作流全部删除（用户确认均为测试数据）
3. 旧 steps 格式不保留适配层；`/workflows/create`、`/workflows/update`
   直接要求新格式，422 校验失败即文档
4. `build_workflow_source` 重写为图编译器（直线代码 + if + gather）

## 后果

- ✅ 零双轨维护成本；校验器/代码生成器/UI 单一实现
- ❌ 外部若已有 steps 格式调用方会 422——当前无外部调用方（内部
  seed 脚本同步更新），接受
- ❌ 未来若有真实客户数据需线性→图转换工具时再补（机械映射简单）

## 备选方案

- 双轨并存(B)：每个新特性实现两遍，违背升级初衷，否决
- 迁移保留(C)：无真实数据，纯成本，否决
