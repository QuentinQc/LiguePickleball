/* NiveauPB · console du centre.
   JS sans dépendance ; syntaxe ES2018 (pas de ?. ni ??) pour les vieux iOS. */
(function () {
  'use strict';

  var DEMO = /[?&]demo\b/.test(location.search);
  var app = document.getElementById('app');
  var D;
  try { D = window.NPBDonnees.creer(DEMO); }
  catch (e) {
    app.innerHTML = '<div class="connexion"><div class="carte"><div class="avis err">' + String(e.message || e).replace(/</g, '&lt;') + '</div><a class="btn btn-s" href="?demo#/tableau">Voir la démo</a></div></div>';
    return;
  }
  var E = { user: null, centres: [], centre: null, grille: null, membres: [], groupes: [] };
  var ACT = {};          // actions de la page affichée : data-act="nom"
  var SAISIE_MODIFIEE = false;

  /* ---------- outils ---------- */
  function esc(x) {
    return String(x === null || x === undefined ? '' : x).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  var MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  function majuscule(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function heure(d) { return d.getHours() + ' h' + (d.getMinutes() ? ' ' + String(d.getMinutes()).padStart(2, '0') : ''); }
  function fmtQuand(iso) { var d = new Date(iso); return majuscule(JOURS[d.getDay()]) + ' ' + d.getDate() + ' ' + MOIS[d.getMonth()] + ' · ' + heure(d); }
  function fmtJour(iso) { if (!iso) return '—'; var d = new Date(iso); var s = d.getDate() + ' ' + MOIS[d.getMonth()]; if (d.getFullYear() !== new Date().getFullYear()) s += ' ' + d.getFullYear(); return s; }
  function fmtNb(x) { return x === null || x === undefined || isNaN(x) ? '—' : String(Math.round(x * 10) / 10).replace('.', ','); }
  function fmtCote(c) { return c === null || c === undefined ? '—' : Number(c).toFixed(1); }
  function fmtSeuil(sens, seuil, unite) { var u = unite === '%' ? ' %' : ' ' + (Number(seuil) <= 1 ? unite.replace(/s$/, '') : unite); return (sens === 'min' ? '≥ ' : '≤ ') + fmtNb(seuil) + u; }
  function fmtVal(v, unite) { return v === null || v === undefined ? '—' : fmtNb(v) + (unite === '%' ? ' %' : ''); }
  var TYPES = { evaluation: ['Évaluation payante', 'p-eval'], classement: ['Classement', 'p-clas'], suivi: ['Suivi de cours', 'p-suivi'] };
  var CONF = { faible: 'Confiance faible', moyenne: 'Confiance moyenne', elevee: 'Confiance élevée' };
  var CONF_COURT = { faible: 'faible', moyenne: 'moyenne', elevee: 'élevée' };
  var POSITIONS = { A: 'Équipe 1 · droite', B: 'Équipe 1 · gauche', C: 'Équipe 2 · droite', D: 'Équipe 2 · gauche' };
  function pastilleType(t) { var x = TYPES[t] || [t, 'p-na']; return '<span class="pastille ' + x[1] + '">' + esc(x[0]) + '</span>'; }
  function nomJ(j) { return j ? (j.prenom + (j.nom ? ' ' + j.nom : '')) : 'Joueur retiré'; }
  function captation(s) { return (s.captation === 'camera' ? 'Caméra fixe' : 'Téléphone') + (s.terrain ? ' · ' + s.terrain : ''); }
  function finSeance(s) { return new Date(new Date(s.debut).getTime() + (s.duree_min || 90) * 60000); }
  function etat(s) {
    if (s.statut === 'annulee' || s.statut === 'terminee' || s.statut === 'a_saisir') return s.statut;
    return finSeance(s) < new Date() ? 'a_saisir' : 'a_venir';
  }
  var ETATS = { a_venir: ['À venir', 'p-na'], a_saisir: ['À saisir', 'p-suivi'], terminee: ['Terminée', 'p-ok'], annulee: ['Annulée', 'p-ko'] };
  function pastilleEtat(s) { var x = ETATS[etat(s)]; return '<span class="pastille ' + x[1] + '">' + x[0] + '</span>'; }
  function parId(liste) { var o = {}; liste.forEach(function (x) { o[x.id] = x; }); return o; }
  function aReclasser(j) { return j.cote_actuelle !== null && j.groupe && j.groupe.niveau !== null && Number(j.groupe.niveau) !== Number(j.cote_actuelle); }
  function nomMembre(uid) { var m = E.membres.filter(function (x) { return x.user_id === uid; })[0]; return m ? (m.nom_affiche || 'Membre du personnel') : '—'; }
  function estAdmin() { return E.centre && E.centre.role === 'admin'; }
  function messageErreur(e) {
    var m = (e && (e.message || e.error_description)) || String(e);
    if (/Invalid login/i.test(m)) return 'Courriel ou mot de passe incorrect.';
    if (/relation .* does not exist|schema cache/i.test(m)) return 'Les tables de NiveauPB ne sont pas encore installées dans la base.';
    if (/row-level security|Accès refusé/i.test(m)) return 'Action refusée : votre compte n’a pas ce droit dans ce centre.';
    if (/Failed to fetch|NetworkError/i.test(m)) return 'Pas de connexion au serveur. Vérifiez Internet et réessayez.';
    return m;
  }

  var toastMinuterie = null;
  function toast(msg) {
    var t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.style.display = 'block';
    clearTimeout(toastMinuterie); toastMinuterie = setTimeout(function () { t.style.display = 'none'; }, 3200);
  }

  /* ---------- fenêtres (centrées sur ordinateur, feuilles par le bas sur téléphone) ---------- */
  function fenetre(titre, corps, boutons, surValider) {
    fermerFenetre();
    var v = document.createElement('div');
    v.className = 'voile';
    v.innerHTML = '<form class="fenetre" role="dialog" aria-modal="true" aria-labelledby="fen-titre" novalidate>' +
      '<h2 id="fen-titre">' + esc(titre) + '</h2>' + corps +
      '<div class="avis err" id="fen-err" hidden></div>' +
      '<div class="barre-actions"><button type="button" class="btn btn-s" data-fermer>Annuler</button>' + boutons + '</div></form>';
    document.body.appendChild(v);
    var f = v.querySelector('form');
    v.addEventListener('mousedown', function (e) { if (e.target === v) fermerFenetre(); });
    v.querySelector('[data-fermer]').addEventListener('click', fermerFenetre);
    f.addEventListener('submit', async function (e) {
      e.preventDefault();
      var err = f.querySelector('#fen-err'); err.hidden = true;
      var b = f.querySelector('[type=submit]'); if (b) b.disabled = true;
      try { await surValider(f); fermerFenetre(); }
      catch (ex) { err.textContent = messageErreur(ex); err.hidden = false; }
      finally { if (b) b.disabled = false; }
    });
    var premier = f.querySelector('input,select,textarea'); if (premier) premier.focus();
    return f;
  }
  function fermerFenetre() { var v = document.querySelector('.voile'); if (v) v.parentNode.removeChild(v); }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') fermerFenetre(); });

  /* ---------- actions déléguées ---------- */
  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-act]') : null;
    if (t && ACT[t.getAttribute('data-act')]) { e.preventDefault(); ACT[t.getAttribute('data-act')](t, e); return; }
    var lien = e.target.closest ? e.target.closest('tr[data-href]') : null;
    if (lien && !e.target.closest('a,button')) location.hash = lien.getAttribute('data-href');
  });
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter') return;
    var lien = e.target.closest ? e.target.closest('tr[data-href]') : null;
    if (lien) location.hash = lien.getAttribute('data-href');
  });

  /* ---------- coquille ---------- */
  var NAV = [['tableau', 'Tableau de bord'], ['seances', 'Séances d’évaluation'], ['joueurs', 'Joueurs'], ['groupes', 'Groupes et ligues'], ['grille', 'Grille et paramètres']];
  function coquille(actif) {
    var choixCentre = E.centres.length > 1
      ? '<label class="sr" for="choix-centre">Centre</label><select id="choix-centre">' + E.centres.map(function (c) { return '<option value="' + esc(c.id) + '"' + (c.id === E.centre.id ? ' selected' : '') + '>' + esc(c.nom) + '</option>'; }).join('') + '</select>'
      : esc(E.centre.nom);
    app.innerHTML = (DEMO ? '<div class="bandeau-demo">Mode démo : données fictives gardées dans ce navigateur. <button type="button" data-act="reinitDemo">Remettre à zéro</button></div>' : '') +
      '<div class="coquille"><aside class="lat"><div class="lat-tete"><div><div class="marque">Niveau<span>PB</span></div><div class="centre-nom">' + choixCentre + '</div></div></div>' +
      '<nav class="nav" aria-label="Menu principal">' + NAV.map(function (n) {
        return '<a href="#/' + n[0] + '"' + (n[0] === actif ? ' aria-current="page"' : '') + '>' + n[1] + '</a>';
      }).join('') + '</nav>' +
      '<div class="lat-pied"><span>' + esc(E.user.email || '') + ' · ' + esc(roleLib(E.centre.role)) + '</span><button type="button" data-act="deconnexion">Se déconnecter</button></div></aside>' +
      '<main class="principal" id="main" tabindex="-1"><div class="chargement">Chargement…</div></main></div>';
    var sel = document.getElementById('choix-centre');
    if (sel) sel.addEventListener('change', function () { choisirCentre(sel.value).then(route); });
    ACT.deconnexion = async function () { await D.deconnecter(); location.hash = ''; demarrer(); };
    ACT.reinitDemo = function () { D.reinitialiser(); location.reload(); };
    return document.getElementById('main');
  }
  function roleLib(r) { return { admin: 'administration', instructeur: 'instructeur', personnel: 'personnel' }[r] || r; }

  /* ---------- démarrage et connexion ---------- */
  async function demarrer() {
    try {
      E.user = await D.utilisateur();
      if (!E.user) return pageConnexion();
      E.centres = await D.centres(E.user.id);
      if (!E.centres.length) return pageSansCentre();
      var memo = null; try { memo = localStorage.getItem('npb_centre'); } catch (e) { memo = null; }
      await choisirCentre(E.centres.some(function (c) { return c.id === memo; }) ? memo : E.centres[0].id);
      E.grille = await D.grille();
      route();
    } catch (e) {
      app.innerHTML = '<div class="connexion"><div class="carte"><div class="marque" style="color:var(--encre)">Niveau<span style="color:var(--vert)">PB</span></div><div class="avis err">' + esc(messageErreur(e)) + '</div><button class="btn btn-s" type="button" onclick="location.reload()">Réessayer</button></div></div>';
    }
  }
  async function choisirCentre(id) {
    E.centre = E.centres.filter(function (c) { return c.id === id; })[0];
    try { localStorage.setItem('npb_centre', id); } catch (e) { /* rien */ }
    var r = await Promise.all([D.membres(id), D.groupes(id)]);
    E.membres = r[0]; E.groupes = r[1];
  }
  function pageConnexion() {
    ACT = {};
    app.innerHTML = '<div class="connexion"><form class="carte" id="f-cnx" novalidate>' +
      '<div><div class="marque" style="color:var(--encre)">Niveau<span style="color:var(--vert)">PB</span></div><div class="sous">Console du centre</div></div>' +
      '<label class="champ">Courriel<input type="email" name="courriel" autocomplete="username" required></label>' +
      '<label class="champ">Mot de passe<input type="password" name="mdp" autocomplete="current-password" required></label>' +
      '<div class="avis err" id="cnx-err" hidden></div>' +
      '<button class="btn btn-p" type="submit">Se connecter</button>' +
      '<div class="pied-form"><button class="btn btn-l" type="button" data-act="oubli">Mot de passe oublié ?</button><a href="?demo#/tableau">Voir la démo</a></div>' +
      '<p class="aide" style="margin:0">Accès réservé au personnel des centres. Utilisez votre compte Dinkeo ; si vous êtes déjà connecté à Dinkeo dans ce navigateur, la console s’ouvre directement.</p>' +
      '</form></div>';
    var f = document.getElementById('f-cnx'), err = document.getElementById('cnx-err');
    f.addEventListener('submit', async function (e) {
      e.preventDefault(); err.hidden = true;
      try { await D.connecter(f.courriel.value.trim(), f.mdp.value); demarrer(); }
      catch (ex) { err.textContent = messageErreur(ex); err.hidden = false; }
    });
    ACT.oubli = async function () {
      var c = f.courriel.value.trim();
      if (!c) { err.textContent = 'Entrez d’abord votre courriel.'; err.hidden = false; return; }
      try { await D.oubli(c); err.hidden = true; toast('Un lien pour changer le mot de passe a été envoyé à ' + c + '.'); }
      catch (ex) { err.textContent = messageErreur(ex); err.hidden = false; }
    };
    f.courriel.focus();
  }
  function pageSansCentre() {
    ACT = { deconnexion: async function () { await D.deconnecter(); demarrer(); } };
    app.innerHTML = '<div class="connexion"><div class="carte"><div class="marque" style="color:var(--encre)">Niveau<span style="color:var(--vert)">PB</span></div>' +
      '<p style="margin:0">Le compte <strong>' + esc(E.user.email) + '</strong> n’est relié à aucun centre.</p>' +
      '<p class="aide" style="margin:0">Demandez à l’administration de votre centre de vous ajouter au personnel.</p>' +
      '<button class="btn btn-s" type="button" data-act="deconnexion">Se déconnecter</button></div></div>';
  }

  /* ---------- routes ---------- */
  function route() {
    if (!E.centre) return;
    fermerFenetre();
    var h = (location.hash || '#/tableau').replace(/^#\/?/, '');
    var q = {}, i = h.indexOf('?');
    if (i >= 0) { h.slice(i + 1).split('&').forEach(function (p) { var kv = p.split('='); q[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || ''); }); h = h.slice(0, i); }
    var p = h.split('/');
    var m;
    if (p[0] === 'seances' && p[1] === 'nouvelle') { m = coquille('seances'); return lancer(pageNouvelleSeance, m, q); }
    if (p[0] === 'seances' && p[1] && p[2] === 'joueur' && p[3]) { m = coquille('seances'); return lancer(pageSaisie, m, p[1], p[3]); }
    if (p[0] === 'seances' && p[1]) { m = coquille('seances'); return lancer(pageSeance, m, p[1]); }
    if (p[0] === 'seances') { m = coquille('seances'); return lancer(pageSeances, m, q); }
    if (p[0] === 'joueurs' && p[1]) { m = coquille('joueurs'); return lancer(pageJoueur, m, p[1]); }
    if (p[0] === 'joueurs') { m = coquille('joueurs'); return lancer(pageJoueurs, m); }
    if (p[0] === 'groupes') { m = coquille('groupes'); return lancer(pageGroupes, m); }
    if (p[0] === 'grille') { m = coquille('grille'); return lancer(pageGrille, m); }
    m = coquille('tableau'); return lancer(pageTableau, m);
  }
  async function lancer(fn, main) {
    var args = Array.prototype.slice.call(arguments, 1);
    window.scrollTo(0, 0);
    try { await fn.apply(null, args); }
    catch (e) { main.innerHTML = '<div class="page"><div class="avis err">' + esc(messageErreur(e)) + '</div></div>'; }
  }
  var derniereRoute = location.hash;
  window.addEventListener('hashchange', function () {
    if (SAISIE_MODIFIEE && !confirm('Les changements de cette évaluation ne sont pas enregistrés. Quitter quand même ?')) {
      history.replaceState(null, '', derniereRoute); return;
    }
    SAISIE_MODIFIEE = false;
    derniereRoute = location.hash;
    route();
  });
  window.addEventListener('beforeunload', function (e) { if (SAISIE_MODIFIEE) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------- tableau de bord ---------- */
  async function pageTableau(main) {
    var r = await Promise.all([D.seances(E.centre.id), D.joueurs(E.centre.id), D.evaluationsRecentes(E.centre.id, 40), D.reservations(E.centre.id)]);
    var seances = r[0], joueurs = r[1], recentes = r[2], resas = r[3].filter(function (x) { return x.statut === 'demandee'; });
    var J = parId(joueurs);
    var lundi = new Date(); lundi.setHours(0, 0, 0, 0); lundi.setDate(lundi.getDate() - ((lundi.getDay() + 6) % 7));
    var dimanche = new Date(lundi); dimanche.setDate(dimanche.getDate() + 7);
    var semaine = seances.filter(function (s) { var d = new Date(s.debut); return d >= lundi && d < dimanche && s.statut !== 'annulee'; });
    var aVenir = seances.filter(function (s) { return etat(s) === 'a_venir'; });
    var aSaisir = seances.filter(function (s) { return etat(s) === 'a_saisir'; });
    var evalues = joueurs.filter(function (j) { return j.cote_actuelle !== null; });
    var reclasser = joueurs.filter(aReclasser);
    var publiees = recentes.filter(function (e) { return e.statut === 'publiee'; }).slice(0, 6);

    var kpis = [
      ['Joueurs évalués', evalues.length, 'sur ' + joueurs.length + ' joueurs inscrits'],
      ['Séances cette semaine', semaine.length, semaine.filter(function (s) { return s.type === 'evaluation'; }).length + ' évaluation(s) payante(s)'],
      ['Séances à saisir', aSaisir.length, aSaisir.length ? 'Filmées, résultats à entrer' : 'Tout est à jour'],
      ['À reclasser', reclasser.length, 'Cote différente de leur groupe'],
      ['Demandes d’évaluation', resas.length, resas.length ? 'À planifier' : 'Aucune en attente']
    ];
    var lundiTxt = lundi.getDate() + ' ' + MOIS[lundi.getMonth()];
    main.innerHTML = '<div class="page">' +
      '<div class="entete"><div><h1>Tableau de bord</h1><div class="sous">Semaine du ' + lundiTxt + '</div></div>' +
      '<a class="btn btn-p" href="#/seances/nouvelle"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Nouvelle séance</a></div>' +
      '<div class="grille-kpi">' + kpis.map(function (k) { return '<div class="carte kpi"><div class="lib">' + k[0] + '</div><div class="val">' + k[1] + '</div><div class="det">' + esc(k[2]) + '</div></div>'; }).join('') + '</div>' +
      '<div class="rangee">' +
        '<section class="carte c3"><h2>Séances à venir</h2>' + tableSeances(aVenir.slice(0, 6), J, 'Aucune séance planifiée.') + '</section>' +
        '<section class="carte c2"><h2>Résultats publiés</h2>' + (publiees.length ? publiees.map(function (e) {
          var j = J[e.joueur_id];
          return '<a class="liste-lien" href="#/joueurs/' + esc(e.joueur_id) + '"><span><span class="nomj">' + esc(nomJ(j)) + '</span><span class="infoj">' + esc((TYPES[e.seance ? e.seance.type : ''] || ['Évaluation'])[0]) + ' · ' + fmtJour(e.publiee_le) + (e.cote ? ' · ' + CONF_COURT[e.cote.confiance] : '') + '</span></span><span class="cote">' + (e.cote ? (e.cote.cote === null ? '< 2.0' : fmtCote(e.cote.cote)) : '—') + '</span></a>';
        }).join('') : '<div class="vide">Aucun résultat publié pour l’instant.</div>') + '</section>' +
      '</div>' +
      '<div class="rangee">' +
        '<section class="carte c2"><h2>À saisir</h2>' + (aSaisir.length ? aSaisir.map(function (s) {
          var faits = s.evals.filter(function (e) { return e.statut === 'publiee'; }).length;
          return '<a class="liste-lien" href="#/seances/' + esc(s.id) + '"><span><span class="nomj">' + esc(fmtQuand(s.debut)) + '</span><span class="infoj">' + esc(TYPES[s.type][0]) + ' · ' + esc(captation(s)) + '</span></span><span class="pastille p-suivi">' + faits + ' / ' + s.places.length + ' publiés</span></a>';
        }).join('') : '<div class="vide">Aucune séance en attente de résultats.</div>') + '</section>' +
        '<section class="carte c2"><h2>À reclasser</h2>' + (reclasser.length ? reclasser.slice(0, 6).map(function (j) {
          return '<a class="liste-lien" href="#/joueurs/' + esc(j.id) + '"><span><span class="nomj">' + esc(nomJ(j)) + '</span><span class="infoj">' + esc(j.groupe.nom) + ' · niveau ' + fmtCote(j.groupe.niveau) + '</span></span><span class="cote">' + fmtCote(j.cote_actuelle) + '</span></a>';
        }).join('') : '<div class="vide">Tous les joueurs évalués sont dans un groupe de leur niveau.</div>') + '</section>' +
        '<section class="carte c2"><h2>Demandes d’évaluation</h2>' + (resas.length ? resas.map(function (x) {
          var j = J[x.joueur_id];
          return '<div class="liste-lien"><span><span class="nomj">' + esc(nomJ(j)) + '</span><span class="infoj">' + fmtJour(x.created_at) + (x.message ? ' · « ' + esc(x.message) + ' »' : '') + '</span></span><a class="btn btn-s" href="#/seances/nouvelle?joueur=' + esc(x.joueur_id) + '&demande=' + esc(x.id) + '">Planifier</a></div>';
        }).join('') : '<div class="vide">Aucune demande en attente.</div>') + '</section>' +
      '</div></div>';
  }

  function tableSeances(liste, J, vide) {
    if (!liste.length) return '<div class="vide">' + vide + '</div>';
    return '<div class="table-defile"><table class="t" style="min-width:560px"><thead><tr><th>Quand</th><th>Type</th><th>Captation</th><th>Joueurs</th><th>État</th></tr></thead><tbody>' +
      liste.map(function (s) {
        var noms = s.places.slice().sort(function (a, b) { return a.position < b.position ? -1 : 1; }).map(function (p) { var j = J[p.joueur_id]; return j ? j.prenom : '?'; }).join(', ');
        return '<tr class="lien" tabindex="0" data-href="#/seances/' + esc(s.id) + '"><td class="fort"><a href="#/seances/' + esc(s.id) + '" style="color:inherit">' + esc(fmtQuand(s.debut)) + '</a></td><td>' + pastilleType(s.type) + '</td><td style="color:var(--encre-2)">' + esc(captation(s)) + '</td><td style="color:var(--encre-2)">' + esc(noms || '—') + '</td><td>' + pastilleEtat(s) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  /* ---------- liste des séances ---------- */
  var filtreSeances = 'a_venir';
  async function pageSeances(main, q) {
    if (q && q.filtre) filtreSeances = q.filtre;
    var r = await Promise.all([D.seances(E.centre.id), D.joueurs(E.centre.id)]);
    var seances = r[0], J = parId(r[1]);
    function dessiner() {
      var liste = seances.filter(function (s) { return etat(s) === filtreSeances; });
      if (filtreSeances !== 'a_venir') liste.reverse();
      var compte = {}; seances.forEach(function (s) { var e = etat(s); compte[e] = (compte[e] || 0) + 1; });
      main.innerHTML = '<div class="page"><div class="entete"><div><h1>Séances d’évaluation</h1><div class="sous">Évaluations payantes, classements et suivis de cours</div></div><a class="btn btn-p" href="#/seances/nouvelle">Nouvelle séance</a></div>' +
        '<div class="onglets" role="group" aria-label="Filtrer les séances">' + Object.keys(ETATS).map(function (k) {
          return '<button type="button" data-act="filtre" data-v="' + k + '" aria-pressed="' + (k === filtreSeances) + '">' + ETATS[k][0] + ' (' + (compte[k] || 0) + ')</button>';
        }).join('') + '</div>' +
        '<section class="carte">' + tableSeances(liste, J, 'Aucune séance dans cette liste.') + '</section></div>';
    }
    ACT.filtre = function (b) { filtreSeances = b.getAttribute('data-v'); dessiner(); };
    dessiner();
  }

  /* ---------- nouvelle séance ---------- */
  function demainDixHuit() { var d = new Date(); d.setDate(d.getDate() + 1); return d; }
  function isoJour(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  var TYPES_DESC = {
    evaluation: 'Le joueur réserve et paie son évaluation ; il reçoit sa cote et son plan.',
    classement: 'Placer des membres dans le bon groupe ou la bonne ligue.',
    suivi: 'Un instructeur suit la progression de ses élèves.'
  };
  async function pageNouvelleSeance(main, q) {
    var joueurs = await D.joueurs(E.centre.id);
    var instructeurs = E.membres.filter(function (m) { return m.role !== 'personnel'; });
    var ns = {
      type: 'evaluation', captation: 'camera', terrain: 'Terrain 1', date: isoJour(demainDixHuit()), heure: '18:00', duree: 90,
      instructeur: instructeurs.some(function (m) { return m.user_id === E.user.id; }) ? E.user.id : (instructeurs[0] ? instructeurs[0].user_id : ''),
      envoyer: true, notes: '', places: { A: { joueur_id: q.joueur || '', chandail: '' }, B: { joueur_id: '', chandail: '' }, C: { joueur_id: '', chandail: '' }, D: { joueur_id: '', chandail: '' } }
    };

    function optionsJoueurs(choisi) {
      var parGroupe = {}, ordre = [];
      joueurs.forEach(function (j) { var g = j.groupe ? j.groupe.nom : 'Sans groupe'; if (!parGroupe[g]) { parGroupe[g] = []; ordre.push(g); } parGroupe[g].push(j); });
      return '<option value="">— Choisir —</option>' + ordre.map(function (g) {
        return '<optgroup label="' + esc(g) + '">' + parGroupe[g].map(function (j) {
          return '<option value="' + esc(j.id) + '"' + (j.id === choisi ? ' selected' : '') + '>' + esc(nomJ(j)) + (j.cote_actuelle !== null ? ' · ' + fmtCote(j.cote_actuelle) : ' · non évalué') + '</option>';
        }).join('') + '</optgroup>';
      }).join('') + '<option value="__nouveau">＋ Nouveau joueur…</option>';
    }

    function dessiner() {
      main.innerHTML = '<div class="page"><div><a class="retour" href="#/seances">← Séances</a><h1>Nouvelle séance</h1></div>' +
        '<form id="f-seance" class="page" style="gap:16px" novalidate>' +
        '<section class="carte"><h2>1. Type de séance</h2><div class="choix">' + Object.keys(TYPES).map(function (k) {
          return '<button type="button" data-act="type" data-v="' + k + '" aria-pressed="' + (ns.type === k) + '"><span class="t1">' + TYPES[k][0] + '</span><span class="t2">' + TYPES_DESC[k] + '</span></button>';
        }).join('') + '</div></section>' +
        '<section class="carte"><h2>2. Captation et horaire</h2><div style="display:flex;flex-direction:column;gap:14px">' +
          '<div class="bascule" role="group" aria-label="Captation"><button type="button" data-act="capt" data-v="camera" aria-pressed="' + (ns.captation === 'camera') + '">Caméra fixe</button><button type="button" data-act="capt" data-v="telephone" aria-pressed="' + (ns.captation === 'telephone') + '">Téléphone</button></div>' +
          '<p class="aide" style="margin:0;font-size:13px">' + (ns.captation === 'camera'
            ? 'La caméra fixe du terrain enregistre la partie. Vérifiez qu’elle voit le terrain entier, les quatre coins et le filet.'
            : 'Un membre du personnel filme derrière une ligne de fond, centré, surélevé d’au moins 2 m, terrain entier visible, 60 images/s si possible.') + '</p>' +
          '<div class="champs">' +
            '<label class="champ">Terrain<input name="terrain" value="' + esc(ns.terrain) + '" placeholder="Terrain 1"></label>' +
            '<label class="champ">Date<input type="date" name="date" value="' + esc(ns.date) + '" required></label>' +
            '<label class="champ">Heure<input type="time" name="heure" value="' + esc(ns.heure) + '" step="900" required></label>' +
            '<label class="champ">Durée<select name="duree">' + [60, 90, 120].map(function (d) { return '<option value="' + d + '"' + (ns.duree === d ? ' selected' : '') + '>' + d + ' min</option>'; }).join('') + '</select></label>' +
            '<label class="champ">Instructeur<select name="instructeur"><option value="">— Aucun —</option>' + instructeurs.map(function (m) { return '<option value="' + esc(m.user_id) + '"' + (ns.instructeur === m.user_id ? ' selected' : '') + '>' + esc(m.nom_affiche || 'Instructeur') + '</option>'; }).join('') + '</select></label>' +
          '</div></div></section>' +
        '<section class="carte"><h2>3. Joueurs et positions de départ</h2>' +
          '<div style="display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start"><div class="terrain-mini" aria-hidden="true"><span>B</span><span>A</span><i></i><span>C</span><span>D</span></div>' +
          '<p class="aide" style="margin:0;flex:1 1 240px;font-size:13px">Positions au premier service, vues depuis la caméra. A et B forment l’équipe 1, C et D l’équipe 2. La couleur du chandail aide à reconnaître chaque joueur à la vidéo.</p></div>' +
          '<div class="places" style="margin-top:14px">' + 'ABCD'.split('').map(function (p) {
            var pl = ns.places[p];
            return '<div class="place"><div class="place-tete"><span class="pos">' + p + '</span>' + POSITIONS[p] + '</div>' +
              '<label class="champ"><span class="sr">Joueur en position ' + p + '</span><select data-place="' + p + '" name="j' + p + '">' + optionsJoueurs(pl.joueur_id) + '</select></label>' +
              '<label class="champ"><span class="sr">Chandail du joueur ' + p + '</span><input data-chandail="' + p + '" value="' + esc(pl.chandail) + '" placeholder="Couleur du chandail"></label></div>';
          }).join('') + '</div>' +
          '<label class="case" style="margin-top:14px"><input type="checkbox" name="envoyer"' + (ns.envoyer ? ' checked' : '') + '><span>Envoyer le résultat aux joueurs dans leur application une fois publié</span></label>' +
          '<label class="champ" style="margin-top:14px">Notes internes<textarea name="notes" placeholder="Facultatif">' + esc(ns.notes) + '</textarea></label>' +
        '</section>' +
        '<div class="avis err" id="ns-err" hidden></div>' +
        '<div class="carte pied-form"><span id="ns-resume" style="font-weight:600"></span><span class="barre-actions"><a class="btn btn-s" href="#/seances">Annuler</a><button class="btn btn-p" type="submit">Planifier la séance</button></span></div>' +
        '</form></div>';
      var f = document.getElementById('f-seance');
      f.addEventListener('input', lire);
      f.addEventListener('change', function (e) {
        lire();
        var p = e.target.getAttribute('data-place');
        if (p && e.target.value === '__nouveau') { ns.places[p].joueur_id = ''; e.target.value = ''; nouveauJoueur(function (j) { joueurs.push(j); ns.places[p].joueur_id = j.id; dessiner(); }); }
      });
      f.addEventListener('submit', planifier);
      resume();
    }
    function lire() {
      var f = document.getElementById('f-seance');
      ns.terrain = f.terrain.value; ns.date = f.date.value; ns.heure = f.heure.value; ns.duree = Number(f.duree.value);
      ns.instructeur = f.instructeur.value; ns.envoyer = f.envoyer.checked; ns.notes = f.notes.value;
      'ABCD'.split('').forEach(function (p) {
        var v = f.querySelector('[data-place="' + p + '"]').value;
        ns.places[p].joueur_id = v === '__nouveau' ? '' : v;
        ns.places[p].chandail = f.querySelector('[data-chandail="' + p + '"]').value;
      });
      resume();
    }
    function resume() {
      var n = 'ABCD'.split('').filter(function (p) { return ns.places[p].joueur_id; }).length;
      var el = document.getElementById('ns-resume');
      if (el) el.textContent = TYPES[ns.type][0] + ' · ' + (ns.captation === 'camera' ? 'caméra fixe' : 'téléphone') + (ns.terrain ? ', ' + ns.terrain.toLowerCase() : '') + ' · ' + n + ' joueur' + (n > 1 ? 's' : '') + ' sur 4';
    }
    async function planifier(e) {
      e.preventDefault(); lire();
      var err = document.getElementById('ns-err'); err.hidden = true;
      var ids = 'ABCD'.split('').map(function (p) { return ns.places[p].joueur_id; }).filter(Boolean);
      var probleme = null;
      if (!ns.date || !ns.heure) probleme = 'Indiquez la date et l’heure.';
      else if (ids.length < 4) probleme = 'Une partie en double compte 4 joueurs : remplissez les positions A, B, C et D (un partenaire peut être un joueur invité).';
      else if (ids.some(function (id, i) { return ids.indexOf(id) !== i; })) probleme = 'Un même joueur est placé deux fois.';
      if (probleme) { err.textContent = probleme; err.hidden = false; err.scrollIntoView({ block: 'center' }); return; }
      var b = e.target.querySelector('[type=submit]'); b.disabled = true;
      try {
        var debut = new Date(ns.date + 'T' + ns.heure);
        var cree = await D.creerSeance({
          centre_id: E.centre.id, type: ns.type, captation: ns.captation, terrain: ns.terrain.trim() || null, debut: debut.toISOString(),
          duree_min: ns.duree, instructeur_id: ns.instructeur || null, envoyer_resultats: ns.envoyer, notes: ns.notes.trim() || null
        }, 'ABCD'.split('').map(function (p) { return { position: p, joueur_id: ns.places[p].joueur_id, chandail: ns.places[p].chandail.trim() }; }));
        if (q.demande) { try { await D.majReservation(q.demande, { statut: 'confirmee', seance_id: cree.id }); } catch (ex) { /* la séance existe ; la demande restera visible */ } }
        toast('Séance planifiée.');
        location.hash = '#/seances/' + cree.id;
      } catch (ex) { err.textContent = messageErreur(ex); err.hidden = false; b.disabled = false; }
    }
    ACT.type = function (b) { lire(); ns.type = b.getAttribute('data-v'); dessiner(); };
    ACT.capt = function (b) { lire(); ns.captation = b.getAttribute('data-v'); dessiner(); };
    dessiner();
  }

  function champsJoueur(j) {
    j = j || {};
    return '<div class="champs"><label class="champ">Prénom<input name="prenom" required value="' + esc(j.prenom) + '"></label>' +
      '<label class="champ">Nom<input name="nom" value="' + esc(j.nom) + '"></label></div>' +
      '<label class="champ">Courriel<input type="email" name="courriel" value="' + esc(j.courriel) + '" autocomplete="off"><span class="aide">Sert à relier la fiche au compte du joueur dans l’app.</span></label>' +
      (j.id ? '' : '<label class="champ">Groupe<select name="groupe"><option value="">Aucun</option>' + E.groupes.filter(function (g) { return g.actif; }).map(function (g) { return '<option value="' + esc(g.id) + '">' + esc(g.nom) + (g.niveau !== null ? ' · ' + fmtCote(g.niveau) : '') + '</option>'; }).join('') + '</select></label>');
  }
  function nouveauJoueur(ensuite) {
    fenetre('Nouveau joueur', champsJoueur(), '<button class="btn btn-p" type="submit">Ajouter</button>', async function (f) {
      if (!f.prenom.value.trim()) throw new Error('Le prénom est obligatoire.');
      var j = await D.creerJoueur({ centre_id: E.centre.id, prenom: f.prenom.value.trim(), nom: f.nom.value.trim(), courriel: f.courriel.value.trim() || null, groupe_id: f.groupe.value || null });
      toast(nomJ(j) + ' ajouté.');
      ensuite(j);
    });
  }

  /* ---------- détail d'une séance ---------- */
  async function pageSeance(main, sid) {
    var r = await Promise.all([D.seance(sid), D.joueurs(E.centre.id), D.evaluationsSeance(sid)]);
    var s = r[0], J = parId(r[1]), evals = {};
    r[2].forEach(function (e) { evals[e.joueur_id] = e; });
    var places = {}; s.places.forEach(function (p) { places[p.position] = p; });
    var et = etat(s);
    var actions = '';
    if (et === 'a_venir') actions = '<button class="btn btn-s" type="button" data-act="statut" data-v="a_saisir">Marquer comme filmée</button><button class="btn btn-d" type="button" data-act="statut" data-v="annulee">Annuler la séance</button>';
    else if (et === 'a_saisir') actions = '<button class="btn btn-d" type="button" data-act="statut" data-v="annulee">Annuler la séance</button>';
    else if (et === 'annulee') actions = '<button class="btn btn-s" type="button" data-act="statut" data-v="planifiee">Rétablir la séance</button>';

    main.innerHTML = '<div class="page"><div class="entete"><div><a class="retour" href="#/seances">← Séances</a><h1>' + esc(fmtQuand(s.debut)) + '</h1>' +
      '<div class="sous">' + pastilleType(s.type) + ' ' + pastilleEtat(s) + ' · ' + esc(captation(s)) + ' · ' + (s.duree_min || 90) + ' min · Instructeur : ' + esc(nomMembre(s.instructeur_id)) + '</div></div>' +
      '<div class="barre-actions">' + actions + '</div></div>' +
      (s.notes ? '<div class="carte" style="font-size:14px"><strong>Notes :</strong> ' + esc(s.notes) + '</div>' : '') +
      (!s.envoyer_resultats ? '<div class="avis">Les résultats de cette séance ne sont pas envoyés aux joueurs : ils restent visibles dans la console seulement.</div>' : '') +
      '<section class="carte"><h2>Joueurs</h2><div class="places">' + 'ABCD'.split('').map(function (p) {
        var pl = places[p]; if (!pl) return '';
        var j = J[pl.joueur_id], e = evals[pl.joueur_id];
        var etatEval = !e ? '<span class="pastille p-na">Pas encore saisie</span>'
          : e.statut === 'publiee' ? '<span class="pastille p-ok">Publiée · ' + (e.cote ? (e.cote.cote === null ? '< 2.0' : fmtCote(e.cote.cote)) : '—') + '</span>'
          : '<span class="pastille p-suivi">Brouillon · ' + (e.cote ? (e.cote.cote === null ? '< 2.0' : fmtCote(e.cote.cote)) : '—') + '</span>';
        var peutSaisir = et !== 'annulee';
        return '<div class="place"><div class="place-tete"><span class="pos">' + p + '</span>' + POSITIONS[p] + (pl.chandail ? ' · chandail ' + esc(pl.chandail.toLowerCase()) : '') + '</div>' +
          '<div><a class="nomj" href="#/joueurs/' + esc(pl.joueur_id) + '" style="font-size:16px">' + esc(nomJ(j)) + '</a><span class="infoj">' + (j && j.groupe ? esc(j.groupe.nom) + ' · ' : '') + 'cote actuelle ' + (j && j.cote_actuelle !== null ? fmtCote(j.cote_actuelle) : 'aucune') + '</span></div>' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' + etatEval +
          (peutSaisir ? '<a class="btn ' + (e ? 'btn-s' : 'btn-p') + '" href="#/seances/' + esc(s.id) + '/joueur/' + esc(pl.joueur_id) + '">' + (e ? 'Ouvrir' : 'Saisir les critères') + '</a>' : '') + '</div></div>';
      }).join('') + '</div></section>' +
      (et === 'a_venir' ? '<div class="avis">Après la partie, saisissez les critères de chaque joueur à partir de la vidéo, puis publiez sa cote.</div>' : '') +
      '</div>';
    ACT.statut = async function (b) {
      var v = b.getAttribute('data-v');
      if (v === 'annulee' && !confirm('Annuler cette séance ?')) return;
      try { await D.majSeance(s.id, { statut: v }); toast(v === 'annulee' ? 'Séance annulée.' : v === 'a_saisir' ? 'Séance marquée comme filmée.' : 'Séance rétablie.'); route(); }
      catch (e) { toast(messageErreur(e)); }
    };
  }

  /* ---------- saisie des critères d'une évaluation ---------- */
  async function pageSaisie(main, sid, jid) {
    var r = await Promise.all([D.seance(sid), D.joueur(jid), D.evaluation(sid, jid)]);
    var s = r[0], j = r[1], ev = r[2], G = E.grille;
    var sv = { points: ev ? ev.points_analyses : 0, quiz: ev && ev.quiz_score !== null ? ev.quiz_score : '', note: ev ? (ev.note_instructeur || '') : '', obs: {} };
    G.mesures.forEach(function (m) { sv.obs[m.code] = { occasions: '', nombre: '', valeur: '' }; });
    if (ev) ev.observations.forEach(function (o) { sv.obs[o.mesure_code] = { occasions: o.occasions, nombre: o.nombre === null ? '' : o.nombre, valeur: o.valeur === null ? '' : o.valeur }; });

    // Les mesures sont regroupées selon le premier niveau qui les utilise.
    var premierNiveau = {}, criteresParMesure = {};
    G.criteres.forEach(function (c) {
      if (c.actif === false) return;
      if (premierNiveau[c.mesure_code] === undefined || c.niveau < premierNiveau[c.mesure_code]) premierNiveau[c.mesure_code] = c.niveau;
      (criteresParMesure[c.mesure_code] = criteresParMesure[c.mesure_code] || []).push(c);
    });
    var groupes = [];
    G.niveaux.forEach(function (n) {
      var ms = G.mesures.filter(function (m) { return m.couche === 'mesure' && premierNiveau[m.code] === n.code; });
      if (ms.length) groupes.push({ titre: 'Dès ' + fmtCote(n.code) + ' · ' + n.nom, mesures: ms });
    });
    var strat = G.mesures.filter(function (m) { return m.couche === 'strategie' && premierNiveau[m.code] !== undefined; });
    if (strat.length) groupes.push({ titre: 'Indices stratégiques (20 % de la cote)', mesures: strat });

    function nombre(x) { return x === '' || x === null || x === undefined ? null : Number(String(x).replace(',', '.')); }
    function observationsCalcul() {
      var o = {};
      Object.keys(sv.obs).forEach(function (k) { var x = sv.obs[k]; o[k] = { occasions: nombre(x.occasions) || 0, nombre: nombre(x.nombre), valeur: nombre(x.valeur) }; });
      return o;
    }
    function calcul() { return window.NPBCote.calculer(G, { points_analyses: nombre(sv.points) || 0, quiz_score: nombre(sv.quiz) }, observationsCalcul()); }

    var statutEval = ev ? ev.statut : null;
    function ligneMesure(m) {
      var o = sv.obs[m.code];
      var lib2 = m.libelle_nombre;
      return '<div class="mesure" data-mesure="' + esc(m.code) + '">' +
        '<div class="nm">' + esc(m.nom) + '<div class="seuils" id="seuils-' + esc(m.code) + '"></div></div>' +
        '<label>' + esc(m.libelle_occasions) + '<input inputmode="numeric" type="number" min="0" step="1" data-obs="' + esc(m.code) + '" data-champ="occasions" value="' + esc(o.occasions) + '"></label>' +
        '<label>' + esc(lib2) + '<input inputmode="decimal" type="number" min="0" step="' + (m.type === 'pct' ? '1' : '0.1') + '" data-obs="' + esc(m.code) + '" data-champ="' + (m.type === 'pct' ? 'nombre' : 'valeur') + '" value="' + esc(m.type === 'pct' ? o.nombre : o.valeur) + '"></label>' +
        '<div class="res" id="res-' + esc(m.code) + '"></div></div>';
    }

    main.innerHTML = '<div class="page">' +
      '<div class="entete"><div><a class="retour" href="#/seances/' + esc(s.id) + '">← Séance du ' + esc(fmtQuand(s.debut).toLowerCase()) + '</a><h1>' + esc(nomJ(j)) + '</h1>' +
      '<div class="sous">' + pastilleType(s.type) + ' <span id="statut-eval"></span> · ' + esc(captation(s)) + (j.groupe ? ' · ' + esc(j.groupe.nom) : '') + '</div></div></div>' +
      '<div class="saisie"><div style="display:flex;flex-direction:column;gap:16px;min-width:0">' +
        '<section class="carte"><h2>Vidéo et quiz</h2><div class="champs">' +
          '<label class="champ">Points analysés<input type="number" inputmode="numeric" min="0" step="1" id="in-points" value="' + esc(sv.points) + '"><span class="aide">Moins de 50 : confiance faible ; plus de 150 : élevée.</span></label>' +
          '<label class="champ">Quiz de règles (sur 100)<input type="number" inputmode="numeric" min="0" max="100" step="1" id="in-quiz" value="' + esc(sv.quiz) + '" placeholder="Pas fait"><span class="aide">Facultatif : 10 % de la cote.</span></label>' +
        '</div></section>' +
        groupes.map(function (g) { return '<section class="carte"><h2>' + esc(g.titre) + '</h2><div class="bloc-mesures">' + g.mesures.map(ligneMesure).join('') + '</div></section>'; }).join('') +
        '<p class="aide" style="margin:0">Une mesure vue moins de ' + window.NPBCote.MIN_OCCASIONS + ' fois est « non observée » : elle ne compte ni pour ni contre le joueur.</p>' +
      '</div>' +
      '<aside class="panneau" aria-label="Cote calculée">' +
        '<section class="carte"><div class="sous" style="margin:0 0 6px">Cote calculée</div><div class="grande-cote"><span class="n" id="p-cote">—</span><span id="p-conf" class="pastille p-na"></span></div>' +
        '<div class="aide" id="p-points" style="margin-top:6px"></div>' +
        '<div style="margin-top:14px" id="p-niveaux"></div>' +
        '<div class="aide" style="margin-top:4px">Le trait marque 80 % : le seuil pour atteindre un niveau.</div></section>' +
        '<section class="carte"><h2 id="p-prochain-titre">Pour le prochain niveau</h2><ul class="manques" id="p-manques"></ul></section>' +
        '<section class="carte"><label class="champ">Note de l’instructeur<textarea id="in-note" placeholder="Visible par le joueur avec son résultat">' + esc(sv.note) + '</textarea></label></section>' +
        '<div class="avis" id="p-avis" hidden></div>' +
        '<div class="barre-actions" style="justify-content:stretch"><button class="btn btn-s" type="button" data-act="enregistrer" style="flex:1">Enregistrer</button><button class="btn btn-p" type="button" data-act="publier" style="flex:1">Publier</button></div>' +
      '</aside></div>' +
      '<div class="barre-mobile"><span><span class="cote" id="m-cote">—</span> <span id="m-conf" style="font-size:13px"></span></span><span style="display:flex;gap:8px"><button class="btn btn-s" type="button" data-act="enregistrer">Enregistrer</button><button class="btn btn-p" type="button" data-act="publier">Publier</button></span></div>' +
      '</div>';

    function majStatut() {
      var el = document.getElementById('statut-eval');
      el.innerHTML = statutEval === 'publiee' ? '<span class="pastille p-ok">Publiée' + (ev && ev.publiee_le ? ' le ' + fmtJour(ev.publiee_le) : '') + '</span>'
        : statutEval === 'brouillon' ? '<span class="pastille p-suivi">Brouillon</span>' : '<span class="pastille p-na">Nouvelle évaluation</span>';
      var pub = document.querySelectorAll('[data-act="publier"]');
      for (var i = 0; i < pub.length; i++) pub[i].textContent = statutEval === 'publiee' ? 'Republier' : 'Publier';
    }
    function rafraichir() {
      var d = calcul();
      var parMesure = {};
      d.criteres.forEach(function (c) { var cr = G.criteres.filter(function (x) { return x.code === c.code; })[0]; (parMesure[cr.mesure_code] = parMesure[cr.mesure_code] || []).push(c); });
      G.mesures.forEach(function (m) {
        var el = document.getElementById('seuils-' + m.code); if (!el) return;
        var cs = parMesure[m.code] || [];
        el.innerHTML = cs.map(function (c) {
          var cl = c.statut === 'atteint' ? 'p-ok' : c.statut === 'manque' ? 'p-ko' : 'p-na';
          var sym = c.statut === 'atteint' ? '✓ ' : c.statut === 'manque' ? '✕ ' : '';
          return '<span class="pastille ' + cl + '" title="' + esc(c.nom) + '">' + sym + fmtCote(c.niveau) + ' ' + esc(fmtSeuil(c.sens, c.seuil, m.unite)) + '</span>';
        }).join('');
        var o = observationsCalcul()[m.code];
        var v = cs.length ? cs[0].valeur : null;
        var res = document.getElementById('res-' + m.code);
        var invalide = m.type === 'pct' && o.nombre !== null && o.nombre > o.occasions;
        res.innerHTML = invalide ? '<span style="color:var(--orange);font-size:13px">Plus que les ' + esc(m.libelle_occasions.toLowerCase()) + '</span>'
          : fmtVal(v, m.unite) + '<small>' + (o.occasions < window.NPBCote.MIN_OCCASIONS ? 'non observé' : (m.unite === '%' ? '' : m.unite)) + '</small>';
        var champ = document.querySelector('[data-obs="' + m.code + '"][data-champ="nombre"]');
        if (champ) champ.setAttribute('aria-invalid', invalide ? 'true' : 'false');
      });
      var coteTxt = d.cote === null ? (d.niveaux[0].mesures_observees ? '< 2.0' : '—') : fmtCote(d.cote);
      document.getElementById('p-cote').textContent = coteTxt;
      document.getElementById('m-cote').textContent = coteTxt;
      var conf = document.getElementById('p-conf');
      conf.textContent = CONF[d.confiance]; conf.className = 'pastille ' + (d.confiance === 'elevee' ? 'p-ok' : d.confiance === 'moyenne' ? 'p-eval' : 'p-suivi');
      document.getElementById('m-conf').textContent = 'confiance ' + CONF_COURT[d.confiance];
      document.getElementById('p-points').textContent = d.points_analyses + ' points analysés' + (d.quiz_score !== null ? ' · quiz ' + fmtNb(d.quiz_score) + ' / 100' : ' · sans quiz');
      document.getElementById('p-niveaux').innerHTML = d.niveaux.map(function (n) {
        var largeur = n.score === null ? 0 : Math.max(2, Math.min(100, n.score));
        return '<div class="niv' + (n.atteint ? ' ok' : '') + '"><span class="code">' + fmtCote(n.code) + '</span><span class="barre" role="img" aria-label="Niveau ' + fmtCote(n.code) + ' : ' + (n.score === null ? 'non évaluable' : fmtNb(n.score) + ' %') + '"><b style="width:' + largeur + '%"></b></span><span class="pc">' + (n.score === null ? 'n. obs.' : fmtNb(n.score) + ' %') + '</span></div>';
      }).join('');
      var cible = d.niveaux.filter(function (n) { return !n.atteint; })[0];
      var titre = document.getElementById('p-prochain-titre'), ul = document.getElementById('p-manques');
      if (!cible) { titre.textContent = 'Tous les niveaux sont atteints'; ul.innerHTML = '<li>Le joueur dépasse la grille (3.5).</li>'; }
      else {
        titre.textContent = 'Pour atteindre ' + fmtCote(cible.code);
        var cs = d.criteres.filter(function (c) { return c.niveau === cible.code; });
        var manques = cs.filter(function (c) { return c.statut === 'manque'; }), nonObs = cs.filter(function (c) { return c.statut === 'non_observe'; });
        ul.innerHTML = (manques.length ? manques.map(function (c) { return '<li><strong>' + esc(c.nom) + '</strong> : ' + fmtVal(c.valeur, c.unite) + ' (visé ' + esc(fmtSeuil(c.sens, c.seuil, c.unite)) + ')</li>'; }).join('') : '<li>Aucun critère manqué à ce niveau.</li>') +
          (nonObs.length ? '<li style="color:var(--gris)">Non observé : ' + esc(nonObs.map(function (c) { return c.nom.toLowerCase(); }).join(', ')) + '</li>' : '');
      }
      return d;
    }

    main.addEventListener('input', function (e) {
      var t = e.target;
      if (t.id === 'in-points') sv.points = t.value;
      else if (t.id === 'in-quiz') sv.quiz = t.value;
      else if (t.id === 'in-note') sv.note = t.value;
      else if (t.getAttribute('data-obs')) sv.obs[t.getAttribute('data-obs')][t.getAttribute('data-champ')] = t.value;
      else return;
      SAISIE_MODIFIEE = true;
      if (t.id !== 'in-note') rafraichir();
    });

    function avis(msg, genre) { var a = document.getElementById('p-avis'); a.textContent = msg; a.className = 'avis' + (genre ? ' ' + genre : ''); a.hidden = !msg; }
    function valider() {
      var q = nombre(sv.quiz), pts = nombre(sv.points);
      if (pts === null || pts < 0 || Math.floor(pts) !== pts) return 'Le nombre de points analysés doit être un entier positif.';
      if (q !== null && (q < 0 || q > 100)) return 'Le quiz se note sur 100.';
      var mauvais = G.mesures.filter(function (m) { var o = sv.obs[m.code]; var n = nombre(o.nombre), oc = nombre(o.occasions); return (oc !== null && (oc < 0 || Math.floor(oc) !== oc)) || (m.type === 'pct' && n !== null && (n < 0 || Math.floor(n) !== n || n > (oc || 0))); });
      if (mauvais.length) return 'À corriger : ' + mauvais.map(function (m) { return m.nom; }).join(', ') + ' (nombres entiers, et pas plus que le total).';
      return null;
    }
    async function enregistrer() {
      var pb = valider(); if (pb) { avis(pb, 'err'); return false; }
      var obs = G.mesures.map(function (m) {
        var o = sv.obs[m.code];
        return { mesure_code: m.code, occasions: nombre(o.occasions) || 0, nombre: m.type === 'pct' ? nombre(o.nombre) : null, valeur: m.type === 'val' ? nombre(o.valeur) : null };
      });
      var apercu = calcul();
      await D.enregistrer(s.id, j.id, { centre_id: E.centre.id, points_analyses: nombre(sv.points) || 0, quiz_score: nombre(sv.quiz), note_instructeur: sv.note.trim() || null }, obs);
      ev = await D.evaluation(s.id, j.id);
      statutEval = ev.statut; SAISIE_MODIFIEE = false; majStatut();
      // La cote enregistrée vient du serveur : on vérifie qu'elle correspond à l'aperçu.
      var serveur = ev.cote ? ev.cote.cote : null;
      if (ev.cote && Number(serveur) !== Number(apercu.cote) && !(serveur === null && apercu.cote === null)) avis('Attention : le serveur a calculé ' + fmtCote(serveur) + ' alors que l’aperçu indiquait ' + fmtCote(apercu.cote) + '. La cote du serveur fait foi.', 'err');
      else avis('');
      return true;
    }
    var occupe = false;
    ACT.enregistrer = async function () {
      if (occupe) return; occupe = true;
      try { if (await enregistrer()) toast(statutEval === 'publiee' ? 'Enregistré. La cote du joueur est mise à jour.' : 'Brouillon enregistré. Le joueur ne le voit pas encore.'); }
      catch (e) { avis(messageErreur(e), 'err'); }
      finally { occupe = false; }
    };
    ACT.publier = async function () {
      if (occupe) return;
      var d = calcul();
      var msg = 'Publier la cote ' + (d.cote === null ? '« moins de 2.0 »' : fmtCote(d.cote)) + ' (' + CONF_COURT[d.confiance] + ') pour ' + nomJ(j) + ' ?\n\n' +
        (s.envoyer_resultats ? 'Le joueur verra sa cote, ses critères et la note de l’instructeur dans son application.' : 'Cette séance n’envoie pas les résultats aux joueurs : la cote sera visible dans la console seulement.');
      if (!confirm(msg)) return;
      occupe = true;
      try {
        if (!(await enregistrer())) return;
        await D.publier(ev.id);
        ev = await D.evaluation(s.id, j.id); statutEval = ev.statut; majStatut();
        toast('Cote publiée.');
      } catch (e) { avis(messageErreur(e), 'err'); }
      finally { occupe = false; }
    };
    majStatut();
    rafraichir();
  }

  /* ---------- joueurs ---------- */
  async function pageJoueurs(main) {
    var joueurs = await D.joueurs(E.centre.id);
    var filtre = { texte: '', groupe: '' };
    main.innerHTML = '<div class="page"><div class="entete"><div><h1>Joueurs</h1><div class="sous">' + joueurs.length + ' joueurs inscrits au centre</div></div><button class="btn btn-p" type="button" data-act="nouveau">Nouveau joueur</button></div>' +
      '<div class="carte" style="display:flex;gap:12px;flex-wrap:wrap"><label class="champ" style="flex:2 1 240px"><span class="sr">Rechercher</span><input type="search" id="rech" placeholder="Rechercher un nom ou un courriel"></label>' +
      '<label class="champ" style="flex:1 1 200px"><span class="sr">Groupe</span><select id="fgroupe"><option value="">Tous les groupes</option><option value="__aucun">Sans groupe</option><option value="__reclasser">À reclasser</option>' + E.groupes.map(function (g) { return '<option value="' + esc(g.id) + '">' + esc(g.nom) + '</option>'; }).join('') + '</select></label></div>' +
      '<section class="carte" id="liste-joueurs"></section></div>';
    function dessiner() {
      var t = filtre.texte.toLowerCase();
      var liste = joueurs.filter(function (j) {
        if (t && (nomJ(j) + ' ' + (j.courriel || '')).toLowerCase().indexOf(t) < 0) return false;
        if (filtre.groupe === '__aucun') return !j.groupe_id;
        if (filtre.groupe === '__reclasser') return aReclasser(j);
        return !filtre.groupe || j.groupe_id === filtre.groupe;
      });
      document.getElementById('liste-joueurs').innerHTML = liste.length ? '<div class="table-defile"><table class="t" style="min-width:600px"><thead><tr><th>Joueur</th><th>Groupe</th><th>Cote</th><th>Confiance</th><th>Évalué le</th><th>App</th></tr></thead><tbody>' +
        liste.map(function (j) {
          return '<tr class="lien" tabindex="0" data-href="#/joueurs/' + esc(j.id) + '"><td class="fort"><a href="#/joueurs/' + esc(j.id) + '" style="color:inherit">' + esc(nomJ(j)) + '</a></td>' +
            '<td style="color:var(--encre-2)">' + (j.groupe ? esc(j.groupe.nom) + (aReclasser(j) ? ' <span class="pastille p-suivi">à reclasser</span>' : '') : '—') + '</td>' +
            '<td class="cote" style="font-size:17px">' + fmtCote(j.cote_actuelle) + '</td><td style="color:var(--encre-2)">' + (j.confiance_actuelle ? CONF_COURT[j.confiance_actuelle] : '—') + '</td>' +
            '<td style="color:var(--encre-2)">' + fmtJour(j.cote_le) + '</td><td>' + (j.user_id ? '<span class="pastille p-ok">Relié</span>' : '<span class="pastille p-na">Non</span>') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="vide">Aucun joueur ne correspond.</div>';
    }
    document.getElementById('rech').addEventListener('input', function (e) { filtre.texte = e.target.value; dessiner(); });
    document.getElementById('fgroupe').addEventListener('change', function (e) { filtre.groupe = e.target.value; dessiner(); });
    ACT.nouveau = function () { nouveauJoueur(function (j) { location.hash = '#/joueurs/' + j.id; }); };
    dessiner();
  }

  async function pageJoueur(main, jid) {
    var r = await Promise.all([D.joueur(jid), D.evaluationsJoueur(jid), D.changements(jid)]);
    var j = r[0], evals = r[1], chg = r[2];
    var publiees = evals.filter(function (e) { return e.statut === 'publiee'; });
    var derniere = evals[0] || null, dernPub = publiees[0] || null, precPub = publiees[1] || null;
    var G = parId(E.groupes);
    var delta = dernPub && precPub && dernPub.cote && precPub.cote && dernPub.cote.cote !== null && precPub.cote.cote !== null ? dernPub.cote.cote - precPub.cote.cote : null;

    var blocCriteres = '<div class="vide">Aucune évaluation pour l’instant.</div>', titreCriteres = '';
    if (derniere && derniere.cote) {
      var d = derniere.cote.detail;
      var cible = d.niveaux.filter(function (n) { return !n.atteint; })[0];
      titreCriteres = (d.cote === null ? 'Aucun niveau atteint' : 'Niveau ' + fmtCote(d.cote) + ' atteint') +
        (cible ? ' · vers ' + fmtCote(cible.code) + ' : ' + d.criteres.filter(function (c) { return Number(c.niveau) === Number(cible.code) && c.statut === 'atteint'; }).length + ' sur ' + d.criteres.filter(function (c) { return Number(c.niveau) === Number(cible.code); }).length : '');
      blocCriteres = (derniere.statut !== 'publiee' ? '<div class="avis" style="margin-bottom:10px">Brouillon du ' + fmtJour(derniere.created_at) + ' : le joueur ne le voit pas encore.</div>' : '') +
        d.niveaux.map(function (n) {
          var cs = d.criteres.filter(function (c) { return Number(c.niveau) === Number(n.code); });
          return '<div class="sous-titre-niv">' + fmtCote(n.code) + ' · ' + esc(n.nom) + (n.atteint ? ' <span class="pastille p-ok">atteint</span>' : n.score === null ? ' <span class="pastille p-na">non évaluable</span>' : ' <span class="pastille p-na">' + fmtNb(n.score) + ' %</span>') + '</div>' +
            cs.map(function (c) {
              var ic = c.statut === 'atteint' ? ['✓', 'p-ok'] : c.statut === 'manque' ? ['✕', 'p-ko'] : ['–', 'p-na'];
              return '<div class="critere"><span class="icone ' + ic[1] + '" aria-label="' + (c.statut === 'atteint' ? 'Atteint' : c.statut === 'manque' ? 'Manqué' : 'Non observé') + '">' + ic[0] + '</span><span>' + esc(c.nom) + (c.couche === 'strategie' ? ' <span class="aide">(stratégie)</span>' : '') + '</span><span class="cible">' + esc(fmtSeuil(c.sens, c.seuil, c.unite)) + '</span><span class="v">' + (c.statut === 'non_observe' ? '<span class="aide">n. obs.</span>' : fmtVal(c.valeur, c.unite)) + '</span></div>';
            }).join('');
        }).join('');
    }
    var groupeTxt = j.groupe ? esc(j.groupe.nom) + (j.groupe.niveau !== null ? ' · niveau ' + fmtCote(j.groupe.niveau) : '') : 'Aucun groupe';
    var conseilGroupe = '';
    if (aReclasser(j)) {
      var cible2 = E.groupes.filter(function (g) { return g.actif && g.niveau !== null && Number(g.niveau) === Number(j.cote_actuelle); })[0];
      conseilGroupe = '<div class="avis" style="margin-top:10px">Sa cote ' + (j.cote_actuelle > j.groupe.niveau ? 'dépasse' : 'est sous') + ' le niveau de son groupe.' + (cible2 ? ' Groupe suggéré : ' + esc(cible2.nom) + '.' : '') + '</div>';
    }
    var note = dernPub && dernPub.note_instructeur ? dernPub.note_instructeur : (derniere && derniere.note_instructeur ? derniere.note_instructeur : null);

    main.innerHTML = '<div class="page">' +
      '<div class="entete"><div><a class="retour" href="#/joueurs">← Joueurs</a><h1>' + esc(nomJ(j)) + '</h1><div class="sous">' + (j.courriel ? esc(j.courriel) + ' · ' : '') + publiees.length + ' évaluation' + (publiees.length > 1 ? 's' : '') + ' publiée' + (publiees.length > 1 ? 's' : '') + ' · ' + (j.user_id ? 'compte relié à l’app' : 'pas encore de compte dans l’app') + '</div></div>' +
      '<div class="barre-actions"><button class="btn btn-s" type="button" data-act="modifier">Modifier</button><a class="btn btn-p" href="#/seances/nouvelle?joueur=' + esc(j.id) + '">Planifier une séance</a></div></div>' +
      '<div class="rangee">' +
        '<section class="carte c1"><div class="sous" style="margin:0">Cote ' + (dernPub ? 'publiée · ' + fmtJour(dernPub.publiee_le) : '') + '</div>' +
          '<div class="grande-cote" style="margin-top:6px"><span class="n">' + (dernPub && dernPub.cote ? (dernPub.cote.cote === null ? '< 2.0' : fmtCote(dernPub.cote.cote)) : '—') + '</span>' +
          (delta !== null ? '<span class="pastille ' + (delta > 0 ? 'p-ok' : delta < 0 ? 'p-ko' : 'p-na') + '">' + (delta > 0 ? '+' : '') + fmtNb(delta).replace(',', '.') + ' depuis ' + fmtJour(precPub.publiee_le) + '</span>' : '') + '</div>' +
          '<div class="aide" style="margin-top:8px;font-size:13px">' + (dernPub && dernPub.cote ? CONF[dernPub.cote.confiance] + ' · ' + dernPub.points_analyses + ' points analysés' : 'Pas encore de cote publiée.') + '</div></section>' +
        '<section class="carte c1"><div class="sous" style="margin:0">Groupe actuel</div><div style="font-weight:700;font-size:17px;margin-top:6px">' + groupeTxt + '</div>' + conseilGroupe +
          '<button class="btn btn-s" type="button" data-act="groupe" style="margin-top:12px">Changer de groupe</button></section>' +
      '</div>' +
      '<div class="rangee">' +
        '<section class="carte c3"><h2>Critères de la grille</h2>' + (titreCriteres ? '<div class="sous" style="margin:-6px 0 6px">' + esc(titreCriteres) + '</div>' : '') + blocCriteres + '</section>' +
        '<div class="c2" style="display:flex;flex-direction:column;gap:16px">' +
          '<section class="carte"><h2>Note de l’instructeur</h2>' + (note ? '<p style="margin:0;font-size:14px;white-space:pre-line">' + esc(note) + '</p>' : '<div class="vide">Aucune note.</div>') + '</section>' +
          '<section class="carte"><h2>Évaluations</h2>' + (evals.length ? evals.map(function (e) {
            return '<a class="liste-lien" href="#/seances/' + esc(e.seance_id) + '/joueur/' + esc(j.id) + '"><span><span class="nomj">' + esc(e.seance ? TYPES[e.seance.type][0] : 'Évaluation') + ' · ' + (e.seance ? fmtJour(e.seance.debut) : '') + '</span><span class="infoj">' + (e.statut === 'publiee' ? 'Publiée' : 'Brouillon') + (e.cote ? ' · ' + CONF_COURT[e.cote.confiance] : '') + ' · ' + e.points_analyses + ' points</span></span><span class="cote">' + (e.cote ? (e.cote.cote === null ? '< 2.0' : fmtCote(e.cote.cote)) : '—') + '</span></a>';
          }).join('') : '<div class="vide">Aucune.</div>') + '</section>' +
          '<section class="carte"><h2>Changements de groupe</h2>' + (chg.length ? chg.map(function (c) {
            return '<div class="liste-lien"><span><span class="nomj">' + esc(G[c.de_groupe] ? G[c.de_groupe].nom : 'Aucun') + ' → ' + esc(G[c.vers_groupe] ? G[c.vers_groupe].nom : 'Aucun') + '</span><span class="infoj">' + fmtJour(c.le) + (c.raison ? ' · ' + esc(c.raison) : '') + '</span></span></div>';
          }).join('') : '<div class="vide">Aucun.</div>') + '</section>' +
        '</div></div></div>';

    ACT.groupe = function () {
      var sugg = E.groupes.filter(function (g) { return g.actif && j.cote_actuelle !== null && g.niveau !== null && Number(g.niveau) === Number(j.cote_actuelle); })[0];
      fenetre('Changer de groupe', '<p style="margin:0;font-size:14px">' + esc(nomJ(j)) + ' · ' + (j.cote_actuelle !== null ? 'cote ' + fmtCote(j.cote_actuelle) : 'pas de cote') + ' · actuellement : ' + groupeTxt + '</p>' +
        '<label class="champ">Nouveau groupe<select name="groupe"><option value="">Aucun groupe</option>' + E.groupes.filter(function (g) { return g.actif || g.id === j.groupe_id; }).map(function (g) {
          var choisi = sugg ? g.id === sugg.id : g.id === j.groupe_id;
          return '<option value="' + esc(g.id) + '"' + (choisi ? ' selected' : '') + '>' + esc(g.nom) + (g.niveau !== null ? ' · ' + fmtCote(g.niveau) : '') + (sugg && g.id === sugg.id ? ' (suggéré)' : '') + '</option>';
        }).join('') + '</select></label>' +
        '<label class="champ">Raison<input name="raison" value="' + (dernPub && dernPub.cote && dernPub.cote.cote !== null ? 'Cote ' + fmtCote(dernPub.cote.cote) + ' le ' + fmtJour(dernPub.publiee_le) : '') + '" placeholder="Facultatif"></label>',
        '<button class="btn btn-p" type="submit">Changer</button>', async function (f) {
          await D.changerGroupe(j.id, f.groupe.value || null, f.raison.value.trim());
          toast('Groupe changé.'); route();
        });
    };
    ACT.modifier = function () {
      fenetre('Modifier le joueur', champsJoueur(j), '<button class="btn btn-p" type="submit">Enregistrer</button>', async function (f) {
        if (!f.prenom.value.trim()) throw new Error('Le prénom est obligatoire.');
        await D.majJoueur(j.id, { prenom: f.prenom.value.trim(), nom: f.nom.value.trim(), courriel: f.courriel.value.trim() || null });
        toast('Fiche mise à jour.'); route();
      });
    };
  }

  /* ---------- groupes ---------- */
  async function pageGroupes(main) {
    E.groupes = await D.groupes(E.centre.id);
    var joueurs = await D.joueurs(E.centre.id);
    main.innerHTML = '<div class="page"><div class="entete"><div><h1>Groupes et ligues</h1><div class="sous">Le niveau d’un groupe sert à repérer les joueurs à reclasser.</div></div>' +
      (estAdmin() ? '<button class="btn btn-p" type="button" data-act="nouveauGroupe">Nouveau groupe</button>' : '') + '</div>' +
      '<section class="carte">' + (E.groupes.length ? '<div class="table-defile"><table class="t" style="min-width:520px"><thead><tr><th>Groupe</th><th>Niveau</th><th>Joueurs</th><th>À reclasser</th><th></th></tr></thead><tbody>' +
        E.groupes.map(function (g) {
          var js = joueurs.filter(function (j) { return j.groupe_id === g.id; });
          return '<tr><td class="fort">' + esc(g.nom) + (g.actif ? '' : ' <span class="pastille p-na">archivé</span>') + '</td><td class="cote" style="font-size:17px">' + fmtCote(g.niveau) + '</td><td>' + js.length + '</td><td>' + js.filter(aReclasser).length + '</td><td style="text-align:right">' +
            (estAdmin() ? '<button class="btn btn-l" type="button" data-act="archiver" data-id="' + esc(g.id) + '">' + (g.actif ? 'Archiver' : 'Réactiver') + '</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="vide">Aucun groupe. Créez vos ligues pour suivre les reclassements.</div>') + '</section></div>';
    ACT.nouveauGroupe = function () {
      fenetre('Nouveau groupe', '<label class="champ">Nom<input name="nom" required placeholder="Ligue du mardi"></label>' +
        '<label class="champ">Niveau<select name="niveau"><option value="">Sans niveau</option>' + E.grille.niveaux.map(function (n) { return '<option value="' + n.code + '">' + fmtCote(n.code) + ' · ' + esc(n.nom) + '</option>'; }).join('') + '</select></label>',
        '<button class="btn btn-p" type="submit">Créer</button>', async function (f) {
          if (!f.nom.value.trim()) throw new Error('Le nom est obligatoire.');
          await D.creerGroupe({ centre_id: E.centre.id, nom: f.nom.value.trim(), niveau: f.niveau.value ? Number(f.niveau.value) : null });
          toast('Groupe créé.'); route();
        });
    };
    ACT.archiver = async function (b) {
      var g = E.groupes.filter(function (x) { return x.id === b.getAttribute('data-id'); })[0];
      try { await D.majGroupe(g.id, { actif: !g.actif }); route(); } catch (e) { toast(messageErreur(e)); }
    };
  }

  /* ---------- grille et paramètres ---------- */
  async function pageGrille(main) {
    var G = E.grille, MES = {};
    G.mesures.forEach(function (m) { MES[m.code] = m; });
    var P = window.NPBCote.POIDS;
    main.innerHTML = '<div class="page"><div><h1>Grille et paramètres</h1><div class="sous">Grille de Pickleball Canada, niveaux 2.0 à 3.5</div></div>' +
      '<section class="carte"><h2>Comment la cote est calculée</h2><ul class="manques" style="font-size:14px">' +
        '<li>Pour chaque niveau, score = ' + Math.round(P.mesure * 100) + ' % mesures directes + ' + Math.round(P.strategie * 100) + ' % indices stratégiques + ' + Math.round(P.quiz * 100) + ' % quiz de règles. Une partie sans rien d’observé est retirée et les autres sont ramenées sur 100 %.</li>' +
        '<li>Un niveau est atteint si son score est d’au moins ' + window.NPBCote.SEUIL_NIVEAU + ' % et si tous les niveaux inférieurs le sont aussi.</li>' +
        '<li>Une mesure vue moins de ' + window.NPBCote.MIN_OCCASIONS + ' fois est « non observée » et ne compte pas.</li>' +
        '<li>Confiance : faible sous 50 points analysés, moyenne de 50 à 150, élevée au-delà.</li>' +
        '<li>Quiz réussi à un niveau si la note atteint : ' + G.niveaux.map(function (n) { return fmtCote(n.code) + ' → ' + fmtNb(n.seuil_quiz) + ' %'; }).join(' · ') + '.</li></ul></section>' +
      G.niveaux.map(function (n) {
        var cs = G.criteres.filter(function (c) { return c.niveau === n.code && c.actif !== false; });
        return '<section class="carte"><h2>' + fmtCote(n.code) + ' · ' + esc(n.nom) + '</h2><p class="sous" style="margin:-6px 0 8px">' + esc(n.description || '') + '</p><div class="table-defile"><table class="t" style="min-width:560px"><thead><tr><th>Critère</th><th>Mesure saisie</th><th>Seuil</th><th>Source</th></tr></thead><tbody>' +
          cs.map(function (c) {
            var m = MES[c.mesure_code];
            return '<tr><td class="fort">' + esc(c.nom) + (m.couche === 'strategie' ? ' <span class="pastille p-clas">stratégie</span>' : '') + '</td><td style="color:var(--encre-2)">' + esc(m.libelle_nombre) + ' / ' + esc(m.libelle_occasions.toLowerCase()) + '</td><td class="fort" style="white-space:nowrap">' + esc(fmtSeuil(c.sens, c.seuil, m.unite)) + '</td><td>' + (c.officiel ? '<span class="pastille p-ok">Officiel</span>' : '<span class="pastille p-na">À calibrer</span>') + '</td></tr>';
          }).join('') + '</tbody></table></div></section>';
      }).join('') +
      '<section class="carte"><h2>Personnel du centre</h2>' + E.membres.map(function (m) { return '<div class="liste-lien"><span class="nomj">' + esc(m.nom_affiche || 'Membre') + '</span><span class="pastille p-na">' + esc(roleLib(m.role)) + '</span></div>'; }).join('') +
      '<p class="aide" style="margin:10px 0 0">Pour ajouter un membre du personnel, l’administration l’ajoute dans la table npb_membres (écran à venir).</p></section>' +
      '<p class="aide">Les seuils se modifient dans la base (tables npb_criteres et npb_niveaux).</p></div>';
  }

  demarrer();
})();
