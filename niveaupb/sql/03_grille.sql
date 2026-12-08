-- NiveauPB · bloc 3 sur 14 : la grille (niveaux, mesures, critères)

create table public.npb_niveaux (
  code        numeric(2,1) primary key,
  nom         text not null,
  description text,
  seuil_quiz  numeric not null check (seuil_quiz between 0 and 100)
);

-- Une mesure se saisit une seule fois par évaluation (ex. service et retour).
--   pct : on compte des occasions et un nombre ; valeur = nombre / occasions × 100
--   val : on compte des occasions et on saisit une valeur (moyenne, fautes par partie…)
create table public.npb_mesures (
  code             text primary key,
  nom              text not null,
  couche           public.npb_couche not null default 'mesure',
  type             public.npb_type_mesure not null,
  libelle_occasions text not null,
  libelle_nombre    text not null,
  unite            text not null default '%',
  aide             text,
  ordre            int not null default 0
);

-- Un critère = un seuil sur une mesure, pour un niveau.
create table public.npb_criteres (
  code        text primary key,
  niveau      numeric(2,1) not null references public.npb_niveaux(code),
  mesure_code text not null references public.npb_mesures(code),
  nom         text not null,
  sens        public.npb_sens not null,
  seuil       numeric not null,
  officiel    boolean not null default false,
  conseil     text,
  ordre       int not null default 0,
  actif       boolean not null default true,
  unique (niveau, mesure_code)
);
create index npb_criteres_mesure_idx on public.npb_criteres (mesure_code);
