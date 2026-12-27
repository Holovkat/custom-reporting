import { createHash } from 'node:crypto'
import { selectClient, key, type Request, type Store } from '../../practice-setup/scripts/workspace.ts'
import { renderPreview } from './preview.ts'
import { definitions, example, settings, type Options, type Sample } from './definitions.ts'

type Scope = 'practice' | 'industry' | 'client' | 'report'
type Input = {
  workspace: Request
  report: string
  sample: Sample
  scope: Scope
  edit?: Options
  manual?: boolean
  referencePdfSha256?: string
  approve?: string
}

function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

function checkPath(paths: Map<string, string>, file: string) {
  const parts = file.split('/')
  for (let i = 1; i <= parts.length; i++) {
    const path = parts.slice(0, i).join('/')
    const mode = paths.get(path)
    if (mode && mode !== (i === parts.length ? '100644' : '040000'))
      throw new Error('Use regular files and folders for private templates.')
  }
}

export async function template(input: Input, store: Store) {
  const { report, scope, sample, edit, manual, referencePdfSha256 } = input
  if (typeof report !== 'string' || !Object.hasOwn(definitions, report))
    throw new Error('Choose an installed report definition.')
  if (!['report', 'client', 'industry', 'practice'].includes(scope))
    throw new Error('Choose report, client, industry or practice.')
  if (manual && (edit !== undefined || scope === 'report'))
    throw new Error('Select one editable file at a reusable scope.')
  if (referencePdfSha256 !== undefined && (typeof referencePdfSha256 !== 'string' ||
      !/^[a-f0-9]{64}$/.test(referencePdfSha256))) throw new Error('Check the reference PDF digest.')
  const { request, root, snapshot } = await selectClient(input.workspace, store)
  if (sample?.client !== request.client || typeof sample.period !== 'string' ||
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(sample.period) || !sample.values ||
      typeof sample.values !== 'object' || Array.isArray(sample.values))
    throw new Error('Use mapped exports for the selected client and a YYYY-MM period.')

  const definition = definitions[report]
  const folders = {
    practice: 'templates',
    industry: 'industries/' + key(request.industry) + '/templates',
    client: root + '/templates',
  }
  const layers: Record<Scope, Options> = { practice: {}, industry: {}, client: {}, report: {} }
  const versions: Record<string, string> = {}
  const legacyIndustry='industries/'+encodeURIComponent(request.industry)+'/templates'
  let target = '', targetExists=false
  for (const level of ['practice', 'industry', 'client'] as const) {
    const path = folders[level] + '/approved/' + report + '.json'
    if (level === scope) target = path
    checkPath(snapshot.paths, path)
    let saved = await snapshot.readText(path)
    if(level===scope)targetExists=saved!==undefined
    if(level==='industry'&&saved===undefined&&legacyIndustry!==folders.industry){
      const legacy=legacyIndustry+'/approved/'+report+'.json';checkPath(snapshot.paths,legacy);saved=await snapshot.readText(legacy)
    }
    if (saved !== undefined) {
      layers[level] = settings(JSON.parse(saved), definition, level === 'client')
      versions[level] = digest(layers[level])
    }
  }

  let change = edit
  if (manual && scope !== 'report') {
    const path = folders[scope] + '/' + report + '.json'
    checkPath(snapshot.paths, path)
    let file = await snapshot.readText(path)
    if(scope==='industry'&&file===undefined&&legacyIndustry!==folders.industry){
      const legacy=legacyIndustry+'/'+report+'.json';checkPath(snapshot.paths,legacy);file=await snapshot.readText(legacy)
    }
    if (file === undefined) throw new Error('Place the editable template at ' + path)
    try {
      change = settings(JSON.parse(file), definition, scope === 'client')
    } catch {
      throw new Error('Invalid edit in ' + path + '. Fix it or omit manual to use the last approved settings.')
    }
  }
  if (change !== undefined) {
    const patch = settings(change, definition, scope === 'client' || scope === 'report')
    layers[scope] = manual ? patch : { ...layers[scope], ...patch }
  }

  const options: Options = { palette: 'teal', breakdown: 'none', ...layers.practice, ...layers.industry,
    ...layers.client, ...layers.report }
  const preview = example(definition, options, sample)
  const pin = {
    repository: request.repository, revision: snapshot.head, client: request.client, practice:request.practice,
    period: sample.period, report, definition: digest(definition), versions,
    options, referencePdfSha256, sample: digest(sample),
  }
  // Bind consent to the exact proposed layer, even where a narrower setting masks it.
  const proposed = layers[scope]
  const artifact=await renderPreview({pin,preview,scope})
  const approval = digest({ pin, scope, proposed, preview, rendered:artifact.sha256 })
  const result = { scope, proposed, preview, pin, approval, artifact }
  if (input.approve === undefined) return { ...result, status: 'preview' }
  if (input.approve !== approval) throw new Error('Preview changed. Review the latest example before approving.')
  if (preview.gaps.length) throw new Error('Resolve the missing or inconsistent evidence before approval.')
  if (scope === 'report') return { ...result, status: 'applied-once' }
  if (change === undefined) throw new Error('Choose an edit before saving.')
  if (targetExists && digest(proposed) === versions[scope]) return { ...result, status: 'unchanged' }

  // Write only this layer. Never promote merged client settings, examples or references.
  const content = JSON.stringify(proposed, null, 2) + '\n'
  const revision = await store.commit(snapshot, { [target]: content }, 'Save approved report template')
  const after = await store.read(request.repository)
  if (after.head !== revision || after.repositoryId !== snapshot.repositoryId ||
      after.branchId !== snapshot.branchId || await after.readText(target) !== content)
    throw new Error('Could not confirm the saved template. Reopen the workspace before retrying.')
  return { ...result, status: 'saved', savedRevision: revision }
}
