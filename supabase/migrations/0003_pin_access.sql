-- ============================================================================
-- ENCORE — PIN-only access (no accounts, no email)
--
-- Each event has a PIN. Entering it on a device returns a random admin token that
-- the app keeps on that device and sends with every request in the
-- `x-encore-admin` header (comma-separated when the device runs several events).
-- is_event_owner() checks that header, so every existing RLS policy and admin
-- function keeps working without Supabase Auth.
--
-- PINs are stored as bcrypt hashes, tokens as SHA-256 hashes; wrong PINs are
-- rate-limited per event. Safe to run more than once.
-- ============================================================================

create extension if not exists pgcrypto with schema extensions;

-- events no longer belong to an auth account
alter table public.events alter column owner_id drop not null;
alter table public.events alter column owner_id drop default;

-- PIN hashes live in their own table that no API role can read (and that realtime never broadcasts)
create table if not exists public.event_secrets (
  event_id  text primary key references public.events(id) on delete cascade,
  pin_hash  text not null
);
alter table public.event_secrets enable row level security;

-- events created before this migration get the PIN 0000 — change it in Settings
insert into public.event_secrets(event_id, pin_hash)
  select id, extensions.crypt('0000', extensions.gen_salt('bf')) from public.events
  on conflict (event_id) do nothing;

create table if not exists public.event_admin_tokens (
  token_hash  text primary key,
  event_id    text not null references public.events(id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index if not exists event_admin_tokens_event_idx on public.event_admin_tokens(event_id);

create table if not exists public.event_pin_attempts (
  id          bigint generated always as identity primary key,
  event_id    text not null references public.events(id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index if not exists event_pin_attempts_idx on public.event_pin_attempts(event_id, created_at);

-- nobody reads or writes these tables directly; only the functions below
alter table public.event_admin_tokens enable row level security;
alter table public.event_pin_attempts enable row level security;

-- ------------------------------------------------------------ ownership ----
create or replace function public.is_event_owner(p_event_id text) returns boolean
language sql stable security definer set search_path = public, extensions as $$
  select exists (
    select 1
    from public.event_admin_tokens t,
         unnest(string_to_array(coalesce(
           nullif(current_setting('request.headers', true), '')::json->>'x-encore-admin', ''), ',')) as tok
    where t.event_id = p_event_id
      and length(btrim(tok)) >= 32
      and t.token_hash = encode(extensions.digest(btrim(tok), 'sha256'), 'hex')
  );
$$;

create or replace function public.issue_admin_token(p_event_id text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v_token text := encode(extensions.gen_random_bytes(24), 'hex');
begin
  insert into event_admin_tokens(token_hash, event_id) values (encode(extensions.digest(v_token, 'sha256'), 'hex'), p_event_id);
  return v_token;
end $$;
revoke all on function public.issue_admin_token(text) from public, anon, authenticated;

-- ------------------------------------------------------------------ RPCs ----
create or replace function public.create_event(p_id text, p_name text, p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_base text := left(regexp_replace(regexp_replace(lower(coalesce(p_id, '')), '[^a-z0-9]+', '-', 'g'), '(^-+|-+$)', '', 'g'), 32);
  v_id text;
  v_name text := left(btrim(coalesce(p_name, '')), 80);
  v_row events;
  i int := 0;
begin
  if v_name = '' then return jsonb_build_object('ok', false, 'code', 'invalid', 'message', 'Give your event a name.'); end if;
  if coalesce(p_pin, '') !~ '^[0-9]{4,8}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid', 'message', 'The PIN must be 4 to 8 digits.');
  end if;
  if length(v_base) < 2 then v_base := 'event'; end if;
  v_id := v_base;
  while exists (select 1 from events where id = v_id) loop
    i := i + 1;
    if i > 20 then return jsonb_build_object('ok', false, 'code', 'error', 'message', 'Could not pick an event code. Try another name.'); end if;
    v_id := v_base || '-' || substr(md5(random()::text), 1, 4);
  end loop;
  insert into events(id, name) values (v_id, v_name) returning * into v_row;
  insert into event_secrets(event_id, pin_hash) values (v_id, extensions.crypt(p_pin, extensions.gen_salt('bf')));
  return jsonb_build_object('ok', true, 'code', 'ok', 'token', issue_admin_token(v_id), 'data', to_jsonb(v_row) - 'owner_id');
end $$;

create or replace function public.unlock_event(p_event_id text, p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_hash text;
  v_fails int;
begin
  if not exists (select 1 from events where id = lower(btrim(coalesce(p_event_id, '')))) then return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'No event with that code.'); end if;
  select count(*) into v_fails from event_pin_attempts
    where event_id = lower(btrim(p_event_id)) and created_at > now() - interval '15 minutes';
  if v_fails >= 10 then
    return jsonb_build_object('ok', false, 'code', 'unauthorized', 'message', 'Too many wrong PINs. Wait 15 minutes and try again.');
  end if;
  select pin_hash into v_hash from event_secrets where event_id = lower(btrim(p_event_id));
  if v_hash is null or v_hash <> extensions.crypt(coalesce(p_pin, ''), v_hash) then
    insert into event_pin_attempts(event_id) values (lower(btrim(p_event_id)));
    return jsonb_build_object('ok', false, 'code', 'unauthorized', 'message', 'Wrong PIN.');
  end if;
  delete from event_pin_attempts where event_id = lower(btrim(p_event_id));
  return jsonb_build_object('ok', true, 'code', 'ok', 'event_id', lower(btrim(p_event_id)), 'token', issue_admin_token(lower(btrim(p_event_id))));
end $$;

create or replace function public.check_admin(p_event_id text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_event_owner(p_event_id);
$$;

-- Changing the PIN signs out every other device.
create or replace function public.set_event_pin(p_event_id text, p_pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
begin
  if not is_event_owner(p_event_id) then return jsonb_build_object('ok', false, 'code', 'unauthorized', 'message', 'Unlock the event first.'); end if;
  if coalesce(p_pin, '') !~ '^[0-9]{4,8}$' then
    return jsonb_build_object('ok', false, 'code', 'invalid', 'message', 'The PIN must be 4 to 8 digits.');
  end if;
  insert into event_secrets(event_id, pin_hash) values (p_event_id, extensions.crypt(p_pin, extensions.gen_salt('bf')))
    on conflict (event_id) do update set pin_hash = excluded.pin_hash;
  delete from event_admin_tokens where event_id = p_event_id;
  return jsonb_build_object('ok', true, 'code', 'ok', 'token', issue_admin_token(p_event_id));
end $$;

grant execute on function public.create_event(text, text, text) to anon, authenticated;
grant execute on function public.unlock_event(text, text) to anon, authenticated;
grant execute on function public.check_admin(text) to anon, authenticated;
grant execute on function public.set_event_pin(text, text) to anon, authenticated;
-- the admin helpers check is_event_owner() themselves; there are no accounts any more
grant execute on function public.admin_reorder(text, uuid[]) to anon;
grant execute on function public.admin_set_playing(text, uuid) to anon;
grant execute on function public.admin_reset_event(text, boolean) to anon;
grant execute on function public.admin_reset_rounds(text) to anon;


-- ------------------------------------------------------- policies: anon ----
-- The organizer is now an anonymous visitor holding a token, so owner policies
-- apply to every role and rely on is_event_owner() alone.
drop policy if exists events_insert on public.events;
drop policy if exists events_owner_update on public.events;
create policy events_owner_update on public.events for update using (public.is_event_owner(id)) with check (public.is_event_owner(id));
drop policy if exists events_owner_delete on public.events;
create policy events_owner_delete on public.events for delete using (public.is_event_owner(id));

drop policy if exists settings_owner_update on public.event_settings;
create policy settings_owner_update on public.event_settings for update
  using (public.is_event_owner(event_id)) with check (public.is_event_owner(event_id));

drop policy if exists requests_owner_insert on public.song_requests;
create policy requests_owner_insert on public.song_requests for insert with check (public.is_event_owner(event_id));
drop policy if exists requests_owner_update on public.song_requests;
create policy requests_owner_update on public.song_requests for update
  using (public.is_event_owner(event_id)) with check (public.is_event_owner(event_id));
drop policy if exists requests_owner_delete on public.song_requests;
create policy requests_owner_delete on public.song_requests for delete using (public.is_event_owner(event_id));

drop policy if exists votes_owner_all on public.votes;
create policy votes_owner_all on public.votes for all
  using (public.is_event_owner(event_id)) with check (public.is_event_owner(event_id));

drop policy if exists moments_owner_write on public.event_moments;
create policy moments_owner_write on public.event_moments for all
  using (public.is_event_owner(event_id)) with check (public.is_event_owner(event_id));

drop policy if exists guests_owner_read on public.guest_sessions;
create policy guests_owner_read on public.guest_sessions for select using (public.is_event_owner(event_id));
drop policy if exists guests_owner_delete on public.guest_sessions;
create policy guests_owner_delete on public.guest_sessions for delete using (public.is_event_owner(event_id));

drop policy if exists library_owner_write on public.library_tracks;
create policy library_owner_write on public.library_tracks for all
  using (public.is_event_owner(event_id)) with check (public.is_event_owner(event_id));
