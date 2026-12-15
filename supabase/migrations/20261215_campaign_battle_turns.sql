create or replace function public.campaign_battle_next_turn(
  p_battle_id uuid,
  p_expected_turn_id text,
  p_next_turn_id text
)
returns public.campaign_battles
language plpgsql
security definer
set search_path = ''
as $$
declare
  battle public.campaign_battles%rowtype;
  stored_turn_id text;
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

  stored_turn_id := nullif(battle.data->>'turnParticipantId', '');
  if stored_turn_id is not null
     and exists (
       select 1
       from jsonb_array_elements(coalesce(battle.data->'participants', '[]'::jsonb)) as entry(participant)
       where entry.participant->>'id' = stored_turn_id
     )
     and stored_turn_id is distinct from p_expected_turn_id then
    raise exception 'Turn changed; refresh the battle';
  end if;

  if not exists (
    select 1
    from jsonb_array_elements(coalesce(battle.data->'participants', '[]'::jsonb)) as entry(participant)
    where entry.participant->>'id' = p_expected_turn_id
  ) then
    raise exception 'Current turn participant is no longer in battle';
  end if;
  if auth.uid() <> battle.host_user_id and not exists (
    select 1
    from jsonb_array_elements(coalesce(battle.data->'participants', '[]'::jsonb)) as entry(participant)
    where entry.participant->>'id' = p_expected_turn_id
      and entry.participant->>'ownerUserId' = auth.uid()::text
  ) then
    raise exception 'Only the current Pokémon owner can advance the turn';
  end if;
  if p_next_turn_id is null or p_next_turn_id = p_expected_turn_id or not exists (
    select 1
    from jsonb_array_elements(coalesce(battle.data->'participants', '[]'::jsonb)) as entry(participant)
    where entry.participant->>'id' = p_next_turn_id
  ) then
    raise exception 'Next turn participant is not in battle';
  end if;

  update public.campaign_battles
  set data = jsonb_set(
        coalesce(battle.data, '{}'::jsonb),
        '{turnParticipantId}',
        to_jsonb(p_next_turn_id),
        true
      ),
      updated_at = clock_timestamp()
  where id = battle.id
  returning * into updated_battle;
  return updated_battle;
end;
$$;

revoke all on function public.campaign_battle_next_turn(uuid, text, text)
  from public, anon, authenticated;
grant execute on function public.campaign_battle_next_turn(uuid, text, text)
  to authenticated;
