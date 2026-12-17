import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { scopedData, workspaceForDetail, linkInScope, scopeUrl } from '../workspace-scope.js'
import { deadlineCounts, monthDays, dateKey } from '../calendar.js'

test('workspace isolation and scoped navigation', () => {
    const workspaces=[{id:'one'},{id:'two'}]
    const projects=[{id:'p1',workspace_id:'one'},{id:'p2',workspace_id:'two'}]
    const tasks=[{id:'t1',project_id:'p1'},{id:'t2',project_id:'p2'}]
    const data=scopedData('one',workspaces,projects,tasks)
    assert.deepEqual(data.tasks,[tasks[0]])
    assert.deepEqual(scopedData('unknown',workspaces,projects,tasks).tasks,[])
    assert.equal(linkInScope({entity_type:'task',entity_id:'t2'},data),false)
    assert.equal(workspaceForDetail('/task/t2',workspaces,projects,tasks),'two')
    assert.equal(scopeUrl('/github','one'),'/github?workspace=one')
    assert.equal(scopedData('',workspaces,projects,tasks).tasks.length,2)
})

test('calendar ignores completed deadlines', () => {
    const now=new Date(2026,11,17)
    assert.equal(dateKey(now),'2026-12-17')
    assert.equal(monthDays(now).length,42)
    assert.deepEqual(deadlineCounts([
        {status:'todo',due_date:'2026-12-16'},
        {status:'done',due_date:'2026-12-16'},
        {status:'in_progress',due_date:'2026-12-17'},
        {status:'todo',due_date:'2026-12-24'}
    ],now),{overdue:1,today:1,upcoming:1})
})

test('HTML IDs and app modules match; old editor is absent', () => {
    const html = readFileSync(new URL('../index.html',import.meta.url),'utf8')
    const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1])
    assert.equal(ids.length,new Set(ids).size)
    for (const file of ['script.js','github-app.js','github.js','calendar.js','collaboration.js']) {
        const source = readFileSync(new URL('../'+file,import.meta.url),'utf8')
        for (const m of source.matchAll(/\b(?:getElementById|el|byId|(?<!\.)get)\('([^']+)'\)/g)) assert.ok(ids.includes(m[1]),file+': '+m[1])
    }
    assert.ok(!html.includes('id="editor-page"'))
    assert.ok(!html.includes('data-route="/repositories"'))
    const pack=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'))
    assert.ok(!pack.dependencies['monaco-editor'])
    const scripts=readFileSync(new URL('../script.js',import.meta.url),'utf8')
    for (const m of html.matchAll(/data-route="([^"]+)"/g)) assert.ok(scripts.includes("'"+m[1]+"':"),m[1])
})
