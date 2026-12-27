import type { Snapshot, Store } from './workspace.ts'

const reconnect = 'Reconnect GitHub for the correct private repository with read and write access to Contents.'
const uncertain = 'Save not confirmed. Check branch rules and access, then use select before retrying.'

const inspect = `query Workspace($owner:String!, $name:String!) {
  repository(owner:$owner, name:$name) {
    id nameWithOwner visibility isArchived viewerPermission
    defaultBranchRef { id target { oid ... on Commit { tree { oid } } } }
  }
}`

const save = `mutation Setup($input:CreateCommitOnBranchInput!) {
  createCommitOnBranch(input:$input) { commit { oid } }
}`

// Keep credentials on github.com. Do not echo requests or private API responses in errors.
export function github(token: string, send = fetch, access: 'write'|'read' = 'write'): Store {
  if (!token) throw new Error(reconnect)
  async function api(path: string, body?: object) {
    const response = await send('https://api.github.com/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(30000),
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!response.ok) throw new Error(reconnect)
    const result = await response.json()
    if (result.errors) throw new Error(reconnect)
    return result
  }

  return {
    async read(repository): Promise<Snapshot> {
      const [owner, name] = repository.split('/')
      const info = await api('graphql', { query: inspect, variables: { owner, name } })
      const repo = info.data?.repository
      if (!repo || repo.nameWithOwner?.toLowerCase() !== repository.toLowerCase()) throw new Error(reconnect)
      if (repo.visibility !== 'PRIVATE') throw new Error('Choose a private repository. Public and internal repositories are not supported.')
      if (repo.isArchived !== false || !(access==='read'?['ADMIN','MAINTAIN','WRITE','TRIAGE','READ']:['ADMIN','MAINTAIN','WRITE']).includes(repo.viewerPermission))
        throw new Error(reconnect)
      const branch = repo.defaultBranchRef
      if (!branch?.target?.tree?.oid || !branch.id || !branch.target.oid || !repo.id)
        throw new Error('Choose an initialised repository with a default branch. Add a README to an empty repository first.')

      const base = 'repos/' + repository + '/git/'
      const tree = await api(base + 'trees/' + branch.target.tree.oid + '?recursive=1')
      if (tree.truncated !== false || tree.sha !== branch.target.tree.oid || !Array.isArray(tree.tree))
        throw new Error('Cannot verify the complete folder list. Check the selected repository.')
      const paths = new Map<string, string>()
      const blobs = new Map<string, { sha: string; size: number }>()
      for (const entry of tree.tree) {
        paths.set(entry.path, entry.mode)
        if (entry.mode === '100644') blobs.set(entry.path, entry)
      }
      async function readBytes(path: string, limit = 16 * 1024 * 1024) {
        if (!paths.has(path)) return undefined
        const entry = blobs.get(path)
        if (!entry || entry.size > limit)
          throw new Error('Check the workspace file. It must be a regular file within the supported size.')
        const blob = await api(base + 'blobs/' + entry.sha)
        if (blob.sha !== entry.sha || blob.encoding !== 'base64') throw new Error(reconnect)
        return Buffer.from(blob.content, 'base64')
      }
      const readText = async (path:string) => (await readBytes(path, 1024*1024))?.toString('utf8')
      const profile = await readText('practice.json')
      return { repositoryId: repo.id, branchId: branch.id, head: branch.target.oid, paths, profile, readText, readBytes }
    },

    async commit(snapshot, files, headline = 'Set up reporting workspace') {
      if(access==='read')throw Error('Read-only report retrieval cannot write.')
      const additions = Object.entries(files).map(([path, text]) => ({
        path, contents: Buffer.from(text).toString('base64'),
      }))
      const input = {
        branch: { id: snapshot.branchId },
        expectedHeadOid: snapshot.head,
        message: { headline },
        fileChanges: { additions },
      }
      // A stale head fails the entire mutation. Never replay it automatically.
      try {
        const result = await api('graphql', { query: save, variables: { input } })
        const oid = result.data?.createCommitOnBranch?.commit?.oid
        if (!oid) throw new Error(uncertain)
        return oid
      } catch {
        throw new Error(uncertain)
      }
    },
  }
}
