-- MorionMarket — sample content for Marinduque.
-- Run this after schema.sql. It is example data from real towns and barangays.
-- Delete or edit any row later from the admin dashboard.

insert into public.site_settings (id, data) values (1, jsonb_build_object(
  'brand', 'MorionMarket',
  'badge', '🎭 Marinduque · 6 towns · low budget',
  'headline', 'Murang merkado,',
  'headline2', 'online na.',
  'sub', 'MorionMarket is the low-budget market of Marinduque. Find karinderias, sari-sari stores, fish stalls, bakeries, hardware and home services from Boac to Torrijos. Order straight from the suki, pay via GCash or cash, and let a rider bring it home.',
  'accent', '#b0202f',
  'price', 99,
  'gcash', '0917 000 0000',
  'promoOn', true,
  'promo', '🎉 Opening month: first 100 sellers get their first month free. Membership is only ₱99 a month.',
  'heroPhotos', jsonb_build_array(
    'https://upload.wikimedia.org/wikipedia/commons/thumb/1/1b/Moriones_of_Marinduque.jpg/1280px-Moriones_of_Marinduque.jpg',
    'https://upload.wikimedia.org/wikipedia/commons/thumb/c/c7/Marinduque_1.JPG/1280px-Marinduque_1.JPG',
    'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/Poctoy_Pier_2014.jpg/1280px-Poctoy_Pier_2014.jpg'),
  'dealText', 'Fresh catch of the day from Gasan Fish Port',
  'dealOld', 140,
  'dealPrice', 99
))
on conflict (id) do update set data = excluded.data, updated_at = now();

insert into public.stores (id, name, cat, town, barangay, tagline, phone, photo, featured, hidden, paused, rating, owner_email) values
  ('s1', 'Aling Nena Karnehan', 'meat', 'Boac', 'San Miguel', 'Fresh pork and chicken every morning', '0917 214 3355', 'https://upload.wikimedia.org/wikipedia/commons/thumb/3/3e/Meat_Section_in_Iloilo_Terminal_Public_Market_03.jpg/1280px-Meat_Section_in_Iloilo_Terminal_Public_Market_03.jpg', true, false, false, 4.8, 'alingnena@morion.market'),
  ('s2', 'Sari-sari ni Mang Tonio', 'grocery', 'Boac', 'Isok', 'Everyday needs, mura lang', '0918 342 7781', 'https://upload.wikimedia.org/wikipedia/commons/thumb/f/f3/Isang_sari-sari_store_sa_Maynila.jpg/1280px-Isang_sari-sari_store_sa_Maynila.jpg', false, false, false, 4.7, null),
  ('s3', 'Boac Bigasan', 'rice', 'Boac', 'Poblacion', 'Local and imported rice by the sack', '0917 486 2093', '', true, false, false, 4.9, null),
  ('s4', 'Kusina ni Lola Fely', 'resto', 'Boac', 'Tanza', 'Home-cooked ulam and merienda', '0920 615 4478', 'https://upload.wikimedia.org/wikipedia/commons/thumb/9/93/Carinderia_Cebu_City_003.jpg/1280px-Carinderia_Cebu_City_003.jpg', false, false, false, 4.6, 'lolafely@morion.market'),
  ('s5', 'Gasan Fish Port Stall', 'fish', 'Gasan', 'Bahi', 'Fresh catch from the pier', '0918 552 1130', 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/42/Fresh_Fish_Varieties_on_Ice.jpg/1280px-Fresh_Fish_Varieties_on_Ice.jpg', false, false, false, 4.8, null),
  ('s6', 'Mogpog Gulayan', 'veg', 'Mogpog', 'Matandang Gasan', 'Vegetables from our own garden', '0919 733 2604', '', false, false, false, 4.5, null),
  ('s7', 'Torrijos Panaderia', 'bakery', 'Torrijos', 'Poblacion', 'Hot pandesal from 4 in the morning', '0917 908 5521', 'https://upload.wikimedia.org/wikipedia/commons/thumb/3/32/Bakery_Fair_2023_of_Philippines_31.jpg/1280px-Bakery_Fair_2023_of_Philippines_31.jpg', false, false, false, 4.9, null),
  ('s8', 'Santa Cruz Hardware', 'hardware', 'Santa Cruz', 'Alobo', 'Tools, paint and building materials', '0921 344 8890', '', false, false, false, 4.4, null),
  ('s9', 'Buenavista Laundry Hub', 'laundry', 'Buenavista', 'Bagacay', 'Wash, dry and fold, same day', '0918 127 6634', '', true, false, false, 4.7, null),
  ('s10', 'Poctoy Pasalubong', 'pasalubong', 'Torrijos', 'Poctoy', 'Souvenirs and sweets for the trip home', '0920 445 7712', 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/a8/Poctoy_Pier_2014.jpg/1280px-Poctoy_Pier_2014.jpg', false, false, false, 4.6, 'poctoy@morion.market')
on conflict (id) do update set
  name = excluded.name, cat = excluded.cat, town = excluded.town, barangay = excluded.barangay,
  tagline = excluded.tagline, phone = excluded.phone, photo = excluded.photo,
  featured = excluded.featured, rating = excluded.rating, owner_email = excluded.owner_email;

delete from public.products;
insert into public.products (store_id, name, price, position) values
  ('s1', 'Pork belly (1 kg)', 260, 0),
  ('s1', 'Chicken (1 kg)', 190, 1),
  ('s1', 'Ground pork (1 kg)', 240, 2),
  ('s2', 'Coke 1.5L', 78, 0),
  ('s2', 'Eggs (1 tray)', 210, 1),
  ('s2', 'Instant noodles', 14, 2),
  ('s3', 'Local rice (25 kg)', 1200, 0),
  ('s3', 'Sinandomeng (25 kg)', 1350, 1),
  ('s3', 'Rice per kilo', 52, 2),
  ('s4', 'Ulam meal', 65, 0),
  ('s4', 'Pancit bihon', 55, 1),
  ('s4', 'Kakanin box', 90, 2),
  ('s5', 'Galunggong (1 kg)', 140, 0),
  ('s5', 'Tilapia (1 kg)', 120, 1),
  ('s5', 'Shrimp (1/2 kg)', 180, 2),
  ('s6', 'Kangkong bundle', 15, 0),
  ('s6', 'Tomatoes (1 kg)', 60, 1),
  ('s6', 'Squash (1 kg)', 45, 2),
  ('s7', 'Pandesal (10 pcs)', 30, 0),
  ('s7', 'Ensaymada', 18, 1),
  ('s7', 'Monay', 15, 2),
  ('s8', 'Portland cement', 265, 0),
  ('s8', 'Coco lumber (board foot)', 48, 1),
  ('s8', 'Paint (1 gal)', 890, 2),
  ('s9', 'Wash & fold (3 kg)', 120, 0),
  ('s9', 'Dry only (3 kg)', 70, 1),
  ('s10', 'Morion mask (small)', 180, 0),
  ('s10', 'Bibingka pack', 60, 1),
  ('s10', 'Keychain', 35, 2);

delete from public.reviews;
insert into public.reviews (store_id, by_name, stars, text, created_at) values
  ('s1', 'Ana', 5, 'Mabilis at mura. Fresh talaga ang karne.', current_date - 3),
  ('s7', 'Rico', 5, 'Mainit pa ang pandesal pagdating.', current_date - 5),
  ('s5', 'Mila', 4, 'Good catch, maaga lang sila nagsasara.', current_date - 2);

delete from public.store_requests;
insert into public.store_requests (id, store, owner, email, phone, cat, town, barangay, tagline, status, created_at) values
  ('r1', 'Marinduque Native Delicacies', 'Rizalina M.', 'rizalina@example.com', '0917 111 2222', 'native', 'Gasan', 'Bahi', 'Bibingka, sinungkulan and other kakanin', 'pending', current_date - 2),
  ('r2', 'Island Motor Parts', 'Danny R.', 'danny@example.com', '0918 333 4444', 'motor', 'Boac', 'San Miguel', 'Motor parts, oils and vulcanizing', 'pending', current_date - 1);

delete from public.riders;
insert into public.riders (email, name, phone, town, vehicle, plate, status, rating, joined) values
  ('ronnie@morion.market', 'Ronnie Padilla', '0917 222 3333', 'Boac', 'Motorcycle', 'ND 4521', 'approved', 4.9, current_date - 40),
  ('rider2@example.com', 'Jomar Silva', '0918 777 8888', 'Santa Cruz', 'Motorcycle', 'ND 8890', 'pending', 0, current_date - 1);

delete from public.drivers;
insert into public.drivers (email, name, phone, town, vehicle, plate, status, rating, joined) values
  ('tessie@morion.market', 'Tessie Ferrer', '0917 444 5555', 'Torrijos', 'tricycle', 'TR 1188', 'approved', 4.8, current_date - 50),
  ('driver2@example.com', 'Ben Marquez', '0918 999 0000', 'Gasan', 'van', 'GSV 771', 'pending', 0, current_date);

delete from public.deliveries;
insert into public.deliveries (id, store_id, store_name, buyer_email, buyer_name, phone, town, address, note, fee, total, status, rider_email, created_at) values
  ('d1', 's1', 'Aling Nena Karnehan', 'juan@example.com', 'Juan Dela Cruz', '0917 123 4567', 'Boac', 'Purok 2, Brgy. Isok, near the plaza', '1 kg pork belly', 25, 285, 'requested', '', current_date),
  ('d2', 's7', 'Torrijos Panaderia', 'juan@example.com', 'Juan Dela Cruz', '0917 123 4567', 'Torrijos', 'Poblacion, beside the church', '20 pandesal', 25, 85, 'delivered', 'ronnie@morion.market', current_date - 2);

delete from public.rides;
insert into public.rides (id, buyer_email, buyer_name, phone, from_town, to_town, vehicle, fare, status, driver_email, created_at) values
  ('k1', 'juan@example.com', 'Juan Dela Cruz', '0917 123 4567', 'Boac', 'Gasan', 'tricycle', 170, 'requested', '', current_date),
  ('k2', 'juan@example.com', 'Juan Dela Cruz', '0917 123 4567', 'Boac', 'Mogpog', 'habal', 95, 'done', 'tessie@morion.market', current_date - 3);
