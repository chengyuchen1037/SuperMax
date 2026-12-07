/** Locale dictionaries (zh is the key-set source of truth; en must be complete against it). */
export const zh = {
  'meta.title': 'SuperMax',
  'meta.description': '最高思考深度 + 2/4/8 软迭代档位 + 可执行校验棘轮与独立子智能体多轮审阅交付。',
  'button.label': 'SuperMax',
  'button.on': '关闭 SuperMax（当前软偏好 ~{tier} 轮，点击恢复原思考深度）',
  'button.off': '开启 SuperMax：最高思考深度 + 多轮审阅（点击上方可选 2 / 4 / 8 软轮次偏好）',
  'button.pending': '正在切换…',
  'tier.groupLabel': '软迭代轮次偏好',
  'tier.prefix': '轮次',
  'tier.optionTitle': '软迭代偏好：{tier} 轮（达标提前收敛，未达标自动续推）',
  'hint.off': '注意：开启将极大增加token消耗',
  'hint.offShort': '高token消耗',
  'hint.echo': 'Echo {echo} · ~{tier}',
  'hint.detail': '软迭代偏好 ~{tier} 轮（点击可展开 2 / 4 / 8 档位切换）：自动启用最高思考深度与可执行验收护栏。',
  'error.failed': 'SuperMax 切换失败：{message}',
}

export const en: Record<keyof typeof zh, string> = {
  'meta.title': 'SuperMax',
  'meta.description': 'Maximum reasoning effort + 2/4/8 soft iteration tiers + executable verifier ratchet and independent subagent review.',
  'button.label': 'SuperMax',
  'button.on': 'Turn SuperMax off (active soft target ~{tier} echoes; restores previous reasoning effort)',
  'button.off': 'Turn SuperMax on: highest reasoning effort + multi-echo review (2 / 4 / 8 soft tier selector)',
  'button.pending': 'Switching…',
  'tier.groupLabel': 'Soft iteration count preference',
  'tier.prefix': 'Echoes',
  'tier.optionTitle': 'Soft iteration preference: ~{tier} echoes (converges early when verified, continues if defects remain)',
  'hint.off': 'Note: Enabling greatly increases token usage',
  'hint.offShort': 'High token usage',
  'hint.echo': 'Echo {echo} · ~{tier}',
  'hint.detail': 'Soft iteration preference ~{tier} echoes (click to switch 2 / 4 / 8 tiers) with maximum reasoning effort.',
  'error.failed': 'SuperMax toggle failed: {message}',
}
