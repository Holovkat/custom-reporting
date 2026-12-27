import assert from 'node:assert/strict'
import { setup, type Request } from '../skills/practice-setup/scripts/workspace.ts'
import { github } from '../skills/practice-setup/scripts/github.ts'

export const request: Request = {
  action: 'create', repository: 'sample/practice', practice: 'Sample Advisory',
  industry: 'Building', client: 'North Co',
  worker: { name: 'setup', task: '/root/setup', model: 'example', reasoning: 'high' },
}

// Model GitHub's branch, tree and blobs in memory. No live workspace writes.
export function fixture(access:'read'|'write'='write') {
  const binary = new Map<string,Buffer>()
  const files = new Map<string, string>()
  const modes = new Map<string, string>()
  const state = {
    visibility: 'PRIVATE', permission: 'WRITE', truncated: false, stale: false,
    head: 'initial', writes: 0, reads: 0, files, modes, changedAfterSave: false,
  }
  function add(path: string, value: string | Uint8Array) {
    const contents=Buffer.from(value).toString(); binary.set(path,Buffer.from(value))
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
        add(path, Buffer.from(contents, 'base64'))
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
      tree: Array.from(modes, ([path, mode]) => ({ path, mode, sha: Buffer.from(path).toString('hex'), size: files.get(path)?.length })),
    })
    assert.ok(path.includes('/blobs/'))
    const sha = path.split('/').at(-1)!
    const file = Buffer.from(sha, 'hex').toString()
    return Response.json({ sha, encoding: 'base64',
      content: binary.get(file)!.toString('base64') })
  },access)
  const exportSnapshot=()=>({head:state.head,files:Object.fromEntries([...binary.entries()].map(([p,b])=>[p,b.toString('base64')]))})
  return { state, store, add, exportSnapshot, run: (change: Partial<Request> = {}) => setup({ ...request, ...change }, store) }
}
