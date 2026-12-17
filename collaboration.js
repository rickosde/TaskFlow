import { supabase } from './supabase.js'

let config
let notificationRequest = 0
let activityRequest = 0
let notificationUser = ''
const names = { created: 'oprettede opgaven', status: 'ændrede status', assigned: 'ændrede tildelingen', priority: 'ændrede prioritet', deadline: 'ændrede deadline', comment: 'skrev en kommentar', subtask: 'opdaterede underopgaver' }
const notificationNames = { assigned: 'Du er blevet tildelt en opgave', comment: 'Ny kommentar på din opgave' }
const get = id => document.getElementById(id)
const e = (tag, text, cls) => {
    const node = document.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (cls) node.className = cls
    return node
}
const time = date => {
    try { return new Intl.DateTimeFormat('da-DK', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(date)) }
    catch { return '' }
}
function action(text, fn, cls) {
    const b = e('button', text, cls)
    b.type = 'button'
    b.addEventListener('click', async () => {
        if (b.disabled) return
        b.disabled = true
        try { await fn() } catch (error) { config.notify(error.message, 'error') }
        finally { b.disabled = false }
    })
    return b
}
function panel(title) {
    const host = e('section', undefined, 'tf2-panel')
    host.append(e('h2', title))
    return host
}
function result(response) {
    if (response.error) throw Error(response.error.message)
    return response.data
}
function taskLink(taskId, title) {
    return action(title, () => config.openTask(taskId), 'tf2-text-link')
}
function empty(text) { return e('p', text, 'tf2-empty') }

export function initCollaboration(options) {
    config = options
    get('notification-refresh').onclick = () => refreshNotifications(false)
    get('notification-read-all').onclick = async () => {
        const user = config.getUser()
        if (!user) return
        const { error } = await supabase.from('task_notifications').update({ read_at: new Date().toISOString() }).eq('recipient_id', user).is('read_at', null)
        if (error) return config.notify(error.message, 'error')
        await refreshNotifications(false)
    }
    get('activity-refresh').onclick = () => renderActivity()
    get('export-account-button').onclick = () => exportAccount().catch(error => config.notify(error.message, 'error'))
}
export function clearCollaboration() {
    notificationRequest++
    activityRequest++
    notificationUser = ''
    get('notification-badge').hidden = true
    get('notification-list').replaceChildren()
    get('activity-list').replaceChildren()
    get('notification-summary').textContent = ''
}
export async function refreshNotifications(silent = true) {
    const user = config.getUser()
    if (!user) return
    const id = ++notificationRequest
    try {
        const [feed, unread] = await Promise.all([
            supabase.from('task_notifications').select('id,task_id,workspace_id,kind,read_at,created_at').eq('recipient_id', user).order('created_at', { ascending: false }).limit(50),
            supabase.from('task_notifications').select('id', { count: 'exact', head: true }).eq('recipient_id', user).is('read_at', null)
        ])
        if (id !== notificationRequest || user !== config.getUser()) return
        const rows = result(feed)
        result(unread)
        const count = unread.count || 0
        notificationUser = user
        get('notification-badge').hidden = !count
        get('notification-badge').textContent = count > 99 ? '99+' : String(count)
        get('notification-summary').textContent = count ? count + ' ulæste notifikationer' : 'Ingen ulæste notifikationer'
        const list = get('notification-list')
        const tasks = config.getAllTasks()
        list.replaceChildren()
        if (!rows.length) list.append(empty('Du har ingen opgavenotifikationer endnu.'))
        if (rows.length === 50) list.append(empty('Viser de seneste 50 notifikationer.'))
        for (const item of rows) {
            const row = e('article', undefined, 'tf2-notification' + (item.read_at ? '' : ' unread'))
            const copy = e('div')
            copy.append(e('strong', notificationNames[item.kind] || 'Opgaveaktivitet'), taskLink(item.task_id, tasks.find(task => task.id === item.task_id)?.title || 'Åbn opgave'), e('small', time(item.created_at)))
            row.append(copy)
            if (!item.read_at) row.append(action('Markér læst', async () => {
                result(await supabase.from('task_notifications').update({ read_at: new Date().toISOString() }).eq('id', item.id).eq('recipient_id', user).select('id').single())
                await refreshNotifications(false)
            }))
            list.append(row)
        }
    } catch (error) {
        if (id !== notificationRequest || user !== config.getUser()) return
        if (!silent) get('notification-list').replaceChildren(empty('Notifikationer kunne ikke hentes: ' + error.message))
    }
}
export async function renderActivity() {
    const user = config.getUser()
    const workspace = config.getWorkspace()?.id || ''
    const request = ++activityRequest
    const list = get('activity-list')
    list.replaceChildren(empty('Henter aktivitet…'))
    if (!user) return
    try {
        let query = supabase.from('task_activity').select('id,task_id,kind,created_at,actor_id').order('created_at', { ascending: false }).limit(80)
        if (workspace) query = query.eq('workspace_id', workspace)
        const rows = result(await query)
        if (request !== activityRequest || user !== config.getUser() || workspace !== (config.getWorkspace()?.id || '')) return
        const tasks = config.getAllTasks()
        list.replaceChildren()
        if (!rows.length) list.append(empty('Der er endnu ingen aktivitet. Nye opgaver og ændringer vises her.'))
        for (const item of rows) {
            const row = e('article', undefined, 'tf2-activity')
            row.append(e('span', item.actor_id === user ? 'Du' : 'Et medlem', 'tf2-actor'), e('span', names[item.kind] || item.kind), taskLink(item.task_id, tasks.find(task => task.id === item.task_id)?.title || 'Åbn opgave'), e('small', time(item.created_at)))
            list.append(row)
        }
    } catch (error) {
        if (request === activityRequest && user === config.getUser()) list.replaceChildren(empty(error.message))
    }
}

export function renderTaskCollaboration(task, parent) {
    const host = e('div', undefined, 'tf2-detail-grid')
    const user = config.getUser()
    const alive = () => host.isConnected && config.getUser() === user && location.pathname === '/task/' + task.id
    let refresh = 0
    parent.append(host)
    async function draw() {
        const ticket = ++refresh
        host.replaceChildren(empty('Henter underopgaver og kommentarer…'))
        try {
            const all = await Promise.all([
                supabase.from('task_subtasks').select('*').eq('task_id', task.id).order('created_at'),
                supabase.from('task_comments').select('*').eq('task_id', task.id).order('created_at', { ascending: false }).limit(100),
                supabase.from('task_activity').select('*').eq('task_id', task.id).order('created_at', { ascending: false }).limit(30),
                supabase.rpc('tf20_task_authors', { t: task.id })
            ])
            if (!alive() || ticket !== refresh) return
            const [subtasks, comments, activity, authors] = all.map(result)
            const label = id => id === user ? 'Dig' : authors.find(author => author.id === id)?.name || 'Medlem'
            const steps = panel('Underopgaver')
            const counter = subtasks.filter(sub => sub.is_done).length
            steps.append(e('p', counter + ' af ' + subtasks.length + ' færdige', 'tf2-muted'))
            const progress = e('progress')
            progress.max = subtasks.length || 1
            progress.value = counter
            progress.setAttribute('aria-label', 'Underopgaver færdige')
            steps.append(progress)
            if (!subtasks.length) steps.append(empty('Ingen underopgaver endnu.'))
            for (const item of subtasks) {
                const row = e('div', undefined, 'tf2-subtask')
                const labelNode = e('label')
                const check = e('input')
                check.type = 'checkbox'
                check.checked = item.is_done
                check.onchange = async () => {
                    check.disabled = true
                    try { result(await supabase.from('task_subtasks').update({ is_done: check.checked }).eq('id', item.id).select('id').single()); if (alive()) await draw() }
                    catch (error) { check.checked = item.is_done; check.disabled = false; config.notify(error.message, 'error') }
                }
                labelNode.append(check, e('span', item.title, item.is_done ? 'tf2-checked' : ''))
                row.append(labelNode, action('Fjern', async () => {
                    if (!confirm('Fjern denne underopgave?')) return
                    result(await supabase.from('task_subtasks').delete().eq('id', item.id).select('id').single())
                    if (alive()) await draw()
                }, 'tf2-quiet'))
                steps.append(row)
            }
            const form = e('form', undefined, 'tf2-inline-form')
            const input = e('input')
            input.placeholder = 'Tilføj underopgave'
            input.required = true
            input.maxLength = 200
            input.setAttribute('aria-label', 'Underopgave')
            const add = e('button', 'Tilføj', 'primary-button')
            add.type = 'submit'
            form.append(input, add)
            form.onsubmit = async ev => {
                ev.preventDefault()
                if (!input.value.trim() || add.disabled) return
                add.disabled = true
                try { result(await supabase.from('task_subtasks').insert({ task_id: task.id, title: input.value.trim() })); if (alive()) await draw() }
                catch (error) { config.notify(error.message, 'error'); add.disabled = false }
            }
            steps.append(form)
            const chat = panel('Kommentarer')
            chat.append(action('Opdater', draw, 'tf2-quiet'))
            if (comments.length === 100) chat.append(empty('Viser de seneste 100 kommentarer.'))
            if (!comments.length) chat.append(empty('Start samtalen om opgaven.'))
            for (const comment of [...comments].reverse()) {
                const row = e('article', undefined, 'tf2-comment')
                const meta = e('div', undefined, 'tf2-comment-meta')
                meta.append(e('strong', label(comment.author_id)), e('small', time(comment.created_at)))
                if (comment.author_id === user) meta.append(action('Slet', async () => {
                    if (!confirm('Slet din kommentar?')) return
                    result(await supabase.from('task_comments').delete().eq('id', comment.id).select('id').single())
                    if (alive()) await draw()
                }, 'tf2-quiet'))
                row.append(meta,e('p', comment.body))
                chat.append(row)
            }
            const commentForm = e('form', undefined, 'tf2-comment-form')
            const comment = e('textarea')
            comment.maxLength = 2000
            comment.rows = 3
            comment.required = true
            comment.placeholder = 'Skriv en kommentar…'
            comment.setAttribute('aria-label', 'Kommentar')
            const send = e('button', 'Send kommentar', 'primary-button')
            send.type = 'submit'
            commentForm.append(comment,send)
            commentForm.onsubmit = async event => {
                event.preventDefault()
                if (!comment.value.trim() || send.disabled) return
                send.disabled = true
                try { result(await supabase.from('task_comments').insert({task_id:task.id,body:comment.value.trim()})); if (alive()) await draw() }
                catch (error) { config.notify(error.message,'error');send.disabled = false }
            }
            chat.append(commentForm)
            const log = panel('Aktivitet')
            if (!activity.length) log.append(empty('Ingen aktivitet registreret endnu.'))
            for (const item of activity) {
                const row = e('div', undefined, 'tf2-activity')
                row.append(e('span', label(item.actor_id)), e('span', names[item.kind] || item.kind), e('small',time(item.created_at)))
                log.append(row)
            }
            host.replaceChildren(steps,chat,log)
        } catch (error) { if (alive() && ticket === refresh) host.replaceChildren(empty('Kunne ikke hente samarbejdsdata: ' + error.message), action('Prøv igen',draw)) }
    }
    draw()
}
async function exportAccount() {
    const user = config.getUser()
    if (!user) return
    const [profile,comments,subtasks] = await Promise.all([
        supabase.from('profiles').select('id,username,full_name').eq('id',user).maybeSingle(),
        supabase.from('task_comments').select('*').eq('author_id',user),
        supabase.from('task_subtasks').select('*').eq('author_id',user)
    ])
    if (config.getUser() !== user) return
    const personal = {
        created_at: new Date().toISOString(),
        profile: result(profile),
        workspaces: config.getWorkspaces().filter(w => w.owner_id === user),
        projects: config.getProjects().filter(p => p.user_id === user),
        tasks: config.getAllTasks().filter(t => t.user_id === user),
        comments: result(comments),
        subtasks: result(subtasks)
    }
    const url = URL.createObjectURL(new Blob([JSON.stringify(personal,null,2)],{type:'application/json'}))
    const link = e('a')
    link.href=url
    link.download='taskflow-mine-data.json'
    link.click()
    setTimeout(() => URL.revokeObjectURL(url),1000)
}
