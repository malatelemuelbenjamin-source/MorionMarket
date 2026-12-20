-- MorionMarket — Phase 1 storefront read protection.
-- Hides unpublished/suspended storefront documents from other sellers and the
-- public while keeping marketplace store rows readable as before.
-- Additive and safe to re-run. Run after 20261220_smart_storefront.sql.

-- Only published (or default published) non-hidden storefront documents are
-- readable by the public. The owner and the admin can read every document.
-- Service role keeps full access for maintenance scripts.
create or replace view public.storefront_docs
with (security_barrier = true) as
select s.id as store_id, s.slug, s.storefront
from public.stores s
where (
  (coalesce(s.storefront ->> 'status', 'published') = 'published' and not s.hidden)
  or lower(coalesce(s.owner_email, '')) = lower(coalesce(auth.jwt() ->> 'email', ''))
  or public.is_admin()
  or coalesce(auth.role(), '') = 'service_role'
);

revoke all on public.storefront_docs from public;
revoke all on public.storefront_docs from anon, authenticated;
grant select on public.storefront_docs to anon, authenticated, service_role;

-- Remove direct read access to the raw storefront column, then give back
-- read access to every other store column (marketplace keeps working).
revoke select on public.stores from anon, authenticated;
revoke select (storefront) on public.stores from anon, authenticated;
grant select (
  id, name, cat, town, barangay, tagline, phone, photo, featured, hidden,
  paused, rating, owner_email, created_at, verified, verify, photos,
  open_time, close_time, slug
) on public.stores to anon, authenticated;

notify pgrst, 'reload schema';
