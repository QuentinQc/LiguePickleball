-- NiveauPB · bloc 12 sur 14 : niveaux et mesures de la grille
-- Seuils du quiz : propositions de départ, à confirmer.

insert into public.npb_niveaux (code, nom, description, seuil_quiz) values
 (2.0, 'Débutant', 'Sert, garde la balle en jeu quelques échanges et connaît les règles de base.', 50),
 (2.5, 'Novice', 'Échanges plus longs, contrôle du coup droit, commence à monter au filet.', 60),
 (3.0, 'Intermédiaire', 'Service fiable, monte à la cuisine, joue en équipe, tente dinks et lobs.', 70),
 (3.5, 'Intermédiaire avancé', 'S''adapte aux vitesses, drop au 3e coup, joue agressivement à la cuisine.', 80);

insert into public.npb_mesures (code, nom, couche, type, libelle_occasions, libelle_nombre, unite, ordre) values
 ('service',          'Service et retour',               'mesure',    'pct', 'Services et retours', 'En jeu', '%', 10),
 ('echanges',         'Longueur des échanges',           'mesure',    'val', 'Points observés', 'Coups par point (moyenne)', 'coups', 20),
 ('coups-base',       'Coups de base',                   'mesure',    'val', 'Coups observés', 'Types vus : coup droit, revers, volée (0 à 3)', 'types', 30),
 ('deux-rebonds',     'Fautes de deux rebonds',          'mesure',    'val', 'Retours et 3es coups', 'Fautes par partie', 'fautes', 40),
 ('position',         'Position au service et au retour','mesure',    'pct', 'Points', 'Bien placés', '%', 50),
 ('dinks-tentes',     'Dinks tentés',                    'mesure',    'val', 'Points au filet', 'Dinks tentés', 'dinks', 60),
 ('coup-droit',       'Coups droits en jeu',             'mesure',    'pct', 'Coups droits', 'En jeu', '%', 70),
 ('hors-jeu',         'Balles hors jeu',                 'mesure',    'pct', 'Coups joués', 'Longs ou de côté', '%', 80),
 ('filet-bas',        'Passage bas au-dessus du filet',  'mesure',    'pct', 'Balles observées', 'Passages bas', '%', 90),
 ('montee',           'Montée à la cuisine',             'mesure',    'pct', 'Points', 'Atteint la ligne de cuisine', '%', 100),
 ('regles',           'Fautes de règles',                'mesure',    'val', 'Points', 'Fautes par partie (cuisine, deux rebonds, serveur)', 'fautes', 110),
 ('volees',           'Volées au filet',                 'mesure',    'val', 'Échanges de volées', 'Volées consécutives (moyenne)', 'volées', 120),
 ('dinks-suite',      'Échanges de dinks',               'mesure',    'val', 'Séquences de dinks', 'Dinks consécutifs (moyenne)', 'dinks', 130),
 ('equipe',           'Déplacement en équipe',           'mesure',    'pct', 'Points', 'Partenaires ensemble', '%', 140),
 ('revers',           'Revers en jeu',                   'mesure',    'pct', 'Revers', 'En jeu', '%', 150),
 ('lob-cd',           'Lob en coup droit',               'mesure',    'pct', 'Lobs tentés', 'En jeu', '%', 160),
 ('retours-profonds', 'Retours profonds',                'mesure',    'pct', 'Retours', 'Dans le dernier tiers', '%', 170),
 ('drop',             'Drop au 3e coup',                 'mesure',    'pct', 'Drops tentés (3e ou 5e coup)', 'Dans la cuisine', '%', 180),
 ('montee-rapide',    'Montée rapide',                   'mesure',    'pct', 'Points en relance', 'À la ligne en 3 s ou moins', '%', 190),
 ('vitesse',          'Fautes sur balles rapides',       'mesure',    'pct', 'Balles rapides reçues', 'Fautes directes', '%', 200),
 ('smash',            'Retour des smashs',               'mesure',    'pct', 'Smashs adverses', 'Remis en jeu', '%', 210),
 ('lobs-deux',        'Lobs des deux côtés',             'mesure',    'val', 'Lobs observés', 'Côtés vus (0 à 2)', 'côtés', 220),
 ('coordination',     'Erreurs de coordination',         'strategie', 'pct', 'Points', 'Balle au centre ratée, deux sur la même balle, partenaires décalés', '%', 300),
 ('attaque',          'Choix d''attaque',                'strategie', 'pct', 'Attaques', 'Sur balle haute', '%', 310),
 ('placement',        'Placement loin des adversaires',  'strategie', 'pct', 'Coups de transition', 'Placés loin des adversaires', '%', 320);
