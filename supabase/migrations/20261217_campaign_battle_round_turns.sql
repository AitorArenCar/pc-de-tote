begin;

create or replace function public.campaign_battle_advance_round_turn(
  p_battle_id uuid,
  p_expected_turn_id text,
  p_next_turn_id text,
  p_expected_sequence bigint
)
returns public.campaign_battles
language plpgsql
security definer
set search_path = ''
as $$
declare
  acting_user uuid := auth.uid();
  battle public.campaign_battles%rowtype;
  participant_ids text[];
  effective_speeds numeric[];
  acted_ids text[];
  current_turn_id text;
  next_turn_id text;
  turn_round bigint;
  turn_sequence bigint;
begin
  if acting_user is null then raise exception 'Authentication required'; end if;

  select * into battle
  from public.campaign_battles
  where id = p_battle_id and status = 'active'
    and (host_user_id = acting_user or acting_user = any(member_user_ids))
  for update;
  if not found then raise exception 'Battle room is not active or accessible'; end if;

  turn_sequence := coalesce((battle.data->>'turnSequence')::bigint, 0);
  if p_expected_sequence is not null and p_expected_sequence <> turn_sequence then
    raise exception using errcode = '40001', message = 'Turn sequence changed; refresh the battle';
  end if;

  select array_agg(entry.participant->>'id' order by entry.ordinality),
         array_agg(
           coalesce(nullif(entry.participant->>'total', '')::numeric, 0)
           + coalesce((battle.data #>> array[
               'statStages', entry.participant->>'id', entry.participant->>'pokemonId', 'spe'
             ])::integer, 0)
           order by entry.ordinality
         )
    into participant_ids, effective_speeds
  from jsonb_array_elements(battle.data->'participants')
    with ordinality as entry(participant, ordinality)
  where entry.participant->>'id' is not null;
  if coalesce(cardinality(participant_ids), 0) < 2 then
    raise exception 'The battle needs at least two Pokémon';
  end if;

  turn_round := coalesce((battle.data->>'turnRound')::bigint, 1);
  current_turn_id := nullif(battle.data->>'turnParticipantId', '');
  acted_ids := array(
    select id
    from jsonb_array_elements_text(coalesce(battle.data->'actedParticipantIds', '[]'::jsonb))
      with ordinality as acted(id, position)
    where id = any(participant_ids)
    order by position
  );
  -- The active Pokémon may all have acted if the last unacted Pokémon was removed.
  if participant_ids <@ acted_ids then
    turn_round := turn_round + 1;
    acted_ids := '{}'::text[];
    current_turn_id := null;
  end if;

  if current_turn_id is null or not (current_turn_id = any(participant_ids))
     or current_turn_id = any(acted_ids) then
    select candidate.id into current_turn_id
    from unnest(participant_ids, effective_speeds) with ordinality as candidate(id, speed, position)
    where not (candidate.id = any(acted_ids))
    order by candidate.speed desc, (candidate.id = p_expected_turn_id) desc nulls last, candidate.position
    limit 1;
  end if;

  if current_turn_id is distinct from p_expected_turn_id then
    raise exception using errcode = '40001', message = 'Current turn changed; refresh the battle';
  end if;
  if acting_user <> battle.host_user_id and not exists (
    select 1
    from jsonb_array_elements(battle.data->'participants') as entry(participant)
    where entry.participant->>'id' = current_turn_id
      and entry.participant->>'ownerUserId' = acting_user::text
  ) then
    raise exception 'Only the current Pokémon owner can advance the turn';
  end if;

  acted_ids := array_append(acted_ids, current_turn_id);
  if participant_ids <@ acted_ids then
    turn_round := turn_round + 1;
    acted_ids := '{}'::text[];
  end if;

  select candidate.id into next_turn_id
  from unnest(participant_ids, effective_speeds) with ordinality as candidate(id, speed, position)
  where not (candidate.id = any(acted_ids))
  order by candidate.speed desc, (candidate.id = p_next_turn_id) desc nulls last, candidate.position
  limit 1;

  update public.campaign_battles
  set data = battle.data || jsonb_build_object(
        'turnParticipantId', next_turn_id,
        'turnRound', turn_round,
        'actedParticipantIds', to_jsonb(acted_ids),
        'turnSequence', turn_sequence + 1
      ),
      updated_at = clock_timestamp()
  where id = battle.id
  returning * into battle;
  return battle;
end;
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

revoke all on function public.campaign_battle_advance_round_turn(uuid, text, text, bigint)
  from public, anon, authenticated;
grant execute on function public.campaign_battle_advance_round_turn(uuid, text, text, bigint)
  to authenticated;

revoke all on function public.campaign_battle_next_turn(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.campaign_battle_next_turn(uuid, text, text)
  to authenticated;

notify pgrst, 'reload schema';
commit;
