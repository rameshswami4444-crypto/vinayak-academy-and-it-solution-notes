-- Multiple course enrollment support.
-- Execute in Supabase SQL Editor after reviewing the existing constraints.
create table if not exists public.course_enrollments (
    id uuid primary key default gen_random_uuid(),
    student_id text not null references public.students(id) on delete cascade,
    course_id uuid not null references public.courses(id) on delete cascade,
    status text not null default 'active',
    start_date date,
    end_date date,
    enrolled_by text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint course_enrollments_student_course_key unique (student_id, course_id)
);

create index if not exists course_enrollments_student_id_idx
    on public.course_enrollments(student_id);
create index if not exists course_enrollments_course_id_idx
    on public.course_enrollments(course_id);

-- Backfill only the existing primary course; no new courses are assigned.
insert into public.course_enrollments (student_id, course_id, status)
select s.id, s.course_id, 'active'
from public.students s
where s.course_id is not null
  and not exists (
      select 1 from public.course_enrollments e
      where e.student_id = s.id and e.course_id = s.course_id
  );
