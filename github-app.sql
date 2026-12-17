begin;

create table if not exists public.workspace_github_repositories (
    workspace_id uuid primary key references public.workspaces(id) on delete cascade,
    repository_id bigint not null check (repository_id > 0),
    repo_full_name text not null check (char_length(repo_full_name) <= 200 and repo_full_name ~ '^[A-Za-z0-9-]+/[A-Za-z0-9_.-]+$'),
    is_private boolean not null,
    linked_by uuid not null references auth.users(id),
    created_at timestamptz not null default now()
);
create table if not exists public.workspace_github_issues (
    workspace_id uuid not null references public.workspace_github_repositories(workspace_id) on delete cascade,
    task_id uuid primary key references public.tasks(id) on delete cascade,
    issue_number integer not null check (issue_number > 0),
    unique (workspace_id, issue_number)
);

alter table public.workspace_github_repositories enable row level security;
alter table public.workspace_github_issues enable row level security;
revoke all on public.workspace_github_repositories, public.workspace_github_issues from anon, authenticated;
grant select, insert, delete on public.workspace_github_repositories, public.workspace_github_issues to authenticated;

create or replace function public.tf_issue_workspace(workspace uuid, task uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
    select exists (
        select 1 from public.tasks t
        join public.projects p on p.id = t.project_id
        where t.id = task and p.workspace_id = workspace
    )
$$;
revoke execute on function public.tf_issue_workspace(uuid, uuid) from public, anon;
grant execute on function public.tf_issue_workspace(uuid, uuid) to authenticated;

drop policy if exists tf_app_repo_read on public.workspace_github_repositories;
create policy tf_app_repo_read on public.workspace_github_repositories for select to authenticated
using (public.tf_access(workspace_id));
drop policy if exists tf_app_repo_insert on public.workspace_github_repositories;
create policy tf_app_repo_insert on public.workspace_github_repositories for insert to authenticated
with check (public.tf_manage(workspace_id) and linked_by = (select auth.uid()));
drop policy if exists tf_app_repo_delete on public.workspace_github_repositories;
create policy tf_app_repo_delete on public.workspace_github_repositories for delete to authenticated
using (public.tf_manage(workspace_id));

drop policy if exists tf_app_issue_read on public.workspace_github_issues;
create policy tf_app_issue_read on public.workspace_github_issues for select to authenticated
using (public.tf_access(workspace_id) and public.tf_issue_workspace(workspace_id, task_id));
drop policy if exists tf_app_issue_insert on public.workspace_github_issues;
create policy tf_app_issue_insert on public.workspace_github_issues for insert to authenticated
with check (public.tf_access(workspace_id) and public.tf_issue_workspace(workspace_id, task_id));
drop policy if exists tf_app_issue_delete on public.workspace_github_issues;
create policy tf_app_issue_delete on public.workspace_github_issues for delete to authenticated
using (public.tf_access(workspace_id) and public.tf_issue_workspace(workspace_id, task_id));

commit;
