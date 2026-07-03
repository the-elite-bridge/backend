-- ============================================================
-- EQ PLATFORM — CORE SCHEMA (Supabase / Postgres)
-- Run this in the Supabase SQL editor.
-- auth.users is managed by Supabase Auth — we extend it via `profiles`.
-- ============================================================

-- 1. PROFILES (1:1 with auth.users)
-- ============================================================
-- EQ PLATFORM — CORE SCHEMA (Supabase / Postgres)
-- Run this in the Supabase SQL editor.
-- auth.users is managed by Supabase Auth — we extend it via `profiles`.
-- ============================================================

-- 1. PROFILES (1:1 with auth.users)
create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  avatar_url text,
  current_eq_score int,               -- denormalized, updated after each assessment
  onboarding_completed boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 2. ASSESSMENT QUESTIONS (static content, seeded once)
-- Categories map to the ARISE framework's 5 pillars.
create table assessment_questions (
  id uuid primary key default gen_random_uuid(),
  category text not null check (category in
    ('awareness','regulation','interpersonal','stress_intelligence','expression')),
  question_text text not null,
  response_type text not null default 'likert' check (response_type in ('likert','multi_select')),
  reverse_scored boolean not null default false,  -- true = higher raw answer means WORSE EQ (flipped before scoring)
  options jsonb,                                   -- only for response_type = 'multi_select', e.g. ["Criticism","Conflict",...]
  order_index int not null,
  active boolean default true
);

-- 3. ASSESSMENTS (one attempt/session per row)
create table assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  status text not null default 'in_progress' check (status in ('in_progress','completed')),
  started_at timestamptz default now(),
  completed_at timestamptz
);

-- 4. ASSESSMENT RESPONSES
-- Likert questions populate `value` (1-5). The multi-select triggers question
-- populates `selected_options` instead. Exactly one of the two must be set.
create table assessment_responses (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references assessments(id) on delete cascade,
  question_id uuid not null references assessment_questions(id),
  value smallint check (value between 1 and 5),
  selected_options jsonb,
  created_at timestamptz default now(),
  unique (assessment_id, question_id),
  check (
    (value is not null and selected_options is null) or
    (value is null and selected_options is not null)
  )
);

-- 5. EQ RESULTS (computed output of a completed assessment)
create table eq_results (
  id uuid primary key default gen_random_uuid(),
  assessment_id uuid not null references assessments(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  overall_score int not null,
  awareness_score int,
  regulation_score int,
  interpersonal_score int,
  stress_intelligence_score int,
  expression_score int,
  strengths jsonb default '[]',        -- e.g. ["awareness","expression"]
  weaknesses jsonb default '[]',
  triggers jsonb default '[]',         -- from the multi-select triggers question, e.g. ["Financial pressure","Conflict"]
  recommendations jsonb default '[]',  -- e.g. [{title, description, category}]
  created_at timestamptz default now()
);

-- 6. DAILY MOOD CHECK-INS (+ emotion wheel granularity)
create table mood_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  primary_mood text not null,          -- top-level wheel category e.g. "happy","sad","angry"
  emotion_label text,                  -- granular wheel selection e.g. "content","overwhelmed"
  intensity smallint check (intensity between 1 and 5),
  note text,
  logged_for date not null default current_date,   -- one check-in per user per day (enforced below)
  created_at timestamptz default now(),
  unique (user_id, logged_for)
);

-- 7. DAILY REFLECTION JOURNAL
create table journal_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  entry_date date not null default current_date,
  content text not null,
  tagged_emotions jsonb default '[]',
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- 8. GROWTH TASKS (personalized recommendations turned into actionable tasks)
create table growth_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  title text not null,
  description text,
  category text,                       -- maps to one of the 6 EQ pillars
  status text default 'pending' check (status in ('pending','in_progress','done','skipped')),
  due_date date,
  created_at timestamptz default now()
);

-- 9. HABITS + STREAKS (e.g. "daily reflection", "daily mood check-in")
create table habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  name text not null,                  -- e.g. "Daily Reflection"
  current_streak int default 0,
  longest_streak int default 0,
  last_completed_on date,
  created_at timestamptz default now()
);

-- 10. REFLECTION REMINDERS (user notification preferences)
create table reflection_reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  reminder_time time not null default '20:00',
  enabled boolean default true,
  timezone text default 'UTC'
);

-- ============================================================
-- SEED: ARISE assessment questions
-- Likert scale (all UI-facing as 1-5): 1 = Rarely/Never, 5 = Almost always
-- reverse_scored = true means a HIGH raw answer is a BAD sign for EQ
-- (e.g. "how often do you regret what you said") — flipped before scoring.
-- ============================================================
insert into assessment_questions (category, question_text, response_type, reverse_scored, order_index) values
-- Awareness
('awareness', 'When something upsets you, how quickly can you identify what you''re actually feeling?', 'likert', false, 1),
('awareness', 'Can you tell the difference between feeling anxious and feeling angry?', 'likert', false, 2),
('awareness', 'Do you know what your most common emotional triggers are?', 'likert', false, 3),

-- Regulation
('regulation', 'When you feel a strong emotion, how much do you pause before acting on it?', 'likert', false, 4),
('regulation', 'Do you have strategies you use to calm yourself down in difficult moments?', 'likert', false, 5),
('regulation', 'How often do you regret something you said or did while emotional?', 'likert', true, 6),

-- Interpersonal Intelligence
('interpersonal', 'How well do you pick up on how other people are feeling without them telling you?', 'likert', false, 7),
('interpersonal', 'When someone reacts badly to you, do you try to understand where they''re coming from rather than getting defensive?', 'likert', false, 8),
('interpersonal', 'How often do you check in on how someone else is feeling during a difficult conversation?', 'likert', false, 9),

-- Stress Intelligence
('stress_intelligence', 'When things go wrong, how quickly do you recover emotionally?', 'likert', false, 10),
('stress_intelligence', 'Do you have healthy ways of dealing with stress, rather than mostly avoiding it?', 'likert', false, 11),
('stress_intelligence', 'How often does stress affect your ability to make good decisions?', 'likert', true, 12),

-- Expression
('expression', 'How comfortable are you telling people how you feel directly?', 'likert', false, 13),
('expression', 'When you''re hurt or frustrated, do you express it rather than keep it inside?', 'likert', false, 14),
('expression', 'Can you communicate your emotional needs without feeling weak or embarrassed?', 'likert', false, 15);

-- Triggers question (multi-select, feeds eq_results.triggers directly — not scored)
insert into assessment_questions (category, question_text, response_type, order_index, options) values
('awareness', 'Which of these tend to set off a strong emotional reaction in you? (Select all that apply)', 'multi_select', 16,
  '["Criticism or judgment","Conflict or confrontation","Financial pressure","Family expectations","Social comparison","Uncertainty about the future","Feeling misunderstood","Deadlines or pressure at work/school","Rejection or being left out"]');

-- ============================================================
-- INDEXES
-- ============================================================
create index idx_mood_logs_user_date on mood_logs(user_id, logged_for desc);
create index idx_journal_user_date on journal_entries(user_id, entry_date desc);
create index idx_assessments_user on assessments(user_id, status);
create index idx_eq_results_user on eq_results(user_id, created_at desc);
create index idx_growth_tasks_user on growth_tasks(user_id, status);

-- ============================================================
-- ROW LEVEL SECURITY
-- Backend uses the SERVICE ROLE key (bypasses RLS) — these policies
-- are a safety net in case the anon/user key is ever used client-side.
-- ============================================================
alter table profiles enable row level security;
alter table assessments enable row level security;
alter table assessment_responses enable row level security;
alter table eq_results enable row level security;
alter table mood_logs enable row level security;
alter table journal_entries enable row level security;
alter table growth_tasks enable row level security;
alter table habits enable row level security;
alter table reflection_reminders enable row level security;

create policy "own profile" on profiles for all using (auth.uid() = id);
create policy "own assessments" on assessments for all using (auth.uid() = user_id);
create policy "own eq results" on eq_results for all using (auth.uid() = user_id);
create policy "own mood logs" on mood_logs for all using (auth.uid() = user_id);
create policy "own journal" on journal_entries for all using (auth.uid() = user_id);
create policy "own tasks" on growth_tasks for all using (auth.uid() = user_id);
create policy "own habits" on habits for all using (auth.uid() = user_id);
create policy "own reminders" on reflection_reminders for all using (auth.uid() = user_id);

-- assessment_responses: check via parent assessment
create policy "own responses" on assessment_responses for all
  using (exists (select 1 from assessments a where a.id = assessment_id and a.user_id = auth.uid()));

-- ============================================================
-- TRIGGER: auto-create profile row on signup
-- ============================================================
create function public.handle_new_user()
returns trigger as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, new.raw_user_meta_data->>'full_name');
  return new;
end;
$$ language plpgsql security definer;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

