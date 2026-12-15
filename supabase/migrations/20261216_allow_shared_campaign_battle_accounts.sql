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
  from unnest(p_user_ids) as invited(user_id)
  left join auth.users as u on u.id = invited.user_id;
$$;

revoke all on function public.campaign_battle_accounts_allowed(uuid[]) from public, anon;
grant execute on function public.campaign_battle_accounts_allowed(uuid[]) to authenticated;

notify pgrst, 'reload schema';
commit;
