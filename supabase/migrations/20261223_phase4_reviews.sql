-- MorionMarket — Phase 4 Customer Feedback, Verified Reviews & Seller Reputation.
-- Additive, backward compatible, safe to run more than once.
-- Does not delete or overwrite any existing store, product, customer, order, or transaction data.

-- ============================================================
-- PRODUCT REVIEWS (extends existing store reviews with product-level + verified purchase)
-- ============================================================

create table if not exists public.product_reviews (
  id text primary key,
  product_id uuid not null references public.products (id) on delete cascade,
  store_id text not null references public.stores (id) on delete cascade,
  customer_email text not null,
  customer_name text not null default '',
  stars int not null check (stars between 1 and 5),
  title text not null default '',
  text text not null default '',
  quality_rating int check (quality_rating between 1 and 5),
  service_rating int check (service_rating between 1 and 5),
  delivery_rating int check (delivery_rating between 1 and 5),
  verified_purchase boolean not null default false,
  order_id text,
  photos jsonb not null default '[]'::jsonb,
  status text not null default 'published' check (status in ('published','hidden','removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists product_reviews_product_idx on public.product_reviews (product_id);
create index if not exists product_reviews_store_idx on public.product_reviews (store_id);
create index if not exists product_reviews_customer_idx on public.product_reviews (customer_email);
create index if not exists product_reviews_verified_idx on public.product_reviews (verified_purchase);
create unique index if not exists product_reviews_unique_purchase on public.product_reviews (customer_email, product_id, order_id) where order_id is not null;

-- ============================================================
-- SELLER REVIEWS / SELLER SERVICE REVIEWS
-- ============================================================

create table if not exists public.seller_reviews (
  id text primary key,
  store_id text not null references public.stores (id) on delete cascade,
  customer_email text not null,
  customer_name text not null default '',
  stars int not null check (stars between 1 and 5),
  text text not null default '',
  communication_rating int check (communication_rating between 1 and 5),
  fulfillment_rating int check (fulfillment_rating between 1 and 5),
  verified_purchase boolean not null default false,
  order_id text,
  status text not null default 'published' check (status in ('published','hidden','removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists seller_reviews_store_idx on public.seller_reviews (store_id);
create index if not exists seller_reviews_customer_idx on public.seller_reviews (customer_email);
create unique index if not exists seller_reviews_unique_purchase on public.seller_reviews (customer_email, store_id, order_id) where order_id is not null;

-- ============================================================
-- REVIEW REPLIES (seller responses to reviews)
-- ============================================================

create table if not exists public.review_replies (
  id text primary key,
  review_type text not null check (review_type in ('store','product','seller','digital','service')),
  review_id text not null,
  seller_email text not null,
  store_id text references public.stores (id) on delete cascade,
  text text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists review_replies_review_idx on public.review_replies (review_type, review_id);
create index if not exists review_replies_store_idx on public.review_replies (store_id);

-- ============================================================
-- REVIEW REPORTS (moderation)
-- ============================================================

create table if not exists public.review_reports (
  id text primary key,
  review_type text not null check (review_type in ('store','product','seller','digital','service')),
  review_id text not null,
  reporter_email text not null,
  reason text not null check (reason in ('fake','spam','harassment','inappropriate','irrelevant','misleading','manipulation','other')),
  details text not null default '',
  status text not null default 'pending' check (status in ('pending','investigating','resolved','dismissed')),
  resolved_by text,
  resolved_at timestamptz,
  resolution_note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists review_reports_review_idx on public.review_reports (review_type, review_id);
create index if not exists review_reports_status_idx on public.review_reports (status);
create index if not exists review_reports_reporter_idx on public.review_reports (reporter_email);

-- ============================================================
-- CUSTOMER FEEDBACK (general marketplace feedback)
-- ============================================================

create table if not exists public.customer_feedback (
  id text primary key,
  customer_email text not null,
  customer_name text not null default '',
  category text not null check (category in ('product_quality','seller_communication','order_fulfillment','storefront_experience','marketplace_usability','customer_support','general_suggestion')),
  subject text not null default '',
  text text not null,
  status text not null default 'submitted' check (status in ('submitted','under_review','responded','resolved','closed')),
  admin_response text not null default '',
  responded_by text,
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists customer_feedback_customer_idx on public.customer_feedback (customer_email);
create index if not exists customer_feedback_status_idx on public.customer_feedback (status);
create index if not exists customer_feedback_category_idx on public.customer_feedback (category);

-- ============================================================
-- REVIEW MODERATION HISTORY (audit trail)
-- ============================================================

create table if not exists public.review_moderation_log (
  id text primary key,
  review_type text not null check (review_type in ('store','product','seller','digital','service')),
  review_id text not null,
  moderator_email text not null,
  action text not null check (action in ('hidden','removed','restored','dismissed_report','resolved_report')),
  reason text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists review_moderation_log_review_idx on public.review_moderation_log (review_type, review_id);

-- ============================================================
-- RLS POLICIES
-- ============================================================

-- product_reviews
alter table public.product_reviews enable row level security;
drop policy if exists "product reviews read" on public.product_reviews;
create policy "product reviews read" on public.product_reviews for select using (status = 'published' or public.is_admin());
drop policy if exists "product reviews insert" on public.product_reviews;
create policy "product reviews insert" on public.product_reviews for insert with check (
  lower(customer_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()
);
drop policy if exists "product reviews update" on public.product_reviews;
create policy "product reviews update" on public.product_reviews for update using (
  lower(customer_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()
) with check (true);
drop policy if exists "product reviews delete" on public.product_reviews;
create policy "product reviews delete" on public.product_reviews for delete using (
  lower(customer_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()
);

-- seller_reviews
alter table public.seller_reviews enable row level security;
drop policy if exists "seller reviews read" on public.seller_reviews;
create policy "seller reviews read" on public.seller_reviews for select using (status = 'published' or public.is_admin());
drop policy if exists "seller reviews insert" on public.seller_reviews;
create policy "seller reviews insert" on public.seller_reviews for insert with check (
  lower(customer_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()
);
drop policy if exists "seller reviews update" on public.seller_reviews;
create policy "seller reviews update" on public.seller_reviews for update using (
  lower(customer_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()
) with check (true);
drop policy if exists "seller reviews delete" on public.seller_reviews;
create policy "seller reviews delete" on public.seller_reviews for delete using (
  lower(customer_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()
);

-- review_replies
alter table public.review_replies enable row level security;
drop policy if exists "review replies read" on public.review_replies;
create policy "review replies read" on public.review_replies for select using (true);
drop policy if exists "review replies write" on public.review_replies;
create policy "review replies write" on public.review_replies for all using (
  public.is_admin() or lower(seller_email) = lower(coalesce(auth.jwt()->>'email',''))
) with check (
  public.is_admin() or lower(seller_email) = lower(coalesce(auth.jwt()->>'email',''))
);

-- review_reports
alter table public.review_reports enable row level security;
drop policy if exists "review reports read" on public.review_reports;
create policy "review reports read" on public.review_reports for select using (
  lower(reporter_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()
);
drop policy if exists "review reports insert" on public.review_reports;
create policy "review reports insert" on public.review_reports for insert with check (true);
drop policy if exists "review reports update" on public.review_reports;
create policy "review reports update" on public.review_reports for update using (public.is_admin()) with check (public.is_admin());

-- customer_feedback
alter table public.customer_feedback enable row level security;
drop policy if exists "customer feedback read" on public.customer_feedback;
create policy "customer feedback read" on public.customer_feedback for select using (
  lower(customer_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()
);
drop policy if exists "customer feedback insert" on public.customer_feedback;
create policy "customer feedback insert" on public.customer_feedback for insert with check (
  lower(customer_email) = lower(coalesce(auth.jwt()->>'email','')) or public.is_admin()
);
drop policy if exists "customer feedback update" on public.customer_feedback;
create policy "customer feedback update" on public.customer_feedback for update using (public.is_admin()) with check (public.is_admin());

-- review_moderation_log
alter table public.review_moderation_log enable row level security;
drop policy if exists "review moderation log read" on public.review_moderation_log;
create policy "review moderation log read" on public.review_moderation_log for select using (public.is_admin());
drop policy if exists "review moderation log insert" on public.review_moderation_log;
create policy "review moderation log insert" on public.review_moderation_log for insert with check (public.is_admin());

notify pgrst, 'reload schema';
