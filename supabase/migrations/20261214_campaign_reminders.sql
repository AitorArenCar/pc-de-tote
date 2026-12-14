create table if not exists public.campaign_reminders (
  user_id uuid not null references auth.users(id) on delete cascade,
  note_id text not null,
  recipient_email text not null,
  note_title text not null,
  note_body text not null default '',
  reminder_date date not null,
  created_day date not null,
  status text not null default 'pending'
    check (status in ('pending', 'sending', 'sent')),
  claimed_at timestamptz,
  sent_at timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, note_id),
  check (reminder_date > created_day)
);

create index campaign_reminders_due_idx
  on public.campaign_reminders (reminder_date, status, claimed_at);

alter table public.campaign_reminders enable row level security;

create policy "campaign_reminders_select_own"
on public.campaign_reminders
for select to authenticated
using (
  user_id = auth.uid()
  and lower(recipient_email) = lower(coalesce(auth.jwt()->>'email', ''))
  and lower(split_part(coalesce(auth.jwt()->>'email', ''), '@', 1)) in ('aitorarencar', 'aitorarencar2')
);

create policy "campaign_reminders_insert_own_future"
on public.campaign_reminders
for insert to authenticated
with check (
  user_id = auth.uid()
  and lower(recipient_email) = lower(coalesce(auth.jwt()->>'email', ''))
  and lower(split_part(coalesce(auth.jwt()->>'email', ''), '@', 1)) in ('aitorarencar', 'aitorarencar2')
  and created_day <= (now() at time zone 'Atlantic/Canary')::date
  and reminder_date > (now() at time zone 'Atlantic/Canary')::date
  and reminder_date > created_day
);

create policy "campaign_reminders_update_own_future"
on public.campaign_reminders
for update to authenticated
using (
  user_id = auth.uid()
  and lower(recipient_email) = lower(coalesce(auth.jwt()->>'email', ''))
  and lower(split_part(coalesce(auth.jwt()->>'email', ''), '@', 1)) in ('aitorarencar', 'aitorarencar2')
)
with check (
  user_id = auth.uid()
  and lower(recipient_email) = lower(coalesce(auth.jwt()->>'email', ''))
  and lower(split_part(coalesce(auth.jwt()->>'email', ''), '@', 1)) in ('aitorarencar', 'aitorarencar2')
  and created_day <= (now() at time zone 'Atlantic/Canary')::date
  and reminder_date > (now() at time zone 'Atlantic/Canary')::date
  and reminder_date > created_day
);

create policy "campaign_reminders_delete_own"
on public.campaign_reminders
for delete to authenticated
using (
  user_id = auth.uid()
  and lower(recipient_email) = lower(coalesce(auth.jwt()->>'email', ''))
  and lower(split_part(coalesce(auth.jwt()->>'email', ''), '@', 1)) in ('aitorarencar', 'aitorarencar2')
);

revoke all on public.campaign_reminders from anon, authenticated;
grant select, delete on public.campaign_reminders to authenticated;
grant insert (user_id, note_id, recipient_email, note_title, note_body, reminder_date, created_day)
  on public.campaign_reminders to authenticated;
grant update (user_id, note_id, recipient_email, note_title, note_body, reminder_date, created_day)
  on public.campaign_reminders to authenticated;
grant all on public.campaign_reminders to service_role;

create or replace function public.protect_campaign_reminder_created_day()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.created_day is distinct from old.created_day then
    raise exception 'Reminder creation day is immutable';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

revoke all on function public.protect_campaign_reminder_created_day() from public, anon, authenticated;

create trigger campaign_reminders_protect_created_day
before update on public.campaign_reminders
for each row execute function public.protect_campaign_reminder_created_day();

create or replace function public.claim_campaign_reminders(p_today date)
returns setof public.campaign_reminders
language sql
security definer
set search_path = public, pg_temp
as $$
  with candidates as (
    select user_id, note_id
    from public.campaign_reminders
    where reminder_date = p_today
      and reminder_date > created_day
      and (
        status = 'pending'
        or (status = 'sending' and claimed_at < now() - interval '30 minutes')
      )
    order by created_at
    for update skip locked
  ),
  claimed as (
    update public.campaign_reminders as reminder
    set status = 'sending',
        claimed_at = clock_timestamp(),
        attempts = reminder.attempts + 1
    from candidates
    where reminder.user_id = candidates.user_id
      and reminder.note_id = candidates.note_id
    returning reminder.*
  )
  select * from claimed;
$$;

revoke all on function public.claim_campaign_reminders(date) from public, anon, authenticated;
grant execute on function public.claim_campaign_reminders(date) to service_role;
