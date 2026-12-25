-- Additive: full admin delete access for rider and driver applications.
-- The admin could already read and update every application, but there was no
-- DELETE policy, so removing a declined or duplicate application stayed local
-- and the row came back on the next dashboard refresh.
-- Safe to re-run: policies are dropped first. No table, column or row is changed.

drop policy if exists "riders admin delete" on public.riders;
create policy "riders admin delete" on public.riders
  for delete using (public.is_admin());

drop policy if exists "drivers admin delete" on public.drivers;
create policy "drivers admin delete" on public.drivers
  for delete using (public.is_admin());

notify pgrst, 'reload schema';
