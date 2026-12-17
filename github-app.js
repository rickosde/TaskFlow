import { supabase } from './supabase.js'

let options
let activeKey = ''
let generation = 0
const el = id => document.getElementById(id)
const node = (tag, text, cls) => {
    const item = document.createElement(tag)
    if (text !== undefined) item.textContent = text
    if (cls) item.className = cls
    return item
}
const button = (label, run) => {
    const item = node('button', label)
    item.type = 'button'
    item.onclick = async () => {
        item.disabled = true
        try { await run() }
        catch (error) { options.notify(error.message, 'error') }
        finally { item.disabled = false; item.dispatchEvent(new Event('tf-action-end')) }
    }
    return item
}
const gitLink = (label, url) => {
    try {
        const parsed = new URL(url)
        if (parsed.origin !== 'https://github.com') throw Error()
        const a = node('a', label)
        a.href = parsed.href
        a.target = '_blank'
        a.rel = 'noopener noreferrer'
        return a
    } catch { return node('span', label) }
}
async function api(action, body, query = {}) {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) throw Error('Log ind på TaskFlow først.')
    const params = new URLSearchParams(query)
    params.set('action', action)
    const endpoint = import.meta.env.VITE_SUPABASE_URL.replace(/\/$/, '') + '/functions/v1/github-api'
    const response = await fetch(endpoint + '?' + params, {
        method: body === undefined ? 'GET' : 'POST',
        signal: AbortSignal.timeout(action === 'disconnect' ? 10000 : 60000),
        headers: { apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + session.access_token, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
    })
    if (!response.headers.get('content-type')?.includes('application/json')) throw Error('Supabase GitHub-funktionen svarer ikke korrekt. Kontrollér deployment.')
    const result = await response.json()
    if (!response.ok) throw Error(result.error || result.message || 'GitHub kunne ikke udføre handlingen.')
    return result
}
function scoped(id, action, body, query = {}) {
    return body === undefined ? api(action, undefined, { ...query, workspace: id }) : api(action, { ...body, workspace: id })
}

export function initGithubApp(config) {
    options = config
    el('workspace-github-mode').onchange = updateWorkspaceRepoMode
}
export async function disconnectGithubApp() {
    generation++
    activeKey = ''
    if (el('github-app-content')) el('github-app-content').replaceChildren()
    try { await api('disconnect', {}) } catch {}
}
export async function updateWorkspaceRepoMode() {
    const mode = el('workspace-github-mode').value
    el('workspace-github-create').hidden = mode !== 'create'
    el('workspace-github-import').hidden = mode !== 'import'
    el('workspace-github-note').textContent = ''
    if (mode === 'none') return
    if (mode === 'create' && !el('workspace-repo-name').value) el('workspace-repo-name').value = el('workspace-name').value.trim().replace(/[^a-zA-Z0-9._-]+/g, '-')
    try {
        const status = await api('status')
        if (el('workspace-github-mode').value !== mode) return
        if (!status.connected) throw Error('Forbind GitHub App under GitHub først.')
        if (mode === 'import') {
            const select = el('workspace-repo-select')
            select.replaceChildren(new Option('Henter repositories…', ''))
            const repos = await api('repositories')
            if (el('workspace-github-mode').value !== mode) return
            select.replaceChildren(new Option('Vælg repository', ''))
            for (const repo of repos) select.add(new Option(repo.full_name + (repo.private ? ' · Privat' : ''), repo.id))
        }
    } catch (error) { el('workspace-github-note').textContent = error.message }
}
export async function workspaceRepoConfig() {
    const mode = el('workspace-github-mode').value
    if (mode === 'none') return null
    if (!(await api('status')).connected) throw Error('Forbind GitHub App under GitHub først.')
    if (mode === 'import') {
        const id = Number(el('workspace-repo-select').value)
        if (!id) throw Error('Vælg et repository.')
        return { action: 'link', data: { repository_id: id } }
    }
    const name = el('workspace-repo-name').value.trim()
    const visibility = el('workspace-repo-visibility').value
    if (!/^[A-Za-z0-9_.-]{1,100}$/.test(name) || ['.', '..', '.git'].includes(name.toLowerCase())) throw Error('Angiv et gyldigt repository-navn.')
    if (visibility === 'public' && !confirm('Opret et offentligt repository? Alle kan se indhold, commits og issues.')) throw Error('Oprettelse annulleret.')
    return { action: 'create', data: { name, visibility, confirm_public: visibility === 'public' } }
}
export function attachWorkspaceRepository(id, config) {
    return scoped(id, config.action, config.data)
}

function panel(title) {
    const section = node('section', undefined, 'content-panel ghapp-panel')
    section.append(node('h2', title))
    return section
}
function field(label, input) {
    const wrapper = node('label', undefined, 'ghapp-field')
    wrapper.append(node('span', label), input)
    return wrapper
}
function input(placeholder, type = 'text') {
    const element = node('input')
    element.placeholder = placeholder
    element.type = type
    return element
}
function select(items) {
    const element = node('select')
    for (const [label, value] of items) element.add(new Option(label, value))
    return element
}
function connectionPanel(status, id) {
    const section = panel('GitHub App')
    const row = node('div', undefined, 'ghapp-actions')
    section.append(node('p', status.connected ? 'GitHub App er forbundet til din konto.' : 'Forbind din GitHub-konto, og installér TaskFlow-appen på de repositories, du vil bruge.'))
    row.append(gitLink('Administrér installation ↗', status.install_url))
    if (status.connected) row.append(button('Afbryd', async () => {
        await api('disconnect', {})
            await renderGithubApp(location.pathname, true)
    }))
    else row.append(button('Forbind GitHub App', async () => {
        const result = await api('connect', { workspace: id || '' })
        const url = new URL(result.url)
        if (url.origin !== 'https://github.com' || url.pathname !== '/login/oauth/authorize') throw Error('Ugyldig loginadresse.')
        location.assign(url.href)
    }))
    row.append(button('Opdater', () => renderGithubApp(location.pathname, true)))
    section.append(row)
    return section
}
async function repositorySetup(id, root, still) {
    const layout = node('div', undefined, 'ghapp-columns')
    const create = panel('Opret repository')
    const name = input('repository-navn')
    name.value = options.getWorkspace()?.name?.replace(/[^a-zA-Z0-9._-]+/g, '-') || ''
    const visibility = select([['Privat', 'private'], ['Offentligt', 'public']])
    create.append(field('Navn', name), field('Synlighed', visibility), button('Opret og tilknyt', async () => {
        const publicRepo = visibility.value === 'public'
        if (!still()) return
        if (!confirm(publicRepo ? 'Opret et offentligt repository, som alle kan se?' : 'Opret et nyt privat repository på din GitHub-konto?')) return
        await scoped(id, 'create', { name: name.value.trim(), visibility: visibility.value, confirm_public: publicRepo })
        options.notify('Repository oprettet og tilknyttet.')
        if (still()) await renderGithubApp(location.pathname, true)
    }))
    const existing = panel('Importér eksisterende')
    const repoSelect = select([['Henter repositories…', '']])
    existing.append(field('Repository', repoSelect), button('Tilknyt', async () => {
        if (!still() || !repoSelect.value) return
        await scoped(id, 'link', { repository_id: Number(repoSelect.value) })
        options.notify('Repository tilknyttet.')
        if (still()) await renderGithubApp(location.pathname, true)
    }))
    layout.append(create, existing)
    root.append(layout)
    try {
        const repos = await api('repositories')
        if (!still()) return
        repoSelect.replaceChildren(new Option('Vælg repository', ''))
        repos.forEach(repo => repoSelect.add(new Option(repo.full_name + (repo.private ? ' · Privat' : ' · Offentligt'), repo.id)))
        if (!repos.length) existing.append(node('p', 'Installér GitHub App på et repository først.'))
    } catch (error) { if (still()) existing.append(node('p', error.message)) }
}
function activityGroup(title, items, itemText, url) {
    const section = panel(title)
    if (!items) section.append(node('p', 'Kunne ikke hente data. Kontrollér GitHub-rettigheder.'))
    else if (!items.length) section.append(node('p', 'Ingen endnu.'))
    else for (const item of items) {
        const row = node('div', undefined, 'ghapp-list-row')
        row.append(url ? gitLink(itemText(item), url(item)) : node('span', itemText(item)))
        section.append(row)
    }
    return section
}
async function issuePanel(id, repo, root, still) {
    const section = panel('TaskFlow-opgaver og GitHub Issues')
    const tasks = options.getTasks()
    const task = select([['Vælg opgave', ''], ...tasks.map(t => [t.title, t.id])])
    const number = input('Issue-nummer', 'number')
    number.min = 1
    const action = node('div', undefined, 'ghapp-actions')
    action.append(button('Opret issue fra opgave', async () => {
        if (!still()) return
        if (!task.value) throw Error('Vælg en opgave først.')
        if (!confirm('Opgavens titel og beskrivelse sendes til ' + repo.full_name + (repo.private ? '.' : ' (offentligt). Fortsæt?'))) return
        await scoped(id, 'issue-create', { task_id: task.value })
        options.notify('Issue oprettet.')
        if (still()) await renderGithubApp(location.pathname, true)
    }), button('Link eksisterende issue', async () => {
        if (!still()) return
        if (!task.value || !number.value) throw Error('Vælg en opgave og et issue-nummer.')
        await scoped(id, 'issue-link', { task_id: task.value, number: Number(number.value) })
        options.notify('Issue tilknyttet.')
        if (still()) await renderGithubApp(location.pathname, true)
    }), button('Synkronisér lukkede issues', async () => {
        if (!still()) return
        const result = await scoped(id, 'issue-sync', {})
        options.notify(result.updated + ' opgaver afsluttet · ' + result.failed + ' fejl · ' + result.checked + ' kontrolleret' + (result.limited ? ' · Synkroniseringsgrænsen er nået' : ''))
        await options.refreshTasks()
        if (still()) await renderGithubApp(location.pathname, true)
    }))
    section.append(field('Opgave i dette workspace', task), field('Eksisterende issue (valgfrit)', number), action)
    root.append(section)
    try {
        const links = await scoped(id, 'issue-links')
        if (!still()) return
        for (const link of links) {
            const row = node('div', undefined, 'ghapp-list-row')
            row.append(node('span', tasks.find(t => t.id === link.task_id)?.title || 'Opgave'), gitLink('#' + link.issue_number, 'https://github.com/' + repo.full_name + '/issues/' + link.issue_number))
            section.append(row)
        }
    } catch (error) { if (still()) section.append(node('p', error.message)) }
}

export async function renderGithubApp(path, force = false) {
    if (!options) return
    const id = options.getWorkspace()?.id || ''
    const user = options.getUser()
    const key = path === '/github' && user ? user + ':' + id + ':' + path : ''
    if (key === activeKey && !force) return
    activeKey = key
    const token = ++generation
    const still = () => token === generation
    el('github-app-content').replaceChildren()
    if (!key) return
    const root = el('github-app-content')
    root.append(node('p', 'Henter GitHub-forbindelse…'))
    try {
        const status = await api('status')
        if (!still()) return
        root.replaceChildren(connectionPanel(status, id))
        if (!id) { root.append(node('p', 'Dine personlige offentlige repositories vises nedenfor. Vælg et workspace for at administrere dets fælles repository og issues.')); return }
        const binding = await scoped(id, 'binding')
        if (!still()) return
        if (!binding) {
            if (status.connected && options.canManage(id)) await repositorySetup(id, root, still)
            else if (status.connected) root.append(node('p', 'En ejer eller administrator skal tilknytte repositoryet.'))
            else root.append(node('p', 'Forbind GitHub App for at tilknytte et repository.'))
            return
        }
        const repoPanel = panel(binding.repo_full_name)
        const controls = node('div', undefined, 'ghapp-actions')
        controls.append(node('span', binding.is_private ? 'Privat repository' : 'Offentligt repository'), gitLink('Åbn på GitHub ↗', 'https://github.com/' + binding.repo_full_name))
        if (options.canManage(id)) controls.append(button('Fjern kobling', async () => {
            if (!still() || !confirm('Fjern TaskFlow-koblingen og issue-links? Repositoryet slettes ikke.')) return
            await scoped(id, 'unlink', {})
            if (still()) await renderGithubApp(path, true)
        }))
        repoPanel.append(controls); root.append(repoPanel)
        if (!status.connected) return
        const data = await scoped(id, 'overview')
        if (!still()) return
        const repo = data.repo
        repoPanel.append(node('p', (repo.default_branch || 'Ingen branch') + ' · ' + (repo.stars || 0) + ' stjerner · ' + (repo.forks || 0) + ' forks'))
        const grid = node('div', undefined, 'ghapp-columns')
        grid.append(
            activityGroup('Commits', data.commits, item => item.sha.slice(0, 7) + ' · ' + item.commit.message.split('\n')[0], item => item.html_url),
            activityGroup('Branches', data.branches, item => item.name),
            activityGroup('Issues', data.issues, item => '#' + item.number + ' · ' + item.title + ' · ' + item.state, item => item.html_url),
            activityGroup('Pull requests', data.pulls, item => '#' + item.number + ' · ' + item.title + ' · ' + item.state, item => item.html_url),
            activityGroup('Milestones', data.milestones, item => item.title + ' · ' + item.state, item => item.html_url),
            activityGroup('Releases', data.releases, item => item.name || item.tag_name, item => item.html_url)
        )
        root.append(grid)
        await issuePanel(id, repo, root, still)
    } catch (error) {
        if (still()) root.append(node('p', error.message, 'ghapp-error'), button('Prøv igen', () => renderGithubApp(path,true)))
    }
}
