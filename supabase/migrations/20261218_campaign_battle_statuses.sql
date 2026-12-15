begin;

create table public.campaign_battle_statuses (
  battle_id uuid not null references public.campaign_battles(id) on delete cascade,
  participant_id text not null,
  pokemon_id text not null,
  condition text not null check (condition in ('sleep', 'freeze', 'burn', 'poison', 'toxic', 'paralysis')),
  turns_left integer not null check (turns_left > 0),
  primary key (battle_id, participant_id, pokemon_id, condition)
);

alter table public.campaign_battle_statuses enable row level security;
revoke all on public.campaign_battle_statuses from public, anon, authenticated;

-- Only the condition identifiers are included in room data and realtime updates.
create function public.campaign_battle_project_statuses()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  visible_statuses jsonb;
begin
  delete from public.campaign_battle_statuses as status
  where status.battle_id = new.id
    and (new.status <> 'active' or not exists (
      select 1
      from jsonb_array_elements(new.data->'participants') as entry(participant)
      where entry.participant->>'id' = status.participant_id
        and entry.participant->>'pokemonId' = status.pokemon_id
    ));

  select jsonb_object_agg(participant_id, conditions) into visible_statuses
  from (
    select participant_id, jsonb_agg(condition order by condition) as conditions
    from public.campaign_battle_statuses
    where battle_id = new.id
    group by participant_id
  ) as statuses;
  new.data := new.data - 'participantStatuses';
  if visible_statuses is not null then
    new.data := new.data || jsonb_build_object('participantStatuses', visible_statuses);
  end if;
  return new;
end;
$$;

revoke all on function public.campaign_battle_project_statuses() from public, anon, authenticated;

create trigger campaign_battle_project_statuses
before insert or update on public.campaign_battles
for each row execute function public.campaign_battle_project_statuses();

create function public.campaign_battle_set_status(
  p_battle_id uuid,
  p_participant_id text,
  p_pokemon_id text,
  p_condition text,
  p_turns integer
)
returns public.campaign_battles
language plpgsql
security definer
set search_path = ''
as $$
declare
  acting_user uuid := auth.uid();
  battle public.campaign_battles%rowtype;
  target jsonb;
  acting_side text;
begin
  select * into battle
  from public.campaign_battles
  where id = p_battle_id and status = 'active'
    and (host_user_id = acting_user or acting_user = any(member_user_ids))
  for update;
  if not found then raise exception 'Battle room is not active or accessible'; end if;

  select entry.participant into target
  from jsonb_array_elements(battle.data->'participants') as entry(participant)
  where entry.participant->>'id' = p_participant_id
    and entry.participant->>'pokemonId' = p_pokemon_id;

  acting_side := coalesce(battle.team_assignments->>acting_user::text,
    case when battle.host_user_id = acting_user then 'master' else 'policia' end);
  if target is null or target->>'ownerUserId' = acting_user::text
    or not coalesce(target->>'side' in ('master', 'policia') and target->>'side' <> acting_side, false) then
    raise exception 'Only the opposing team can apply a status to this Pokémon';
  end if;
  if p_turns is null or p_turns < 1 then
    raise exception 'Status duration must be a positive number of turns';
  end if;

  insert into public.campaign_battle_statuses (battle_id, participant_id, pokemon_id, condition, turns_left)
  values (battle.id, p_participant_id, p_pokemon_id, p_condition, p_turns)
  on conflict (battle_id, participant_id, pokemon_id, condition)
  do update set turns_left = excluded.turns_left;

  update public.campaign_battles set updated_at = clock_timestamp()
  where id = battle.id returning * into battle;
  return battle;
end;
$$;

-- Keep the existing turn validation and row lock as the entry point to each tick.
alter function public.campaign_battle_advance_round_turn(uuid, text, text, bigint)
  rename to campaign_battle_advance_round_turn_internal;
revoke all on function public.campaign_battle_advance_round_turn_internal(uuid, text, text, bigint)
  from public, anon, authenticated;

create function public.campaign_battle_advance_turn_with_statuses(
  p_battle_id uuid,
  p_expected_turn_id text,
  p_next_turn_id text,
  p_expected_sequence bigint
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  battle public.campaign_battles%rowtype;
  cured jsonb;
  ongoing jsonb;
begin
  battle := public.campaign_battle_advance_round_turn_internal(
    p_battle_id, p_expected_turn_id, p_next_turn_id, p_expected_sequence
  );

  with expired as (
    delete from public.campaign_battle_statuses
    where battle_id = battle.id and participant_id = p_expected_turn_id and turns_left = 1
    returning condition
  )
  select jsonb_agg(condition order by condition) into cured from expired;

  with ticked as (
    update public.campaign_battle_statuses
    set turns_left = turns_left - 1
    where battle_id = battle.id and participant_id = p_expected_turn_id
    returning condition
  )
  select jsonb_agg(condition order by condition) into ongoing from ticked;

  if cured is not null then
    update public.campaign_battles set updated_at = clock_timestamp()
    where id = battle.id returning * into battle;
  end if;

  return jsonb_build_object(
    'room', to_jsonb(battle),
    'cured', coalesce(cured, '[]'::jsonb),
    'ongoing', coalesce(ongoing, '[]'::jsonb)
  );
end;
$$;

create function public.campaign_battle_advance_round_turn(
  p_battle_id uuid,
  p_expected_turn_id text,
  p_next_turn_id text,
  p_expected_sequence bigint
)
returns public.campaign_battles
language sql
security definer
set search_path = ''
as $$
  select jsonb_populate_record(null::public.campaign_battles,
    public.campaign_battle_advance_turn_with_statuses(
      p_battle_id, p_expected_turn_id, p_next_turn_id, p_expected_sequence
    )->'room')
$$;

create or replace function public.campaign_battle_next_turn(
  p_battle_id uuid,
  p_expected_turn_id text,
  p_next_turn_id text
)
returns public.campaign_battles
language sql
security definer
set search_path = ''
as $$
  select public.campaign_battle_advance_round_turn(p_battle_id, p_expected_turn_id, p_next_turn_id, null)
$$;

revoke all on function public.campaign_battle_set_status(uuid, text, text, text, integer)
  from public, anon, authenticated;
revoke all on function public.campaign_battle_advance_turn_with_statuses(uuid, text, text, bigint)
  from public, anon, authenticated;
revoke all on function public.campaign_battle_advance_round_turn(uuid, text, text, bigint)
  from public, anon, authenticated;

grant execute on function public.campaign_battle_set_status(uuid, text, text, text, integer)
  to authenticated;
grant execute on function public.campaign_battle_advance_turn_with_statuses(uuid, text, text, bigint)
  to authenticated;
grant execute on function public.campaign_battle_advance_round_turn(uuid, text, text, bigint)
  to authenticated;

notify pgrst, 'reload schema';
commit;
