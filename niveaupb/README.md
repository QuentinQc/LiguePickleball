# NiveauPB (nom temporaire) · V1 « évaluation assistée »

Cote de niveau de pickleball (2.0 à 3.5) calculée à partir de critères observés par un instructeur.
Pilote : Centre Pickleball Saguenay. Ce dossier est indépendant de Dinkeo (`../index.html` n'est pas touché).

## Fichiers

| Fichier | Rôle |
|---|---|
| `sql/01…15_*.sql` | Schéma Supabase en 15 petits blocs, à coller **un à la fois**, dans l'ordre |
| `index.html` | Console du centre (styles) |
| `console.js` | Console du centre (écrans) |
| `donnees.js` | Accès aux données : Supabase, ou démo en mémoire |
| `cote.js` | Calcul de la cote, copie exacte de la fonction SQL, pour l'aperçu en direct |
| `grille-demo.js` | Copie de la grille pour le mode démo (à régénérer si la grille change) |

Démo sans base : `niveaupb/?demo` (données fictives gardées dans le navigateur).

## Utilisation

1. **Évaluer une vidéo** : coller le lien (YouTube non répertoriée, Google Drive ou Vimeo), choisir de 1 à 4 joueurs
   (avec un repère, ex. « chandail bleu »), puis « Commencer l'évaluation ».
2. Saisir les critères de chaque joueur en regardant la vidéo ; passer d'un joueur à l'autre par les onglets.
3. **Publier** : le joueur reçoit sa cote. Une « séance » est créée en coulisse pour regrouper la vidéo et ses joueurs.

## Installer la base

1. Dans l'éditeur SQL de Supabase, exécuter les blocs `01` à `13` dans l'ordre, puis `15` (lien vidéo).
2. Bloc `14` : remplacer `VOTRE_COURRIEL` par le courriel d'un compte qui existe déjà, puis l'exécuter.
   Ce compte devient administrateur du Centre Pickleball Saguenay.
3. Ouvrir `niveaupb/` et se connecter avec ce compte.

Toutes les tables commencent par `npb_` ; elles peuvent vivre dans le même projet que Dinkeo
(les joueurs gardent alors le même compte) ou dans un projet à part (changer l'adresse et la clé dans `donnees.js`).

## Modèle

- **Centres** et **personnel** (`npb_membres` : admin, instructeur, personnel).
- **Joueurs** ; `user_id` relie un joueur à son compte de l'app. L'app ne gère pas les ligues : elle sert
  seulement au processus d'évaluation (les tables `npb_groupes` et `npb_changements_groupe` existent mais ne sont pas utilisées).
- **Grille** : `npb_niveaux`, `npb_mesures` (ce que l'instructeur compte, une seule fois par évaluation),
  `npb_criteres` (un seuil sur une mesure pour un niveau). Ex. la mesure « service et retour » sert aux
  quatre critères 50 / 60 / 70 / 80 %.
- **Séances** (type, captation, terrain, horaire, instructeur, lien vers la vidéo : YouTube, Google Drive ou Vimeo ;
  la vidéo n'est pas stockée dans Supabase) et leurs **4 joueurs** en position A, B, C, D.
- **Évaluations** (une par joueur et par séance), **observations** (une par mesure), **cotes** (écrites seulement
  par la fonction serveur), **demandes d'évaluation** des joueurs.

Sécurité (RLS) : le personnel ne voit que son centre ; un joueur ne voit que sa fiche, et son évaluation
seulement une fois publiée ; personne ne peut écrire une cote à la main.

## Calcul de la cote (`npb_calculer_cote`)

- Une mesure vue moins de 5 fois est « non observée » et ne compte pas.
- Pour chaque niveau : score = 70 % × part des mesures directes atteintes + 20 % × part des indices
  stratégiques atteints + 10 % × quiz réussi. Une partie sans rien d'observé est retirée et les autres
  poids sont ramenés sur 100 %.
- Niveau atteint si score ≥ 80 %, au moins une mesure directe observée, et tous les niveaux inférieurs atteints.
- Confiance : faible sous 50 points analysés, moyenne de 50 à 150, élevée au-delà.

## À confirmer

- Seuils marqués « À calibrer » dans l'écran Grille (seuls les 50 / 60 / 70 / 80 % du service sont officiels).
- Note de passage du quiz par niveau (proposé : 50 / 60 / 70 / 80 %).
- Interprétation retenue pour combiner la règle des 80 % et la pondération 70 / 20 / 10 (ci-dessus).
