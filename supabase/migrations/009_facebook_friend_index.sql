-- Facebook friend discovery stores only keyed hashes of Facebook IDs.
-- Raw Facebook IDs, names, photos and access tokens are never persisted.
create table if not exists public.facebook_friend_index (
  owner_id uuid not null references auth.users(id) on delete cascade,
  facebook_id_hash text not null,
  record_type text not null check (record_type in ('self', 'friend')),
  updated_at timestamptz not null default now(),
  primary key (owner_id, facebook_id_hash, record_type)
);

create index if not exists facebook_friend_index_hash_type_idx
  on public.facebook_friend_index (facebook_id_hash, record_type);

alter table public.facebook_friend_index enable row level security;
revoke all on public.facebook_friend_index from public, anon, authenticated;
grant all on public.facebook_friend_index to service_role;

-- No client policies: only the trusted Edge Function using the service role
-- may read or write this private matching index.
