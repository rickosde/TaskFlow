let month = new Date()
let selected = dateKey(new Date())
let tasks = []
let openTask = () => {}
let projectName = () => ''

const byId = id => document.getElementById(id)
const prettyDate = date => date.toLocaleDateString('da-DK', { weekday: 'long', day: 'numeric', month: 'long' })

export function dateKey(date) {
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

function parseDate(value) {
    const [year, month, day] = value.split('-').map(Number)
    return new Date(year, month - 1, day)
}

export function deadlineCounts(items, now = new Date()) {
    const today = dateKey(now)
    const limit = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 7)
    const active = items.filter(task => task.due_date && task.status !== 'done')
    return {
        overdue: active.filter(task => task.due_date < today).length,
        today: active.filter(task => task.due_date === today).length,
        upcoming: active.filter(task => task.due_date > today && task.due_date <= dateKey(limit)).length
    }
}

export function monthDays(date) {
    const start = new Date(date.getFullYear(), date.getMonth(), 1)
    start.setDate(start.getDate() - (start.getDay() + 6) % 7)
    return Array.from({ length: 42 }, (_, index) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + index))
}

function make(tag, label, name) {
    const node = document.createElement(tag)
    if (label !== undefined) node.textContent = label
    if (name) node.className = name
    return node
}

export function initCalendar(navigate, getProjectName) {
    openTask = navigate
    projectName = getProjectName
    byId('calendar-prev').onclick = () => changeMonth(-1)
    byId('calendar-next').onclick = () => changeMonth(1)
    byId('calendar-today').onclick = () => {
        month = new Date()
        selected = dateKey(month)
        renderCalendar(tasks)
    }
}

function changeMonth(offset) {
    month = new Date(month.getFullYear(), month.getMonth() + offset, 1)
    selected = dateKey(month)
    renderCalendar(tasks)
}

function taskColor(task, today) {
    return task.status === 'done' ? 'complete' : task.due_date < today ? 'late' : 'due'
}

function agendaRow(task, today, showDate) {
    const button = make('button', undefined, 'agenda-task ' + taskColor(task, today))
    const info = make('div')
    info.append(make('strong', task.title))
    const project = task.kind === 'project' ? 'Projektdeadline' : projectName(task.project_id)
    info.append(make('small', [showDate ? prettyDate(parseDate(task.due_date)) : '', project, task.status === 'done' ? 'Færdig' : task.due_date < today ? 'Overskredet' : 'Deadline'].filter(Boolean).join(' · ')))
    button.append(info, make('span', '→'))
    button.onclick = () => openTask((task.kind === 'project' ? '/project/' : '/task/') + task.id)
    return button
}

export function resetCalendar() {
    month = new Date()
    selected = dateKey(month)
    renderCalendar([])
}

export function renderCalendar(items) {
    tasks = items
    const today = dateKey(new Date())
    const dated = tasks.filter(task => task.due_date && /^\d{4}-\d{2}-\d{2}$/.test(task.due_date)).sort((a, b) => a.due_date.localeCompare(b.due_date))
    const counts = deadlineCounts(dated)
    const total = counts.overdue + counts.today + counts.upcoming
    const badge = byId('calendar-badge')
    badge.textContent = String(total)
    badge.hidden = total === 0
    badge.title = 'Overskredne deadlines og deadlines inden for 7 dage'
    byId('dashboard-deadlines').textContent = total ? total + ' aktuelle deadlines' : 'Ingen aktuelle deadlines'

    const summary = byId('calendar-summary')
    summary.replaceChildren()
    for (const [label, value, style] of [['Overskredet', counts.overdue, 'late'], ['I dag', counts.today, 'due'], ['Næste 7 dage', counts.upcoming, 'due']]) {
        const card = make('div', undefined, 'calendar-stat ' + style)
        card.append(make('span', label), make('strong', String(value)))
        summary.append(card)
    }

    byId('calendar-month').textContent = month.toLocaleDateString('da-DK', { month: 'long', year: 'numeric' })
    const grid = byId('calendar-grid')
    grid.replaceChildren()
    const byDate = new Map()
    for (const task of dated) {
        if (!byDate.has(task.due_date)) byDate.set(task.due_date, [])
        byDate.get(task.due_date).push(task)
    }
    for (const date of monthDays(month)) {
        const key = dateKey(date)
        const daily = byDate.get(key) || []
        const cell = make('button', undefined, 'calendar-day')
        cell.type = 'button'
        cell.classList.toggle('outside', date.getMonth() !== month.getMonth())
        cell.classList.toggle('today', key === today)
        cell.classList.toggle('selected', key === selected)
        cell.setAttribute('aria-label', prettyDate(date) + ', ' + daily.length + ' deadlines')
        cell.setAttribute('aria-pressed', String(key === selected))
        cell.append(make('span', String(date.getDate()), 'calendar-date'))
        const entries = make('span', undefined, 'calendar-events')
        for (const task of daily.slice(0, 2)) entries.append(make('span', (task.kind === 'project' ? '▱ ' : '') + task.title, 'calendar-event ' + taskColor(task, today)))
        if (daily.length > 2) entries.append(make('span', '+' + (daily.length - 2), 'calendar-more'))
        cell.append(entries)
        if (daily.length) cell.classList.add('has-events')
        cell.onclick = () => {
            selected = key
            if (date.getMonth() !== month.getMonth()) month = new Date(date.getFullYear(), date.getMonth(), 1)
            renderCalendar(tasks)
            grid.querySelector('[aria-pressed="true"]')?.focus()
        }
        grid.append(cell)
    }
    byId('calendar-selected').textContent = prettyDate(parseDate(selected))
    const day = byId('calendar-list')
    day.replaceChildren()
    const daily = byDate.get(selected) || []
    for (const task of daily) day.append(agendaRow(task, today, false))
    if (!daily.length) day.append(make('p', 'Ingen deadlines denne dag.', 'empty-copy'))

    const upcoming = byId('calendar-upcoming')
    upcoming.replaceChildren()
    const open = dated.filter(task => task.status !== 'done').slice(0, 8)
    for (const task of open) upcoming.append(agendaRow(task, today, true))
    if (!open.length) upcoming.append(make('p', 'Ingen åbne deadlines.', 'empty-copy'))
}
