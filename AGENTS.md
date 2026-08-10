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
