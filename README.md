# dsh-goutoujunshi（狗头军师）v2.1.0-rc.1

**Canonical package / Skill name:** `dsh-goutoujunshi`  
**Plugin display name:** 狗头军师  
**Main target:** DeepSeek Harness 0.2.2-rc.5；精确声明支持 0.3.0-rc.1  
**Legacy adapter:** DSH-Go capsules and panels

狗头军师把聊天分析、证据拆分、沟通策略、可编辑回复和随包知识库接入 DeepSeek Harness。v2.1.0-rc.1 在原有持续分析和 DSH-Go 适配基础上，重做简体中文设置页，增加个人知识库管理，并将知识保存入口从输入框胶囊移至消息操作菜单。插件不再把 DSH-Go 当作唯一宿主：Harness 核心侧使用 Cordis 插件和 `systemPrompt` 注入；Web 客户端侧通过 Harness 插件管理器详情页提供原生配置 UI。

## v2.0 功能

| 模块 | 实现方式 |
|---|---|
| 持续分析开关 | Profile 配置 `enabled`；由 Harness `systemPrompt.section()` 动态注入，仅影响后续模型请求 |
| 分析深度 | 轻量 / 标准 / 深度 |
| 回复风格 | 自然 / 简洁直接 / 温和共情 / 理性分析 |
| 自定义知识 | 设置页手动编辑并保存到当前 Profile |
| 学习候选 | 开关控制是否允许提出候选；默认要求明确确认，不会自动写入 |
| 设置 UI | Harness Plugins 页面中的“狗头军师”配置页，适配窄屏 |
| 原有知识库 | `skill/` 全量随包保留，原有 DSH-Go 知识库、导入分析和面板入口继续保留 |
| DSH-Go 原生知识库管理 | App 提供 v2 `form` / `textField` 能力时支持本机知识新增、编辑（单条最多 2,000 字）、复制、删除；超长旧条目可查看/复制；旧 App 降级为只读列表，可通过助手消息菜单添加 |

持续分析开关不发送额外聊天消息，也不自动替用户发送回复。Harness 设置保存在当前 Profile；DSH-Go 原生面板另存本机私有设置，两者不会自动同步。插件不会自动存档整段聊天记录，也不会读取微信、QQ 等其他应用的数据；用户可手动维护知识文本。

官方安装流程参考 [Harness CLI 插件管理](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/cli/reference/README.md) 与 [插件打包和安装教程](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md)。完整命令见 [`docs/INSTALLATION.md`](docs/INSTALLATION.md)。

## 安装方式

### 1. 推荐：tarball 安装

本地目录可能被 pnpm 安装为 `link:`，链接包的依赖解析容易失败。建议先构建再打包：

```sh
npm run build
npm pack
dsh plugin --profile web add ./dsh-goutoujunshi-2.0.2-rc.2.tgz
```

安装后检查 Host 条目为 `active`，仅看到包安装成功不代表插件已激活。更新插件后必须完整重启对应 Harness Host / App 后端；插件管理器替换文件不会保证正在运行的旧 fiber 自动重载。打开 DSH-Go 原生面板，确认页面显示 `插件版本：v2.1.0-rc.1`。若仍显示旧版本，说明当前进程尚未加载新代码。

### 2. 通过 Harness 插件管理器安装

进入 Harness Web UI 的 **Plugins** 页面，选择 **Add plugin**，输入可访问的 npm 包规格或 Git 来源。浏览器 UI 不一定能访问用户设备上的本地目录；本地目录和 tarball 安装请使用 CLI。具体可用输入项由当前 Harness 版本的插件管理器提供；本仓库 ZIP 不代表已经上架官方插件市场。

### 3. GitHub 安装

仓库发布后可使用：

```sh
dsh plugin --profile web add github:<OWNER>/<REPOSITORY>
```

将占位符替换为实际仓库路径。此命令在仓库尚未公开发布前不能直接使用。Git 安装若需执行构建脚本，还需按当前 pnpm 的构建脚本允许策略配置；本包 v2.1.0-rc.1 已把运行入口作为 JavaScript 文件随包提供，避免依赖用户端编译 TypeScript。

### 4. npm 安装

只有在包发布到 npm 后才可使用：

```sh
dsh plugin --profile web add dsh-goutoujunshi
```

当前交付是 ZIP 源码包，不代表 npm 包已发布。

### 5. 其他 Profile

可将已构建的 tarball 安装到其他 Profile：

```sh
dsh plugin --profile <PROFILE> add ./dsh-goutoujunshi-2.0.2-rc.2.tgz
```

Harness 的 `web` 客户端配置页由 `dsh.client.platform: web` 提供；Headless、SDK、ACP 等纯运行配置可在宿主具备 `systemPrompt` 服务时使用核心提示注入，但这些 Profile 不会因此获得 Web 设置页面。不要将“核心插件能加载”误解为“该 Profile 有完整图形 UI”。

## 设置

安装后打开插件管理器中的“狗头军师”设置页面。页面默认使用简体中文，并分为“常规设置”和“知识库”两个区域，支持：

- 开启 / 关闭持续分析模式；
- 设置分析深度和回复风格；
- 开启学习候选功能；
- 设置保存前确认规则；
- 编辑自定义知识和已确认的学习内容。

设置通过 Harness Settings API 持久化，切换开关不会提交模型消息。若配置页面显示“设置暂不可用”，请检查当前 Profile 是否包含 Harness Settings 服务、是否启用了该插件的 Web client module，以及 Host 与 Web client 版本是否匹配。

## 移动端兼容说明

| 使用方式 | 核心分析提示 | 狗头军师设置页 | 说明 |
|---|---|---|---|
| 桌面 Harness Web `0.2.2-rc.5` | Host 端支持 | 支持 | 使用 Harness 原生插件详情设置页 |
| 手机浏览器访问 Harness Web `0.2.2-rc.5` | Host 端支持 | 响应式 Web 页面 | 本版本推荐的手机设置路径 |
| DSH Mobile Android，连接远端 `0.2.2-rc.5` Host | 由远端 Host 执行 | 不保证显示原生设置页 | 可在手机浏览器打开同一 Host 的 Web UI 管理设置 |
| DSH Mobile Android，手机内置 Harness | 取决于 App 内置 Harness 版本 | 不保证显示原生设置页 | 内置版本必须达到 `0.2.2-rc.5`；低版本会被安装约束拒绝 |
| DSH Mobile iOS beta | 取决于远端 Host | 不支持本包原生设置页 | 建议使用手机浏览器打开 Harness Web UI |
| DSH-Go | 旧适配保留 | 使用 DSH-Go 面板 | 独立于 Harness Profile 设置，状态不自动同步 |

DSH Mobile Android 的 Web 插件同步层只将特定聊天界面槽位提升到原生 App；本包设置页注册在 `plugins.bundle.config`，并不属于其已列出的原生聊天槽位。因此，不能承诺安装后会在 DSH Mobile 原生设置里出现完整的狗头军师设置页。手机端请用浏览器进入 Harness Web UI 的 **Plugins → dsh-goutoujunshi**。

## 兼容性与边界

- 本版 `engines.dsh` 声明为 `>=0.2.2-rc.5 <0.3.0-0 || =0.3.0-rc.1`；`0.3.0-rc.1` 的核心插件激活有用户提供的日志依据，但 Web UI 尚未实测。
- 按 `dsh-v0.2.2-rc.5` 上游源码调整了依赖：Cordis `4.1.0`、Schemastery `3.19.0`、React `18.2.x`，以及对应的 Harness 客户端 UI 包。
- Harness 核心适配按可选 `systemPrompt` 服务注册；Profile 没有该服务时，持续分析提示不会注入。
- Web 设置页依赖 Harness `slots`、`configForms` 和插件管理器 `plugins.bundle.config` 槽位。
- DSH-Go 旧适配使用原生 `dshGo` actions / panels；本机设置与 Harness Profile 设置分开保存，不会自动双向同步。DSH-Go 桥接存在时，系统提示注入使用 DSH-Go 私有设置；Web 设置页只修改 Harness Profile，不能控制 DSH-Go 本机模式。
- `0.3.0-rc.2` 及后续版本暂未声明支持。没有在真实 Android/iOS 设备执行本轮端到端测试；本地冒烟测试不能替代目标设备验证。

## Skill 文件

Skill 名称统一为 `dsh-goutoujunshi`，入口为 `skill/SKILL.md`。知识库和实战指南保留在 `skill/references/`，用于 Skill Runner、人工查阅或后续宿主接入。Harness 插件的系统提示注入不会假称能够直接读取用户设备上的任意路径；需要将知识内容配置到设置页，或由宿主的 Skill 文件能力显式挂载。

## 开发检查

```sh
npm run build
npm test
node --check lib/index.js
node --check lib/client.js
```

## License

MIT。随包知识内容仍保留其上游项目的许可证声明。
