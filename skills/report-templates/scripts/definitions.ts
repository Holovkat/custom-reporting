// Trusted report vocabulary. Private settings can select entries, never supply code.
type Formula = [operation: 'add' | 'subtract' | 'percent', left: string, right: string]
export type Definition = {
  unit: 'cents' | 'count'
  evidence: string[]
  calculations: Record<string, Formula>
  panels: string[]
  sections: Record<string, string[]>
  breakdowns: Record<string, { total: string; parts: string[] }>
}

export const definitions: Record<string, Definition> = {
  monthly: {
    unit: 'cents',
    evidence: ['revenue', 'directCosts', 'operatingExpenses', 'cash', 'receivables', 'liabilities', 'equity'],
    calculations: {
      grossProfit: ['subtract', 'revenue', 'directCosts'],
      netProfit: ['subtract', 'grossProfit', 'operatingExpenses'],
      netMargin: ['percent', 'netProfit', 'revenue'],
      expenses: ['add', 'directCosts', 'operatingExpenses'],
      assets: ['add', 'cash', 'receivables'],
    },
    panels: ['netProfit', 'grossProfit', 'netMargin', 'expenses', 'revenue', 'cash', 'receivables', 'liabilities', 'equity'],
    sections: {
      performance: ['revenue', 'directCosts', 'grossProfit', 'operatingExpenses', 'netProfit', 'netMargin'],
      position: ['cash', 'receivables', 'assets', 'liabilities', 'equity'],
    },
    breakdowns: { labourMaterials: { total: 'directCosts', parts: ['labour', 'materials'] } },
  },
  service: {
    unit: 'count',
    evidence: ['requests', 'completed'],
    calculations: {
      remaining: ['subtract', 'requests', 'completed'],
      completionRate: ['percent', 'completed', 'requests'],
    },
    panels: ['completed', 'remaining', 'completionRate'],
    sections: { workload: ['requests', 'completed', 'remaining', 'completionRate'] },
    breakdowns: {},
  },
}

export type Options = {
  palette?: 'teal' | 'navy' | 'slate'
  lead?: string
  breakdown?: string
  logoPng?: string
}

function png(value: unknown) {
  if (typeof value !== 'string' || value.length > 900000) return false
  const bytes = Buffer.from(value, 'base64')
  return bytes.toString('base64') === value &&
    bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
    bytes.subarray(12, 16).toString() === 'IHDR' &&
    bytes.subarray(-8).toString('hex') === '49454e44ae426082'
}

export function settings(value: unknown, definition: Definition, allowLogo: boolean): Options {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Expected a JSON object of template options.')
  const choices: Record<string, string[]> = {
    palette: ['teal', 'navy', 'slate'],
    lead: definition.panels,
    breakdown: ['none', ...Object.keys(definition.breakdowns)],
  }
  for (const [field, option] of Object.entries(value)) {
    if (field === 'logoPng' && allowLogo && png(option)) continue
    if (!Object.hasOwn(choices, field) || typeof option !== 'string' || !choices[field].includes(option))
      throw new Error('Use supported template choices only. Keep logos at report or client scope.')
  }
  return value as Options
}

export type Sample = {
  client: string
  period: string
  values: Record<string, number>
}

// A sample is a draft from already mapped export values, never an issued calculation.
export function example(definition: Definition, options: Options, sample: Sample) {
  const split = definition.breakdowns[options.breakdown ?? 'none']
  const evidence = [...definition.evidence, ...(split?.parts ?? [])]
  const values: Record<string, number | null> = {}
  const gaps: string[] = []
  for (const field of evidence) {
    const value = sample.values[field]
    if (value === undefined) gaps.push('Supply ' + field)
    else if (!Number.isSafeInteger(value)) throw new Error('Use whole counts or monetary minor units.')
    values[field] = value ?? null
  }
  if (split && split.parts.every(k => values[k] !== null) && values[split.total] !== null &&
      split.parts.reduce((sum, k) => sum + values[k]!, 0) !== values[split.total])
    gaps.push('Reconcile the breakdown with ' + split.total)

  for (const [field, [op, left, right]] of Object.entries(definition.calculations)) {
    const a = values[left], b = values[right]
    if (a === null || b === null || (op === 'percent' && b === 0)) {
      values[field] = null
      continue
    }
    const result = op === 'percent' ? a / b * 100 : op === 'add' ? a + b : a - b
    if (op !== 'percent' && !Number.isSafeInteger(result)) throw new Error('Sample total exceeds safe range.')
    values[field] = result
  }
  const lead = options.lead ?? definition.panels[0]
  const panels = [lead, ...definition.panels.filter(k => k !== lead)]
  const sections = Object.fromEntries(Object.entries(definition.sections).map(([section, fields]) =>
    [section, fields.flatMap(k => k === split?.total ? [k, ...split.parts] : [k])]))
  return { unit: definition.unit, evidence, calculations: definition.calculations, panels, sections, values, gaps }
}
