-- NiveauPB · bloc 7 sur 14 : fonctions d'accès et cohérence
-- Placées dans un schéma « private » que l'API ne publie pas.

create schema if not exists private;
grant usage on schema private to authenticated;

create or replace function private.npb_est_personnel(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.npb_membres m
                 where m.centre_id = c and m.user_id = (select auth.uid()));
$$;

create or replace function private.npb_est_admin(c uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.npb_membres m
                 where m.centre_id = c and m.user_id = (select auth.uid()) and m.role = 'admin');
$$;

-- Fiches joueur liées au compte connecté (un compte peut jouer dans plusieurs centres).
create or replace function private.npb_mes_joueurs()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select j.id from public.npb_joueurs j where j.user_id = (select auth.uid());
$$;

create or replace function private.npb_mes_centres_joueur()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select j.centre_id from public.npb_joueurs j where j.user_id = (select auth.uid());
$$;

create or replace function private.npb_mes_seances()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select sj.seance_id from public.npb_seance_joueurs sj
  join public.npb_joueurs j on j.id = sj.joueur_id
  where j.user_id = (select auth.uid());
$$;

revoke all on function private.npb_est_personnel(uuid), private.npb_est_admin(uuid),
  private.npb_mes_joueurs(), private.npb_mes_centres_joueur(), private.npb_mes_seances() from public, anon;
grant execute on function private.npb_est_personnel(uuid), private.npb_est_admin(uuid),
  private.npb_mes_joueurs(), private.npb_mes_centres_joueur(), private.npb_mes_seances() to authenticated;

-- Une évaluation prend toujours le centre de sa séance, et le joueur doit être de ce centre.
create or replace function private.npb_eval_coherence()
returns trigger language plpgsql set search_path = '' as $$
begin
  select s.centre_id into new.centre_id from public.npb_seances s where s.id = new.seance_id;
  if not exists (select 1 from public.npb_joueurs j where j.id = new.joueur_id and j.centre_id = new.centre_id) then
    raise exception 'Ce joueur n''appartient pas au centre de la séance';
  end if;
  new.updated_at := now();
  return new;
end $$;

revoke all on function private.npb_eval_coherence() from public, anon, authenticated;

create trigger npb_eval_coherence before insert or update on public.npb_evaluations
  for each row execute function private.npb_eval_coherence();
