-- Mirireoluwa — Week 3 proposal app: tells each person when a proposal needs them.
-- Run after 005_delivery.sql. Safe to run again.
--
-- The rule behind this file: the database writes the notification in the same step as the change
-- it is about, so neither can happen without the other. Nobody is told about their own actions.

begin;

create table if not exists public.notifications (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users (id) on delete cascade,
  proposal_id uuid not null references public.proposals (id) on delete cascade,
  kind        text not null check (kind in ('submitted', 'approved', 'changes_requested', 'sent', 'unconfirmed')),
  actor_email text not null default '',
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
create index if not exists notifications_newest on public.notifications (user_id, id desc);

alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;
grant select on public.notifications to authenticated;
drop policy if exists "read own notifications" on public.notifications;
create policy "read own notifications" on public.notifications for select to authenticated using (user_id = (select auth.uid()));

-- A review step was taken.
create or replace function app.notify_review() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_owner uuid;
begin
  select owner_id into v_owner from public.proposals where id = new.proposal_id;
  -- Whatever happened, "waiting for you" is out of date now.
  delete from public.notifications where proposal_id = new.proposal_id and kind = 'submitted' and read_at is null;
  if new.action = 'submitted' then
    insert into public.notifications (user_id, proposal_id, kind, actor_email, created_at)
      select u.id, new.proposal_id, 'submitted', new.actor_email, new.created_at from auth.users u
        where u.raw_app_meta_data ->> 'proposal_role' in ('approver', 'admin') and u.id not in (v_owner, new.actor_id);
  elsif new.action in ('approved', 'changes_requested') and v_owner <> new.actor_id then
    insert into public.notifications (user_id, proposal_id, kind, actor_email, created_at)
      values (v_owner, new.proposal_id, new.action, new.actor_email, new.created_at);
  end if;
  return null;
exception when others then
  -- A review must never fail because of a notification. The problem is logged instead.
  perform app.log(new.proposal_id, 'warning', 'notifications', 'A notification couldn''t be made', sqlerrm);
  return null;
end $$;

-- An email went out, or nobody knows.
create or replace function app.notify_delivery() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'sent' then
    -- The colleague who approved it hears how it ended.
    insert into public.notifications (user_id, proposal_id, kind)
      select r.actor_id, new.proposal_id, 'sent' from public.reviews r
        where r.proposal_id = new.proposal_id and r.action = 'approved' and r.actor_id <> new.actor_id order by r.id desc limit 1;
  elsif new.status = 'unconfirmed' then
    insert into public.notifications (user_id, proposal_id, kind) values (new.actor_id, new.proposal_id, 'unconfirmed');
  end if;
  return null;
exception when others then
  perform app.log(new.proposal_id, 'warning', 'notifications', 'A notification couldn''t be made', sqlerrm);
  return null;
end $$;
revoke all on function app.notify_review(), app.notify_delivery() from public, anon, authenticated;

drop trigger if exists notify_review on public.reviews;
create trigger notify_review after insert on public.reviews for each row execute function app.notify_review();
drop trigger if exists notify_delivery on public.deliveries;
create trigger notify_delivery after update of status on public.deliveries for each row when (old.status is distinct from new.status) execute function app.notify_delivery();

-- Marks one proposal's notifications as read, or all of them. Only ever the person's own.
create or replace function public.read_notifications(p_proposal_id uuid default null) returns void
language sql security definer set search_path = '' as $$
  update public.notifications set read_at = now()
    where user_id = auth.uid() and read_at is null and (p_proposal_id is null or proposal_id = p_proposal_id)
$$;
revoke all on function public.read_notifications(uuid) from public, anon;
grant execute on function public.read_notifications(uuid) to authenticated;

-- The first time only: proposals that are waiting for someone right now.
insert into public.notifications (user_id, proposal_id, kind, actor_email, created_at)
  select x.user_id, x.proposal_id, x.action, x.actor_email, x.created_at from (
    select u.id as user_id, r.proposal_id, r.action, r.actor_email, r.created_at from public.proposals p
      join lateral (select * from public.reviews where proposal_id = p.id order by id desc limit 1) r on r.action = 'submitted'
      join auth.users u on u.raw_app_meta_data ->> 'proposal_role' in ('approver', 'admin') and u.id not in (p.owner_id, r.actor_id)
      where p.status = 'in_review'
    union all
    select p.owner_id, r.proposal_id, r.action, r.actor_email, r.created_at from public.proposals p
      join lateral (select * from public.reviews where proposal_id = p.id order by id desc limit 1) r on r.action = p.status and r.actor_id <> p.owner_id
      where p.status in ('approved', 'changes_requested')
  ) x where not exists (select 1 from public.notifications) order by x.created_at;

commit;
