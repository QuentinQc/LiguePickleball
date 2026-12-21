// Edge Function Supabase : le tournoi avance tout seul, sans appareil ouvert.
// - Appel automatique (réglage du jour « auto ») : chaque terrain libre reçoit le prochain match prêt,
//   avec exactement les règles de l'app (engine.js est une copie des fonctions de index.html).
// - « Prépare-toi » : envoyé une fois aux matchs de la prochaine vague (réglage prep_notify).
// - Les appareils ouverts sont prévenus (diffusion « saved » sur le canal du tournoi).
// Tournois publiés seulement (inscriptions ouvertes ou fermées), jamais en brouillon.
// Appelée : par la base après chaque score (déclencheur), chaque minute pendant un tournoi (minuterie),
// et par l'app de l'équipe du tournoi. Corps : { tournament_id } ou { all: true }.
// Deux appels en même temps ne peuvent pas mettre deux matchs sur un terrain (index unique dans la base)
// ni appeler deux fois le même match (le match n'est pris que s'il est encore en attente).
// Accès : en-tête x-cron-key (clé reminder_cron_key du coffre) ou compte connecté.
// Secrets : VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (les mêmes que send-session-notification).

import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3';
import { makeEngine } from './engine.js';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@example.com', Deno.env.get('VAPID_PUBLIC_KEY')!, Deno.env.get('VAPID_PRIVATE_KEY')!);

const corsHeaders = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
function json(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }); }

// Abonnement à retirer (même règle que send-session-notification).
const KEY_CHANGED_AT = Date.parse('2026-12-04T14:46:00Z');
function staleSub(e: unknown, s: { created_at?: string }) {
  const err = (e || {}) as { statusCode?: number; body?: unknown; headers?: unknown };
  const c = err.statusCode;
  if (c === 410 || c === 404) return true;
  if (c !== 400 && c !== 401 && c !== 403) return false;
  const at = s && s.created_at ? Date.parse(s.created_at) : NaN;
  if (!(at < KEY_CHANGED_AT)) return false;
  return /mismatch|does not match|do(es)? not correspond/i.test(String(err.body || '') + ' ' + JSON.stringify(err.headers || {}));
}
// deno-lint-ignore no-explicit-any
async function deliver(supabase: any, ids: string[], title: string, body: string, url: string, tag?: string) {
  ids = [...new Set(ids.filter(Boolean))];
  if (!ids.length) return 0;
  const { error } = await supabase.from('notif_inbox').insert(ids.map((id) => ({ profile_id: id, title, body, url, kind: 'tournament' })));
  if (error) console.error('historique', error.message);
  const { data: subs } = await supabase.from('push_subscriptions').select('*').in('profile_id', ids);
  // Même tag pour tout le tournoi : la nouvelle notification remplace l'ancienne (elle sonne quand même).
  const payload = JSON.stringify(tag ? { title, body, url, tag, renotify: true } : { title, body, url });
  let sent = 0; const stale: string[] = [];
  await Promise.all((subs || []).map(async (s: { id: string; endpoint: string; p256dh: string; auth: string; created_at?: string }) => {
    try { await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: 'high' }); sent++; }
    catch (e) { if (staleSub(e, s)) stale.push(s.id); else console.error('Erreur envoi push', e); }
  }));
  if (stale.length) await supabase.from('push_subscriptions').delete().in('id', stale);
  return sent;
}
// deno-lint-ignore no-explicit-any
function teamLabel(x: any) { return x ? (x.p2_name ? `${x.p1_name || '?'} et ${x.p2_name}` : `${x.p1_name || '?'}`) : '?'; }
// Comptes d'un côté du match : l'équipe, ou les joueurs inscrits seuls d'une paire de ronde.
// deno-lint-ignore no-explicit-any
function sideProfiles(teams: any[], team: any): string[] {
  if (!team) return [];
  const ids = [team.p1_profile, team.p2_profile].filter(Boolean);
  if (Array.isArray(team.members)) team.members.forEach((id: string) => { const x = teams.find((y) => y.id === id); if (x && x.p1_profile) ids.push(x.p1_profile); });
  return [...new Set(ids)] as string[];
}
function quebecDate(d = new Date()) { return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' }).format(d); }

// deno-lint-ignore no-explicit-any
async function runTournament(supabase: any, t: any, scheduled: boolean) {
  const [{ data: divs }, { data: teams }, { data: matches }] = await Promise.all([
    supabase.from('tournament_divisions').select('*').eq('tournament_id', t.id),
    supabase.from('tournament_teams').select('id, tournament_id, division_id, status, p1_profile, p1_email, p1_name, p2_profile, p2_email, p2_name, members, checked_in').eq('tournament_id', t.id),
    supabase.from('tournament_matches').select('*').eq('tournament_id', t.id).order('seq', { ascending: true }),
  ]);
  const M = matches || [], D = divs || [], TT = teams || [];
  const E = makeEngine([t], D, TT, M);
  const cfg = E.tournSettings(t);
  const now = Date.now();
  const recent = M.some((m: { called_at?: string; ended_at?: string }) => [m.called_at, m.ended_at].some((x) => x && now - Date.parse(x) < 3 * 3600000));
  const qd = quebecDate();
  const inDays = !!t.event_date && qd >= t.event_date && qd <= (t.end_date || t.event_date);
  // La minuterie ne touche qu'aux tournois du jour (ou qui ont joué dans les 3 dernières heures).
  if (scheduled && !inDays && !recent) return { id: t.id, skipped: 'pas aujourd\'hui' };
  const url = '/?go=' + encodeURIComponent('tournoi:' + t.id);
  const divName = (id: string) => ((D.find((d: { id: string }) => d.id === id) || {}) as { name?: string }).name || t.name;
  let called = 0, prepared = 0, results = 0;
  const tag = 'tournoi-' + t.id;
  // 0. Résultat d'un match : victoire ou défaite, score, puis le prochain match de l'équipe (place dans la file).
  //    Une seule fois par match (result_notified_at). Pas pour un forfait d'équipe retirée.
  {
    const q0 = E.tournQueue(t);
    for (const m of M) {
      if (m.status !== 'done' || m.result_notified_at || !m.team_a || !m.team_b || !m.winner) continue;
      if (m.ended_at && now - Date.parse(m.ended_at) > 45 * 60000) continue;
      const tA = TT.find((x: { id: string }) => x.id === m.team_a), tB = TT.find((x: { id: string }) => x.id === m.team_b);
      if ((tA && tA.status === 'withdrawn') || (tB && tB.status === 'withdrawn')) continue;
      const { data: claimed } = await supabase.from('tournament_matches').update({ result_notified_at: new Date().toISOString() }).eq('id', m.id).is('result_notified_at', null).select('id');
      if (!claimed || !claimed.length) continue;
      m.result_notified_at = new Date().toISOString(); results++;
      for (const [mine, other, isA] of [[tA, tB, true], [tB, tA, false]]) {
        if (!mine) continue;
        const won = m.winner === mine.id;
        const g = Array.isArray(m.games) && m.games.length ? m.games : null;
        const sc = g ? g.map((x: number[]) => isA ? x[0] + '-' + x[1] : x[1] + '-' + x[0]).join(', ') : (isA ? m.score_a + '-' + m.score_b : m.score_b + '-' + m.score_a);
        // Prochain match de ce côté : le premier de la file où l'équipe (ou un de ses joueurs) joue.
        const keys = new Set([mine.id].concat(Array.isArray(mine.members) ? mine.members : []));
        const nx = q0.find((x: { id: string; team_a?: string; team_b?: string; status: string }) => x.status === 'pending' && x.team_a && x.team_b && E.tournMP(x).some((id: string) => keys.has(id)));
        let next = 'Pas d\'autre match prévu pour l\'instant : la suite s\'affiche dans Dinkeo.';
        if (nx) {
          // Côté de l'équipe dans ce match : l'équipe elle-même, ou une paire de ronde qui contient le joueur.
          const sideHas = (tid: string) => { if (keys.has(tid)) return true; const pr = TT.find((x: { id: string }) => x.id === tid); return !!(pr && Array.isArray(pr.members) && pr.members.some((id: string) => keys.has(id))); };
          const op = TT.find((x: { id: string }) => x.id === (sideHas(nx.team_a) ? nx.team_b : nx.team_a));
          const pos = E.tournQueuePos(t, q0, nx);
          next = 'Prochain match : contre ' + teamLabel(op) + (pos && pos.rank ? (pos.rank === 1 ? ', le prochain appelé.' : ' · ' + (pos.rank - 1) + ' match' + (pos.rank > 2 ? 's' : '') + ' avant toi.') : '.');
        }
        await deliver(supabase, sideProfiles(TT, mine), (won ? 'Victoire ' : 'Défaite ') + sc, `${divName(m.division_id)} · contre ${teamLabel(other)}. ${next}`, url, tag);
      }
    }
  }
  // 0b. Catégorie lancée par l'organisateur : « C'est parti » à ses joueurs, une seule fois (launch_notified_at).
  for (const d of D) {
    if (!d.launched_at || d.launch_notified_at || now - Date.parse(d.launched_at) > 2 * 3600000) continue;
    const { data: claimed } = await supabase.from('tournament_divisions').update({ launch_notified_at: new Date().toISOString() }).eq('id', d.id).is('launch_notified_at', null).select('id');
    if (!claimed || !claimed.length) continue;
    d.launch_notified_at = new Date().toISOString();
    const ids: string[] = [];
    TT.filter((x: { division_id: string; status: string }) => x.division_id === d.id && x.status === 'registered').forEach((x: unknown) => sideProfiles(TT, x).forEach((id: string) => { if (ids.indexOf(id) === -1) ids.push(id); }));
    if (ids.length) await deliver(supabase, ids, 'On commence bientôt : ' + (d.name || t.name), cfg.checkin ? 'Le tournoi est sur le point de commencer. Tiens-toi prêt et identifie-toi à la table si ce n\'est pas déjà fait.' : 'Le tournoi est sur le point de commencer. Tiens-toi prêt.', url, tag);
  }
  // 1. Appel automatique : comme tournAutoCall dans l'app.
  if (cfg.auto) {
    const busy: Record<string, number> = {};
    M.forEach((m: { status: string; court?: string }) => { if (m.status === 'playing' && m.court) busy[m.court] = 1; });
    const used: Record<string, number> = {};
    E.tournLiveMatches(t).forEach((m: { status: string }) => { if (m.status === 'playing') E.tournMP(m).forEach((id: string) => { used[id] = 1; }); });
    // Phases choisies seulement (réglage « Phases appelées automatiquement ») : les autres attendent l'appel manuel.
    const ready = E.tournQueue(t).filter((m: { _why?: string }) => !m._why && E.tournAutoOk(t, m));
    const courts: string[] = E.tournCourts(t);
    const plan = E.tournPlanCourts(courts.filter((c) => !busy[c]), ready.filter((x: { status: string }) => x.status === 'pending'), used);
    for (const c of courts) {
      if (busy[c]) continue;
      const sug = plan[c];
      if (!sug) continue;
      const at = new Date().toISOString();
      const r = await supabase.from('tournament_matches').update({ status: 'playing', court: c, called_at: at, started_at: at, updated_at: at }).eq('id', sug.id).eq('status', 'pending').select('id');
      if (r.error || !r.data || !r.data.length) continue; // pris ailleurs, ou terrain déjà occupé (index unique)
      Object.assign(sug, { status: 'playing', court: c, called_at: at, started_at: at });
      busy[c] = 1; called++;
      const tA = TT.find((x: { id: string }) => x.id === sug.team_a), tB = TT.find((x: { id: string }) => x.id === sug.team_b);
      const where = `terrain ${c}`;
      for (const [mine, other] of [[tA, tB], [tB, tA]]) {
        if (!mine) continue;
        await deliver(supabase, sideProfiles(TT, mine), 'Ton match est appelé : ' + where, `${divName(sug.division_id)} · contre ${teamLabel(other)}. Présente-toi au ${where}.`, url, tag);
      }
    }
  }
  // 2. « Prépare-toi » : comme tournPrepNotify dans l'app (pendant le tournoi seulement).
  // « Aujourd'hui » à l'heure du Québec (un tournoi du soir dépasse minuit en heure UTC).
  const live = M.some((m: { status: string; ended_at?: string }) => m.status === 'playing' || (m.status === 'done' && !!m.ended_at && quebecDate(new Date(m.ended_at)) === qd));
  if (cfg.prepNotify && live) {
    const q = E.tournQueue(t);
    for (const m of q) {
      if (m.prep_notified_at || !m.team_a || !m.team_b || m.status !== 'pending') continue;
      const pos = E.tournQueuePos(t, q, m);
      if (!pos.prep) continue;
      const { data: claimed } = await supabase.from('tournament_matches').update({ prep_notified_at: new Date().toISOString() }).eq('id', m.id).eq('status', 'pending').is('prep_notified_at', null).select('id');
      if (!claimed || !claimed.length) continue;
      m.prep_notified_at = new Date().toISOString(); prepared++;
      const tA = TT.find((x: { id: string }) => x.id === m.team_a), tB = TT.find((x: { id: string }) => x.id === m.team_b);
      for (const [mine, other] of [[tA, tB], [tB, tA]]) {
        if (!mine) continue;
        await deliver(supabase, sideProfiles(TT, mine), 'Prépare-toi : tu joues bientôt', `${divName(m.division_id)} · contre ${teamLabel(other)}. Tu es dans les prochains à embarquer : reste près des terrains.`, url, tag);
      }
    }
  }
  // 3. Les appareils ouverts se mettent à jour.
  if (called || prepared || results) {
    try {
      const ch = supabase.channel('tournament-' + t.id);
      if (typeof ch.httpSend === 'function') await ch.httpSend('saved', {});
      else await ch.send({ type: 'broadcast', event: 'saved', payload: {} });
      supabase.removeChannel(ch);
    } catch (e) { console.error('diffusion', e); }
  }
  return { id: t.id, called, prepared, results };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    // Accès : la base (clé de minuterie, comme absence-reminders) ou un compte connecté pour un seul tournoi.
    const { data: keyOk } = await supabase.rpc('reminder_key_ok', { k: req.headers.get('x-cron-key') || '' });
    if (keyOk !== true) {
      const auth = req.headers.get('Authorization') || '';
      const { data: u } = auth ? await supabase.auth.getUser(auth.replace(/^Bearer\s+/i, '')) : { data: null };
      if (!u || !u.user || !(body && body.tournament_id)) return json({ error: 'Non autorisé' }, 401);
    }
    let q = supabase.from('tournaments').select('*').in('status', ['open', 'closed']);
    if (body && body.tournament_id) q = q.eq('id', String(body.tournament_id));
    else if (!(body && body.all === true)) return json({ error: 'tournament_id ou all requis' }, 400);
    const { data: list, error } = await q;
    if (error) throw error;
    const out = [];
    for (const t of list || []) {
      try { out.push(await runTournament(supabase, t, !(body && body.tournament_id))); }
      catch (e) { console.error('tournoi', t.id, e); out.push({ id: t.id, error: String((e as Error).message || e) }); }
    }
    const did = out.filter((x: { called?: number; prepared?: number; results?: number }) => x.called || x.prepared || x.results);
    if (did.length) console.log('direct', JSON.stringify(did));
    return json({ ok: true, tournaments: out });
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
