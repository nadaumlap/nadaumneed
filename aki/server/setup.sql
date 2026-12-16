-- 아키(AKI) 대화 앱 · Supabase 표와 보안 규칙
-- Supabase → SQL Editor 에 이 파일 전체를 붙여 넣고 한 번 실행한다.
-- 리포트가 쓰는 profiles 표는 건드리지 않는다. 아키의 표는 모두 aki_ 또는 chat_ 로 시작한다.
-- 여러 번 실행해도 안전하다(if not exists / drop policy if exists).

-- ─────────────────────────────────────────────
-- 1. 대화 한 건의 진행 상태 (서버가 단계를 정한다)
-- ─────────────────────────────────────────────
create table if not exists public.chat_sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  kind         text not null default 'open'
               check (kind in ('open','evening','quick','big')),  -- 대화 종류(open = 아직 안 고름)
  stage        int  not null default 0,      -- 지금 단계(서버 값이 기준)
  stage_count  int  not null default 0,      -- 같은 단계에서 물은 횟수
  ended        boolean not null default false,
  crisis       boolean not null default false, -- 위기 상태
  crisis_region text,                        -- 'kr' | 'au'
  title        text not null default '',     -- 최근 대화 목록에 보일 제목(이용자의 첫 말에서)
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index if not exists chat_sessions_user_idx on public.chat_sessions(user_id, updated_at desc);

-- ─────────────────────────────────────────────
-- 2. 대화 내용 (90일 지나면 서버가 지운다. 카드만 남는다)
-- ─────────────────────────────────────────────
create table if not exists public.aki_messages (
  id          bigint generated always as identity primary key,
  session_id  uuid not null references public.chat_sessions(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        text not null check (role in ('user','aki','note')),
  text        text not null default '',
  stage       int,                 -- 이 말이 오갈 때의 서버 단계
  crisis      boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists aki_messages_session_idx on public.aki_messages(session_id, id);
create index if not exists aki_messages_user_time_idx on public.aki_messages(user_id, created_at);

-- ─────────────────────────────────────────────
-- 3. 오늘의 카드
-- ─────────────────────────────────────────────
create table if not exists public.aki_cards (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  session_id  uuid references public.chat_sessions(id) on delete set null,
  kind        text not null default 'open',
  card        jsonb not null,               -- line, felt, pulls, fact, thought, value, valueQ, clearer, next, closing, closest, safety
  after_note  text not null default '',      -- '그 뒤 어땠는지' (이용자가 적음)
  saved       boolean not null default false, -- '나의 기록에 저장'을 눌렀는지
  safety      boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists aki_cards_user_idx on public.aki_cards(user_id, created_at desc);

-- ─────────────────────────────────────────────
-- 4. 이용자 설정과 우선가치
-- ─────────────────────────────────────────────
create table if not exists public.aki_profile (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  priority_values jsonb not null default '[]'::jsonb, -- 우선가치 문장들(이용자가 확인한 것만)
  value_offer_dismissed boolean not null default false, -- '다음에 할게요'를 누르면 다시 묻지 않는다
  settings    jsonb not null default '{}'::jsonb,   -- name, tone, fontSize, motion, region, memory
  updated_at  timestamptz not null default now(),
  created_at  timestamptz not null default now()
);

-- ─────────────────────────────────────────────
-- 5. 하루 사용량과 위기 안내 횟수 (내용 없이 숫자만)
-- ─────────────────────────────────────────────
create table if not exists public.aki_usage (
  user_id   uuid not null references auth.users(id) on delete cascade,
  day       date not null default (now() at time zone 'utc')::date,
  turns     int not null default 0,   -- 그날 보낸 말 수
  crisis    int not null default 0,   -- 그날 위기 안내가 나간 횟수
  primary key (user_id, day)
);

-- ─────────────────────────────────────────────
-- 6. 형식 위반 기록 (다시 만들어도 규칙을 어긴 답. 내용 없이 종류만)
-- ─────────────────────────────────────────────
create table if not exists public.aki_format_log (
  id         bigint generated always as identity primary key,
  session_id uuid references public.chat_sessions(id) on delete cascade,
  problems   text[] not null,
  created_at timestamptz not null default now()
);

-- ─────────────────────────────────────────────
-- 보안 규칙(RLS)
-- 원칙: 본인 것만 읽고 지운다. 대화·단계·사용량은 서버(Edge Function)만 쓴다.
--       카드의 '그 뒤 어땠는지'·저장 여부, 설정·우선가치는 본인이 고칠 수 있다.
-- 서버는 service_role 키로 RLS를 건너뛰므로 아래 정책은 화면(publishable 키)에만 적용된다.
-- ─────────────────────────────────────────────
alter table public.chat_sessions  enable row level security;
alter table public.aki_messages   enable row level security;
alter table public.aki_cards      enable row level security;
alter table public.aki_profile    enable row level security;
alter table public.aki_usage      enable row level security;
alter table public.aki_format_log enable row level security;

drop policy if exists "own sessions read"   on public.chat_sessions;
drop policy if exists "own sessions delete" on public.chat_sessions;
create policy "own sessions read"   on public.chat_sessions for select using (auth.uid() = user_id);
create policy "own sessions delete" on public.chat_sessions for delete using (auth.uid() = user_id);

drop policy if exists "own messages read"   on public.aki_messages;
drop policy if exists "own messages delete" on public.aki_messages;
create policy "own messages read"   on public.aki_messages for select using (auth.uid() = user_id);
create policy "own messages delete" on public.aki_messages for delete using (auth.uid() = user_id);

drop policy if exists "own cards read"   on public.aki_cards;
drop policy if exists "own cards update" on public.aki_cards;
drop policy if exists "own cards delete" on public.aki_cards;
create policy "own cards read"   on public.aki_cards for select using (auth.uid() = user_id);
create policy "own cards update" on public.aki_cards for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own cards delete" on public.aki_cards for delete using (auth.uid() = user_id);
-- 카드 내용(card) 자체는 화면에서 바꾸지 못하게, 고칠 수 있는 칸을 after_note·saved·updated_at 으로 묶는다.
revoke update on public.aki_cards from anon, authenticated;
grant  update (after_note, saved, updated_at) on public.aki_cards to authenticated;

drop policy if exists "own profile read"   on public.aki_profile;
drop policy if exists "own profile insert" on public.aki_profile;
drop policy if exists "own profile update" on public.aki_profile;
drop policy if exists "own profile delete" on public.aki_profile;
create policy "own profile read"   on public.aki_profile for select using (auth.uid() = user_id);
create policy "own profile insert" on public.aki_profile for insert with check (auth.uid() = user_id);
create policy "own profile update" on public.aki_profile for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own profile delete" on public.aki_profile for delete using (auth.uid() = user_id);

drop policy if exists "own usage read" on public.aki_usage;
create policy "own usage read" on public.aki_usage for select using (auth.uid() = user_id);
-- aki_format_log 는 정책이 없으므로 화면에서는 읽을 수 없다(서버 전용).

-- updated_at 자동 갱신
create or replace function public.aki_touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

drop trigger if exists aki_cards_touch on public.aki_cards;
create trigger aki_cards_touch before update on public.aki_cards
  for each row execute function public.aki_touch_updated_at();
drop trigger if exists aki_profile_touch on public.aki_profile;
create trigger aki_profile_touch before update on public.aki_profile
  for each row execute function public.aki_touch_updated_at();
drop trigger if exists chat_sessions_touch on public.chat_sessions;
create trigger chat_sessions_touch before update on public.chat_sessions
  for each row execute function public.aki_touch_updated_at();

-- 하루 사용량을 한 번에 올리는 함수(서버 전용)
-- 돌려주는 값: 이 사람의 오늘 말 수(user_turns), 모든 이용자를 합친 오늘 말 수(total_turns)
create index if not exists aki_usage_day_idx on public.aki_usage(day);
drop function if exists public.aki_bump_usage(uuid,int,int);
create function public.aki_bump_usage(p_user uuid, p_turns int, p_crisis int)
returns table(user_turns int, total_turns int)
language plpgsql security definer set search_path = public as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_user int;
begin
  insert into public.aki_usage(user_id, day, turns, crisis)
  values (p_user, v_day, p_turns, p_crisis)
  on conflict (user_id, day) do update
    set turns = public.aki_usage.turns + excluded.turns,
        crisis = public.aki_usage.crisis + excluded.crisis
  returning public.aki_usage.turns into v_user;
  return query select v_user, coalesce((select sum(a.turns)::int from public.aki_usage a where a.day = v_day), 0);
end $$;
revoke execute on function public.aki_bump_usage(uuid,int,int) from public, anon, authenticated;
