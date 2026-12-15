create or replace function public.campaign_battle_replace_participant(
  p_battle_id uuid,
  p_participant_id text,
  p_pokemon_id text
)
returns public.campaign_battles
language plpgsql
security definer
set search_path = ''
as $$
declare
  battle public.campaign_battles%rowtype;
  current_participant jsonb;
  pokemon jsonb;
  replacement jsonb;
  participants jsonb;
  side text;
  speed numeric;
  roll numeric;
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

  select entry.participant into current_participant
  from jsonb_array_elements(coalesce(battle.data->'participants', '[]'::jsonb)) as entry(participant)
  where entry.participant->>'id' = p_participant_id;
  if current_participant is null then raise exception 'Battle participant not found'; end if;
  if current_participant->>'ownerUserId' is distinct from auth.uid()::text then
    raise exception 'Cannot change another player Pokémon';
  end if;

  side := current_participant->>'side';
  if side not in ('policia', 'master') then raise exception 'Invalid battle team'; end if;
  if side is distinct from coalesce(
    battle.team_assignments ->> (auth.uid()::text),
    case when auth.uid() = battle.host_user_id then 'master' else 'policia' end
  ) then
    raise exception 'Your assigned team has changed; refresh the battle';
  end if;

  select entry_row.entry into pokemon
  from public.poke_boxes as box
  cross join lateral jsonb_array_elements(coalesce(box.data->'entries', '[]'::jsonb)) as entry_row(entry)
  where box.user_id = auth.uid()
    and entry_row.entry->>'id' = p_pokemon_id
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

  if exists (
    select 1
    from jsonb_array_elements(coalesce(battle.data->'participants', '[]'::jsonb)) as entry(participant)
    where entry.participant->>'id' <> p_participant_id
      and entry.participant->>'pokemonId' = p_pokemon_id
  ) then
    raise exception 'Este Pokémon ya está en la batalla';
  end if;

  speed := coalesce(nullif(pokemon #>> '{stats,spe}', '')::numeric, 0);
  roll := coalesce(nullif(current_participant->>'roll', '')::numeric, 0);
  replacement := jsonb_build_object(
    'id', current_participant->>'id',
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

  select coalesce(jsonb_agg(
    case
      when entry.participant->>'id' = p_participant_id then replacement
      else entry.participant
    end
    order by entry.ordinality
  ), '[]'::jsonb)
  into participants
  from jsonb_array_elements(coalesce(battle.data->'participants', '[]'::jsonb))
    with ordinality as entry(participant, ordinality);

  update public.campaign_battles
  set data = jsonb_set(battle.data, '{participants}', participants),
      updated_at = clock_timestamp()
  where id = battle.id
  returning * into updated_battle;
  return updated_battle;
end;
$$;

revoke all on function public.campaign_battle_replace_participant(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.campaign_battle_replace_participant(uuid, text, text)
  to authenticated;
