-- NiveauPB · bloc 5 sur 14 : évaluations, observations, cotes

create table public.npb_evaluations (
  id               uuid primary key default gen_random_uuid(),
  seance_id        uuid not null references public.npb_seances(id) on delete cascade,
  joueur_id        uuid not null references public.npb_joueurs(id) on delete cascade,
  centre_id        uuid not null references public.npb_centres(id) on delete cascade,
  instructeur_id   uuid default auth.uid() references auth.users(id) on delete set null,
  points_analyses  int not null default 0 check (points_analyses >= 0),
  quiz_score       numeric check (quiz_score between 0 and 100),
  note_instructeur text,
  statut           public.npb_statut_eval not null default 'brouillon',
  publiee_le       timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (seance_id, joueur_id)
);
create index npb_evaluations_joueur_idx on public.npb_evaluations (joueur_id);
create index npb_evaluations_centre_idx on public.npb_evaluations (centre_id);
create index npb_evaluations_instructeur_idx on public.npb_evaluations (instructeur_id);

create table public.npb_observations (
  evaluation_id uuid not null references public.npb_evaluations(id) on delete cascade,
  mesure_code   text not null references public.npb_mesures(code),
  occasions     int not null default 0 check (occasions >= 0),
  nombre        int check (nombre >= 0),
  valeur        numeric,
  primary key (evaluation_id, mesure_code),
  check (nombre is null or nombre <= occasions)
);
create index npb_observations_mesure_idx on public.npb_observations (mesure_code);

-- Écrite seulement par npb_calculer_cote().
create table public.npb_cotes (
  evaluation_id   uuid primary key references public.npb_evaluations(id) on delete cascade,
  joueur_id       uuid not null references public.npb_joueurs(id) on delete cascade,
  centre_id       uuid not null references public.npb_centres(id) on delete cascade,
  cote            numeric(2,1),
  confiance       public.npb_confiance not null,
  points_analyses int not null,
  detail          jsonb not null,
  calculee_le     timestamptz not null default now()
);
create index npb_cotes_joueur_idx on public.npb_cotes (joueur_id);
create index npb_cotes_centre_idx on public.npb_cotes (centre_id);
