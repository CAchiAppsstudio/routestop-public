-- Only already-enrolled Studio gift administrators with MFA may edit active gifts.
-- Existing public read and soft-removal policies remain in force.
grant update (gift, sort_order) on public.studio_gifts to authenticated;

create policy studio_gifts_admin_edit_active on public.studio_gifts
  for update to authenticated
  using (
    removed_at is null
    and (select auth.jwt()->>'aal') = 'aal2'
    and (select exists (select 1 from public.studio_gift_admins where user_id = (select auth.uid())))
  )
  with check (
    removed_at is null
    and (select auth.jwt()->>'aal') = 'aal2'
    and (select exists (select 1 from public.studio_gift_admins where user_id = (select auth.uid())))
  );

create function public.set_studio_gift_priority(gift_id text, recipient_name text, is_priority boolean)
returns boolean language sql security invoker set search_path = ''
as $update$
  with changed as (
    update public.studio_gifts as g
    set gift = jsonb_set(g.gift, '{priority}', to_jsonb(is_priority), true)
    where g.id = gift_id and g.removed_at is null
      and g.gift->>'person' = recipient_name
      and is_priority is not null
    returning g.id
  )
  select exists (select 1 from changed)
$update$;

create function public.move_studio_gift(
  gift_id text, recipient_name text, expected_neighbor_id text, direction integer
)
returns boolean language plpgsql security invoker set search_path = ''
as $move$
declare
  current_rank bigint;
  neighbor_rank bigint;
  neighbor_id text;
begin
  if recipient_name is null or recipient_name not in ('anthony','ludivine')
     or direction is null or direction not in (-1, 1)
     or gift_id is null or expected_neighbor_id is null or gift_id = expected_neighbor_id
     or (select auth.jwt()->>'aal') is distinct from 'aal2'
     or not exists (select 1 from public.studio_gift_admins where user_id = (select auth.uid()))
  then
    return false;
  end if;

  -- Serialize moves within a recipient, keeping lock order independent of the direction.
  perform g.id from public.studio_gifts as g
  where g.removed_at is null and g.gift->>'person' = recipient_name
  order by g.id for update;

  select g.sort_order into current_rank from public.studio_gifts as g
  where g.id = gift_id and g.removed_at is null and g.gift->>'person' = recipient_name;
  if not found then return false; end if;

  select g.id, g.sort_order into neighbor_id, neighbor_rank from public.studio_gifts as g
  where g.removed_at is null and g.gift->>'person' = recipient_name
    and ((direction = -1 and (g.sort_order, g.id) < (current_rank, gift_id))
      or (direction = 1 and (g.sort_order, g.id) > (current_rank, gift_id)))
  order by case when direction = -1 then g.sort_order end desc,
    case when direction = -1 then g.id end desc,
    case when direction = 1 then g.sort_order end asc,
    case when direction = 1 then g.id end asc
  limit 1;

  if not found or neighbor_id is distinct from expected_neighbor_id or neighbor_rank = current_rank then
    return false;
  end if;

  update public.studio_gifts as g
  set sort_order = case when g.id = gift_id then neighbor_rank else current_rank end
  where g.id in (gift_id, neighbor_id) and g.removed_at is null and g.gift->>'person' = recipient_name;
  return found;
end
$move$;

revoke all on function public.set_studio_gift_priority(text, text, boolean) from public, anon, authenticated;
revoke all on function public.move_studio_gift(text, text, text, integer) from public, anon, authenticated;
grant execute on function public.set_studio_gift_priority(text, text, boolean) to authenticated;
grant execute on function public.move_studio_gift(text, text, text, integer) to authenticated;
