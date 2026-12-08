-- NiveauPB · bloc 2 sur 14 : centres, personnel, groupes, joueurs

create table public.npb_centres (
  id         uuid primary key default gen_random_uuid(),
  nom        text not null,
  ville      text,
  created_at timestamptz not null default now()
);

-- Personnel d'un centre : admin, instructeur ou personnel (captation).
create table public.npb_membres (
  centre_id   uuid not null references public.npb_centres(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        public.npb_role not null,
  nom_affiche text,
  created_at  timestamptz not null default now(),
  primary key (centre_id, user_id)
);
create index npb_membres_user_idx on public.npb_membres (user_id);

-- Groupes et ligues du centre (ex. « Ligue du mardi », niveau 2.5).
create table public.npb_groupes (
  id        uuid primary key default gen_random_uuid(),
  centre_id uuid not null references public.npb_centres(id) on delete cascade,
  nom       text not null,
  niveau    numeric(2,1),
  actif     boolean not null default true
);
create index npb_groupes_centre_idx on public.npb_groupes (centre_id);

-- Un joueur existe dans un centre ; user_id se remplit quand il crée son compte.
create table public.npb_joueurs (
  id                 uuid primary key default gen_random_uuid(),
  centre_id          uuid not null references public.npb_centres(id) on delete cascade,
  user_id            uuid references auth.users(id) on delete set null,
  prenom             text not null,
  nom                text not null default '',
  courriel           text,
  groupe_id          uuid references public.npb_groupes(id) on delete set null,
  cote_actuelle      numeric(2,1),
  confiance_actuelle public.npb_confiance,
  cote_le            timestamptz,
  created_at         timestamptz not null default now()
);
create index npb_joueurs_centre_idx on public.npb_joueurs (centre_id);
create index npb_joueurs_groupe_idx on public.npb_joueurs (groupe_id);
create unique index npb_joueurs_user_uniq on public.npb_joueurs (centre_id, user_id) where user_id is not null;
create unique index npb_joueurs_courriel_uniq on public.npb_joueurs (centre_id, lower(courriel)) where courriel is not null;
