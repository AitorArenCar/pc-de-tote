begin;

create or replace function public.campaign_battle_set_stat_stage(
  p_battle_id uuid,
  p_participant_id text,
  p_pokemon_id text,
  p_stat text,
  p_expected_stage integer,
  p_stage integer
)
returns public.campaign_battles
language plpgsql
security definer
set search_path = ''
as $$
declare
  acting_user uuid := auth.uid();
  battle public.campaign_battles%rowtype;
  participant jsonb;
  room_stages jsonb;
  participant_stages jsonb;
  pokemon_stages jsonb;
  current_stage integer;
begin
  if acting_user is null then raise exception 'Authentication required'; end if;
  if p_stat is null or p_stat not in ('atk', 'def', 'spa', 'spd', 'spe') then
    raise exception 'Invalid battle stat';
  end if;
  if p_expected_stage is null or p_expected_stage not between -6 and 6
     or p_stage is null or p_stage not between -6 and 6 then
    raise exception 'Invalid battle stat stage';
  end if;
  if abs(p_stage - p_expected_stage) <> 1 then
    raise exception 'Battle stat stages must change by one';
  end if;

  select * into battle
  from public.campaign_battles
  where id = p_battle_id and status = 'active'
    and (host_user_id = acting_user or acting_user = any(member_user_ids))
  for update;
  if not found then raise exception 'Battle room is not active or accessible'; end if;

  select entry.participant into participant
  from jsonb_array_elements(battle.data->'participants') as entry(participant)
  where entry.participant->>'id' = p_participant_id;
  if participant is null then raise exception 'Battle participant not found'; end if;
  if participant->>'ownerUserId' is distinct from acting_user::text then
    raise exception 'Cannot change another player Pokémon';
  end if;
  if p_pokemon_id is null or participant->>'pokemonId' is distinct from p_pokemon_id then
    raise exception 'Battle Pokémon changed; refresh the battle';
  end if;

  room_stages := coalesce(battle.data->'statStages', '{}'::jsonb);
  participant_stages := coalesce(room_stages->p_participant_id, '{}'::jsonb);
  pokemon_stages := coalesce(participant_stages->p_pokemon_id, '{}'::jsonb);
  if jsonb_typeof(room_stages) is distinct from 'object'
     or jsonb_typeof(participant_stages) is distinct from 'object'
     or jsonb_typeof(pokemon_stages) is distinct from 'object' then
    raise exception 'Invalid stored battle stat stages';
  end if;
  current_stage := coalesce((pokemon_stages->>p_stat)::integer, 0);

  if current_stage = p_stage then return battle; end if;
  if current_stage <> p_expected_stage then
    raise exception 'Battle stat stage changed; refresh the battle';
  end if;

  pokemon_stages := case when p_stage = 0 then pokemon_stages - p_stat
    else pokemon_stages || jsonb_build_object(p_stat, p_stage) end;
  participant_stages := case when pokemon_stages = '{}'::jsonb then participant_stages - p_pokemon_id
    else participant_stages || jsonb_build_object(p_pokemon_id, pokemon_stages) end;
  room_stages := case when participant_stages = '{}'::jsonb then room_stages - p_participant_id
    else room_stages || jsonb_build_object(p_participant_id, participant_stages) end;

  update public.campaign_battles
  set data = case when room_stages = '{}'::jsonb then battle.data - 'statStages'
        else battle.data || jsonb_build_object('statStages', room_stages) end,
      updated_at = clock_timestamp()
  where id = battle.id
  returning * into battle;
  return battle;
end;
$$;

revoke all on function public.campaign_battle_set_stat_stage(uuid, text, text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.campaign_battle_set_stat_stage(uuid, text, text, text, integer, integer)
  to authenticated;

notify pgrst, 'reload schema';
commit;
