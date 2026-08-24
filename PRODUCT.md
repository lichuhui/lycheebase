# Product <!-- impeccable:product-schema 1 -->

## Platform
web

## Users
开发者/技术团队：自建后端时用 LycheeBase 替代 Supabase/Firebase——通过管理台管理数据集合、权限、自动化与 API。次要场景：团队成员通过管理台做日常数据操作（记录增删改查、成员管理）。

## Product Purpose
自托管 BaaS（Backend-as-a-Service）：数据集合管理、记录 CRUD、权限/角色、用户组、API 密钥、SQL 宏、自动化工作流。成功 = 开发者能快速搭起带完整管理台的后端，数据完全自有。

## Positioning
SQL 宏（Macros）：直接写 SQL 定义业务查询/动作——这是同类产品（Supabase/Firebase）无法真实复制的核心机制。配合全自托管（podman/Postgres）实现数据不出内网。

## Operating Context
- 管理台运行于 dev(5013)/容器(5006)，Postgres 容器 5433 为唯一数据源
- 页面布局复刻 Vben（https://naive.vben.pro/）的结构范式：左侧导航 + 顶栏 + 卡片式内容区

## Capabilities and Constraints
技术约束（不可动摇）：
- Postgres-only + ULID 主键；无外键约束的元数据表按序手动清理
- 技术栈：Mountaineer + Iceaxe + Waymark（Python↔TSX 同构，端到端类型安全）
- 组件严格使用 DaisyUI 设计语言（daisyUI + Tailwind）

管理台布局准则（已定稿，新页面/重构必须遵循）：
- RecordsTable：列固定（localStorage `lb_pin_*`）/列显示（`lb_hide_*`）/表头排序/分页内置
- 搜索框 + 过滤器 + 刷新 + 创建按钮同排标题行（flex-wrap）
- 操作列表头「操作」文字 + 列显示图标按钮（仅图标）
- 多选删除（有删除实体的页）；时间统一 YYYY-MM-DD HH:MM:SS
- FilterPanel absolute 定位贴过滤器按钮右下

已确认未决事实：
- group_membership 无唯一约束，存在重复 membership 脏数据（qa-team 3 条重复 admin）——待加约束清理

## Brand Commitments
- 名称 LycheeBase / 荔枝意象；现有 lychee.css 设计语言延续，不追求激进改版
- 中英双语（zh/en i18n）是长期承诺：所有新页面必须双语（i18n.tsx 字典补键）
- API 向后兼容承诺：已发布接口不做破坏性变更，字段只增不改，废弃须提前一个版本周期公告
- 隐私与无追踪底线：永不内嵌第三方统计/广告脚本，用户数据不出自有 Postgres 基础设施

## Evidence on Hand
- 管理台 29 页全部落地并按宏页准则重构完成（accounts/api_keys/groups/roles/permissions/users 等）
- SQL 宏引擎可用（engine.compile 测试通过），宏页含 Test/Edit/Delete 操作
- 无正式营销素材、客户案例或基准测试——未来 UI 工作不得虚构此类内容

## Product Principles
1. 开发者效率优先：管理台一切交互为「快、准、可批量」服务
2. 数据主权：所有能力建立在用户自有 Postgres 之上，不引入外部依赖
3. 一致性即品质：新页面严格复用既有布局准则与组件，不做特例
4. 双语同源：任何文案改动 zh/en 同步，缺键视为 bug
5. 类型安全的端到端：UI 改动必过 tsc，接口变更保持向后兼容

## Accessibility & Inclusion
新组件须满足 WCAG 2.1 AA：键盘可完整操作、焦点可见、对比度达标。已知欠账候选：30 个 input 缺 aria-label、11px 小字体对比度。
