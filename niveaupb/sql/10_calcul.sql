-- NiveauPB · bloc 10 sur 14 : calcul de la cote
-- Règles (la même logique est copiée dans niveaupb/cote.js pour l'aperçu en direct) :
--   · une mesure vue moins de 5 fois est « non observée » et ne compte pas ;
--   · pour chaque niveau : score = 70 % × part des mesures atteintes
--                                + 20 % × part des indices stratégiques atteints
--                                + 10 % × quiz réussi (score ≥ seuil du niveau) ;
--     une couche sans rien d'observé est retirée et les poids restants sont ramenés sur 100 % ;
--   · un niveau est atteint si son score ≥ 80 %, s'il a au moins une mesure directe observée
--     et si tous les niveaux inférieurs sont atteints ;
--   · confiance : faible sous 50 points analysés, moyenne de 50 à 150, élevée au-delà.

create or replace function public.npb_calculer_cote(p_evaluation uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  e record; n record; c record;
  v_val numeric; v_statut text;
  v_criteres jsonb := '[]'; v_niveaux jsonb := '[]';
  m_obs int; m_ok int; s_obs int; s_ok int;
  w numeric; tot numeric; v_score numeric; v_quiz boolean;
  v_prec boolean := true; v_atteint boolean; v_cote numeric(2,1) := null; v_conf public.npb_confiance;
  v_detail jsonb;
begin
  select * into e from public.npb_evaluations where id = p_evaluation;
  if e.id is null then raise exception 'Évaluation introuvable'; end if;
  if not private.npb_est_personnel(e.centre_id) then raise exception 'Accès refusé'; end if;

  for n in select * from public.npb_niveaux order by code loop
    m_obs := 0; m_ok := 0; s_obs := 0; s_ok := 0;
    for c in
      select cr.code, cr.nom, cr.sens, cr.seuil, cr.officiel, m.couche, m.type, m.unite,
             o.occasions, o.nombre, o.valeur
      from public.npb_criteres cr
      join public.npb_mesures m on m.code = cr.mesure_code
      left join public.npb_observations o on o.evaluation_id = e.id and o.mesure_code = cr.mesure_code
      where cr.niveau = n.code and cr.actif
      order by cr.ordre, cr.code
    loop
      if c.type = 'pct' then
        v_val := case when coalesce(c.occasions, 0) > 0 and c.nombre is not null
                      then round(100.0 * c.nombre / c.occasions, 1) end;
      else
        v_val := c.valeur;
      end if;
      if coalesce(c.occasions, 0) < 5 or v_val is null then
        v_statut := 'non_observe';
      elsif (c.sens = 'min' and v_val >= c.seuil) or (c.sens = 'max' and v_val <= c.seuil) then
        v_statut := 'atteint';
      else
        v_statut := 'manque';
      end if;
      if v_statut <> 'non_observe' then
        if c.couche = 'mesure' then m_obs := m_obs + 1; if v_statut = 'atteint' then m_ok := m_ok + 1; end if;
        else s_obs := s_obs + 1; if v_statut = 'atteint' then s_ok := s_ok + 1; end if; end if;
      end if;
      v_criteres := v_criteres || jsonb_build_object('code', c.code, 'niveau', n.code, 'nom', c.nom,
        'couche', c.couche, 'sens', c.sens, 'seuil', c.seuil, 'unite', c.unite,
        'occasions', coalesce(c.occasions, 0), 'valeur', v_val, 'statut', v_statut);
    end loop;

    v_quiz := case when e.quiz_score is null then null else e.quiz_score >= n.seuil_quiz end;
    w := 0; tot := 0;
    if m_obs > 0 then w := w + 0.7; tot := tot + 0.7 * m_ok / m_obs; end if;
    if s_obs > 0 then w := w + 0.2; tot := tot + 0.2 * s_ok / s_obs; end if;
    if v_quiz is not null then w := w + 0.1; tot := tot + case when v_quiz then 0.1 else 0 end; end if;
    v_score := case when m_obs > 0 then round(100 * tot / w, 1) end;
    v_atteint := v_prec and m_obs > 0 and 100 * tot / w >= 80;
    if v_atteint then v_cote := n.code; end if;
    v_prec := v_atteint;
    v_niveaux := v_niveaux || jsonb_build_object('code', n.code, 'nom', n.nom, 'score', v_score,
      'atteint', v_atteint, 'mesures_observees', m_obs, 'mesures_atteintes', m_ok,
      'strategie_observee', s_obs, 'strategie_atteinte', s_ok, 'quiz', v_quiz);
  end loop;

  v_conf := case when e.points_analyses < 50 then 'faible'
                 when e.points_analyses <= 150 then 'moyenne' else 'elevee' end;
  v_detail := jsonb_build_object('cote', v_cote, 'confiance', v_conf,
    'points_analyses', e.points_analyses, 'quiz_score', e.quiz_score,
    'niveaux', v_niveaux, 'criteres', v_criteres);

  insert into public.npb_cotes (evaluation_id, joueur_id, centre_id, cote, confiance, points_analyses, detail, calculee_le)
  values (e.id, e.joueur_id, e.centre_id, v_cote, v_conf, e.points_analyses, v_detail, now())
  on conflict (evaluation_id) do update set cote = excluded.cote, confiance = excluded.confiance,
    points_analyses = excluded.points_analyses, detail = excluded.detail, calculee_le = excluded.calculee_le;

  if e.statut = 'publiee' then
    update public.npb_joueurs set cote_actuelle = v_cote, confiance_actuelle = v_conf, cote_le = coalesce(e.publiee_le, now())
    where id = e.joueur_id;
  end if;
  return v_detail;
end $$;

revoke all on function public.npb_calculer_cote(uuid) from public, anon;
grant execute on function public.npb_calculer_cote(uuid) to authenticated;
