/* NiveauPB · calcul de la cote (copie de npb_calculer_cote, bloc SQL 10).
   Sert à l'aperçu en direct dans la console ; la cote enregistrée vient toujours du serveur.
   Syntaxe ES2018 (pas de ?. ni ??) pour les vieux iOS. */
(function (racine) {
  'use strict';
  var MIN_OCCASIONS = 5, SEUIL_NIVEAU = 80;
  var POIDS = { mesure: 0.7, strategie: 0.2, quiz: 0.1 };

  function arrondi1(x) { return Math.round(x * 10) / 10; }

  function confiance(points) {
    if (points < 50) return 'faible';
    if (points <= 150) return 'moyenne';
    return 'elevee';
  }

  // grille = { niveaux:[{code,nom,seuil_quiz}], mesures:[{code,couche,type,unite}], criteres:[{code,niveau,mesure_code,nom,sens,seuil,ordre,actif}] }
  // evaluation = { points_analyses, quiz_score }
  // observations = { mesure_code: { occasions, nombre, valeur } }
  function calculer(grille, evaluation, observations) {
    var mesures = {};
    grille.mesures.forEach(function (m) { mesures[m.code] = m; });
    var niveaux = grille.niveaux.slice().sort(function (a, b) { return Number(a.code) - Number(b.code); });
    var quiz = evaluation.quiz_score === null || evaluation.quiz_score === undefined || evaluation.quiz_score === '' ? null : Number(evaluation.quiz_score);
    var points = Number(evaluation.points_analyses) || 0;
    var sortieCriteres = [], sortieNiveaux = [], prec = true, cote = null;

    niveaux.forEach(function (n) {
      var mObs = 0, mOk = 0, sObs = 0, sOk = 0;
      var liste = grille.criteres.filter(function (c) { return Number(c.niveau) === Number(n.code) && c.actif !== false; })
        .sort(function (a, b) { return (a.ordre - b.ordre) || (a.code < b.code ? -1 : 1); });
      liste.forEach(function (c) {
        var m = mesures[c.mesure_code] || {};
        var o = observations[c.mesure_code] || {};
        var occ = Number(o.occasions) || 0, val = null, statut;
        if (m.type === 'pct') {
          if (occ > 0 && o.nombre !== null && o.nombre !== undefined && o.nombre !== '') val = Math.round(1000 * Number(o.nombre) / occ) / 10;
        } else if (o.valeur !== null && o.valeur !== undefined && o.valeur !== '') {
          val = Number(o.valeur);
        }
        var seuil = Number(c.seuil);
        if (occ < MIN_OCCASIONS || val === null || isNaN(val)) statut = 'non_observe';
        else if ((c.sens === 'min' && val >= seuil) || (c.sens === 'max' && val <= seuil)) statut = 'atteint';
        else statut = 'manque';
        if (statut !== 'non_observe') {
          if (m.couche === 'strategie') { sObs++; if (statut === 'atteint') sOk++; }
          else { mObs++; if (statut === 'atteint') mOk++; }
        }
        sortieCriteres.push({ code: c.code, niveau: Number(n.code), nom: c.nom, couche: m.couche || 'mesure',
          sens: c.sens, seuil: seuil, unite: m.unite, occasions: occ, valeur: val, statut: statut });
      });
      var q = quiz === null ? null : quiz >= Number(n.seuil_quiz);
      var w = 0, tot = 0;
      if (mObs > 0) { w += POIDS.mesure; tot += POIDS.mesure * mOk / mObs; }
      if (sObs > 0) { w += POIDS.strategie; tot += POIDS.strategie * sOk / sObs; }
      if (q !== null) { w += POIDS.quiz; tot += q ? POIDS.quiz : 0; }
      var brut = mObs > 0 ? 100 * tot / w : null;
      var score = brut === null ? null : arrondi1(brut);
      // Tolérance : 0,7 × 4 / 5 / 0,7 donne 79,999… en virgule flottante.
      var atteint = prec && mObs > 0 && brut >= SEUIL_NIVEAU - 1e-9;
      if (atteint) cote = Number(n.code);
      prec = atteint;
      sortieNiveaux.push({ code: Number(n.code), nom: n.nom, score: score, atteint: atteint,
        mesures_observees: mObs, mesures_atteintes: mOk, strategie_observee: sObs, strategie_atteinte: sOk, quiz: q });
    });

    return { cote: cote, confiance: confiance(points), points_analyses: points, quiz_score: quiz,
      niveaux: sortieNiveaux, criteres: sortieCriteres };
  }

  var api = { calculer: calculer, confiance: confiance, MIN_OCCASIONS: MIN_OCCASIONS, SEUIL_NIVEAU: SEUIL_NIVEAU, POIDS: POIDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else racine.NPBCote = api;
})(this);
