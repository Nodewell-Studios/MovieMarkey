-- Contact us (NOD-468): the same table as feedback (0016), now with a "kind".
-- A message from the Contact us form is a row with kind bug, suggestion, question or other,
-- and no stars. A star-rating from the feedback card stays kind 'feedback' and must have stars.
--
-- Who can do what is unchanged from 0016: you send as yourself (still 5 a day across both),
-- you read and delete only your own, nobody edits. The team reads it with the Supabase connector.
--
-- If you do this: let a 'feedback' row have no stars
-- Then this happens: the star-rating card can send an empty rating. The check below stops it.

alter table public.feedback add column kind text not null default 'feedback'
  check (kind in ('feedback', 'bug', 'suggestion', 'question', 'other'));
alter table public.feedback alter column stars drop not null;
alter table public.feedback add constraint feedback_stars_for_feedback
  check (kind <> 'feedback' or stars is not null);

grant insert (kind) on public.feedback to authenticated;

-- How the team reads messages (connector, runs as owner):
--   select f.created_at, f.kind, f.text, p.display_name
--   from public.feedback f left join public.profiles p on p.id = f.person_id
--   where f.kind <> 'feedback' order by f.created_at desc;
