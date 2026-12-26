import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as scope from '../workspace-scope.js'

class Node {
    constructor(tag='div'){this.tag=tag;this.children=[];this.value='';this.textContent='';this.style={};this.hidden=false;this.disabled=false;this.checked=false;this.dataset={};this.className='';this.events={};this.classList={add(){},remove(){},toggle(){return false},contains(){return false}}}
    append(...children){this.children.push(...children)}
    appendChild(child){this.append(child);return child}
    replaceChildren(...children){this.children=children}
    after(){}
    add(option){this.children.push(option)}
    setAttribute(k,v){this[k]=v}
    addEventListener(k,f){this.events[k]=f}
    reset(){this.value=''}
    querySelectorAll(){return []}
    scrollIntoView(){}
    set innerHTML(v){if(v==='') this.children=[];this._innerHTML=v}
    get innerHTML(){return this._innerHTML||''}
}
const realSetTimeout=globalThis.setTimeout
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8')
const source=readFileSync(new URL('../script.js',import.meta.url),'utf8')
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1])
const routes=[...html.matchAll(/data-route="([^"]+)"/g)].map(m=>{const n=new Node('a');n.dataset.route=m[1];return n})
const workspaces=[{id:'one',name:'One',owner_id:'user'},{id:'two',name:'Two',owner_id:'other'}]
const projects=[{id:'p1',workspace_id:'one',name:'P1',user_id:'user'},{id:'p2',workspace_id:'two',name:'P2',user_id:'other'}]
const tasks=[{id:'t1',project_id:'p1',title:'Task 1',status:'todo',priority:'medium',assignee_id:'user'},{id:'t2',project_id:'p2',title:'Task 2',status:'done',priority:'low',assignee_id:'other'}]
function setup(path, signedIn){
    const map=new Map(ids.map(id=>[id,new Node()]))
    const get=id=>{assert.ok(map.has(id),'Unknown ID '+id);return map.get(id)}
    get('filter-status').value=get('filter-priority').value='all'
    get('workspace-github-mode').value='none'
    const board=new Node(),invite=new Node()
    globalThis.document={visibilityState:'visible',getElementById:get,createElement:t=>new Node(t),querySelectorAll:q=>q==='[data-route]'?routes:[],querySelector:q=>q==='.board-section'?board:invite,addEventListener(){}}
    globalThis.Option=class extends Node{constructor(t,v){super('option');this.textContent=t;this.value=v}}
    globalThis.window={addEventListener(){}}
    globalThis.location=new URL('https://taskflow.example'+path)
    globalThis.history={replaceState(_a,_b,url){globalThis.location=new URL(url,location.origin)},pushState(_a,_b,url){globalThis.location=new URL(url,location.origin)},back(){},forward(){}}
    globalThis.localStorage={getItem(){return null},setItem(){}}
    globalThis.setInterval=()=>0
    const db={projects,workspaces,tasks}
    const user={id:'user'}
    const chain=table=>{const q={select(){return q},order(){return q},then(resolve){resolve({data:db[table]||[],error:null})}};return q}
    const empty=()=>{}
    globalThis.__startup={
        supabase:{auth:{getSession:async()=>({data:{session:signedIn?{user,access_token:'mock'}:null}}),getUser:async()=>({data:{user},error:null})},from:chain,rpc:async(name)=>({data:name==='tf20_my_roles'?[{workspace_id:'one',role:'owner'},{workspace_id:'two',role:'member'}]:[],error:null})},
        initCollaboration:empty,clearCollaboration:empty,refreshNotifications:empty,renderActivity:empty,renderTaskCollaboration:empty,
        initGithubApp:empty,renderGithubApp:empty,disconnectGithubApp:empty,updateWorkspaceRepoMode:empty,workspaceRepoConfig:empty,attachWorkspaceRepository:empty,
        initGithub:empty,setGithubUser:empty,githubLinkPanel:()=>new Node(),signInGithub:empty,updateGithubViews:empty,
        initCalendar:empty,renderCalendar:empty,resetCalendar:empty,...scope
    }
    return {get,board}
}
function compile(suffix) {
    return 'data:text/javascript;base64,'+Buffer.from(source.replace(/^import\s+\{([^}]+)\}\s+from\s+['"][^'"]+['"]/gm,(_m,names)=>'const {'+names+'}=globalThis.__startup')+'\n// '+suffix).toString('base64')
}
const settle=()=>new Promise(resolve=>realSetTimeout(resolve,25))
test('signed-out TaskFlow route displays public landing instead of workspace data', async()=>{
    const {get}=setup('/taskflow',false)
    await import(compile('public'))
    await settle()
    assert.equal(get('public-site').hidden,false)
    assert.equal(get('app-section').style.display,'none')
    assert.equal(get('login-section').style.display,'none')
})
test('restored workspace session shows scoped dashboard and filters data', async()=>{
    const {get,board}=setup('/taskflow?workspace=one',true)
    await import(compile('private'))
    await settle()
    assert.equal(get('public-site').hidden,true)
    assert.equal(get('app-section').style.display,'flex')
    assert.equal(get('workspace-dashboard-name').textContent,'One')
    assert.equal(get('project-count').textContent,1)
    assert.equal(get('task-count').textContent,1)
    assert.equal(board.hidden,true)
})

