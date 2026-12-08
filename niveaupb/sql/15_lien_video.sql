-- NiveauPB · bloc 15 : lien vers la vidéo de la séance (YouTube non répertoriée, Google Drive, Vimeo…)
-- La vidéo n'est pas stockée dans Supabase : seulement son adresse.

alter table public.npb_seances
  add column if not exists video_url text
  constraint npb_seances_video_url_ok check (video_url is null or (video_url ~ '^https://' and length(video_url) <= 500));
