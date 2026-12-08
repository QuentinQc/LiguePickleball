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
  var E = { user: null, centres: [], centre: null, grille: null, membres: [] };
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
  /* Lien vidéo : YouTube, Google Drive et Vimeo s'intègrent ; un fichier .mp4/.webm/.mov se lit directement ; sinon, simple lien. */
  function lienVideoValide(u) { return /^https:\/\/[^\s]+$/i.test(u) && u.length <= 500; }
  function videoIntegree(u) {
    if (!u) return null;
    var m = u.match(/^https:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|live\/|embed\/)|youtu\.be\/)([\w-]{6,})/i);
    if (m) return { genre: 'cadre', src: 'https://www.youtube-nocookie.com/embed/' + m[1] + '?rel=0', site: 'YouTube' };
    m = u.match(/^https:\/\/drive\.google\.com\/(?:file\/d\/|open\?(?:.*&)?id=)([\w-]{10,})/i);
    if (m) return { genre: 'cadre', src: 'https://drive.google.com/file/d/' + m[1] + '/preview', site: 'Google Drive' };
    m = u.match(/^https:\/\/(?:www\.)?vimeo\.com\/(\d+)(?:\/(\w+))?/i);
    if (m) return { genre: 'cadre', src: 'https://player.vimeo.com/video/' + m[1] + (m[2] ? '?h=' + m[2] : ''), site: 'Vimeo' };
    if (/^https:\/\/[^?#]+\.(mp4|webm|mov|m4v)(?:[?#].*)?$/i.test(u)) return { genre: 'fichier', src: u, site: 'Fichier vidéo' };
    return { genre: 'lien', src: u, site: 'Lien externe' };
  }
  function lecteurVideo(u) {
    var v = videoIntegree(u); if (!v) return '';
    if (v.genre === 'cadre') return '<div class="video-cadre-boite"><div class="video-cadre"><iframe src="' + esc(v.src) + '" title="Vidéo de la séance" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div></div>';
    if (v.genre === 'fichier') return '<div class="video-cadre-boite"><div class="video-cadre"><video src="' + esc(v.src) + '" controls preload="metadata" playsinline></video></div></div>';
    return '<div class="avis" style="margin:0">Ce lien ne peut pas s’afficher ici. <a href="' + esc(v.src) + '" target="_blank" rel="noopener">Ouvrir la vidéo</a></div>';
  }
  var AIDE_VIDEO = 'YouTube (vidéo « non répertoriée »), Google Drive (partage « Toute personne disposant du lien ») ou Vimeo.';
  function demanderLienVideo(s, ensuite) {
    fenetre(s.video_url ? 'Modifier le lien vidéo' : 'Ajouter le lien vidéo',
      '<label class="champ">Lien de la vidéo<input name="video" type="url" inputmode="url" autocomplete="off" placeholder="https://youtu.be/…" value="' + esc(s.video_url || '') + '"><span class="aide">' + AIDE_VIDEO + '</span></label>',
      (s.video_url ? '<button class="btn btn-d" type="button" data-retirer-video>Retirer</button>' : '') + '<button class="btn btn-p" type="submit">Enregistrer</button>',
      async function (f) {
        var u = f.video.value.trim();
        if (!lienVideoValide(u)) throw new Error('Collez une adresse complète qui commence par https://');
        var champs = { video_url: u };
        if (s.statut === 'planifiee') champs.statut = 'a_saisir';
        await D.majSeance(s.id, champs);
        s.video_url = u; if (champs.statut) s.statut = champs.statut;
        toast('Lien vidéo enregistré.'); ensuite();
      });
    var b = document.querySelector('[data-retirer-video]');
    if (b) b.addEventListener('click', async function () {
      if (!confirm('Retirer le lien vidéo de cette séance ?')) return;
      try { await D.majSeance(s.id, { video_url: null }); s.video_url = null; fermerFenetre(); toast('Lien vidéo retiré.'); ensuite(); }
      catch (e) { toast(messageErreur(e)); }
    });
  }
  function captation(s) { return (s.captation === 'camera' ? 'Caméra fixe' : 'Téléphone') + (s.terrain ? ' · ' + s.terrain : ''); }
  function finSeance(s) { return new Date(new Date(s.debut).getTime() + (s.duree_min || 90) * 60000); }
  function etat(s) {
    if (s.statut === 'annulee' || s.statut === 'terminee' || s.statut === 'a_saisir') return s.statut;
    return finSeance(s) < new Date() ? 'a_saisir' : 'a_venir';
  }
  var ETATS = { a_saisir: ['À terminer', 'p-suivi'], terminee: ['Terminée', 'p-ok'], a_venir: ['À venir', 'p-na'], annulee: ['Archivée', 'p-ko'] };
  function pastilleEtat(s) { var x = ETATS[etat(s)]; return '<span class="pastille ' + x[1] + '">' + x[0] + '</span>'; }
  function parId(liste) { var o = {}; liste.forEach(function (x) { o[x.id] = x; }); return o; }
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
  var NAV = [['tableau', 'Tableau de bord'], ['seances', 'Évaluations'], ['joueurs', 'Joueurs'], ['grille', 'Grille et paramètres']];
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
    E.membres = await D.membres(id);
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
    if (p[0] === 'evaluer' || (p[0] === 'seances' && p[1] === 'nouvelle')) { m = coquille('seances'); return lancer(pageNouvelleSeance, m, q); }
    if (p[0] === 'seances' && p[1] && p[2] === 'joueur' && p[3]) { m = coquille('seances'); return lancer(pageSaisie, m, p[1], p[3]); }
    if (p[0] === 'seances' && p[1]) { m = coquille('seances'); return lancer(pageSeance, m, p[1]); }
    if (p[0] === 'seances') { m = coquille('seances'); return lancer(pageSeances, m, q); }
    if (p[0] === 'joueurs' && p[1]) { m = coquille('joueurs'); return lancer(pageJoueur, m, p[1]); }
    if (p[0] === 'joueurs') { m = coquille('joueurs'); return lancer(pageJoueurs, m); }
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
    var aSaisir = seances.filter(function (s) { return etat(s) === 'a_saisir'; });
    var evalues = joueurs.filter(function (j) { return j.cote_actuelle !== null; });
    var brouillons = recentes.filter(function (e) { return e.statut === 'brouillon'; });
    var publiees = recentes.filter(function (e) { return e.statut === 'publiee'; }).slice(0, 6);

    var kpis = [
      ['Joueurs évalués', evalues.length, 'sur ' + joueurs.length + ' joueurs inscrits'],
      ['Vidéos à terminer', aSaisir.length, aSaisir.length ? 'Des joueurs restent à publier' : 'Tout est à jour'],
      ['Évaluations à publier', brouillons.length, brouillons.length ? 'Saisies, pas encore envoyées' : 'Aucun brouillon'],
      ['Demandes d’évaluation', resas.length, resas.length ? 'Joueurs qui attendent' : 'Aucune en attente']
    ];
    main.innerHTML = '<div class="page">' +
      '<div class="entete"><div><h1>Tableau de bord</h1><div class="sous">Où en sont les évaluations du centre</div></div>' +
      '<a class="btn btn-p" href="#/evaluer"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>Évaluer une vidéo</a></div>' +
      '<div class="grille-kpi">' + kpis.map(function (k) { return '<div class="carte kpi"><div class="lib">' + k[0] + '</div><div class="val">' + k[1] + '</div><div class="det">' + esc(k[2]) + '</div></div>'; }).join('') + '</div>' +
      '<div class="rangee">' +
        '<section class="carte c3"><h2>Vidéos à terminer</h2>' + tableSeances(aSaisir.slice(0, 6), J, 'Aucune vidéo en cours. Cliquez sur « Évaluer une vidéo » pour commencer.') + '</section>' +
        '<section class="carte c2"><h2>Résultats publiés</h2>' + (publiees.length ? publiees.map(function (e) {
          var j = J[e.joueur_id];
          return '<a class="liste-lien" href="#/joueurs/' + esc(e.joueur_id) + '"><span><span class="nomj">' + esc(nomJ(j)) + '</span><span class="infoj">' + 'Publiée le ' + fmtJour(e.publiee_le) + (e.cote ? ' · ' + CONF_COURT[e.cote.confiance] : '') + '</span></span><span class="cote">' + (e.cote ? (e.cote.cote === null ? '< 2.0' : fmtCote(e.cote.cote)) : '—') + '</span></a>';
        }).join('') : '<div class="vide">Aucun résultat publié pour l’instant.</div>') + '</section>' +
      '</div>' +
      '<div class="rangee">' +
        '<section class="carte c2"><h2>Demandes d’évaluation</h2>' + (resas.length ? resas.map(function (x) {
          var j = J[x.joueur_id];
          return '<div class="liste-lien"><span><span class="nomj">' + esc(nomJ(j)) + '</span><span class="infoj">' + fmtJour(x.created_at) + (x.message ? ' · « ' + esc(x.message) + ' »' : '') + '</span></span><a class="btn btn-s" href="#/seances/nouvelle?joueur=' + esc(x.joueur_id) + '&demande=' + esc(x.id) + '">Évaluer</a></div>';
        }).join('') : '<div class="vide">Aucune demande en attente.</div>') + '</section>' +
      '</div></div>';
  }

  function tableSeances(liste, J, vide) {
    if (!liste.length) return '<div class="vide">' + vide + '</div>';
    return '<div class="table-defile"><table class="t" style="min-width:560px"><thead><tr><th>Date</th><th>Joueurs</th><th>Vidéo</th><th>État</th></tr></thead><tbody>' +
      liste.map(function (s) {
        var noms = s.places.slice().sort(function (a, b) { return a.position < b.position ? -1 : 1; }).map(function (p) { var j = J[p.joueur_id]; return j ? j.prenom : '?'; }).join(', ');
        return '<tr class="lien" tabindex="0" data-href="#/seances/' + esc(s.id) + '"><td class="fort"><a href="#/seances/' + esc(s.id) + '" style="color:inherit">' + esc(fmtQuand(s.debut)) + '</a></td><td style="color:var(--encre-2)">' + esc(noms || '—') + '</td><td style="color:var(--encre-2)">' + (s.video_url ? esc(videoIntegree(s.video_url).site) : '—') + '</td><td>' + (etat(s) === 'a_saisir' ? '<span class="pastille p-suivi">' + (s.evals || []).filter(function (e) { return e.statut === 'publiee'; }).length + ' / ' + s.places.length + ' publiés</span>' : pastilleEtat(s)) + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }

  /* ---------- liste des séances ---------- */
  var filtreSeances = 'a_saisir';
  async function pageSeances(main, q) {
    if (q && q.filtre) filtreSeances = q.filtre;
    var r = await Promise.all([D.seances(E.centre.id), D.joueurs(E.centre.id)]);
    var seances = r[0], J = parId(r[1]);
    function dessiner() {
      var liste = seances.filter(function (s) { return etat(s) === filtreSeances; });
      liste.reverse();
      var compte = {}; seances.forEach(function (s) { var e = etat(s); compte[e] = (compte[e] || 0) + 1; });
      main.innerHTML = '<div class="page"><div class="entete"><div><h1>Évaluations</h1><div class="sous">Chaque vidéo regroupe les joueurs évalués ensemble.</div></div><a class="btn btn-p" href="#/evaluer">Évaluer une vidéo</a></div>' +
        '<div class="onglets" role="group" aria-label="Filtrer les évaluations">' + Object.keys(ETATS).filter(function (k) { return k === 'a_saisir' || k === 'terminee' || compte[k]; }).map(function (k) {
          return '<button type="button" data-act="filtre" data-v="' + k + '" aria-pressed="' + (k === filtreSeances) + '">' + ETATS[k][0] + ' (' + (compte[k] || 0) + ')</button>';
        }).join('') + '</div>' +
        '<section class="carte">' + tableSeances(liste, J, 'Aucune évaluation dans cette liste.') + '</section></div>';
    }
    ACT.filtre = function (b) { filtreSeances = b.getAttribute('data-v'); dessiner(); };
    dessiner();
  }

  /* ---------- évaluer une vidéo : un lien, les joueurs, et on commence ---------- */
  async function pageNouvelleSeance(main, q) {
    var joueurs = await D.joueurs(E.centre.id);
    var ev = { video: '', lignes: [{ joueur_id: q.joueur || '', chandail: '' }] };

    function optionsJoueurs(choisi) {
      return '<option value="">— Choisir un joueur —</option>' + joueurs.map(function (j) {
        return '<option value="' + esc(j.id) + '"' + (j.id === choisi ? ' selected' : '') + '>' + esc(nomJ(j)) + (j.cote_actuelle !== null ? ' · ' + fmtCote(j.cote_actuelle) : ' · non évalué') + '</option>';
      }).join('') + '<option value="__nouveau">＋ Nouveau joueur…</option>';
    }
    function dessiner() {
      main.innerHTML = '<div class="page"><div><a class="retour" href="#/seances">← Évaluations</a><h1>Évaluer une vidéo</h1><div class="sous">Collez le lien de la vidéo, choisissez les joueurs, puis saisissez leurs critères.</div></div>' +
        '<form id="f-eval" class="page" style="gap:16px;max-width:none;margin:0;padding:0" novalidate>' +
        '<section class="carte"><h2>1. La vidéo</h2><label class="champ">Lien de la vidéo<input name="video" type="url" inputmode="url" autocomplete="off" placeholder="https://youtu.be/…" value="' + esc(ev.video) + '"><span class="aide">' + AIDE_VIDEO + '</span></label></section>' +
        '<section class="carte"><h2>2. Les joueurs à évaluer</h2><div class="lignes-eval">' +
          ev.lignes.map(function (l, i) {
            return '<div class="ligne-eval"><label class="champ">Joueur ' + (i + 1) + '<select data-ligne="' + i + '">' + optionsJoueurs(l.joueur_id) + '</select></label>' +
              '<label class="champ">Repère dans la vidéo<input data-repere="' + i + '" value="' + esc(l.chandail) + '" placeholder="ex. chandail bleu"></label>' +
              (ev.lignes.length > 1 ? '<button class="btn btn-s btn-retirer" type="button" data-act="retirerLigne" data-i="' + i + '" aria-label="Retirer le joueur ' + (i + 1) + '">✕</button>' : '<span></span>') + '</div>';
          }).join('') + '</div>' +
          (ev.lignes.length < 4 ? '<button class="btn btn-s" type="button" data-act="ajouterLigne" style="margin-top:12px">＋ Ajouter un joueur</button>' : '<div class="aide" style="margin-top:10px">4 joueurs au plus par vidéo.</div>') +
        '</section>' +
        '<div class="avis err" id="ns-err" hidden></div>' +
        '<div class="carte pied-form"><span class="aide">La cote se calcule pendant la saisie ; rien n’est envoyé au joueur avant la publication.</span><span class="barre-actions"><a class="btn btn-s" href="#/seances">Annuler</a><button class="btn btn-p" type="submit">Commencer l’évaluation</button></span></div>' +
        '</form></div>';
      var f = document.getElementById('f-eval');
      f.addEventListener('input', lire);
      f.addEventListener('change', function (e) {
        lire();
        var i = e.target.getAttribute('data-ligne');
        if (i !== null && e.target.value === '__nouveau') { ev.lignes[i].joueur_id = ''; e.target.value = ''; nouveauJoueur(function (j) { joueurs.push(j); ev.lignes[i].joueur_id = j.id; dessiner(); }); }
      });
      f.addEventListener('submit', commencer);
    }
    function lire() {
      var f = document.getElementById('f-eval');
      ev.video = f.video.value;
      ev.lignes.forEach(function (l, i) {
        var v = f.querySelector('[data-ligne="' + i + '"]').value;
        l.joueur_id = v === '__nouveau' ? '' : v;
        l.chandail = f.querySelector('[data-repere="' + i + '"]').value;
      });
    }
    async function commencer(e) {
      e.preventDefault(); lire();
      var err = document.getElementById('ns-err'); err.hidden = true;
      var lignes = ev.lignes.filter(function (l) { return l.joueur_id; });
      var ids = lignes.map(function (l) { return l.joueur_id; });
      var u = ev.video.trim(), probleme = null;
      if (!u) probleme = 'Collez le lien de la vidéo.';
      else if (!lienVideoValide(u)) probleme = 'Le lien de la vidéo doit être une adresse complète qui commence par https://';
      else if (!ids.length) probleme = 'Choisissez au moins un joueur.';
      else if (ids.some(function (id, i) { return ids.indexOf(id) !== i; })) probleme = 'Un même joueur est choisi deux fois.';
      if (probleme) { err.textContent = probleme; err.hidden = false; err.scrollIntoView({ block: 'center' }); return; }
      var b = e.target.querySelector('[type=submit]'); b.disabled = true;
      try {
        // La séance est créée en coulisse : elle sert seulement à regrouper la vidéo et ses joueurs.
        var cree = await D.creerSeance({
          centre_id: E.centre.id, type: 'classement', captation: 'telephone', terrain: null, debut: new Date().toISOString(),
          duree_min: 90, statut: 'a_saisir', instructeur_id: E.user.id, envoyer_resultats: true, notes: null, video_url: u
        }, lignes.map(function (l, i) { return { position: 'ABCD'[i], joueur_id: l.joueur_id, chandail: l.chandail.trim() }; }));
        if (q.demande) { try { await D.majReservation(q.demande, { statut: 'confirmee', seance_id: cree.id }); } catch (ex) { /* l'évaluation existe ; la demande restera visible */ } }
        location.hash = '#/seances/' + cree.id + '/joueur/' + lignes[0].joueur_id;
      } catch (ex) { err.textContent = messageErreur(ex); err.hidden = false; b.disabled = false; }
    }
    ACT.ajouterLigne = function () { lire(); if (ev.lignes.length < 4) ev.lignes.push({ joueur_id: '', chandail: '' }); dessiner(); var x = document.querySelector('[data-ligne="' + (ev.lignes.length - 1) + '"]'); if (x) x.focus(); };
    ACT.retirerLigne = function (bt) { lire(); ev.lignes.splice(Number(bt.getAttribute('data-i')), 1); dessiner(); };
    dessiner();
  }

  function champsJoueur(j) {
    j = j || {};
    return '<div class="champs"><label class="champ">Prénom<input name="prenom" required value="' + esc(j.prenom) + '"></label>' +
      '<label class="champ">Nom<input name="nom" value="' + esc(j.nom) + '"></label></div>' +
      '<label class="champ">Courriel<input type="email" name="courriel" value="' + esc(j.courriel) + '" autocomplete="off"><span class="aide">Sert à relier la fiche au compte du joueur dans l’app.</span></label>' ;
  }
  function nouveauJoueur(ensuite) {
    fenetre('Nouveau joueur', champsJoueur(), '<button class="btn btn-p" type="submit">Ajouter</button>', async function (f) {
      if (!f.prenom.value.trim()) throw new Error('Le prénom est obligatoire.');
      var j = await D.creerJoueur({ centre_id: E.centre.id, prenom: f.prenom.value.trim(), nom: f.nom.value.trim(), courriel: f.courriel.value.trim() || null });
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
    else if (et === 'a_saisir') actions = '<button class="btn btn-d" type="button" data-act="statut" data-v="annulee">Archiver</button>';
    else if (et === 'annulee') actions = '<button class="btn btn-s" type="button" data-act="statut" data-v="a_saisir">Rétablir</button>';

    main.innerHTML = '<div class="page"><div class="entete"><div><a class="retour" href="#/seances">← Évaluations</a><h1>Vidéo du ' + esc(fmtQuand(s.debut).toLowerCase()) + '</h1>' +
      '<div class="sous">' + pastilleEtat(s) + ' · Instructeur : ' + esc(nomMembre(s.instructeur_id)) + '</div></div>' +
      '<div class="barre-actions">' + actions + '</div></div>' +
      (s.notes ? '<div class="carte" style="font-size:14px"><strong>Notes :</strong> ' + esc(s.notes) + '</div>' : '') +
      (et === 'annulee' ? '' : s.video_url
        ? '<section class="carte"><div class="titre-carte"><h2>Vidéo</h2><div class="barre-actions"><a class="btn btn-s" href="' + esc(s.video_url) + '" target="_blank" rel="noopener">Ouvrir à part</a><button class="btn btn-s" type="button" data-act="video">Modifier le lien</button></div></div>' + lecteurVideo(s.video_url) + '</section>'
        : '<section class="carte video-vide"><div><h2 style="margin:0 0 4px">Vidéo</h2><div class="aide">' + (et === 'a_venir' ? 'Après la partie, collez ici le lien de la vidéo.' : 'Aucun lien. ' + AIDE_VIDEO) + '</div></div><button class="btn ' + (et === 'a_venir' ? 'btn-s' : 'btn-p') + '" type="button" data-act="video">Ajouter le lien vidéo</button></section>') +
      (!s.envoyer_resultats ? '<div class="avis">Les résultats de cette séance ne sont pas envoyés aux joueurs : ils restent visibles dans la console seulement.</div>' : '') +
      '<section class="carte"><h2>Joueurs</h2><div class="places">' + 'ABCD'.split('').map(function (p) {
        var pl = places[p]; if (!pl) return '';
        var j = J[pl.joueur_id], e = evals[pl.joueur_id];
        var etatEval = !e ? '<span class="pastille p-na">Pas encore saisie</span>'
          : e.statut === 'publiee' ? '<span class="pastille p-ok">Publiée · ' + (e.cote ? (e.cote.cote === null ? '< 2.0' : fmtCote(e.cote.cote)) : '—') + '</span>'
          : '<span class="pastille p-suivi">Brouillon · ' + (e.cote ? (e.cote.cote === null ? '< 2.0' : fmtCote(e.cote.cote)) : '—') + '</span>';
        var peutSaisir = et !== 'annulee';
        return '<div class="place"><div class="place-tete"><span class="pos">' + p + '</span>' + POSITIONS[p] + (pl.chandail ? ' · chandail ' + esc(pl.chandail.toLowerCase()) : '') + '</div>' +
          '<div><a class="nomj" href="#/joueurs/' + esc(pl.joueur_id) + '" style="font-size:16px">' + esc(nomJ(j)) + '</a><span class="infoj">' + 'cote actuelle ' + (j && j.cote_actuelle !== null ? fmtCote(j.cote_actuelle) : 'aucune') + '</span></div>' +
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' + etatEval +
          (peutSaisir ? '<a class="btn ' + (e ? 'btn-s' : 'btn-p') + '" href="#/seances/' + esc(s.id) + '/joueur/' + esc(pl.joueur_id) + '">' + (e ? 'Ouvrir' : 'Saisir les critères') + '</a>' : '') + '</div></div>';
      }).join('') + '</div></section>' +
      (et === 'a_venir' ? '<div class="avis">Après la partie, saisissez les critères de chaque joueur à partir de la vidéo, puis publiez sa cote.</div>' : '') +
      '</div>';
    ACT.video = function () { demanderLienVideo(s, route); };
    ACT.statut = async function (b) {
      var v = b.getAttribute('data-v');
      if (v === 'annulee' && !confirm('Archiver cette vidéo ? Les évaluations déjà publiées restent sur la fiche des joueurs.')) return;
      try { await D.majSeance(s.id, { statut: v }); toast(v === 'annulee' ? 'Vidéo archivée.' : 'Vidéo rétablie.'); route(); }
      catch (e) { toast(messageErreur(e)); }
    };
  }

  /* ---------- saisie des critères d'une évaluation ---------- */
  async function pageSaisie(main, sid, jid) {
    var r = await Promise.all([D.seance(sid), D.joueur(jid), D.evaluation(sid, jid), D.joueurs(E.centre.id)]);
    var s = r[0], j = r[1], ev = r[2], G = E.grille, JJ = parId(r[3]);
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

    var maPlace = (s.places || []).filter(function (x) { return x.joueur_id === jid; })[0];
    var repere = maPlace && maPlace.chandail ? ' · Repère : ' + esc(maPlace.chandail) : '';
    var autres = (s.places || []).slice().sort(function (a, b) { return a.position < b.position ? -1 : 1; });
    var navJoueurs = autres.length > 1 ? '<nav class="onglets" aria-label="Joueurs de cette vidéo">' + autres.map(function (p) {
      var x = JJ[p.joueur_id], e = (s.evals || []).filter(function (v) { return v.joueur_id === p.joueur_id; })[0];
      return '<a href="#/seances/' + esc(s.id) + '/joueur/' + esc(p.joueur_id) + '"' + (p.joueur_id === jid ? ' aria-current="page"' : '') + '>' + esc(x ? x.prenom : '?') + (e && e.statut === 'publiee' ? ' ✓' : '') + '</a>';
    }).join('') + '</nav>' : '';
    main.innerHTML = '<div class="page">' +
      '<div class="entete"><div><a class="retour" href="#/seances/' + esc(s.id) + '">← Vidéo du ' + esc(fmtQuand(s.debut).toLowerCase()) + '</a><h1>' + esc(nomJ(j)) + '</h1>' +
      '<div class="sous"><span id="statut-eval"></span>' + repere + '</div></div></div>' + navJoueurs +
      '<div class="saisie"><div style="display:flex;flex-direction:column;gap:16px;min-width:0">' +
        (s.video_url
          ? carteVideoSaisie()
          : '<section class="carte video-vide"><div><h2 style="margin:0 0 4px">Vidéo</h2><div class="aide">Aucun lien vidéo.</div></div><button class="btn btn-s" type="button" data-act="video">Ajouter le lien vidéo</button></section>') +
        '<section class="carte"><h2>Points et quiz</h2><div class="champs">' +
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
    function carteVideoSaisie() {
      return '<section class="carte carte-video" id="carte-video"><div class="titre-carte"><h2>Vidéo</h2><div class="barre-actions"><button class="btn btn-s" type="button" data-act="fixer" aria-pressed="false">Garder à l’écran</button><a class="btn btn-s" href="' + esc(s.video_url) + '" target="_blank" rel="noopener">Ouvrir à part</a></div></div>' + lecteurVideo(s.video_url) + '</section>';
    }
    // Ajouter le lien sans recharger la page : la saisie en cours est conservée.
    ACT.video = function (b) {
      demanderLienVideo(s, function () { var c = b.closest('section'); if (c && s.video_url) c.outerHTML = carteVideoSaisie(); });
    };
    ACT.fixer = function (b) {
      var c = document.getElementById('carte-video'); if (!c) return;
      var oui = c.classList.toggle('fixe');
      b.setAttribute('aria-pressed', oui ? 'true' : 'false');
      b.textContent = oui ? 'Détacher' : 'Garder à l’écran';
    };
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
    var filtre = { texte: '', etat: '' };
    main.innerHTML = '<div class="page"><div class="entete"><div><h1>Joueurs</h1><div class="sous">' + joueurs.length + ' joueurs inscrits au centre</div></div><button class="btn btn-p" type="button" data-act="nouveau">Nouveau joueur</button></div>' +
      '<div class="carte" style="display:flex;gap:12px;flex-wrap:wrap"><label class="champ" style="flex:2 1 240px"><span class="sr">Rechercher</span><input type="search" id="rech" placeholder="Rechercher un nom ou un courriel"></label>' +
      '<label class="champ" style="flex:1 1 200px"><span class="sr">Filtrer</span><select id="fetat"><option value="">Tous les joueurs</option><option value="evalue">Évalués</option><option value="non">Pas encore évalués</option></select></label></div>' +
      '<section class="carte" id="liste-joueurs"></section></div>';
    function dessiner() {
      var t = filtre.texte.toLowerCase();
      var liste = joueurs.filter(function (j) {
        if (t && (nomJ(j) + ' ' + (j.courriel || '')).toLowerCase().indexOf(t) < 0) return false;
        if (filtre.etat === 'evalue') return j.cote_actuelle !== null;
        if (filtre.etat === 'non') return j.cote_actuelle === null;
        return true;
      });
      document.getElementById('liste-joueurs').innerHTML = liste.length ? '<div class="table-defile"><table class="t" style="min-width:520px"><thead><tr><th>Joueur</th><th>Cote</th><th>Confiance</th><th>Évalué le</th><th>App</th></tr></thead><tbody>' +
        liste.map(function (j) {
          return '<tr class="lien" tabindex="0" data-href="#/joueurs/' + esc(j.id) + '"><td class="fort"><a href="#/joueurs/' + esc(j.id) + '" style="color:inherit">' + esc(nomJ(j)) + '</a></td>' +
            '<td class="cote" style="font-size:17px">' + fmtCote(j.cote_actuelle) + '</td><td style="color:var(--encre-2)">' + (j.confiance_actuelle ? CONF_COURT[j.confiance_actuelle] : '—') + '</td>' +
            '<td style="color:var(--encre-2)">' + fmtJour(j.cote_le) + '</td><td>' + (j.user_id ? '<span class="pastille p-ok">Relié</span>' : '<span class="pastille p-na">Non</span>') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="vide">Aucun joueur ne correspond.</div>';
    }
    document.getElementById('rech').addEventListener('input', function (e) { filtre.texte = e.target.value; dessiner(); });
    document.getElementById('fetat').addEventListener('change', function (e) { filtre.etat = e.target.value; dessiner(); });
    ACT.nouveau = function () { nouveauJoueur(function (j) { location.hash = '#/joueurs/' + j.id; }); };
    dessiner();
  }

  async function pageJoueur(main, jid) {
    var r = await Promise.all([D.joueur(jid), D.evaluationsJoueur(jid)]);
    var j = r[0], evals = r[1];
    var publiees = evals.filter(function (e) { return e.statut === 'publiee'; });
    var derniere = evals[0] || null, dernPub = publiees[0] || null, precPub = publiees[1] || null;
    var delta = dernPub && precPub && dernPub.cote && precPub.cote && dernPub.cote.cote !== null && precPub.cote.cote !== null ? dernPub.cote.cote - precPub.cote.cote : null;

    var blocCriteres = '<div class="vide">Aucune évaluation pour l’instant.</div>', titreCriteres = '', blocProchain = '<div class="vide" style="padding:6px 0 0">Après une première évaluation.</div>';
    if (derniere && derniere.cote) {
      var d = derniere.cote.detail;
      var cible = d.niveaux.filter(function (n) { return !n.atteint; })[0];
      titreCriteres = (d.cote === null ? 'Aucun niveau atteint' : 'Niveau ' + fmtCote(d.cote) + ' atteint') +
        (cible ? ' · vers ' + fmtCote(cible.code) + ' : ' + d.criteres.filter(function (c) { return Number(c.niveau) === Number(cible.code) && c.statut === 'atteint'; }).length + ' sur ' + d.criteres.filter(function (c) { return Number(c.niveau) === Number(cible.code); }).length : '');
      if (!cible) blocProchain = '<div style="font-weight:700;font-size:17px;margin-top:6px">Grille complétée</div><div class="aide" style="margin-top:6px;font-size:13px">Tous les niveaux jusqu’à 3.5 sont atteints.</div>';
      else {
        var csCible = d.criteres.filter(function (c) { return Number(c.niveau) === Number(cible.code); });
        var manques = csCible.filter(function (c) { return c.statut === 'manque'; });
        blocProchain = '<div style="font-weight:700;font-size:17px;margin-top:6px">Vers ' + fmtCote(cible.code) + ' · ' + csCible.filter(function (c) { return c.statut === 'atteint'; }).length + ' critères sur ' + csCible.length + '</div>' +
          (manques.length ? '<ul class="manques" style="margin-top:8px">' + manques.slice(0, 4).map(function (c) { return '<li>' + esc(c.nom) + ' : ' + fmtVal(c.valeur, c.unite) + ' (visé ' + esc(fmtSeuil(c.sens, c.seuil, c.unite)) + ')</li>'; }).join('') + '</ul>' : '<div class="aide" style="margin-top:6px;font-size:13px">Aucun critère manqué ; certains restent à observer.</div>');
      }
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
    var note = dernPub && dernPub.note_instructeur ? dernPub.note_instructeur : (derniere && derniere.note_instructeur ? derniere.note_instructeur : null);

    main.innerHTML = '<div class="page">' +
      '<div class="entete"><div><a class="retour" href="#/joueurs">← Joueurs</a><h1>' + esc(nomJ(j)) + '</h1><div class="sous">' + (j.courriel ? esc(j.courriel) + ' · ' : '') + publiees.length + ' évaluation' + (publiees.length > 1 ? 's' : '') + ' publiée' + (publiees.length > 1 ? 's' : '') + ' · ' + (j.user_id ? 'compte relié à l’app' : 'pas encore de compte dans l’app') + '</div></div>' +
      '<div class="barre-actions"><button class="btn btn-s" type="button" data-act="modifier">Modifier</button><a class="btn btn-p" href="#/evaluer?joueur=' + esc(j.id) + '">Évaluer une vidéo</a></div></div>' +
      '<div class="rangee">' +
        '<section class="carte c1"><div class="sous" style="margin:0">Cote ' + (dernPub ? 'publiée · ' + fmtJour(dernPub.publiee_le) : '') + '</div>' +
          '<div class="grande-cote" style="margin-top:6px"><span class="n">' + (dernPub && dernPub.cote ? (dernPub.cote.cote === null ? '< 2.0' : fmtCote(dernPub.cote.cote)) : '—') + '</span>' +
          (delta !== null ? '<span class="pastille ' + (delta > 0 ? 'p-ok' : delta < 0 ? 'p-ko' : 'p-na') + '">' + (delta > 0 ? '+' : '') + fmtNb(delta).replace(',', '.') + ' depuis ' + fmtJour(precPub.publiee_le) + '</span>' : '') + '</div>' +
          '<div class="aide" style="margin-top:8px;font-size:13px">' + (dernPub && dernPub.cote ? CONF[dernPub.cote.confiance] + ' · ' + dernPub.points_analyses + ' points analysés' : 'Pas encore de cote publiée.') + '</div></section>' +
        '<section class="carte c1"><div class="sous" style="margin:0">Prochain niveau</div>' + blocProchain + '</section>' +
      '</div>' +
      '<div class="rangee">' +
        '<section class="carte c3"><h2>Critères de la grille</h2>' + (titreCriteres ? '<div class="sous" style="margin:-6px 0 6px">' + esc(titreCriteres) + '</div>' : '') + blocCriteres + '</section>' +
        '<div class="c2" style="display:flex;flex-direction:column;gap:16px">' +
          '<section class="carte"><h2>Note de l’instructeur</h2>' + (note ? '<p style="margin:0;font-size:14px;white-space:pre-line">' + esc(note) + '</p>' : '<div class="vide">Aucune note.</div>') + '</section>' +
          '<section class="carte"><h2>Évaluations</h2>' + (evals.length ? evals.map(function (e) {
            return '<a class="liste-lien" href="#/seances/' + esc(e.seance_id) + '/joueur/' + esc(j.id) + '"><span><span class="nomj">' + 'Vidéo du ' + (e.seance ? fmtJour(e.seance.debut) : '—') + '</span><span class="infoj">' + (e.statut === 'publiee' ? 'Publiée' : 'Brouillon') + (e.cote ? ' · ' + CONF_COURT[e.cote.confiance] : '') + ' · ' + e.points_analyses + ' points</span></span><span class="cote">' + (e.cote ? (e.cote.cote === null ? '< 2.0' : fmtCote(e.cote.cote)) : '—') + '</span></a>';
          }).join('') : '<div class="vide">Aucune.</div>') + '</section>' +
        '</div></div></div>';

    ACT.modifier = function () {
      fenetre('Modifier le joueur', champsJoueur(j), '<button class="btn btn-p" type="submit">Enregistrer</button>', async function (f) {
        if (!f.prenom.value.trim()) throw new Error('Le prénom est obligatoire.');
        await D.majJoueur(j.id, { prenom: f.prenom.value.trim(), nom: f.nom.value.trim(), courriel: f.courriel.value.trim() || null });
        toast('Fiche mise à jour.'); route();
      });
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
