import { supabase } from './supabase.js'

let user = null
let account = null
let repositories = []
let links = []
let generation = 0
let loading = false
let loadedLinks = false
let linksError = ''
let status = ''
let notify = () => {}
let navigate = () => {}
let refreshDetail = () => {}
let detailLabel = () => ''
let onProfile = () => {}
let workspaceScope = () => null
let linkVisible = () => true

const byId = id => document.getElementById(id)
const githubIdentity = () => user?.identities?.find(identity => identity.provider === 'github')
const canSwitch = () => user?.identities?.some(identity => identity.provider === 'email')
const repoPattern = /^[a-zA-Z0-9-]+\/[a-zA-Z0-9_.-]+$/

function element(tag, text, className) {
    const node = document.createElement(tag)
    if (text !== undefined) node.textContent = text
    if (className) node.className = className
    return node
}

function githubUrl(repo) {
    return 'https://github.com/' + repo.split('/').map(encodeURIComponent).join('/')
}

function externalLink(text, url) {
    const link = element('a', text)
    link.href = url
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    return link
}

export function initGithub(options) {
    notify = options.showToast
    navigate = options.navigate
    refreshDetail = options.refreshDetail
    detailLabel = options.detailLabel
    onProfile = options.onProfile || (() => {})
    workspaceScope = options.workspaceScope || (() => null)
    linkVisible = options.linkVisible || (() => true)
    byId('github-refresh-button').onclick = refreshGithub
    byId('repository-refresh-button').onclick = refreshGithub
    byId('github-profile-refresh').onclick = refreshGithub
    byId('repository-search').oninput = renderRepositories
    byId('github-link-button').onclick = linkGithub
    byId('github-relink-button').onclick = switchGithub
    renderGithub()
}

export async function signInGithub() {
    const { error } = await supabase.auth.signInWithOAuth({
        provider: 'github',
        options: { redirectTo: location.origin + '/' }
    })
    if (error) notify(error.message, 'error')
}

async function linkGithub() {
    if (!user || githubIdentity()) return
    const { error } = await supabase.auth.linkIdentity({
        provider: 'github',
        options: { redirectTo: location.origin + '/' }
    })
    if (error) notify(error.message, 'error')
}

async function switchGithub() {
    const identity = githubIdentity()
    if (!identity || !canSwitch()) return
    if (!confirm('Skift GitHub-konto? Din nuværende GitHub-forbindelse fjernes først. Du beholder din TaskFlow-konto og kan stadig logge ind med e-mail.')) return

    const { error } = await supabase.auth.unlinkIdentity(identity)
    if (error) return notify(error.message, 'error')

    const { data, error: userError } = await supabase.auth.getUser()
    if (userError || !data.user) return notify('Log ind igen for at forbinde GitHub.', 'error')
    setGithubUser(data.user)
    await linkGithub()
}

export function setGithubUser(nextUser) {
    generation++
    user = nextUser
    account = null
    repositories = []
    links = []
    loading = false
    loadedLinks = false
    linksError = ''
    status = ''
    byId('repository-search').value = ''
    renderGithub()
    if (user && githubIdentity()) refreshGithub()
    refreshDetail()
}

async function githubRequest(path) {
    const response = await fetch('https://api.github.com' + path, {
        headers: { Accept: 'application/vnd.github+json' }
    })

    if (response.status === 403 || response.status === 429) {
        throw new Error('GitHubs API-grænse er nået, eller adgangen er afvist. Prøv igen senere.')
    }
    if (!response.ok) throw new Error('GitHub kunne ikke hente data (' + response.status + ').')
    return response.json()
}

async function refreshGithub() {
    const identity = githubIdentity()
    if (!identity || loading) return
    const request = generation
    const metadata = identity.identity_data || {}
    const id = String(metadata.provider_id || metadata.sub || identity.id || '')
    const username = metadata.user_name || metadata.preferred_username
    loading = true
    status = 'Henter data fra GitHub…'
    renderGithub()
    try {
        const profilePath = /^\d+$/.test(id) ? '/user/' + id : username ? '/users/' + encodeURIComponent(username) : null
        if (!profilePath) throw new Error('GitHub-brugernavnet kunne ikke findes. Prøv at forbinde kontoen igen.')
        const profile = await githubRequest(profilePath)
        if (request !== generation) return
        account = profile
        renderGithub()
        const result = []
        for (let page = 1; page <= 10; page++) {
            const batch = await githubRequest('/users/' + encodeURIComponent(profile.login) + '/repos?type=owner&sort=updated&direction=desc&per_page=100&page=' + page)
            result.push(...batch.filter(repo => repoPattern.test(repo.full_name)))
            if (batch.length < 100 || result.length >= profile.public_repos) break
        }
        if (request !== generation) return
        account = profile
        repositories = result
        status = result.length < profile.public_repos ? 'Viser ' + result.length + ' af ' + profile.public_repos + ' offentlige repositories.' : 'Opdateret ' + new Date().toLocaleTimeString('da-DK', { hour: '2-digit', minute: '2-digit' })
    } catch (error) {
        if (request !== generation) return
        status = error.message + (account ? ' Viser sidst hentede data.' : '')
    } finally {
        if (request === generation) {
            loading = false
            renderGithub()
            refreshDetail()
        }
    }
    if (request === generation) await loadLinks(request)
}

async function loadLinks(request = generation) {
    if (!user) return
    const { data, error } = await supabase.from('github_links').select('*').eq('user_id', user.id)
    if (request !== generation) return
    linksError = error ? 'Koblinger kunne ikke hentes. Kontrollér github.sql i Supabase.' : ''
    links = error ? [] : data
    loadedLinks = !error
    renderGithub()
    refreshDetail()
}

function githubProfile() {
    const identity = githubIdentity()
    const metadata = identity?.identity_data || {}
    const username = account?.login || metadata.user_name || metadata.preferred_username || ''
    const name = account?.name || metadata.full_name || metadata.name || username
    const candidate = account?.avatar_url || metadata.avatar_url || ''
    const avatar = /^https:\/\/avatars\.githubusercontent\.com\//.test(candidate) ? candidate : ''
    return { connected: Boolean(identity), username, name, avatar, bio: account?.bio || '', userId: user?.id }
}

function avatarNode(profile, className = '') {
    if (profile.avatar) {
        const image = element('img', undefined, className)
        image.src = profile.avatar
        image.alt = ''
        image.onerror = () => image.replaceWith(element('span', (profile.username || 'TF').slice(0, 2).toUpperCase(), 'avatar-fallback ' + className))
        return image
    }
    return element('span', (profile.username || 'TF').slice(0, 2).toUpperCase(), 'avatar-fallback ' + className)
}

function renderAccount(target, isProfile = false) {
    target.replaceChildren()
    const profile = githubProfile()
    target.append(avatarNode(profile))
    const info = element('div')
    info.append(element('h2', profile.connected ? (isProfile ? profile.name || 'GitHub-profil' : '@' + (profile.username || 'GitHub')) : 'Forbind GitHub'))
    info.append(element('p', profile.connected ? (isProfile ? '@' + profile.username : 'Forbundet med din TaskFlow-konto') : 'Få dine repositories og GitHub-statistikker i TaskFlow.'))
    target.append(info)
    if (!profile.connected && !isProfile) {
        const button = element('button', 'Forbind via profil', 'github-primary')
        button.onclick = () => navigate('/user')
        target.append(button)
    }
}

function renderProfile() {
    const profile = githubProfile()
    byId('profile-full-name').textContent = profile.name || '–'
    byId('profile-username').textContent = profile.username ? '@' + profile.username : '–'
    byId('profile-email').textContent = user?.email || '–'
    byId('profile-bio').textContent = profile.bio || '–'
    byId('profile-connection-status').textContent = profile.connected ? 'Forbundet' : 'Ikke forbundet'
    byId('profile-connection-status').classList.toggle('connected', profile.connected)
    byId('sidebar-name').textContent = profile.name || 'Min profil'
    byId('sidebar-handle').textContent = profile.username ? '@' + profile.username : ''
    byId('sidebar-avatar').replaceChildren(avatarNode(profile))
    const stats = byId('profile-github-stats')
    stats.replaceChildren()
    stats.hidden = !account
    if (account) {
        for (const [label, count] of [['Offentlige repos', account.public_repos], ['Followers', account.followers], ['Following', account.following]]) {
            const item = element('div')
            item.append(element('strong', String(count ?? 0)), element('span', label))
            stats.append(item)
        }
    }
    byId('profile-link-area').replaceChildren()
    if (profile.connected && profile.username) {
        byId('profile-link-area').append(externalLink('Åbn GitHub-profil ↗', 'https://github.com/' + encodeURIComponent(profile.username)))
        if (account) onProfile(profile)
    } else byId('profile-sync-status').textContent = ''
}

function visibleLinks() {
    return links.filter(linkVisible)
}

function visibleRepositories() {
    if (!workspaceScope()) return repositories
    const names = new Set(visibleLinks().map(link => link.repo_full_name))
    return repositories.filter(repo => names.has(repo.full_name))
}

function renderGithub() {
    const workspace = workspaceScope()
    const scopedRepos = visibleRepositories()
    const connected = Boolean(githubIdentity())
    renderAccount(byId('github-dashboard-account'))
    renderAccount(byId('github-profile-account'), true)
    renderProfile()
    byId('github-profile-status').textContent = connected
        ? (canSwitch() ? 'Du kan skifte GitHub-konto uden at ændre din TaskFlow-konto.' : 'GitHub er din loginmetode. Du kan opdatere data, men kan ikke fjerne din eneste loginmetode.')
        : 'Forbind din eksisterende TaskFlow-konto med GitHub.'
    byId('github-link-button').hidden = connected
    byId('github-relink-button').hidden = !connected || !canSwitch()
    byId('github-profile-refresh').hidden = !connected
    for (const id of ['github-refresh-button', 'repository-refresh-button', 'github-profile-refresh']) {
        byId(id).disabled = loading || !connected
    }
    byId('github-dashboard-heading').hidden = Boolean(workspace)
    byId('github-dashboard-status').textContent = workspace ? '' : status
    byId('github-recent-heading').textContent = workspace ? 'Tilknyttede repositories' : 'Senest opdaterede repositories'
    if (!account && connected && status) byId('github-profile-status').textContent += ' ' + status
    byId('github-stats').hidden = !account || Boolean(workspace)
    byId('github-recent-panel').hidden = !account && !workspace
    if (account && !workspace) {
        const stats = byId('github-stats')
        stats.replaceChildren()
        const incomplete = repositories.length < account.public_repos
        const totals = [
            ['Offentlige repos', account.public_repos],
            ['Followers', account.followers],
            [incomplete ? 'Stjerner (hentede)' : 'Stjerner', repositories.reduce((sum, repo) => sum + repo.stargazers_count, 0)],
            [incomplete ? 'Forks (hentede)' : 'Forks', repositories.reduce((sum, repo) => sum + repo.forks_count, 0)]
        ]
        for (const [label, value] of totals) {
            const card = element('div', undefined, 'github-stat')
            card.append(element('span', label), element('strong', String(value)))
            stats.append(card)
        }
    } else byId('github-stats').replaceChildren()
    const recent = byId('github-recent-list')
    recent.replaceChildren()
    for (const repo of scopedRepos.slice(0, 4)) recent.append(repositoryRow(repo))
    if (workspace && !scopedRepos.length) {
        const message = !connected ? 'Forbind GitHub via Min profil.' : loading || !loadedLinks && !linksError ? 'Henter repository-tilknytninger…' : linksError || 'Ingen tilknyttede repositories i dette workspace.'
        recent.append(element('p', message, 'empty-copy'))
        if (connected) {
            const button = element('button', 'Tilknyt repository', 'github-primary')
            button.onclick = () => navigate('/workspace/' + workspace.id)
            recent.append(button)
        }
    } else if (account && !scopedRepos.length) recent.append(element('p', 'Ingen offentlige repositories.'))
    renderRepositories()
}

function repositoryRow(repo) {
    const row = element('article', undefined, 'github-repository')
    const info = element('div', undefined, 'github-repository-info')
    info.append(externalLink(repo.full_name, githubUrl(repo.full_name)))
    if (repo.description) info.append(element('p', repo.description))
    const meta = element('div', undefined, 'github-repository-meta')
    if (repo.language) meta.append(element('span', repo.language, 'github-language'))
    meta.append(element('span', '★ ' + repo.stargazers_count), element('span', 'Forks ' + repo.forks_count))
    const matching = visibleLinks().filter(link => link.repo_full_name === repo.full_name)
    const count = matching.length
    if (count) meta.append(element('span', count + ' tilknytninger'))
    if (matching.length) {
        const connections = element('div', undefined, 'github-repository-connections')
        for (const link of matching) {
            const path = '/' + link.entity_type + '/' + link.entity_id
            const button = element('button', detailLabel(path) || (link.entity_type === 'workspace' ? 'Workspace' : link.entity_type === 'project' ? 'Projekt' : 'Opgave'))
            button.onclick = () => navigate(path)
            connections.append(button)
        }
        info.append(connections)
    }
    row.append(info, meta)
    return row
}

function renderRepositories() {
    const list = byId('repository-list')
    list.replaceChildren()
    const search = byId('repository-search').value.trim().toLowerCase()
    const workspace = workspaceScope()
    const filtered = visibleRepositories().filter(repo => (repo.full_name + ' ' + (repo.description || '') + ' ' + (repo.language || '')).toLowerCase().includes(search))
    byId('repository-status').textContent = !githubIdentity()
        ? 'Forbind GitHub under Min profil for at se dine repositories.'
        : workspace ? (loading ? 'Henter data fra GitHub…' : linksError || filtered.length + ' tilknyttede repositories vist') : (status || 'Ingen data endnu.') + (account ? ' · ' + filtered.length + ' vist' : '')
    for (const repo of filtered) list.append(repositoryRow(repo))
    if (account && !filtered.length) list.append(element('p', workspace ? 'Ingen repositories matcher denne workspace-visning.' : 'Ingen repositories fundet.', 'empty-copy'))
}

export function githubLinkPanel(type, id) {
    const panel = element('section', undefined, 'github-panel github-link-panel')
    panel.append(element('h2', 'GitHub-tilknytning'))
    const saved = links.find(link => link.entity_type === type && link.entity_id === id)
    if (!githubIdentity()) {
        const button = element('button', 'Forbind GitHub')
        button.onclick = () => navigate('/user')
        panel.append(element('p', 'Forbind GitHub for at gemme repository-koblinger.'), button)
        return panel
    }
    if (saved && repoPattern.test(saved.repo_full_name)) {
        const url = githubUrl(saved.repo_full_name)
        panel.append(externalLink(saved.repo_full_name, url))
        if (saved.issue_number) panel.append(externalLink('Issue / pull request #' + saved.issue_number, url + '/issues/' + saved.issue_number))
    }
    if (!loadedLinks) {
        panel.append(element('p', linksError || 'Henter tilknytninger…'))
        return panel
    }

    const form = element('form', undefined, 'github-link-form')
    const select = element('select')
    select.setAttribute('aria-label', 'Repository')
    select.append(new Option('Vælg repository', ''))
    for (const repo of repositories) select.append(new Option(repo.full_name, repo.full_name))
    if (saved && !repositories.some(repo => repo.full_name === saved.repo_full_name)) {
        select.append(new Option(saved.repo_full_name + ' (tidligere tilknyttet)', saved.repo_full_name))
    }
    select.value = saved?.repo_full_name || ''
    select.required = true
    form.append(element('label', 'Repository'), select)
    let issue
    if (type === 'task') {
        issue = element('input')
        issue.type = 'number'
        issue.min = '1'
        issue.max = '2147483647'
        issue.placeholder = 'Issue / PR-nummer (valgfrit)'
        issue.setAttribute('aria-label', 'Issue eller pull request-nummer')
        issue.value = saved?.issue_number || ''
        form.append(element('label', 'Issue / pull request'), issue)
    }
    const actions = element('div', undefined, 'github-profile-actions')
    const save = element('button', 'Gem tilknytning', 'github-primary')
    save.type = 'submit'
    save.disabled = !repositories.length
    actions.append(save)
    if (saved) {
        const remove = element('button', 'Fjern tilknytning')
        remove.type = 'button'
        remove.onclick = async () => {
            const request = generation
            remove.disabled = true
            const { error } = await supabase.from('github_links').delete().eq('user_id', user.id).eq('entity_type', type).eq('entity_id', id)
            if (request !== generation) return
            if (error) {
                remove.disabled = false
                return notify(error.message, 'error')
            }
            await loadLinks(request)
            notify('Tilknytning fjernet.')
        }
        actions.append(remove)
    }
    form.append(actions)
    form.onsubmit = async event => {
        event.preventDefault()
        if (!repositories.some(repo => repo.full_name === select.value)) return notify('Vælg et repository fra din GitHub-liste.', 'error')
        const request = generation
        save.disabled = true
        const { error } = await supabase.from('github_links').upsert({
            user_id: user.id,
            entity_type: type,
            entity_id: id,
            repo_full_name: select.value,
            issue_number: issue?.value ? Number(issue.value) : null
        })
        if (request !== generation) return
        if (error) {
            save.disabled = false
            return notify(error.message, 'error')
        }
        await loadLinks(request)
        notify('GitHub-tilknytning gemt.')
    }
    panel.append(element('p', 'Din personlige kobling. Ændrer ikke data på GitHub.'), form)
    return panel
}

export function updateGithubViews() { renderGithub() }
