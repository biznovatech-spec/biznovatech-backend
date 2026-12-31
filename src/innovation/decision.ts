export const defaultCriteria = [
  { key: 'commercial', label: 'Potencial comercial', weight: 1 },
  { key: 'market', label: 'Demanda del mercado', weight: 1 },
  { key: 'technical', label: 'Viabilidad técnica', weight: 1 },
  { key: 'profit', label: 'Rentabilidad esperada', weight: 1 },
  { key: 'innovation', label: 'Nivel de innovación', weight: 1 },
  { key: 'scale', label: 'Escalabilidad', weight: 1 },
  { key: 'alignment', label: 'Alineación empresarial', weight: 1 },
]

export function weightedScore(criteria: { key: string; weight: number }[], scores: Record<string, number>) {
  const total = criteria.reduce((sum, item) => sum + item.weight, 0)
  return Math.round(criteria.reduce((sum, item) => sum + item.weight * scores[item.key], 0) / total * 100) / 100
}

export const majority = (size: number) => Math.floor(size / 2) + 1
const outcomes = { APPROVE: 'APPROVED', REJECT: 'REJECTED', CHANGES: 'CHANGES', POSTPONE: 'POSTPONED' } as const
export type Decision = keyof typeof outcomes

export function outcome(votes: Decision[], required: number) {
  const decisive = (Object.keys(outcomes) as Decision[]).filter((decision) => votes.filter((vote) => vote === decision).length >= required)
  return decisive.length === 1 ? outcomes[decisive[0]] : 'EVALUATION'
}
