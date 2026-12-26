import { initCollaboration, clearCollaboration, refreshNotifications, renderActivity, renderTaskCollaboration } from './collaboration.js'
import { initGithubApp, renderGithubApp, disconnectGithubApp, updateWorkspaceRepoMode, workspaceRepoConfig, attachWorkspaceRepository } from './github-app.js'
import { supabase } from './supabase.js'
import { initGithub, setGithubUser, githubLinkPanel, signInGithub, updateGithubViews } from './github.js'
import { initCalendar, renderCalendar, resetCalendar } from './calendar.js'
import { scopedData, linkInScope, scopeUrl, workspaceForDetail } from './workspace-scope.js'

let cachedTasks = []
let workspaceRoles = new Map()
let accountGeneration = 0
let cachedProjects = []
let cachedWorkspaces = []
let restoredUser = null
let currentUserId = null
let activeWorkspaceId = ''
let scopeReady = false
let greetingName = 'bruger'
let notificationUser = null
let invitationTimer = null
let invitationRequest = 0
let invitationCount = null
let lastProfileSync = ''

const appSection = document.getElementById('app-section')
const loginSection = document.getElementById('login-section')
const publicSite = document.getElementById('public-site')
const privacyPage = document.getElementById('privacy-page')
const registerSection = document.getElementById('register-section')
const showRegister = document.getElementById('show-register')
const showLogin = document.getElementById('show-login')
const registerButton = document.getElementById('register-button')
const loginButton = document.getElementById('login-button')
const logoutButton = document.getElementById('logout-button')
const email = document.getElementById('email')
const password = document.getElementById('password')
const addProjectButton = document.getElementById('add-project-button')
const projectList = document.getElementById('project-list')
const projectForm = document.getElementById('project-form')
const projectFormSection = document.getElementById('project-form-section')
let editingProjectId = null

function showPublicView(path = location.pathname) {
    const login = path === '/login'
    const register = path === '/register'
    const privacy = path === '/privacy'
    publicSite.hidden = login || register || privacy
    privacyPage.hidden = !privacy
    loginSection.style.display = login ? 'block' : 'none'
    registerSection.style.display = register ? 'block' : 'none'
    appSection.style.display = 'none'
    document.getElementById('window-bar').hidden = true
}

function openAuth(path) {
    history.pushState({}, '', path)
    showPublicView(path)
}

showRegister.addEventListener('click', event => { event.preventDefault(); openAuth('/register') })
showLogin.addEventListener('click', event => { event.preventDefault(); openAuth('/login') })
registerButton.addEventListener('click', signInGithub)
document.getElementById('github-login-button').addEventListener('click', signInGithub)

loginButton.addEventListener('click', async () => {
    loginButton.disabled = true
    const { error } = await supabase.auth.signInWithPassword({
        email: email.value,
        password: password.value
    })

    loginButton.disabled = false
    if (error) {
        showToast(error.message, 'error')
        return
    }

    history.replaceState({}, '', '/taskflow')
    await checkUserSession()
})

async function checkUserSession() {
    if (location.pathname === '/privacy') { showPublicView('/privacy'); return }
    const { data: { session } } = await supabase.auth.getSession()

    if (session) {
        const { data: { user }, error } = await supabase.auth.getUser()
        if (error || !user) {
            showToast('Kunne ikke bekræfte din session. Prøv at logge ind igen.', 'error')
            return
        }

        accountGeneration++
        publicSite.hidden = true
        privacyPage.hidden = true
        loginSection.style.display = 'none'
        registerSection.style.display = 'none'
        appSection.style.display = 'flex'
        document.getElementById('window-bar').hidden = false
        notificationUser = user.id
        activeWorkspaceId = new URLSearchParams(location.search).get('workspace') || ''
        updateDashboardGreeting({ username: 'bruger' })
        setGithubUser(user)
        await loadProjects()
        await loadWorkspaces()
        await loadTasks()
        startNotifications()
        const callbackResult = new URLSearchParams(location.search).get('github_app')
        if (callbackResult) {
            const messages = { connected: 'GitHub App forbundet!', cancelled: 'GitHub-forbindelsen blev annulleret.', wrong_account: 'Brug den GitHub-konto, som er knyttet til din TaskFlow-profil.', failed: 'GitHub App-forbindelsen mislykkedes. Kontrollér opsætningen.', expired: 'Forbindelsen udløb. Prøv igen.' }
            showToast(messages[callbackResult] || 'GitHub-forbindelsen kunne ikke gennemføres.', callbackResult === 'connected' ? 'success' : 'error')
            const url = new URL(location.href)
            url.searchParams.delete('github_app')
            history.replaceState({}, '', url.pathname + url.search)
        }
    } else {
        const path = location.pathname
        if (!['/taskflow','/login','/register','/privacy'].includes(path)) history.replaceState({}, '', '/login')
        showPublicView()
        setGithubUser(null)
    }
}

logoutButton.addEventListener('click', async () => {
    accountGeneration++
    await disconnectGithubApp()
    const { error } = await supabase.auth.signOut()

    if (error) {
        showToast(error.message, 'error')
        return
    }

    appSection.style.display = 'none'
    stopNotifications()
    clearUserData()
    setGithubUser(null)
    document.getElementById('window-bar').hidden = true
    email.value = ''
    password.value = ''
    history.replaceState({}, '', '/taskflow')
    renderPage()
    showPublicView('/taskflow')
})

addProjectButton.addEventListener('click', async () => {
    navigate('/taskflow')

    resetProjectForm()
    await loadWorkspaceOptions()

    projectFormSection.style.display = 'block'
    closeSidebar()
})

document.getElementById('cancel-project-button').addEventListener('click', () => {
    projectFormSection.style.display = 'none'
    resetProjectForm()
})

async function loadProjects() {
    const generation = accountGeneration
    const { data: projects, error } = await supabase
        .from('projects')
        .select('*')
        .order('created_at', { ascending: false })

    if (error) {
        showToast(error.message, 'error')
        return
    }

    if (generation !== accountGeneration) return
    cachedProjects = projects
    renderProjects()
    if (currentUserId) renderPage()
}

function renderProjects() {
    const projects = visibleData().projects
    projectList.innerHTML = ''
    document.getElementById('project-count').textContent = projects.length

    if (!projects.length) { const empty = document.createElement('li'); empty.className = 'tf2-empty'; empty.textContent = 'Ingen projekter endnu. Opret først et workspace.'; projectList.append(empty) }
    projects.forEach(project => {
        const projectItem = document.createElement('li')
        projectItem.className = 'project-card'
        projectItem.tabIndex = -1

        const title = document.createElement('h3')
        title.textContent = project.name
        title.classList.add('detail-link')
        title.tabIndex = 0
        title.onclick = () => navigate('/project/' + project.id)
        title.onkeydown = event => { if (event.key === 'Enter') title.click() }

        const description = document.createElement('p')
        description.textContent = project.description || 'Ingen beskrivelse'

        const actions = document.createElement('div')
        actions.className = 'task-actions'

        const editButton = document.createElement('button')
        editButton.className = 'edit-button'
        editButton.textContent = 'Rediger'
        editButton.addEventListener('click', () => editProject(project))

        const deleteButton = document.createElement('button')
        deleteButton.textContent = 'Slet'
        deleteButton.className = 'delete-task-button'
        deleteButton.addEventListener('click', () => deleteProject(project.id))

        if (canManageProject(project)) actions.append(editButton, deleteButton)
        const meta = document.createElement('span')
        meta.className = 'project-meta'
        meta.dataset.projectId = project.id
        const progress = document.createElement('progress')
        progress.max = 100
        progress.value = 0
        progress.className = 'tf2-project-progress'
        progress.dataset.projectProgress = project.id
        progress.setAttribute('aria-label','Færdige opgaver i ' + project.name)
        projectItem.append(title, description, meta, progress, actions)
        projectList.appendChild(projectItem)
    })
    renderExplorer()
    updateProjectInfo()
}

function explorerButton(item, type, nested = false) {
    const button = document.createElement('button')
    button.className = 'explorer-item' + (nested ? ' nested' : '')
    button.textContent = item.name
    button.title = item.name
    button.dataset.path = '/' + type + '/' + item.id
    button.onclick = () => type === 'workspace' ? selectWorkspace(item.id) : navigate(button.dataset.path)
    return button
}

function renderExplorer() {
    const tree = document.getElementById('explorer-workspaces')
    const loose = document.getElementById('explorer-projects')
    tree.replaceChildren()
    loose.replaceChildren()
    const scoped = visibleData()
    for (const workspace of scoped.workspaces) {
        tree.append(explorerButton(workspace, 'workspace'))
        for (const project of scoped.projects.filter(item => item.workspace_id === workspace.id)) {
            tree.append(explorerButton(project, 'project', true))
        }
    }
    for (const project of scoped.projects.filter(item => !scoped.workspaces.some(workspace => workspace.id === item.workspace_id))) {
        loose.append(explorerButton(project, 'project'))
    }
    for (const button of document.querySelectorAll('.explorer-item')) {
        button.classList.toggle('active', button.dataset.path === location.pathname || (location.pathname === '/taskflow' && button.dataset.path === '/workspace/' + activeWorkspaceId))
    }
}

function updateProjectInfo() {
    for (const row of document.querySelectorAll('[data-project-id]')) {
        const project = cachedProjects.find(item => item.id === row.dataset.projectId)
        if (!project) continue
        const tasks = cachedTasks.filter(task => task.project_id === project.id)
        const workspace = cachedWorkspaces.find(item => item.id === project.workspace_id)
        const done = tasks.filter(task => task.status === 'done').length
        row.textContent = (workspace?.name || 'Personligt projekt') + ' · ' + done + '/' + tasks.length + ' færdige · ' + (tasks.length ? Math.round(done / tasks.length * 100) : 0) + '%' + (project.due_date ? ' · ' + project.due_date : '')
    }
    for (const bar of document.querySelectorAll('[data-project-progress]')) {
        const tasks = cachedTasks.filter(task => task.project_id === bar.dataset.projectProgress)
        bar.value = tasks.length ? Math.round(tasks.filter(task => task.status === 'done').length / tasks.length * 100) : 0
    }
    for (const row of document.querySelectorAll('[data-workspace-id]')) {
        row.textContent = cachedProjects.filter(project => project.workspace_id === row.dataset.workspaceId).length + ' projekter'
    }
}

const routes = {
    '/taskflow': document.getElementById('dashboard'),
    '/workspace': document.getElementById('workspace-page'),
    '/github': document.getElementById('github-app-page'),
    '/activity': document.getElementById('activity-page'),
    '/notifications': document.getElementById('notifications-page'),
    '/projects': document.getElementById('projects-page'),
    '/tasks': document.getElementById('tasks-page'),
    '/calendar': document.getElementById('calendar-page'),
    '/members': document.getElementById('members-page'),
    '/invitations': document.getElementById('invitations-page'),
    '/user': document.getElementById('user-page')
}

function visibleData() {
    return scopedData(activeWorkspaceId, cachedWorkspaces, cachedProjects, cachedTasks)
}

function currentWorkspace() {
    return cachedWorkspaces.find(workspace => workspace.id === activeWorkspaceId)
}

function canManageWorkspace(id) {
    return ['owner','admin'].includes(workspaceRoles.get(id)) || (Boolean(currentUserId) && cachedWorkspaces.some(w => w.id === id && w.owner_id === currentUserId))
}
function canManageProject(project) {
    return project.workspace_id ? canManageWorkspace(project.workspace_id) : project.user_id === currentUserId
}


function updateWorkspaceControls() {
    const workspace = currentWorkspace()
    const select = document.getElementById('workspace-switch')
    select.replaceChildren(new Option('Base dashboard · Alle workspaces', ''))
    for (const item of cachedWorkspaces) select.add(new Option(item.name, item.id))
    select.value = activeWorkspaceId
    document.getElementById('base-dashboard-button').hidden = !workspace
    document.getElementById('workspace-dashboard').hidden = !workspace
    document.getElementById('workspace-dashboard-name').textContent = workspace?.name || ''
    document.getElementById('workspace-dashboard-description').textContent = workspace?.description || 'Overblik over dette workspace.'
    const scope = document.getElementById('dashboard-scope-text')
    scope.hidden = !workspace
    scope.textContent = workspace ? 'Workspace-dashboard' : ''
    document.getElementById('workspace-page-description').textContent = workspace
        ? 'Indstillinger og projekter i ' + workspace.name + '.'
        : 'Administrer dine arbejdsområder og projekter.'
    document.getElementById('repositories-scope-text').textContent = workspace
        ? 'Repositories tilknyttet ' + workspace.name + ' eller dets projekter og opgaver.'
        : 'Dine offentlige GitHub-repositories.'
    document.getElementById('add-workspace-button').hidden = Boolean(workspace)
    document.getElementById('repositories-page').hidden = Boolean(workspace)
    document.getElementById('github-dashboard').hidden = Boolean(workspace)
    document.getElementById('add-project-button').disabled = !!workspace && !canManageWorkspace(workspace.id)
    document.getElementById('page-new-project').disabled = !!workspace && !canManageWorkspace(workspace.id)
    document.getElementById('repo-link-workspace').hidden = true
    document.getElementById('workspace-navigation-label').textContent = workspace ? 'Workspace' : 'Oversigt'
    for (const link of document.querySelectorAll('[data-route]')) link.href = scopeUrl(link.dataset.route, activeWorkspaceId)
    updateDashboardGreeting({ username: greetingName })
}

function tabsKey() {
    return 'taskflow-tabs-' + currentUserId + (activeWorkspaceId ? '-workspace-' + activeWorkspaceId : '')
}

function restoreTabs() {
    openTabs = []
    if (!currentUserId) return
    try {
        const saved = JSON.parse(localStorage.getItem(tabsKey()) || 'null')
        if (saved && Array.isArray(saved.tabs)) openTabs = [...new Set(saved.tabs.map(path => path === '/' ? '/taskflow' : path).filter(validPath))]
    } catch {}
}

function syncWorkspaceFromUrl(force = false) {
    if (!scopeReady) return
    const requested = new URLSearchParams(location.search).get('workspace') || ''
    const next = cachedWorkspaces.some(workspace => workspace.id === requested) ? requested : ''
    if (requested && requested !== next) history.replaceState({}, '', location.pathname)
    if (activeWorkspaceId === next && !force) return
    const changed = activeWorkspaceId !== next
    activeWorkspaceId = next
    if (changed) {
        resetProjectForm()
        resetTaskForm()
        resetWorkspaceForm()
        projectFormSection.style.display = 'none'
        taskFormSection.style.display = 'none'
        workspaceFormSection.style.display = 'none'
        document.getElementById('workspace-details').hidden = true
        workspaceList.style.display = ''
        document.getElementById('task-search').value = ''
        document.getElementById('filter-status').value = 'all'
        document.getElementById('filter-priority').value = 'all'
        document.getElementById('repository-search').value = ''
        document.getElementById('team-workspace').replaceChildren()
        document.getElementById('member-list').replaceChildren()
        document.getElementById('member-count').textContent = ''
        document.getElementById('invite-email').value = ''
        document.querySelector('#invite-form button').disabled = true
    }
    restoreTabs()
    renderProjects()
    renderWorkspaces()
    updateWorkspaceControls()
    updateGithubViews()
}

function selectWorkspace(id) {
    if (id && !cachedWorkspaces.some(workspace => workspace.id === id)) return
    navigate('/taskflow', id)
}

function renderPage() {
    syncWorkspaceFromUrl()
    let requested = location.pathname
    if (['/repositories','/editor'].includes(requested)) {
        history.replaceState({}, '', scopeUrl('/github', activeWorkspaceId))
        requested = '/github'
    }
    const path = Object.hasOwn(routes, requested) ? requested : '/taskflow'
    const detail = /^\/(workspace|project|task)\/[^/]+$/.test(requested)
    const empty = requested === '/empty'
    if (!empty && !openTabs.includes(detail ? requested : path)) openTabs.push(detail ? requested : path)
    activeTab = empty ? '' : detail ? requested : path
    drawNavigation()

    Object.values(routes).forEach(page => {
        page.style.display = 'none'
    })

    document.getElementById('detail-page').hidden = !detail
    document.getElementById('empty-page').hidden = !empty
    if (detail) renderDetail(requested)
    else if (!empty) routes[path].style.display = 'block'
    const projects = document.getElementById('mine-projekter')
    const filters = document.getElementById('task-filters')
    const board = document.querySelector('.board-section')
    if (path === '/projects') document.getElementById('projects-view').append(projects)
    else document.getElementById('project-home').after(projects)
    if (path === '/tasks') document.getElementById('tasks-view').append(filters, board)
    else document.getElementById('task-home').after(filters, board)
    filters.hidden = path !== '/tasks'
    board.hidden = path !== '/tasks'
    if (currentUserId) renderTasks()
    if (currentUserId && path === '/members') refreshTeam()
    if (currentUserId && path === '/invitations') refreshInvitations()
    if (currentUserId && path === '/notifications') refreshNotifications(false)
    if (currentUserId && path === '/activity') renderActivity()
    if (currentUserId) renderDashboardTasks()
    renderExplorer()
    updateWorkspaceControls()
    renderGithubApp(detail || empty ? '' : path)

    document.querySelectorAll('[data-route]').forEach(link => {
        const sectionPath = detail ? ({ workspace: '/workspace', project: '/projects', task: '/tasks' }[requested.split('/')[1]]) : path
        link.classList.toggle('active', link.dataset.route === sectionPath && !empty)
    })
}

document.querySelectorAll('[data-route]').forEach(link => {
    link.addEventListener('click', event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button > 0) return
        event.preventDefault()
        navigate(link.dataset.route)
    })
})

window.addEventListener('popstate', () => {
    if (!currentUserId) showPublicView()
    else if (['/privacy','/login','/register'].includes(location.pathname)) location.reload()
    else renderPage()
})

async function syncGithubName(profile) {
    if (!profile || !notificationUser || profile.userId !== notificationUser) return
    updateDashboardGreeting({ username: profile.name || profile.username })
    if (!profile.username) return
    const signature = [profile.userId, profile.username, profile.name].join('|')
    if (signature === lastProfileSync) return
    lastProfileSync = signature
    const { error } = await supabase.from('profiles').upsert({
        id: profile.userId,
        username: profile.username,
        full_name: profile.name || profile.username
    })
    if (notificationUser !== profile.userId) return
    document.getElementById('profile-sync-status').textContent = error
        ? 'GitHub-profilen vises, men navnet kunne ikke opdateres i medlemslisten.'
        : 'Navn og brugernavn er opdateret fra GitHub.'
}

const workspaceForm = document.getElementById('workspace-form')
const workspaceFormSection = document.getElementById('workspace-form-section')
const workspaceList = document.getElementById('workspace-list')
let editingWorkspaceId = null

document.getElementById('add-workspace-button').addEventListener('click', () => {
    resetWorkspaceForm()
    workspaceFormSection.style.display = 'block'
})

document.getElementById('cancel-workspace-button').addEventListener('click', () => {
    workspaceFormSection.style.display = 'none'
    resetWorkspaceForm()
})

workspaceForm.addEventListener('submit', async event => {
    event.preventDefault()
    const submit = document.getElementById("save-workspace-button")
    if (submit.disabled) return
    submit.disabled = true
    try {

    const name = document.getElementById('workspace-name').value.trim()
    const description = document.getElementById('workspace-description').value.trim()

    if (!name) return

    const { data: { user }, error: userError } = await supabase.auth.getUser()

    if (userError || !user) return

    const workspaceData = {
        owner_id: user.id,
        name,
        description
    }

    const isEditing = Boolean(editingWorkspaceId)
    let repoConfig = null
    try { if (!isEditing) repoConfig = await workspaceRepoConfig() }
    catch (error) { showToast(error.message, 'error'); return }

    const { data: newWorkspace, error } = isEditing
        ? await supabase.from('workspaces')
            .update({ name, description })
            .eq('id', editingWorkspaceId).select('id').single()
        : await supabase.from('workspaces')
            .insert(workspaceData).select('id').single()

    if (error) {
        showToast(error.message, 'error')
        return
    }

    resetWorkspaceForm()
    workspaceFormSection.style.display = 'none'

    await loadWorkspaces()

    showToast(isEditing ? 'Workspace opdateret!' : 'Workspace oprettet!')
    if (!isEditing && repoConfig && newWorkspace?.id) {
        try {
            await attachWorkspaceRepository(newWorkspace.id, repoConfig)
            showToast('GitHub-repository tilknyttet!')
        } catch (error) {
            showToast('Workspacet er gemt. ' + error.message, 'error')
        }
        navigate('/github', newWorkspace.id)
    }
    } catch (error) { showToast(error.message, "error") } finally { submit.disabled = false }
})

async function loadWorkspaces() {
    const generation = accountGeneration
    const { data: workspaces, error } = await supabase
        .from('workspaces')
        .select('*')
        .order('created_at', { ascending: false })

    if (error) {
        showToast(error.message, 'error')
        return
    }

    if (generation !== accountGeneration) return
    cachedWorkspaces = workspaces
    const roles = await supabase.rpc('tf20_my_roles')
    if (generation !== accountGeneration) return
    workspaceRoles = new Map((roles.data || []).map(item => [item.workspace_id,item.role]))
    renderWorkspaces()
    updateWorkspaceControls()
    if (currentUserId) renderPage()
}

function renderWorkspaces() {
    const workspaces = visibleData().workspaces
    workspaceList.innerHTML = ''

    if (!workspaces.length) { const empty = document.createElement('p'); empty.className = 'tf2-empty'; empty.textContent = 'Du har ingen workspaces endnu. Opret et nyt workspace for at komme i gang.'; workspaceList.append(empty) }
    workspaces.forEach(workspace => {
        const card = document.createElement('article')
        card.className = 'workspace-card'

        const title = document.createElement('h3')
        title.textContent = workspace.name

        const description = document.createElement('p')
        description.textContent = workspace.description || 'Ingen beskrivelse'

        const openButton = document.createElement('button')
        openButton.className = 'open-button'
        openButton.textContent = activeWorkspaceId === workspace.id ? 'Detaljer og GitHub' : 'Åbn workspace'
        openButton.addEventListener('click', () => activeWorkspaceId === workspace.id ? navigate('/workspace/' + workspace.id) : selectWorkspace(workspace.id))

        const actions = document.createElement('div')
        actions.className = 'task-actions'

        const editButton = document.createElement('button')
        editButton.className = 'edit-button'
        editButton.textContent = 'Rediger'
        editButton.addEventListener('click', () => editWorkspace(workspace))

        const deleteButton = document.createElement('button')
        deleteButton.textContent = 'Slet'
        deleteButton.className = 'delete-task-button'
        deleteButton.addEventListener('click', () => deleteWorkspace(workspace.id))

        if (workspace.owner_id === currentUserId || workspaceRoles.get(workspace.id) === 'owner') actions.append(editButton, deleteButton)
        const meta = document.createElement('span')
        meta.className = 'project-meta'
        meta.dataset.workspaceId = workspace.id
        card.append(title, description, meta, openButton, actions)
        workspaceList.appendChild(card)
    })
    renderExplorer()
    updateProjectInfo()
}

document.getElementById('close-workspace-button').addEventListener('click', () => {
    document.getElementById('workspace-details').hidden = true
    workspaceList.style.display = ''
})

function resetWorkspaceForm() {
    editingWorkspaceId = null
    workspaceForm.reset()
    document.getElementById('workspace-github-options').hidden = false
    updateWorkspaceRepoMode()

    document.getElementById('workspace-form-title').textContent =
        'Opret workspace'
    document.getElementById('save-workspace-button').textContent =
        'Opret workspace'
}

function editWorkspace(workspace) {
    editingWorkspaceId = workspace.id
    document.getElementById('workspace-github-options').hidden = true

    document.getElementById('workspace-name').value = workspace.name
    document.getElementById('workspace-description').value =
        workspace.description || ''
    document.getElementById('workspace-form-title').textContent =
        'Rediger workspace'
    document.getElementById('save-workspace-button').textContent =
        'Gem ændringer'

    workspaceFormSection.style.display = 'block'
    workspaceFormSection.scrollIntoView({ behavior: 'smooth' })
}

async function deleteWorkspace(workspaceId) {
    const { count, error } = await supabase
        .from('projects')
        .select('id', { count: 'exact', head: true })
        .eq('workspace_id', workspaceId)

    if (error) {
        showToast(error.message, 'error')
        return
    }

    if (count > 0) {
        showToast('Flyt eller slet workspace-projekterne først.', 'warning')
        return
    }

    if (!(await showConfirm(
        'Handlingen kan ikke fortrydes.',
        'Slet workspace?'
    ))) return

    const { error: deleteError } = await supabase
        .from('workspaces')
        .delete()
        .eq('id', workspaceId).select('id').single()

    if (deleteError) {
        showToast(deleteError.message, 'error')
        return
    }

    resetWorkspaceForm()
    workspaceFormSection.style.display = 'none'
    document.getElementById('workspace-details').hidden = true
    workspaceList.style.display = ''

    await loadWorkspaces()

    showToast('Workspace slettet!')
}

async function loadWorkspaceOptions() {
    const select = document.getElementById('project-workspace')
    select.replaceChildren(new Option('Vælg workspace', ''))
    for (const workspace of visibleData().workspaces.filter(w => canManageWorkspace(w.id))) select.add(new Option(workspace.name, workspace.id))
    if (activeWorkspaceId) select.value = activeWorkspaceId
}

projectForm.addEventListener('submit', async event => {
    event.preventDefault()
    const submit = document.getElementById("save-project-button")
    if (submit.disabled) return
    submit.disabled = true
    try {

    const { data: { user }, error: userError } = await supabase.auth.getUser()

    if (userError || !user) return

    const projectData = {
        user_id: user.id,
        name: document.getElementById('project-name').value.trim(),
        description: document.getElementById('project-description').value.trim(),
        due_date: document.getElementById('project-due-date').value || null,
        workspace_id: document.getElementById('project-workspace').value || null
    }
    const isEditing = Boolean(editingProjectId)

    if (!projectData.name || (!projectData.workspace_id && !isEditing)) return showToast('Vælg et workspace og angiv et navn.', 'warning')
    if (projectData.workspace_id && !canManageWorkspace(projectData.workspace_id)) return showToast('Du skal være ejer eller administrator af workspacet.', 'warning')

    const { error } = editingProjectId
        ? await supabase.from('projects').update({ name: projectData.name, description: projectData.description, due_date: projectData.due_date }).eq('id', editingProjectId).select('id').single()
        : await supabase.from('projects').insert(projectData)

    if (error) {
        showToast(error.message, 'error')
        return
    }

    resetProjectForm()
    projectFormSection.style.display = 'none'

    await loadProjects()
    showToast(isEditing ? 'Projekt opdateret!' : 'Projekt oprettet!')
    } catch (error) { showToast(error.message, "error") } finally { submit.disabled = false }
})

const taskForm = document.getElementById('task-form')
const taskFormSection = document.getElementById('task-form-section')

document.getElementById('add-task-button').addEventListener('click', async () => {
    navigate('/taskflow')

    resetTaskForm()
    await loadProjectOptions()

    taskFormSection.style.display = 'block'
    closeSidebar()
})

document.getElementById('cancel-task-button').addEventListener('click', () => {
    taskFormSection.style.display = 'none'
    resetTaskForm()
})

async function loadProjectOptions() {
    const select = document.getElementById('task-project')
    select.replaceChildren(new Option('Vælg projekt', ''))
    const projects = visibleData().projects
    for (const project of projects) select.add(new Option(project.name, project.id))
    if (projects.length === 1) select.value = projects[0].id
}

let editingTaskId = null

taskForm.addEventListener('submit', async event => {
    event.preventDefault()
    const submit = document.getElementById("save-task-button")
    if (submit.disabled) return
    submit.disabled = true
    try {

    const { data: { user }, error: userError } = await supabase.auth.getUser()

    if (userError || !user) return

    const taskData = {
        user_id: user.id,
        project_id: document.getElementById('task-project').value,
        title: document.getElementById('task-title').value.trim(),
        description: document.getElementById('task-description').value.trim(),
        priority: document.getElementById('task-priority').value,
        due_date: document.getElementById('task-due-date').value || null,
        status: document.getElementById('task-status').value
    }

    if (!taskData.title || !taskData.project_id) return
    if (!visibleData().projects.some(project => project.id === taskData.project_id)) return showToast('Vælg et projekt i dette workspace.', 'warning')

    const { error } = editingTaskId
        ? await supabase.from('tasks').update({ title: taskData.title, description: taskData.description, priority: taskData.priority, due_date: taskData.due_date, status: taskData.status }).eq('id', editingTaskId).select('id').single()
        : await supabase.from('tasks').insert(taskData)

    if (error) {
        showToast(error.message, 'error')
        return
    }

    resetTaskForm()
    taskFormSection.style.display = 'none'

    await loadTasks()
    showToast('Opgaven er gemt!')
    } catch (error) { showToast(error.message, "error") } finally { submit.disabled = false }
})

function resetTaskForm() {
    editingTaskId = null
    taskForm.reset()
    document.getElementById('task-project').disabled = false

    document.getElementById('save-task-button').textContent = 'Gem opgave'
}

async function loadTasks() {
    const generation = accountGeneration
    const { data: tasks, error } = await supabase
        .from('tasks')
        .select('*')
        .order('created_at', { ascending: false })

    if (error) {
        showToast(error.message, 'error')
        return
    }

    const { data: { user } } = await supabase.auth.getUser()
    if (generation !== accountGeneration) return
    currentUserId = user?.id || null
    cachedTasks = tasks
    if (currentUserId && restoredUser !== currentUserId) {
        restoredUser = currentUserId
        scopeReady = true
        syncWorkspaceFromUrl(true)
    } else syncWorkspaceFromUrl()
    openTabs = openTabs.filter(validPath)
    updateGithubViews()
    if (['/repositories','/editor'].includes(location.pathname)) history.replaceState({}, '', scopeUrl('/github',activeWorkspaceId))
    if (!validPath(location.pathname) && location.pathname !== '/empty') history.replaceState({}, '', scopeUrl('/taskflow', activeWorkspaceId))
    renderPage()
}

function renderTasks() {
    const tasks = visibleData().tasks
    const projectDeadlines = visibleData().projects.filter(project => project.due_date).map(project => {
        const children = tasks.filter(task => task.project_id === project.id)
        return {id:project.id,title:project.name,kind:'project',project_id:project.id,due_date:project.due_date,status:children.length && children.every(task=>task.status==='done')?'done':'todo'}
    })
    renderCalendar([...tasks,...projectDeadlines])
    updateProjectInfo()

    const columns = {
        todo: document.getElementById('task-list'),
        in_progress: document.getElementById('in-progress-task-list'),
        done: document.getElementById('completed-task-list')
    }

    Object.values(columns).forEach(column => {
        column.innerHTML = ''
    })

    document.getElementById('task-count').textContent = tasks.length

    document.getElementById('completed-count').textContent =
        tasks.filter(task => task.status === 'done').length

    const search = document.getElementById('task-search').value.toLowerCase().trim()
    const statusFilter = document.getElementById('filter-status').value
    const priorityFilter = document.getElementById('filter-priority').value

    const filteredTasks = tasks.filter(task => {
        const matchesSearch =
            task.title.toLowerCase().includes(search) ||
            (task.description || '').toLowerCase().includes(search)

        const matchesStatus =
            statusFilter === 'all' || task.status === statusFilter

        const matchesPriority =
            priorityFilter === 'all' || task.priority === priorityFilter

        return matchesSearch && matchesStatus && matchesPriority && (location.pathname !== '/tasks' || !document.getElementById('assigned-only').checked || task.assignee_id === currentUserId)
    })

    const completedTasks = tasks.filter(task => task.status === 'done').length
    const completionRate = tasks.length > 0
        ? Math.round((completedTasks / tasks.length) * 100)
        : 0

    document.getElementById('completion-rate').textContent =
        `${completionRate}%`

    document.getElementById('completion-bar').style.width =
        `${completionRate}%`

    filteredTasks.forEach(task => {
        const card = document.createElement('li')
        card.className = 'task-card'
        card.draggable = true

        card.addEventListener('dragstart', event => {
            event.dataTransfer.setData('text/plain', task.id)
            event.dataTransfer.effectAllowed = 'move'
            card.classList.add('dragging')
        })

        card.addEventListener('dragend', () => {
            card.classList.remove('dragging')
        })

        const title = document.createElement('h4')
        title.textContent = task.title
        title.tabIndex = 0
        title.classList.add('detail-link')
        title.onclick = () => navigate('/task/' + task.id)
        title.onkeydown = event => { if (event.key === 'Enter') title.click() }

        const description = document.createElement('p')
        description.textContent = task.description || ''

        const priority = document.createElement('span')
        priority.className = `task-priority priority-${task.priority}`

        const priorities = {
            low: 'Lav',
            medium: 'Mellem',
            high: 'Høj'
        }

        priority.textContent = priorities[task.priority] || 'Ukendt'

        const deadline = document.createElement('p')
        deadline.className = 'task-deadline'
        deadline.textContent = task.due_date
            ? `Deadline: ${task.due_date}`
            : 'Ingen deadline'

        card.append(title, description, priority, deadline)

        const actions = document.createElement('div')
        actions.className = 'task-actions'

        const editButton = document.createElement('button')
        editButton.className = 'edit-button'
        editButton.textContent = 'Rediger'
        editButton.addEventListener('click', () => editTask(task))

        const deleteButton = document.createElement('button')
        deleteButton.textContent = 'Slet'
        deleteButton.className = 'delete-task-button'
        deleteButton.addEventListener('click', () => deleteTask(task.id))

        const status = document.createElement('select')
        status.setAttribute('aria-label', 'Status for ' + task.title)
        for (const [label,value] of [['To do','todo'],['I gang','in_progress'],['Færdig','done']]) status.add(new Option(label,value))
        status.value = task.status
        status.onchange = () => moveTask(task.id,status.value)
        actions.append(status)
        const assign = document.createElement('button')
        assign.textContent = task.assignee_id === currentUserId ? 'Tildelt dig' : task.assignee_id ? 'Tildelt medlem' : 'Tildel'
        assign.addEventListener('click', () => assignTask(task))
        actions.append(editButton, deleteButton, assign)
        card.appendChild(actions)

        if (columns[task.status]) {
            columns[task.status].appendChild(card)
        }
    })
    for (const [status, id] of Object.entries({ todo: 'todo-count', in_progress: 'progress-count', done: 'done-count' })) {
        document.getElementById(id).textContent = columns[status].children.length
    }
}

const dropColumns = {
    'mine-opgaver': 'todo',
    'opgaver-i-gang': 'in_progress',
    'afsluttede-opgaver': 'done'
}

Object.entries(dropColumns).forEach(([id, status]) => {
    const column = document.getElementById(id)

    column.addEventListener('dragover', event => {
        event.preventDefault()
        column.classList.add('drag-over')
    })

    column.addEventListener('dragleave', event => {
        if (!column.contains(event.relatedTarget)) {
            column.classList.remove('drag-over')
        }
    })

    column.addEventListener('drop', async event => {
        event.preventDefault()

        column.classList.remove('drag-over')

        const taskId = event.dataTransfer.getData('text/plain')

        if (!taskId) return

        const task = visibleData().tasks.find(item => item.id === taskId)

        if (!task || task.status === status) return

        await moveTask(taskId,status)
    })
})

const taskMoves = new Set()
async function moveTask(taskId,status) {
    const task = visibleData().tasks.find(item => item.id === taskId)
    if (!task || task.status === status || !['todo','in_progress','done'].includes(status) || taskMoves.has(taskId)) return
    const old = task.status
    taskMoves.add(taskId)
    task.status = status
    renderTasks()
    try {
        const {error} = await supabase.from('tasks').update({status}).eq('id',taskId).select('id').single()
        if (error) throw Error(error.message)
        renderDashboardTasks()
    } catch (error) {
        task.status = old
        renderTasks()
        showToast(error.message,'error')
    } finally { taskMoves.delete(taskId) }
}
function renderDashboardTasks() {
    const target = document.getElementById('dashboard-assigned-list')
    const tasks = visibleData().tasks.filter(task => task.assignee_id === currentUserId && task.status !== 'done')
        .sort((a,b) => (a.due_date || '9999-12-31').localeCompare(b.due_date || '9999-12-31')).slice(0,5)
    target.replaceChildren()
    if (!tasks.length) {
        const p = document.createElement('p'); p.className = 'tf2-empty'; p.textContent = 'Du har ingen åbne opgaver tildelt dig i denne visning.'; target.append(p)
    }
    for (const task of tasks) {
        const row = document.createElement('button'); row.type = 'button'; row.className = 'tf2-dashboard-task'
        const title = document.createElement('span'); title.textContent = task.title
        const date = document.createElement('small'); date.textContent = task.due_date || 'Ingen deadline'
        row.append(title,date); row.onclick = () => navigate('/task/' + task.id); target.append(row)
    }
}

document.getElementById('task-search')
    .addEventListener('input', renderTasks)

document.getElementById('filter-status')
    .addEventListener('change', renderTasks)

document.getElementById('filter-priority')
    .addEventListener('change', renderTasks)

async function deleteTask(taskId) {
    if (!(await showConfirm(
        'Handlingen kan ikke fortrydes.',
        'Slet opgave?'
    ))) return

    const { error } = await supabase
        .from('tasks')
        .delete()
        .eq('id', taskId).select('id').single()

    if (error) {
        showToast(error.message, 'error')
        return
    }

    await loadTasks()
    showToast('Opgaven slettet!')
}

async function editTask(task) {
    navigate('/taskflow')
    await loadProjectOptions()

    editingTaskId = task.id

    document.getElementById('task-title').value = task.title
    document.getElementById('task-description').value = task.description || ''
    document.getElementById('task-project').value = task.project_id
    document.getElementById('task-project').disabled = true
    document.getElementById('task-priority').value = task.priority
    document.getElementById('task-due-date').value = task.due_date || ''
    document.getElementById('task-status').value = task.status

    document.getElementById('save-task-button').textContent = 'Gem ændringer'

    taskFormSection.style.display = 'block'
    taskFormSection.scrollIntoView({ behavior: 'smooth' })
}

async function editProject(project) {
    navigate('/taskflow')
    await loadWorkspaceOptions()

    editingProjectId = project.id

    document.getElementById('project-name').value = project.name
    document.getElementById('project-description').value = project.description || ''
    document.getElementById('project-workspace').value = project.workspace_id || ''
    document.getElementById('project-workspace').disabled = true
    document.getElementById('project-due-date').value = project.due_date || ''

    document.getElementById('save-project-button').textContent = 'Gem ændringer'

    projectFormSection.style.display = 'block'
    projectFormSection.scrollIntoView({ behavior: 'smooth' })
}

function resetProjectForm() {
    editingProjectId = null
    projectForm.reset()
    document.getElementById('project-workspace').disabled = false

    document.getElementById('save-project-button').textContent = 'Gem projekt'
}

async function deleteProject(projectId) {
    const { count, error: taskError } = await supabase
        .from('tasks')
        .select('id', { count: 'exact', head: true })
        .eq('project_id', projectId)

    if (taskError) {
        showToast(taskError.message, 'error')
        return
    }

    if (count > 0) {
        showToast('Du skal først slette eller flytte projektets opgaver.', 'warning')
        return
    }

    if (!(await showConfirm(
        'Handlingen kan ikke fortrydes.',
        'Slet projekt?'
    ))) return

    const { error } = await supabase
        .from('projects')
        .delete()
        .eq('id', projectId).select('id').single()

    if (error) {
        showToast(error.message, 'error')
        return
    }

    await loadProjects()
    await loadTasks()
    showToast('Projekt slettet!')
}

async function openWorkspace(workspace) {
    const { data: projects, error } = await supabase
        .from('projects')
        .select('*')
        .eq('workspace_id', workspace.id)
        .order('created_at', { ascending: false })

    if (error) {
        showToast(error.message, 'error')
        return
    }

    document.getElementById('active-workspace-name').textContent = workspace.name
    document.getElementById('active-workspace-description').textContent =
        workspace.description || 'Ingen beskrivelse'

    const list = document.getElementById('workspace-project-list')
    list.innerHTML = ''

    if (projects.length === 0) {
        list.textContent = 'Dette workspace har ingen projekter endnu.'
    } else {
        projects.forEach(project => {
            const card = document.createElement('article')
            card.className = 'project-card'

            const title = document.createElement('h3')
            title.textContent = project.name

            const description = document.createElement('p')
            description.textContent = project.description || 'Ingen beskrivelse'

            card.append(title, description)
            list.appendChild(card)
        })
    }

    document.getElementById('workspace-details').hidden = false
    workspaceList.style.display = 'none'
}

function updateDashboardGreeting(profile) {
    const hour = new Date().getHours()

    let greeting = 'Godnat'

    if (hour >= 5 && hour < 10) {
        greeting = 'Godmorgen'
    } else if (hour >= 10 && hour < 18) {
        greeting = 'Goddag'
    } else if (hour >= 18 && hour < 24) {
        greeting = 'Godaften'
    }

    greetingName = profile?.username || 'bruger'

    document.getElementById('dashboard-greeting').textContent =
        currentWorkspace()?.name || `${greeting}, ${greetingName}`

    document.getElementById('dashboard-date').textContent =
        new Date().toLocaleDateString('da-DK', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric'
        })
}

function clearUserData() {
    document.getElementById('explorer-projects').innerHTML = ''
    cachedTasks = []
    currentUserId = null
    activeWorkspaceId = ''
    scopeReady = false
    greetingName = 'bruger'
    restoredUser = null
    cachedProjects = []
    cachedWorkspaces = []
    workspaceRoles.clear()
    clearCollaboration()
    openTabs = []
    document.getElementById('detail-page').replaceChildren()
    document.getElementById('explorer-workspaces').replaceChildren()
    for (const id of ['member-list', 'invitation-list', 'calendar-list', 'team-workspace']) document.getElementById(id).replaceChildren()

    const lists = [
        'project-list',
        'task-list',
        'in-progress-task-list',
        'completed-task-list',
        'workspace-list',
        'workspace-project-list'
    ]

    lists.forEach(id => {
        document.getElementById(id).replaceChildren()
    })

    const counters = [
        'project-count',
        'task-count',
        'completed-count'
    ]

    counters.forEach(id => {
        document.getElementById(id).textContent = '0'
    })

    document.getElementById('completion-rate').textContent = '0%'
    document.getElementById('completion-bar').style.width = '0%'
    lastProfileSync = ''
    resetCalendar()
    updateWorkspaceControls()
    document.getElementById('dashboard-greeting').textContent = 'Velkommen'
    document.getElementById('dashboard-date').textContent = ''

    resetProjectForm()
    resetTaskForm()

    resetWorkspaceForm()

    projectFormSection.style.display = 'none'
    taskFormSection.style.display = 'none'
    workspaceFormSection.style.display = 'none'

    document.getElementById('workspace-details').hidden = true
    document.getElementById('workspace-list').style.display = ''

    document.getElementById('active-workspace-name').textContent = ''
    document.getElementById('active-workspace-description').textContent = ''

    document.getElementById('project-workspace').replaceChildren()
    document.getElementById('task-project').replaceChildren()

    document.getElementById('task-search').value = ''
    document.getElementById('filter-status').value = 'all'
    document.getElementById('filter-priority').value = 'all'
}

function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container')
    const toast = document.createElement('div')

    toast.className = `toast toast-${type}`

    const content = document.createElement('div')
    const title = document.createElement('strong')
    const description = document.createElement('p')
    const closeButton = document.createElement('button')

    const titles = {
        success: 'Gennemført',
        error: 'Der opstod en fejl',
        warning: 'Bemærk',
        info: 'Information'
    }

    title.textContent = titles[type] || 'TaskFlow'
    description.textContent = message

    closeButton.textContent = '×'
    closeButton.setAttribute('aria-label', 'Luk notifikation')
    closeButton.addEventListener('click', () => toast.remove())

    content.append(title, description)
    toast.append(content, closeButton)
    container.appendChild(toast)

    window.setTimeout(() => toast.remove(), 5000)
}

function showConfirm(message, title = 'Bekræft handling') {
    const dialog = document.getElementById('confirm-dialog')

    if (dialog.open) return Promise.resolve(false)

    document.getElementById('confirm-title').textContent = title
    document.getElementById('confirm-message').textContent = message
    dialog.returnValue = 'cancel'

    return new Promise(resolve => {
        dialog.addEventListener('close', () => {
            resolve(dialog.returnValue === 'confirm')
        }, { once: true })

        dialog.showModal()
    })
}
function stopNotifications() {
    clearInterval(invitationTimer)
    invitationTimer = null
    notificationUser = null
    invitationCount = null
    invitationRequest++
    updateInvitationCount(0)
    document.getElementById('invitation-list').replaceChildren()
}

function startNotifications() {
    clearInterval(invitationTimer)
    if (!notificationUser) return
    refreshInvitations()
    refreshNotifications(true)
    invitationTimer = setInterval(() => {
        if (document.visibilityState === 'visible') { refreshInvitations(true); refreshNotifications(true) }
    }, 20000)
}

function updateInvitationCount(count) {
    const badge = document.getElementById('invitation-badge')
    badge.textContent = String(count)
    badge.hidden = count === 0
    badge.title = count + ' afventende invitationer på din konto'
    document.getElementById('invitation-count').textContent = count + ' invitationer'
    document.getElementById('dashboard-invitations').textContent = count ? count + ' afventende invitationer' : 'Ingen afventende invitationer'
}

async function refreshInvitations(silent = false) {
    const userId = notificationUser
    if (!userId) return
    const request = ++invitationRequest
    const result = await supabase.rpc('tf_invitations')
    if (notificationUser !== userId || request !== invitationRequest) return
    if (result.error) {
        if (!silent) showToast(result.error.message, 'error')
        return
    }
    const invitations = result.data || []
    if (silent && invitationCount === invitations.length && document.getElementById('invitation-list').dataset.ids === invitations.map(invite => invite.id).sort().join(',')) return
    if (invitationCount !== null && invitations.length > invitationCount) {
        showToast('Du har modtaget en ny workspace-invitation.', 'info')
    }
    invitationCount = invitations.length
    updateInvitationCount(invitationCount)
    const list = document.getElementById('invitation-list')
    list.replaceChildren()
    list.dataset.ids = invitations.map(invite => invite.id).sort().join(',')
    if (!invitations.length) {
        const empty = document.createElement('p')
        empty.className = 'empty-copy'
        empty.textContent = 'Du har ingen afventende invitationer.'
        list.append(empty)
    }
    for (const invite of invitations) {
        const row = document.createElement('article')
        row.className = 'invitation-row'
        const info = document.createElement('div')
        const title = document.createElement('strong')
        title.textContent = invite.workspace_name
        const text = document.createElement('p')
        text.textContent = 'Du er inviteret til dette workspace.'
        info.append(title, text)
        const actions = document.createElement('div')
        actions.className = 'invitation-actions'
        for (const accept of [true, false]) {
            const button = document.createElement('button')
            button.textContent = accept ? 'Accepter' : 'Afvis'
            if (accept) button.className = 'primary-button'
            button.onclick = async () => {
                for (const action of actions.querySelectorAll('button')) action.disabled = true
                const { error } = await supabase.rpc('tf_answer', { invitation: invite.id, accept })
                if (error) {
                    for (const action of actions.querySelectorAll('button')) action.disabled = false
                    return showToast(error.message, 'error')
                }
                if (notificationUser !== userId) return
                await refreshInvitations()
                if (accept) {
                    await loadWorkspaces()
                    await loadProjects()
                    await loadTasks()
                }
                showToast(accept ? 'Invitation accepteret' : 'Invitation afvist')
            }
            actions.append(button)
        }
        row.append(info, actions)
        list.append(row)
    }
}

async function refreshTeam() {
    const userId = notificationUser
    const scopeId = activeWorkspaceId
    if (!userId) return
    const { data, error } = await supabase.from('workspaces').select('id,name')
    if (notificationUser !== userId || activeWorkspaceId !== scopeId) return
    if (error) return showToast(error.message, 'error')
    const select = document.getElementById('team-workspace')
    const previous = select.value
    const allowed = data.filter(workspace => !scopeId || workspace.id === scopeId)
    select.replaceChildren()
    for (const workspace of allowed) select.add(new Option(workspace.name, workspace.id))
    if (allowed.some(w => w.id === previous)) select.value = previous
    const submit = document.querySelector('#invite-form button')
    submit.disabled = !allowed.length || !canManageWorkspace(select.value)
    await loadMembers()
}

async function loadMembers() {
    const list = document.getElementById('member-list')
    const workspace = document.getElementById('team-workspace').value
    const userId = notificationUser
    document.querySelector('#invite-form button').disabled = !canManageWorkspace(workspace)
    list.replaceChildren()
    document.getElementById('member-count').textContent = ''
    if (!workspace) {
        list.textContent = 'Vælg eller opret et workspace først.'
        return
    }
    const { data, error } = await supabase.rpc('tf_members', { workspace })
    if (notificationUser !== userId || document.getElementById('team-workspace').value !== workspace) return
    if (error) return showToast(error.message, 'error')
    document.getElementById('member-count').textContent = data.length + ' medlemmer'
    for (const member of data) {
        const row = document.createElement('article')
        row.className = 'member-row'
        const avatar = document.createElement('span')
        avatar.className = 'member-avatar'
        avatar.textContent = (member.name || 'M').slice(0, 2).toUpperCase()
        const name = document.createElement('strong')
        name.textContent = member.name
        const role = document.createElement('span')
        role.className = 'member-role'
        role.textContent = { owner: 'Ejer', admin: 'Administrator', member: 'Medlem' }[member.role] || member.role
        row.append(avatar, name, role)
        const owner = workspaceRoles.get(workspace) === 'owner' || cachedWorkspaces.some(w => w.id === workspace && w.owner_id === userId)
        if (member.role !== 'owner' && (owner || member.id === userId)) {
            const actions = document.createElement('div'); actions.className = 'member-actions'
            const update = async (choice) => {
                if (document.getElementById('team-workspace').value !== workspace || notificationUser !== userId) return
                if (choice === 'remove' && !await showConfirm(member.id === userId ? 'Du mister adgangen til workspacet.' : 'Medlemmet mister adgangen, og opgaver frigives.', member.id === userId ? 'Forlad workspace?' : 'Fjern medlem?')) return
                const {error} = await supabase.rpc('tf20_member_action',{w:workspace,target:member.id,action:choice})
                if (error) return showToast(error.message,'error')
                showToast('Medlemskab opdateret')
                await loadWorkspaces(); await loadProjects(); await loadTasks(); await refreshTeam()
            }
            if (owner) {
                const promote = document.createElement('button')
                promote.textContent = member.role === 'admin' ? 'Gør medlem' : 'Gør admin'
                promote.onclick = () => update(member.role === 'admin' ? 'member' : 'admin')
                actions.append(promote)
            }
            const remove = document.createElement('button')
            remove.textContent = member.id === userId ? 'Forlad' : 'Fjern'
            remove.onclick = () => update('remove')
            actions.append(remove); row.append(actions)
        }
        list.append(row)
    }
}

document.getElementById('invitations-refresh').onclick = () => refreshInvitations()
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && notificationUser) { refreshInvitations(true); refreshNotifications(true) }
})

document.getElementById('team-workspace').onchange = loadMembers
document.getElementById('assigned-only').onchange = renderTasks
document.getElementById('invite-form').onsubmit = async event => {
    event.preventDefault()
    const selectedWorkspace = document.getElementById('team-workspace').value
    if (!canManageWorkspace(selectedWorkspace)) return showToast('Kun ejere og administratorer kan invitere.', 'warning')
    const { error } = await supabase.rpc('tf_invite', {
        workspace: selectedWorkspace,
        recipient: document.getElementById('invite-email').value.trim()
    })
    if (error) return showToast(error.message, 'error')
    showToast('Invitationen er behandlet. Modtageren kan se den i TaskFlow, hvis kontoen findes.', 'info')
    document.getElementById('invite-email').value = ''
}

async function assignTask(task) {
    const { data: project, error } = await supabase.from('projects').select('workspace_id').eq('id', task.project_id).single()
    if (error) return showToast(error.message, 'error')
    const result = project.workspace_id ? await supabase.rpc('tf_members', { workspace: project.workspace_id }) : { data: [] }
    if (result.error) return showToast(result.error.message, 'error')
    const dialog = document.getElementById('assign-dialog')
    const select = document.getElementById('assignee')
    select.replaceChildren(new Option('Ingen', ''), new Option('Mig selv', currentUserId))
    for (const member of result.data) if (member.id !== currentUserId) select.add(new Option(member.name, member.id))
    select.value = task.assignee_id || ''
    dialog.showModal()
    dialog.onclose = async () => {
        if (dialog.returnValue !== 'save') return
        const { error } = await supabase.from('tasks').update({ assignee_id: select.value || null }).eq('id', task.id).select('id').single()
        if (error) return showToast(error.message, 'error')
        await loadTasks()
    }
}


let openTabs = []
let activeTab = ''
let draggedTab = null
const pageNames = {
    '/taskflow': 'Dashboard', '/workspace': 'Workspaces', '/projects': 'Projekter',
    '/tasks': 'Mine opgaver', '/calendar': 'Kalender', '/members': 'Medlemmer',
    '/invitations': 'Invitationer', '/user': 'Min profil', '/github': 'GitHub', '/activity': 'Aktivitet', '/notifications': 'Notifikationer'
}

function findDetail(path) {
    if (typeof path !== 'string' || !/^\/(workspace|project|task)\/[^/]+$/.test(path)) return
    const [, type, id] = path.split('/')
    const scope = visibleData()
    const items = { workspace: scope.workspaces, project: scope.projects, task: scope.tasks }
    return items[type]?.find(item => item.id === id)
}

function validPath(path) {
    return typeof path === 'string' && (Object.hasOwn(routes, path) || Boolean(findDetail(path)))
}

function navigate(path, scopeId = activeWorkspaceId) {
    if (path === '/') path = '/taskflow'
    if (scopeReady && /^\/(workspace|project|task)\/[^/]+$/.test(path)) {
        const detailScope = workspaceForDetail(path, cachedWorkspaces, cachedProjects, cachedTasks)
        if (detailScope && cachedWorkspaces.some(workspace => workspace.id === detailScope)) scopeId = detailScope
    }
    const url = scopeUrl(path, scopeId)
    if (location.pathname + location.search !== url) history.pushState({}, '', url)
    renderPage()
    closeSidebar()
}

function pathParts(path) {
    const parts = [['TaskFlow', '/taskflow']]
    if (currentWorkspace()) parts.push([currentWorkspace().name, '/taskflow'])
    const item = findDetail(path)
    if (!item) {
        if (pageNames[path]) parts.push([pageNames[path], path])
        return parts
    }
    const type = path.split('/')[1]
    const project = type === 'task' ? cachedProjects.find(p => p.id === item.project_id) : type === 'project' ? item : null
    const workspace = type === 'workspace' ? item : cachedWorkspaces.find(w => w.id === project?.workspace_id)
    if (!currentWorkspace()) {
        parts.push(['Workspaces', '/workspace'])
        if (workspace) parts.push([workspace.name, '/workspace/' + workspace.id])
    } else if (type === 'workspace') parts.push(['Detaljer', path])
    if (project) parts.push([project.name, '/project/' + project.id])
    if (type === 'task') parts.push([item.title, path])
    return parts
}

function parentPath(path) {
    const item = findDetail(path)
    if (!item) return path === '/taskflow' || path === '/empty' || !path ? null : '/taskflow'

    const type = path.split('/')[1]
    if (type === 'workspace') return '/workspace'
    if (type === 'project') {
        const workspacePath = item.workspace_id ? '/workspace/' + item.workspace_id : ''
        return workspacePath && validPath(workspacePath) ? workspacePath : '/projects'
    }
    if (type === 'task') {
        const projectPath = item.project_id ? '/project/' + item.project_id : ''
        return projectPath && validPath(projectPath) ? projectPath : '/tasks'
    }
    return '/taskflow'
}

function drawNavigation() {
    const bar = document.getElementById('open-tabs')
    bar.replaceChildren()
    openTabs.forEach((path, index) => {
        const tab = document.createElement('div')
        tab.className = 'editor-tab' + (path === activeTab ? ' active' : '')
        tab.draggable = true
        const label = document.createElement('button')
        label.textContent = findDetail(path)?.name || findDetail(path)?.title || (path === '/taskflow' && currentWorkspace() ? currentWorkspace().name : pageNames[path]) || 'Detaljer'
        label.onclick = () => navigate(path)
        const close = document.createElement('button')
        close.textContent = '×'
        close.setAttribute('aria-label', 'Luk ' + label.textContent)
        close.onclick = () => closeTab(path)
        tab.append(label, close)
        tab.ondragstart = event => { draggedTab = path; event.dataTransfer.setData('text/plain', path) }
        tab.ondragend = () => { draggedTab = null }
        tab.ondragover = event => { if (draggedTab) event.preventDefault() }
        tab.ondrop = event => {
            event.preventDefault()
            if (!draggedTab || draggedTab === path) return
            openTabs = openTabs.filter(p => p !== draggedTab)
            openTabs.splice(index, 0, draggedTab)
            draggedTab = null
            drawNavigation()
        }
        bar.append(tab)
    })
    const crumbs = document.getElementById('breadcrumbs')
    const parts = pathParts(activeTab).map(([name]) => name)
    crumbs.textContent = parts.join(' › ')
    crumbs.title = parts.join(' / ')
    document.getElementById('nav-up').disabled = !parentPath(activeTab)
    if (currentUserId) {
        try { localStorage.setItem(tabsKey(), JSON.stringify({tabs: openTabs, active: activeTab})) } catch {}
    }
}

function closeTab(path) {
    const index = openTabs.indexOf(path)
    openTabs = openTabs.filter(p => p !== path)
    if (activeTab === path) navigate(openTabs[index - 1] || openTabs[index] || '/empty')
    else drawNavigation()
}

function renderDetail(path) {
    const page = document.getElementById('detail-page')
    page.replaceChildren()
    const item = findDetail(path)
    const heading = document.createElement('h1')
    heading.textContent = item?.name || item?.title || 'Placeringen er ikke tilgængelig'
    page.append(heading)
    if (!item) return
    const description = document.createElement('p')
    description.textContent = item.description || 'Ingen beskrivelse'
    page.append(description)
    const type = path.split('/')[1]
    const list = document.createElement('div')
    list.className = 'data-list'
    const entries = type === 'workspace' ? cachedProjects.filter(p => p.workspace_id === item.id) : type === 'project' ? cachedTasks.filter(t => t.project_id === item.id) : []
    entries.forEach(entry => {
        const button = document.createElement('button')
        button.textContent = (entry.name || entry.title) + (entry.status ? ' · ' + entry.status : '')
        button.onclick = () => navigate((type === 'workspace' ? '/project/' : '/task/') + entry.id)
        list.append(button)
    })
    if (type !== 'task') page.append(list)
    else {
        const info = document.createElement('p')
        info.textContent = 'Status: ' + ({todo:'To do',in_progress:'I gang',done:'Færdig'}[item.status] || item.status) + ' · Prioritet: ' + ({low:'Lav',medium:'Mellem',high:'Høj'}[item.priority] || item.priority) + ' · Deadline: ' + (item.due_date || 'Ingen')
        page.append(info)
        const assign = document.createElement('button')
        assign.textContent = 'Tildel opgave'
        assign.onclick = () => assignTask(item)
        page.append(assign)
    }
    const edit = document.createElement('button')
    edit.textContent = 'Rediger'
    edit.onclick = () => {
        if (type === 'workspace') { navigate('/workspace'); editWorkspace(item) }
        else if (type === 'project') editProject(item)
        else editTask(item)
    }
    const canEdit = type === 'workspace' ? item.owner_id === currentUserId : type === 'project' ? canManageProject(item) : true
    if (canEdit) page.append(edit)
    if (type === 'workspace') { const repo = document.createElement('button'); repo.textContent = 'Fælles GitHub-repository'; repo.onclick = () => navigate('/github', item.id); page.append(repo) }
    const legacy = document.createElement('details')
    legacy.className = 'tf2-legacy'
    const summary = document.createElement('summary'); summary.textContent = 'Personlige GitHub-koblinger'
    legacy.append(summary,githubLinkPanel(type,item.id)); page.append(legacy)
    if (type === 'task' && currentUserId) renderTaskCollaboration(item,page)
    if (type === 'project') {
        const done = entries.filter(entry => entry.status === 'done').length
        const progress = document.createElement('p'); progress.textContent = done + ' af ' + entries.length + ' opgaver færdige' + (item.due_date ? ' · Deadline: ' + item.due_date : '')
        page.insertBefore(progress,list)
    }
}

document.getElementById('nav-back').onclick = () => history.back()
document.getElementById('nav-forward').onclick = () => history.forward()
document.getElementById('nav-up').onclick = () => {
    const parent = parentPath(activeTab)
    if (parent) navigate(parent)
}
document.addEventListener('keydown', event => {
    if (!currentUserId) return
    if (event.ctrlKey && event.key.toLowerCase() === 'w' && activeTab) { event.preventDefault(); closeTab(activeTab) }
})
function closeSidebar() {
    document.getElementById('sidebar-content').classList.remove('sidebar-open')
    document.getElementById('sidebar-toggle').setAttribute('aria-expanded', 'false')
}

document.getElementById('sidebar-toggle').onclick = () => {
    const open = document.getElementById('sidebar-content').classList.toggle('sidebar-open')
    document.getElementById('sidebar-toggle').setAttribute('aria-expanded', String(open))
}
document.getElementById('dashboard-sync').onclick = async () => { await loadWorkspaces(); await loadProjects(); await loadTasks(); await refreshNotifications(true); renderDashboardTasks() }
document.getElementById('page-new-project').onclick = () => addProjectButton.click()
document.getElementById('page-new-task').onclick = () => document.getElementById('add-task-button').click()
document.getElementById('workspace-switch').onchange = event => selectWorkspace(event.target.value)
document.getElementById('base-dashboard-button').onclick = () => selectWorkspace('')
document.getElementById('workspace-dashboard-details').onclick = () => { if (activeWorkspaceId) navigate('/workspace/' + activeWorkspaceId) }
document.getElementById('repo-link-workspace').onclick = () => { if (activeWorkspaceId) navigate('/workspace/' + activeWorkspaceId) }
initCollaboration({ getUser: () => currentUserId, getWorkspace: currentWorkspace, getAllTasks: () => cachedTasks, getWorkspaces: () => cachedWorkspaces, getProjects: () => cachedProjects, navigate, openTask: async id => {
    await loadWorkspaces(); await loadProjects(); await loadTasks(); navigate('/task/' + id)
}, notify: showToast })
showPublicView()
initGithubApp({ getWorkspace: currentWorkspace, canManage: canManageWorkspace, getUser: () => currentUserId, getTasks: () => visibleData().tasks, notify: showToast, navigate, refreshTasks: loadTasks })
initCalendar(navigate, id => visibleData().projects.find(project => project.id === id)?.name)
renderCalendar([])
renderPage()

initGithub({ showToast, navigate, onProfile: syncGithubName, workspaceScope: () => currentWorkspace(), linkVisible: link => !activeWorkspaceId || linkInScope(link, visibleData()), detailLabel: path => findDetail(path)?.name || findDetail(path)?.title, refreshDetail: () => {
    if (findDetail(location.pathname)) renderDetail(location.pathname)
} })
checkUserSession()

