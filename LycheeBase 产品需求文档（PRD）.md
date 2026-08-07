我已完成对 SnackBase 文档、Mountaineer / Iceaxe / Waymark 三个框架的官方文档（含 API Reference、GitHub 源码中的类型定义）、TanStack React 库清单以及 python-ulid 官方文档的逐项核查。以下是完整的重构 PRD。

---

# LycheeBase 产品需求文档（PRD）

**—— 基于 Mountaineer + Iceaxe + Waymark 对 SnackBase 的全面重构**

| 项目   | 内容                                                         |
| ---- | ---------------------------------------------------------- |
| 文档版本 | v1.0（评审稿）                                                  |
| 重构对象 | SnackBase（Python/FastAPI BaaS，~120K LOC，8 个开发阶段）           |
| 目标产品 | **LycheeBase**                                             |
| 技术底座 | Mountaineer（全栈框架）+ Iceaxe（Postgres ORM）+ Waymark（持久化后台工作流） |
| 重构原则 | 全新重写，**不保留任何 FastAPI 兼容降级模式**，无历史数据迁移负担                    |

---

## 1. 背景与目标

### 1.1 背景

SnackBase 是一个 FastAPI 单体 BaaS：自动生成 REST API、多租户行级隔离、SQL 原生 RLS、动态集合与记录、Hook/自定义端点/工作流引擎、React 管理后台（28+ 页面）。其痛点：

- 前后端类型契约靠人工维护，API 胶水代码多；
- 自研后台任务队列、调度器、工作流引擎（F7/F8），可靠性全靠手写；
- Alembic 迁移与 ORM 双轨；SQLite/PostgreSQL 双方言抽象拖慢数据层演进。

### 1.2 重构目标

1. **一套类型贯穿全栈**：Postgres 模型 → Python 服务 → React props 全链路类型化（Mountaineer + Iceaxe 的核心能力）。
2. **后台处理工业化**：用 Waymark 的持久化工作流（编译期确定性校验、无重放恢复、Postgres 单依赖）**整体替换** SnackBase 自研的作业队列（F7.2）、定时任务（F7.3）、Hook 调度（F8.1）与工作流引擎（F8.3）。
3. **Postgres-Only**：Iceaxe 明确 Postgres 原生（官方立场："Postgres only"），放弃 SQLite 方言抽象，把 PG 特有能力（INET/CIDR、JSONB、范围类型、全文检索等）作为一等公民。
4. **统一前端**：管理后台重写为 Shadcn UI + TanStack 类库；**Waymark 自带 Webapp 不再以嵌入/iframe 方式存在，而是迁移重建为统一管理前端中的原生模块**。
5. **主键体系升级**：所有主键由 UUID 更换为 **ULID**（python-ulid）。

### 1.3 非目标（Out of Scope）

- 不提供 FastAPI 兼容降级模式；所有 HTTP 面均在 Mountaineer 约定（Controller/Action）内实现。
- 不设计任何 SnackBase 存量数据/表结构迁移方案（无历史记录）。
- 不支持 SQLite；仅 PostgreSQL 16+。

---

## 2. 总体技术架构

### 2.1 技术栈总表

| 层          | 选型                                                              | 说明                                                                  |
| ---------- | --------------------------------------------------------------- | ------------------------------------------------------------------- |
| 全栈框架       | **Mountaineer**                                                 | 约定式 Controller + 服务端渲染 React + 自动生成的类型化 actions，ASGI 部署             |
| ORM/迁移     | **Iceaxe**                                                      | `TableBase` 类型化模型、类型化查询、从 Python 模型生成迁移（替换 Alembic）                 |
| 后台/工作流     | **Waymark**                                                     | `@workflow`/`@action` 持久化执行，运行于同一 Postgres，无 broker                 |
| 认证         | **mountaineer-auth** 插件 + 自研 OAuth/SAML 扩展                      | JWT Cookie 会话、`require_valid_user`/`require_admin_user`/`peek_user` |
| Python 工具链 | **uv**（包管理）+ **ty**（类型检查）                                       | Mountaineer 官方静态分析指南明确推荐 ty 与 uv 组合                                 |
| 前端 UI      | **Shadcn UI**（基于 Tailwind，经 Mountaineer PostCSSBundler 集成）      |                                                                     |
| 前端数据/交互    | **TanStack Query / Table / Form / Virtual / Charts / Devtools** | 见 §5.9 使用矩阵                                                         |
| 前端检查       | **Biome**（lint+format）+ **oxlint**（补充规则）                        | 替代 ESLint/Prettier                                                  |
| 主键         | **ULID**（python-ulid，含 pydantic extra）                          | 见 §4.1                                                              |
| 数据库        | PostgreSQL 16+（开发用 docker compose）                              |                                                                     |

### 2.2 运行时拓扑

```
                        ┌────────────────────────────────────────────┐
 浏览器/Agent ──HTTPS──▶│  uvicorn (ASGI)                            │
                        │  Mountaineer AppController                 │
                        │  ├─ Admin 页面控制器（SSR React）          │
                        │  ├─ BaaS API 控制器（passthrough actions） │
                        │  └─ SSE 流式推送（AsyncIterator passthrough)│
                        └──────┬─────────────────────────┬───────────┘
                               │ Iceaxe DBConnection      │ 入队 workflow.run()
                               ▼                          ▼
                        ┌─────────────┐          ┌──────────────────────┐
                        │ PostgreSQL  │◀─────────│ waymark-start-workers│
                        │（唯一状态源）│  持久化   │（Rust 运行时+Python   │
                        └─────────────┘  状态读写 │  worker，同库）        │
                                                 └──────────────────────┘
```

单进程 ASGI 应用 + 独立 Waymark worker 池，二者共享同一 Postgres；**不启用** Waymark 自带 Webapp（`WAYMARK_WEBAPP_ENABLED=false`），其功能由统一前端重建（§5.9.5）。

### 2.3 代码组织（Mountaineer 约定 + LycheeBase 扩展）

```
lycheebase/
├── pyproject.toml            # uv 管理；[tool.ty.src] include=["lycheebase"]
├── uv.lock
├── docker-compose.yml        # postgres:16 + app + workers
├── lycheebase/
│   ├── app.py                # AppController 装配与注册
│   ├── config.py             # AppConfig(ConfigBase, AuthConfig, DatabaseConfig)
│   ├── main.py               # ASGI 入口
│   ├── cli.py                # runserver / watch / createdb / migrate-* 脚本
│   ├── models/               # Iceaxe TableBase（系统表，全部 ULID 主键）
│   ├── controllers/          # 页面控制器 + headless API 控制器
│   ├── services/             # 领域服务：规则引擎、Schema 引擎、审计、掩码…
│   ├── workflows/            # Waymark workflows & actions（= WAYMARK_USER_MODULE）
│   ├── migrations/           # Iceaxe 迁移版本
│   └── views/                # React 工程（npm 子项目）
│       ├── package.json      # devDeps: biome, oxlint, typescript
│       ├── biome.json / tsconfig.json
│       ├── app/              # layout.tsx + 各 page.tsx（Next.js 式文件路由约定）
│       └── components/ui/    # shadcn 组件
└── tests/
```

---

## 3. 工程与工具链规范

### 3.1 后端：uv + ty

- `pyproject.toml` 由 uv 管理，锁定文件 `uv.lock`；项目脚本走 `[project.scripts]`（`runserver`、`watch`、`createdb`、`migrate-generate/apply/rollback`，对应 Iceaxe 迁移 CLI 模式）。

- 类型检查采用 **ty**（Mountaineer 官方《Static Analysis》指南原话推荐："We currently recommend ty, Astral's Python type checker. It's fast, integrates cleanly with uv"）：
  
  ```toml
  [tool.ty.src]
  include = ["lycheebase"]
  ```
  
  CI 门禁：`uv run ty check` 必须零错误。

- 测试：pytest + httpx/ASGI 测试客户端；目标对齐 SnackBase 现有测试规模（1,161 测试：705+ 单元 / 317+ 集成 / 50+ 安全）。

### 3.2 前端：Biome + oxlint

- `views/` 为 Mountaineer 约定的嵌套 npm 工程；类型安全由 Mountaineer 构建管线（`uv run build` / `runserver` 渐进编译）+ `tsc --noEmit`（CI 校验）保证。
- **Biome**：统一 lint + 格式化（`biome check .`），**oxlint** 作为高性能补充规则集（如 import/no-cycle、安全规则）。两者均不接管构建，仅做质量门禁。
- `tsconfig.json` 按官方建议开启最严格档位（`strict`、`strictNullChecks`、`noImplicitReturns` 等）。

### 3.3 CI 流水线

```
uv sync --frozen → uv run ty check → uv run pytest
cd views && npm ci && npx biome check . && npx oxlint && npm run typecheck
uv run build（前后端联编，静态分析校验链接与数据访问）
```

---

## 4. 数据层设计（Iceaxe + ULID + PG 原生类型）

### 4.1 主键策略：全面 ULID 化

依据 python-ulid 官方文档：ULID 为 128-bit、**与 UUID 兼容**、26 字符 Crockford base32、字典序=时间序、同毫秒单调递增（默认 `StrictMonotonicPolicy`），并提供 Pydantic 集成与 `to_uuid()`/`ULID.from_uuid()`。

**存储与表示规范：**

| 场景         | 形态                                         |
| ---------- | ------------------------------------------ |
| Postgres 列 | `uuid` 类型（16 字节，索引效率高；128-bit 直接映射保持时间有序性） |
| API/URL/UI | 26 字符规范 ULID 字符串（URL 安全、可排序、可读）            |
| Python 域对象 | `ULID` 对象（python-ulid）                     |

**实现方式（Iceaxe 侧）**：Iceaxe 官方支持 `UUID` 的简单标量子类作为列类型，且 `get_python_to_sql_mapping` 将 `UUID→uuid`。LycheeBase 定义统一桥接：

```python
# lycheebase/models/base.py
from ulid import ULID
from iceaxe import Field

def ulid_pk():
    return Field(primary_key=True, default_factory=lambda: ULID().to_uuid())

class Account(TableBase):
    id: UUID = ulid_pk()          # 存储为 uuid，生成自 ULID
```

在 RenderBase/API 序列化层（Pydantic）统一通过 `ULID.from_uuid(id)` 输出 26 字符串；路径参数解析提供 `UlidPath` 校验器。所有系统表、动态集合记录表、审计日志、API Key、作业 ID 一律采用该策略。

> 文件存储文件名同步从 "UUID-based" 改为 "ULID-based"（路径格式 `account_id/ulid_filename`）。

### 4.2 系统表（Iceaxe TableBase 静态建模）

核心表全部用 `TableBase` 建模（Pydantic 校验 + 类型化查询 + 自动迁移），对应 SnackBase 能力：`accounts`、`users`、`roles`、`permissions`、`role_permissions`、`user_groups`、`group_members`、`collections`（元数据）、`collection_fields`、`collection_rules`、`sql_macros`、`hooks`、`custom_endpoints`、`webhooks`、`webhook_deliveries`、`api_keys`、`audit_logs`、`files`、`email_templates`、`provider_configs`。

- JSON 配置列使用 `Field(is_json=True, explicit_type=ColumnType.JSONB)`（官方支持结构化 Pydantic 模型反序列化）。
- 时间列统一 `PostgresDateTime(timezone=True)`。
- 多租户：所有业务表携带 `account_id`（ULID），服务层强制 account 作用域（保留 SnackBase 的 `account_isolation` 内建钩子语义）。
- **迁移**：Iceaxe 迁移替换 Alembic——`migrate-generate/apply/rollback` 三命令 + 本地 `conn.magic_migrate()`；对 Waymark 自建表使用官方 `ignore_tables=[...]` 参数排除，避免迁移引擎误触外部管理的表（官方迁移指南明确支持）。
- 管理后台保留 **Migrations Viewer** 页面（展示 Iceaxe revision 历史/状态）。

### 4.3 动态集合表（Schema 引擎）

SnackBase 的集合是运行时动态建表，LycheeBase 维持该设计，但底层重写：

- **DDL 引擎**：通过 Iceaxe `DBConnection` 的底层 asyncpg 连接执行参数化 DDL（`conn.conn.execute`，官方 quickstart 明确支持原生 SQL 执行），表名/列名经标识符白名单校验，杜绝注入。
- **DML/查询引擎**：优先用 Iceaxe `select().text()` + `sql()` f-string 工具（官方 Raw SQL 方案，仍带类型转换）；复杂聚合用 `func`/`alias`。
- 每个动态记录表固定列：`id uuid PRIMARY KEY`（ULID 生成）、`account_id uuid`、`created_by uuid`、`created_at/updated_at timestamptz` + 用户定义列。

### 4.4 字段类型体系（含新增 PG 特有类型）

在 SnackBase 原类型（text/number/boolean/datetime/email/url/json/reference/file）基础上，**新增 PostgreSQL 特有字段类型**。依据：已核对 Iceaxe 源码 `iceaxe/sql_types.py` 的 `ColumnType` 枚举，确认以下类型**官方内建支持**（可通过 `Field(explicit_type=ColumnType.X)` 指定、迁移引擎可识别）：

| 分类   | LycheeBase 字段类型                                          | Iceaxe ColumnType      | 校验/UI 控件                                     |
| ---- | -------------------------------------------------------- | ---------------------- | -------------------------------------------- |
| 网络地址 | `inet`                                                   | `INET`                 | IP/网段校验（`ipaddress` 模块）                      |
| 网络地址 | `cidr`                                                   | `CIDR`                 | CIDR 严格校验                                    |
| 网络地址 | `macaddr` / `macaddr8`                                   | `MACADDR` / `MACADDR8` | MAC 格式校验                                     |
| 货币   | `money`                                                  | `MONEY`                | 货币输入                                         |
| 范围   | `int4range` `numrange` `tsrange` `tstzrange` `daterange` | 同名枚举                   | 区间双输入控件                                      |
| 全文检索 | `tsvector` `tsquery`                                     | `TSVECTOR` / `TSQUERY` | 配合 `func.to_tsvector/ts_rank`（官方 `func` 已内建） |
| 其他   | `uuid` `xml` `bit` `interval` `jsonb`                    | 同名枚举                   | 对应控件                                         |

Schema Builder UI 按分类分组展示；查询过滤器按类型分发操作符（如 `inet << / <<= / >>` 通过 Raw SQL 扩展操作符白名单实现）。

---

## 5. 功能模块 PRD

> 每个模块标注【框架特性依赖】并在 §6 统一给出官方文档佐证。

### M1 项目基座与配置

- `create-mountaineer-app` 风格脚手架（uv + Tailwind + vscode 配置），落地 §2.3 目录。
- `AppConfig` 继承 `ConfigBase`（官方全局单例注册、环境变量/.env 读取），合并 `AuthConfig`、`DatabaseConfig`；保留 SnackBase 的配置管理语义。
- 健康检查 `/health`、`/ready`、`/live`：以 headless 控制器的 `@passthrough` 提供。
- 结构化 JSON 日志 + correlation ID 中间件（基于 Mountaineer Logging API）。
- **验收**：`uv run runserver` 一键启动；`ty check` 全绿；三个健康端点可用。

### M2 身份认证与多租户

- **基座**：注册 mountaineer-auth 插件（官方提供 login/signup/logout/密码重置/邮箱验证的预制 React 视图与控制器；JWT Cookie 会话；`peek_user`/`require_valid_user`/`require_admin_user` 依赖；未授权重定向处理）。
- **LycheeBase 扩展**：
  - 多租户账号注册（保留 `XX####` 账号 ID 生成器 F1.13）与单租户模式；
  - OAuth 2.0（Google/GitHub/Microsoft/Apple）与 SAML 2.0（Okta/Azure AD/通用）：实现为专用 Mountaineer 控制器（`/auth/oauth/{provider}/callback` 等），用户模型继承插件 `UserAuthMixin` 并扩展 `account` 关联与 provider 身份表；
  - 多账号归属（user↔accounts 多对多）；
  - **密码哈希差异处理**：插件默认 bcrypt，LycheeBase 要求 Argon2id（OWASP）。实现哈希适配层覆写注册/登录校验路径；若插件未开放覆写点，则复用其 JWT 会话机制、自实现口令流程（列入风险 R2）。
- **验收**：完整登录/注册/重置/验证流；OAuth/SAML 各 provider 集成测试；未登录访问受控页 307 回跳登录。

### M3 动态集合与记录（核心 BaaS 数据面）

| 能力                       | LycheeBase 实现                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------------ |
| 集合 CRUD / Schema Builder | 元数据表 + DDL 引擎；两阶段删除保留                                                                            |
| 自动 CRUD API              | headless API 控制器 passthrough actions（§5.10）                                                      |
| 高级过滤                     | 复用规则引擎语法树，编译为 Iceaxe 条件：`and_/or_` 嵌套、`in_/not_in/like/ilike/is_/is_not`（官方 ComparisonBase 全量支持） |
| 聚合                       | `func.count/sum/avg/min/max` + `group_by` + `having`（官方支持）                                       |
| 游标分页                     | ULID 天然时间有序 → `order_by(id)` + `limit` + 游标比较，性能优于 UUIDv4                                        |
| 引用展开 `?expand=`          | 批量加载（`in_` 批查）避免 N+1                                                                             |
| 批量操作 / 导入导出              | 参数化批量 INSERT/UPDATE/DELETE                                                                       |
| 公共集合匿名读                  | `peek_user` 依赖 + per-operation public 开关                                                         |
| 计算字段                     | 表达式编译为 SQL（Raw SQL 通道，白名单函数）                                                                     |
| PG 特有字段类型                | §4.4 全量落地                                                                                        |

- **验收**：对每种字段类型完成建表→写入→过滤→聚合→导出的集成测试；INET/CIDR 等类型含非法值拒绝用例。

### M4 授权与 RLS

- 保留 SnackBase V2 体系：**集合中心、5 操作（list/view/create/update/delete）、SQL 原生规则编译为 WHERE 子句**、字段级可见性、PII 掩码（6 类）、SQL 宏（`@has_role`、`@owns_record` 等，5s 超时 + 回滚测试模式）、组管理。
- 实现：规则 AST → Iceaxe 条件树（`and_/or_/not`）或 Raw SQL 片段（`sql()` 安全插值）；宏在编译期展开为受控表达式。
- 审计：GxP 级审计日志表（ULID 主键、时间有序，天然适配归档分区），管理后台审计页支持过滤/导出/PII 掩码。
- **验收**：50+ 安全测试全量移植；越权访问（跨租户、字段级、掩码绕过）用例必须通过。

### M5 可扩展性与自动化（Waymark 重写）

SnackBase F8 三件套全部迁移到 Waymark：

1. **API-Defined Hooks（F8.1）**：事件钩子的同步部分保持进程内管线（时间戳、account_isolation、created_by、audit_capture）；异步动作（发通知、调外部 API）封装为 `@action`，由钩子触发 `workflow.run()`。触发类型映射：`event` → 数据事件入队；`schedule` → Waymark cron 调度工作流；`manual` → API action 显式 `run()`。

2. **Custom Endpoints（F8.2）**：`/api/v1/x/{slug}/{path}` 分发保留；动作执行管线中的每个步骤为 `@action`，整条管线编译为动态生成的 `@workflow`，获得 30s 超时（`timeout=timedelta(seconds=30)` 逐调用设置）、重试、执行历史持久化。

3. **Workflow Engine（F8.3）**：有向图步骤 → Waymark 持久化控制流；`wait_delay` → 持久化 `await asyncio.sleep()`（官方：可跨越重启的 durable sleep）；webhook 触发 → 专用接收集合器；实例级日志/取消/状态跟踪由 Waymark Postgres 状态直接查询。

4. **Outbound Webhooks**：投递 = 带 `RetryPolicy(attempts=N, exception_types=["ConnectionError","TimeoutError","ActionTimeout"], timeout=...)` 的 `@action`，重试与投递日志天然持久化。
   
   > ⚠️ 官方声明 Waymark 处于 alpha：`backoff_seconds` 已被解析持久化但**尚未执行退避**（retries 立即发起）。缓解：对需要退避的外部投递，在 action 内显式 `await asyncio.sleep(...)`（官方给出的过渡方案）。
- **验收**：进程崩溃重启后工作流从中断点恢复（不重放已完成步骤）；注册期确定性校验拒绝非确定性调用并给出修复提示。

### M6 后台作业与调度

- SnackBase 自研作业队列（F7.2）与定时任务（F7.3）**整体删除**，由 Waymark 承接：
  - 作业 = `@action`（参数经 Pydantic 序列化往返 Postgres，失败/重试/超时逐调用配置）；
  - 定时任务 = Waymark 计划工作流（cron）；
  - worker 池 = `waymark-start-workers`（Rust 运行时，`WAYMARK_DATABASE_URL` + `WAYMARK_USER_MODULE` 环境变量配置）。
- **验收**：单 Postgres 下作业吞吐与队列深度可观测（统一前端 Workers 视图，§5.9.5）。

### M7 实时更新

- SnackBase 的 WebSocket + SSE 收敛为 **Mountaineer 流式响应**：`@passthrough` + `AsyncIterator[Model]`（官方原生支持服务端流与前端 `for await` 类型化消费），用于 CRUD 变更实时推送。
- 范围变更：WebSocket 端点移除（见 §7 范围变更）。
- **验收**：记录 CRUD 后订阅客户端在 1s 内收到类型化事件。

### M8 文件存储

- 保留系统级 provider 选择（local 默认 / S3），账户作用域路径，文件名 ULID 化；大小（默认 10MB）与 MIME 校验。
- Azure Blob / GCS 维持 SnackBase 的 "planned" 状态。

### M9 统一管理前端（Shadcn UI + TanStack）

**总体形态**：所有页面经 Mountaineer 文件路由约定（`app/**/page.tsx` + `layout.tsx` 链式布局）SSR 首屏；交互层使用 Shadcn 组件 + TanStack 无头原语；服务端状态经 `useServer()` 注入，**跨页异步数据与缓存交给 TanStack Query 包装 passthrough actions**。

**TanStack 使用矩阵（合理选用，非全家桶堆砌）：**

| TanStack 库   | 使用场景                                                             |
| ------------ | ---------------------------------------------------------------- |
| **Query**    | 记录浏览器分页/过滤、审计日志、聚合分析等 passthrough 拉取的缓存、失效与重试                    |
| **Table**    | 记录网格、用户/角色/权限矩阵、API Keys、Hook/端点/工作流列表、Waymark 调用列表              |
| **Form**     | Schema Builder 字段表单、规则编辑器、Webhook/邮件模板/Provider 配置等类型安全表单        |
| **Virtual**  | 大结果集记录网格、执行日志与审计流的虚拟化渲染                                          |
| **Charts**   | Dashboard 指标、聚合查询（Analytics 页 group-by 构建器）可视化                   |
| **Devtools** | 开发环境调试面板                                                         |
| Router       | **不采用**——页面路由归 Mountaineer 服务端所有，避免双路由系统漂移（正是 Mountaineer 解决的问题） |

**页面清单（对齐 SnackBase 28+ 页）**：Dashboard、Accounts、Users、Roles、Permissions（矩阵视图）、Collection Builder、Records Browser、Groups、Macros（含测试执行）、Migrations Viewer（Iceaxe 版）、Audit Logs、Configuration、Email Templates、API Keys、Hooks、Custom Endpoints、Workflows、Webhooks、Scheduled Tasks、Analytics + 登录/注册等认证页（插件预制视图起步，逐步 Shadcn 化）。

**M9.5 Waymark Webapp → 统一前端迁移（重点）**  
官方 Webapp 的功能面（已核对官方文档）：调用列表（结构化搜索 `AND/OR/引号/括号`、状态/版本/耗时/分页）、运行详情（编译后的执行图实时状态、执行时间线、每次尝试的输入/输出/异常/日志、一键 Requeue、导出 JSON）、Workers 吞吐视图（actions/s、队列深度/延迟）、Schedules 管理（暂停/恢复/删除）。  
**迁移方案（重建而非嵌入）：**

1. 关闭内置 Webapp（`WAYMARK_WEBAPP_ENABLED` 不设置/置 false），消除 24119 端口无认证暴露面；

2. LycheeBase 与 worker 共享同一 Postgres → 新建**只读**数据访问层，经 Iceaxe 原生 SQL（`text()`）查询 Waymark 运行时表，重建"调用列表 / 运行详情（执行图+时间线+尝试历史+JSON 导出）/ Workers 统计"；

3. 调度管理（暂停/恢复/删除/新建 cron）走 Waymark **官方 Python Scheduling API**（在 Mountaineer actions 内调用），不直接改库；

4. 全部视图用 Shadcn + TanStack Table/Virtual/Query 实现，纳入 LycheeBase 权限体系（仅管理员可见），顺带解决官方 Webapp "无内建认证" 的安全缺口。
- **验收**：在管理后台可复现官方 Webapp 的全部观测与管理操作；Waymark 端口不外露。

### M10 公共 BaaS API（无 FastAPI 降级）

- 全部机器面 API 以 **headless API 控制器**实现：URL 前缀 `/api/v1/...`，能力全部经 `@passthrough`（读/写均为类型化 JSON POST 动作，浏览器网络面板可审计，载荷由 Pydantic 校验）；`render()` 仅返回最小载荷（如 API 说明页/404）。
- JWT Bearer 与 API Key（前缀由 `sb_sk_` 改为 **`lb_sk_`**，SHA-256 存储、过期/吊销）认证以 Mountaineer 依赖注入实现。
- 限流（IP/用户维度、按端点可配、超管绕过）与安全响应头（HSTS/CSP/Permissions-Policy）以中间件实现。
- **验收**：150+ 端点全量回归；OpenAPI 风格文档页由专用控制器生成。

---

## 6. 框架特性确认矩阵（要求 6）

| #   | PRD 使用的特性                                                                                                                                 | 框架          | 官方佐证（已实际查阅）                                                       | 结论                                |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------- | --------------------------------- |
| 1   | Controller（url/view_path/render）+ RenderBase 类型化载荷 + 路径/查询参数 FastAPI 校验 + `Depends` 注入                                                    | Mountaineer | Views & Layouts、Quickstart 指南                                     | ✅                                 |
| 2   | `@sideeffect`（含 `reload` 精准刷新、experimental AST 重载）/ `@passthrough`（含返回模型）                                                                 | Mountaineer | Actions 指南                                                        | ✅                                 |
| 3   | 流式响应 `AsyncIterator`（实时推送 M7）                                                                                                             | Mountaineer | Actions 指南"Streaming Responses"                                   | ✅（仅 passthrough 支持，符合设计）          |
| 4   | `layout.tsx` 链式布局、LayoutControllerBase、`'use client'` 客户端边界                                                                               | Mountaineer | Views & Layouts 指南                                                | ✅                                 |
| 5   | **ty** 类型检查 + uv 集成；tsc 严格模式                                                                                                              | Mountaineer | Static Analysis 指南官方推荐                                            | ✅                                 |
| 6   | PostCSS/Tailwind 构建（Shadcn 前提）                                                                                                            | Mountaineer | PostCSS & Tailwind 指南（官方目录含 `custom_builders=[PostCSSBundler()]`） | ✅                                 |
| 7   | mountaineer-auth：登录/注册/登出/重置/邮箱验证预制流、JWT Cookie、`require_valid_user`/`require_admin_user`/`peek_user`、未授权重定向                              | Mountaineer | Auth 插件指南                                                         | ✅（⚠️ 哈希为 bcrypt，见 R2）             |
| 8   | ConfigBase 全局配置单例、env 驱动                                                                                                                  | Mountaineer | Config API Reference                                              | ✅                                 |
| 9   | 类型化查询：`==/!=/>/</>=/<=`、`and_/or_`、`in_/not_in/like/ilike/is_/is_not`、`order_by/limit/offset/join/for_update/distinct_on`                 | Iceaxe      | Selects 指南 + Queries API                                          | ✅                                 |
| 10  | 聚合 `func.count/sum/avg/min/max` + `group_by` + `having`；`alias` 类型化 Raw SQL                                                               | Iceaxe      | Selects 指南                                                        | ✅                                 |
| 11  | Raw SQL 通道 `select().text()` + `sql()` 防注入插值（动态表 DML）                                                                                     | Iceaxe      | Selects 指南"Raw SQL"                                               | ✅                                 |
| 12  | `Field(explicit_type=ColumnType.X)`；**ColumnType 枚举含 INET、CIDR、MACADDR、MACADDR8、MONEY、范围类型、TSVECTOR/TSQUERY、UUID、JSONB、BIT、XML、INTERVAL** | Iceaxe      | Fields API + 源码 `iceaxe/sql_types.py`（逐行核对）                       | ✅                                 |
| 13  | JSONB 结构化字段（Pydantic 模型直存）、`PostgresDateTime(timezone=True)`、UUID 标量子类                                                                    | Iceaxe      | Tables 指南 + Fields API                                            | ✅                                 |
| 14  | 迁移：generate/apply/rollback CLI、`magic_migrate()`、`ignore_tables`（排除 Waymark 表）、autocast 类型变更                                              | Iceaxe      | Migrations 指南                                                     | ✅                                 |
| 15  | asyncpg 原生执行（动态 DDL）                                                                                                                      | Iceaxe      | Quickstart 指南                                                     | ✅                                 |
| 16  | `@workflow`/`@action` 双原语；编译期确定性校验（非确定性调用注册即拒）；无重放恢复；durable `asyncio.sleep`；`asyncio.gather` 扇出（强制 `return_exceptions=True`）             | Waymark     | Workflows & Actions、Quickstart 指南                                 | ✅                                 |
| 17  | `RetryPolicy(attempts, exception_types, timeout)` 逐调用；`ActionTimeout` 语义                                                                  | Waymark     | Retries & Timeouts 指南                                             | ✅（⚠️ `backoff_seconds` 尚未执行，见 R1） |
| 18  | action 级 `Depends` 依赖注入（与 Mountaineer 同一 DI）                                                                                              | Waymark     | Workflows & Actions 指南                                            | ✅                                 |
| 19  | cron 计划工作流 + Scheduling API（暂停/恢复/删除）                                                                                                     | Waymark     | Workflows 指南提及 cron；Scheduling 指南/API 在官方目录                       | ✅                                 |
| 20  | 单包部署：`uv add waymark` + `WAYMARK_DATABASE_URL`/`WAYMARK_USER_MODULE` + `waymark-start-workers`（Rust 运行时）                                  | Waymark     | Quickstart 指南                                                     | ✅                                 |
| 21  | 内置 Webapp 功能面（调用列表/运行详情/Workers/Schedules、24h GC 保留期、无内建认证）——作为 M9.5 重建蓝本                                                                 | Waymark     | Webapp 指南                                                         | ✅（据实重建，不嵌入）                       |
| 22  | ULID：128-bit UUID 兼容、26 字符、时间字典序、同毫秒单调、`to_uuid()/from_uuid()`、Pydantic 集成、CLI                                                            | python-ulid | 官方文档                                                              | ✅                                 |
| 23  | TanStack React 可用库：Query/Table/Form/Virtual/Charts/Store/Devtools 等                                                                       | TanStack    | tanstack.com/libraries/react                                      | ✅                                 |

---

## 7. 相对 SnackBase 的范围变更

| 变更                                                               | 说明                             |
| ---------------------------------------------------------------- | ------------------------------ |
| ❌ 移除 "复杂场景降级为 FastAPI 兼容模式"                                      | 全部能力在 Mountaineer 约定内实现（要求 1）  |
| ❌ 移除 SQLite 支持                                                   | Iceaxe Postgres-only；方言抽象层整体删除 |
| ❌ 移除自研作业队列/调度器/工作流引擎                                             | 由 Waymark 承接（F7.2/F7.3/F8.3）   |
| ❌ 移除 Alembic                                                     | Iceaxe 迁移体系                    |
| ❌ WebSocket 端点                                                   | 收敛为流式 passthrough（SSE 式类型化流）   |
| 🔄 主键 UUID → ULID；文件名 UUID → ULID；API Key 前缀 `sb_sk_` → `lb_sk_` |                                |
| 🔄 前端检查 ESLint/Prettier → Biome + oxlint                         |                                |
| ➕ 动态集合新增 PG 特有字段类型（INET/CIDR 等）                                  |                                |
| ➕ Waymark 运维控制台并入统一前端                                            |                                |

---

## 8. 风险与缓解

| #   | 风险                                               | 等级  | 缓解                                                                        |
| --- | ------------------------------------------------ | --- | ------------------------------------------------------------------------- |
| R1  | Waymark 为 alpha：`backoff_seconds` 已解析但未执行退避      | 中   | 按官方过渡方案在 action 内显式 sleep；版本锁定；跟踪上游 enforcement 进度                        |
| R2  | mountaineer-auth 默认 bcrypt，与 Argon2id 要求冲突       | 中   | 优先覆写哈希适配层；不可覆写则复用其 JWT 会话 + 自实现口令流（工作量已计入 M2）                             |
| R3  | 统一前端重建 Waymark 视图需读取其内部表，schema 非公开稳定 API        | 中   | 只读访问 + 启动时 schema 探测与版本校验；探测失败自动降级为"仅调度管理（走官方 API）"；写操作一律走 Scheduling API |
| R4  | BaaS 机器 API 需适配 Mountaineer 的 view-controller 约定 | 低   | headless API 控制器模式（§5.10）；以约定固化并纳入静态分析                                    |
| R5  | Iceaxe 无一等 ULID 列类型                              | 低   | UUID 列 + ULID 桥接层（§4.1）集中封装，单点维护                                          |
| R6  | 动态 DDL 绕过 TableBase 静态校验                         | 中   | 标识符白名单 + DDL 引擎独立测试矩阵 + 迁移 `ignore_tables` 隔离                             |

---

## 9. 里程碑

| 里程碑         | 内容                                          | 完成定义                           |
| ----------- | ------------------------------------------- | ------------------------------ |
| **M0（1 周）** | 脚手架、uv+ty+Biome+oxlint 门禁、docker compose、CI | 全门禁绿；hello 控制器 SSR 通过          |
| **M1（2 周）** | 基座 + 认证（含 OAuth/SAML）+ 多租户                  | M2 验收项全过                       |
| **M2（3 周）** | 动态集合/记录 + 查询引擎 + PG 特有类型 + ULID 全量落地        | M3 验收项全过（含每类型集成测试）             |
| **M3（2 周）** | RLS/字段级权限/掩码/宏/审计                           | 安全测试移植 100% 通过                 |
| **M4（3 周）** | Waymark 化：hooks/端点/工作流/webhooks/调度          | 崩溃恢复与确定性校验验收通过                 |
| **M5（3 周）** | 统一前端 28+ 页面（Shadcn+TanStack）+ Waymark 控制台重建 | M9/M9.5 验收项全过                  |
| **M6（2 周）** | BaaS API 全量回归、限流/安全头、实时流、文件存储、性能与观测         | 150+ 端点回归通过；测试数对齐 SnackBase 基线 |

---

## 10. 附录：关键实现样例

**A. 类型化控制器（管理页）**

```python
class RecordsRender(RenderBase):
    collection: CollectionMeta
    rows: list[RecordDTO]          # ULID 已序列化为 26 字符串

class RecordsController(ControllerBase):
    url = "/admin/collections/{collection_id}/records"
    view_path = "/app/admin/records/page.tsx"

    async def render(self, collection_id: ULID,
                     user: User = Depends(require_valid_user),
                     db: DBConnection = Depends(DatabaseDependencies.get_db_connection),
                     ) -> RecordsRender: ...

    @sideeffect(reload=(RecordsRender.rows,))
    async def update_record(self, payload: UpdateRecordRequest, ...) -> None: ...
```

**B. 动态集合创建 INET/CIDR 列（DDL 引擎）**

```python
await db.conn.execute(
    f'ALTER TABLE {ident(table)} ADD COLUMN {ident(field.name)} inet',  # 或 cidr
)
```

**C. Webhook 投递工作流（Waymark）**

```python
@action
async def deliver(url: str, payload: dict,
                  http: Annotated[HttpClient, Depends(get_http)]) -> int:
    resp = await http.post(url, json=payload)
    resp.raise_for_status()
    return resp.status_code

@workflow
class WebhookDelivery(Workflow):
    async def run(self, hook_id: str, url: str, payload: dict) -> int:
        return await self.run_action(
            deliver(url, payload),
            retry=RetryPolicy(attempts=5,
                              exception_types=["ConnectionError", "TimeoutError", "ActionTimeout"]),
            timeout=timedelta(seconds=30),
        )
```

---

**结论**：SnackBase 的全部既有能力均可在 Mountaineer + Iceaxe + Waymark 的官方特性面内找到对应实现路径（§6 已逐条核验），且新栈在类型安全、后台可靠性、运维面统一性上显著优于原架构。唯一需要工程化兜底的是 Waymark alpha 的退避缺失（R1）与 mountaineer-auth 哈希算法差异（R2），均已有明确缓解方案。建议按 §9 里程碑启动 M0。
