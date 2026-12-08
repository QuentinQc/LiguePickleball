-- NiveauPB · bloc 1 sur 14 : types
-- Toutes les tables de NiveauPB commencent par npb_ pour ne pas se mêler à celles de Dinkeo.

create type public.npb_role          as enum ('admin', 'instructeur', 'personnel');
create type public.npb_type_seance   as enum ('evaluation', 'classement', 'suivi');
create type public.npb_captation     as enum ('camera', 'telephone');
create type public.npb_statut_seance as enum ('planifiee', 'a_saisir', 'terminee', 'annulee');
create type public.npb_couche        as enum ('mesure', 'strategie');
create type public.npb_type_mesure   as enum ('pct', 'val');
create type public.npb_sens          as enum ('min', 'max');
create type public.npb_statut_eval   as enum ('brouillon', 'publiee');
create type public.npb_confiance     as enum ('faible', 'moyenne', 'elevee');
create type public.npb_statut_resa   as enum ('demandee', 'confirmee', 'annulee');
