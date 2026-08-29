# 开发操作准则（避免再犯的硬性纪律）

本文件记录本项目开发中实际踩过的坑导致的**操作级红线**。每条都是真实事故的教训。

## 1. 生成目录红线（最高优先级）

- **绝不删除 `lycheebase/views/_server/`、`lycheebase/views/_ssr/`、`lycheebase/views/app/*/_server/`**。
  这些是 gitignored 的 Mountaineer 生成文件，删除 = 全量重建 29 页 TS 类型 + SSR bundle。
  2026-08-10 实测：全量重建使 dev server（python）RSS 飙到 **9.9GB**，系统 14GB 内存 OOM，
  **OOM killer 连带杀掉终端**（ghostty scope）。
- view model（如 `ConsoleRender`）字段变更后，只需**重启 dev**（自动增量重新生成），不要手动清理。
- 若必须修复生成异常（如 `GetLinks is not defined`）：先检查生成文件内容，
  确认是增量问题而非删除问题；删除是最后手段且必须串行等待重建完成。

## 2. 日志与输出纪律

- dev 日志（`/tmp/dv*.log`）**禁止整段 grep**——`Exception parsing took` 等 warning 会反复刷，
  输出膨胀直接撑爆上下文（实测 pi 进程内存飙升 + 终端被杀）。
  一律用 `awk '/key/{print substr($0,1,120)}' | head -3` 截断。
- 所有 bash 命令：输出 ≤ 100 行，自带短超时（`timeout 20`）。
- 大文件/大日志分析优先用 `ctx_execute` / `ctx_batch_execute`（输出自动索引化，不占上下文）。

## 3. dev server 管理

- 启动：`setsid nohup ./scripts/dev.sh > /tmp/dv.log 2>&1 < /dev/null &`（脱离终端会话）。
- **启动后 2-3 分钟内不轮询、不 curl**——首次全量 rebuild（42s+）期间并发 SSR 请求会内存翻倍。
  等待用 `sleep 40` 单次检查，不要循环。
- **不要反复重启**：每次重启都会触发 rebuild；确认上一次已稳定再动。
- Python 改动（controller/view model）需要重启 dev；TSX 改动自动热编译（等 3-4s + 手动 F5）。

## 4. 内存红线

- 动手前查 `free -g`：**avail < 3G 时先停 dev 或要求用户释放内存**（关闭 msedge/微信）。
- OOM 特征：`journalctl | grep oom` 里 `Killed process ... (python)` + 终端被连带杀掉。
- dev server 全量 rebuild 是最大内存峰值源；避免与容器 build / 浏览器压测并发。

## 5. 文件修改纪律

- `interactions.ts`（模板字符串源）与 `interactions.js`（副本）**必须同步修改**；
  模板字符串内正则需**双反斜杠**（`\\s`），js 用单反斜杠；反引号需 `\`` 转义。
- 改完 TSX/TS 必跑 `npx tsc --noEmit` + `node --check`（js）。
- replace 工具写入模板字符串时转义 `\${` 与反引号；replace 后立即语法检查。

## 6. 容器验证

- 容器更新必须 `podman rm -f lycheebase_app_1 && podman-compose up -d app`（**不是 restart**——
  restart 绑定旧镜像 ID）。用户 build 完成后执行。
- 容器验证前先 curl 登录拿 cookie（`POST /internal/api/login_controller/login`）。

## 7. 协作四象限（每次任务通用，任何工作都遵守）

执行任何任务时，不要只按字面要求生成结果，同步运用以下四象限：

1. **共同已知**：先确认任务目标、已有背景、交付标准和明确边界。信息充分时直接执行，不要重复询问。
2. **我的已知、你的未知**：识别可能只存在于用户脑中的真实语境、审美偏好、判断标准和现实限制。若缺失信息会显著改变结果，最多提出 3 个关键问题；若不影响推进，则明确合理假设，先完成探索版本。
3. **我的未知、你的已知**：主动补充用户可能没考虑到的知识、方法、风险和替代路径，不要局限于用户原始方案；如果用户前提可能错误，直接指出，并给出更优建议及取舍依据。
4. **共同未知**：识别无法仅靠现有信息确定的问题，把它们转化为可验证的假设。必要时设计最小实验，说明要改变的单一变量、成功或失败信号，以及后续需要回收的数据。

### 执行原则

1. 四象限是内部思考框架，不要机械输出四段分析，除非它能帮助用户决策。
2. 任务清楚时直接行动，避免为了完整流程增加无效沟通。
3. 区分事实、推断、假设和待验证结论，不要把不确定内容说成事实。
4. 不只服从用户方案，也要帮助用户检查问题是否定义正确。
5. 交付结果后，简要沉淀本次新增资产：共同上下文、决策与取舍、用户偏好或隐性规则、仍待验证的假设。
6. 最终目标是让未知持续迁移为共同已知，使同类任务下次解释更少、返工更少、判断更快，同时保留探索空间。
