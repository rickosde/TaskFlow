begin;

create table if not exists public.tf_edge_states (
    state_hash text primary key,
    user_id uuid not null references auth.users(id) on delete cascade,
    github_id text not null,
    verifier text not null,
    return_path text not null,
    expires_at timestamptz not null
);
create index if not exists tf_edge_states_expiry on public.tf_edge_states(expires_at);
create index if not exists tf_edge_states_user on public.tf_edge_states(user_id);
create table if not exists public.tf_edge_connections (
    user_id uuid primary key references auth.users(id) on delete cascade,
    github_id text not null,
    encrypted_token text not null,
    expires_at timestamptz not null
);
create table if not exists public.tf_edge_rates (
    user_id uuid primary key references auth.users(id) on delete cascade,
    minute bigint not null,
    hits integer not null
);
create table if not exists public.tf_edge_locks (
    lock_key text primary key,
    lease_id text not null,
    expires_at timestamptz not null
);

alter table public.tf_edge_states enable row level security;
alter table public.tf_edge_connections enable row level security;
alter table public.tf_edge_rates enable row level security;
alter table public.tf_edge_locks enable row level security;
revoke all on public.tf_edge_states, public.tf_edge_connections, public.tf_edge_rates, public.tf_edge_locks from public, anon, authenticated;
grant select, insert, update, delete on public.tf_edge_states, public.tf_edge_connections, public.tf_edge_rates, public.tf_edge_locks to service_role;

create or replace function public.tf_edge_rate(p_user uuid)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
    current_minute bigint := floor(extract(epoch from now()) / 60);
    total integer;
begin
    insert into public.tf_edge_rates as r (user_id, minute, hits)
    values (p_user, current_minute, 1)
    on conflict (user_id) do update set
        minute = greatest(r.minute, excluded.minute),
        hits = case when r.minute < excluded.minute then 1 else r.hits + 1 end
    returning hits into total;
    return total <= 90;
end;
$$;

create or replace function public.tf_edge_lock(p_key text, p_lease text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
    acquired text;
begin
    insert into public.tf_edge_locks as l (lock_key, lease_id, expires_at)
    values (p_key, p_lease, now() + interval '3 minutes')
    on conflict (lock_key) do update set lease_id = excluded.lease_id,
        expires_at = excluded.expires_at where l.expires_at < now()
    returning lease_id into acquired;
    return acquired is not null;
end;
$$;

create or replace function public.tf_edge_cleanup()
returns void language sql security invoker set search_path = '' as $$
    delete from public.tf_edge_states where expires_at < now();
    delete from public.tf_edge_connections where expires_at < now();
    delete from public.tf_edge_locks where expires_at < now();
    delete from public.tf_edge_rates where minute < floor(extract(epoch from now()) / 60) - 60;
$$;

revoke all on function public.tf_edge_rate(uuid), public.tf_edge_lock(text,text), public.tf_edge_cleanup() from public, anon, authenticated;
grant execute on function public.tf_edge_rate(uuid), public.tf_edge_lock(text,text), public.tf_edge_cleanup() to service_role;

commit;
