import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, type Request } from '../skills/practice-setup/scripts/workspace.ts'
import { github } from '../skills/practice-setup/scripts/github.ts'

const request: Request = {
  action: 'create', repository: 'sample/practice', practice: 'Sample Advisory',
  industry: 'Building', client: 'North Co',
  worker: { name: 'setup', task: '/root/setup', model: 'example', reasoning: 'high' },
}

// Model GitHub's branch, tree and blobs in memory. No live workspace writes.
function fixture() {
  const files = new Map<string, string>()
  const modes = new Map<string, string>()
  const state = {
    visibility: 'PRIVATE', permission: 'WRITE', truncated: false, stale: false,
    head: 'initial', writes: 0, reads: 0, files, modes, changedAfterSave: false,
  }
  function add(path: string, contents: string) {
    const parts = path.split('/')
    for (let n = 1; n < parts.length; n++) modes.set(parts.slice(0, n).join('/'), '040000')
    modes.set(path, '100644')
    files.set(path, contents)
  }
  const store = github('fixture', async (url, options) => {
    const path = new URL(String(url)).pathname
    const body = options?.body && JSON.parse(String(options.body))
    if (body?.variables.input) {
      state.writes++
      const input = body.variables.input
      assert.equal(input.branch.id, 'branch')
      if (state.stale || input.expectedHeadOid !== state.head) return Response.json({ errors: [{}] })
      for (const { path, contents } of input.fileChanges.additions)
        add(path, Buffer.from(contents, 'base64').toString())
      state.head = 'commit-' + state.writes
      const oid = state.head
      if (state.changedAfterSave) state.head = 'newer-commit'
      return Response.json({ data: { createCommitOnBranch: { commit: { oid } } } })
    }
    state.reads++
    if (path === '/graphql') return Response.json({ data: { repository: {
      id: 'repo', nameWithOwner: request.repository, visibility: state.visibility,
      viewerPermission: state.permission, isArchived: false,
      defaultBranchRef: { id: 'branch', target: { oid: state.head, tree: { oid: 'tree' } } },
    } } })
    if (path.endsWith('/trees/tree')) return Response.json({
      sha: 'tree', truncated: state.truncated,
      tree: Array.from(modes, ([path, mode]) => ({ path, mode, sha: 'blob' })),
    })
    assert.ok(path.endsWith('/blobs/blob'))
    return Response.json({ sha: 'blob', encoding: 'base64',
      content: Buffer.from(files.get('practice.json')!).toString('base64') })
  })
  return { state, add, run: (change: Partial<Request> = {}) => setup({ ...request, ...change }, store) }
}

test('two clients, same month, private edits survive setup and selection', async () => {
  const { state, run, add } = fixture()
  const north = await run()
  assert.equal(north.status, 'created')
  assert.deepEqual(north.worker, request.worker)
  assert.deepEqual(north.folders, ['clients/north-co/evidence', 'clients/north-co/templates', 'clients/north-co/reports'])
  add('templates/style.json', 'custom practice branding')
  add(north.root + '/templates/layout.json', 'private edit')
  add(north.root + '/reports/2026-11/report.pdf', 'north')
  const south = await run({ client: 'South Co' })
  add(south.root + '/reports/2026-11/report.pdf', 'south')
  assert.equal(state.files.get('templates/style.json'), 'custom practice branding')
  assert.equal(state.files.get(north.root + '/templates/layout.json'), 'private edit')
  const snapshot = new Map(state.files)
  const selected = await run({ action: 'select', client: 'north co' })
  assert.equal(selected.root, north.root)
  assert.equal(selected.status, 'selected')
  assert.equal((await run()).status, 'selected')
  assert.equal(state.writes, 2)
  assert.deepEqual(state.files, snapshot)
})

test('reject unsafe inputs and missing worker receipts before connecting', async () => {
  const { state, run } = fixture()
  for (const client of ['../north', 'a/b', 'a\\b', 'a／b', 'a%2fb', 'NUL', '.', ' ', 'a\u0000b'])
    await assert.rejects(run({ client }))
  await assert.rejects(run({ repository: 'org/repo/extra' }))
  await assert.rejects(run({ worker: { ...request.worker, task: '' } }), /worker/)
  assert.equal(state.reads, 0)
  assert.equal(state.writes, 0)
})

test('refuse inaccessible or incomplete workspaces before writing', async () => {
  const { state, run } = fixture()
  assert.throws(() => github(''), /Reconnect/)
  for (const visibility of ['PUBLIC', 'INTERNAL']) {
    state.visibility = visibility
    await assert.rejects(run(), /private repository/)
  }
  state.visibility = 'PRIVATE'
  state.permission = 'READ'
  await assert.rejects(run(), /Reconnect/)
  state.permission = 'WRITE'
  state.truncated = true
  await assert.rejects(run(), /folder list/)
  state.truncated = false
  await assert.rejects(run({ action: 'select' }), /not found/)
  state.modes.set('clients', '120000')
  await assert.rejects(run(), /paths/)
  state.modes.set('clients', '040000')
  await assert.rejects(run(), /Restore the registry/)
  assert.equal(state.writes, 0)
})

test('never merge a name collision, adopt an unmanaged client or change practice', async () => {
  const { state, run, add } = fixture()
  await run()
  await assert.rejects(run({ client: 'North-Co' }), /Ambiguous/)
  await assert.rejects(run({ practice: 'Different' }), /practice/)
  await assert.rejects(run({ industry: 'Different' }), /industry/)
  add('clients/other/reports/existing.pdf', 'other')
  await assert.rejects(run({ client: 'Other' }), /conflicting/)
  state.modes.set('clients/north-co/evidence', '120000')
  await assert.rejects(run({ action: 'select' }), /paths/)
  assert.equal(state.writes, 1)
})

test('do not retry a rejected commit or claim success', async () => {
  const { state, run } = fixture()
  state.stale = true
  await assert.rejects(run(), /Save not confirmed/)
  assert.equal(state.writes, 1)
  assert.equal(state.files.size, 0)
})

test('a changed readback requires reselection and never repeats the write', async () => {
  const { state, run } = fixture()
  state.changedAfterSave = true
  await assert.rejects(run(), /could not be verified/)
  const recovered = await run({ action: 'select' })
  assert.equal(recovered.revision, 'newer-commit')
  assert.equal(state.writes, 1)
})
