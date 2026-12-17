const encoder = new TextEncoder()
const b64url = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const decode = value => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))
const randomToken = () => b64url(crypto.getRandomValues(new Uint8Array(32)))
const digest = async value => b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value))))

class ApiError extends Error {
    constructor(status, message) { super(message); this.status = status }
}

function fail(status, message) { throw new ApiError(status, message) }
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const repoNamePattern = /^[A-Za-z0-9_.-]{1,100}$/

export function workspaceId(value) {
    if (typeof value !== 'string' || !uuidPattern.test(value)) fail(400, 'Ugyldigt workspace eller opgave.')
    return value
}

export function validRepoName(value) {
    if (typeof value !== 'string' || !repoNamePattern.test(value) || ['.', '..', '.git'].includes(value.toLowerCase())) fail(400, 'Repository-navnet må kun indeholde bogstaver, tal, punktum, bindestreg og underscore.')
    return value
}

function str(value, max, required = true) {
    if (typeof value !== 'string' || value.length > max || (required && !value.trim())) fail(400, 'Ugyldigt felt.')
    return value.trim()
}

function numericId(value) {
    const n = Number(value)
    if (!Number.isSafeInteger(n) || n < 1) fail(400, 'Ugyldigt GitHub-ID.')
    return n
}

function githubIdentity(user) {
    const identity = user.identities?.find(item => item.provider === 'github')
    const data = identity?.identity_data || {}
    const id = String(data.provider_id || data.sub || identity?.id || '')
    if (!/^\d+$/.test(id)) fail(403, 'Forbind GitHub via Min profil først.')
    return id
}

export function createHandler(config) {
    const origin = config.appOrigin
    const supabaseUrl = (config.supabaseUrl || '').replace(/\/$/, '')
    const supabaseKey = config.publishableKey
    const serviceKey = config.serviceKey
    const clientId = config.githubClientId
    const clientSecret = config.githubClientSecret
    const slug = config.githubSlug
    const callback = supabaseUrl + '/functions/v1/github-api/callback'
    const installUrl = 'https://github.com/apps/' + encodeURIComponent(slug || '') + '/installations/new'
    const allowedOrigins = new Set([origin, ...(config.localDev ? ['http://localhost:5173'] : [])])
    let encryptionKey
    try {
        const bytes = decode(config.encryptionKey || '')
        if (bytes.length === 32) encryptionKey = crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt'])
    } catch {}
    const ready = /^https:\/\/[^/]+$/.test(origin || '') && /^https:\/\/[^/]+$/.test(supabaseUrl) && supabaseKey && serviceKey && clientId && clientSecret && slug && encryptionKey
    async function encrypt(value, context) {
        const iv = crypto.getRandomValues(new Uint8Array(12))
        const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(context) }, await encryptionKey, encoder.encode(value))
        return b64url(iv) + '.' + b64url(new Uint8Array(data))
    }
    async function decrypt(value, context) {
        const [iv, data] = value.split('.')
        const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: decode(iv), additionalData: encoder.encode(context) }, await encryptionKey, decode(data))
        return new TextDecoder().decode(bytes)
    }
    // Privileged calls are restricted to the four server-owned tables and RPCs.
    function service(path, method = 'GET', body, upsert = false) {
        if (!/^tf_edge_(states|connections|rates|locks)(\?|$)|^rpc\/tf_edge_(rate|lock|cleanup)$/.test(path)) fail(500, 'Intern fejl.')
        const headers = { apikey: serviceKey, 'Content-Type': 'application/json', Prefer: upsert ? 'resolution=merge-duplicates,return=representation' : 'return=representation' }
        if (serviceKey.startsWith('eyJ')) headers.Authorization = 'Bearer ' + serviceKey
        return remote(supabaseUrl + '/rest/v1/' + path, { method, headers, ...(body === undefined ? {} : {body: JSON.stringify(body)}) }, 'Supabase')
    }

    async function remote(url, options = {}, service = 'Tjenesten') {
        let response
        try { response = await fetch(url, { ...options, signal: AbortSignal.timeout(20000), redirect: 'error' }) }
        catch { fail(502, service + ' kunne ikke kontaktes. Prøv igen.') }
        const content = await response.text()
        let data = null
        if (content) {
            try { data = JSON.parse(content) } catch { data = null }
        }
        if (!response.ok) {
            const status = response.status
            if (service === 'GitHub') {
                if (status === 401) fail(401, 'Din GitHub App-forbindelse er udløbet. Forbind igen.')
                if (status === 404) fail(404, 'GitHub-ressourcen findes ikke, eller du har ikke adgang.')
                if (status === 403 || status === 429) fail(status, 'GitHub afviste adgangen eller begrænser antallet af API-kald.')
                if (status === 409 || status === 422) fail(status, 'GitHub kunne ikke udføre ændringen. Kontrollér navn, branch eller genindlæs filen ved konflikt.')
            }
            fail(status >= 400 && status < 500 ? status : 502, service + ' kunne ikke gennemføre handlingen (' + status + ').')
        }
        return data
    }

    async function authenticate(req) {
        const auth = req.headers.get('authorization') || ''
        if (!/^Bearer [A-Za-z0-9._-]+$/.test(auth)) fail(401, 'Log ind på TaskFlow først.')
        const token = auth.slice(7)
        if (token.length > 6000) fail(401, 'Ugyldig session.')
        const user = await remote(supabaseUrl + '/auth/v1/user', { headers: { apikey: supabaseKey, Authorization: auth } }, 'Supabase')
        if (!user?.id) fail(401, 'Din TaskFlow-session er ikke gyldig.')
        if (!await service('rpc/tf_edge_rate', 'POST', { p_user: user.id })) fail(429, 'For mange forespørgsler. Prøv igen om lidt.')
        return { user, auth }
    }

    function db(ctx, path, method = 'GET', body) {
        const headers = { apikey: supabaseKey, Authorization: ctx.auth, 'Content-Type': 'application/json' }
        if (method !== 'GET') headers.Prefer = 'return=representation'
        return remote(supabaseUrl + '/rest/v1/' + path, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, 'Supabase')
    }

    async function connection(ctx) {
        const rows = await service('tf_edge_connections?user_id=eq.' + ctx.user.id + '&select=*')
        const entry = rows?.[0]
        if (!entry || new Date(entry.expires_at).getTime() <= Date.now() || entry.github_id !== githubIdentity(ctx.user)) {
            fail(401, 'Forbind GitHub App igen under GitHub.')
        }
        try {
            return { token: await decrypt(entry.encrypted_token, ctx.user.id + ':' + entry.github_id), githubId: entry.github_id }
        } catch { fail(401, 'Forbind GitHub App igen under GitHub.') }
    }

    function gh(entry, path, method = 'GET', body) {
        if (!path.startsWith('/') || path.startsWith('//')) fail(400, 'Ugyldig GitHub-rute.')
        return remote('https://api.github.com' + path, {
            method,
            headers: {
                Authorization: 'Bearer ' + entry.token,
                Accept: 'application/vnd.github+json',
                'Content-Type': 'application/json',
                'X-GitHub-Api-Version': '2026-03-10',
                'User-Agent': 'TaskFlow'
            },
            ...(body === undefined ? {} : { body: JSON.stringify(body) })
        }, 'GitHub')
    }

    async function paged(entry, path, field, limit = 5) {
        const all = []
        for (let page = 1; page <= limit; page++) {
            const result = await gh(entry, path + (path.includes('?') ? '&' : '?') + 'per_page=100&page=' + page)
            const rows = field ? result?.[field] : result
            if (!Array.isArray(rows)) break
            all.push(...rows)
            if (rows.length < 100) break
        }
        return all
    }

    function repoInfo(repo) {
        return {
            id: repo.id, full_name: repo.full_name, name: repo.name, private: repo.private,
            description: repo.description || '', default_branch: repo.default_branch,
            stars: repo.stargazers_count, forks: repo.forks_count,
            owner: repo.owner?.login
        }
    }

    async function installedRepos(entry, fresh = false) {
        if (!fresh && entry.repos && Date.now() - entry.repoTime < 30000) return entry.repos
        const installations = await paged(entry, '/user/installations', 'installations', 2)
        if (installations.length > 30) fail(400, 'For mange installationer. Begræns GitHub App-adgangen.')
        const all = new Map()
        for (const installation of installations) {
            const repos = await paged(entry, '/user/installations/' + numericId(installation.id) + '/repositories', 'repositories', 5)
            for (const repo of repos) all.set(repo.id, repoInfo(repo))
        }
        entry.repos = [...all.values()]
        entry.repoTime = Date.now()
        return entry.repos
    }

    async function access(ctx, id, manage = false) {
        workspaceId(id)
        const allowed = await db(ctx, 'rpc/' + (manage ? 'tf_manage' : 'tf_access'), 'POST', { w: id })
        if (allowed !== true) fail(403, manage ? 'Kun workspace-ejeren eller en administrator kan ændre repository-forbindelsen.' : 'Du har ikke adgang til dette workspace.')
    }

    async function binding(ctx, id) {
        await access(ctx, id)
        const rows = await db(ctx, 'workspace_github_repositories?workspace_id=eq.' + id + '&select=*')
        return rows?.[0] || null
    }

    async function repoFor(ctx, id) {
        const linked = await binding(ctx, id)
        if (!linked) fail(404, 'Tilknyt et GitHub-repository til workspacet først.')
        const entry = await connection(ctx)
        const repoId = numericId(linked.repository_id)
        const installed = (await installedRepos(entry)).find(repo => repo.id === repoId)
        if (!installed) fail(403, 'Din GitHub App har ikke adgang til dette repository. Kontrollér installationen og dine GitHub-rettigheder.')
        const repo = await gh(entry, '/repos/' + installed.full_name.split('/').map(encodeURIComponent).join('/'))
        if (repo.id !== repoId || !repo.full_name || !repo.owner?.login) fail(403, 'Repository-adgangen kunne ikke bekræftes.')
        const name = repo.full_name.split('/').map(encodeURIComponent).join('/')
        return { linked, entry, repo, path: '/repos/' + name }
    }

    async function bodyOf(req) {
        if (!String(req.headers.get('content-type') || '').startsWith('application/json')) fail(415, 'JSON er påkrævet.')
        const reader = req.body?.getReader()
        if (!reader) fail(400, 'Ugyldig JSON.')
        const chunks = []
        let size = 0
        while (true) {
            const { done, value } = await reader.read()
            if (done) break
            size += value.byteLength
            if (size > 450000) { await reader.cancel(); fail(413, 'Forespørgslen er for stor.') }
            chunks.push(value)
        }
        const bytes = new Uint8Array(size)
        let offset = 0
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
        try {
            const body = JSON.parse(new TextDecoder().decode(bytes))
            if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error()
            return body
        } catch { fail(400, 'Ugyldig JSON.') }
    }

    function send(status, value) {
        return new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' } })
    }

    function redirect(path) {
        // All return URLs are generated here, never supplied by a caller.
        const target = new URL(path, origin)
        const landing = new URL('/', origin)
        landing.searchParams.set('__tf_route', target.pathname + target.search)
        return new Response(null, { status: 303, headers: { Location: landing.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } })
    }

    async function callbackHandler(url) {
        const state = url.searchParams.get('state')
        if (!state || !/^[A-Za-z0-9_-]{43}$/.test(state)) return redirect('/user?github_app=expired')
        const hash = await digest(state)
        // DELETE ... RETURNING consumes state exactly once, across all isolates.
        const rows = await service('tf_edge_states?state_hash=eq.' + hash, 'DELETE')
        const request = rows?.[0]
        if (!request || new Date(request.expires_at).getTime() < Date.now()) return redirect('/user?github_app=expired')
        if (!url.searchParams.get('code')) return redirect(request.return_path + (request.return_path.includes('?') ? '&' : '?') + 'github_app=cancelled')
        try {
            const token = await remote('https://github.com/login/oauth/access_token', {
                method: 'POST',
                headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
                body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code: url.searchParams.get('code'), redirect_uri: callback, code_verifier: request.verifier })
            }, 'GitHub')
            if (!token?.access_token || token.error) fail(401, 'GitHub-godkendelsen mislykkedes.')
            const entry = { token: token.access_token, githubId: request.github_id }
            const user = await gh(entry, '/user')
            if (String(user.id) !== request.github_id) return redirect('/user?github_app=wrong_account')
            const expires = new Date(Date.now() + Math.min(Number(token.expires_in) || 28800, 28800) * 1000).toISOString()
            await service('tf_edge_connections?on_conflict=user_id', 'POST', {
                user_id: request.user_id, github_id: request.github_id,
                encrypted_token: await encrypt(entry.token, request.user_id + ':' + request.github_id), expires_at: expires
            }, true)
            const separator = request.return_path.includes('?') ? '&' : '?'
            return redirect(request.return_path + separator + 'github_app=connected')
        } catch { return redirect('/user?github_app=failed') }
    }

    async function withLock(key, fn) {
        const lease = randomToken()
        if (!await service('rpc/tf_edge_lock', 'POST', { p_key: key, p_lease: lease })) fail(409, 'En anden ændring behandles allerede. Prøv igen.')
        try { return await fn() } finally {
            try { await service('tf_edge_locks?lock_key=eq.' + encodeURIComponent(key) + '&lease_id=eq.' + lease, 'DELETE') } catch {}
        }
    }

    async function saveBinding(ctx, id, repo) {
        const rows = await db(ctx, 'workspace_github_repositories', 'POST', {
            workspace_id: id, repository_id: numericId(repo.id), repo_full_name: repo.full_name,
            is_private: Boolean(repo.private), linked_by: ctx.user.id
        })
        return rows[0]
    }

    async function taskInWorkspace(ctx, taskId, workspace) {
        workspaceId(taskId)
        const tasks = await db(ctx, 'tasks?id=eq.' + taskId + '&select=id,title,description,project_id,status')
        const task = tasks?.[0]
        if (!task) fail(404, 'Opgaven blev ikke fundet.')
        const projects = await db(ctx, 'projects?id=eq.' + task.project_id + '&workspace_id=eq.' + workspace + '&select=id')
        if (!projects?.length) fail(403, 'Opgaven tilhører ikke dette workspace.')
        return task
    }

    async function handler(req) {
        try {
            const url = new URL(req.url)
            const action = url.pathname.endsWith('/github-api/callback') ? 'callback' : url.searchParams.get('action')
            if (action === 'callback' && req.method === 'GET') return await callbackHandler(url)
            if (!['GET', 'POST'].includes(req.method)) fail(405, 'Metoden understøttes ikke.')
            const ctx = await authenticate(req)
            const input = req.method === 'POST' ? await bodyOf(req) : Object.fromEntries(url.searchParams)
            if (action === 'status' && req.method === 'GET') {
                let connected = false
                try { await connection(ctx); connected = true } catch {}
                return send(200, { connected, install_url: installUrl })
            }
            if (action === 'connect' && req.method === 'POST') {
                const githubId = githubIdentity(ctx.user)
                const state = randomToken()
                const verifier = randomToken()
                const challenge = await digest(verifier)
                const workspace = input.workspace ? workspaceId(input.workspace) : ''
                if (workspace) await access(ctx, workspace)
                const returnPath = workspace ? '/github?workspace=' + workspace : '/github'
                await service('rpc/tf_edge_cleanup', 'POST', {})
                await service('tf_edge_states', 'POST', { state_hash: await digest(state), user_id: ctx.user.id, github_id: githubId, verifier, return_path: returnPath, expires_at: new Date(Date.now() + 600000).toISOString() })
                const params = new URLSearchParams({ client_id: clientId, redirect_uri: callback, state, code_challenge: challenge, code_challenge_method: 'S256' })
                return send(200, { url: 'https://github.com/login/oauth/authorize?' + params })
            }
            if (action === 'disconnect' && req.method === 'POST') {
                await service('tf_edge_states?user_id=eq.' + ctx.user.id, 'DELETE')
                await service('tf_edge_connections?user_id=eq.' + ctx.user.id, 'DELETE')
                return send(200, { ok: true })
            }
            if (action === 'repositories' && req.method === 'GET') return send(200, await installedRepos(await connection(ctx), true))
            const id = workspaceId(input.workspace)
            if (action === 'binding' && req.method === 'GET') return send(200, await binding(ctx, id))
            if (action === 'unlink' && req.method === 'POST') {
                await access(ctx, id, true)
                await db(ctx, 'workspace_github_repositories?workspace_id=eq.' + id, 'DELETE')
                return send(200, { ok: true })
            }
            if (['create', 'link'].includes(action) && req.method === 'POST') {
                await access(ctx, id, true)
                const entry = await connection(ctx)
                return await withLock('binding:' + id, async () => {
                    if (await binding(ctx, id)) fail(409, 'Dette workspace har allerede et fælles repository.')
                    let repo
                    if (action === 'create') {
                        const name = validRepoName(input.name)
                        if (!['private', 'public'].includes(input.visibility)) fail(400, 'Vælg repositoryets synlighed.')
                        if (input.visibility === 'public' && input.confirm_public !== true) fail(400, 'Bekræft at repositoryet skal være offentligt.')
                        repo = await gh(entry, '/user/repos', 'POST', { name, private: input.visibility === 'private', auto_init: true })
                        entry.repos = null
                    } else {
                        const requested = numericId(input.repository_id)
                        const installed = (await installedRepos(entry, true)).find(item => item.id === requested)
                        if (!installed) fail(403, 'Vælg et repository, som GitHub App har adgang til.')
                        repo = await gh(entry, '/repos/' + installed.full_name.split('/').map(encodeURIComponent).join('/'))
                        if (repo.id !== requested) fail(403, 'Repository-adgangen kunne ikke bekræftes.')
                    }
                    try { return send(201, await saveBinding(ctx, id, repo)) }
                    catch (error) {
                        if (action === 'create') fail(409, 'Repositoryet blev oprettet på GitHub, men koblingen blev ikke gemt. Brug Importér repository til at tilknytte det.')
                        throw error
                    }
                })
            }
            if (!['overview', 'issue-links', 'issue-create', 'issue-link', 'issue-sync'].includes(action)) fail(404, 'Findes ikke.')
            const { entry, repo, path } = await repoFor(ctx, id)
            if (action === 'overview' && req.method === 'GET') {
                const jobs = [
                    ['branches', '/branches?per_page=30'],
                    ['commits', '/commits?per_page=10'],
                    ['issues', '/issues?state=all&per_page=30'],
                    ['pulls', '/pulls?state=all&per_page=20'],
                    ['milestones', '/milestones?state=all&per_page=20'],
                    ['releases', '/releases?per_page=10']
                ]
                const results = await Promise.all(jobs.map(async ([key, suffix]) => {
                    try { return [key, await gh(entry, path + suffix)] } catch { return [key, null] }
                }))
                const overview = Object.fromEntries(results)
                if (overview.issues) overview.issues = overview.issues.filter(issue => !issue.pull_request)
                return send(200, { repo: repoInfo(repo), ...overview })
            }
            if (action === 'issue-links' && req.method === 'GET') return send(200, await db(ctx, 'workspace_github_issues?workspace_id=eq.' + id + '&select=*'))
            if (['issue-create', 'issue-link'].includes(action) && req.method === 'POST') {
                const task = await taskInWorkspace(ctx, input.task_id, id)
                return await withLock('issue:' + task.id, async () => {
                    const existing = await db(ctx, 'workspace_github_issues?task_id=eq.' + task.id + '&select=*')
                    if (existing.length) fail(409, 'Opgaven har allerede et tilknyttet issue.')
                    const issue = action === 'issue-create'
                        ? await gh(entry, path + '/issues', 'POST', { title: str(task.title, 250), body: String(task.description || '').slice(0, 10000) })
                        : await gh(entry, path + '/issues/' + numericId(input.number))
                    if (issue.pull_request) fail(400, 'Vælg et issue, ikke en pull request.')
                    try {
                        const result = await db(ctx, 'workspace_github_issues', 'POST', { workspace_id: id, task_id: task.id, issue_number: numericId(issue.number) })
                        return send(201, result[0])
                    } catch {
                        fail(409, action === 'issue-create' ? 'Issue blev oprettet, men koblingen fejlede. Brug link til eksisterende issue.' : 'Issue kunne ikke tilknyttes.')
                    }
                })
            }
            if (action === 'issue-sync' && req.method === 'POST') {
                const links = await db(ctx, 'workspace_github_issues?workspace_id=eq.' + id + '&select=*&order=task_id&limit=1000')
                const closed = await paged(entry, path + '/issues?state=closed', null, 5)
                const numbers = new Set(closed.filter(item => !item.pull_request).map(item => item.number))
                const matched = links.filter(link => numbers.has(link.issue_number))
                let updated = 0, failed = 0
                for (let offset = 0; offset < matched.length; offset += 40) {
                    const batch = matched.slice(offset, offset + 40)
                    try {
                        const ids = batch.map(link => workspaceId(link.task_id)).join(',')
                        const changed = await db(ctx, 'tasks?id=in.(' + ids + ')&status=neq.done', 'PATCH', { status: 'done' })
                        updated += changed.length
                    } catch { failed += batch.length }
                }
                return send(200, { updated, failed, checked: links.length, limited: closed.length >= 500 || links.length >= 1000 })
            }
            fail(404, 'Findes ikke.')
        } catch (error) {
            if (error instanceof ApiError) return send(error.status, { error: error.message })
            return send(500, { error: 'Der opstod en intern fejl. Ingen hemmelige oplysninger blev vist.' })
        }
    }

    return async req => {
        const requestOrigin = req.headers.get('origin')
        const corsHeaders = new Headers({ Vary: 'Origin', 'Cache-Control': 'no-store' })
        if (requestOrigin && allowedOrigins.has(requestOrigin)) {
            corsHeaders.set('Access-Control-Allow-Origin', requestOrigin)
            corsHeaders.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
            corsHeaders.set('Access-Control-Allow-Headers', 'authorization, apikey, content-type, x-client-info')
        }
        let response
        if (requestOrigin && !allowedOrigins.has(requestOrigin)) response = send(403, { error: 'Forkert oprindelse.' })
        else if (req.method === 'OPTIONS') response = new Response(null, { status: 204 })
        else if (!ready) response = send(503, { error: 'GitHub-integration er ikke konfigureret i Supabase.' })
        else response = await handler(req)
        for (const [key, value] of corsHeaders) response.headers.set(key, value)
        return response
    }
}
