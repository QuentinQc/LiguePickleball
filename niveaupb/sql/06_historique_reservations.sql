-- NiveauPB · bloc 6 sur 14 : historique des groupes et demandes d'évaluation

create table public.npb_changements_groupe (
  id         uuid primary key default gen_random_uuid(),
  centre_id  uuid not null references public.npb_centres(id) on delete cascade,
  joueur_id  uuid not null references public.npb_joueurs(id) on delete cascade,
  de_groupe  uuid references public.npb_groupes(id) on delete set null,
  vers_groupe uuid references public.npb_groupes(id) on delete set null,
  raison     text,
  par        uuid default auth.uid() references auth.users(id) on delete set null,
  le         timestamptz not null default now()
);
create index npb_chg_joueur_idx on public.npb_changements_groupe (joueur_id);
create index npb_chg_centre_idx on public.npb_changements_groupe (centre_id);
create index npb_chg_de_idx on public.npb_changements_groupe (de_groupe);
create index npb_chg_vers_idx on public.npb_changements_groupe (vers_groupe);
create index npb_chg_par_idx on public.npb_changements_groupe (par);

-- Demandes d'évaluation faites depuis l'app du joueur.
create table public.npb_reservations (
  id         uuid primary key default gen_random_uuid(),
  centre_id  uuid not null references public.npb_centres(id) on delete cascade,
  joueur_id  uuid not null references public.npb_joueurs(id) on delete cascade,
  seance_id  uuid references public.npb_seances(id) on delete set null,
  message    text,
  statut     public.npb_statut_resa not null default 'demandee',
  created_at timestamptz not null default now()
);
create index npb_resa_centre_idx on public.npb_reservations (centre_id, statut);
create index npb_resa_joueur_idx on public.npb_reservations (joueur_id);
create index npb_resa_seance_idx on public.npb_reservations (seance_id);
