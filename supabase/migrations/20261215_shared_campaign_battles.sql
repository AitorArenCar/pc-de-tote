begin;

create or replace function public.campaign_battle_accounts_allowed(p_user_ids uuid[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select cardinality(p_user_ids) = count(u.id)
    and cardinality(p_user_ids) = count(distinct invited.user_id)
    and coalesce(bool_and(
      lower(split_part(u.email, '@', 1)) like 'aitorarencar%'
    ), false)
  from unnest(p_user_ids) as invited(user_id)
  left join auth.users as u on u.id = invited.user_id;
$$;

revoke all on function public.campaign_battle_accounts_allowed(uuid[]) from public, anon;
grant execute on function public.campaign_battle_accounts_allowed(uuid[]) to authenticated;

create table if not exists public.campaign_battles (
  id uuid primary key default gen_random_uuid(),
  host_user_id uuid not null references auth.users(id) on delete cascade,
  member_user_ids uuid[] not null default '{}',
  host_email text not null default '',
  team_assignments jsonb not null default '{}'::jsonb,
  data jsonb not null default '{"participants":[]}'::jsonb,
  status text not null default 'active' check (status in ('active', 'closed')),
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  check (not (host_user_id = any(member_user_ids))),
  check (cardinality(member_user_ids) > 0),
  check (jsonb_typeof(team_assignments) = 'object'),
  check (jsonb_typeof(data->'participants') is not distinct from 'array')
);

alter table public.campaign_battles
  add column if not exists team_assignments jsonb not null default '{}'::jsonb;

update public.campaign_battles as battle
set team_assignments = jsonb_build_object(battle.host_user_id::text, 'master')
  || coalesce((
    select jsonb_object_agg(member.user_id::text, 'policia')
    from unnest(battle.member_user_ids) as member(user_id)
  ), '{}'::jsonb)
where battle.team_assignments = '{}'::jsonb;

create index if not exists campaign_battles_member_user_ids_idx
  on public.campaign_battles using gin (member_user_ids);

alter table public.campaign_battles enable row level security;

revoke all on public.campaign_battles from public, anon, authenticated;
grant select, insert, update on public.campaign_battles to authenticated;

create or replace function public.campaign_battle_assignments_allowed(
  p_host_user_id uuid,
  p_member_user_ids uuid[],
  p_team_assignments jsonb
)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  expected_user_ids uuid[] := array_append(p_member_user_ids, p_host_user_id);
  assignment_count integer;
begin
  if jsonb_typeof(p_team_assignments) is distinct from 'object' then
    return false;
  end if;
  select count(*) into assignment_count from jsonb_object_keys(p_team_assignments);
  if assignment_count <> cardinality(expected_user_ids) then
    return false;
  end if;
  if exists (
    select 1
    from jsonb_each_text(p_team_assignments) as assignment(user_id, side)
    where not exists (
      select 1
      from unnest(expected_user_ids) as member(user_id)
      where member.user_id::text = assignment.user_id
    )
       or assignment.side not in ('policia', 'master')
  ) then
    return false;
  end if;
  return not exists (
    select 1
    from unnest(expected_user_ids) as member(user_id)
    where (p_team_assignments ->> (member.user_id::text)) not in ('policia', 'master')
  );
end;
$$;

drop policy if exists campaign_battles_select_members on public.campaign_battles;
create policy campaign_battles_select_members on public.campaign_battles
  for select to authenticated
  using (auth.uid() = host_user_id or auth.uid() = any(member_user_ids));

drop policy if exists campaign_battles_insert_host on public.campaign_battles;
create policy campaign_battles_insert_host on public.campaign_battles
  for insert to authenticated
  with check (
    auth.uid() = host_user_id
    and not (auth.uid() = any(member_user_ids))
    and cardinality(member_user_ids) > 0
    and public.campaign_battle_accounts_allowed(array_append(member_user_ids, host_user_id))
    and public.campaign_battle_assignments_allowed(host_user_id, member_user_ids, team_assignments)
    and status = 'active'
  );

drop policy if exists campaign_battles_update_host on public.campaign_battles;
create policy campaign_battles_update_host on public.campaign_battles
  for update to authenticated
  using (auth.uid() = host_user_id)
  with check (
    auth.uid() = host_user_id
    and cardinality(member_user_ids) > 0
    and public.campaign_battle_accounts_allowed(array_append(member_user_ids, host_user_id))
    and public.campaign_battle_assignments_allowed(host_user_id, member_user_ids, team_assignments)
  );

create or replace function public.campaign_battle_set_teams(
  p_battle_id uuid,
  p_team_assignments jsonb
)
returns public.campaign_battles
language plpgsql
security definer
set search_path = ''
as $$
declare
  battle public.campaign_battles%rowtype;
  participants jsonb;
  updated_battle public.campaign_battles%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into battle
  from public.campaign_battles
  where id = p_battle_id and status = 'active'
  for update;
  if not found then raise exception 'Battle room is not active'; end if;
  if auth.uid() <> battle.host_user_id then raise exception 'Only the Master can assign teams'; end if;
  if not public.campaign_battle_assignments_allowed(
    battle.host_user_id,
    battle.member_user_ids,
    p_team_assignments
  ) then
    raise exception 'Invalid team assignments';
  end if;

  select coalesce(jsonb_agg(
    case
      when p_team_assignments ? (entry.participant->>'ownerUserId')
        then entry.participant || jsonb_build_object(
          'side',
          p_team_assignments->>(entry.participant->>'ownerUserId')
        )
      else entry.participant
    end
    order by entry.ordinal
  ), '[]'::jsonb) into participants
  from jsonb_array_elements(coalesce(battle.data->'participants', '[]'::jsonb))
    with ordinality as entry(participant, ordinal);

  if exists (
    select 1
    from jsonb_array_elements(participants) as entry(participant)
    where entry.participant->>'side' = 'policia'
      and entry.participant->>'ownerUserId' is not null
    group by entry.participant->>'ownerUserId', entry.participant->>'pokemonId'
    having count(*) > 1
  ) then
    raise exception 'Quita los Pokémon duplicados antes de asignar este jugador a Policía';
  end if;

  update public.campaign_battles
  set team_assignments = p_team_assignments,
      data = jsonb_set(battle.data, '{participants}', participants),
      updated_at = clock_timestamp()
  where id = battle.id
  returning * into updated_battle;
  return updated_battle;
end;
$$;

create or replace function public.campaign_battle_add_participant(
  p_battle_id uuid,
  p_participant jsonb
)
returns public.campaign_battles
language plpgsql
security definer
set search_path = ''
as $$
declare
  battle public.campaign_battles%rowtype;
  pokemon jsonb;
  participant jsonb;
  side text;
  speed numeric;
  roll numeric;
  updated_battle public.campaign_battles%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if jsonb_typeof(p_participant) is distinct from 'object' then
    raise exception 'Invalid battle participant';
  end if;

  select * into battle
  from public.campaign_battles
  where id = p_battle_id and status = 'active'
  for update;
  if not found then raise exception 'Battle room is not active'; end if;
  if auth.uid() <> battle.host_user_id
     and not (auth.uid() = any(battle.member_user_ids)) then
    raise exception 'Not a battle member';
  end if;

  side := coalesce(
    battle.team_assignments ->> (auth.uid()::text),
    case when auth.uid() = battle.host_user_id then 'master' else 'policia' end
  );
  if side not in ('policia', 'master') then raise exception 'No team assigned'; end if;

  select entry_row.entry into pokemon
  from public.poke_boxes as box
  cross join lateral jsonb_array_elements(coalesce(box.data->'entries', '[]'::jsonb)) as entry_row(entry)
  where box.user_id = auth.uid()
    and entry_row.entry->>'id' = p_participant->>'pokemonId'
  limit 1;
  if pokemon is null then raise exception 'El Pokémon no pertenece a esta cuenta'; end if;
  if side = 'policia'
     and coalesce(pokemon->>'inTeam' = 'true', false) is false
     and (
       nullif(pokemon->>'linkGroupId', '') is null
       or not exists (
         select 1
         from public.poke_boxes as box
         cross join lateral jsonb_array_elements(coalesce(box.data->'entries', '[]'::jsonb)) as entry_row(entry)
         where box.user_id = auth.uid()
           and entry_row.entry->>'linkGroupId' = pokemon->>'linkGroupId'
           and entry_row.entry->>'inTeam' = 'true'
       )
     ) then
    raise exception 'El Pokémon no está en el equipo activo ni enlazado a uno';
  end if;

  if side = 'policia' and exists (
    select 1
    from jsonb_array_elements(battle.data->'participants') as current_entry(participant)
    where current_entry.participant->>'ownerUserId' = auth.uid()::text
      and current_entry.participant->>'pokemonId' = pokemon->>'id'
      and current_entry.participant->>'side' = 'policia'
  ) then
    raise exception 'Este Pokémon ya está añadido a tu equipo';
  end if;

  if coalesce(p_participant->>'roll', '') !~ '^[0-9]+([.][0-9]+)?$' then
    raise exception 'Invalid speed roll';
  end if;
  speed := coalesce(nullif(pokemon #>> '{stats,spe}', '')::numeric, 0);
  roll := (p_participant->>'roll')::numeric;
  participant := jsonb_build_object(
    'id', gen_random_uuid()::text,
    'ownerUserId', auth.uid()::text,
    'side', side,
    'pokemonId', pokemon->>'id',
    'nickname', coalesce(nullif(btrim(pokemon->>'nickname'), ''), ''),
    'realName', upper(substr(coalesce(pokemon->>'name', 'pokémon'), 1, 1))
      || substr(coalesce(pokemon->>'name', 'pokémon'), 2),
    'name', pokemon->>'name',
    'dexId', pokemon->'dexId',
    'sprite', case
      when pokemon->>'shiny' = 'true'
        then coalesce(nullif(pokemon->>'spriteShiny', ''), nullif(pokemon->>'sprite_shiny', ''), pokemon->>'sprite', '')
      else coalesce(pokemon->>'sprite', '')
    end,
    'speed', speed,
    'roll', roll,
    'total', speed + roll
  );

  update public.campaign_battles
  set data = jsonb_set(
        battle.data,
        '{participants}',
        coalesce(battle.data->'participants', '[]'::jsonb) || jsonb_build_array(participant)
      ),
      updated_at = clock_timestamp()
  where id = battle.id
  returning * into updated_battle;
  return updated_battle;
end;
$$;

create or replace function public.campaign_battle_remove_participant(
  p_battle_id uuid,
  p_participant_id text
)
returns public.campaign_battles
language plpgsql
security definer
set search_path = ''
as $$
declare
  battle public.campaign_battles%rowtype;
  current_participant jsonb;
  remaining_participants jsonb;
  updated_battle public.campaign_battles%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into battle
  from public.campaign_battles
  where id = p_battle_id and status = 'active'
  for update;
  if not found then raise exception 'Battle room is not active'; end if;
  if auth.uid() <> battle.host_user_id
     and not (auth.uid() = any(battle.member_user_ids)) then
    raise exception 'Not a battle member';
  end if;

  select current_entry.participant into current_participant
  from jsonb_array_elements(battle.data->'participants') as current_entry(participant)
  where current_entry.participant->>'id' = p_participant_id;
  if current_participant is null then raise exception 'Battle participant not found'; end if;
  if auth.uid() <> battle.host_user_id
     and current_participant->>'ownerUserId' is distinct from auth.uid()::text then
    raise exception 'Cannot remove another player Pokémon';
  end if;

  select coalesce(jsonb_agg(current_entry.participant), '[]'::jsonb) into remaining_participants
  from jsonb_array_elements(battle.data->'participants') as current_entry(participant)
  where current_entry.participant->>'id' <> p_participant_id;

  update public.campaign_battles
  set data = jsonb_set(battle.data, '{participants}', remaining_participants),
      updated_at = clock_timestamp()
  where id = battle.id
  returning * into updated_battle;
  return updated_battle;
end;
$$;

revoke all on function public.campaign_battle_assignments_allowed(uuid, uuid[], jsonb) from public, anon;
grant execute on function public.campaign_battle_assignments_allowed(uuid, uuid[], jsonb) to authenticated;
revoke all on function public.campaign_battle_set_teams(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.campaign_battle_set_teams(uuid, jsonb) to authenticated;
revoke all on function public.campaign_battle_add_participant(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.campaign_battle_remove_participant(uuid, text) from public, anon, authenticated;
grant execute on function public.campaign_battle_add_participant(uuid, jsonb) to authenticated;
grant execute on function public.campaign_battle_remove_participant(uuid, text) to authenticated;

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'campaign_battles'
  ) then
    alter publication supabase_realtime add table public.campaign_battles;
  end if;
end;
$$;

notify pgrst, 'reload schema';
commit;
