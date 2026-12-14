import Schema from '@deepseek-ai/schemastery'

/** Profile-owned, live-editable settings for the Harness system-prompt adapter. */
export const Config = Schema.object({
  enabled: Schema.boolean().default(false).description('开启狗头军师分析规则，并应用于后续模型请求。').volatile(),
  analysisLevel: Schema.union(['light', 'standard', 'deep']).default('standard').description('设置默认分析深度。').volatile(),
  responseStyle: Schema.union(['natural', 'concise', 'warm', 'analytical']).default('natural').description('设置默认回复风格。').volatile(),
  confirmationRequired: Schema.boolean().default(true).description('学习候选必须经过用户明确确认，才可作为已保存知识。').volatile(),
  learningEnabled: Schema.boolean().default(false).description('允许生成学习候选；未经确认不得写入知识库。').volatile(),
  customKnowledge: Schema.string().max(12000).role('textarea').default('').description('旧版自定义知识兼容字段；新内容请使用知识库管理页。').volatile(),
  knowledgeBase: Schema.string().max(24000).default('[]').description('知识库条目，采用配置档案持久化。每次请求注入上限为 8,000 字。').volatile(),
  approvedLearning: Schema.string().max(8000).role('textarea').default('').description('由用户检查并明确确认的学习内容。每次请求最多注入 6,000 字。').volatile(),
})
