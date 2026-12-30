// Règles de la file des matchs et de l'appel automatique, COPIÉES TELLES QUELLES de index.html
// (script de copie : mêmes fonctions, mêmes noms). Ne pas modifier ici sans modifier l'app.
// deno-lint-ignore-file
export function makeEngine(TOURNS, TDIVS, TTEAMS, TMATCHES) {
var TPERSON_LABEL = {};
function tournById(id){ return (TOURNS || []).find(function(t){ return t.id === id; }) || null; }
function tournDivs(tid){ return (TDIVS || []).filter(function(d){ return d.tournament_id === tid; }); }
function tournWhyPlayer(w){ return w; }
function tournSettings(t){
  const s = (t && t.settings) || {};
  return { rest: 0, checkin: s.checkin !== false, auto: s.auto === true, lend: s.lend !== false, roundsInOrder: s.rounds_in_order !== false, koInOrder: s.ko_in_order !== false, playerScores: s.player_scores === true, prepNotify: s.prep_notify !== false, open: Array.isArray(s.open_courts) ? s.open_courts : [], finals: Array.isArray(s.final_courts) ? s.final_courts : [] };
}
function tournCourts(t){ return (Array.isArray(t.courts) ? t.courts : []).filter(Boolean); }
function tournMatches(divId, phase){ return (TMATCHES || []).filter(function(m){ return m.division_id === divId && (!phase || m.phase === phase); }); }
function tournTeamById(id){ return (TTEAMS || []).find(function(x){ return x.id === id; }) || null; }
function tournMembers(id){ const x = id ? tournTeamById(id) : null; return x && Array.isArray(x.members) && x.members.length ? x.members : (id ? [id] : []); }
function tournPersonKeys(teamId){
  const x = teamId ? tournTeamById(teamId) : null; if(!x) return [];
  const out = [];
  const add = function(pr, em, nm){ const ks = []; if(pr) ks.push('pp:' + pr); if(em) ks.push('pp:' + String(em).toLowerCase()); ks.forEach(function(k){ out.push(k); if(nm) TPERSON_LABEL[k] = nm; }); };
  add(x.p1_profile, x.p1_email, x.p1_name);
  if(x.p2_name || x.p2_email || x.p2_profile) add(x.p2_profile, x.p2_email, x.p2_name);
  return out;
}
function tournMP(m){
  const teams = tournMembers(m.team_a).concat(tournMembers(m.team_b)), out = teams.slice();
  teams.forEach(function(id){ tournPersonKeys(id).forEach(function(k){ if(out.indexOf(k) === -1) out.push(k); }); });
  return out;
}
// Tournoi sur plusieurs jours : seulement les catégories du jour (heure du Québec), plus celles d'un jour passé non terminées.
function tournLiveDays(t){
  const seen = {}, out = [];
  tournDivs(t.id).forEach(function(d){ const k = d.period ? String(d.period).slice(0, 10) : ''; if(/^\d{4}-\d{2}-\d{2}$/.test(k) && !seen[k]){ seen[k] = 1; out.push(k); } });
  return out.sort();
}
function tournLocalToday(){ return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
function tournToday(t){ const days = tournLiveDays(t), td = tournLocalToday(); return days.length > 1 && days.indexOf(td) !== -1 ? td : null; }
function tournDivToday(t, d){
  const td = tournToday(t); if(!td || !d || !d.period) return true;
  const k = String(d.period).slice(0, 10);
  return k === td || (k < td && (d.stage || '') !== 'done');
}
function tournLiveMatches(t){
  const live = {}; tournDivs(t.id).forEach(function(d){ if((d.stage || 'setup') !== 'setup' && tournDivToday(t, d)) live[d.id] = 1; });
  return (TMATCHES || []).filter(function(m){ return m.tournament_id === t.id && live[m.division_id] && m.team_a && m.team_b; });
}
function tournTeamState(t){
  const st = {};
  tournLiveMatches(t).forEach(function(m){
    tournMP(m).forEach(function(id){
      const s = st[id] = st[id] || { busy: null, lastEnd: 0, played: 0 };
      if(m.status === 'playing') s.busy = m;
      if(m.status === 'done'){ s.played++; const e = m.ended_at ? Date.parse(m.ended_at) : 0; if(e > s.lastEnd) s.lastEnd = e; }
    });
  });
  return st;
}
function tournKoRounds(divId){ return tournMatches(divId, 'ko').reduce(function(mx, m){ return Math.max(mx, m.round); }, 0); }
// Phase d'un match pour l'appel automatique : poules, élimination (croisé, quarts, consolante, classement), demi-finales, finales (or, bronze).
function tournAutoPhase(m){
  const p = m && m.phase;
  // Match de médaille (dont la 3e place du classement complet) : phase « Finales ».
  if(p === 'bronze' || p === 'gf' || tournIsMedal(m)) return 'final';
  if(p === 'ko'){ const left = tournKoRounds(m.division_id) - m.round; return left <= 0 ? 'final' : left === 1 ? 'semi' : 'ko'; }
  if(p === 'barrage' || p === 'cons' || p === 'place' || p === 'wb' || p === 'lb') return 'ko';
  return 'pool';
}
// Appel automatique permis pour ce match ? Sans choix enregistré : toutes les phases.
function tournLaunched(divId){
  const d = (TDIVS || []).find(function(x){ return x.id === divId; });
  // Seul le bouton « Lancer » démarre l'appel automatique (un appel manuel avant ne le démarre pas).
  return !d || !!d.launched_at || (d.stage || '') === 'done';
}
function tournAutoOk(t, m){
  if(!tournLaunched(m.division_id)) return false;
  const s = (t && t.settings) || {}, ph = Array.isArray(s.auto_phases) ? s.auto_phases : null;
  return !ph || ph.indexOf(tournAutoPhase(m)) !== -1;
}
function tournIsFinal(m){ return m.phase === 'gf' || (m.phase === 'ko' && m.round === tournKoRounds(m.division_id)); }
function tournIsMedal(m){ return !!m && (tournIsFinal(m) || m.phase === 'bronze' || (m.phase === 'place' && !!m.src && m.src.lo === 3 && m.src.n === 2)); }
// Terrains permis pour un match de médaille : terrain choisi pour la finale (or) ou pour le bronze,
// (celui de la catégorie d'abord, puis celui du tournoi), sinon les terrains de championnat (ancien réglage), sinon aucun limite ([]).
function tournMedalCourts(m){
  const t = tournById(m.tournament_id), s = (t && t.settings) || {}, all = t ? tournCourts(t) : [];
  const gold = tournIsFinal(m), d = (TDIVS || []).find(function(x){ return x.id === m.division_id; }) || {};
  const pick = gold ? (all.indexOf(d.gold_court) !== -1 ? d.gold_court : s.gold_court) : (all.indexOf(d.bronze_court) !== -1 ? d.bronze_court : s.bronze_court);
  if(pick && all.indexOf(pick) !== -1) return [pick];
  return tournSettings(t).finals;
}
function tournIsFinalCourt(m, court){ return tournMedalCourts(m).indexOf(court) !== -1; }
function tournDivCourts(d){
  if(!d || !Array.isArray(d.courts) || !d.courts.length) return [];
  const t = tournById(d.tournament_id), all = tournCourts(t || {});
  return d.courts.filter(function(c){ return all.indexOf(c) !== -1; });
}
function tournPoolCourtOpts(d){
  if(!d) return [];
  const t = tournById(d.tournament_id), all = tournCourts(t || {});
  const own = Array.isArray(d.courts) ? d.courts.filter(function(c){ return all.indexOf(c) !== -1; }) : [];
  return own.length ? own : all;
}
function tournPoolCourtList(d, lb){
  if(!d || !lb || !d.pool_courts || typeof d.pool_courts !== 'object') return [];
  const raw = d.pool_courts[lb];
  if(!Array.isArray(raw)) return [];
  const opts = tournPoolCourtOpts(d);
  return raw.filter(function(c){ return opts.indexOf(c) !== -1; });
}
function tournPoolCourtsOf(d, m){ return m && m.phase === 'pool' && m.pool ? tournPoolCourtList(d, m.pool) : []; }
function tournPoolOwners(d, court, exceptLb){
  if(!d || !d.pool_courts || typeof d.pool_courts !== 'object') return [];
  return Object.keys(d.pool_courts).filter(function(lb){ return lb !== exceptLb && tournPoolCourtList(d, lb).indexOf(court) !== -1; });
}
function tournPoolBusy(divId, lb){
  return (TMATCHES || []).some(function(m){ return m.division_id === divId && m.phase === 'pool' && m.pool === lb && (m.status === 'pending' || m.status === 'playing'); });
}
function tournCourtClaimed(tid, court, exceptDiv){
  return tournDivs(tid).some(function(d){
    if(d.id === exceptDiv || tournDivCourts(d).indexOf(court) === -1) return false;
    return (TMATCHES || []).some(function(m){ return m.division_id === d.id && (m.status === 'pending' || m.status === 'playing') && (m.phase === 'pool' || m.team_a || m.team_b || m.src); });
  });
}
function tournCourtOwn(m, court){
  const d = (TDIVS || []).find(function(x){ return x.id === m.division_id; });
  const pl = tournPoolCourtsOf(d, m);
  if(pl.length) return pl.indexOf(court) !== -1;
  return !!(d && tournDivCourts(d).indexOf(court) !== -1);
}
function tournCourtOk(m, court){
  // Finales et matchs pour le bronze : seulement sur les terrains de championnat, s'il y en a.
  const fin = tournIsMedal(m) ? tournMedalCourts(m) : [];
  if(fin.length) return fin.indexOf(court) !== -1;
  const d = (TDIVS || []).find(function(x){ return x.id === m.division_id; });
  const t = tournById(m.tournament_id), cfg = tournSettings(t);
  // Poule avec ses propres terrains : ses terrains d'abord ; le terrain d'une autre poule seulement si cette
  // poule a fini (prêt activé). Un terrain de la catégorie qu'aucune poule ne s'est réservé reste commun.
  const pl = tournPoolCourtsOf(d, m);
  if(pl.length){
    if(pl.indexOf(court) !== -1) return true;
    const sib = tournPoolOwners(d, court, m.pool);
    if(sib.length) return cfg.lend && !sib.some(function(lb){ return tournPoolBusy(d.id, lb); });
  }
  const list = d ? tournDivCourts(d) : null;
  if(!list || !list.length || list.indexOf(court) !== -1) return true;
  if(cfg.open.indexOf(court) !== -1) return true;
  // Prêté : le terrain est réservé à au moins une autre catégorie, et aucune n'a encore de match à jouer.
  // Un terrain que personne ne s'est réservé ne compte pas comme prêté (« Terrain P3B seulement » reste vrai).
  const owned = tournDivs(m.tournament_id).some(function(o){ return o.id !== m.division_id && tournDivCourts(o).indexOf(court) !== -1; });
  return cfg.lend && owned && !tournCourtClaimed(m.tournament_id, court, m.division_id);
}
function tournQueue(t){
  const now = Date.now(), cfg = tournSettings(t), st = tournTeamState(t);
  const pend = tournLiveMatches(t).filter(function(m){ return m.status === 'pending'; });
  // Rondes dans l'ordre : une ronde de poule (par poule) ou de tableau (par catégorie) n'est appelée
  // qu'une fois toute la ronde précédente terminée.
  // Tableau : les matchs pour le titre et ceux de classement d'une même ronde avancent ensemble (aucun quart tant
  // qu'un huitième se joue). Réglages séparés : rondes de poule, rondes du tableau.
  const roundKey = function(m){
    if(m.phase === 'pool') return cfg.roundsInOrder ? m.division_id + '|p|' + (m.pool || '') : null;
    if(m.phase === 'ko' || m.phase === 'place') return cfg.koInOrder ? m.division_id + '|br' : null;
    return null;
  };
  const openRound = {};
  (TMATCHES || []).forEach(function(m){
    if(m.tournament_id !== t.id || m.status === 'done' || m.status === 'bye' || typeof m.round !== 'number') return;
    const k = roundKey(m); if(!k) return;
    if(openRound[k] === undefined || m.round < openRound[k]) openRound[k] = m.round;
  });
  pend.forEach(function(m){
    const mp = tournMP(m);
    // Prêt depuis : le plus tard entre la création du match et la fin du dernier match de ses joueurs.
    // Un match qui attend depuis plus longtemps passe d'abord ; un tableau créé à l'instant prend sa place à la suite.
    const born = m.created_at ? (Date.parse(m.created_at) || 0) : 0;
    m._key = mp.reduce(function(mx, id){ return Math.max(mx, (st[id] || {}).lastEnd || 0); }, born);
    // Matchs déjà joués par ses équipes (ou joueurs), en moyenne : celles qui ont le moins joué embarquent d'abord.
    const mpT = mp.filter(function(id){ return id.indexOf('pp:') !== 0; });
    m._played = mpT.length ? mpT.reduce(function(sum, id){ return sum + ((st[id] || {}).played || 0); }, 0) / mpT.length : 0;
    let why = '';
    mp.forEach(function(id){
      if(why) return;
      const s = st[id] || {}, tm = tournTeamById(id), person = id.indexOf('pp:') === 0;
      if(s.busy && person){ if(s.busy.id !== m.id) why = (TPERSON_LABEL[id] || 'Un joueur') + ' joue en ' + tournDivName(s.busy.division_id) + ' sur ' + (s.busy.court || 'un terrain'); }
      else if(s.busy) why = tournTeamName(id) + ' joue sur ' + (s.busy.court || 'un terrain');
      else if(person) return;
      else if(tm && tm.status === 'withdrawn') why = tournTeamName(id) + ' : retirée du tournoi (entre le forfait)';
      else if(cfg.checkin && tm && !tm.checked_in) why = tournTeamName(id) + ' : pas arrivée';
      else if(s.lastEnd && now - s.lastEnd < cfg.rest * 60000) why = tournTeamName(id) + ' : repos encore ' + Math.ceil((cfg.rest * 60000 - (now - s.lastEnd)) / 60000) + ' min';
    });
    if(!why){
      const k = roundKey(m);
      if(k && typeof m.round === 'number' && openRound[k] !== undefined && m.round > openRound[k]){
        const kr = tournKoRounds(m.division_id);
        why = m.phase === 'pool' ? 'Ronde ' + m.round + ' : attend la fin de la ronde ' + openRound[k]
          : (m.phase === 'place' ? 'Classement' : tournRoundSingular(m.round, kr)) + ' : attend la fin de la ronde « ' + tournRoundSingular(openRound[k], kr).toLowerCase() + ' »';
      }
    }
    m._why = why;
  });
  // Ordre choisi par l'organisateur (flèches de la file) d'abord, puis l'ordre automatique.
  const pr = function(m){ return typeof m.prio === 'number' ? m.prio : Infinity; };
  pend.sort(function(x, y){ const a = pr(x), b = pr(y); if(a !== b) return a < b ? -1 : 1; return (x._played - y._played) || (x._key - y._key) || (x.seq - y.seq); });
  return pend;
}
function tournPlanCourts(freeCourts, list, used){
  const out = {};
  // Sans ordre choisi à la main : à tour de rôle entre les catégories, pour que chacune reçoive au moins un terrain.
  if(!list.some(function(m){ return typeof m.prio === 'number'; })){
    const by = {}, order = [];
    list.forEach(function(m){ if(!by[m.division_id]){ by[m.division_id] = []; order.push(m.division_id); } by[m.division_id].push(m); });
    const mixed = []; let more = true;
    for(let k = 0; more; k++){ more = false; order.forEach(function(dv){ if(by[dv][k]){ mixed.push(by[dv][k]); more = true; } }); }
    list = mixed;
  }
  const ok = function(x){ return tournMP(x).every(function(id){ return !used[id]; }); };
  const take = function(c, x){ out[c] = x; tournMP(x).forEach(function(id){ used[id] = 1; }); };
  // Terrains de championnat : les matchs pour une médaille d'abord.
  freeCourts.forEach(function(c){ if(!list.length || !tournIsFinalCourt(list[0], c)) return; const x = list.find(function(m){ return ok(m) && tournIsMedal(m); }); if(x) take(c, x); });
  freeCourts.forEach(function(c){ if(out[c]) return; const x = list.find(function(m){ return ok(m) && tournCourtOwn(m, c) && tournCourtOk(m, c); }); if(x) take(c, x); });
  freeCourts.forEach(function(c){ if(out[c]) return; const x = list.find(function(m){ return ok(m) && tournCourtOk(m, c) && Object.keys(out).every(function(k){ return out[k] !== m; }); }); if(x) take(c, x); });
  return out;
}
function tournQueuePos(t, q, m){
  const wave = Math.max(1, tournCourts(t).length || 1);
  const ready = q.filter(function(x){ return !x._why; });
  const i = ready.findIndex(function(x){ return x.id === m.id; });
  if(i === -1){ const me = q.find(function(x){ return x.id === m.id; }); return { rank: null, wave: wave, prep: false, why: me && me._why ? tournWhyPlayer(me._why) : '' }; }
  return { rank: i + 1, wave: wave, prep: i < wave, why: '' };
}
function tournTeamName(id){
  const x = (TTEAMS || []).find(function(y){ return y.id === id; });
  if(!x) return '—';
  // Prénom et nom : deux joueurs du même nom de famille restent distincts.
  const full = function(n){ return String(n || '?').trim().replace(/\s+/g, ' '); };
  if(!x.p2_name && !(Array.isArray(x.members) && x.members.length)) return full(x.p1_name);
  return full(x.p1_name) + ' / ' + full(x.p2_name);
}
function tournDivName(id){ const d = (TDIVS || []).find(function(x){ return x.id === id; }); return d ? d.name : ''; }
function tournRoundSingular(round, rounds){
  const left = rounds - round;
  return left === 0 ? 'Finale' : left === 1 ? 'Demi-finale' : left === 2 ? 'Quart de finale' : left === 3 ? 'Huitième de finale' : 'Ronde ' + round;
}
return { tournQueue: tournQueue, tournPlanCourts: tournPlanCourts, tournQueuePos: tournQueuePos, tournCourts: tournCourts, tournSettings: tournSettings, tournLiveMatches: tournLiveMatches, tournMP: tournMP, tournAutoOk: tournAutoOk };
}
