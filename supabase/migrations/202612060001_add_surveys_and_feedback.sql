-- Surveys and platform feedback (202612060001).
--
-- Surveys (судалгаа) replace the Google Form: school admins and teachers build
-- a survey (short answer, paragraph, one choice, several choices, a 1–5
-- scale), choose who answers it (students, staff or everyone; students can be
-- narrowed to grades), open it and read the results.
--
-- * surveys: the survey. Questions live inline as JSON, each with a
--   server-assigned id; they freeze once the first answer arrives.
-- * survey_respondents: who has answered, one row per person, so each person
--   answers once. Kept apart from the answers on purpose.
-- * survey_responses: the answers. In an anonymous survey profile_id and
--   homeroom stay empty and the time is kept to the day only, so answers
--   cannot be matched back to the respondents list by time.
--
-- Feedback: anyone signed in can tell the platform team about a problem or an
-- idea; platform admins read them.
--
-- Access model: all tables are server-only. The app reads and writes them
-- with the service role after checking who is acting.

create table if not exists public.surveys (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  created_by_profile_id uuid references public.profiles(id) on delete set null,
  title text not null,
  description text,
  audience text not null default 'students',
  grades integer[],
  anonymous boolean not null default false,
  status text not null default 'draft',
  questions jsonb not null default '[]'::jsonb,
  opened_at timestamptz,
  closes_at timestamptz,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint surveys_title_length check (length(btrim(title)) between 1 and 160),
  constraint surveys_description_length check (description is null or length(description) <= 2000),
  constraint surveys_audience_check check (audience in ('students', 'staff', 'everyone')),
  constraint surveys_status_check check (status in ('draft', 'open', 'closed')),
  constraint surveys_questions_array check (jsonb_typeof(questions) = 'array' and jsonb_array_length(questions) <= 30),
  constraint surveys_grades_range check (grades is null or (cardinality(grades) between 1 and 12 and grades <@ array[1,2,3,4,5,6,7,8,9,10,11,12]))
);

create index if not exists surveys_school_status_idx
  on public.surveys (school_id, status, created_at desc);

create table if not exists public.survey_respondents (
  survey_id uuid not null references public.surveys(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete cascade,
  responded_at timestamptz not null default now(),
  primary key (survey_id, profile_id)
);

create index if not exists survey_respondents_profile_idx
  on public.survey_respondents (profile_id);

create table if not exists public.survey_responses (
  id uuid primary key default gen_random_uuid(),
  survey_id uuid not null references public.surveys(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete cascade,
  profile_id uuid references public.profiles(id) on delete set null,
  role text not null,
  grade_level integer,
  homeroom text,
  answers jsonb not null default '[]'::jsonb,
  submitted_on date not null default current_date,
  constraint survey_responses_role_check check (role in ('student', 'teacher', 'school_admin')),
  constraint survey_responses_answers_array check (jsonb_typeof(answers) = 'array')
);

create index if not exists survey_responses_survey_idx
  on public.survey_responses (survey_id);

alter table public.surveys enable row level security;
alter table public.survey_respondents enable row level security;
alter table public.survey_responses enable row level security;
revoke all on public.surveys from anon, authenticated;
revoke all on public.survey_respondents from anon, authenticated;
revoke all on public.survey_responses from anon, authenticated;

create table if not exists public.platform_feedback (
  id uuid primary key default gen_random_uuid(),
  school_id uuid references public.schools(id) on delete set null,
  profile_id uuid references public.profiles(id) on delete set null,
  role text,
  kind text not null default 'idea',
  message text not null,
  page_path text,
  status text not null default 'new',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint platform_feedback_kind_check check (kind in ('problem', 'idea', 'question', 'other')),
  constraint platform_feedback_status_check check (status in ('new', 'seen', 'done')),
  constraint platform_feedback_message_length check (length(btrim(message)) between 1 and 2000),
  constraint platform_feedback_path check (page_path is null or (page_path ~ '^/' and length(page_path) <= 300))
);

create index if not exists platform_feedback_status_idx
  on public.platform_feedback (status, created_at desc);

alter table public.platform_feedback enable row level security;
revoke all on public.platform_feedback from anon, authenticated;
