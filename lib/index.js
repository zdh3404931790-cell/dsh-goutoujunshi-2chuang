// dsh-goutoujunshi：DeepSeek Harness 原生插件与 DSH-Go 旧适配共用的 Skill 内核。
// Harness 侧使用 Cordis、Profile Settings 和 Web 插件详情页；DSH-Go 侧保留胶囊、面板与本机导入能力。
// 知识库原文随包放在 skill/references/ 下；Harness 侧不会自动读取设备任意路径或归档完整对话。
import { readFileSync, writeFileSync, readdirSync, statSync, mkdirSync, renameSync, copyFileSync, existsSync, chmodSync, openSync, closeSync, fsyncSync } from 'node:fs'
import { join, dirname, basename } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { PROMPT_CORE, REVIEW_PROMPT, PROFILE_Q, SCENARIOS, SKILL_FULL, KNOWLEDGE } from './content.js'
import { Config } from './config.js'

export { Config }

export const name = 'dsh-goutoujunshi'
const PLUGIN_VERSION = '2.1.0-rc.1'

// 随包知识库根目录（plugins/dsh-goutoujunshi/skill）。
const skillRoot = join(dirname(fileURLToPath(import.meta.url)), '..', 'skill')

// 默认写入当前用户私有状态目录；共享下载目录只作为旧版本迁移读取源，不再作为新数据默认位置。
const LEGACY_LOG_DIR = '/sdcard/Download/DSH-Go/goutoujunshi/chatlogs'
const STATE_ROOT = process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state')
const LOG_DIR = process.env.GOUTOUJUNSHI_LOG_DIR || join(STATE_ROOT, 'dsh-goutoujunshi')
const IMPORT_DIR = join(LOG_DIR, 'imports')
const MODE_FILE = join(LOG_DIR, 'dsh-mode.json')
const SETTINGS_FILE = join(LOG_DIR, 'dsh-settings.json')
const SETTINGS_BACKUP_FILE = SETTINGS_FILE + '.bak'
const MAX_IMPORT_FILE_BYTES = 2 * 1024 * 1024
const MAX_IMPORT_TOTAL_BYTES = 20 * 1024 * 1024
const DEFAULT_SETTINGS = { enabled: false, responseStyle: 'natural', learningEnabled: false, customKnowledge: [], learningLog: [] }
let settingsReadError = ''
let settingsCorrupt = false
let settingsRecoveredFromBackup = false
const STYLE_PROMPTS = { natural: '回复风格：自然、像真实聊天，不端着、不套模板。', concise: '回复风格：简洁直接，优先给可复制的一句话，解释控制在必要范围。', warm: '回复风格：温和有共情，但不讨好、不夸张、不越界。', analytical: '回复风格：理性清晰，先结论，再依据、风险和可执行建议。' }

const IMAGE_FLOW = `使用狗头军师分析这张聊天截图：先识别可见原文、说话人、顺序和时间；模糊/遮挡/截断内容标为不确定，不补全，不凭气泡左右猜身份。先给简短识别摘要；若识别或归属有歧义且会改变判断，先等待我确认/纠正，再分析。确认后区分事实、推测、未知，给出建议和可编辑回复。`

const CORRECTION_TEMPLATE = `【DSH识别纠正/重新分析】
请以以下修订内容为本轮权威输入，忽略与之冲突的错误OCR/模型识别；原始内容与修订内容不要混淆。

聊天原文（可编辑）：
[在这里粘贴或修正]

说话人映射：
[我：____；对方：____；未知：____]

必要背景（可选）：
[补充背景]

我的目标：
[理解对方 / 想回复 / 澄清误会 / 设边界 / 其他]

请重新分析，并把事实、推测、未知分开。不要自动发送。`

function ensurePrivateDir(dir = LOG_DIR) {
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  try { chmodSync(dir, 0o700) } catch { /* 某些 Android 文件系统不支持 chmod */ }
}

function atomicWriteFile(file, content, { backup = true } = {}) {
  ensurePrivateDir(dirname(file))
  if (backup && existsSync(file)) {
    try { copyFileSync(file, file + '.bak') } catch { /* 主文件仍可通过原子替换更新 */ }
  }
  const temp = `${file}.tmp-${process.pid}-${Date.now()}`
  let fd
  try {
    fd = openSync(temp, 'wx', 0o600)
    writeFileSync(fd, content, 'utf8')
    fsyncSync(fd)
    closeSync(fd)
    fd = undefined
    renameSync(temp, file)
    try { chmodSync(file, 0o600) } catch { /* 权限位由私有目录兜底 */ }
  } catch (error) {
    if (fd !== undefined) { try { closeSync(fd) } catch {} }
    try { if (existsSync(temp)) renameSync(temp, temp + '.failed') } catch {}
    throw error
  }
}

function normalizeSettings(value) {
  const v = value && typeof value === 'object' ? value : {}
  return {
    ...DEFAULT_SETTINGS,
    ...v,
    customKnowledge: Array.isArray(v.customKnowledge) ? v.customKnowledge : [],
    learningLog: Array.isArray(v.learningLog) ? v.learningLog : [],
  }
}

function readSettings() {
  settingsReadError = ''
  settingsCorrupt = false
  settingsRecoveredFromBackup = false
  const candidates = [
    [SETTINGS_FILE, false],
    [SETTINGS_BACKUP_FILE, true],
  ]
  let foundInvalid = false
  for (const [file, isBackup] of candidates) {
    if (!existsSync(file)) continue
    try {
      const result = normalizeSettings(JSON.parse(readFileSync(file, 'utf8')))
      if (isBackup) {
        settingsRecoveredFromBackup = true
        settingsReadError = '主设置文件无法读取，当前已从备份恢复；下次保存将保留备份。'
      } else if (foundInvalid) {
        settingsReadError = '检测到设置文件异常，已使用可读取的数据。'
      }
      return result
    } catch {
      foundInvalid = true
    }
  }
  if (foundInvalid) {
    settingsCorrupt = true
    settingsReadError = '设置文件及备份均无法解析。为避免覆盖旧数据，已暂停设置写入；请先备份后手动修复 JSON。'
    return { ...DEFAULT_SETTINGS }
  }

  // 只迁移读取旧版共享目录中的偏好，不自动搬运聊天原文或截图。
  const legacySettings = join(LEGACY_LOG_DIR, 'dsh-settings.json')
  if (!existsSync(SETTINGS_FILE) && existsSync(legacySettings)) {
    try {
      settingsReadError = '检测到旧版共享目录设置；新数据将保存到当前用户私有目录。旧聊天文件不会自动复制。'
      return normalizeSettings(JSON.parse(readFileSync(legacySettings, 'utf8')))
    } catch {
      settingsReadError = '旧版共享目录设置无法读取；新设置尚未覆盖旧文件。'
    }
  }

  const modeCandidates = [MODE_FILE, join(LEGACY_LOG_DIR, 'dsh-mode.json')]
  for (const file of modeCandidates) {
    try {
      const mode = JSON.parse(readFileSync(file, 'utf8'))
      return { ...DEFAULT_SETTINGS, enabled: Boolean(mode.enabled) }
    } catch { /* 没有旧模式文件时使用默认关闭状态 */ }
  }
  return { ...DEFAULT_SETTINGS }
}

function writeSettings(next) {
  if (settingsCorrupt) throw new Error(settingsReadError || '设置文件损坏，已暂停写入')
  ensurePrivateDir()
  const state = { ...DEFAULT_SETTINGS, ...next, updated_at: new Date().toISOString() }
  const content = JSON.stringify(state, null, 2) + '\n'
  // 从备份恢复时，不得把损坏的主文件复制到唯一有效备份上。
  atomicWriteFile(SETTINGS_FILE, content, { backup: !settingsRecoveredFromBackup })
  atomicWriteFile(MODE_FILE, JSON.stringify({ enabled: state.enabled, version: 3, updated_at: state.updated_at }, null, 2) + '\n')
  settingsReadError = ''
  settingsCorrupt = false
  settingsRecoveredFromBackup = false
  return state
}
function toggleMode() { const s = readSettings(); return writeSettings({ ...s, enabled: !s.enabled }) }
function toggleLearning() { const s = readSettings(); return writeSettings({ ...s, learningEnabled: !s.learningEnabled }) }
function styleLabel(style) { return ({ natural: '自然', concise: '简洁', warm: '温和', analytical: '理性' })[style] || '自然' }
function addKnowledge(text) {
  const body = String(text || '').trim()
  if (!body) return { ok: false, reason: '草稿为空' }
  if (body.length > 12000) return { ok: false, reason: '单条知识内容超过 12000 字，请拆分' }
  const s = readSettings(); s.customKnowledge.push({ id: Date.now(), title: body.slice(0, 48).replace(/\n/g, ' '), text: body, created_at: new Date().toISOString() })
  writeSettings(s); return { ok: true, count: s.customKnowledge.length }
}
function activePrompt() {
  const s = readSettings(); if (!s.enabled) return ''
  const kb = clamp(s.customKnowledge.map((x,i) => `\n[自定义知识 ${i+1}] ${x.title}\n${x.text}`).join('\n'), 8000)
  const learning = s.learningEnabled ? '\n自代理学习已开启：仅提炼稳定、非敏感、对后续沟通有帮助的偏好/修正；不记录密码、联系方式、健康/身份等敏感信息。形成候选学习条目后，先向用户展示并等待确认，确认后，用户可通过已提供的知识管理入口主动保存；不得自动写入。不得擅自把猜测当事实。' : '\n自代理学习关闭：不自动提炼或写入学习日志。'
  return `当前DSH分析模式已开启。对用户发来的聊天文本、截图或混合内容默认使用狗头军师分析流程；若用户明确说“普通回答/跳过分析”，本轮绕过但不关闭模式。输出自然、尊重边界，不将对方心理推测说成事实，不自动发送消息。\n${STYLE_PROMPTS[s.responseStyle] || STYLE_PROMPTS.natural}${learning}\n用户自定义知识库（优先作为用户提供的背景/规则，和事实证据区分）：${kb || '暂无自定义条目。'}\n若适合给出可直接发送回复，优先给一条成品，再简要说明发送时机与风险。`
}

// Native Harness settings are profile-owned Volatile values; read them on every request
// so a settings-page change affects the next model call without creating a chat turn.
function readConfigValue(config, key, fallback) {
  const value = config?.[key]
  if (value && typeof value.get === 'function') return value.get()
  return value === undefined ? fallback : value
}
function harnessPrompt(config) {
  if (!readConfigValue(config, 'enabled', false)) return ''
  const level = readConfigValue(config, 'analysisLevel', 'standard')
  const style = readConfigValue(config, 'responseStyle', 'natural')
  const learningEnabled = readConfigValue(config, 'learningEnabled', false)
  const confirmationRequired = readConfigValue(config, 'confirmationRequired', true)
  const approvedLearning = clamp(String(readConfigValue(config, 'approvedLearning', '') || '').trim(), 6000)
  const knowledgeBaseRaw = String(readConfigValue(config, 'knowledgeBase', '[]') || '[]')
  let knowledgeEntries = []
  try {
    const parsedKnowledge = JSON.parse(knowledgeBaseRaw)
    if (Array.isArray(parsedKnowledge)) knowledgeEntries = parsedKnowledge.filter(item => item && typeof item.title === 'string' && typeof item.content === 'string')
  } catch { /* 保留损坏配置，不覆盖；提示页会显示解析错误 */ }
  const managedKnowledge = clamp(knowledgeEntries.map((item, index) => `\n[知识条目 ${index + 1}] ${item.title}\n${item.content}`).join('\n').trim(), 8000)
  const legacyKnowledge = clamp(String(readConfigValue(config, 'customKnowledge', '') || '').trim(), 8000)
  const userKnowledge = clamp([managedKnowledge, legacyKnowledge].filter(Boolean).join('\n'), 8000)
  const levelText = {
    light: '轻量分析：优先给结论和一条可执行建议，不展开无关理论。',
    standard: '标准分析：区分事实、推测、未知，给首选建议、理由和下一步。',
    deep: '深度分析：进一步检查时间线、互惠投入、替代解释、边界、机会成本和停止条件。',
  }[level] || '标准分析：区分事实、推测、未知。'
  const learningText = learningEnabled
    ? `学习候选功能已启用。${confirmationRequired ? '任何候选内容必须先展示给用户并取得明确确认，确认前不得声称已保存。' : '仍不得把推测当事实；只有用户明确要求保存的内容才可加入已批准知识。'}`
    : '学习候选功能关闭；不要主动整理或写入长期学习内容。'
  const core = PROMPT_CORE.replace(/\n\n七、聊天记录：[^\n]*/u, '')
  return `${core}\n\n【DeepSeek Harness 持续分析模式：开启】\n对后续相关文本、截图和混合输入默认执行狗头军师流程；用户明确要求普通回答或跳过分析时，本轮绕过但不关闭模式。该开关只影响系统上下文，不发送额外用户消息，不自动发送任何回复。\n${levelText}\n${STYLE_PROMPTS[style] || STYLE_PROMPTS.natural}\n${learningText}\n用户已确认知识：\n${approvedLearning || '暂无。'}\n用户管理的知识库：\n${userKnowledge || '暂无。'}\n证据规则：截图仅依据可见原文；说话人或顺序不确定时标为未知；不补全遮挡内容；把事实、推测、未知分开。用户纠正内容优先于模型识别。\n隐私边界：本 Harness 适配器只保存插件设置和用户主动填写的知识，不自动归档整段聊天，不读取其他应用的聊天记录。`
}
// insert 效果上限 2000 字；copy 上限 8000 字。超长先截断并注明，保证效果有效。
function clamp(text, max) {
  if (text.length <= max) return text
  return text.slice(0, max - 8) + '…（已截断）'
}

// 追加到核心提示词末尾：告诉军师遇到难题先读本机知识库原文。
function knowledgeNote() {
  return (
    '六、深度依据：遇到难以判断或需要依据的问题时，先读取本机「狗头军师」知识库中对应主题的文件原文再回答，并在答案里说明依据的文件。' +
    `知识库路径：${skillRoot}（references/knowledge/ 为理论，references/practical/ 为实战指南）。`
  )
}

// 生成「让军师直接读取某份知识文件」的指令。
function readInstruction(k) {
  const abs = join(skillRoot, k.file)
  return `使用狗头军师：请先读取本机知识库文件「${abs}」的原文，结合我的问题审视后回答，并说明依据。`
}

// 生成「让军师读取并分析某份聊天记录」的指令。
function logInstruction(abs) {
  return `使用狗头军师：读取并分析本机聊天记录文件「${abs}」。先解析格式与说话人，再按输入证据边界和每次分析流程输出十项分析（说话人、时间线、事实/推测/未知、互惠投入、情绪冲突、风险信号、明确建议、可发送成品、观察窗口与停止条件、同对象历史对比）；若属于已建档对象，与历史记录对照并延续上下文。`
}

// 文件基名清洗：只留中文、字母、数字、-、_，其余换成 _，限长 60。
function sanitizeName(name) {
  const raw = basename(String(name || 'chat.txt'))
  const ext = raw.includes('.') ? raw.slice(raw.lastIndexOf('.')).toLowerCase() : ''
  if (!['.txt', '.json', '.md'].includes(ext)) throw new Error('仅允许导入 .txt、.json、.md 文件')
  const stem = (ext ? raw.slice(0, -ext.length) : raw).replace(/[^\u4e00-\u9fa5A-Za-z0-9_-]/g, '_').slice(0, 48) || 'chat'
  return `${stem}${ext}`
}

function uniqueImportPath(name) {
  const safe = sanitizeName(name)
  const dot = safe.lastIndexOf('.')
  const stem = safe.slice(0, dot)
  const ext = safe.slice(dot)
  let candidate = join(IMPORT_DIR, safe)
  let n = 1
  while (existsSync(candidate)) {
    candidate = join(IMPORT_DIR, `${stem}-${Date.now()}-${n++}${ext}`)
  }
  return candidate
}

function directoryBytes(dir) {
  let total = 0
  try {
    for (const name of readdirSync(dir)) {
      try { const st = statSync(join(dir, name)); if (st.isFile()) total += st.size } catch {}
    }
  } catch { /* 尚无目录 */ }
  return total
}

// 列目录内文件：真实按修改时间倒序，最多 50 条。
function listDir(dir, pattern) {
  const out = []
  try {
    const names = readdirSync(dir)
      .map(name => ({ name, path: join(dir, name) }))
      .map(item => ({ ...item, stat: statSync(item.path) }))
      .filter(item => item.stat.isFile() && pattern.test(item.name))
      .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs)
    for (const item of names.slice(0, 50)) {
      out.push({ name: item.name, path: item.path, size: item.stat.size, time: item.stat.mtime.toISOString().slice(0, 16).replace('T', ' ') })
    }
  } catch {
    /* 目录不存在或单个条目不可读取则返回可用列表 */
  }
  return out
}

function refreshDshPanels(dshGo, ...ids) {
  if (typeof dshGo?.refresh !== 'function') return
  for (const id of ids) {
    try { dshGo.refresh(id) } catch { /* 刷新失败不应让动作处理器崩溃 */ }
  }
}

function settingsFailure(error) {
  const message = String(error?.message || '')
  const reason = /[\u4e00-\u9fff]/u.test(message) ? message : '请检查设置文件和存储权限后重试。'
  return { toast: `设置未保存：${reason}` }
}

// 面板数据用缓存：数据函数推列表，点按处理按序号取回。
let cached = { logs: [], imports: [] }

export function apply(ctx, config = {}) {
  const ownerFiber = ctx.fiber
  let legacyDshGoMounted = false
  ctx.inject(['dshGo'], (ctx) => {
    legacyDshGoMounted = true
    // DSH-Go bridge v0.4：分析开关保留在输入框胶囊；知识保存移至消息操作菜单，避免占用对话框上方入口。
    ctx.dshGo.on('jsk-mode', () => {
      try {
        const state = toggleMode()
        refreshDshPanels(ctx.dshGo, 'jsk-panel', 'jsk-settings')
        return { toast: state.enabled ? 'DSH分析已开启：仅影响后续系统提示，不发送额外消息' : 'DSH分析已关闭：恢复普通对话' }
      } catch (error) { return settingsFailure(error) }
    })
    ctx.dshGo.on('jsk-kb-save', (scope = {}) => {
      try {
        const message = String(scope.message ?? '').trim()
        const result = addKnowledge(message)
        if (!result.ok) return { toast: result.reason + '。请选择一条已有消息再执行保存。' }
        refreshDshPanels(ctx.dshGo, 'jsk-panel', 'jsk-settings', 'jsk-knowledge')
        return { toast: `知识已保存到本机私有库（${result.count}条）` }
      } catch (error) { return settingsFailure(error) }
    })

    // 长按回复「军师点评」：把被点消息正文一起放进输入框。
    ctx.dshGo.on('jsk-review', (scope) => {
      const message = String(scope.message ?? '').trim()
      if (!message) return { toast: '没有读到这条消息的内容' }
      const room = Math.max(0, 2000 - REVIEW_PROMPT.length - 8)
      return {
        insert: clamp(REVIEW_PROMPT + clamp(message, room), 2000),
        toast: '已放入输入框，可补充要求后发送',
      }
    })

    // 面板一：说明 + 常用动作 + 场景指令选择。
    ctx.dshGo.panel('jsk-panel', {
      view: (scope, caps) => ({
        type: 'stack',
        children: [
          {
            type: 'callout',
            text: (() => { const state = readSettings(); return `插件版本：v${PLUGIN_VERSION}；配置来源：本机私有目录。分析模式：${state.enabled ? '已开启' : '已关闭'}；学习候选：${state.learningEnabled ? '开启' : '关闭'}。${settingsReadError || '与网页设置分开保存。'}` })(),
            tone: readSettings().enabled ? 'good' : 'info'
          },
          {
            type: 'list',
            items: [
              { title: '军师分析', subtitle: '把完整工作流放进输入框，可附上你正在写的草稿', icon: 'sparkle', action: 'start' },
              { title: '切换分析模式', subtitle: '切换后由宿主系统提示层内置注入，不占用对话轮次', icon: 'sparkle', action: 'toggle-mode' },
              { title: '自代理学习开关', subtitle: '启用学习候选提炼；写入日志前必须用户确认', icon: 'robot', action: 'toggle-learning' },
              { title: '管理本机知识库', subtitle: '浏览已保存的个人知识与随包资料；对已有消息可使用“存入知识库”操作', icon: 'book', action: 'open-knowledge' },
              { title: '截图识别分析', subtitle: '先识别聊天原文和不确定区域，再确认后分析', icon: 'image', action: 'image-flow' },
              { title: '纠正识别内容', subtitle: '插入可编辑的原文、说话人和背景修正模板', icon: 'note', action: 'correction' },
              { title: '知识库', subtitle: `${KNOWLEDGE.length} 份理论与实战原文，可让军师直接读取`, icon: 'book', action: 'open-knowledge' },
              { title: '聊天记录', subtitle: '手动导入文件，读取本机已有记录', icon: 'clock', action: 'open-logs' },
              { title: '复制建档问卷', subtitle: '首次使用先让军师认识你和局面', icon: 'team', action: 'copy-profile' },
              { title: '复制完整设定', subtitle: 'SKILL.md 全文，可存入角色卡或技能库', icon: 'document', action: 'copy-full' },
            ],
          },
          { type: 'text', text: '按场景生成分析指令（选择一个）' },
          {
            type: 'options',
            id: 'scenario',
            options: [
              { label: '心动·暧昧·推进', value: 'push' },
              { label: '冷淡·投入失衡', value: 'imbalance' },
              { label: '冲突·修复', value: 'conflict' },
              { label: '分手·复合·背叛', value: 'breakup' },
              { label: '婚姻·家庭', value: 'marriage' },
              { label: '多人比较选择', value: 'multi' },
              { label: '安全·危机求助', value: 'safety' },
            ],
          },
        ],
      }),
      data: () => () => {},
      actions: {
        start: () => ({ insert: clamp(PROMPT_CORE + '\n\n' + knowledgeNote(), 2000), toast: '已放入输入框，补充情况后发送' }),
        'toggle-mode': () => { try { const state = toggleMode(); refreshDshPanels(ctx.dshGo, 'jsk-panel', 'jsk-settings'); return { toast: state.enabled ? '已开启：后续请求将附加本机分析提示' : '已关闭：恢复普通对话' } } catch (error) { return settingsFailure(error) } },
        'toggle-learning': () => { try { const state = toggleLearning(); refreshDshPanels(ctx.dshGo, 'jsk-panel', 'jsk-settings'); return { toast: state.learningEnabled ? '学习候选提示已开启；保存前仍需你确认' : '学习候选提示已关闭' } } catch (error) { return settingsFailure(error) } },
        'image-flow': () => ({ insert: clamp(IMAGE_FLOW, 2000), toast: '截图识别流程已放入输入框' }),
        correction: () => ({ insert: clamp(CORRECTION_TEMPLATE, 2000), toast: '纠错模板已放入输入框，可编辑后发送' }),
        'open-knowledge': () => ({ open: 'panel:jsk-knowledge' }),
        'open-logs': () => ({ open: 'panel:jsk-logs' }),
        'copy-profile': () => ({ copy: PROFILE_Q, toast: '建档问卷已复制' }),
        'copy-full': () => ({ copy: clamp(SKILL_FULL, 8000), toast: '完整设定已复制' }),
        scenario: (scope, event) => {
          const key = event.value?.value
          const text = SCENARIOS[key]
          return text ? { insert: text, toast: '场景指令已放入输入框' } : { toast: '没有匹配的场景' }
        },
      },
    })

    // 面板：设置/学习日志。交互动作在插件本地完成，不向模型发送提示词消息。
    ctx.dshGo.panel('jsk-settings', {
      view: () => { const s = readSettings(); return { type: 'stack', children: [
        { type: 'callout', text: `插件版本：v${PLUGIN_VERSION}；配置来源：本机私有目录。分析模式：${s.enabled ? '开启' : '关闭'}；回复风格：${styleLabel(s.responseStyle)}；学习候选：${s.learningEnabled ? '开启' : '关闭'}。${settingsReadError || '本机设置与网页设置分开保存。'}`, tone: s.enabled ? 'good' : 'info' },
        { type: 'text', text: '常用设置（点按切换或循环）' },
        { type: 'list', items: [
          { title: '分析模式开关', subtitle: '系统提示原生注入，不发送额外消息', icon: 'sparkle', action: 'toggle-mode' },
          { title: '回复风格：' + styleLabel(s.responseStyle), subtitle: '当前风格：' + styleLabel(s.responseStyle) + '；点按循环切换自然、简洁、温和、理性', icon: 'chat', action: 'cycle-style' },
          { title: '自代理学习开关', subtitle: '候选内容先确认再写入学习日志', icon: 'robot', action: 'toggle-learning' },
          { title: '知识库管理', subtitle: `${s.customKnowledge.length} 条本机个人知识；可新增、查看、复制、删除，2,000 字内可编辑`, icon: 'book', action: 'open-knowledge' },
        ] },
        { type: 'text', text: '进入“知识库管理”可新增、查看、编辑、复制和删除本机条目；也可在已有助手消息的菜单中选择“存入知识库”。本机知识库与网页设置中的个人知识库分开保存，不会自动同步。请只保存适合长期保留且不含敏感信息的内容。' }
      ] } },
      data: () => () => {},
      actions: {
        'toggle-mode': () => { try { const s = toggleMode(); refreshDshPanels(ctx.dshGo, 'jsk-panel', 'jsk-settings'); return { toast: s.enabled ? '分析模式开启' : '分析模式关闭' } } catch (error) { return settingsFailure(error) } },
        'toggle-learning': () => { try { const s = toggleLearning(); refreshDshPanels(ctx.dshGo, 'jsk-panel', 'jsk-settings'); return { toast: s.learningEnabled ? '学习候选提示已开启' : '学习候选提示已关闭' } } catch (error) { return settingsFailure(error) } },
        'cycle-style': () => { try { const s = readSettings(); const order = ['natural','concise','warm','analytical']; const n = order[(order.indexOf(s.responseStyle)+1)%order.length]; writeSettings({...s,responseStyle:n}); refreshDshPanels(ctx.dshGo, 'jsk-settings'); return { toast:`回复风格：${styleLabel(n)}` } } catch (error) { return settingsFailure(error) } },
        'open-knowledge': () => ({ open: 'panel:jsk-knowledge' }),
      }
    })

    // 面板二：知识库。App 支持视图 v2 表单时可在原生设置中新增、编辑、删除和访问；旧 App 自动降级为只读列表。
    const knowledgeItems = KNOWLEDGE.filter((k) => k.group === 'knowledge')
    const practicalItems = KNOWLEDGE.filter((k) => k.group === 'practical')
    const selectedKnowledgeByScope = new Map()
    const scopeKey = (scope) => String(scope?.sessionId || 'global')
    const nativeKnowledgeData = (scope, selectedId = selectedKnowledgeByScope.get(scopeKey(scope)) || '') => {
      const settings = readSettings()
      const custom = settings.customKnowledge.slice(0, 100)
      const selected = custom.find((item) => String(item.id) === String(selectedId)) || null
      return {
        form: { title: selected?.title || '', content: selected && String(selected.text || '').length <= 2000 ? String(selected.text || '') : '' },
        items: custom.map((item) => ({
          title: item.title || '未命名知识',
          subtitle: `${String(item.text || '').length} 字 · ${item.created_at ? String(item.created_at).slice(0, 10) : '本机保存'}`,
          icon: 'book',
          action: { id: 'select-knowledge', args: { id: String(item.id) } },
        })),
        selected: selected ? { title: selected.title || '未命名知识', content: String(selected.text || '') } : { title: '尚未选择知识条目', content: '从上方列表选择一条知识，可在编辑框中修改、复制或删除。' },
        notice: selected && String(selected.text || '').length > 2000 ? '这条知识超过原生表单 2,000 字编辑上限。原文仍可查看和复制；为防止截断，不允许通过此表单覆盖它。' : '选择条目后可在上方编辑；新增条目请先点击“新增知识”。',
        count: custom.length,
      }
    }
    const row = (k) => ({ title: k.title, subtitle: `${k.chars} 字`, icon: 'book', action: `read-${k.id}` })
    const readActions = Object.fromEntries(
      KNOWLEDGE.map((k) => [
        `read-${k.id}`,
        () => {
          try {
            const text = readFileSync(join(skillRoot, k.file), 'utf8')
            return { insert: clamp(readInstruction(k), 2000), copy: clamp(text, 8000), toast: '已复制原文并放入读取指令' }
          } catch {
            return { toast: '读取知识文件失败' }
          }
        },
      ]),
    )

    ctx.dshGo.panel('jsk-knowledge', {
      view: (scope, caps = {}) => {
        const supportsNativeForms = Array.isArray(caps.components)
          && caps.components.includes('form')
          && caps.components.includes('textField')
        if (supportsNativeForms) {
          return {
            v: 2,
            type: 'stack',
            children: [
              { type: 'callout', text: '这里管理 DSH-Go 本机私有知识库。可新增、查看、复制和删除条目；2,000 字以内的内容可编辑。更长条目仍可完整复制，不会被表单截断覆盖。此库不会与网页设置自动同步。', tone: 'info' },
              { type: 'actions', items: [{ label: '新增知识', icon: 'bookmark', style: 'primary', action: 'new-knowledge' }, { label: '复制所选', icon: 'document', action: 'copy-selected' }] },
              { type: 'form', label: '知识内容', submit: 'save-knowledge', submitLabel: '保存到知识库', children: [
                { type: 'textField', label: '知识标题', bind: 'data.form.title', placeholder: '例如：我的沟通偏好', required: true, maxLength: 80 },
                { type: 'textField', label: '知识内容', bind: 'data.form.content', placeholder: '填写希望狗头军师后续参考的背景、偏好或规则', multiline: true, maxLines: 8, required: true, maxLength: 2000 },
              ] },
              { type: 'metric', label: '本机知识条目', value: { $: 'data.count' } },
              { type: 'text', text: '我的知识条目（选择一项即可载入编辑框）' },
              { type: 'list', items: { $: 'data.items' } },
              { type: 'callout', text: { $: 'data.notice' }, tone: 'info' },
              { type: 'text', text: { $: 'data.selected.title' } },
              { type: 'text', text: { $: 'data.selected.content' } },
              { type: 'confirm', id: 'delete-selected', confirmLabel: '删除所选知识', cancelLabel: '取消' },
              { type: 'text', text: '请勿保存密码、验证码或不必要的敏感信息。每条知识最多 2,000 字；保存后用于后续本机分析提示。' },
              { type: 'text', text: `随包资料：理论 ${knowledgeItems.length} 份，实战指南 ${practicalItems.length} 份。可在下方访问原文。` },
              { type: 'list', items: [...knowledgeItems, ...practicalItems].map(row) },
            ],
          }
        }
        const custom = readSettings().customKnowledge.slice(0, 100)
        return {
          type: 'stack',
          children: [
            { type: 'callout', text: '当前 App 未提供原生表单组件，因此此页以只读方式展示知识。可在已有消息的菜单中选择“存入知识库”添加内容；完整编辑功能请使用支持表单的新版 App。', tone: 'warn' },
            { type: 'text', text: `我的本机知识（${custom.length} 条）` },
            { type: 'list', items: custom.map((item, index) => ({ title: item.title || `知识 ${index + 1}`, subtitle: `${String(item.text || '').length} 字 · 点击复制`, icon: 'book', action: `custom-read-${index}` })) },
            { type: 'text', text: `理论知识（${knowledgeItems.length} 份）` },
            { type: 'list', items: knowledgeItems.map(row) },
            { type: 'text', text: `实战指南（${practicalItems.length} 份）` },
            { type: 'list', items: practicalItems.map(row) },
          ],
        }
      },
      data: (scope, emit) => { emit(nativeKnowledgeData(scope)); return () => {} },
      actions: {
        ...readActions,
        'new-knowledge': (scope) => {
          selectedKnowledgeByScope.delete(scopeKey(scope))
          return { patch: { form: { title: '', content: '' }, selected: { title: '新增知识', content: '填写标题和内容后保存。' } } }
        },
        'select-knowledge': (scope, event) => {
          const id = String(event.value?.id || '')
          const settings = readSettings()
          const item = settings.customKnowledge.find(entry => String(entry.id) === id)
          if (!item) return { toast: '这条知识已不存在，请刷新列表' }
          selectedKnowledgeByScope.set(scopeKey(scope), id)
          return { patch: { form: { title: item.title || '', content: item.text || '' }, selected: { title: item.title || '未命名知识', content: item.text || '' } } }
        },
        'save-knowledge': (scope, event) => {
          try {
            const values = event.value?.values || {}
            const title = String(values['data.form.title'] || '').trim()
            const content = String(values['data.form.content'] || '').trim()
            if (!title) return { toast: '请填写知识标题' }
            if (!content) return { toast: '请填写知识内容' }
            if (title.length > 80 || content.length > 2000) return { toast: '标题最多 80 字，内容最多 2,000 字' }
            const settings = readSettings()
            const selectedId = selectedKnowledgeByScope.get(scopeKey(scope))
            const existing = selectedId ? settings.customKnowledge.find(item => String(item.id) === selectedId) : null
            if (existing && String(existing.text || '').length > 2000) return { toast: '所选知识超过原生表单 2,000 字编辑上限，原文未修改；可先复制全文，再新建较短条目。' }
            const now = new Date().toISOString()
            if (existing) {
              existing.title = title
              existing.text = content
              existing.updated_at = now
            } else {
              settings.customKnowledge.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, title, text: content, created_at: now })
            }
            writeSettings(settings)
            const latest = existing || settings.customKnowledge[settings.customKnowledge.length - 1]
            selectedKnowledgeByScope.set(scopeKey(scope), String(latest.id))
            refreshDshPanels(ctx.dshGo, 'jsk-panel', 'jsk-settings', 'jsk-knowledge')
            return { patch: { form: { title, content }, selected: { title, content }, count: settings.customKnowledge.length }, toast: existing ? '知识条目已更新' : '知识已添加到本机知识库' }
          } catch (error) { return settingsFailure(error) }
        },
        'delete-selected': (scope, event) => {
          if (event.value?.confirmed !== true) return { toast: '已取消删除' }
          try {
            const selectedId = selectedKnowledgeByScope.get(scopeKey(scope))
            if (!selectedId) return { toast: '请先从列表选择一条知识' }
            const settings = readSettings()
            const before = settings.customKnowledge.length
            settings.customKnowledge = settings.customKnowledge.filter(item => String(item.id) !== selectedId)
            if (settings.customKnowledge.length === before) return { toast: '这条知识已不存在' }
            writeSettings(settings)
            selectedKnowledgeByScope.delete(scopeKey(scope))
            refreshDshPanels(ctx.dshGo, 'jsk-panel', 'jsk-settings', 'jsk-knowledge')
            return { patch: { form: { title: '', content: '' }, selected: { title: '尚未选择知识条目', content: '从列表选择一条知识，可继续编辑。' }, count: settings.customKnowledge.length }, toast: '已删除所选知识' }
          } catch (error) { return settingsFailure(error) }
        },
        'copy-selected': (scope) => {
          const selectedId = selectedKnowledgeByScope.get(scopeKey(scope))
          const item = readSettings().customKnowledge.find(entry => String(entry.id) === selectedId)
          return item ? { copy: item.text, toast: '知识内容已复制' } : { toast: '请先从列表选择一条知识' }
        },
        ...Object.fromEntries(Array.from({ length: 100 }, (_, index) => [
          `custom-read-${index}`,
          () => {
            const item = readSettings().customKnowledge[index]
            return item ? { copy: item.text, toast: '自定义知识已复制' } : { toast: '该知识条目已删除或列表已更新，请刷新面板' }
          },
        ])),
      },
    })

    // 面板三：聊天记录。用户主动选择导入文件，并列出本机已存在的记录文件。
    const pickAction = (caps) =>
      caps.features?.includes('files')
        ? { type: 'actions', items: [{ label: '导入聊天文件', action: 'pick', icon: 'document', style: 'primary' }, { label: '刷新', action: 'refresh', icon: 'refresh' }] }
        : { type: 'text', text: '当前 App 不支持选择文件。可把 .txt/.json/.md 手动放入本机 imports 目录后点刷新。' }

    const logRow = (f, i, prefix) => ({
      title: f.name,
      subtitle: `${f.size} 字节 · ${f.time}`,
      icon: prefix === 'log' ? 'history' : 'file',
      action: `${prefix}-${i}`,
    })

    const logHandlers = Object.fromEntries(
      Array.from({ length: 50 }, (_, i) => [
        `log-${i}`,
        () => {
          const f = cached.logs[i]
          return f ? { insert: clamp(logInstruction(f.path), 2000), toast: '已放入分析指令' } : { toast: '这条记录已不存在' }
        },
      ]).concat(
        Array.from({ length: 50 }, (_, i) => [
          `imp-${i}`,
          () => {
            const f = cached.imports[i]
            return f ? { insert: clamp(logInstruction(f.path), 2000), toast: '已放入分析指令' } : { toast: '这条记录已不存在' }
          },
        ]),
      ),
    )

    ctx.dshGo.panel('jsk-logs', {
      view: (scope, caps) => ({
        type: 'stack',
        children: [
          { type: 'callout', text: `记录目录：${LOG_DIR}（命名：对象代号-时间戳.jsonl，JSONL 一行一条）`, tone: 'info' },
          pickAction(caps),
          { type: 'text', text: '本机已有的聊天记录文件（点一行生成分析指令）' },
          { type: 'list', items: { $: 'data.logs' } },
          { type: 'text', text: '导入的原始文件' },
          { type: 'list', items: { $: 'data.imports' } },
        ],
      }),
      data: (scope, emit) => {
        try {
          const logs = listDir(LOG_DIR, /\.jsonl$/).map((f, i) => logRow(f, i, 'log'))
          const imports = listDir(IMPORT_DIR, /\.(txt|json|md)$/i).map((f, i) => logRow(f, i, 'imp'))
          cached = { logs, imports }
          emit({ logs, imports })
        } catch {
          emit({ logs: [], imports: [] })
        }
        return () => {}
      },
      actions: {
        refresh: () => { refreshDshPanels(ctx.dshGo, 'jsk-logs'); return { toast: '聊天记录列表已刷新' } },
        pick: () => ({ type: 'pickFile', action: 'selected', maxFiles: 1 }),
        selected: (scope, event) => {
          const v = event.value
          if (!v || v.status !== 'selected' || !v.files?.length) {
            return { toast: v?.status === 'cancelled' ? '已取消' : '没有选中文件' }
          }
          const file = v.files[0]
          return {
            pending: { label: '正在导入', timeoutMs: 30_000 },
            result: async (signal) => {
              try {
                const name = sanitizeName(file.name)
                const bytes = await ctx.dshGo.readPickedFile(file.handle)
                const buffer = Buffer.from(bytes)
                if (!buffer.length) return { toast: '文件为空，未导入' }
                if (buffer.length > MAX_IMPORT_FILE_BYTES) return { toast: '单个文件不得超过 2 MiB' }
                if (directoryBytes(IMPORT_DIR) + buffer.length > MAX_IMPORT_TOTAL_BYTES) return { toast: '导入目录总容量上限为 20 MiB，请先清理旧文件' }
                ensurePrivateDir(IMPORT_DIR)
                const abs = uniqueImportPath(name)
                atomicWriteFile(abs, buffer, { backup: false })
                refreshDshPanels(ctx.dshGo, 'jsk-logs')
                return { insert: clamp(logInstruction(abs), 2000), toast: '已安全导入，分析指令已放入输入框' }
              } catch (error) {
                return { toast: error?.message || '导入失败，请检查文件类型和存储权限' }
              }
            },
          }
        },
        ...logHandlers,
      },
    })
  })

  // Use Harness' native profile settings page. The custom UI owns this page,
  // so disable the generic schema-generated page for this exact plugin entry.
  ctx.inject(['settings'], (settingsCtx) => {
    settingsCtx.effect(
      () => settingsCtx.settings.configure({ auto: false }, ownerFiber),
      'dsh-goutoujunshi: custom settings page',
    )
  })

  // Native Harness Cordis adapter: a live system-prompt section. Toggling the
  // profile setting changes the next request and does not send an extra message.
  ctx.inject(['systemPrompt'], (promptCtx) => {
    promptCtx.systemPrompt.section({
      name: 'goutoujunshi:mode',
      order: 240,
      text: () => legacyDshGoMounted ? activePrompt() : harnessPrompt(config),
      interpolate: false,
    })
  })
}
