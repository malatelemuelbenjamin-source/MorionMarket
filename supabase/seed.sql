-- MorionMarket — starter content.
-- Run this after schema.sql.
--
-- The market starts empty on purpose. Every store, product, rider and driver
-- comes from a real person, and the admin approves the request first.
-- No sample store is shipped with the site.
-- This file sets the site words, and removes the old sample rows if an
-- earlier version of this file was run before.

insert into public.site_settings (id, data) values (1, jsonb_build_object(
  'brand', 'MorionMarket',
  'badge', '🎭 Marinduque · 6 towns · low budget',
  'headline', 'Murang merkado,',
  'headline2', 'online na.',
  'sub', 'MorionMarket is the low-budget market of Marinduque. Find karinderias, sari-sari stores, fish stalls, bakeries, hardware and home services from Boac to Torrijos. Order straight from the suki, pay via GCash or cash, and let a rider bring it home.',
  'accent', '#b0202f',
  'price', 200,
  'riderPrice', 100,
  'gcash', '',
  'promoOn', false,
  'promo', 'Store owners pay ₱200 a month for a storefront. COM Rider and COM Sakay drivers pay ₱100 a month.',
  'heroPhotos', jsonb_build_array(
    'https://upload.wikimedia.org/wikipedia/commons/thumb/1/1b/Moriones_of_Marinduque.jpg/1280px-Moriones_of_Marinduque.jpg',
    'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c7/Marinduque_1.JPG/1280px-Marinduque_1.JPG',
    'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/Poctoy_Pier_2014.jpg/1280px-Poctoy_Pier_2014.jpg'),
  'dealText', '',
  'dealOld', 0,
  'dealPrice', 0
))
on conflict (id) do update set data = excluded.data, updated_at = now();

-- Remove the old sample rows. Safe to run again: the ids and emails are fixed.
-- Products, reviews and favorites go with the store rows.
delete from public.stores where id in ('s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8', 's9', 's10');
delete from public.store_requests where id in ('r1', 'r2');
delete from public.riders where email in ('ronnie@morion.market', 'rider2@example.com');
delete from public.drivers where email in ('tessie@morion.market', 'driver2@example.com');
delete from public.deliveries where id in ('d1', 'd2');
delete from public.rides where id in ('k1', 'k2');
