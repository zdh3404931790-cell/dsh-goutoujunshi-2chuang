# 兼容性矩阵 — dsh-goutoujunshi 2.0.2-rc.2

本版本同时保留 DeepSeek Harness `0.2.2-rc.5` 兼容范围，并把 `0.3.0-rc.1` 加入精确版本范围。版本声明放宽仅表示允许安装，不等于所有 UI/API 均已完成验收。

## 版本与证据

| Harness / 环境 | 安装声明 | 已有证据 | 当前结论 |
|---|---|---|---|
| `0.2.2-rc.5` | 支持范围内 | 既有版本源码接口核验；本轮本地回归 | 兼容基线，仍需目标 Host 安装验收 |
| `0.3.0-rc.1` | 精确版本支持 | 用户提供的安装报告记载 Host 条目已 `active`；原生清单解析通过 | 核心插件激活有报告依据；Web 设置页未实际渲染，需验收 |
| `0.3.0-rc.2` 及后续版本 | 暂不声明 | 本轮没有对应 Host 测试记录 | 未验证，不承诺兼容 |
| Android Chrome / WebView | 随远端 Host | 响应式 CSS 与客户端工厂本地检查 | 尚未真机验证 |
| iOS Safari / WebView | 随远端 Host | 无设备记录 | 未验证 |
| DSH-Go 旧桥接 | Bridge `0.4.x` 目标 | 用户报告的 bridge `0.4.0`；本轮本地 mock 回归 | 修复清单协议问题，真实 App 仍待验收 |

## 核心接口

`@deepseek-ai/cordis` 声明为 optional peer：在 Harness 内由宿主运行时提供时无需在插件 Profile 重复安装；插件入口使用 Host 注入的 `ctx`，不会自行 import Cordis 包。

Harness Host 使用 `ctx.systemPrompt.section({ name, order, text, interpolate })` 在后续模型请求中读取 Profile 设置。自定义设置页通过 `configForms` 与 `plugins.bundle.config` 槽位挂载；客户端模块现在由 `scripts/build-client.mjs` 生成 `window.__ModuleLoader__.load({ id, factory })` 工厂，并在工厂执行时注册样式。

客户端以 `react` 为 external，由 Host 注入；不要把 `src/client.js` 当作可直接加载的浏览器模块。发布 tarball 中的 `lib/client.js` 才是加载入口。

## DSH-Go 运行边界

- composer actions 只保留 `jsk-mode`；`jsk-kb-save` 已从输入框胶囊移至 message actions，与 `jsk-review` 一起显示在消息操作菜单中。
- 知识保存动作读取已存在消息的 `scope.message`，不再读取输入框草稿；输入框上方不显示“保存知识”胶囊。
- 动作完成后通过 `dshGo.refresh()` 请求刷新，不返回旧版 `refresh: true` 字段。
- 网页设置页新增独立知识库管理模块，条目保存到 Harness 配置档案；DSH-Go 原生“知识库管理”面板在 App 声明支持视图 v2 `form` / `textField` 时提供新增、编辑（单条最多 2,000 字）、复制和删除；超长旧条目仅查看/复制，不允许截断覆盖；未声明时降级为只读列表；Profile 设置和 DSH-Go 本机设置仍是两套数据源，不承诺自动同步。检测到 DSH-Go 桥接时，系统提示注入取 DSH-Go 私有设置；Web 设置页只管理 Harness 配置档案，因此不要在 DSH-Go 环境中通过 Web 页判断本机模式是否开启。
- 文件导入只允许 `.txt`、`.json`、`.md`，单文件上限 2 MiB，导入目录累计上限 20 MiB；同名文件使用唯一名称，不覆盖旧文件。

## 数据与隐私

默认状态目录位于当前运行用户的私有状态目录（`$XDG_STATE_HOME/dsh-goutoujunshi` 或 `~/.local/state/dsh-goutoujunshi`）。可通过 `GOUTOUJUNSHI_LOG_DIR` 显式更改。设置文件使用临时文件加 rename 的原子替换，并保留 `.bak` 备份；若主文件和备份都无法解析，会停止写入并提示，不会静默重置知识库。

旧版 `/sdcard/Download/DSH-Go/goutoujunshi/chatlogs` 只作为读取旧设置的迁移源；聊天原文和截图不会自动复制，也不会继续作为默认新数据目录。Android 文件系统可能不完全遵循 POSIX 权限位，私有目录仍需由宿主应用沙箱保证。

## 仍待完成的验收

1. 在干净 Profile 中用 v2.1.0-rc.1 tarball 安装，确认不需要版本豁免且 Host 条目为 `active`。
2. 在真实 `0.2.2-rc.5` 与 `0.3.0-rc.1` Web UI 打开 Plugins 设置页，测试读取、保存、刷新。
3. 用真实 DSH-Go `0.4.0` 调用胶囊、面板与文件选择能力，确认无 undeclared warning 和 runtime violation；完整重启后确认面板显示 v2.1.0-rc.1，而不是旧 fiber 版本。3.使用真实 DSH-Go`0.4.0`调用胶囊、面板与文件选择能力，确认无 undeclared warning 和 runtime violation；完整重启后确认面板显示 v2.1.0-rc.1，而不是旧 fiber 版本。
4. 在 Android Chrome、Android WebView、目标 App WebView、iOS Safari 上测试深浅主题、键盘遮挡、屏幕旋转和返回栈。
5. 测试安装、更新、卸载、回滚，以及损坏 JSON、备份恢复和大文件拒绝。

本地 `node --check`、smoke 测试及客户端工厂检查不替代上述真实环境验收。

## 版本诊断与热重载限制

`jsk-panel` 与 `jsk-settings` 会显示后端实际加载的插件构建版本。安装器替换 tarball 后，运行中的 Cordis fiber 不一定自动重新加载；若版本标识没有变化，应先完整重启 Host / App，再检查日志。不要仅依据安装器显示的包版本判断运行中的代码版本。
