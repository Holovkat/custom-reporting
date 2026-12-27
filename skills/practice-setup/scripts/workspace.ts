export type Request = {
  action: 'create' | 'select'
  repository: string
  practice: string
  industry: string
  client: string
  worker: { name: string; task: string; model: string; reasoning: string }
}

export type Snapshot = {
  repositoryId: string
  branchId: string
  head: string
  paths: Map<string, string> // Git path -> file mode
  profile?: string
  readBytes(path:string): Promise<Uint8Array | undefined>
  readText(path: string): Promise<string | undefined>
}

export type Store = {
  read(repository: string): Promise<Snapshot>
  commit(snapshot: Snapshot, files: Record<string, string | Uint8Array>, headline?: string): Promise<string>
}

const invalid = 'Use a clear name without path separators, control characters or trailing dots.'
function name(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 100 ||
      /[\p{C}\/\\:*?"<>|%]|\.\.|\.$/u.test(value.normalize('NFKC').trim())) {
    throw new Error(invalid)
  }
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ')
}

export function key(value: string): string {
  const id = name(value).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
  if (!id || /^(con|prn|aux|nul|com\d|lpt\d)$/.test(id) || Buffer.byteLength(id) > 180)
    throw new Error('Choose a more distinctive client name that can be used as a folder.')
  return id
}

function validate(input: Request) {
  if (!input || !['create', 'select'].includes(input.action))
    throw new Error('Choose create or select. Selection never creates a client.')
  if (typeof input.repository !== 'string' ||
      !/^[a-z0-9][a-z0-9-]*\/[a-z0-9_-][a-z0-9_.-]*$/i.test(input.repository) ||
      input.repository.includes('..') || input.repository.endsWith('.'))
    throw new Error('Use the private GitHub owner/repository name, without a URL or path.')
  const { name: workerName, task, model, reasoning } = input.worker ?? {}
  for (const field of [workerName, task, model, reasoning]) {
    if (typeof field !== 'string' || !field.trim() || field.length > 200 || /\p{C}/u.test(field))
      throw new Error('Stop and obtain the named cloud worker launch receipt from Dot.')
  }
  const client = name(input.client)
  return {
    repository: input.repository, action: input.action,
    practice: name(input.practice), industry: name(input.industry), client, id: key(client),
    worker: { name: workerName, task, model, reasoning },
  }
}

const mismatch = 'Select the repository for this practice and industry. Check its practice.json before retrying.'
const conflict = 'Ambiguous or conflicting client folder. Check the registered name and choose a distinct client.'
const unsafe = 'Workspace paths conflict or are missing. Restore the expected folders before retrying.'

function plan(request: Pick<ReturnType<typeof validate>, 'practice'|'industry'|'client'|'action'|'id'>, snapshot: Snapshot) {
  const { practice, industry, client, action, id } = request
  const { paths, repositoryId } = snapshot
  const root = 'clients/' + id
  const folders = ['evidence', 'templates', 'reports'].map(folder => root + '/' + folder)
  const shared = ['templates', 'industries']
  const required = ['clients', ...shared, root, ...folders]
  for (const [path, mode] of paths) {
    const normal = path.normalize('NFKC').toLowerCase()
    if (required.includes(normal) && (path !== normal || mode !== '040000')) throw new Error(unsafe)
    if (normal === 'practice.json' && (path !== normal || mode !== '100644')) throw new Error(unsafe)
    if (normal.startsWith('clients/') && normal.split('/').length === 2 &&
        key(normal.slice(8)) === id && path !== root) throw new Error(conflict)
  }

  const first = snapshot.profile === undefined
  if (first && (paths.has('practice.json') || paths.has('clients') || shared.some(p => paths.has(p))))
    throw new Error('Existing workspace folders have no verified practice.json. Restore the registry or select a new dedicated private repository.')
  const profile = first
    ? { version: 1, repositoryId, practice, industry, clients: [] }
    : JSON.parse(snapshot.profile!)
  if (profile?.version !== 1 || profile.repositoryId !== repositoryId ||
      profile.practice !== practice || profile.industry !== industry || !Array.isArray(profile.clients))
    throw new Error(mismatch)

  const clients = new Map<string, string>()
  for (const registered of profile.clients) {
    const clientId = key(registered)
    if (clients.has(clientId)) throw new Error(conflict)
    clients.set(clientId, registered)
  }
  if (!first && [...shared, 'clients'].some(path => !paths.has(path))) throw new Error(unsafe)
  const existing = clients.get(id)
  if (existing && existing.toLowerCase() !== client.toLowerCase()) throw new Error(conflict)
  const files: Record<string, string> = {}
  if (existing) {
    if (!paths.has(root) || folders.some(path => !paths.has(path))) throw new Error(unsafe)
  } else {
    if (paths.has(root)) throw new Error(conflict)
    if (action === 'select') throw new Error('Client not found. Check the practice and client or explicitly request creation.')
    profile.clients.push(client)
    files['practice.json'] = JSON.stringify(profile, null, 2) + '\n'
    for (const folder of [...(first ? shared : []), ...folders]) files[folder + '/.gitkeep'] = '\n'
  }
  return { client: existing ?? client, root, folders, files }
}

// Resolve a task against the very same revision used to read its private templates.
export async function selectClient(input: Request, store: Store) {
  const request = validate({ ...input, action: 'select' })
  const snapshot = await store.read(request.repository)
  const { client, root } = plan(request, snapshot)
  return { request: { ...request, client }, root, snapshot }
}

export async function setup(input: Request, store: Store) {
  const request = validate(input)
  const before = await store.read(request.repository)
  const selection = plan(request, before)
  const changed = Object.keys(selection.files).length > 0
  let revision = before.head
  if (changed) {
    revision = await store.commit(before, selection.files)
    const after = await store.read(request.repository)
    if (after.head !== revision || after.branchId !== before.branchId ||
        after.profile !== selection.files['practice.json'])
      throw new Error('Save could not be verified. Reopen setup with select before retrying.')
    plan({ ...request, action: 'select' }, after)
  }
  const { client, root, folders } = selection
  return { ...request, client, root, folders, revision, status: changed ? 'created' : 'selected' }
}

// Read-only recovery starts with the exact registered client; no task setup, shared active client or write.
export function registeredClient(client:string,snapshot:Snapshot){
  const profile=JSON.parse(snapshot.profile??'null');if(!profile||profile.repositoryId!==snapshot.repositoryId)throw Error('Reconnect the correct private practice workspace.')
  const value=name(client);return plan({practice:name(profile.practice),industry:name(profile.industry),client:value,action:'select',id:key(value)},snapshot)
}
