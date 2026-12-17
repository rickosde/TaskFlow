export function scopedData(workspaceId, workspaces, projects, tasks) {
    if (!workspaceId) return { workspaces, projects, tasks }
    const selectedWorkspaces = workspaces.filter(workspace => workspace.id === workspaceId)
    if (!selectedWorkspaces.length) return { workspaces: [], projects: [], tasks: [] }
    const selectedProjects = projects.filter(project => project.workspace_id === workspaceId)
    const projectIds = new Set(selectedProjects.map(project => project.id))
    return {
        workspaces: selectedWorkspaces,
        projects: selectedProjects,
        tasks: tasks.filter(task => projectIds.has(task.project_id))
    }
}

export function linkInScope(link, scope) {
    const byType = { workspace: scope.workspaces, project: scope.projects, task: scope.tasks }
    return Boolean(byType[link.entity_type]?.some(item => item.id === link.entity_id))
}

export function scopeUrl(path, workspaceId) {
    return path + (workspaceId ? '?workspace=' + encodeURIComponent(workspaceId) : '')
}

export function workspaceForDetail(path, workspaces, projects, tasks) {
    const [, type, id] = path.split('/')
    if (type === 'workspace') return workspaces.find(item => item.id === id)?.id || ''
    const project = type === 'project'
        ? projects.find(item => item.id === id)
        : type === 'task' ? projects.find(item => item.id === tasks.find(task => task.id === id)?.project_id) : null
    return project?.workspace_id || ''
}
