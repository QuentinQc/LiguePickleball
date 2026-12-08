-- NiveauPB · bloc 11 sur 14 : publier une évaluation et changer un joueur de groupe

-- Publie l'évaluation, recalcule la cote et met à jour la fiche du joueur.
-- Quand toutes les évaluations de la séance sont publiées, la séance passe à « terminée ».
create or replace function public.npb_publier_evaluation(p_evaluation uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e record; v jsonb;
begin
  select * into e from public.npb_evaluations where id = p_evaluation;
  if e.id is null or not private.npb_est_personnel(e.centre_id) then raise exception 'Accès refusé'; end if;
  update public.npb_evaluations set statut = 'publiee', publiee_le = now() where id = e.id;
  v := public.npb_calculer_cote(e.id);
  update public.npb_seances s set statut = 'terminee'
  where s.id = e.seance_id and s.statut <> 'annulee'
    and not exists (select 1 from public.npb_evaluations x where x.seance_id = s.id and x.statut <> 'publiee');
  return v;
end $$;

-- Change le groupe d'un joueur et garde une trace du changement.
create or replace function public.npb_changer_groupe(p_joueur uuid, p_groupe uuid, p_raison text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare j record;
begin
  select * into j from public.npb_joueurs where id = p_joueur;
  if j.id is null or not private.npb_est_personnel(j.centre_id) then raise exception 'Accès refusé'; end if;
  if p_groupe is not null and not exists (select 1 from public.npb_groupes g where g.id = p_groupe and g.centre_id = j.centre_id) then
    raise exception 'Groupe d''un autre centre';
  end if;
  if j.groupe_id is not distinct from p_groupe then return; end if;
  update public.npb_joueurs set groupe_id = p_groupe where id = j.id;
  insert into public.npb_changements_groupe (centre_id, joueur_id, de_groupe, vers_groupe, raison)
  values (j.centre_id, j.id, j.groupe_id, p_groupe, p_raison);
end $$;

revoke all on function public.npb_publier_evaluation(uuid), public.npb_changer_groupe(uuid, uuid, text) from public, anon;
grant execute on function public.npb_publier_evaluation(uuid), public.npb_changer_groupe(uuid, uuid, text) to authenticated;
