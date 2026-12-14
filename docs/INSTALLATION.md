# 安装指南（v2.1.0-rc.1）

本版目标宿主是 DeepSeek Harness `0.2.2-rc.5`，安装范围为 `>=0.2.2-rc.5 <0.3.0-0` 或精确版本 `0.3.0-rc.1`。先确认运行中的 Harness 版本准确落在上述范围内，不要只根据手机系统版本或 App 版本判断。

## 推荐：tarball 安装

优先使用发布包 tarball，而不是把工作区目录直接交给 `dsh plugin add .`。本地目录在 pnpm 下可能被安装为 `link:`，被链接包的依赖不会像普通包一样完整安装，容易导致 `@deepseek-ai/schemastery` 等模块无法解析。

先在插件根目录构建并打包：

```sh
npm run build
npm pack
```

然后安装生成的 `.tgz`：

```sh
dsh plugin --profile web add ./dsh-goutoujunshi-2.1.0-rc.1.tgz
```

安装后必须检查 Host 条目为 `active`，仅看到 pnpm 安装成功不代表插件已激活。

## GitHub 安装

仓库公开发布后，可按 Harness 的 Git Bundle 安装方式使用：

```sh
dsh plugin --profile web add github:<OWNER>/<REPOSITORY>
```

如仓库使用 monorepo 子目录，需要按 pnpm 支持的 Git 子目录规格指向实际插件包目录。本次交付不代表 GitHub 仓库已发布。

## npm 安装

只有当维护者将 `dsh-goutoujunshi@2.0.2-rc.2` 发布到 npm 后才可使用：

```sh
dsh plugin --profile web add dsh-goutoujunshi
```

本次提供的是 ZIP 和本地 tarball，不代表 npm 已发布或官方插件市场已上架。

## Harness 插件管理器

Web UI 中打开 Plugins 页面，可使用 Add plugin 添加能够被当前 Host 包管理器访问的 npm 或 Git 包。若手上只有本地 ZIP/tarball，优先通过 CLI 安装。安装或更新完成后，必须完整重启对应 Harness Host / App 后端，再重新打开会话。插件管理器更新包文件不等于正在运行的旧 fiber 已热重载。重启后打开 DSH-Go“狗头军师”面板，确认显示 `插件版本：v2.1.0-rc.1`；如果仍是旧版本，先不要继续排查新版本代码，说明后端仍加载旧 fiber。

## 安装到其他 Profile

将上面构建得到的 `.tgz` 路径替换到对应命令中。不要使用未安装依赖的工作区目录作为生产安装来源。

```sh
dsh plugin --profile headless add ./dsh-goutoujunshi-2.1.0-rc.1.tgz
dsh plugin --profile sdk add ./dsh-goutoujunshi-2.1.0-rc.1.tgz
dsh plugin --profile sdk-preset add ./dsh-goutoujunshi-2.1.0-rc.1.tgz
dsh plugin --profile sdk-minimal add ./dsh-goutoujunshi-2.1.0-rc.1.tgz
dsh plugin --profile acp add ./dsh-goutoujunshi-2.1.0-rc.1.tgz
```

这些 Profile 只有在实际装载 `systemPrompt` 服务时才会获得持续分析提示注入；它们不会获得 Web 设置界面。`sdk-minimal` 或自定义 Profile 如未装载该服务，模式设置不会生效。

## 设置和手机使用

在 Web UI 中打开 **Plugins → dsh-goutoujunshi**。自定义设置页默认显示简体中文，分为“常规设置”和“知识库”。知识库支持新增、搜索、查看、编辑和删除，数据写入当前插件配置档案；设置切换不发送额外聊天消息，下一次模型请求读取新配置。注意：Harness Profile 设置只对 Harness Profile 注入路径生效；启用 DSH-Go 原生桥时，实际提示注入读取 DSH-Go 本机私有设置，两者不自动同步。 DSH-Go 原生端可从“军师设置 → 知识库管理”进入本机知识库；当 App 声明支持视图 v2 的 `form` 与 `textField` 时可新增、编辑、删除；原生表单单条内容上限为 2,000 字，超长旧条目可查看和复制但不会被截断覆盖。未声明这些组件的旧 App 会自动降级为只读列表，仍可通过已有助手消息菜单中的“存入知识库”添加。

手机浏览器访问同一个 Harness Web UI，可使用响应式设置页。DSH Mobile 原生 App 可能只显示插件详情或部分 Web 插件附加项，并不保证呈现 `plugins.bundle.config` 自定义页面；手机上管理设置时请使用浏览器访问 Harness Web UI。

## 更新与卸载

```sh
dsh plugin --profile web update dsh-goutoujunshi
dsh plugin --profile web remove dsh-goutoujunshi
```

## 更新后的数据目录核验

重启后切换一次 DSH 分析模式，再检查当前用户状态目录（默认 `~/.local/state/dsh-goutoujunshi/`，或 `$XDG_STATE_HOME/dsh-goutoujunshi/`）是否生成 `dsh-settings.json` 与 `dsh-mode.json`。旧版 `/sdcard/Download/DSH-Go/goutoujunshi/chatlogs/` 只作为旧设置读取源；不要在未备份和未确认前删除旧聊天记录。

## 运行时错误排查

如果原生诊断页显示：

- `出错太多，已停用到下次启动`（`/runtime/degraded`）：这是运行时保护状态。替换插件包或刷新 UI 不会自动清除，必须完整重启对应 Host / App 后端。
- `注册了清单里没有的项`，且路径仍包含 `jsk-analyze`、`jsk-learning`、`jsk-learning-save`、`jsk-image` 或 `jsk-correct`：这些不是 v2.1.0-rc.1 注册的事件。先确认面板版本为 v2.1.0-rc.1，再排查当前是否仍加载旧 fiber / 旧包。
- `jsk-mode` 下仍出现 `runtime/effects/0` 动作格式错误：在确认版本标识为 v2.1.0-rc.1 且完整重启后，保存诊断日志再复现；不要反复点击开关让错误计数继续增加。
- `jsk-kb-save` 仍被停用：此动作现位于消息操作菜单，读取已存在消息正文；先确认用户选择了可读取的消息，再保留完整动作上下文日志。

本地 smoke 只能验证模拟上下文，不等于真实 DSH-Go Bridge 的协议验收。
