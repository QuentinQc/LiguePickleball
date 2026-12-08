/* NiveauPB · accès aux données.
   Deux sources avec les mêmes fonctions : Supabase (réel) et démo (en mémoire, gardée dans ce navigateur).
   Syntaxe ES2018 (pas de ?. ni ??). */
(function () {
  'use strict';

  var SUPABASE_URL = 'https://gywgvldkljwhjclwxtgb.supabase.co';
  var SUPABASE_CLE = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd5d2d2bGRrbGp3aGpjbHd4dGdiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgxNDE5MzMsImV4cCI6MjEwMzcxNzkzM30.pB_pkDI5ru9HUPwSAMipwStovt02OYLtzTqpMtx0d30';

  function un(x) { return Array.isArray(x) ? (x.length ? x[0] : null) : (x || null); }
  function num(x) { return x === null || x === undefined ? null : Number(x); }
  function normJoueur(j) {
    if (!j) return j;
    j.cote_actuelle = num(j.cote_actuelle);
    j.groupe = un(j.groupe);
    if (j.groupe) j.groupe.niveau = num(j.groupe.niveau);
    return j;
  }
  function normEval(e) {
    if (!e) return e;
    e.cote = un(e.cote);
    if (e.cote) e.cote.cote = num(e.cote.cote);
    e.seance = un(e.seance);
    e.quiz_score = num(e.quiz_score);
    e.observations = e.observations || [];
    return e;
  }
  function verifier(r) { if (r.error) throw r.error; return r.data; }

  /* ---------------- Supabase ---------------- */
  function creerReel() {
    if (!window.supabase) throw new Error('La bibliothèque de connexion n’a pas pu être chargée. Vérifiez Internet et rechargez la page.');
    var sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_CLE, { auth: { persistSession: true, autoRefreshToken: true } });
    var SEL_JOUEUR = '*, groupe:npb_groupes(id,nom,niveau)';
    var SEL_SEANCE = '*, places:npb_seance_joueurs(position,chandail,joueur_id), evals:npb_evaluations(id,joueur_id,statut)';
    var SEL_EVAL = '*, observations:npb_observations(mesure_code,occasions,nombre,valeur), cote:npb_cotes(cote,confiance,detail,calculee_le), seance:npb_seances(id,type,debut,captation,terrain)';

    return {
      demo: false,
      utilisateur: async function () { var r = await sb.auth.getSession(); return r.data.session ? r.data.session.user : null; },
      connecter: async function (courriel, mdp) { var r = await sb.auth.signInWithPassword({ email: courriel, password: mdp }); if (r.error) throw r.error; return r.data.user; },
      // Le lien mène à Dinkeo (même compte), qui affiche l'écran de nouveau mot de passe.
      oubli: async function (courriel) { var r = await sb.auth.resetPasswordForEmail(courriel, { redirectTo: location.origin + '/' }); if (r.error) throw r.error; },
      // Déconnexion de ce navigateur seulement : la session est partagée avec Dinkeo.
      deconnecter: async function () { await sb.auth.signOut({ scope: 'local' }); },
      centres: async function (uid) {
        var d = verifier(await sb.from('npb_membres').select('role, nom_affiche, centre:npb_centres(id,nom,ville)').eq('user_id', uid));
        return d.map(function (m) { var c = un(m.centre); return { id: c.id, nom: c.nom, ville: c.ville, role: m.role }; });
      },
      grille: async function () {
        var r = await Promise.all([
          sb.from('npb_niveaux').select('*').order('code'),
          sb.from('npb_mesures').select('*').order('ordre'),
          sb.from('npb_criteres').select('*').order('niveau').order('ordre')
        ]);
        var g = { niveaux: verifier(r[0]), mesures: verifier(r[1]), criteres: verifier(r[2]) };
        g.niveaux.forEach(function (n) { n.code = Number(n.code); n.seuil_quiz = Number(n.seuil_quiz); });
        g.criteres.forEach(function (c) { c.niveau = Number(c.niveau); c.seuil = Number(c.seuil); });
        return g;
      },
      membres: async function (cid) { return verifier(await sb.from('npb_membres').select('user_id, role, nom_affiche').eq('centre_id', cid)); },
      groupes: async function (cid) {
        var d = verifier(await sb.from('npb_groupes').select('*').eq('centre_id', cid).order('niveau').order('nom'));
        d.forEach(function (g) { g.niveau = num(g.niveau); });
        return d;
      },
      creerGroupe: async function (g) { return verifier(await sb.from('npb_groupes').insert(g).select().single()); },
      majGroupe: async function (id, champs) { verifier(await sb.from('npb_groupes').update(champs).eq('id', id)); },
      joueurs: async function (cid) {
        return verifier(await sb.from('npb_joueurs').select(SEL_JOUEUR).eq('centre_id', cid).order('nom').order('prenom')).map(normJoueur);
      },
      joueur: async function (id) { return normJoueur(verifier(await sb.from('npb_joueurs').select(SEL_JOUEUR).eq('id', id).single())); },
      creerJoueur: async function (j) { return normJoueur(verifier(await sb.from('npb_joueurs').insert(j).select(SEL_JOUEUR).single())); },
      majJoueur: async function (id, champs) { verifier(await sb.from('npb_joueurs').update(champs).eq('id', id)); },
      seances: async function (cid) { return verifier(await sb.from('npb_seances').select(SEL_SEANCE).eq('centre_id', cid).order('debut', { ascending: true })); },
      seance: async function (id) { return verifier(await sb.from('npb_seances').select(SEL_SEANCE).eq('id', id).single()); },
      creerSeance: async function (s, places) {
        var cree = verifier(await sb.from('npb_seances').insert(s).select().single());
        if (places.length) {
          var r = await sb.from('npb_seance_joueurs').insert(places.map(function (p) { return { seance_id: cree.id, position: p.position, joueur_id: p.joueur_id, chandail: p.chandail || null }; }));
          if (r.error) { await sb.from('npb_seances').delete().eq('id', cree.id); throw r.error; }
        }
        return cree;
      },
      majSeance: async function (id, champs) { verifier(await sb.from('npb_seances').update(champs).eq('id', id)); },
      evaluationsSeance: async function (sid) { return verifier(await sb.from('npb_evaluations').select(SEL_EVAL).eq('seance_id', sid)).map(normEval); },
      evaluation: async function (sid, jid) {
        var d = verifier(await sb.from('npb_evaluations').select(SEL_EVAL).eq('seance_id', sid).eq('joueur_id', jid).maybeSingle());
        return normEval(d);
      },
      evaluationsJoueur: async function (jid) {
        return verifier(await sb.from('npb_evaluations').select(SEL_EVAL).eq('joueur_id', jid).order('created_at', { ascending: false })).map(normEval);
      },
      evaluationsRecentes: async function (cid, n) {
        return verifier(await sb.from('npb_evaluations').select('id, joueur_id, seance_id, statut, publiee_le, created_at, cote:npb_cotes(cote,confiance), seance:npb_seances(id,type,debut)')
          .eq('centre_id', cid).order('updated_at', { ascending: false }).limit(n || 30)).map(normEval);
      },
      // Enregistre l'évaluation et ses observations, puis demande au serveur de recalculer la cote.
      enregistrer: async function (sid, jid, champs, observations) {
        var e = verifier(await sb.from('npb_evaluations').upsert(Object.assign({ seance_id: sid, joueur_id: jid, centre_id: champs.centre_id }, champs), { onConflict: 'seance_id,joueur_id' }).select('id').single());
        var garder = observations.filter(function (o) { return o.occasions > 0 || o.nombre !== null || o.valeur !== null; });
        var vides = observations.filter(function (o) { return garder.indexOf(o) < 0; }).map(function (o) { return o.mesure_code; });
        if (garder.length) verifier(await sb.from('npb_observations').upsert(garder.map(function (o) { return Object.assign({ evaluation_id: e.id }, o); }), { onConflict: 'evaluation_id,mesure_code' }));
        if (vides.length) verifier(await sb.from('npb_observations').delete().eq('evaluation_id', e.id).in('mesure_code', vides));
        var r = await sb.rpc('npb_calculer_cote', { p_evaluation: e.id });
        if (r.error) throw r.error;
        return e.id;
      },
      publier: async function (eid) { var r = await sb.rpc('npb_publier_evaluation', { p_evaluation: eid }); if (r.error) throw r.error; return r.data; },
      changerGroupe: async function (jid, gid, raison) { var r = await sb.rpc('npb_changer_groupe', { p_joueur: jid, p_groupe: gid, p_raison: raison || null }); if (r.error) throw r.error; },
      changements: async function (jid) { return verifier(await sb.from('npb_changements_groupe').select('*').eq('joueur_id', jid).order('le', { ascending: false })); },
      reservations: async function (cid) { return verifier(await sb.from('npb_reservations').select('*').eq('centre_id', cid).order('created_at', { ascending: false })); },
      majReservation: async function (id, champs) { verifier(await sb.from('npb_reservations').update(champs).eq('id', id)); }
    };
  }

  /* ---------------- Démo ---------------- */
  var CLE_DEMO = 'npb_demo_v3';
  function uid() { return 'd' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
  function copie(x) { return JSON.parse(JSON.stringify(x)); }

  function donneesDemo() {
    var G = window.NPB_GRILLE_DEMO;
    var maintenant = new Date();
    function jour(d, h) { var x = new Date(maintenant); x.setDate(x.getDate() + d); x.setHours(h, 0, 0, 0); return x.toISOString(); }
    var c = 'demo-centre';
    var s = {
      centres: [{ id: c, nom: 'Centre Pickleball Saguenay', ville: 'Saguenay' }],
      membres: [
        { centre_id: c, user_id: 'demo-admin', role: 'admin', nom_affiche: 'Vous (administration)' },
        { centre_id: c, user_id: 'demo-marie', role: 'instructeur', nom_affiche: 'Marie (instructrice)' },
        { centre_id: c, user_id: 'demo-luc', role: 'personnel', nom_affiche: 'Luc (accueil)' }
      ],
      groupes: [
        { id: 'g20', centre_id: c, nom: 'Initiation du samedi', niveau: 2.0, actif: true },
        { id: 'g25', centre_id: c, nom: 'Ligue du mardi', niveau: 2.5, actif: true },
        { id: 'g30', centre_id: c, nom: 'Ligue du jeudi', niveau: 3.0, actif: true },
        { id: 'g35', centre_id: c, nom: 'Ligue compétitive', niveau: 3.5, actif: true }
      ],
      joueurs: [], seances: [], places: [], evals: [], obs: [], cotes: [], changements: [], resas: []
    };
    var noms = [['Alex', 'Lavoie', 'g25'], ['Julie', 'Côté', 'g25'], ['Marc', 'Tremblay', 'g30'], ['Sophie', 'Gagnon', 'g20'],
      ['Nadia', 'Bouchard', 'g25'], ['Éric', 'Simard', 'g30'], ['Chloé', 'Girard', 'g20'], ['Patrick', 'Harvey', 'g35'],
      ['Isabelle', 'Fortin', 'g30'], ['Kevin', 'Boivin', 'g25'], ['Annie', 'Dufour', null], ['Michel', 'Gauthier', 'g20']];
    noms.forEach(function (n, i) {
      s.joueurs.push({ id: 'j' + i, centre_id: c, user_id: i < 6 ? 'u' + i : null, prenom: n[0], nom: n[1],
        courriel: n[0].toLowerCase().replace('é', 'e') + '.' + n[1].toLowerCase().replace('ô', 'o') + '@exemple.ca',
        groupe_id: n[2], cote_actuelle: null, confiance_actuelle: null, cote_le: null, created_at: jour(-200 + i * 9, 10) });
    });
    function seance(id, type, capt, terrain, d, h, statut, joueurs) {
      s.seances.push({ id: id, centre_id: c, type: type, captation: capt, terrain: terrain, debut: jour(d, h), duree_min: 90,
        statut: statut, instructeur_id: 'demo-marie', envoyer_resultats: true, notes: null, created_at: jour(d - 7, 9) });
      joueurs.forEach(function (j, k) { s.places.push({ seance_id: id, position: 'ABCD'[k], joueur_id: j, chandail: ['Bleu', 'Blanc', 'Noir', 'Rouge'][k] }); });
    }
    seance('s1', 'evaluation', 'camera', 'Terrain 2', -24, 18, 'terminee', ['j0', 'j1', 'j2', 'j3']);
    seance('s2', 'classement', 'camera', 'Terrain 1', -3, 19, 'terminee', ['j4', 'j5', 'j7', 'j8']);
    seance('s3', 'suivi', 'telephone', 'Terrain 4', -1, 10, 'a_saisir', ['j0', 'j6', 'j9', 'j11']);
    s.seances[s.seances.length - 1].video_url = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
    seance('s4', 'evaluation', 'camera', 'Terrain 2', 1, 18, 'planifiee', ['j10', 'j1', 'j4', 'j9']);
    seance('s5', 'classement', 'camera', 'Terrain 3', 3, 19, 'planifiee', ['j2', 'j5', 'j8', 'j11']);
    seance('s6', 'suivi', 'telephone', 'Terrain 4', 5, 9, 'planifiee', ['j3', 'j6']);

    var graine = 11;
    function hasard() { graine = (graine * 16807) % 2147483647; return graine / 2147483647; }
    function observations(niv) {
      var o = {};
      G.mesures.forEach(function (m) {
        var occ = Math.round(8 + hasard() * 40);
        if ((m.code === 'lob-cd' || m.code === 'smash' || m.code === 'lobs-deux') && hasard() < 0.5) occ = Math.round(hasard() * 4);
        var t = Math.max(0, Math.min(1, niv + (hasard() - 0.5) * 0.3));
        if (m.type === 'pct') {
          var bon = ['hors-jeu', 'vitesse', 'coordination'].indexOf(m.code) >= 0 ? 1 - t : t;
          if (m.code === 'service') bon = 0.35 + t * 0.55;
          o[m.code] = { occasions: occ, nombre: Math.round(occ * Math.max(0, Math.min(1, bon * (m.code === 'hors-jeu' || m.code === 'vitesse' || m.code === 'coordination' ? 0.55 : 1)))), valeur: null };
        } else {
          var v = { echanges: 2 + t * 6, 'coups-base': Math.round(1.8 + t * 2.4), 'deux-rebonds': Math.max(0, 1.6 - t * 3), 'dinks-tentes': Math.round(t * 12),
            regles: Math.max(0, 2.4 - t * 2.6), volees: t * 3.6, 'dinks-suite': t * 5.4, 'lobs-deux': t > 0.75 ? 2 : 1 }[m.code];
          o[m.code] = { occasions: occ, nombre: null, valeur: Math.round(Math.min(v, m.code === 'coups-base' ? 3 : 99) * 10) / 10 };
        }
      });
      return o;
    }
    var notes = {
      j0: 'Très bon jeu de fond. Prochaine étape : le drop au 3e coup, on le travaille au cours de jeudi.',
      j2: 'Monte bien à la cuisine. Travailler la patience dans les échanges de dinks.',
      j7: 'Solide partout. Prêt pour la ligue compétitive.'
    };
    function evaluer(sid, jid, niv, points, quiz, publiee, joursAvant) {
      var id = 'e-' + sid + '-' + jid;
      s.evals.push({ id: id, seance_id: sid, joueur_id: jid, centre_id: c, instructeur_id: 'demo-marie', points_analyses: points, quiz_score: quiz,
        note_instructeur: notes[jid] && publiee ? notes[jid] : null, statut: publiee ? 'publiee' : 'brouillon',
        publiee_le: publiee ? jour(joursAvant, 21) : null, created_at: jour(joursAvant, 20), updated_at: jour(joursAvant, 21) });
      var o = observations(niv);
      Object.keys(o).forEach(function (k) { s.obs.push(Object.assign({ evaluation_id: id, mesure_code: k }, o[k])); });
    }
    evaluer('s1', 'j0', 0.5, 96, 70, true, -23);
    evaluer('s1', 'j1', 0.5, 88, 60, true, -23);
    evaluer('s1', 'j2', 0.72, 104, 80, true, -23);
    evaluer('s1', 'j3', 0.35, 41, null, true, -23);
    evaluer('s2', 'j4', 0.58, 132, 70, true, -2);
    evaluer('s2', 'j5', 0.8, 140, 90, true, -2);
    evaluer('s2', 'j7', 0.97, 168, 100, true, -2);
    evaluer('s2', 'j8', 0.7, 121, null, true, -2);
    evaluer('s3', 'j0', 0.78, 64, 80, false, 0);
    s.changements.push({ id: 'ch1', centre_id: c, joueur_id: 'j5', de_groupe: 'g25', vers_groupe: 'g30', raison: 'Cote 3.0 au classement', par: 'demo-admin', le: jour(-2, 22) });
    s.resas.push({ id: 'r1', centre_id: c, joueur_id: 'j10', seance_id: null, message: 'Disponible les soirs de semaine.', statut: 'demandee', created_at: jour(-1, 12) });
    s.resas.push({ id: 'r2', centre_id: c, joueur_id: 'j6', seance_id: null, message: 'Je voudrais savoir si je peux passer en 2.5.', statut: 'demandee', created_at: jour(-4, 15) });
    return s;
  }

  function creerDemo() {
    var G = window.NPB_GRILLE_DEMO;
    var s;
    try { s = JSON.parse(localStorage.getItem(CLE_DEMO)); } catch (e) { s = null; }
    function sauver() { try { localStorage.setItem(CLE_DEMO, JSON.stringify(s)); } catch (e) { /* stockage plein ou bloqué */ } }
    function lent(x) { return new Promise(function (ok) { setTimeout(function () { ok(copie(x)); }, 60); }); }
    function groupe(id) { var g = s.groupes.filter(function (x) { return x.id === id; })[0]; return g ? { id: g.id, nom: g.nom, niveau: g.niveau } : null; }
    function avecGroupe(j) { var x = copie(j); x.groupe = groupe(j.groupe_id); return x; }
    function seanceComplete(se) {
      var x = copie(se);
      x.places = s.places.filter(function (p) { return p.seance_id === se.id; }).map(function (p) { return { position: p.position, chandail: p.chandail, joueur_id: p.joueur_id }; });
      x.evals = s.evals.filter(function (e) { return e.seance_id === se.id; }).map(function (e) { return { id: e.id, joueur_id: e.joueur_id, statut: e.statut }; });
      return x;
    }
    function evalComplete(e) {
      var x = copie(e);
      x.observations = s.obs.filter(function (o) { return o.evaluation_id === e.id; }).map(function (o) { return { mesure_code: o.mesure_code, occasions: o.occasions, nombre: o.nombre, valeur: o.valeur }; });
      var c = s.cotes.filter(function (k) { return k.evaluation_id === e.id; })[0];
      x.cote = c ? { cote: c.cote, confiance: c.confiance, detail: c.detail, calculee_le: c.calculee_le } : null;
      var se = s.seances.filter(function (k) { return k.id === e.seance_id; })[0];
      x.seance = se ? { id: se.id, type: se.type, debut: se.debut, captation: se.captation, terrain: se.terrain } : null;
      return x;
    }
    function calculer(eid) {
      var e = s.evals.filter(function (x) { return x.id === eid; })[0];
      var o = {};
      s.obs.filter(function (x) { return x.evaluation_id === eid; }).forEach(function (x) { o[x.mesure_code] = x; });
      var d = window.NPBCote.calculer(G, e, o);
      s.cotes = s.cotes.filter(function (k) { return k.evaluation_id !== eid; });
      s.cotes.push({ evaluation_id: eid, joueur_id: e.joueur_id, centre_id: e.centre_id, cote: d.cote, confiance: d.confiance, points_analyses: d.points_analyses, detail: d, calculee_le: new Date().toISOString() });
      if (e.statut === 'publiee') {
        s.joueurs.forEach(function (j) { if (j.id === e.joueur_id) { j.cote_actuelle = d.cote; j.confiance_actuelle = d.confiance; j.cote_le = e.publiee_le; } });
      }
      return d;
    }
    if (!s || !s.joueurs) {
      s = donneesDemo();
      s.evals.forEach(function (e) { calculer(e.id); });
      sauver();
    }

    return {
      demo: true,
      reinitialiser: function () { try { localStorage.removeItem(CLE_DEMO); } catch (e) { /* rien */ } },
      utilisateur: async function () { return { id: 'demo-admin', email: 'demo@niveaupb.ca' }; },
      connecter: async function () { return { id: 'demo-admin' }; },
      oubli: async function () {},
      deconnecter: async function () {},
      centres: async function () { return [{ id: s.centres[0].id, nom: s.centres[0].nom, ville: s.centres[0].ville, role: 'admin' }]; },
      grille: async function () { return copie(G); },
      membres: async function (cid) { return lent(s.membres.filter(function (m) { return m.centre_id === cid; })); },
      groupes: async function (cid) { return lent(s.groupes.filter(function (g) { return g.centre_id === cid; }).sort(function (a, b) { return (a.niveau || 0) - (b.niveau || 0); })); },
      creerGroupe: async function (g) { var x = Object.assign({ id: uid(), actif: true }, g); s.groupes.push(x); sauver(); return lent(x); },
      majGroupe: async function (id, champs) { s.groupes.forEach(function (g) { if (g.id === id) Object.assign(g, champs); }); sauver(); },
      joueurs: async function (cid) {
        return lent(s.joueurs.filter(function (j) { return j.centre_id === cid; }).map(avecGroupe)
          .sort(function (a, b) { return (a.nom + a.prenom).localeCompare(b.nom + b.prenom, 'fr'); }));
      },
      joueur: async function (id) { return lent(avecGroupe(s.joueurs.filter(function (j) { return j.id === id; })[0])); },
      creerJoueur: async function (j) {
        var x = Object.assign({ id: uid(), user_id: null, cote_actuelle: null, confiance_actuelle: null, cote_le: null, created_at: new Date().toISOString() }, j);
        s.joueurs.push(x); sauver(); return lent(avecGroupe(x));
      },
      majJoueur: async function (id, champs) { s.joueurs.forEach(function (j) { if (j.id === id) Object.assign(j, champs); }); sauver(); },
      seances: async function (cid) {
        return lent(s.seances.filter(function (x) { return x.centre_id === cid; }).sort(function (a, b) { return a.debut < b.debut ? -1 : 1; }).map(seanceComplete));
      },
      seance: async function (id) { return lent(seanceComplete(s.seances.filter(function (x) { return x.id === id; })[0])); },
      creerSeance: async function (se, places) {
        var x = Object.assign({ id: uid(), statut: 'planifiee', created_at: new Date().toISOString() }, se);
        s.seances.push(x);
        places.forEach(function (p) { s.places.push({ seance_id: x.id, position: p.position, joueur_id: p.joueur_id, chandail: p.chandail || null }); });
        sauver(); return lent(x);
      },
      majSeance: async function (id, champs) { s.seances.forEach(function (x) { if (x.id === id) Object.assign(x, champs); }); sauver(); },
      evaluationsSeance: async function (sid) { return lent(s.evals.filter(function (e) { return e.seance_id === sid; }).map(evalComplete)); },
      evaluation: async function (sid, jid) { var e = s.evals.filter(function (x) { return x.seance_id === sid && x.joueur_id === jid; })[0]; return lent(e ? evalComplete(e) : null); },
      evaluationsJoueur: async function (jid) {
        return lent(s.evals.filter(function (e) { return e.joueur_id === jid; }).sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; }).map(evalComplete));
      },
      evaluationsRecentes: async function (cid, n) {
        return lent(s.evals.filter(function (e) { return e.centre_id === cid; }).sort(function (a, b) { return a.updated_at < b.updated_at ? 1 : -1; }).slice(0, n || 30).map(evalComplete));
      },
      enregistrer: async function (sid, jid, champs, observations) {
        var e = s.evals.filter(function (x) { return x.seance_id === sid && x.joueur_id === jid; })[0];
        var now = new Date().toISOString();
        if (!e) { e = { id: uid(), seance_id: sid, joueur_id: jid, statut: 'brouillon', publiee_le: null, created_at: now, instructeur_id: 'demo-admin' }; s.evals.push(e); }
        Object.assign(e, champs, { updated_at: now });
        s.obs = s.obs.filter(function (o) { return o.evaluation_id !== e.id; });
        observations.forEach(function (o) { if (o.occasions > 0 || o.nombre !== null || o.valeur !== null) s.obs.push(Object.assign({ evaluation_id: e.id }, o)); });
        calculer(e.id); sauver(); return e.id;
      },
      publier: async function (eid) {
        var e = s.evals.filter(function (x) { return x.id === eid; })[0];
        e.statut = 'publiee'; e.publiee_le = new Date().toISOString(); e.updated_at = e.publiee_le;
        var d = calculer(eid);
        var se = s.seances.filter(function (x) { return x.id === e.seance_id; })[0];
        var reste = s.evals.filter(function (x) { return x.seance_id === se.id && x.statut !== 'publiee'; }).length;
        if (!reste && se.statut !== 'annulee') se.statut = 'terminee';
        sauver(); return copie(d);
      },
      changerGroupe: async function (jid, gid, raison) {
        var j = s.joueurs.filter(function (x) { return x.id === jid; })[0];
        if (j.groupe_id === gid) return;
        s.changements.push({ id: uid(), centre_id: j.centre_id, joueur_id: jid, de_groupe: j.groupe_id, vers_groupe: gid, raison: raison || null, par: 'demo-admin', le: new Date().toISOString() });
        j.groupe_id = gid; sauver();
      },
      changements: async function (jid) { return lent(s.changements.filter(function (x) { return x.joueur_id === jid; }).sort(function (a, b) { return a.le < b.le ? 1 : -1; })); },
      reservations: async function (cid) { return lent(s.resas.filter(function (r) { return r.centre_id === cid; })); },
      majReservation: async function (id, champs) { s.resas.forEach(function (r) { if (r.id === id) Object.assign(r, champs); }); sauver(); }
    };
  }

  window.NPBDonnees = {
    creer: function (demo) { return demo ? creerDemo() : creerReel(); }
  };
})();
