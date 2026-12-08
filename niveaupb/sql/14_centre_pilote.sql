-- NiveauPB · bloc 14 sur 14 : centre pilote et premier administrateur
-- 1) Le compte doit déjà exister (ex. votre compte Dinkeo si NiveauPB est dans le même projet), puis
-- 2) remplacez VOTRE_COURRIEL ci-dessous et exécutez le bloc.

with c as (
  insert into public.npb_centres (nom, ville) values ('Centre Pickleball Saguenay', 'Saguenay')
  returning id
)
insert into public.npb_membres (centre_id, user_id, role, nom_affiche)
select c.id, u.id, 'admin', 'Administration'
from c, auth.users u
where lower(u.email) = lower('VOTRE_COURRIEL');
