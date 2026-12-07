-- Teachers: their own clubs and activities, not the whole school.
--
-- Until now current_user_can_manage_school() returned true for teachers and
-- school admins alike, so every policy built on it gave a teacher the same
-- school-wide reach as an admin. From here:
--
-- * current_user_can_manage_school()  school admins only.
-- * current_user_is_school_staff()    admins and teachers (the old meaning),
--   kept where every staff member should still read or write: announcements,
--   reading profiles and rosters (names on lists, portfolios).
-- * current_user_advises_club()       the club's supervising teacher
--   (clubs.advisor_profile_id).
-- * current_user_teaches_event()      a teacher who created the activity, is
--   its responsible teacher, or supervises the club running it.
--
-- Teachers keep full access to the clubs they supervise and the activities
-- they run. Students, invite codes, parent links, the school site, club
-- proposals, other clubs' members and other teachers' unapproved activities
-- become school-admin only.

-- 1. Helpers --------------------------------------------------------------

create or replace function public.current_user_is_school_staff(target_school_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select target_school_id = public.current_profile_school_id()
    and public.current_profile_role() in ('school_admin', 'teacher')
$$;

create or replace function public.current_user_can_manage_school(target_school_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select target_school_id = public.current_profile_school_id()
    and public.current_profile_role() = 'school_admin'
$$;

create or replace function public.current_user_advises_club(target_club_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select target_club_id is not null
    and public.current_profile_role() = 'teacher'
    and exists (
      select 1
      from public.clubs c
      where c.id = target_club_id
        and c.school_id = public.current_profile_school_id()
        and c.advisor_profile_id = auth.uid()
    )
$$;

-- Row form, for policies on events themselves (no lookup of the same table).
create or replace function public.current_user_teaches_event_row(
  event_school_id uuid,
  event_club_id uuid,
  event_created_by uuid,
  event_responsible_staff uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.current_profile_role() = 'teacher'
    and event_school_id = public.current_profile_school_id()
    and (
      event_created_by = auth.uid()
      or event_responsible_staff = auth.uid()
      or public.current_user_advises_club(event_club_id)
    )
$$;

create or replace function public.current_user_teaches_event(target_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.events e
    where e.id = target_event_id
      and public.current_user_teaches_event_row(
        e.school_id, e.club_id, e.created_by_profile_id, e.responsible_staff_id
      )
  )
$$;

revoke all on function public.current_user_is_school_staff(uuid) from public;
revoke all on function public.current_user_advises_club(uuid) from public;
revoke all on function public.current_user_teaches_event_row(uuid, uuid, uuid, uuid) from public;
revoke all on function public.current_user_teaches_event(uuid) from public;
grant execute on function public.current_user_is_school_staff(uuid) to authenticated;
grant execute on function public.current_user_advises_club(uuid) to authenticated;
grant execute on function public.current_user_teaches_event_row(uuid, uuid, uuid, uuid) to authenticated;
grant execute on function public.current_user_teaches_event(uuid) to authenticated;

-- 2. Functions that decide club and event rights --------------------------

create or replace function public.current_user_can_manage_event(target_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.current_user_is_platform_admin()
    or exists (
    select 1
    from public.events e
    where e.id = target_event_id
      and (
        public.current_user_can_manage_school(e.school_id)
        or public.current_user_is_club_leader(e.club_id)
        or public.current_user_teaches_event_row(
          e.school_id, e.club_id, e.created_by_profile_id, e.responsible_staff_id
        )
      )
  )
$$;

create or replace function public.current_user_can_manage_event_owner_school(target_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.current_user_is_platform_admin()
    or exists (
    select 1
    from public.events e
    where e.id = target_event_id
      and (
        public.current_user_can_manage_school(e.school_id)
        or public.current_user_teaches_event_row(
          e.school_id, e.club_id, e.created_by_profile_id, e.responsible_staff_id
        )
      )
  )
$$;

create or replace function public.current_user_can_share_event_with_school(
  target_event_id uuid,
  target_school_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.events e
    where e.id = target_event_id
      and e.status = 'approved'
      and (
        public.current_user_is_platform_admin()
        or public.current_user_can_manage_school(e.school_id)
        or public.current_user_teaches_event_row(
          e.school_id, e.club_id, e.created_by_profile_id, e.responsible_staff_id
        )
      )
      and public.schools_have_approved_connection(e.school_id, target_school_id)
  )
$$;

create or replace function public.current_user_can_edit_club_profile(target_club_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.clubs c
    join public.schools s on s.id = c.school_id
    where c.id = target_club_id
      and s.status = 'active'
      and (
        public.current_user_is_platform_admin()
        or (
          c.school_id = public.current_profile_school_id()
          and (
            public.current_user_can_manage_school(c.school_id)
            or public.current_user_is_club_leader(c.id)
            or public.current_user_advises_club(c.id)
          )
        )
      )
  )
$$;

create or replace function public.current_user_can_view_club_profile(target_club_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.clubs c
    join public.schools s on s.id = c.school_id
    where c.id = target_club_id
      and s.status = 'active'
      and (
        public.current_user_is_platform_admin()
        or (
          c.school_id = public.current_profile_school_id()
          and (
            c.status = 'active'
            or public.current_user_can_manage_school(c.school_id)
            or public.current_user_is_club_leader(c.id)
            or public.current_user_advises_club(c.id)
          )
        )
      )
  )
$$;

create or replace function public.current_user_can_edit_event_poster(target_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.events e
    join public.schools s on s.id = e.school_id
    where e.id = target_event_id
      and s.status = 'active'
      and (
        public.current_platform_admin_can_use_event_school(e.school_id)
        or public.current_user_can_manage_school(e.school_id)
        or public.current_user_teaches_event_row(
          e.school_id, e.club_id, e.created_by_profile_id, e.responsible_staff_id
        )
        or (
          (
            e.status in ('draft', 'rejected')
            or (e.status = 'pending_approval' and e.poster_path is null)
          )
          and exists (
            select 1
            from public.profiles p
            where p.id = auth.uid()
              and p.school_id = e.school_id
              and p.status = 'active'
              and p.role = 'student'
          )
          and public.current_user_is_club_leader(e.club_id)
        )
      )
  )
$$;

create or replace function public.current_user_can_read_event_poster(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  target_school_id uuid;
  target_event_id uuid;
begin
  if object_name !~
    '^[0-9a-f-]{36}/[0-9a-f-]{36}/poster/[0-9a-f-]{36}\.(jpg|png|webp)$'
  then
    return false;
  end if;

  begin
    target_school_id := split_part(object_name, '/', 1)::uuid;
    target_event_id := split_part(object_name, '/', 2)::uuid;
  exception
    when invalid_text_representation then
      return false;
  end;

  return public.event_poster_path_is_valid(
      object_name,
      target_school_id,
      target_event_id
    )
    and exists (
      select 1
      from public.events e
      where e.id = target_event_id
        and e.school_id = target_school_id
        and e.poster_path = object_name
        and (
          public.current_user_is_platform_admin()
          or public.current_user_can_manage_school(e.school_id)
          or public.current_user_teaches_event_row(
            e.school_id, e.club_id, e.created_by_profile_id, e.responsible_staff_id
          )
          or (
            exists (
              select 1
              from public.profiles p
              where p.id = auth.uid()
                and p.school_id = e.school_id
                and p.status = 'active'
            )
            and e.status in ('approved', 'completed')
          )
          or (
            exists (
              select 1
              from public.profiles p
              where p.id = auth.uid()
                and p.school_id = e.school_id
                and p.status = 'active'
                and p.role = 'student'
            )
            and public.current_user_is_club_leader(e.club_id)
          )
          or (
            e.status = 'approved'
            and exists (
              select 1
              from public.profiles p
              where p.id = auth.uid()
                and p.school_id = public.current_profile_school_id()
                and p.status = 'active'
            )
            and exists (
              select 1
              from public.event_school_shares ess
              where ess.event_id = e.id
                and ess.school_id = public.current_profile_school_id()
            )
            and public.schools_have_approved_connection(
              e.school_id,
              public.current_profile_school_id()
            )
          )
        )
    );
end;
$$;

-- The service-role variants used by the app after its own checks.
create or replace function public.club_profile_actor_can_edit_media(
  actor_profile_id uuid,
  target_club_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.clubs c
    join public.schools s on s.id = c.school_id
    where c.id = target_club_id
      and s.status = 'active'
      and (
        exists (
          select 1
          from public.platform_admins pa
          where pa.profile_id = actor_profile_id
            and pa.status = 'active'
        )
        or exists (
          select 1
          from public.profiles p
          where p.id = actor_profile_id
            and p.school_id = c.school_id
            and p.status = 'active'
            and (
              p.role = 'school_admin'
              or (p.role = 'teacher' and c.advisor_profile_id = p.id)
            )
        )
        or exists (
          select 1
          from public.profiles p
          join public.student_rosters sr
            on sr.profile_id = p.id
           and sr.school_id = p.school_id
           and sr.status = 'active'
          join public.club_memberships cm
            on cm.student_roster_id = sr.id
           and cm.school_id = sr.school_id
           and cm.club_id = c.id
           and cm.role = 'leader'
           and cm.status = 'active'
          where p.id = actor_profile_id
            and p.school_id = c.school_id
            and p.status = 'active'
            and p.role = 'student'
        )
      )
  )
$$;

create or replace function public.event_poster_actor_can_edit(
  actor_profile_id uuid,
  target_event_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.events e
    join public.schools s on s.id = e.school_id
    where e.id = target_event_id
      and s.status = 'active'
      and (
        exists (
          select 1
          from public.platform_admins pa
          where pa.profile_id = actor_profile_id
            and pa.status = 'active'
        )
        or exists (
          select 1
          from public.profiles p
          where p.id = actor_profile_id
            and p.school_id = e.school_id
            and p.status = 'active'
            and (
              p.role = 'school_admin'
              or (
                p.role = 'teacher'
                and (
                  e.created_by_profile_id = p.id
                  or e.responsible_staff_id = p.id
                  or exists (
                    select 1
                    from public.clubs c
                    where c.id = e.club_id
                      and c.advisor_profile_id = p.id
                  )
                )
              )
            )
        )
        or (
          (
            e.status in ('draft', 'rejected')
            or (e.status = 'pending_approval' and e.poster_path is null)
          )
          and exists (
            select 1
            from public.profiles p
            join public.student_rosters sr
              on sr.profile_id = p.id
             and sr.school_id = p.school_id
             and sr.status = 'active'
            join public.club_memberships cm
              on cm.student_roster_id = sr.id
             and cm.school_id = sr.school_id
             and cm.club_id = e.club_id
             and cm.role = 'leader'
             and cm.status = 'active'
            where p.id = actor_profile_id
              and p.school_id = e.school_id
              and p.status = 'active'
              and p.role = 'student'
          )
        )
      )
  )
$$;

create or replace function public.enforce_event_staff_cancellation_notice()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  cancellation_notice_changed boolean;
begin
  cancellation_notice_changed := case
    when tg_op = 'INSERT' then new.cancellation_notice is not null
    else new.cancellation_notice is distinct from old.cancellation_notice
  end;

  if current_user = 'authenticated'
    and cancellation_notice_changed
    and not (
      public.current_user_is_platform_admin()
      or public.current_user_can_manage_school(new.school_id)
      or public.current_user_teaches_event_row(
        new.school_id, new.club_id, new.created_by_profile_id, new.responsible_staff_id
      )
    )
  then
    raise exception using
      errcode = '42501',
      message = 'event cancellation notices require staff authority';
  end if;

  return new;
end;
$$;

-- 3. Policies -------------------------------------------------------------

-- Announcements: every staff member still posts and archives school news.
drop policy if exists "Announcements are visible to school members" on public.announcements;
create policy "Announcements are visible to school members"
  on public.announcements for select to authenticated
  using (
    school_id = public.current_profile_school_id()
    and (status = 'active' or public.current_user_is_school_staff(school_id))
  );

drop policy if exists "School staff can create announcements" on public.announcements;
create policy "School staff can create announcements"
  on public.announcements for insert to authenticated
  with check (
    public.current_user_is_school_staff(school_id)
    and created_by_profile_id = auth.uid()
    and status in ('active', 'archived')
  );

drop policy if exists "School staff can update announcements" on public.announcements;
create policy "School staff can update announcements"
  on public.announcements for update to authenticated
  using (public.current_user_is_school_staff(school_id))
  with check (
    public.current_user_is_school_staff(school_id)
    and status in ('active', 'archived')
  );

-- Names stay readable to all staff (member lists, portfolios, attendance).
drop policy if exists "Profiles are visible to self and school staff" on public.profiles;
create policy "Profiles are visible to self and school staff"
  on public.profiles for select to authenticated
  using (id = auth.uid() or public.current_user_is_school_staff(school_id));

drop policy if exists "Rosters are visible to staff and the roster student" on public.student_rosters;
create policy "Rosters are visible to staff and the roster student"
  on public.student_rosters for select to authenticated
  using (public.current_user_is_school_staff(school_id) or profile_id = auth.uid());

-- Teachers no longer create or edit student accounts.
drop policy if exists "Teachers can update student profiles" on public.profiles;
drop policy if exists "School staff can create allowed profiles" on public.profiles;
create policy "School staff can create allowed profiles"
  on public.profiles for insert to authenticated
  with check (
    school_id = public.current_profile_school_id()
    and public.current_profile_role() = 'school_admin'
    and role in ('school_admin', 'teacher', 'student')
  );

-- Events: everyone sees approved activities; a teacher also sees and edits
-- the ones they run.
drop policy if exists "Events are visible by role and approval state" on public.events;
create policy "Events are visible by role and approval state"
  on public.events for select to authenticated
  using (
    public.current_user_can_manage_school(school_id)
    or public.current_user_teaches_event_row(school_id, club_id, created_by_profile_id, responsible_staff_id)
    or (
      school_id = public.current_profile_school_id()
      and status in ('approved', 'completed')
    )
    or (
      status = 'approved'
      and exists (
        select 1
        from public.event_school_shares ess
        where ess.event_id = events.id
          and ess.school_id = public.current_profile_school_id()
      )
      and public.schools_have_approved_connection(school_id, public.current_profile_school_id())
    )
    or public.current_user_is_club_leader(club_id)
  );

drop policy if exists "School staff can update events" on public.events;
create policy "School staff can update events"
  on public.events for update to authenticated
  using (
    public.current_user_can_manage_school(school_id)
    or public.current_user_teaches_event_row(school_id, club_id, created_by_profile_id, responsible_staff_id)
  )
  with check (
    public.current_user_can_manage_school(school_id)
    or public.current_user_teaches_event_row(school_id, club_id, created_by_profile_id, responsible_staff_id)
  );

drop policy if exists "Staff and club leaders can create events" on public.events;
create policy "Staff and club leaders can create events"
  on public.events for insert to authenticated
  with check (
    school_id = public.current_profile_school_id()
    and (
      public.current_user_can_manage_school(school_id)
      or (public.current_profile_role() = 'teacher' and created_by_profile_id = auth.uid())
      or public.current_user_is_club_leader(club_id)
    )
    and (
      public.current_profile_is_staff()
      or status in ('draft', 'pending_approval')
    )
  );

-- Attendees and check-ins: the activity's own teacher, or a school admin.
drop policy if exists "School event managers can create attendees" on public.event_attendees;
create policy "School event managers can create attendees"
  on public.event_attendees for insert to authenticated
  with check (
    school_id = public.current_profile_school_id()
    and (public.current_user_can_manage_school(school_id) or public.current_user_teaches_event(event_id))
    and exists (
      select 1 from public.events e
      where e.id = event_attendees.event_id and e.school_id = event_attendees.school_id
    )
  );

drop policy if exists "School event managers can update attendees" on public.event_attendees;
create policy "School event managers can update attendees"
  on public.event_attendees for update to authenticated
  using (
    school_id = public.current_profile_school_id()
    and (public.current_user_can_manage_school(school_id) or public.current_user_teaches_event(event_id))
    and exists (
      select 1 from public.events e
      where e.id = event_attendees.event_id and e.school_id = event_attendees.school_id
    )
  )
  with check (
    school_id = public.current_profile_school_id()
    and (public.current_user_can_manage_school(school_id) or public.current_user_teaches_event(event_id))
    and exists (
      select 1 from public.events e
      where e.id = event_attendees.event_id and e.school_id = event_attendees.school_id
    )
  );

drop policy if exists "Checkins are visible to managers and self" on public.attendance_checkins;
create policy "Checkins are visible to managers and self"
  on public.attendance_checkins for select to authenticated
  using (
    (
      (public.current_user_can_manage_school(school_id) or public.current_user_teaches_event(event_id))
      and exists (
        select 1 from public.events e
        where e.id = attendance_checkins.event_id and e.school_id = attendance_checkins.school_id
      )
    )
    or student_roster_id = public.current_student_roster_id()
    or attendee_profile_id = auth.uid()
  );

drop policy if exists "Event managers can create checkins" on public.attendance_checkins;
create policy "Event managers can create checkins"
  on public.attendance_checkins for insert to authenticated
  with check (
    school_id = public.current_profile_school_id()
    and (public.current_user_can_manage_school(school_id) or public.current_user_teaches_event(event_id))
    and exists (
      select 1 from public.events e
      where e.id = attendance_checkins.event_id and e.school_id = attendance_checkins.school_id
    )
  );

-- Club members and requests: the supervising teacher, or a school admin.
drop policy if exists "Club memberships are visible to relevant school members" on public.club_memberships;
create policy "Club memberships are visible to relevant school members"
  on public.club_memberships for select to authenticated
  using (
    public.current_user_can_manage_school(school_id)
    or public.current_user_advises_club(club_id)
    or student_roster_id = public.current_student_roster_id()
    or public.current_user_is_club_leader(club_id)
  );

drop policy if exists "School staff can create club memberships" on public.club_memberships;
create policy "School staff can create club memberships"
  on public.club_memberships for insert to authenticated
  with check (
    public.current_user_can_manage_school(school_id)
    or (school_id = public.current_profile_school_id() and public.current_user_advises_club(club_id))
  );

drop policy if exists "School staff can update club memberships" on public.club_memberships;
create policy "School staff can update club memberships"
  on public.club_memberships for update to authenticated
  using (
    public.current_user_can_manage_school(school_id)
    or (school_id = public.current_profile_school_id() and public.current_user_advises_club(club_id))
  )
  with check (
    public.current_user_can_manage_school(school_id)
    or (school_id = public.current_profile_school_id() and public.current_user_advises_club(club_id))
  );

drop policy if exists "Students read their own join requests; staff read their school" on public.club_join_requests;
create policy "Students read their own join requests; staff read their school"
  on public.club_join_requests for select to authenticated
  using (
    profile_id = auth.uid()
    or public.current_user_can_manage_school(school_id)
    or public.current_user_advises_club(club_id)
  );

drop policy if exists "Students read their own leave requests; staff read their school" on public.club_leave_requests;
create policy "Students read their own leave requests; staff read their school"
  on public.club_leave_requests for select to authenticated
  using (
    profile_id = auth.uid()
    or public.current_user_can_manage_school(school_id)
    or public.current_user_advises_club(club_id)
  );

-- Everything else built on current_user_can_manage_school() (invite codes,
-- rosters insert/update, clubs insert/update, club proposals, parent links,
-- student interests, school pages) is now school-admin only through the
-- redefined function above.
