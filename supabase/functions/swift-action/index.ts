// Edge Function Supabase : notifications push déclenchées PAR LA BASE DE DONNÉES
// (annonces de partenaire, nouveaux événements…). Appelée par des triggers Postgres
// (pg_net), authentifiée par un secret partagé (en-tête x-webhook-secret).
// Chaque notification mène directement à l'élément concerné (?go=partenaire:<id>, evenements:<id>)
// et est gardée 14 jours dans l'historique de la cloche (notif_inbox).
// Publics : une ou plusieurs ligues (league_ids), une ligue (league_id), des personnes choisies,
// ou toute l'organisation (anciennes publications seulement).
// league_roles : 'all' (joueurs et remplaçants), 'players' (joueurs seulement), 'subs' (remplaçants seulement).

import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const WEBHOOK_SECRET = Deno.env.get('NOTIFY_WEBHOOK_SECRET')!;
const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY')!;
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY')!;
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@example.com';
const TZ = 'America/Toronto';

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

// Abonnement à retirer : disparu (410 / 404), ou fait avec l'ancienne clé publique (changée le 4 décembre 2026)
// et refusé pour cette raison par Apple, Windows, Google ou Mozilla. Seuls les abonnements créés avant ce
// changement sont visés : une erreur de configuration de clé ne peut jamais effacer les abonnements récents.
const KEY_CHANGED_AT = Date.parse('2026-12-04T14:46:00Z');
function staleSub(e: unknown, s: { created_at?: string }) {
  const err = (e || {}) as { statusCode?: number; body?: unknown; headers?: unknown };
  const c = err.statusCode;
  if (c === 410 || c === 404) return true;
  if (c !== 400 && c !== 401 && c !== 403) return false;
  const at = s && s.created_at ? Date.parse(s.created_at) : NaN;
  if (!(at < KEY_CHANGED_AT)) return false;
  const txt = String(err.body || '') + ' ' + JSON.stringify(err.headers || {});
  return /mismatch|does not match|do(es)? not correspond/i.test(txt);
}
const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

const clip = (s: string, n: number) => (s && s.length > n ? s.slice(0, n - 1) + '…' : (s || ''));
const go = (dest: string) => '/?go=' + encodeURIComponent(dest);
const roleOf = (r: unknown) => (r === 'players' || r === 'subs' ? r : 'all');
const ROLE_LABEL: Record<string, string> = { all: '', players: 'joueurs', subs: 'remplaçants' };

function localHour(): number {
  const h = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hour: 'numeric', hour12: false }).format(new Date());
  return parseInt(h, 10) % 24;
}

async function orgAdminIds(orgId: string): Promise<string[]> {
  const ids = new Set<string>();
  const { data: a } = await supabase.from('profiles').select('id').eq('role', 'admin').eq('organization_id', orgId);
  (a || []).forEach((r: Row) => ids.add(r.id));
  const { data: b } = await supabase.from('organization_admins').select('profile_id').eq('organization_id', orgId);
  (b || []).forEach((r: Row) => ids.add(r.profile_id));
  return [...ids];
}

async function orgMemberIds(orgId: string): Promise<string[]> {
  const ids = new Set<string>(await orgAdminIds(orgId));
  const { data: a } = await supabase.from('profiles').select('id').eq('organization_id', orgId);
  (a || []).forEach((r: Row) => ids.add(r.id));
  const { data: leagues } = await supabase.from('leagues').select('id').eq('organization_id', orgId);
  const leagueIds = (leagues || []).map((l: Row) => l.id);
  if (leagueIds.length) {
    const { data: links } = await supabase.from('profile_players').select('profile_id').in('league_id', leagueIds);
    (links || []).forEach((r: Row) => ids.add(r.profile_id));
  }
  return [...ids];
}

async function leagueOrganizerIds(leagueId: string): Promise<string[]> {
  const { data } = await supabase.from('league_organizers').select('profile_id').eq('league_id', leagueId);
  return (data || []).map((r: Row) => r.profile_id);
}

// Membres d'une ligue selon le rôle visé. Les organisateurs de la ligue sont toujours inclus
// (pas les admins de l'organisation).
async function leagueMemberIds(leagueId: string, roles = 'all', withAdmins = true): Promise<{ ids: string[]; orgId: string | null; name: string }> {
  const { data: league } = await supabase.from('leagues').select('organization_id, name').eq('id', leagueId).single();
  const orgId = league?.organization_id || null;
  const ids = new Set<string>();
  const { data: links } = await supabase.from('profile_players').select('profile_id, substitute_id').eq('league_id', leagueId);
  (links || []).forEach((r: Row) => {
    if (roles === 'players' && r.substitute_id) return;
    if (roles === 'subs' && !r.substitute_id) return;
    ids.add(r.profile_id);
  });
  if (withAdmins) (await leagueOrganizerIds(leagueId)).forEach((id) => ids.add(id));
  return { ids: [...ids], orgId, name: league?.name || 'Ligue' };
}

// Membres de plusieurs ligues (sans doublon) et leurs noms.
async function leaguesMemberIds(leagueIds: string[], roles = 'all', withAdmins = true): Promise<{ ids: string[]; names: string[] }> {
  const ids = new Set<string>(); const names: string[] = [];
  for (const lid of leagueIds) {
    const r = await leagueMemberIds(lid, roles, withAdmins);
    r.ids.forEach((id) => ids.add(id)); names.push(r.name);
  }
  return { ids: [...ids], names };
}

// ids : téléphone (type activé et hors heures calmes) ; inboxIds : historique (seul le type désactivé est exclu).
async function filterByPrefs(ids: string[], prefKey: string, channelKey?: string): Promise<{ ids: string[]; inboxIds: string[]; prefs: Map<string, Row> }> {
  if (!ids.length) return { ids: [], inboxIds: [], prefs: new Map() };
  const { data } = await supabase.from('notification_prefs').select('*').in('profile_id', ids);
  const prefs = new Map<string, Row>((data || []).map((p: Row) => [p.profile_id, p]));
  const hour = localHour();
  const inboxIds = ids.filter((id) => {
    const p = prefs.get(id);
    if (!p) return true;
    if (p[prefKey] === false) return false;
    if (channelKey && (p.muted_channels || []).includes(channelKey)) return false;
    return true;
  });
  const ok = inboxIds.filter((id) => {
    const p = prefs.get(id);
    if (!p) return true;
    if (p.quiet_enabled) {
      const s = p.quiet_start ?? 22, e = p.quiet_end ?? 7;
      const quiet = s <= e ? (hour >= s && hour < e) : (hour >= s || hour < e);
      if (quiet) return false;
    }
    return true;
  });
  return { ids: ok, inboxIds, prefs };
}

async function record(profileIds: string[], payload: Row, kind: string): Promise<void> {
  if (!profileIds.length) return;
  const rows = profileIds.map((id) => ({ profile_id: id, title: payload.title || '', body: payload.body || '', url: payload.url || null, kind }));
  const { error } = await supabase.from('notif_inbox').insert(rows);
  if (error) console.error('historique', error.message);
  await supabase.from('notif_inbox').delete().lt('created_at', new Date(Date.now() - 14 * 86400000).toISOString());
}

async function push(profileIds: string[], payload: Row): Promise<number> {
  if (!profileIds.length) return 0;
  const { data: subs } = await supabase.from('push_subscriptions').select('*').in('profile_id', profileIds);
  const body = JSON.stringify(payload);
  let sent = 0;
  const stale: string[] = [];
  await Promise.all((subs || []).map(async (s: Row) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 3600 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number })?.statusCode;
      if (staleSub(e, s)) stale.push(s.id); else console.error('Erreur envoi push', e);
    }
  }));
  if (stale.length) await supabase.from('push_subscriptions').delete().in('id', stale);
  return sent;
}

async function notify(f: { ids: string[]; inboxIds: string[] }, payload: Row, kind: string): Promise<number> {
  await record(f.inboxIds, payload, kind);
  return await push(f.ids, payload);
}

async function displayName(profileId: string): Promise<string> {
  const { data } = await supabase.from('profiles').select('display_name, email').eq('id', profileId).single();
  return data?.display_name || (data?.email ? String(data.email).split('@')[0] : 'Quelqu\'un');
}

Deno.serve(async (req) => {
  if (req.headers.get('x-webhook-secret') !== WEBHOOK_SECRET || !WEBHOOK_SECRET) {
    return new Response('Non autorisé', { status: 401 });
  }
  try {
    const { kind, record: rec, old } = await req.json() as { kind: string; record: Row; old?: Row };
    let sent = 0;

    if (kind === 'wall') {
      const since = new Date(new Date(rec.created_at).getTime() - 10 * 60 * 1000).toISOString();
      let q = supabase.from('org_messages').select('id', { count: 'exact', head: true })
        .eq('organization_id', rec.organization_id).neq('id', rec.id).gte('created_at', since).lte('created_at', rec.created_at);
      q = rec.league_id ? q.eq('league_id', rec.league_id) : q.is('league_id', null);
      const { count } = await q;
      if ((count || 0) > 0) return new Response(JSON.stringify({ skipped: 'canal actif' }));
      let ids: string[]; let channelName = 'Général';
      if (rec.league_id) {
        const r = await leagueMemberIds(rec.league_id);
        ids = r.ids; channelName = r.name;
      } else {
        ids = await orgMemberIds(rec.organization_id);
      }
      ids = ids.filter((id) => id !== rec.profile_id);
      const f = await filterByPrefs(ids, 'wall', rec.league_id || 'general');
      sent = await push(f.ids, {
        title: `${rec.author_name || 'Nouveau message'} · ${channelName}`,
        body: clip(rec.content, 120),
        url: go('accueil'),
        tag: `wall-${rec.league_id || 'general'}`,
      });
    } else if (kind === 'dm') {
      const f = await filterByPrefs([rec.recipient_id], 'dm');
      if (f.ids.length) {
        const name = await displayName(rec.sender_id);
        const preview = f.prefs.get(rec.recipient_id)?.dm_preview === true;
        sent = await push(f.ids, {
          title: name,
          body: preview ? clip(rec.content, 120) : 'Nouveau message privé',
          url: go('accueil'),
          tag: `dm-${rec.sender_id}`,
        });
      }
    } else if (kind === 'partner_new') {
      const audience = rec.audience || (rec.league_id ? 'league' : 'org');
      const roles = roleOf(rec.league_roles);
      let ids: string[] = [];
      let where = '';
      if (audience === 'people') {
        ids = Array.isArray(rec.target_profiles) ? rec.target_profiles : [];
      } else if (audience === 'leagues' && Array.isArray(rec.league_ids) && rec.league_ids.length) {
        const r = await leaguesMemberIds(rec.league_ids, roles);
        ids = r.ids; where = r.names.join(', ');
      } else if (audience === 'league' && rec.league_id) {
        const r = await leagueMemberIds(rec.league_id, roles);
        ids = r.ids; where = r.name;
      } else if (audience === 'org' && rec.organization_id) {
        ids = await orgMemberIds(rec.organization_id);
      }
      // Public modifié : seulement les personnes qui n'étaient pas déjà visées.
      if (Array.isArray(rec.prev_league_ids) && rec.prev_league_ids.length) {
        const before = new Set((await leaguesMemberIds(rec.prev_league_ids, roleOf(rec.prev_league_roles))).ids);
        ids = ids.filter((id) => !before.has(id));
      }
      if (where && ROLE_LABEL[roles]) where += ' (' + ROLE_LABEL[roles] + ')';
      ids = [...new Set(ids)].filter((id) => id !== rec.profile_id);
      const f = await filterByPrefs(ids, 'partner');
      sent = await notify(f, {
        title: audience === 'people' ? `${rec.author_name || 'Quelqu\'un'} t'invite` : `Nouvelle annonce de partenaire${where ? ' · ' + where : ''}`,
        body: audience === 'people' ? clip(rec.message, 120) : `${rec.author_name || ''} : ${clip(rec.message, 100)}`,
        url: go('partenaire:' + rec.id),
        tag: `partner-${rec.id}`,
      }, 'partner');
      console.log('partner_new', JSON.stringify({ audience, roles, modification: !!rec.prev_league_ids, destinataires: f.ids.length, historique: f.inboxIds.length, envoyes: sent }));
    } else if (kind === 'partner_interest') {
      const before: Row[] = Array.isArray(old?.interested) ? old!.interested : [];
      const now: Row[] = Array.isArray(rec.interested) ? rec.interested : [];
      const added = now.filter((x) => !before.some((b) => b.profile_id === x.profile_id));
      for (const who of added) {
        if (!rec.profile_id || who.profile_id === rec.profile_id) continue;
        const f = await filterByPrefs([rec.profile_id], 'partner');
        sent += await notify(f, {
          title: `${who.name || 'Quelqu\'un'} est intéressé(e)`,
          body: `Ton annonce : ${clip(rec.message, 100)}`,
          url: go('partenaire:' + rec.id),
          tag: `partner-interest-${rec.id}`,
        }, 'partner');
      }
    } else if (kind === 'partner_cancel') {
      // Annonce de partenaire supprimée alors qu'elle était ouverte : on avise les partants (sauf l'auteur).
      const ids = [...new Set((Array.isArray(rec.interested) ? rec.interested : [])
        .map((x: Row) => x.profile_id).filter((id: string) => id && id !== rec.profile_id))] as string[];
      const f = await filterByPrefs(ids, 'partner');
      sent = await notify(f, {
        title: 'Partie annulée',
        body: `${rec.author_name || "L'organisateur"} a annulé : ${clip(rec.message, 100)}`,
        url: go('accueil'),
        tag: `partner-cancel-${rec.id}`,
      }, 'partner');
      console.log('partner_cancel', JSON.stringify({ partants: ids.length, envoyes: sent }));
    } else if (kind === 'event_new') {
      const lids: string[] = Array.isArray(rec.league_ids) ? rec.league_ids : [];
      const roles = roleOf(rec.league_roles);
      const base = lids.length ? (await leaguesMemberIds(lids, roles)).ids : await orgMemberIds(rec.organization_id);
      const ids = base.filter((id) => id !== rec.created_by);
      const f = await filterByPrefs(ids, 'events');
      sent = await notify(f, {
        title: 'Nouvel événement',
        body: `${rec.title} — ${rec.event_date}${rec.location ? ' · ' + rec.location : ''}`,
        url: go('evenements:' + rec.id),
        tag: `event-${rec.id}`,
      }, 'events');
      console.log('event_new', JSON.stringify({ ligues: lids.length, roles, destinataires: f.ids.length, envoyes: sent }));
    } else {
      return new Response(JSON.stringify({ error: 'kind inconnu' }), { status: 400 });
    }
    return new Response(JSON.stringify({ sent }), { headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }), { status: 500 });
  }
});
