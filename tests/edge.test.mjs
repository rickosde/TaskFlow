import { test } from 'node:test'
import assert from 'node:assert/strict'

const { createHandler, workspaceId, validRepoName } = await import('../supabase/functions/github-api/handler.js')
const config = {
    appOrigin: 'https://taskflow.example',
    supabaseUrl: 'https://supabase.example',
    publishableKey: 'test',
    serviceKey: 'sb_secret_mock',
    githubSlug: 'taskflow-test',
    githubClientId: 'test-id',
    githubClientSecret: 'test-secret',
    encryptionKey: Buffer.alloc(32, 7).toString('base64')
}
const states = new Map(), connections = new Map(), locks = new Map()
let caller = '33333333-3333-3333-3333-333333333333'
let rateAllowed = true
const workspace = '11111111-1111-1111-1111-111111111111'
const other = '22222222-2222-2222-2222-222222222222'
const user = '33333333-3333-3333-3333-333333333333'
const task = '44444444-4444-4444-4444-444444444444'
const project = '55555555-5555-5555-5555-555555555555'
let issueLinks = []
const repo = { id: 21, full_name: 'ricko/project', name: 'project', private: true, owner: { login: 'ricko' }, default_branch: 'main', permissions: { push: true } }
const calls = []
let linked = null
let githubId = 123
const result = data => new Response(JSON.stringify(data), {status: 200, headers: {'Content-Type':'application/json'}})
globalThis.fetch = async (value, opt = {}) => {
    const url = new URL(value)
    const p = url.pathname
    const method = opt.method || 'GET'
    const body = opt.body ? JSON.parse(opt.body) : null
    calls.push({p, method, body})
    if (p === '/auth/v1/user') {
        if (opt.headers.Authorization === 'Bearer invalid') return new Response('{}', {status:401})
        return result({id: caller, identities:[{provider:'github',identity_data:{provider_id:'123'}}]})
    }
    if (p.includes('/tf_edge_')) {
        assert.equal(opt.headers.apikey, 'sb_secret_mock')
        if (p.endsWith('/tf_edge_rate')) return result(rateAllowed)
        if (p.endsWith('/tf_edge_cleanup')) return result(null)
        if (p.endsWith('/tf_edge_lock')) {
            if (locks.has(body.p_key)) return result(false)
            locks.set(body.p_key, body.p_lease); return result(true)
        }
        if (p.endsWith('/tf_edge_locks')) {
            locks.delete(url.searchParams.get('lock_key').slice(3)); return result([])
        }
        if (p.endsWith('/tf_edge_states')) {
            if (method === 'POST') { states.set(body.state_hash, body); return result([body]) }
            const rows = [...states.values()].filter(row => url.searchParams.get('state_hash') === 'eq.'+row.state_hash || url.searchParams.get('user_id') === 'eq.'+row.user_id)
            if (method === 'DELETE') for(const row of rows) states.delete(row.state_hash)
            return result(rows)
        }
        if (p.endsWith('/tf_edge_connections')) {
            if(method==='POST') { connections.set(body.user_id,body); return result([body]) }
            const id = url.searchParams.get('user_id').slice(3)
            const record = connections.get(id)
            if(method==='DELETE') connections.delete(id)
            return result(record?[record]:[])
        }
    }
    if (p === '/rest/v1/rpc/tf_access' || p === '/rest/v1/rpc/tf_manage') return result(body.w === workspace)
    if (p === '/rest/v1/workspace_github_repositories') {
        if (method === 'POST') { linked = body; return result([linked]) }
        if (method === 'DELETE') { linked = null; return result([]) }
        return result(linked ? [linked] : [])
    }
    if (p === '/rest/v1/tasks') {
        if (method === 'PATCH') { assert.equal(body.status,'done'); assert.ok(url.searchParams.get('id').includes(task)); return result([{id:task,status:'done'}]) }
        return result([{id:task,project_id:project,title:'Test issue',description:'Test',status:'todo'}])
    }
    if (p === '/rest/v1/projects') return result(url.searchParams.get('workspace_id') === 'eq.'+workspace ? [{id:project}] : [])
    if (p === '/rest/v1/workspace_github_issues') {
        if (method === 'POST') {issueLinks.push(body);return result([body])}
        return result(issueLinks)
    }
    if (p === '/login/oauth/access_token') return result({ access_token: 'TOP_SECRET_TEST_TOKEN', expires_in: 3600 })
    if (url.hostname === 'api.github.com') {
        assert.equal(opt.headers.Authorization, 'Bearer TOP_SECRET_TEST_TOKEN')
        if (p === '/user') return result({id: githubId})
        if (p === '/user/installations') return result({installations:[{id:1}]})
        if (p === '/user/installations/1/repositories') return result({repositories:[repo]})
        if (p === '/repos/ricko/project') return result(repo)
        if (p === '/user/repos') return result(repo)
        if (p === '/repos/ricko/project/issues' && method === 'POST') return result({number:7,title:'Test'})
        if (p === '/repos/ricko/project/issues' && url.searchParams.get('state') === 'closed') return result([{number:7,state:'closed'},{number:99,state:'closed',pull_request:{}}])
        if (p === '/repos/ricko/project/branches') return result([{name:'main'}])
        return result([])
    }
    throw Error('Unexpected mocked route: ' + p)
}
test('validate repository and workspace identifiers', () => {
    assert.equal(workspaceId(workspace), workspace)
    assert.throws(() => workspaceId('../other'))
    assert.throws(() => validRepoName('foo/bar'))
    assert.equal(validRepoName('tf-repo'), 'tf-repo')
})
test('mocked OAuth, workspace isolation, issues and removed write endpoints', async t => {
    const request = async (path, body, auth = true, origin = config.appOrigin) => {
        const [action, query = ''] = path.split('?')
        const url = new URL(config.supabaseUrl + '/functions/v1/github-api' + (action === 'callback' ? '/callback' : ''))
        url.search = query
        if(action !== 'callback') url.searchParams.set('action',action)
        // New isolate per request: no process memory can be used to connect users.
        const handler = createHandler(config)
        const response = await handler(new Request(url, {
            method:body===undefined?'GET':'POST',
            headers:{...(auth?{Authorization:'Bearer test-token'}:{}), ...(origin?{Origin:origin}:{}), ...(body!==undefined?{'Content-Type':'application/json'}:{})},
            ...(body!==undefined?{body:JSON.stringify(body)}:{})
        }))
        const location = response.headers.get('location')
        const text = await response.text()
        return { status:response.status, location:location ? new URL(location).searchParams.get('__tf_route') : null, data:text?JSON.parse(text):null, headers: response.headers }
    }
    const preflight = await createHandler(config)(new Request(config.supabaseUrl + '/functions/v1/github-api', {method:'OPTIONS',headers:{Origin:config.appOrigin}}))
    assert.equal(preflight.status,204)
    assert.equal(preflight.headers.get('access-control-allow-origin'), config.appOrigin)
    assert.equal((await request('status',undefined,true,'https://evil.example')).status,403)
    rateAllowed=false
    assert.equal((await request('status')).status,429)
    rateAllowed=true
    assert.equal((await request('status',undefined,false)).status,401)
    const {data: initial}=await request('status')
    assert.equal(initial.connected,false)
    const connection=await request('connect',{workspace})
    const params=new URL(connection.data.url).searchParams
    assert.ok(params.get('code_challenge'))
    assert.equal(params.get('redirect_uri'),config.supabaseUrl+'/functions/v1/github-api/callback')
    assert.ok(!states.has(params.get('state')))
    assert.equal((await request('callback?code=mock&state=wrong')).status,303)
    githubId = 456
    assert.match((await request('callback?code=mock&state='+params.get('state'))).location,/wrong_account/)
    githubId = 123
    const second=await request('connect',{workspace})
    const state=new URL(second.data.url).searchParams.get('state')
    assert.match((await request('callback?code=mock&state='+state)).location,/github_app=connected/)
    assert.equal((await request('status')).data.connected,true)
    assert.match((await request('callback?code=mock&state='+state)).location,/expired/)
    assert.ok(!JSON.stringify([...connections.values()]).includes('TOP_SECRET'))
    caller=other
    assert.equal((await request('status')).data.connected,false)
    caller=user
    assert.equal((await request('repositories')).data[0].id,21)
    assert.equal((await request('binding?workspace='+other)).status,403)
    assert.equal((await request('link',{workspace:other,repository_id:21})).status,403)
    assert.equal((await request('create',{workspace,name:'test',visibility:'public'})).status,400)
    assert.equal((await request('link',{workspace,repository_id:21})).status,201)
    const overview = await request('overview?workspace='+workspace)
    assert.equal(overview.status,200)
    assert.equal(overview.data.repo.full_name,repo.full_name)
    assert.equal((await request('file?workspace='+workspace+'&branch=main&path=a.js')).status,404)
    assert.equal((await request('commit',{workspace,branch:'feature/test',path:'a.js',content:'abc',message:'test'})).status,404)
    assert.equal((await request('branch',{workspace,name:'feature/test'})).status,404)
    assert.equal((await request('pull',{workspace,branch:'feature/test',title:'Test'})).status,404)
    const issue=await request('issue-create',{workspace,task_id:task})
    assert.equal(issue.status,201)
    assert.equal(issue.data.issue_number,7)
    assert.equal((await request('issue-create',{workspace:other,task_id:task})).status,403)
    assert.equal((await request('issue-create',{workspace,task_id:task})).status,409)
    const sync=await request('issue-sync',{workspace})
    assert.deepEqual(sync.data,{updated:1,failed:0,checked:1,limited:false})
    assert.ok(!JSON.stringify(overview).includes('TOP_SECRET'))
    assert.equal(calls.filter(call=>call.p.includes('/contents')&&call.method==='PUT').length,0)
    await request('disconnect',{})
    assert.equal((await request('status')).data.connected,false)
})
