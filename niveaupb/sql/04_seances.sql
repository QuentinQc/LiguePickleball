-- NiveauPB · bloc 4 sur 14 : séances et joueurs de la séance

create table public.npb_seances (
  id                uuid primary key default gen_random_uuid(),
  centre_id         uuid not null references public.npb_centres(id) on delete cascade,
  type              public.npb_type_seance not null,
  captation         public.npb_captation not null,
  terrain           text,
  debut             timestamptz not null,
  duree_min         int not null default 90 check (duree_min between 15 and 480),
  statut            public.npb_statut_seance not null default 'planifiee',
  instructeur_id    uuid references auth.users(id) on delete set null,
  envoyer_resultats boolean not null default true,
  notes             text,
  video_path        text,
  created_by        uuid default auth.uid() references auth.users(id) on delete set null,
  created_at        timestamptz not null default now()
);
create index npb_seances_centre_debut_idx on public.npb_seances (centre_id, debut);
create index npb_seances_instructeur_idx on public.npb_seances (instructeur_id);
create index npb_seances_created_by_idx on public.npb_seances (created_by);

-- 4 joueurs au plus : A et B (équipe 1), C et D (équipe 2).
-- A et C commencent à droite (côté pair), B et D à gauche.
create table public.npb_seance_joueurs (
  seance_id uuid not null references public.npb_seances(id) on delete cascade,
  position  char(1) not null check (position in ('A', 'B', 'C', 'D')),
  joueur_id uuid not null references public.npb_joueurs(id) on delete restrict,
  chandail  text,
  primary key (seance_id, position),
  unique (seance_id, joueur_id)
);
create index npb_seance_joueurs_joueur_idx on public.npb_seance_joueurs (joueur_id);
