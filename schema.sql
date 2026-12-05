-- ============================================================
-- FRESH SETUP: Drop everything and re-run this entire file.
-- Run in: Supabase Dashboard > SQL Editor > New Query
-- ============================================================

-- 1. Profiles (auto-created from auth.users on signup)
create table profiles (
  id uuid references auth.users(id) on delete cascade primary key,
  username text unique not null,
  created_at timestamptz default now()
);

-- 2. Friend Requests
create table friend_requests (
  id uuid primary key default gen_random_uuid(),
  from_user_id uuid references profiles(id) on delete cascade not null,
  to_user_id uuid references profiles(id) on delete cascade not null,
  status text default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  created_at timestamptz default now(),
  unique(from_user_id, to_user_id)
);

-- 3. Messages (scoped per conversation via conversation_id)
--    conversation_id = [userA_id, userB_id].sort().join('_')  (generated client-side)
create table messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id text not null,
  sender_id uuid references profiles(id) on delete cascade not null,
  content text not null,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 4. Auto-update updated_at on message edit
create or replace function update_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create trigger messages_updated_at
  before update on messages
  for each row execute procedure update_updated_at();

-- 5. Auto-create profile when a new user signs up
create or replace function handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, username)
  values (new.id, split_part(new.email, '@', 1));
  return new;
end;
$$ language plpgsql security definer;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure handle_new_user();

-- 6. Row Level Security
alter table profiles enable row level security;
alter table friend_requests enable row level security;
alter table messages enable row level security;

-- profiles
create policy "Authenticated users can read all profiles"
  on profiles for select to authenticated using (true);

create policy "Users can insert their own profile"
  on profiles for insert to authenticated
  with check (auth.uid() = id);

-- friend_requests
create policy "Users can view their own requests"
  on friend_requests for select to authenticated
  using (auth.uid() = from_user_id or auth.uid() = to_user_id);

create policy "Users can send friend requests"
  on friend_requests for insert to authenticated
  with check (auth.uid() = from_user_id);

create policy "Recipients can accept or reject"
  on friend_requests for update to authenticated
  using (auth.uid() = to_user_id);

create policy "Senders can cancel their request"
  on friend_requests for delete to authenticated
  using (auth.uid() = from_user_id);

-- messages
create policy "Authenticated users can read messages"
  on messages for select to authenticated using (true);

create policy "Users can insert their own messages"
  on messages for insert to authenticated
  with check (auth.uid() = sender_id);

create policy "Users can update their own messages"
  on messages for update to authenticated
  using (auth.uid() = sender_id);

create policy "Users can delete their own messages"
  on messages for delete to authenticated
  using (auth.uid() = sender_id);

-- 7. RPC: fetch all other users (security definer bypasses RLS)
create or replace function get_other_users()
returns table(id uuid, username text)
language sql
security definer
set search_path = public
as $$
  select id, username from profiles where id != auth.uid();
$$;

-- 8. Enable Realtime
-- Supabase Dashboard > Database > Replication > Tables
-- Toggle ON: messages, friend_requests
