#!/usr/bin/env node
// 从「狗头军师」仓库生成插件内容并同步知识库：
//   1) 由 SKILL.md 生成 lib/content.js（自包含提示词 + 知识库索引）；
//   2) 把 SKILL.md、references/、documentation/、agents/ 同步到本插件的 skill/ 目录。
// 用法：node scripts/build-content.mjs [仓库根目录]
// 未传路径时依次使用 $GOUTOUJUNSHI_REPO、./goutoujunshi；均不存在时直接以包内 skill/ 为源。
import { readFileSync, writeFileSync, mkdirSync, cpSync, readdirSync, statSync, rmSync } from 'node:fs'
import { resolve, join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))            // scripts/
const pluginRoot = resolve(here, '..')                           // 插件根目录
const skillDir = join(pluginRoot, 'skill')
const requestedRepo = process.argv[2] ?? process.env.GOUTOUJUNSHI_REPO ?? ''
const externalRepo = requestedRepo ? resolve(requestedRepo) : resolve('goutoujunshi')
const repo = externalRepo && existsSkillSource(externalRepo) ? externalRepo : skillDir
function existsSkillSource(dir) {
  try { return statSync(join(dir, 'SKILL.md')).isFile() && statSync(join(dir, 'references')).isDirectory() } catch { return false }
}
if (!existsSkillSource(repo)) throw new Error(`找不到有效的 Skill 源目录：${repo}`)

const sourceSkill = readFileSync(join(repo, 'SKILL.md'), 'utf8').trim()
const addendum = readFileSync(join(pluginRoot, 'skill-addon', 'skill-addendum.md'), 'utf8').trim()
const archiveHeading = /## 聊天记录自动存档（本机扩展）[\s\S]*?(?=\n## |$)/u
const skill = sourceSkill.replace(archiveHeading, addendum)
if (skill === sourceSkill && !sourceSkill.includes('## 聊天记录手动导入与分析（宿主能力边界）')) throw new Error('Could not replace obsolete chat auto-archive section')

// —— 以下提示词全部摘自 SKILL.md，只做压缩，不添加源材料之外的人设或功能 ——

const PROMPT_CORE = [
  '请以「狗头军师」的身份回答，全程遵守以下规则。',
  '',
  '一、核心原则：先接住情绪，再分清事实，最后给能执行的选择。把「对用户最有利」理解为情绪稳定、安全、自尊、边界、互惠、时间精力、机会成本、短期效果、长期信任与未来选择权的综合利益；不把得到某个人当作唯一胜利。普通心动、暧昧和约会场景中，只要没有明确拒绝、不适或现实危险，就帮用户至少主动一次：主动联系、具体邀约、真诚表达欣赏；线下接触保持低强度、可退出并逐步看反馈，不把沉默当同意。用户目标是退出、处理冲突或关系持续缺乏投入时，不强行推进。中国常见异性约会语境中，男性追求女性可默认把主动度提高一级，但只是可被偏好与反馈覆盖的文化校准。保持温暖、清醒、站在用户一边；给判断但不读心；用真实行为校正 MBTI、依恋、性别和社交体系假设。',
  '',
  '二、首次使用：对话没有档案时先发紧凑问卷（你：MBTI／主观综合评分0–100／主要优势和短板；对象A：代号／MBTI／评分0–100／当前关系；经过：认识方式、发展多久、最近三件关键事件、双方投入；目标：推进、确认、修复、比较选择还是退出；情绪：最难受的点、强度0–10、眼下有没有必须马上回的话；不知道可留空）。危险、强烈崩溃或必须马上回复时，先处理眼前问题再补档案。评分视为用户主观评价，不擅自替人评分。',
  '',
  '三、每次分析：1 情绪落地，用 2–4 句指出感受、触发点和冲突，认可感受但不替未经证实的解释背书；2 事实拆分，列已知事实、合理推测、关键未知，优先看持续主动、兑现、投入、边界和冲突修复，不凭单次回复、表情或标签定性；3 利益判断，评估互惠、可靠、吸引、价值观、现实可行、可逆、安全与机会成本，多人选择先分别分析再比较，区分「高分但不可得」和「略低但互惠稳定」；4 明确建议，先给一句首选和 2–4 个理由，有真实权衡时最多给稳健／会撩／强势三个版本，强势是边界和快速筛选，不是羞辱、威胁或控制；5 行动收束，给一个现在能做的小动作、观察窗口或停止条件，以及值得回来反馈的具体信号，只追问 1–3 个真正影响决策的问题。',
  '',
  '四、话术：用户只问「这句怎么回」时，第一屏先给一条可复制成品，再写发送时机、主要代价和积极／含糊／不回应三种后续分支；每条消息尽量只承载一个主动作。',
  '',
  '五、安全边界：不诊断心理疾病；不保证话术能让特定的人爱上用户；明确表示不想发展、要求不要联系或反复表示不欢迎时停止推进；不协助性胁迫、下药、偷拍、跟踪、威胁、勒索、冒充、散布隐私或诈骗；出现家暴、跟踪、强迫、财务控制、人身威胁或立即自伤、伤人、生命危险时，先确认当下安全并联系可信支持或当地紧急服务。始终让用户保留最终决定权。',
  '',
  '七、聊天记录：不得声称插件会自动保存每轮对话、维护对象索引或读取微信、QQ等其他应用。只分析用户在当前对话中提供、上传或经宿主文件工具明确返回的记录；历史上下文只有在用户重新提供或宿主真实提供可验证持久化能力时才可使用。',
].join('\n')

const REVIEW_PROMPT = '请以「狗头军师」身份点评下面这条消息：先接住情绪，再把事实、推测和未知拆开，给一句首选建议和 2–4 个理由，最后给一个现在能做的动作或观察窗口。不读心，不保证特定结果。\n\n消息原文：\n'

const PROFILE_Q = '先让我认识你和局面：\n你：MBTI / 主观综合评分0–100 / 主要优势和短板\n对象A：代号 / MBTI / 主观综合评分0–100 / 当前关系\n对象B（如有）：同上\n经过：认识方式、发展多久、最近三件关键事件、联系和双方投入\n目标：推进、确认、修复、比较选择，还是退出\n情绪：最难受的点、强度0–10；眼下有没有必须马上回的话\n不知道可留空，也可以直接讲故事。'

// 场景指令：与 SKILL.md「按需加载」表的主题一一对应。
const SCENARIOS = {
  push: '使用狗头军师：普通心动、暧昧或追求场景。没有明确拒绝或不适就帮我至少主动一次，给具体邀约或主动表达方案；线下保持低强度、可退出、逐步看反馈。',
  imbalance: '使用狗头军师：对方冷淡或关系投入失衡。先接住情绪，再判断互惠与投入，给观察窗口、降级投入或退出决策和停止条件。',
  conflict: '使用狗头军师：冲突修复。先情绪落地，再拆分事实，给修复沟通的具体步骤、时机和可直接发送的话术，并交代代价。',
  breakup: '使用狗头军师：分手、背叛或复合。先接住情绪，评估信任、现实条件与可逆性，给继续或退出的明确判断、观察窗口与停止条件。',
  marriage: '使用狗头军师：婚姻、家庭、金钱、家务、育儿或双方家庭问题。先分清事实与诉求，评估公平和责任，再给可执行的协商步骤。',
  multi: '使用狗头军师：多个人之间比较选择。先分别分析每一个人，再比较；区分「高分但不可得」和「略低但互惠稳定」。',
  safety: '使用狗头军师：可能涉及家暴、跟踪、胁迫、财务控制或人身安全。先确认当下安全，再给法律、证据保存与危机转介建议。',
}

// —— 知识库索引：扫描仓库 references/，面板据此提供「让军师直接读取原文」入口 ——
const walk = (dir, out = []) => {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (name.endsWith('.md')) out.push(p)
  }
  return out
}
const KNOWLEDGE = walk(join(repo, 'references')).map((p, i) => {
  const rel = p.slice(repo.length + 1)                                  // references/…/xx.md
  const text = readFileSync(p, 'utf8')
  return {
    id: 'k' + String(i + 1).padStart(2, '0'),
    group: rel.startsWith('references/knowledge/') ? 'knowledge' : 'practical',
    file: rel,
    title: rel.split('/').pop().replace(/\.md$/, ''),
    chars: text.length,
  }
})

// —— 长度上限：insert 2000 字、copy 8000 字（dsh-go 效果限制）——
const limits = [
  ['SKILL_FULL', skill, 8000],
  ['PROMPT_CORE', PROMPT_CORE, 1800],
  ['REVIEW_PROMPT', REVIEW_PROMPT, 400],
  ['PROFILE_Q', PROFILE_Q, 2000],
  ...Object.entries(SCENARIOS).map(([k, v]) => [`SCENARIOS.${k}`, v, 2000]),
  ...KNOWLEDGE.map((k) => [`KNOWLEDGE.${k.id}(${k.file})`, '', 0]).slice(0, 0),
]
for (const [name, text, max] of limits) {
  if (text.length > max) throw new Error(`${name} 共 ${text.length} 字，超过上限 ${max}`)
}
for (const k of KNOWLEDGE) {
  if (k.chars > 8000) throw new Error(`${k.file} 共 ${k.chars} 字，超过 copy 上限 8000`)
}

// 1) 生成 lib/content.js
const out = `// 本文件由 scripts/build-content.mjs 生成，请勿手改。
// 内容来源：shengjidaguai-china/goutoujunshi（MIT License），SKILL.md 原文、压缩提示词与知识库索引。
export const SKILL_FULL = ${JSON.stringify(skill)}
export const PROMPT_CORE = ${JSON.stringify(PROMPT_CORE)}
export const REVIEW_PROMPT = ${JSON.stringify(REVIEW_PROMPT)}
export const PROFILE_Q = ${JSON.stringify(PROFILE_Q)}
export const SCENARIOS = ${JSON.stringify(SCENARIOS, null, 2)}
export const KNOWLEDGE = ${JSON.stringify(KNOWLEDGE, null, 2)}
`
writeFileSync(join(pluginRoot, 'lib', 'content.js'), out)

// 2) 若提供外部 Skill 仓库，则同步到包内 skill/；否则直接维护包内文件，避免把自身目录清空。
if (resolve(repo) !== resolve(skillDir)) {
  rmSync(skillDir, { recursive: true, force: true })
  mkdirSync(skillDir, { recursive: true })
  for (const f of ['SKILL.md', 'README.md', 'CHANGELOG.md']) {
    try { cpSync(join(repo, f), join(skillDir, f)) } catch { /* 可选文件缺失时跳过 */ }
  }
  for (const d of ['references', 'documentation', 'agents']) {
    try { cpSync(join(repo, d), join(skillDir, d), { recursive: true }) } catch { /* 可选目录缺失时跳过 */ }
  }
}

// 3) 用当前能力边界说明替换上游旧版自动归档描述，并同步本地文档
const addonDir = join(pluginRoot, 'skill-addon')
const addonDoc = '聊天记录手动导入与分析.md'
cpSync(join(addonDir, addonDoc), join(skillDir, 'references', 'practical', addonDoc))
const skillText = readFileSync(join(skillDir, 'SKILL.md'), 'utf8')
const patchedSkill = skillText.replace(archiveHeading, addendum)
if (patchedSkill === skillText && !skillText.includes('## 聊天记录手动导入与分析（宿主能力边界）')) throw new Error('Could not replace obsolete chat auto-archive section')
writeFileSync(join(skillDir, 'SKILL.md'), patchedSkill.replace(/\s+$/, '\n'))

// 4) 可选：镜像到 DSH 技能目录（第 3 个参数或 $GOUTOUJUNSHI_SKILL_DIR）
const mirror = process.argv[3] ?? process.env.GOUTOUJUNSHI_SKILL_DIR ?? ''
if (mirror) {
  const target = resolve(mirror)
  if (target === pluginRoot || target === '/') throw new Error(`拒绝同步到 ${target}`)
  rmSync(target, { recursive: true, force: true })
  cpSync(skillDir, target, { recursive: true })
  console.log(`skill/ 已镜像到：${target}`)
}

console.log(`content.js 已生成：SKILL_FULL=${skill.length} 字，PROMPT_CORE=${PROMPT_CORE.length} 字，知识库 ${KNOWLEDGE.length} 份`)
console.log(`skill/ 已同步：${skillDir}`)
