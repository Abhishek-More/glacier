create table niches (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  voice text not null,
  status text not null default 'active' check (status in ('active', 'paused')),
  created_at timestamptz not null default now()
);

create table channels (
  id uuid primary key default gen_random_uuid(),
  niche_id uuid not null references niches on delete cascade,
  platform text not null check (platform in ('youtube', 'instagram', 'facebook', 'tiktok')),
  postiz_integration_id text not null unique,
  created_at timestamptz not null default now()
);

create table tips (
  id uuid primary key default gen_random_uuid(),
  niche_id uuid not null references niches on delete cascade,
  slug text not null,
  mistake text not null,
  fix text not null,
  why text not null,
  source_url text not null,
  visuals text[] not null default '{}',
  status text not null default 'draft' check (status in ('draft', 'approved', 'retired')),
  created_at timestamptz not null default now(),
  unique (niche_id, slug)
);

create table products (
  id uuid primary key default gen_random_uuid(),
  niche_id uuid not null references niches on delete cascade,
  name text not null,
  asin text not null,
  url text not null,
  category text not null,
  created_at timestamptz not null default now(),
  unique (niche_id, asin)
);

create table tip_products (
  tip_id uuid not null references tips on delete cascade,
  product_id uuid not null references products on delete cascade,
  primary key (tip_id, product_id)
);

create table videos (
  id uuid primary key default gen_random_uuid(),
  tip_id uuid not null references tips,
  status text not null check (status in ('generating', 'rendered', 'drafted', 'published', 'failed')),
  artifact_dir text,
  postiz_post_ids text[] not null default '{}',
  error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
