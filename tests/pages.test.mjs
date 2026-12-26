import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const scriptFrom = path => read(path).match(/<script>([\s\S]*?)<\/script>/)[1]
const home = 'https://rickodevelopment.dk'
test('Pages fallback preserves workspace path, query and fragment', () => {
    const location = new URL(home + '/workspace/abcd?workspace=abcd#detail')
    let redirected, restored
    location.replace = url => { redirected = new URL(url,home) }
    runInNewContext(scriptFrom('public/404.html'), {location,encodeURIComponent})
    assert.equal(redirected.pathname,'/')
    assert.equal(redirected.hash,'#detail')
    let appLocation
    redirected.replace = url => { appLocation = new URL(url,home) }
    runInNewContext(scriptFrom('public/portfolio.html'),{location:redirected,URLSearchParams})
    assert.equal(appLocation.pathname,'/taskflow/')
    runInNewContext(scriptFrom('index.html'),{location:appLocation,URL,URLSearchParams,history:{replaceState(_a,_b,url){restored=url}}})
    assert.equal(restored,'/workspace/abcd?workspace=abcd#detail')
})
test('untrusted redirect and missing assets do not redirect', () => {
    let calls=0
    const redirects=[]
    runInNewContext(scriptFrom('index.html'),{location:new URL(home+'/taskflow/?__tf_route='+encodeURIComponent('/\\evil.example')),URL,URLSearchParams,history:{replaceState(_a,_b,url){redirects.push(url)}}})
    assert.deepEqual(redirects,['/taskflow?__tf_route=%2F%5Cevil.example'])
    const location=new URL(home+'/assets/missing.js')
    location.replace=()=>calls++
    runInNewContext(scriptFrom('public/404.html'),{location,encodeURIComponent})
    assert.equal(calls,0)
})
test('build targets custom domain and API URL rather than VPS', () => {
    assert.equal(read('public/CNAME').trim(),'rickodevelopment.dk')
    assert.match(read('github-app.js'),/\/functions\/v1\/github-api/)
    assert.doesNotMatch(read('github-app.js'),/fetch\('\/api\//)
    const sql = read('taskflow-pages.sql')
    assert.match(sql,/revoke all on public\.tf_edge_states.*from public, anon, authenticated/)
    assert.match(sql,/enable row level security/)
    assert.match(read('supabase/config.toml'),/verify_jwt = false/)
})

test('portfolio stays on the root and links both projects; OAuth callbacks go to TaskFlow', () => {
    const location = new URL(home + '/')
    let target
    location.replace = url => {target = new URL(url, home)}
    runInNewContext(scriptFrom('public/portfolio.html'), {location, URLSearchParams})
    assert.equal(target,undefined)
    assert.match(read('public/portfolio.html'), /href="\/ricko-ui\/"/)
    assert.match(read('public/portfolio.html'), /href="\/taskflow"/)
    location.search = '?code=mock-code'
    runInNewContext(scriptFrom('public/portfolio.html'), {location, URLSearchParams})
    assert.equal(target.pathname,'/taskflow/')
    assert.equal(target.search,'?code=mock-code')
})

