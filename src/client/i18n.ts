/** Locale dictionaries (zh is the key-set source of truth; en must be complete against it). */
export const zh = {
  'meta.title': 'SuperMax',
  'meta.description': '最高思考深度 + 规划/Loss/验收/多轮迭代的强制深度工作流。',
  'button.label': 'SuperMax',
  'button.on': '关闭 SuperMax（恢复原思考深度）',
  'button.off': '开启 SuperMax：最高思考深度 + 至少 {minEchoes} 轮迭代验收',
  'button.pending': '正在切换…',
  'hint.off': '注意：开启将极大增加token消耗',
  'hint.offShort': '高token消耗',
  'hint.echo': 'Echo {echo}',
  'hint.detail': '注意：开启 SuperMax 后将切换至最高思考深度并执行多轮深度验收迭代，极大增加 token 消耗。',
  'error.failed': 'SuperMax 切换失败：{message}'
}

export const en: Record<keyof typeof zh, string> = {
  'meta.title': 'SuperMax',
  'meta.description': 'Highest reasoning effort plus an enforced plan / loss / acceptance / multi-echo deep-work loop.',
  'button.label': 'SuperMax',
  'button.on': 'Turn SuperMax off (restore previous reasoning effort)',
  'button.off': 'Turn SuperMax on: highest reasoning effort + at least {minEchoes} reviewed iterations',
  'button.pending': 'Switching…',
  'hint.off': 'Note: Enabling greatly increases token usage',
  'hint.offShort': 'High token usage',
  'hint.echo': 'Echo {echo}',
  'hint.detail': 'Note: SuperMax forces maximum reasoning effort and runs multi-echo reviewed iterations, greatly increasing token usage.',
  'error.failed': 'SuperMax toggle failed: {message}'
}
