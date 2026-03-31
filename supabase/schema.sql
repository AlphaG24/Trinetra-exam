create extension if not exists "pgcrypto";

-- TABLE 1: students
create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  name varchar(255) not null,
  roll_number varchar(50) not null unique,
  email varchar(255) not null,
  branch varchar(100) not null,
  section varchar(50) not null,
  registered_at timestamptz default now(),
  constraint students_email_format check (email ~* '^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}$')
);
create index if not exists students_roll_number_idx on public.students (roll_number);
create index if not exists students_email_idx on public.students (email);
create index if not exists students_branch_section_idx on public.students (branch, section);
alter table public.students enable row level security;

-- TABLE 2: exams
create table if not exists public.exams (
  id varchar(100) primary key,
  title varchar(255) not null,
  description text,
  total_questions integer not null,
  duration_minutes integer not null,
  total_marks numeric(10,2) not null,
  marks_per_correct numeric(5,2) default 4.0,
  marks_per_wrong numeric(5,2) default -1.0,
  marks_per_unattempted numeric(5,2) default 0.0,
  enable_shuffling boolean default true,
  max_violations integer default 3,
  fullscreen_required boolean default true,
  calculator_enabled boolean default true,
  is_active boolean default true,
  scheduled_start_at timestamptz,
  created_at timestamptz default now(),
  constraint exams_total_marks_check check (total_marks > 0),
  constraint exams_duration_check check (duration_minutes > 0)
);
alter table public.exams enable row level security;

-- TABLE 3: questions
create table if not exists public.questions (
  id serial primary key,
  exam_id varchar(100) references public.exams(id) on delete cascade,
  question_text text not null,
  question_type varchar(20) default 'mcq' check (question_type in ('mcq', 'numerical', 'msq')),
  option_a text,
  option_b text,
  option_c text,
  option_d text,
  correct_option varchar(10),
  difficulty varchar(20) check (difficulty in ('easy', 'medium', 'hard')),
  subject varchar(100),
  topic varchar(100),
  marks numeric(5,2) default 4.0,
  negative_marks numeric(5,2) default 0.0,
  image_url text,
  created_at timestamptz default now()
);
create index if not exists questions_exam_id_idx on public.questions (exam_id);
create index if not exists questions_type_idx on public.questions (question_type);
create index if not exists questions_difficulty_idx on public.questions (difficulty);
alter table public.questions enable row level security;

-- TABLE 4: exam_sessions
create table if not exists public.exam_sessions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid references public.students(id) on delete cascade,
  exam_id varchar(100) references public.exams(id),
  session_token varchar(255) not null unique,
  status varchar(20) default 'active' check (status in ('active', 'completed', 'auto_submitted', 'expired')),
  submission_type varchar(50) check (submission_type in ('manual', 'auto_violation', 'auto_timeout', 'auto_time_up', 'timeout_no_resume')),
  violation_count integer default 0 check (violation_count >= 0),
  max_violations integer default 3,
  started_at timestamptz default now(),
  submitted_at timestamptz,
  last_activity timestamptz default now(),
  allocated_duration integer,
  ip_address inet,
  user_agent text
);
create index if not exists exam_sessions_student_id_idx on public.exam_sessions (student_id);
create index if not exists exam_sessions_exam_id_idx on public.exam_sessions (exam_id);
create index if not exists exam_sessions_token_idx on public.exam_sessions (session_token);
create index if not exists exam_sessions_status_idx on public.exam_sessions (status);
create index if not exists exam_sessions_started_idx on public.exam_sessions (started_at desc);
create index if not exists exam_sessions_student_exam_idx on public.exam_sessions (student_id, exam_id);
alter table public.exam_sessions enable row level security;

-- TABLE 5: student_question_mapping
create table if not exists public.student_question_mapping (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.exam_sessions(id) on delete cascade,
  original_question_id integer references public.questions(id) on delete cascade,
  shuffled_position integer not null,
  option_order text[],
  created_at timestamptz default now(),
  constraint sqm_unique_position unique (session_id, shuffled_position),
  constraint sqm_unique_question unique (session_id, original_question_id)
);
create index if not exists sqm_session_idx on public.student_question_mapping (session_id);
create index if not exists sqm_question_idx on public.student_question_mapping (original_question_id);
alter table public.student_question_mapping enable row level security;

alter table public.student_question_mapping
  add column if not exists option_order text[];

-- TABLE 6: student_responses
create table if not exists public.student_responses (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.exam_sessions(id) on delete cascade,
  question_id integer references public.questions(id) on delete cascade,
  selected_option varchar(10),
  marked_for_review boolean default false,
  time_spent integer default 0,
  first_visited_at timestamptz,
  last_modified_at timestamptz default now(),
  answer_change_count integer default 0,
  constraint student_response_unique unique (session_id, question_id)
);
create index if not exists student_responses_session_idx on public.student_responses (session_id);
create index if not exists student_responses_question_idx on public.student_responses (question_id);
create index if not exists student_responses_review_idx on public.student_responses (marked_for_review);
alter table public.student_responses enable row level security;

-- TABLE 7: violation_logs
create table if not exists public.violation_logs (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.exam_sessions(id) on delete cascade,
  violation_type varchar(50) not null check (violation_type in ('tab_switch', 'window_minimize', 'fullscreen_exit', 'browser_blur', 'copy_attempt', 'paste_attempt', 'screenshot_attempt', 'resumed_successfully', 'timeout_expired')),
  violation_count integer,
  action_taken varchar(50) check (action_taken in ('warning_5sec', 'auto_submit', 'exam_continued', 'session_terminated')),
  violation_time timestamptz default now(),
  question_number integer,
  metadata jsonb
);
create index if not exists violation_logs_session_idx on public.violation_logs (session_id);
create index if not exists violation_logs_type_idx on public.violation_logs (violation_type);
create index if not exists violation_logs_time_idx on public.violation_logs (violation_time desc);
alter table public.violation_logs enable row level security;

-- TABLE 8: exam_results
create table if not exists public.exam_results (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.exam_sessions(id) on delete cascade unique,
  student_id uuid references public.students(id) on delete cascade,
  exam_id varchar(100) references public.exams(id),
  total_questions integer not null,
  attempted integer default 0,
  unattempted integer default 0,
  correct integer default 0,
  wrong integer default 0,
  marked_for_review_count integer default 0,
  total_marks_possible numeric(10,2),
  marks_obtained numeric(10,2),
  percentage numeric(5,2),
  rank integer,
  percentile numeric(5,2),
  total_time_taken integer,
  average_time_per_question numeric(10,2),
  result_status varchar(20) default 'calculated' check (result_status in ('calculated', 'published', 'withheld')),
  result_published_at timestamptz,
  calculated_at timestamptz default now()
);
create index if not exists exam_results_student_idx on public.exam_results (student_id);
create index if not exists exam_results_exam_idx on public.exam_results (exam_id);
create index if not exists exam_results_percentage_idx on public.exam_results (percentage desc);
create index if not exists exam_results_rank_idx on public.exam_results (rank);
alter table public.exam_results enable row level security;

-- TABLE 9: feedback
create table if not exists public.feedback (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.exam_sessions(id) on delete cascade unique,
  student_id uuid references public.students(id),
  difficulty_rating integer check (difficulty_rating between 1 and 5),
  ui_experience_rating integer check (ui_experience_rating between 1 and 5),
  calculator_rating integer check (calculator_rating between 1 and 5),
  overall_experience integer check (overall_experience between 1 and 5),
  technical_issues text,
  suggestions text,
  positive_feedback text,
  would_recommend integer check (would_recommend between 1 and 5),
  submitted_at timestamptz default now()
);
alter table public.feedback enable row level security;

-- TABLE 10: audit_log
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  student_id uuid references public.students(id),
  session_id uuid references public.exam_sessions(id),
  action_type varchar(50) not null,
  action_details jsonb,
  timestamp timestamptz default now(),
  ip_address inet,
  user_agent text,
  success boolean default true,
  error_message text
);
create index if not exists audit_log_student_idx on public.audit_log (student_id);
create index if not exists audit_log_session_idx on public.audit_log (session_id);
create index if not exists audit_log_time_idx on public.audit_log (timestamp desc);
create index if not exists audit_log_action_idx on public.audit_log (action_type);
alter table public.audit_log enable row level security;

-- Trigger: update last_activity on response insert/update
create or replace function public.update_session_last_activity()
returns trigger
language plpgsql
as $$
begin
  update public.exam_sessions
  set last_activity = now()
  where id = new.session_id;
  return new;
end;
$$;

drop trigger if exists trg_update_last_activity on public.student_responses;
create trigger trg_update_last_activity
after insert or update on public.student_responses
for each row
execute function public.update_session_last_activity();

-- Function: calculate exam result
create or replace function public.calculate_exam_result(p_session_id uuid)
returns table(correct_count integer, wrong_count integer, attempted_count integer, score numeric)
language plpgsql
as $$
declare
  v_exam_id varchar(100);
begin
  select es.exam_id
    into v_exam_id
  from public.exam_sessions es
  where es.id = p_session_id;

  if v_exam_id is null then
    correct_count := 0;
    wrong_count := 0;
    attempted_count := 0;
    score := 0;
    return;
  end if;

  select
    count(*) filter (where sr.selected_option is not null and sr.selected_option <> '') as attempted_count,
    count(*) filter (where sr.selected_option is not null and sr.selected_option <> '' and sr.selected_option = q.correct_option) as correct_count,
    count(*) filter (where sr.selected_option is not null and sr.selected_option <> '' and sr.selected_option <> q.correct_option) as wrong_count,
    coalesce(sum(
      case
        when sr.selected_option is not null and sr.selected_option <> '' and sr.selected_option = q.correct_option then coalesce(q.marks, 0)
        when sr.selected_option is not null and sr.selected_option <> '' and sr.selected_option <> q.correct_option then
          case
            when q.question_type = 'mcq' then (
              -1 * (
                case
                  when coalesce(q.negative_marks, 0) > 0 then coalesce(q.negative_marks, 0)
                  else coalesce(q.marks, 0) / 3.0
                end
              )
            )
            else 0
          end
        else 0
      end
    ), 0)
  into attempted_count, correct_count, wrong_count, score
  from public.questions q
  left join public.student_responses sr
    on sr.question_id = q.id and sr.session_id = p_session_id
  where q.exam_id = v_exam_id;

  return;
end;
$$;

-- View: student exam summary
create or replace view public.vw_student_exam_summary as
select
  s.id as student_id,
  s.name,
  s.roll_number,
  s.email,
  s.branch,
  s.section,
  es.id as session_id,
  es.exam_id,
  es.status,
  es.started_at,
  es.submitted_at,
  er.total_questions,
  er.attempted,
  er.unattempted,
  er.correct,
  er.wrong,
  er.marks_obtained,
  er.percentage,
  er.rank,
  er.percentile,
  er.total_time_taken
from public.students s
join public.exam_sessions es on es.student_id = s.id
left join public.exam_results er on er.session_id = es.id;

-- View: live exam monitoring
create or replace view public.vw_live_exam_monitoring as
select
  es.id as session_id,
  s.name as student_name,
  s.roll_number,
  es.exam_id,
  es.started_at,
  es.last_activity,
  es.violation_count,
  coalesce(resp.answered_count, 0) as answered_count
from public.exam_sessions es
join public.students s on s.id = es.student_id
left join (
  select session_id, count(*) as answered_count
  from public.student_responses
  where selected_option is not null and selected_option <> ''
  group by session_id
) resp on resp.session_id = es.id
where es.status = 'active';

-- RLS Policies (service role only; backend uses service key)
drop policy if exists "service_role_students" on public.students;
create policy "service_role_students" on public.students
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
drop policy if exists "service_role_exams" on public.exams;
create policy "service_role_exams" on public.exams
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
drop policy if exists "service_role_questions" on public.questions;
create policy "service_role_questions" on public.questions
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
drop policy if exists "service_role_sessions" on public.exam_sessions;
create policy "service_role_sessions" on public.exam_sessions
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
drop policy if exists "service_role_mappings" on public.student_question_mapping;
create policy "service_role_mappings" on public.student_question_mapping
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
drop policy if exists "service_role_responses" on public.student_responses;
create policy "service_role_responses" on public.student_responses
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
drop policy if exists "service_role_violations" on public.violation_logs;
create policy "service_role_violations" on public.violation_logs
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
drop policy if exists "service_role_results" on public.exam_results;
create policy "service_role_results" on public.exam_results
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
drop policy if exists "service_role_feedback" on public.feedback;
create policy "service_role_feedback" on public.feedback
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');
drop policy if exists "service_role_audit" on public.audit_log;
create policy "service_role_audit" on public.audit_log
  for all using (auth.role() = 'service_role') with check (auth.role() = 'service_role');

-- Safe browser & feedback additions (v2.0)
alter table public.exams
  add column if not exists exit_password varchar(128),
  add column if not exists feedback_enabled boolean default true,
  add column if not exists feedback_mandatory boolean default false,
  add column if not exists feedback_template jsonb,
  add column if not exists unsaved_answer_warning boolean default true;

-- Admin re-entry controls (v2.0)
alter table public.exam_sessions
  add column if not exists re_entry_allowed boolean default false,
  add column if not exists re_entry_count integer default 0,
  add column if not exists re_entry_reason text,
  add column if not exists re_entry_granted_by text,
  add column if not exists re_entry_granted_at timestamptz,
  add column if not exists re_entry_type varchar(20),
  add column if not exists time_override_minutes integer;
