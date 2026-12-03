-- Move one gift to a position on the same list, as a single transaction.
-- The caller sends the order it saw so a stale screen cannot undo another edit.
create function public.reorder_studio_gift(
  gift_id text, recipient_name text, expected_order text[], target_position integer
)
returns boolean language plpgsql security invoker set search_path = ''
as $reorder$
declare
  current_order text[];
  slots bigint[];
  remaining text[];
  rearranged text[];
begin
  if recipient_name is null or recipient_name not in ('anthony','ludivine')
     or gift_id is null or target_position is null or expected_order is null
     or target_position < 1 or target_position > cardinality(expected_order)
     or (select auth.jwt()->>'aal') is distinct from 'aal2'
     or not exists (select 1 from public.studio_gift_admins where user_id = (select auth.uid()))
  then
    return false;
  end if;

  perform g.id from public.studio_gifts as g
  where g.removed_at is null and g.gift->>'person' = recipient_name
  order by g.id for update;

  select array_agg(g.id order by g.sort_order, g.id),
         array_agg(g.sort_order order by g.sort_order, g.id)
    into current_order, slots
  from public.studio_gifts as g
  where g.removed_at is null and g.gift->>'person' = recipient_name;

  if current_order is distinct from expected_order or array_position(current_order, gift_id) is null then
    return false;
  end if;

  if array_position(current_order, gift_id) = target_position then return true; end if;
  -- The live list uses unique order numbers. Do not silently mis-order tied slots.
  if (select count(distinct value) from unnest(slots) as ordered(value)) <> cardinality(slots) then
    return false;
  end if;

  remaining := array_remove(current_order, gift_id);
  rearranged := remaining[1:target_position-1] || array[gift_id]
    || remaining[target_position:cardinality(remaining)];

  update public.studio_gifts as g
  set sort_order = slots[rank.index::integer]
  from unnest(rearranged) with ordinality as rank(id, index)
  where g.id = rank.id and g.removed_at is null and g.gift->>'person' = recipient_name
    and g.sort_order is distinct from slots[rank.index::integer];

  return found;
end
$reorder$;

revoke all on function public.reorder_studio_gift(text, text, text[], integer) from public, anon, authenticated;
grant execute on function public.reorder_studio_gift(text, text, text[], integer) to authenticated;
