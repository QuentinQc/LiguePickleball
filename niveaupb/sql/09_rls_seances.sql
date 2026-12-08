-- NiveauPB · bloc 9 sur 14 : sécurité (RLS) — séances, évaluations, cotes, historique, demandes

alter table public.npb_seances            enable row level security;
alter table public.npb_seance_joueurs     enable row level security;
alter table public.npb_evaluations        enable row level security;
alter table public.npb_observations       enable row level security;
alter table public.npb_cotes              enable row level security;
alter table public.npb_changements_groupe enable row level security;
alter table public.npb_reservations       enable row level security;

create policy npb_seances_lire on public.npb_seances for select to authenticated
  using (private.npb_est_personnel(centre_id) or id in (select private.npb_mes_seances()));
create policy npb_seances_ajouter on public.npb_seances for insert to authenticated
  with check (private.npb_est_personnel(centre_id));
create policy npb_seances_modifier on public.npb_seances for update to authenticated
  using (private.npb_est_personnel(centre_id)) with check (private.npb_est_personnel(centre_id));
create policy npb_seances_retirer on public.npb_seances for delete to authenticated
  using (private.npb_est_admin(centre_id));

create policy npb_sj_lire on public.npb_seance_joueurs for select to authenticated
  using (joueur_id in (select private.npb_mes_joueurs())
         or exists (select 1 from public.npb_seances s where s.id = seance_id and private.npb_est_personnel(s.centre_id)));
create policy npb_sj_ecrire on public.npb_seance_joueurs for all to authenticated
  using (exists (select 1 from public.npb_seances s where s.id = seance_id and private.npb_est_personnel(s.centre_id)))
  with check (exists (select 1 from public.npb_seances s join public.npb_joueurs j on j.id = joueur_id
                      where s.id = seance_id and j.centre_id = s.centre_id and private.npb_est_personnel(s.centre_id)));

-- Le joueur ne voit son évaluation qu'une fois publiée.
create policy npb_eval_lire on public.npb_evaluations for select to authenticated
  using (private.npb_est_personnel(centre_id)
         or (statut = 'publiee' and joueur_id in (select private.npb_mes_joueurs())));
create policy npb_eval_ecrire on public.npb_evaluations for all to authenticated
  using (private.npb_est_personnel(centre_id)) with check (private.npb_est_personnel(centre_id));

create policy npb_obs_lire on public.npb_observations for select to authenticated
  using (exists (select 1 from public.npb_evaluations e where e.id = evaluation_id));
create policy npb_obs_ecrire on public.npb_observations for all to authenticated
  using (exists (select 1 from public.npb_evaluations e where e.id = evaluation_id and private.npb_est_personnel(e.centre_id)))
  with check (exists (select 1 from public.npb_evaluations e where e.id = evaluation_id and private.npb_est_personnel(e.centre_id)));

create policy npb_cotes_lire on public.npb_cotes for select to authenticated
  using (exists (select 1 from public.npb_evaluations e where e.id = evaluation_id));

create policy npb_chg_lire on public.npb_changements_groupe for select to authenticated
  using (private.npb_est_personnel(centre_id) or joueur_id in (select private.npb_mes_joueurs()));
create policy npb_chg_ajouter on public.npb_changements_groupe for insert to authenticated
  with check (private.npb_est_personnel(centre_id));

create policy npb_resa_lire on public.npb_reservations for select to authenticated
  using (private.npb_est_personnel(centre_id) or joueur_id in (select private.npb_mes_joueurs()));
create policy npb_resa_demander on public.npb_reservations for insert to authenticated
  with check (statut = 'demandee' and seance_id is null
              and exists (select 1 from public.npb_joueurs j where j.id = joueur_id
                          and j.centre_id = npb_reservations.centre_id and j.user_id = (select auth.uid())));
create policy npb_resa_modifier on public.npb_reservations for update to authenticated
  using (private.npb_est_personnel(centre_id)) with check (private.npb_est_personnel(centre_id));
