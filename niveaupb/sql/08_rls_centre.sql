-- NiveauPB · bloc 8 sur 14 : sécurité (RLS) — centres, personnel, groupes, joueurs, grille

alter table public.npb_centres  enable row level security;
alter table public.npb_membres  enable row level security;
alter table public.npb_groupes  enable row level security;
alter table public.npb_joueurs  enable row level security;
alter table public.npb_niveaux  enable row level security;
alter table public.npb_mesures  enable row level security;
alter table public.npb_criteres enable row level security;

create policy npb_centres_lire on public.npb_centres for select to authenticated
  using (private.npb_est_personnel(id) or id in (select private.npb_mes_centres_joueur()));
create policy npb_centres_modifier on public.npb_centres for update to authenticated
  using (private.npb_est_admin(id)) with check (private.npb_est_admin(id));

create policy npb_membres_lire on public.npb_membres for select to authenticated
  using (user_id = (select auth.uid()) or private.npb_est_personnel(centre_id));
create policy npb_membres_ajouter on public.npb_membres for insert to authenticated
  with check (private.npb_est_admin(centre_id));
create policy npb_membres_modifier on public.npb_membres for update to authenticated
  using (private.npb_est_admin(centre_id)) with check (private.npb_est_admin(centre_id));
create policy npb_membres_retirer on public.npb_membres for delete to authenticated
  using (private.npb_est_admin(centre_id) and user_id <> (select auth.uid()));

create policy npb_groupes_lire on public.npb_groupes for select to authenticated
  using (private.npb_est_personnel(centre_id) or centre_id in (select private.npb_mes_centres_joueur()));
create policy npb_groupes_ecrire on public.npb_groupes for all to authenticated
  using (private.npb_est_admin(centre_id)) with check (private.npb_est_admin(centre_id));

create policy npb_joueurs_lire on public.npb_joueurs for select to authenticated
  using (private.npb_est_personnel(centre_id) or user_id = (select auth.uid()));
create policy npb_joueurs_ajouter on public.npb_joueurs for insert to authenticated
  with check (private.npb_est_personnel(centre_id));
create policy npb_joueurs_modifier on public.npb_joueurs for update to authenticated
  using (private.npb_est_personnel(centre_id)) with check (private.npb_est_personnel(centre_id));
create policy npb_joueurs_retirer on public.npb_joueurs for delete to authenticated
  using (private.npb_est_admin(centre_id));

-- La grille se lit par tous les comptes ; elle ne se modifie que dans l'éditeur SQL.
create policy npb_niveaux_lire  on public.npb_niveaux  for select to authenticated using (true);
create policy npb_mesures_lire  on public.npb_mesures  for select to authenticated using (true);
create policy npb_criteres_lire on public.npb_criteres for select to authenticated using (true);
