-- NiveauPB · bloc 13 sur 14 : critères par niveau
-- officiel = true : seuil tiré de la grille de Pickleball Canada. Les autres sont à calibrer.

insert into public.npb_criteres (code, niveau, mesure_code, nom, sens, seuil, officiel, ordre, conseil) values
 ('2.0-service',      2.0, 'service',      'Service et retour réussis',        'min', 50, true,  1, 'Viser le centre du terrain au service et au retour, sans chercher la force.'),
 ('2.0-echanges',     2.0, 'echanges',     'Échanges courts tenus',            'min', 3,  false, 2, 'Garder la balle en jeu : 3 coups par point en moyenne.'),
 ('2.0-coups-base',   2.0, 'coups-base',   'Coup droit, revers et volée',      'min', 3,  false, 3, 'Utiliser les trois coups de base pendant la partie.'),
 ('2.0-deux-rebonds', 2.0, 'deux-rebonds', 'Règle des deux rebonds',           'max', 1,  false, 4, 'Laisser rebondir le retour et le 3e coup.'),
 ('2.0-position',     2.0, 'position',     'Position au service et au retour', 'min', 80, false, 5, 'Receveur au fond, partenaire du receveur à la ligne de cuisine.'),
 ('2.0-dinks',        2.0, 'dinks-tentes', 'Tentatives de dinks',              'min', 3,  false, 6, 'Essayer quelques coups courts depuis la ligne de cuisine.'),

 ('2.5-service',      2.5, 'service',      'Service et retour réussis',        'min', 60, true,  1, 'Service régulier : la même routine à chaque fois.'),
 ('2.5-echanges',     2.5, 'echanges',     'Échanges plus longs',              'min', 5,  false, 2, 'Allonger les échanges : 5 coups par point en moyenne.'),
 ('2.5-coup-droit',   2.5, 'coup-droit',   'Contrôle du coup droit',           'min', 70, false, 3, 'Coup droit en jeu 7 fois sur 10 : raquette devant, geste court.'),
 ('2.5-hors-jeu',     2.5, 'hors-jeu',     'Balles hors jeu limitées',         'max', 20, false, 4, 'Moins de fautes longues ou de côté : viser 1 m à l''intérieur des lignes.'),
 ('2.5-filet-bas',    2.5, 'filet-bas',    'Balle basse au-dessus du filet',   'min', 50, false, 5, 'Faire passer la balle plus bas au-dessus du filet.'),
 ('2.5-montee',       2.5, 'montee',       'Montée vers la cuisine',           'min', 30, false, 6, 'Après le retour, avancer jusqu''à la ligne de cuisine.'),
 ('2.5-regles',       2.5, 'regles',       'Règles maîtrisées',                'max', 1,  false, 7, 'Revoir la cuisine, les deux rebonds et l''ordre de service.'),

 ('3.0-service',      3.0, 'service',      'Service et retour réussis',        'min', 70, true,  1, 'Service et retour en jeu 7 fois sur 10.'),
 ('3.0-montee',       3.0, 'montee',       'Montée régulière à la cuisine',    'min', 50, false, 2, 'Monter à la cuisine sur au moins un point sur deux.'),
 ('3.0-volees',       3.0, 'volees',       'Volées au filet',                  'min', 2,  false, 3, 'Tenir 2 à 3 volées de suite au filet.'),
 ('3.0-dinks',        3.0, 'dinks-suite',  'Échanges de dinks',                'min', 2,  false, 4, 'Tenir des séquences de 2 à 3 dinks.'),
 ('3.0-equipe',       3.0, 'equipe',       'Déplacement en équipe',            'min', 60, false, 5, 'Monter et reculer avec son partenaire, à distance stable.'),
 ('3.0-revers',       3.0, 'revers',       'Contrôle du revers',               'min', 50, false, 6, 'Revers en jeu une fois sur deux : ne plus l''éviter.'),
 ('3.0-lob',          3.0, 'lob-cd',       'Lob en coup droit',                'min', 40, false, 7, 'Lob en coup droit en jeu 4 fois sur 10.'),
 ('3.0-coordination', 3.0, 'coordination', 'Communication entre partenaires',  'max', 20, false, 8, 'Annoncer « à moi », « toi », « out » ; couvrir le centre.'),

 ('3.5-service',      3.5, 'service',          'Service et retour réussis',    'min', 80, true,  1, 'Service et retour en jeu 8 fois sur 10.'),
 ('3.5-retours',      3.5, 'retours-profonds', 'Retours profonds',             'min', 50, false, 2, 'Retour dans le dernier tiers du terrain une fois sur deux.'),
 ('3.5-drop',         3.5, 'drop',             'Troisième coup en drop',       'min', 50, false, 3, 'Drop au 3e coup qui tombe dans la cuisine une fois sur deux.'),
 ('3.5-montee',       3.5, 'montee-rapide',    'Montée rapide à la cuisine',   'min', 70, false, 4, 'Arriver à la ligne en 3 s ou moins après le retour.'),
 ('3.5-vitesse',      3.5, 'vitesse',          'Contrôle de la vitesse',       'max', 30, false, 5, 'Bloquer et ralentir les balles rapides au lieu de les frapper.'),
 ('3.5-smash',        3.5, 'smash',            'Retour des smashs',            'min', 30, false, 6, 'Reculer et remettre en jeu au moins 3 smashs sur 10.'),
 ('3.5-lobs',         3.5, 'lobs-deux',        'Lobs des deux côtés',          'min', 2,  false, 7, 'Lober aussi en revers.'),
 ('3.5-dinks',        3.5, 'dinks-suite',      'Échanges de dinks soutenus',   'min', 4,  false, 8, 'Tenir des échanges de 4 dinks ou plus avant d''attaquer.'),
 ('3.5-attaque',      3.5, 'attaque',          'Choix d''attaque',             'min', 70, false, 9, 'Attaquer seulement les balles hautes.'),
 ('3.5-placement',    3.5, 'placement',        'Placement loin des adversaires','min', 50, false, 10, 'Placer la balle loin des adversaires ; cibler le joueur le plus faible.');
