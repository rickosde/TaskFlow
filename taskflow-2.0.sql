begin;

alter table public.projects add column if not exists due_date date;

create table if not exists public.task_comments (
    id uuid primary key default gen_random_uuid(),
    task_id uuid not null references public.tasks(id) on delete cascade,
    author_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    body text not null check (char_length(btrim(body)) between 1 and 2000),
    created_at timestamptz not null default now()
);
create table if not exists public.task_subtasks (
    id uuid primary key default gen_random_uuid(),
    task_id uuid not null references public.tasks(id) on delete cascade,
    author_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    title text not null check (char_length(btrim(title)) between 1 and 200),
    is_done boolean not null default false,
    created_at timestamptz not null default now()
);
create table if not exists public.task_activity (
    id uuid primary key default gen_random_uuid(),
    task_id uuid not null references public.tasks(id) on delete cascade,
    workspace_id uuid references public.workspaces(id) on delete cascade,
    actor_id uuid references auth.users(id) on delete set null,
    kind text not null check (kind in ('created','status','assigned','priority','deadline','comment','subtask')),
    created_at timestamptz not null default now()
);
create table if not exists public.task_notifications (
    id uuid primary key default gen_random_uuid(),
    recipient_id uuid not null references auth.users(id) on delete cascade,
    task_id uuid not null references public.tasks(id) on delete cascade,
    workspace_id uuid references public.workspaces(id) on delete cascade,
    kind text not null check (kind in ('assigned','comment')),
    read_at timestamptz,
    created_at timestamptz not null default now()
);
create index if not exists tf_comments_task on public.task_comments(task_id, created_at);
create index if not exists tf_subtasks_task on public.task_subtasks(task_id, created_at);
create index if not exists tf_activity_task on public.task_activity(task_id, created_at desc);
create index if not exists tf_activity_workspace on public.task_activity(workspace_id, created_at desc);
create index if not exists tf_notifications_recipient on public.task_notifications(recipient_id, read_at, created_at desc);

alter table public.task_comments enable row level security;
alter table public.task_subtasks enable row level security;
alter table public.task_activity enable row level security;
alter table public.task_notifications enable row level security;

revoke all on public.task_comments, public.task_subtasks, public.task_activity, public.task_notifications from anon, authenticated;
grant select, delete on public.task_comments to authenticated;
grant insert (task_id, body) on public.task_comments to authenticated;
grant select, delete on public.task_subtasks to authenticated;
grant insert (task_id, title) on public.task_subtasks to authenticated;
grant update (title, is_done) on public.task_subtasks to authenticated;
grant select on public.task_activity, public.task_notifications to authenticated;
grant update (read_at) on public.task_notifications to authenticated;

drop policy if exists tf20_comments_read on public.task_comments;
create policy tf20_comments_read on public.task_comments for select to authenticated
using (exists(select 1 from public.tasks t where t.id=task_comments.task_id));
drop policy if exists tf20_comments_insert on public.task_comments;
create policy tf20_comments_insert on public.task_comments for insert to authenticated
with check (author_id=(select auth.uid()) and exists(select 1 from public.tasks t where t.id=task_comments.task_id));
drop policy if exists tf20_comments_delete on public.task_comments;
create policy tf20_comments_delete on public.task_comments for delete to authenticated
using (author_id=(select auth.uid()) and exists(select 1 from public.tasks t where t.id=task_comments.task_id));

drop policy if exists tf20_subtasks_read on public.task_subtasks;
create policy tf20_subtasks_read on public.task_subtasks for select to authenticated
using (exists(select 1 from public.tasks t where t.id=task_subtasks.task_id));
drop policy if exists tf20_subtasks_insert on public.task_subtasks;
create policy tf20_subtasks_insert on public.task_subtasks for insert to authenticated
with check (author_id=(select auth.uid()) and exists(select 1 from public.tasks t where t.id=task_subtasks.task_id));
drop policy if exists tf20_subtasks_update on public.task_subtasks;
create policy tf20_subtasks_update on public.task_subtasks for update to authenticated
using (exists(select 1 from public.tasks t where t.id=task_subtasks.task_id))
with check (exists(select 1 from public.tasks t where t.id=task_subtasks.task_id));
drop policy if exists tf20_subtasks_delete on public.task_subtasks;
create policy tf20_subtasks_delete on public.task_subtasks for delete to authenticated
using (exists(select 1 from public.tasks t where t.id=task_subtasks.task_id));

drop policy if exists tf20_activity_read on public.task_activity;
create policy tf20_activity_read on public.task_activity for select to authenticated
using (exists(select 1 from public.tasks t where t.id=task_activity.task_id));
drop policy if exists tf20_notifications_read on public.task_notifications;
create policy tf20_notifications_read on public.task_notifications for select to authenticated
using (recipient_id=(select auth.uid()) and exists(select 1 from public.tasks t where t.id=task_notifications.task_id));
drop policy if exists tf20_notifications_update on public.task_notifications;
create policy tf20_notifications_update on public.task_notifications for update to authenticated
using (recipient_id=(select auth.uid()) and exists(select 1 from public.tasks t where t.id=task_notifications.task_id))
with check (recipient_id=(select auth.uid()) and exists(select 1 from public.tasks t where t.id=task_notifications.task_id));

create or replace function public.tf20_task_event() returns trigger
language plpgsql security definer set search_path = '' as $$
declare w uuid; actor uuid := auth.uid();
begin
    if actor is null then return new; end if;
    select p.workspace_id into w from public.projects p where p.id=new.project_id;
    if tg_op='INSERT' then
        insert into public.task_activity(task_id,workspace_id,actor_id,kind) values(new.id,w,actor,'created');
        if new.assignee_id is not null and new.assignee_id<>actor then
            insert into public.task_notifications(recipient_id,task_id,workspace_id,kind) values(new.assignee_id,new.id,w,'assigned');
        end if;
    else
        if new.status is distinct from old.status then
            insert into public.task_activity(task_id,workspace_id,actor_id,kind) values(new.id,w,actor,'status');
        end if;
        if new.priority is distinct from old.priority then
            insert into public.task_activity(task_id,workspace_id,actor_id,kind) values(new.id,w,actor,'priority');
        end if;
        if new.due_date is distinct from old.due_date then
            insert into public.task_activity(task_id,workspace_id,actor_id,kind) values(new.id,w,actor,'deadline');
        end if;
        if new.assignee_id is distinct from old.assignee_id then
            insert into public.task_activity(task_id,workspace_id,actor_id,kind) values(new.id,w,actor,'assigned');
            if new.assignee_id is not null and new.assignee_id<>actor then
                insert into public.task_notifications(recipient_id,task_id,workspace_id,kind) values(new.assignee_id,new.id,w,'assigned');
            end if;
        end if;
    end if;
    return new;
end $$;

create or replace function public.tf20_child_event() returns trigger
language plpgsql security definer set search_path = '' as $$
declare w uuid; target uuid; actor uuid := auth.uid();
begin
    if actor is null then return new; end if;
    select p.workspace_id, t.assignee_id into w,target
    from public.tasks t join public.projects p on p.id=t.project_id
    where t.id=new.task_id;
    if tg_table_name='task_comments' then
        insert into public.task_activity(task_id,workspace_id,actor_id,kind) values(new.task_id,w,actor,'comment');
        if target is not null and target<>actor then
            insert into public.task_notifications(recipient_id,task_id,workspace_id,kind) values(target,new.task_id,w,'comment');
        end if;
    else
        insert into public.task_activity(task_id,workspace_id,actor_id,kind) values(new.task_id,w,actor,'subtask');
    end if;
    return new;
end $$;

drop trigger if exists tf20_task_activity_trigger on public.tasks;
create trigger tf20_task_activity_trigger after insert or update on public.tasks for each row execute function public.tf20_task_event();
drop trigger if exists tf20_comment_activity_trigger on public.task_comments;
create trigger tf20_comment_activity_trigger after insert on public.task_comments for each row execute function public.tf20_child_event();
drop trigger if exists tf20_subtask_activity_trigger on public.task_subtasks;
create trigger tf20_subtask_activity_trigger after insert or update on public.task_subtasks for each row execute function public.tf20_child_event();
revoke execute on function public.tf20_task_event(), public.tf20_child_event() from public, anon, authenticated;

-- Only the workspace owner may promote/demote or remove another member.
-- Members may leave themselves. The owner cannot be removed.
create or replace function public.tf20_member_action(w uuid, target uuid, action text)
returns void language plpgsql security definer set search_path = '' as $$
declare owner uuid; actor uuid := auth.uid();
begin
    if actor is null then raise exception 'Log ind først'; end if;
    select owner_id into owner from public.workspaces where id=w for update;
    if owner is null or target=owner then raise exception 'Handlingen er ikke tilladt'; end if;
    if action not in ('admin','member','remove') or action is null then raise exception 'Ukendt handling'; end if;
    if actor<>owner and not (action='remove' and actor=target) then raise exception 'Kun ejeren kan ændre andre medlemmer'; end if;
    if not exists(select 1 from public.workspace_members m where m.workspace_id=w and m.user_id=target) then raise exception 'Medlemmet findes ikke'; end if;
    if action='remove' then
        update public.tasks t set assignee_id=null
        from public.projects p where t.project_id=p.id and p.workspace_id=w and t.assignee_id=target;
        delete from public.task_notifications n where n.workspace_id=w and n.recipient_id=target;
        delete from public.workspace_members m where m.workspace_id=w and m.user_id=target;
    else
        update public.workspace_members m set role=action where m.workspace_id=w and m.user_id=target;
    end if;
end $$;
revoke execute on function public.tf20_member_action(uuid,uuid,text) from public,anon;
grant execute on function public.tf20_member_action(uuid,uuid,text) to authenticated;

-- Display names for authors in a workspace/task, without exposing email addresses.
create or replace function public.tf20_task_authors(t uuid)
returns table(id uuid, name text) language plpgsql stable security definer set search_path = '' as $$
begin
    if not exists(select 1 from public.tasks a where a.id=t and public.tf_project(a.project_id)) then raise exception 'Ingen adgang'; end if;
    return query
    select p.id, coalesce(nullif(p.username,''),nullif(p.full_name,''),'Medlem')
    from public.profiles p where p.id in (
        select c.author_id from public.task_comments c where c.task_id=t
        union
        select a.actor_id from public.task_activity a where a.task_id=t
    );
end $$;
revoke execute on function public.tf20_task_authors(uuid) from public,anon;
grant execute on function public.tf20_task_authors(uuid) to authenticated;

create or replace function public.tf20_my_roles()
returns table(workspace_id uuid, role text) language sql stable security definer set search_path = '' as $$
    select w.id, 'owner'::text from public.workspaces w where w.owner_id=auth.uid()
    union all
    select m.workspace_id, m.role from public.workspace_members m where m.user_id=auth.uid()
    and not exists(select 1 from public.workspaces w where w.id=m.workspace_id and w.owner_id=auth.uid())
$$;
revoke execute on function public.tf20_my_roles() from public,anon;
grant execute on function public.tf20_my_roles() to authenticated;

commit;
