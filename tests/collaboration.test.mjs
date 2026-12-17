import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

class Element {
    constructor(tag) { this.tagName=tag; this.children=[]; this.value=''; this.checked=false; this.hidden=false; this.textContent=''; this.isConnected=true; this.style={}; this.dataset={}; this.listeners={}; this.disabled=false }
    append(...n){this.children.push(...n)}
    replaceChildren(...n){this.children=n}
    setAttribute(k,v){this[k]=v}
    addEventListener(k,v){this.listeners[k]=v}
    find(pred) { if(pred(this)) return this; for(const c of this.children){ const hit=c.find?.(pred); if(hit)return hit } }
}
const IDs = new Map()
const get = id=>{if(!IDs.has(id))IDs.set(id,new Element('div'));return IDs.get(id)}
globalThis.document = {getElementById:get,createElement:tag=>new Element(tag)}
globalThis.location = {pathname:'/task/task1'}
globalThis.confirm = ()=>true
const db = {
    task_subtasks: [{id:'sub1',task_id:'task1',author_id:'me',title:'Delopgave',is_done:false}],
    task_comments: [{id:'comment1',task_id:'task1',author_id:'me',body:'Hej',created_at:'2026-12-17T00:00:00Z'}],
    task_activity: [{id:'act1',task_id:'task1',workspace_id:'one',kind:'comment',actor_id:'me',created_at:'2026-12-17T00:00:00Z'}],
    task_notifications: [
        {id:'n1',recipient_id:'me',task_id:'task1',kind:'assigned',read_at:null,created_at:'2026-12-17T00:00:00Z'},
        {id:'n2',recipient_id:'other',task_id:'task2',kind:'assigned',read_at:null,created_at:'2026-12-17T00:00:00Z'}
    ]
}
let sequence = 10
function query(table) {
    let filters=[],type='select',payload,head=false,count=false,single=false,limit=Infinity
    const q = {
        eq(k,v){filters.push(r=>r[k]===v);return q},
        is(k,v){filters.push(r=>r[k]===v);return q},
        select(_fields,opts={}){head=!!opts.head;count=!!opts.count;return q},
        order(){return q},
        limit(n){limit=n;return q},
        single(){single=true;return q},
        insert(v){type='insert';payload=v;return q},
        update(v){type='update';payload=v;return q},
        delete(){type='delete';return q},
        then(resolve){
            let rows = db[table].filter(r=>filters.every(f=>f(r)))
            if(type==='insert') { const row={...payload,author_id:'me',id:'row'+(++sequence),created_at:'2026-12-17T00:00:00Z',...(table==='task_subtasks'?{is_done:false}:{})};db[table].push(row);rows=[row] }
            if(type==='update') rows.forEach(r=>Object.assign(r,payload))
            if(type==='delete') db[table]=db[table].filter(r=>!rows.includes(r))
            const total=rows.length
            rows=rows.slice(0,limit)
            resolve({error:null,data:head?null:single?rows[0]:rows,count:count?total:null})
        }
    }
    return q
}
globalThis.__testSupabase = {from:query,rpc:async()=>({data:[{id:'me',name:'Mig'}],error:null})}
const source = readFileSync(new URL('../collaboration.js',import.meta.url),'utf8').replace("import { supabase } from './supabase.js'","const supabase = globalThis.__testSupabase")
const mod=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'))
const tasks=[{id:'task1',title:'Opgave 1'}]
let messages=[]
let navigated=''
mod.initCollaboration({ getUser:()=> 'me',getWorkspace:()=>({id:'one'}), getAllTasks:()=>tasks, getWorkspaces:()=>[],getProjects:()=>[],openTask:id=>{navigated=id},notify:m=>messages.push(m) })
const pause=()=>new Promise(resolve=>setImmediate(resolve))

test('comments and subtasks are loaded and written for current task', async () => {
    const parent=new Element('main')
    mod.renderTaskCollaboration(tasks[0],parent)
    await pause()
    const comment=parent.find(n=>n.tagName==='textarea')
    assert.ok(comment)
    comment.value='Ny kommentar'
    const form=parent.find(n=>n.className==='tf2-comment-form')
    await form.onsubmit({preventDefault(){}})
    assert.equal(db.task_comments.at(-1).body,'Ny kommentar')
    assert.equal(db.task_comments.at(-1).task_id,'task1')
    const checkbox=parent.find(n=>n.type==='checkbox')
    assert.ok(checkbox)
    checkbox.checked=true
    await checkbox.onchange()
    assert.equal(db.task_subtasks[0].is_done,true)
    assert.deepEqual(messages,[])
})
test('notifications are scoped to signed-in recipient and mark read works', async () => {
    await mod.refreshNotifications(false)
    assert.equal(get('notification-badge').textContent,'1')
    const list=get('notification-list')
    assert.equal(list.children.length,1)
    const link=list.find(n=>n.className==='tf2-text-link')
    await link.listeners.click()
    assert.equal(navigated,'task1')
    await get('notification-read-all').onclick()
    assert.ok(db.task_notifications[0].read_at)
    assert.equal(db.task_notifications[1].read_at,null)
    assert.equal(get('notification-badge').hidden,true)
})
