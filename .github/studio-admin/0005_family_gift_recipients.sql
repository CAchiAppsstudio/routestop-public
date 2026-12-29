-- Extend the family catalogue without changing its row policies or privileges.
alter table public.studio_gifts
  drop constraint studio_gifts_content,
  add constraint studio_gifts_content check (
    jsonb_typeof(gift) = 'object'
    and coalesce(gift->>'person' in ('anthony', 'ludivine', 'arthur', 'robin'), false)
    and coalesce(char_length(btrim(gift->>'title')) between 1 and 150, false)
    and coalesce(char_length(btrim(gift->>'merchant')) between 1 and 250, false)
    and coalesce(char_length(btrim(gift->>'category')) between 1 and 60, false)
    and coalesce(gift->>'url' ~ '^https://[^/@[:space:]]+(/|[?#]|$)', false)
    and char_length(gift->>'url') <= 2000
    and coalesce(char_length(gift->>'description'), 0) <= 1000
  );

-- Move one gift to a position on the same list, as a single transaction.
-- The caller sends the order it saw so a stale screen cannot undo another edit.
create or replace function public.reorder_studio_gift(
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
  if recipient_name is null or recipient_name not in ('anthony','ludivine','arthur','robin')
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
