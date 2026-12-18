// Edge Function Supabase : envoie une notification push à un groupe de
// destinataires liés à une ligue (league_id — tous, joueurs seulement,
// remplaçants seulement, ou admins de cette ligue), à plusieurs ligues d'une
// organisation (organization_id + league_ids, avec le même choix joueurs / remplaçants),
// ou à un seul compte (profile_id) — via leurs abonnements dans push_subscriptions.
// Les organisateurs de ligue (league_organizers) peuvent envoyer pour leurs ligues
// et sont les seuls à recevoir les alertes « admins » de leurs ligues (les admins de
// l'organisation seulement si la ligue n'a aucun organisateur).
// Tournois : tournament_team_id + kind (registered, partner_email, partner_accepted, partner_declined,
// withdrawn, promoted, moved, paid) — messages rédigés ici, destinataires tirés de l'équipe.
// Courriel de confirmation à l'inscrit : tournament_confirm { state, team_ids, cents } (app) ou { state: 'paid', session_id } (stripe-webhook).
// Matchs de tournoi : match_id + kind (called : match appelé sur un terrain ; prepare :
// « Prépare-toi », envoyé une seule fois par match grâce à prep_notified_at).
// Une inscription individuelle (formule « partenaires qui changent ») n'a pas de joueur 2.
// Chaque envoi est aussi gardé 14 jours dans l'historique de la cloche (notif_inbox),
// et peut créer une annonce d'accueil (welcome: true, admins et organisateurs seulement).
// Annonce à réponse obligatoire : choices (2 à 4 réponses) + required: true ; elle reste 45 jours.
//
// Inscription à un tournoi avec le courriel d'un partenaire : un courriel d'invitation lui est envoyé
// (avec compte : se connecter pour voir l'horaire ; sans compte : créer son compte avec ce courriel ; rien à confirmer) par Resend (une seule fois par équipe, 10 par jour et par joueur au plus).
// Secrets : VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT ; RESEND_API_KEY (sans elle, aucun courriel) ;
// RESEND_FROM facultatif (par défaut « Dinkeo <noreply@dinkeo.ca> »). SUPABASE_URL,
// SUPABASE_ANON_KEY et SUPABASE_SERVICE_ROLE_KEY sont fournis par la plateforme.

import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const VAPID_PUBLIC_KEY = Deno.env.get('VAPID_PUBLIC_KEY')!;
const VAPID_PRIVATE_KEY = Deno.env.get('VAPID_PRIVATE_KEY')!;
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@example.com';

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
const RESEND_API_KEY = (Deno.env.get('RESEND_API_KEY') || '').trim();
const RESEND_FROM = (Deno.env.get('RESEND_FROM') || '').trim() || 'Dinkeo <noreply@dinkeo.ca>';

function escHtml(v: unknown) { return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' } as Record<string, string>)[c]); }
// Courriel d'invitation au partenaire (avec ou sans compte) : une fois par équipe, et au plus 10 par jour pour un même joueur.
// deno-lint-ignore no-explicit-any
async function invitePartnerByEmail(supabase: any, uid: string, tt: any, t: any, div: string) {
  if (!RESEND_API_KEY || !tt.p2_email || tt.partner_invited_at || tt.p1_profile !== uid || tt.p2_profile === uid) return false;
  const hasAccount = !!tt.p2_profile;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(tt.p2_email)) return false;
  const since = new Date(Date.now() - 86400000).toISOString();
  const { count } = await supabase.from('tournament_teams').select('id', { count: 'exact', head: true }).eq('p1_profile', uid).gte('partner_invited_at', since);
  if ((count || 0) >= 10) return false;
  // On réserve l'envoi d'abord : deux appels simultanés n'enverront qu'un courriel.
  const { data: claim } = await supabase.from('tournament_teams').update({ partner_invited_at: new Date().toISOString() }).eq('id', tt.id).is('partner_invited_at', null).select('id');
  if (!claim || !claim.length) return false;
  const link = 'https://dinkeo.ca/?t=' + t.id;
  // Détails du tournoi pour le courriel : date, heure de la catégorie, lieu, adresse, prix, date limite, organisateur.
  const { data: full } = await supabase.from('tournaments').select('name, event_date, end_date, start_time, venue, address, reg_deadline, notes, settings').eq('id', t.id).maybeSingle();
  const { data: dv } = await supabase.from('tournament_divisions').select('period').eq('id', tt.division_id).maybeSingle();
  const { data: org } = await supabase.from('organizations').select('name').eq('id', t.organization_id).maybeSingle();
  const T = full || {};
  const rows = mailRows(T, dv && dv.period, tt).map((r) => (r[0] === 'Catégorie' ? [r[0], div] : r) as [string, string]);
  const mapUrl = T.venue || T.address ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([T.venue, T.address].filter(Boolean).join(', ')) : '';
  const orgName = (org && org.name) || '';
  const who = escHtml(tt.p1_name || 'Un joueur'), tn = escHtml(t.name), pn = escHtml(tt.p2_name || '');
  const confirmHtml = hasAccount
    ? `Votre inscription est faite : tu n'as rien à confirmer. Connecte-toi à Dinkeo avec ton compte (<b>${escHtml(tt.p2_email)}</b>) pour voir l'horaire et recevoir les appels de match.`
    : `Votre inscription est faite : tu n'as rien à confirmer. Crée ton compte Dinkeo avec ce courriel (<b>${escHtml(tt.p2_email)}</b>) pour voir l'horaire et recevoir les appels de match.`;
  const rowHtml = rows.map((r) => `<tr><td style="padding:6px 12px 6px 0;color:#5b6b63;vertical-align:top;white-space:nowrap">${escHtml(r[0])}</td><td style="padding:6px 0;color:#1d2a24;vertical-align:top"><b>${escHtml(r[1])}</b>${r[0] === 'Adresse' && mapUrl ? ` · <a href="${mapUrl}" style="color:#2f6b4f">Voir sur la carte</a>` : ''}</td></tr>`).join('');
  const notesHtml = T.notes ? `<p style="margin:16px 0 0;padding:12px 14px;background:#f3f6f4;border-radius:10px;color:#1d2a24"><span style="color:#5b6b63;font-size:13px">Mot de l'organisateur</span><br>${escHtml(T.notes).replace(/\n/g, '<br>')}</p>` : '';
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#1d2a24;max-width:560px">
<p>Bonjour${pn ? ' ' + pn : ''},</p>
<p><b>${who}</b> t'a inscrit(e) comme partenaire au tournoi <b>${tn}</b>${orgName ? ` organisé par ${escHtml(orgName)}` : ''}.</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:8px 0 4px;font-size:15px">${rowHtml}</table>
${notesHtml}
<p style="margin-top:18px">${confirmHtml}</p>
<p><a href="${link}" style="display:inline-block;background:#d7f24a;color:#14261d;padding:12px 20px;border-radius:10px;font-weight:bold;text-decoration:none">Voir le tournoi</a></p>
<p style="font-size:13px;color:#5b6b63">Si tu ne connais pas ${who}, tu peux ignorer ce courriel : aucun compte n'a été créé.</p>
</div>`;
  const text = [
    `Bonjour${tt.p2_name ? ' ' + tt.p2_name : ''},`, '',
    `${tt.p1_name || 'Un joueur'} t'a inscrit(e) comme partenaire au tournoi ${t.name}${orgName ? ' organisé par ' + orgName : ''}.`, '',
    ...rows.map((r) => `${r[0]} : ${r[1]}`),
    ...(mapUrl ? ['Carte : ' + mapUrl] : []),
    ...(T.notes ? ['', "Mot de l'organisateur :", String(T.notes)] : []), '',
    hasAccount ? `Votre inscription est faite : tu n'as rien à confirmer. Connecte-toi à Dinkeo avec ton compte (${tt.p2_email}) pour voir l'horaire et recevoir les appels de match :` : `Votre inscription est faite : tu n'as rien à confirmer. Crée ton compte Dinkeo avec ce courriel (${tt.p2_email}) pour voir l'horaire et recevoir les appels de match :`,
    link, '',
    `Si tu ne connais pas ${tt.p1_name || 'cette personne'}, tu peux ignorer ce courriel.`,
  ].join('\n');
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: RESEND_FROM, to: [tt.p2_email], subject: `${tt.p1_name || 'Un joueur'} t'a inscrit(e) au tournoi ${t.name}`, html, text }),
    });
    if (!r.ok) {
      console.error('Resend', r.status, await r.text());
      await supabase.from('tournament_teams').update({ partner_invited_at: null }).eq('id', tt.id);
      return false;
    }
    return true;
  } catch (e) {
    console.error('Resend', e);
    await supabase.from('tournament_teams').update({ partner_invited_at: null }).eq('id', tt.id);
    return false;
  }
}

// ---- Courriel d'invitation : lignes de détails (date, heure, lieu, adresse, prix, date limite).
function frDate(iso: string, withYear = true) {
  try { return new Date(iso + 'T12:00:00Z').toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long', year: withYear ? 'numeric' : undefined, timeZone: 'UTC' }); } catch { return iso; }
}
function frHour(hm: unknown) { const m = /^(\d{1,2}):(\d{2})/.exec(String(hm || '')); if (!m) return ''; return parseInt(m[1], 10) + ' h' + (m[2] !== '00' ? ' ' + m[2] : ''); }
function frMoney(v: number) { return (Math.round(v * 100) / 100).toFixed(2).replace('.', ',').replace(',00', '') + ' $'; }
// deno-lint-ignore no-explicit-any
function mailRows(T: any, period: string | null | undefined, tt: any): [string, string][] {
  const rows: [string, string][] = [];
  rows.push(['Catégorie', '']);
  rows.push(['Équipe', `${tt.p1_name || '?'} et ${tt.p2_name || '?'}`]);
  // Jour et heure de la catégorie (clé « AAAA-MM-JJ|HHMM »), sinon date et heure du tournoi.
  const m = /^(\d{4}-\d{2}-\d{2})\|(\d{4})$/.exec(String(period || ''));
  if (m) rows.push(['Date', frDate(m[1])]), rows.push(['Heure', 'Dès ' + frHour(m[2].slice(0, 2) + ':' + m[2].slice(2))]);
  else if (T.event_date) {
    rows.push(['Date', T.end_date && T.end_date > T.event_date ? `Du ${frDate(T.event_date, false)} au ${frDate(T.end_date)}` : frDate(T.event_date)]);
    if (T.start_time) rows.push(['Heure', 'Dès ' + frHour(T.start_time)]);
  }
  if (T.venue) rows.push(['Lieu', String(T.venue)]);
  if (T.address) rows.push(['Adresse', String(T.address)]);
  const pay = T.settings && T.settings.pay;
  if (pay) {
    const a = parseFloat(pay.amount) > 0 ? parseFloat(pay.amount) : 0, b = parseFloat(pay.amount_nm) > 0 ? parseFloat(pay.amount_nm) : 0;
    const unit = pay.unit === 'player' ? ' par joueur' : ' par équipe';
    if (a && b && a !== b) rows.push(['Prix', `${frMoney(a)}${unit} (membre) · ${frMoney(b)} (non-membre)`]);
    else if (a || b) rows.push(['Prix', frMoney(a || b) + unit]);
  }
  if (T.reg_deadline) rows.push(['Inscriptions jusqu\'au', frDate(T.reg_deadline)]);
  return rows;
}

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

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Lien d'une notification : seulement une page de Dinkeo (« /?go=… » ou https://dinkeo.ca/…).
// Tout autre lien (autre site, javascript:, //autre-site) est remplacé par l'accueil de l'app.
export function safeUrl(u: unknown): string {
  const s = String(u || '').trim();
  if (!s) return '/';
  if (s.charAt(0) === '/' && s.charAt(1) !== '/' && s.charAt(1) !== '\\') return s;
  if (/^https:\/\/(www\.)?dinkeo\.ca(\/|$)/i.test(s)) return s;
  return '/';
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// Joueurs seulement / remplaçants seulement, selon audience.
function byRole(links: { profile_id: string; substitute_id: string | null }[], audience: unknown) {
  if (audience === 'players') return links.filter((l) => !l.substitute_id);
  if (audience === 'substitutes') return links.filter((l) => !!l.substitute_id);
  return links;
}

// Nom d'une équipe, ou d'un joueur inscrit seul.
// deno-lint-ignore no-explicit-any
function teamLabel(x: any) { return x ? (x.p2_name ? `${x.p1_name || '?'} et ${x.p2_name}` : `${x.p1_name || '?'}`) : '?'; }

// ---- Tournois : avis liés à une équipe inscrite. Le serveur rédige les messages lui-même
// et vérifie que l'appelant est un membre de l'équipe ou un administrateur du tournoi.
// deno-lint-ignore no-explicit-any
async function deliver(supabase: any, ids: string[], title: string, body: string, url: string, category: string | null, tag?: string) {
  ids = [...new Set(ids.filter(Boolean))];
  if (!ids.length) return 0;
  let inboxIds = ids.slice(), pushIds = ids.slice();
  if (category) {
    const { data: prefRows } = await supabase.from('notification_prefs').select('*').in('profile_id', ids);
    const prefs = new Map<string, Record<string, unknown>>((prefRows || []).map((p: Record<string, unknown>) => [p.profile_id as string, p]));
    const hour = parseInt(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', hour12: false }).format(new Date()), 10) % 24;
    inboxIds = ids.filter((id) => { const p = prefs.get(id); return !(p && p[category] === false); });
    pushIds = inboxIds.filter((id) => {
      const p = prefs.get(id);
      if (!p || !p.quiet_enabled) return true;
      const st = (p.quiet_start as number) ?? 22, en = (p.quiet_end as number) ?? 7;
      return !(st <= en ? (hour >= st && hour < en) : (hour >= st || hour < en));
    });
  }
  if (inboxIds.length) {
    const { error } = await supabase.from('notif_inbox').insert(inboxIds.map((id) => ({ profile_id: id, title, body, url, kind: category || 'tournament' })));
    if (error) console.error('historique', error.message);
  }
  if (!pushIds.length) return 0;
  const { data: subs } = await supabase.from('push_subscriptions').select('*').in('profile_id', pushIds);
  const payload = JSON.stringify(tag ? { title, body, url, tag, renotify: true } : { title, body, url });
  let sent = 0; const stale: string[] = [];
  await Promise.all((subs || []).map(async (s: { id: string; endpoint: string; p256dh: string; auth: string; created_at?: string }) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 86400, urgency: 'high' });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number })?.statusCode;
      if (staleSub(e, s)) stale.push(s.id); else console.error('Erreur envoi push', e);
    }
  }));
  if (stale.length) await supabase.from('push_subscriptions').delete().in('id', stale);
  return sent;
}

// ---- Courriel de confirmation à la personne qui s'inscrit (un seul courriel pour toutes ses catégories).
// state : paid (envoyé par stripe-webhook quand Stripe confirme : montant réel payé, sans bouton),
//         unpaid (retour de Stripe sans payer : « paiement à faire », bouton Payer),
//         registered (tournoi sans paiement par carte, ou rien à payer : montant et consigne de l'organisateur).
// L'app (session du joueur) peut demander unpaid ou registered pour ses propres inscriptions ;
// seul le service (stripe-webhook) peut demander paid.
// deno-lint-ignore no-explicit-any
function periodTxt(T: any, period: unknown) {
  const m = /^(\d{4}-\d{2}-\d{2})\|(\d{4})$/.exec(String(period || ''));
  if (m) return frDate(m[1], false) + ' · dès ' + frHour(m[2].slice(0, 2) + ':' + m[2].slice(2));
  return '';
}
function centsTxt(c: number) { return frMoney(Math.round(c) / 100); }
// deno-lint-ignore no-explicit-any
async function tournamentConfirm(supabase: any, uid: string | null, uEmail: string, c: any) {
  if (!RESEND_API_KEY) return json({ emailed: false, reason: 'Courriel non configuré' });
  const state = String((c && c.state) || '');
  if (['paid', 'unpaid', 'registered'].indexOf(state) === -1) return json({ error: 'État inconnu' }, 400);
  if (state === 'paid' && uid) return json({ error: 'Non autorisé' }, 403);
  let ids: string[] = [];
  const cents: Record<string, number> = {};
  let total = 0, balance = false;
  if (state === 'paid') {
    const { data: pay } = await supabase.from('tournament_payments').select('team_id, team_ids, team_cents, amount_cents, balance_ids, status').eq('checkout_session_id', String(c.session_id || '')).maybeSingle();
    if (!pay) return json({ error: 'Paiement introuvable' }, 404);
    ids = (Array.isArray(pay.team_ids) && pay.team_ids.length ? pay.team_ids : [pay.team_id]).filter(Boolean);
    ids.forEach((id) => { const v = pay.team_cents && Number(pay.team_cents[id]); if (v > 0) cents[id] = v; });
    if (ids.length === 1 && !cents[ids[0]] && Number(pay.amount_cents) > 0) cents[ids[0]] = Number(pay.amount_cents);
    total = Number(c.total_cents) > 0 ? Number(c.total_cents) : Number(pay.amount_cents) || 0;
    balance = Array.isArray(pay.balance_ids) && pay.balance_ids.length > 0;
  } else {
    ids = Array.isArray(c.team_ids) ? c.team_ids.map(String) : [];
    const cc = c.cents && typeof c.cents === 'object' ? c.cents : {};
    ids.forEach((id) => { const v = Math.round(Number(cc[id])); if (v > 0 && v <= 1000000) cents[id] = v; });
  }
  ids = ids.filter((x, i, a) => /^[0-9a-f-]{36}$/i.test(x) && a.indexOf(x) === i).slice(0, 12);
  if (!ids.length) return json({ error: 'Aucune inscription' }, 400);
  const { data: rows } = await supabase.from('tournament_teams').select('*').in('id', ids);
  // deno-lint-ignore no-explicit-any
  const teams: any[] = ids.map((id) => (rows || []).find((x: any) => x.id === id)).filter(Boolean);
  if (!teams.length || teams.some((x) => x.tournament_id !== teams[0].tournament_id || x.p1_profile !== teams[0].p1_profile)) return json({ error: 'Inscriptions introuvables' }, 404);
  if (uid && teams.some((x) => x.p1_profile !== uid)) return json({ error: 'Non autorisé' }, 403);
  if (state !== 'paid') total = teams.reduce((s, x) => s + (x.status === 'registered' ? cents[x.id] || 0 : 0), 0);
  const { data: T } = await supabase.from('tournaments').select('id, name, organization_id, event_date, end_date, start_time, venue, address, notes, settings').eq('id', teams[0].tournament_id).maybeSingle();
  if (!T) return json({ error: 'Tournoi introuvable' }, 404);
  const { data: divs } = await supabase.from('tournament_divisions').select('id, name, period, format, singles').in('id', teams.map((x) => x.division_id));
  const { data: org } = await supabase.from('organizations').select('name').eq('id', T.organization_id).maybeSingle();
  let to = uid ? uEmail : '';
  if (!to) {
    const { data: pr } = await supabase.from('profiles').select('email').eq('id', teams[0].p1_profile).maybeSingle();
    to = (pr && pr.email) || teams[0].p1_email || '';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return json({ emailed: false, reason: 'Pas de courriel' });
  const pay = (T.settings && T.settings.pay) || null;
  const taxSfx = pay && pay.tax ? ' + taxes' : '';
  const link = 'https://dinkeo.ca/?t=' + T.id;
  const orgName = (org && org.name) || '';
  const first = String(teams[0].p1_name || '').trim().split(/\s+/)[0] || '';
  const allWait = teams.every((x) => x.status === 'waitlist');
  // Une ligne par catégorie : nom, quand, avec qui, place ou liste d'attente, montant.
  // deno-lint-ignore no-explicit-any
  const cats = teams.map((x: any) => {
    // deno-lint-ignore no-explicit-any
    const d = (divs || []).find((v: any) => v.id === x.division_id) || {};
    const how = d.format === 'rotation' ? 'Inscription individuelle' : d.singles ? 'Simple' : 'Avec ' + (x.p2_name || 'ton partenaire');
    const sub = [periodTxt(T, d.period), how, x.status === 'waitlist' ? "Liste d'attente : l'organisateur te préviendra si une place se libère" : ''].filter(Boolean).join(' · ');
    return { name: String(d.name || 'Catégorie'), sub, amt: x.status === 'registered' && cents[x.id] ? centsTxt(cents[x.id]) : '' };
  });
  // Infos du tournoi : date (si pas déjà par catégorie), lieu, adresse.
  const info: [string, string][] = [];
  if (!(divs || []).some((d: { period?: string }) => /\|/.test(String(d.period || ''))) && T.event_date) {
    info.push(['Date', T.end_date && T.end_date > T.event_date ? `Du ${frDate(T.event_date, false)} au ${frDate(T.end_date)}` : frDate(T.event_date)]);
    if (T.start_time) info.push(['Heure', 'Dès ' + frHour(T.start_time)]);
  } else if (T.event_date) info.push(['Date', T.end_date && T.end_date > T.event_date ? `Du ${frDate(T.event_date, false)} au ${frDate(T.end_date)}` : frDate(T.event_date)]);
  if (T.venue) info.push(['Lieu', String(T.venue)]);
  if (T.address) info.push(['Adresse', String(T.address)]);
  const mapUrl = T.venue || T.address ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([T.venue, T.address].filter(Boolean).join(', ')) : '';
  // Paiement : selon l'état.
  let payLine = '', payBtn: [string, string] | null = null, payNote = '';
  if (state === 'paid') payLine = (balance ? 'Solde payé : ' : 'Total payé : ') + centsTxt(total) + (pay && pay.tax ? ' (taxes incluses)' : '') + '. Merci !';
  else if (total > 0 && state === 'unpaid') { payLine = 'À payer : ' + centsTxt(total) + taxSfx + '. Ta place est réservée : il reste à payer par carte.'; payBtn = ['Payer ' + centsTxt(total) + taxSfx, link]; }
  else if (total > 0) {
    payLine = 'À payer : ' + centsTxt(total) + taxSfx + '.';
    if (pay && pay.stripe) payBtn = ['Payer par carte', link];
    else if (pay && pay.url && /^https?:\/\//i.test(pay.url)) payBtn = ['Payer', String(pay.url)];
    else payNote = "L'organisateur t'indiquera comment payer.";
    if (pay && pay.note) payNote = (payNote ? payNote + ' ' : '') + String(pay.note);
  }
  const subject = state === 'paid' ? (balance ? `Paiement reçu : ${T.name}` : `Inscription confirmée et payée : ${T.name}`)
    : state === 'unpaid' ? `Inscription reçue, paiement à faire : ${T.name}`
    : allWait ? `Liste d'attente : ${T.name}` : `Inscription confirmée : ${T.name}`;
  const lead = state === 'paid' ? (balance ? `Ton paiement pour <b>${escHtml(T.name)}</b> est bien reçu.` : `Ton inscription à <b>${escHtml(T.name)}</b> est confirmée et payée.`)
    : state === 'unpaid' ? `Ton inscription à <b>${escHtml(T.name)}</b> est reçue. Il reste à la payer.`
    : allWait ? `Tu es sur la liste d'attente de <b>${escHtml(T.name)}</b>.` : `Ton inscription à <b>${escHtml(T.name)}</b> est confirmée.`;
  const leadTxt = lead.replace(/<\/?b>/g, '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const catHtml = cats.map((k) => `<tr><td style="padding:8px 12px 8px 0;border-top:1px solid #e3e9e5;vertical-align:top"><b>${escHtml(k.name)}</b><br><span style="color:#5b6b63;font-size:14px">${escHtml(k.sub)}</span></td><td style="padding:8px 0;border-top:1px solid #e3e9e5;vertical-align:top;text-align:right;white-space:nowrap"><b>${escHtml(k.amt)}</b></td></tr>`).join('');
  const infoHtml = info.map((r) => `<tr><td style="padding:4px 12px 4px 0;color:#5b6b63;vertical-align:top;white-space:nowrap">${escHtml(r[0])}</td><td style="padding:4px 0;vertical-align:top"><b>${escHtml(r[1])}</b>${r[0] === 'Adresse' && mapUrl ? ` · <a href="${mapUrl}" style="color:#2f6b4f;text-decoration:none;font-weight:bold">Voir sur la carte</a>` : ''}</td></tr>`).join('');
  const payBg = state === 'paid' ? '#e6f4ea' : '#fff6e0';
  const payHtml = payLine ? `<p style="margin:16px 0 0;padding:12px 14px;background:${payBg};border-radius:10px"><b>${escHtml(payLine)}</b>${payNote ? `<br><span style="font-size:14px">${escHtml(payNote)}</span>` : ''}</p>` : '';
  const btn = (b: [string, string], main: boolean) => `<a href="${escHtml(b[1])}" style="display:inline-block;background:${main ? '#d7f24a' : '#eef2ef'};color:#14261d;padding:12px 20px;border-radius:10px;font-weight:bold;text-decoration:none;margin:0 8px 8px 0">${escHtml(b[0])}</a>`;
  const notesHtml = T.notes ? `<p style="margin:16px 0 0;padding:12px 14px;background:#f3f6f4;border-radius:10px"><span style="color:#5b6b63;font-size:13px">Mot de l'organisateur</span><br>${escHtml(T.notes).replace(/\n/g, '<br>')}</p>` : '';
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#1d2a24;max-width:560px">
<p>Bonjour${first ? ' ' + escHtml(first) : ''},</p>
<p>${lead}${orgName ? ` Tournoi organisé par ${escHtml(orgName)}.` : ''}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;margin:8px 0 4px;font-size:15px">${catHtml}</table>
${payHtml}
<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:14px 0 4px;font-size:15px">${infoHtml}</table>
${notesHtml}
<p style="margin-top:18px">${payBtn ? btn(payBtn, true) : ''}${btn(['Voir mon inscription', link], !payBtn)}</p>
<p style="font-size:13px;color:#5b6b63">Le jour du tournoi, Dinkeo t'indique ton terrain quand ton match est appelé.</p>
</div>`;
  const text = [
    `Bonjour${first ? ' ' + first : ''},`, '',
    leadTxt + (orgName ? ` Tournoi organisé par ${orgName}.` : ''), '',
    ...cats.map((k) => `- ${k.name}${k.amt ? ' : ' + k.amt : ''}\n  ${k.sub}`), '',
    ...(payLine ? [payLine, ...(payNote ? [payNote] : []), ''] : []),
    ...info.map((r) => `${r[0]} : ${r[1]}`),
    ...(mapUrl ? ['Carte : ' + mapUrl] : []),
    ...(T.notes ? ['', "Mot de l'organisateur :", String(T.notes)] : []), '',
    ...(payBtn ? [payBtn[0] + ' : ' + payBtn[1]] : []),
    'Voir mon inscription : ' + link,
  ].join('\n');
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + RESEND_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: RESEND_FROM, to: [to], subject, html, text }),
    });
    if (!r.ok) { console.error('Resend confirmation', r.status, await r.text()); return json({ emailed: false }); }
  } catch (e) { console.error('Resend confirmation', e); return json({ emailed: false }); }
  console.log('confirmation', JSON.stringify({ state, teams: ids.length, service: !uid }));
  return json({ emailed: true });
}

// deno-lint-ignore no-explicit-any
async function tournamentNotify(supabase: any, uid: string, teamId: string, kind: string) {
  const { data: tt } = await supabase.from('tournament_teams').select('*').eq('id', teamId).maybeSingle();
  if (!tt) return json({ error: 'Équipe introuvable' }, 404);
  const { data: t } = await supabase.from('tournaments').select('id, name, organization_id').eq('id', tt.tournament_id).maybeSingle();
  if (!t) return json({ error: 'Tournoi introuvable' }, 404);
  const { data: d } = await supabase.from('tournament_divisions').select('name').eq('id', tt.division_id).maybeSingle();
  const admins = new Set<string>();
  const { data: a1 } = await supabase.from('profiles').select('id').eq('role', 'admin').eq('organization_id', t.organization_id);
  (a1 || []).forEach((r: { id: string }) => admins.add(r.id));
  const { data: a2 } = await supabase.from('organization_admins').select('profile_id').eq('organization_id', t.organization_id);
  (a2 || []).forEach((r: { profile_id: string }) => admins.add(r.profile_id));
  const { data: a3 } = await supabase.from('tournament_organizers').select('profile_id').eq('tournament_id', t.id);
  (a3 || []).forEach((r: { profile_id: string }) => admins.add(r.profile_id));
  const { data: meP } = await supabase.from('profiles').select('is_super_admin').eq('id', uid).maybeSingle();
  const isMember = tt.p1_profile === uid || tt.p2_profile === uid;
  const isAdmin = admins.has(uid) || !!(meP && meP.is_super_admin);
  if (!isMember && !isAdmin) return json({ error: 'Non autorisé' }, 403);
  const div = (d && d.name) || 'division';
  const solo = !tt.p2_name;
  const team = teamLabel(tt);
  const url = '/?go=' + encodeURIComponent('tournoi:' + t.id);
  const out: [string[], string, string, string | null][] = [];
  let emailed = false;
  const toAdmins = [...admins].filter((id) => id !== uid);
  if (kind === 'registered' && isMember) {
    out.push([toAdmins, 'Nouvelle inscription au tournoi', `${team} · ${div} (${t.name})${tt.status === 'waitlist' ? " · liste d'attente" : ''}`, 'admin_alerts']);
    if (tt.p2_profile && tt.p2_profile !== uid) out.push([[tt.p2_profile], 'Inscription au tournoi', `${tt.p1_name} t'a inscrit(e) comme partenaire à ${t.name} (${div}). Tu n'as rien à confirmer : l'horaire et les appels de match seront dans Dinkeo.`, null]);
    if (!solo && tt.p2_email) emailed = await invitePartnerByEmail(supabase, uid, tt, t, div);
  } else if (kind === 'partner_email' && tt.p1_profile === uid && !solo) {
    // Courriel du partenaire corrigé après l'inscription : l'invitation repart, sans nouvel avis aux organisateurs.
    if (tt.p2_profile && tt.p2_profile !== uid) out.push([[tt.p2_profile], 'Inscription au tournoi', `${tt.p1_name} t'a inscrit(e) comme partenaire à ${t.name} (${div}). Tu n'as rien à confirmer : l'horaire et les appels de match seront dans Dinkeo.`, null]);
    if (tt.p2_email) emailed = await invitePartnerByEmail(supabase, uid, tt, t, div);
  } else if (kind === 'partner_accepted' && isMember) {
    // Le partenaire a rejoint l'équipe : aucun avis (la place était déjà réservée).
  } else if (kind === 'partner_declined' && isMember) {
    out.push([[tt.p1_profile], 'Partenaire non disponible', `${tt.p2_name} ne peut pas jouer à ${t.name}. Ton inscription est retirée : tu peux t'inscrire de nouveau avec un autre partenaire.`, null]);
    out.push([toAdmins, 'Équipe retirée du tournoi', `${team} · ${div} (${t.name}) : le partenaire a refusé.`, 'admin_alerts']);
  } else if (kind === 'withdrawn' && isMember) {
    out.push([toAdmins, solo ? 'Joueur retiré du tournoi' : 'Équipe retirée du tournoi', `${team} · ${div} (${t.name})`, 'admin_alerts']);
  } else if (kind === 'promoted' && isAdmin) {
    const paidTxt = tt.paid ? (solo ? ' Ton paiement suit ton inscription : rien de plus à payer.' : ' Votre paiement suit votre inscription : rien de plus à payer.') : '';
    out.push([[tt.p1_profile, tt.p2_profile].filter((x) => x && x !== uid), 'Place confirmée au tournoi', (solo ? `Une place s'est libérée : tu es inscrit(e) à ${t.name} (${div}).` : `Une place s'est libérée : ${team}, vous êtes inscrits à ${t.name} (${div}).`) + paidTxt, null]);
  } else if (kind === 'moved' && isAdmin) {
    // L'organisateur a changé l'équipe de catégorie (le paiement la suit).
    const paidTxt = tt.paid ? (solo ? ' Ton paiement suit ton inscription : rien de plus à payer.' : ' Votre paiement suit votre inscription : rien de plus à payer.') : '';
    const body = tt.status === 'waitlist'
      ? (solo ? `Tu es maintenant sur la liste d'attente de ${div} pour ${t.name}.` : `${team}, vous êtes maintenant sur la liste d'attente de ${div} pour ${t.name}.`)
      : (solo ? `Ton inscription à ${t.name} est maintenant en ${div}.` : `${team}, votre inscription à ${t.name} est maintenant en ${div}.`);
    out.push([[tt.p1_profile, tt.p2_profile].filter((x) => x && x !== uid), 'Changement de catégorie', body + paidTxt, null]);
  } else if (kind === 'paid' && isAdmin) {
    // Confirmation de paiement : l'app ne reçoit aucun paiement, l'organisateur confirme l'avoir reçu.
    if (!tt.paid) return json({ error: 'Paiement non confirmé' }, 400);
    out.push([[tt.p1_profile, tt.p2_profile].filter((x) => x && x !== uid), 'Paiement reçu', solo ? `Ton paiement pour ${t.name} (${div}) a bien été reçu. Merci et bon tournoi !` : `Le paiement de ${team} pour ${t.name} (${div}) a bien été reçu. Merci et bon tournoi !`, null]);
  } else if (kind === 'tariff_changed' && isAdmin) {
    // Numéro de membre non reconnu : l'organisateur a appliqué le tarif non-membre.
    const owed = !tt.paid && Number(tt.paid_cents) > 0;
    out.push([[tt.p1_profile, tt.p2_profile].filter((x) => x && x !== uid), 'Tarif modifié par le centre',
      `Le numéro de membre n'a pas pu être confirmé pour ${t.name} (${div}) : le tarif non-membre s'applique. ` + (owed ? 'Ouvre Dinkeo pour payer le solde.' : 'Ouvre Dinkeo pour voir le montant à payer.'), null]);
  } else return json({ error: 'Avis inconnu' }, 400);
  let sent = 0;
  for (const m of out) sent += await deliver(supabase, m[0], m[1], m[2], url, m[3]);
  console.log('tournoi', JSON.stringify({ team: teamId, kind, envois: sent, courriel: emailed }));
  return json({ sent, emailed });
}

// Comptes des joueurs d'un côté du match : l'équipe, ou les joueurs inscrits seuls d'une paire de ronde.
// deno-lint-ignore no-explicit-any
async function sideProfiles(supabase: any, team: any): Promise<string[]> {
  if (!team) return [];
  const ids = [team.p1_profile, team.p2_profile].filter(Boolean);
  if (Array.isArray(team.members) && team.members.length) {
    const { data: solos } = await supabase.from('tournament_teams').select('p1_profile').in('id', team.members);
    (solos || []).forEach((x: { p1_profile: string | null }) => { if (x.p1_profile) ids.push(x.p1_profile); });
  }
  return [...new Set(ids)];
}

// Match appelé sur un terrain (called) ou bientôt appelé (prepare) : les joueurs des deux équipes sont
// prévenus. Seule l'équipe du tournoi peut le demander. « Prépare-toi » ne part qu'une fois par match.
// deno-lint-ignore no-explicit-any
async function tournamentCallNotify(supabase: any, uid: string, matchId: string, kind: string) {
  const { data: m } = await supabase.from('tournament_matches').select('*').eq('id', matchId).maybeSingle();
  if (!m) return json({ error: 'Match introuvable' }, 404);
  const { data: t } = await supabase.from('tournaments').select('id, name, organization_id').eq('id', m.tournament_id).maybeSingle();
  if (!t) return json({ error: 'Tournoi introuvable' }, 404);
  const admins = new Set<string>();
  const { data: a1 } = await supabase.from('profiles').select('id').eq('role', 'admin').eq('organization_id', t.organization_id);
  (a1 || []).forEach((r: { id: string }) => admins.add(r.id));
  const { data: a2 } = await supabase.from('organization_admins').select('profile_id').eq('organization_id', t.organization_id);
  (a2 || []).forEach((r: { profile_id: string }) => admins.add(r.profile_id));
  const { data: a3 } = await supabase.from('tournament_organizers').select('profile_id').eq('tournament_id', t.id);
  (a3 || []).forEach((r: { profile_id: string }) => admins.add(r.profile_id));
  const { data: me } = await supabase.from('profiles').select('is_super_admin').eq('id', uid).maybeSingle();
  if (!admins.has(uid) && !(me && me.is_super_admin)) return json({ error: 'Non autorisé' }, 403);
  if (kind === 'prepare') {
    // Une seule fois par match, et seulement s'il attend encore d'être appelé.
    if (m.status !== 'pending' || !m.team_a || !m.team_b) return json({ sent: 0, skipped: 'statut' });
    const { data: claimed } = await supabase.from('tournament_matches').update({ prep_notified_at: new Date().toISOString() })
      .eq('id', matchId).is('prep_notified_at', null).select('id');
    if (!claimed || !claimed.length) return json({ sent: 0, skipped: 'déjà envoyé' });
  }
  const { data: teams } = await supabase.from('tournament_teams').select('*').in('id', [m.team_a, m.team_b].filter(Boolean));
  const { data: d } = await supabase.from('tournament_divisions').select('name').eq('id', m.division_id).maybeSingle();
  const tA = (teams || []).find((x: { id: string }) => x.id === m.team_a), tB = (teams || []).find((x: { id: string }) => x.id === m.team_b);
  const where = m.court ? `terrain ${m.court}` : 'un terrain';
  const url = '/?go=' + encodeURIComponent('tournoi:' + t.id);
  let sent = 0;
  // deno-lint-ignore no-explicit-any
  for (const [mine, other] of [[tA, tB], [tB, tA]] as any[]) {
    if (!mine) continue;
    const ids = kind === 'prepare' ? await sideProfiles(supabase, mine) : [mine.p1_profile, mine.p2_profile].filter(Boolean);
    if (kind === 'prepare') {
      sent += await deliver(supabase, ids, 'Prépare-toi : tu joues bientôt',
        `${(d && d.name) || t.name} · contre ${teamLabel(other)}. Tu es dans les prochains à embarquer : reste près des terrains.`, url, null, 'tournoi-' + t.id);
    } else {
      sent += await deliver(supabase, ids, 'Ton match est appelé : ' + where,
        `${(d && d.name) || t.name} · contre ${teamLabel(other)}. Présente-toi au ${where}.`, url, null, 'tournoi-' + t.id);
    }
  }
  console.log(kind === 'prepare' ? 'tournoi prépare-toi' : 'tournoi appel', JSON.stringify({ match: matchId, envois: sent }));
  return json({ sent });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader) return json({ error: 'Non authentifié' }, 401);
    // Appel de service (stripe-webhook) : seulement le courriel de paiement confirmé.
    if (SERVICE_ROLE_KEY && authHeader === 'Bearer ' + SERVICE_ROLE_KEY) {
      const sb = await req.json().catch(() => ({}));
      if (sb && sb.tournament_confirm) return await tournamentConfirm(createClient(SUPABASE_URL, SERVICE_ROLE_KEY), null, '', sb.tournament_confirm);
      return json({ error: 'Non autorisé' }, 403);
    }

    const supabaseAuth = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await supabaseAuth.auth.getUser();
    if (userError || !userData?.user) return json({ error: 'Non authentifié' }, 401);

    const { league_id, league_ids, profile_id, organization_id, profile_ids, audience, category, title, body, url, welcome, inbox, tournament_team_id, kind, match_id, choices, required, tournament_confirm } = await req.json();
    if (tournament_confirm) return await tournamentConfirm(createClient(SUPABASE_URL, SERVICE_ROLE_KEY), userData.user.id, String(userData.user.email || ''), tournament_confirm);
    if (match_id && (kind === 'called' || kind === 'prepare')) return await tournamentCallNotify(createClient(SUPABASE_URL, SERVICE_ROLE_KEY), userData.user.id, String(match_id), String(kind));
    if (tournament_team_id) return await tournamentNotify(createClient(SUPABASE_URL, SERVICE_ROLE_KEY), userData.user.id, String(tournament_team_id), String(kind || ''));
    if (!league_id && !profile_id && !organization_id) return json({ error: 'league_id, profile_id ou organization_id requis' }, 400);

    const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

    let orgId: string | null = null;
    let targetProfileIds: string[] = [];
    let scopedLeagues: string[] = [];

    const orgMode = !!(organization_id && !league_id && !profile_id && audience !== 'admins');
    if (audience === 'admins' && organization_id && !league_id) {
      orgId = organization_id;
    } else if (orgMode) {
      orgId = organization_id;
      const { data: orgLeagues } = await supabase.from('leagues').select('id').eq('organization_id', orgId);
      let leagueIds = (orgLeagues || []).map((l: { id: string }) => l.id);
      // Ligues choisies : seulement celles de cette organisation.
      if (Array.isArray(league_ids) && league_ids.length) {
        const want = new Set(league_ids.map(String));
        leagueIds = leagueIds.filter((id) => want.has(id));
        if (!leagueIds.length) return json({ error: 'Ligue introuvable' }, 404);
        scopedLeagues = leagueIds;
      }
      let linked: string[] = [];
      if (leagueIds.length) {
        const { data: links } = await supabase.from('profile_players').select('profile_id, substitute_id').in('league_id', leagueIds);
        linked = [...new Set(byRole(links || [], audience).map((l) => l.profile_id))];
      }
      if (Array.isArray(profile_ids) && profile_ids.length) {
        const wanted = new Set(profile_ids.map(String));
        linked = linked.filter((id) => wanted.has(id));
      }
      targetProfileIds = linked;
    } else if (profile_id) {
      if (league_id) {
        const { data: league, error: leagueError } = await supabase
          .from('leagues').select('organization_id').eq('id', league_id).single();
        if (leagueError || !league) return json({ error: 'Ligue introuvable' }, 404);
        orgId = league.organization_id;
        const { data: targetLinks } = await supabase
          .from('profile_players').select('id')
          .eq('league_id', league_id).eq('profile_id', profile_id).limit(1);
        if (!targetLinks || !targetLinks.length) return json({ error: 'Ce compte ne fait pas partie de cette ligue' }, 403);
      } else {
        const { data: targetProfile, error: targetError } = await supabase
          .from('profiles').select('id, organization_id').eq('id', profile_id).single();
        if (targetError || !targetProfile) return json({ error: 'Profil introuvable' }, 404);
        orgId = targetProfile.organization_id;
      }
      targetProfileIds = [profile_id];
    } else {
      const { data: league, error: leagueError } = await supabase
        .from('leagues').select('organization_id').eq('id', league_id).single();
      if (leagueError || !league) return json({ error: 'Ligue introuvable' }, 404);
      orgId = league.organization_id;
    }
    if (league_id) scopedLeagues = [league_id];

    const { data: profile, error: profileError } = await supabase
      .from('profiles').select('role, organization_id').eq('id', userData.user.id).single();
    if (profileError || !profile) return json({ error: 'Non autorisé' }, 403);

    // Organisateur de toutes les ligues visées ?
    let organizerOk = false;
    if (scopedLeagues.length) {
      const { data: los } = await supabase.from('league_organizers').select('league_id')
        .eq('profile_id', userData.user.id).in('league_id', scopedLeagues);
      organizerOk = new Set((los || []).map((r: { league_id: string }) => r.league_id)).size === new Set(scopedLeagues).size;
    }

    let authorized = false;
    if (audience === 'admins') {
      if (!league_id && !organization_id) return json({ error: 'league_id ou organization_id requis pour audience=admins' }, 400);
      if (profile.role === 'admin') {
        authorized = profile.organization_id === orgId;
        if (!authorized && orgId) {
          const { data: adminLink } = await supabase
            .from('organization_admins').select('organization_id')
            .eq('profile_id', userData.user.id).eq('organization_id', orgId)
            .maybeSingle();
          authorized = !!adminLink;
        }
      }
      if (!authorized && organizerOk) authorized = true;
      if (!authorized && league_id) {
        const { data: myLink } = await supabase
          .from('profile_players').select('id')
          .eq('league_id', league_id).eq('profile_id', userData.user.id).maybeSingle();
        authorized = !!myLink;
      }
      if (!authorized && !league_id) {
        if (profile.organization_id === orgId) {
          const { data: orgLeagues } = await supabase.from('leagues').select('id').eq('organization_id', orgId);
          const ids = (orgLeagues || []).map((l: { id: string }) => l.id);
          const { data: links } = ids.length
            ? await supabase.from('profile_players').select('id').eq('profile_id', userData.user.id).in('league_id', ids).limit(1)
            : { data: [] };
          authorized = !links || !links.length;
        }
      }
      if (!authorized && league_id) {
        const since = new Date(Date.now() - 5 * 60 * 1000).toISOString();
        const { data: myReq } = await supabase
          .from('join_requests').select('id')
          .eq('league_id', league_id).eq('profile_id', userData.user.id)
          .eq('status', 'pending').gte('created_at', since).maybeSingle();
        authorized = !!myReq;
      }
    } else if (profile_id && profile_id === userData.user.id && !league_id) {
      // Notification de test vers ses propres appareils.
      authorized = true;
    } else if (organizerOk) {
      authorized = true;
    } else {
      if (profile.role !== 'admin') return json({ error: 'Non autorisé' }, 403);
      authorized = profile.organization_id === orgId;
      if (!authorized && orgId) {
        const { data: adminLink } = await supabase
          .from('organization_admins').select('organization_id')
          .eq('profile_id', userData.user.id).eq('organization_id', orgId)
          .maybeSingle();
        authorized = !!adminLink;
      }
    }
    if (!authorized) return json({ error: 'Non autorisé' }, 403);

    if (!profile_id && !orgMode) {
      if (audience === 'admins') {
        // Alertes : seulement les organisateurs de la ligue (ou des ligues de l'organisation pour une
        // alerte d'organisation). Ligue sans organisateur : les admins de l'organisation, pour que
        // l'alerte ne se perde pas.
        const ids = new Set<string>();
        let leagueIds: string[] = [];
        if (league_id) leagueIds = [league_id];
        else {
          const { data: orgLeagues } = await supabase.from('leagues').select('id').eq('organization_id', orgId);
          leagueIds = (orgLeagues || []).map((l: { id: string }) => l.id);
        }
        if (leagueIds.length) {
          const { data: los } = await supabase.from('league_organizers').select('profile_id').in('league_id', leagueIds);
          (los || []).forEach((r: { profile_id: string }) => ids.add(r.profile_id));
        }
        if (!ids.size) {
          const { data: primaryAdmins, error: paError } = await supabase
            .from('profiles').select('id').eq('role', 'admin').eq('organization_id', orgId);
          if (paError) throw paError;
          const { data: secondaryLinks, error: saError } = await supabase
            .from('organization_admins').select('profile_id').eq('organization_id', orgId);
          if (saError) throw saError;
          (primaryAdmins || []).forEach((a: { id: string }) => ids.add(a.id));
          (secondaryLinks || []).forEach((a: { profile_id: string }) => ids.add(a.profile_id));
        }
        targetProfileIds = [...ids];
      } else {
        const { data: links, error: linksError } = await supabase
          .from('profile_players').select('profile_id, substitute_id').eq('league_id', league_id);
        if (linksError) throw linksError;
        targetProfileIds = [...new Set(byRole(links || [], audience).map((l) => l.profile_id))];
      }
    }
    const allTargets = targetProfileIds.slice();
    const finalTitle = title || 'Nouvelle session';
    const finalBody = body || 'Une nouvelle session a été publiée.';
    const finalUrl = safeUrl(url);
    // Préférences (pas de ligne = tout activé). Historique : seul le type désactivé est exclu ;
    // les heures calmes ne bloquent que le téléphone.
    let inboxIds = targetProfileIds.slice();
    const CATS = ['league_sessions', 'league_results', 'league_announce', 'admin_alerts'];
    if (category && CATS.includes(category) && targetProfileIds.length) {
      const { data: prefRows } = await supabase
        .from('notification_prefs').select('*').in('profile_id', targetProfileIds);
      const prefs = new Map<string, Record<string, unknown>>(
        (prefRows || []).map((p: Record<string, unknown>) => [p.profile_id as string, p]));
      const hour = parseInt(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', hour: 'numeric', hour12: false }).format(new Date()), 10) % 24;
      inboxIds = targetProfileIds.filter((id) => { const p = prefs.get(id); return !(p && p[category] === false); });
      targetProfileIds = inboxIds.filter((id) => {
        const p = prefs.get(id);
        if (!p) return true;
        if (p.quiet_enabled) {
          const st = (p.quiet_start as number) ?? 22, en = (p.quiet_end as number) ?? 7;
          const quiet = st <= en ? (hour >= st && hour < en) : (hour >= st || hour < en);
          if (quiet) return false;
        }
        return true;
      });
    }
    // Historique de la cloche (14 jours) — pas pour la notification de test.
    if (inbox !== false && inboxIds.length) {
      const rows = inboxIds.map((id) => ({ profile_id: id, title: finalTitle, body: finalBody, url: finalUrl, kind: category || audience || null }));
      const { error: inboxError } = await supabase.from('notif_inbox').insert(rows);
      if (inboxError) console.error('historique', inboxError.message);
      await supabase.from('notif_inbox').delete().lt('created_at', new Date(Date.now() - 14 * 86400000).toISOString());
    }
    // Annonce d'accueil : affichée à l'ouverture de l'app pour tous les destinataires (14 jours).
    // Avec 2 à 4 choix de réponse et required: true, la réponse est obligatoire et l'annonce reste 45 jours.
    if (welcome === true && (profile.role === 'admin' || organizerOk) && allTargets.length) {
      const { data: me } = await supabase.from('profiles').select('display_name, email').eq('id', userData.user.id).single();
      const author = (me && (me.display_name || String(me.email || '').split('@')[0])) || null;
      const ch = Array.isArray(choices) ? [...new Set(choices.map((c: unknown) => String(c || '').trim().slice(0, 80)).filter(Boolean))].slice(0, 4) : [];
      const ask = required === true && ch.length >= 2;
      const row: Record<string, unknown> = {
        organization_id: orgId, title: finalTitle, body: finalBody, author_name: author,
        created_by: userData.user.id, target_profiles: allTargets,
      };
      if (ask) { row.choices = ch; row.required = true; row.expires_at = new Date(Date.now() + 45 * 86400000).toISOString(); }
      const { error: wErr } = await supabase.from('welcome_announcements').insert(row);
      if (wErr) console.error('annonce accueil', wErr.message);
      await supabase.from('welcome_announcements').delete().lt('expires_at', new Date().toISOString());
    }
    if (targetProfileIds.length === 0) {
      console.log('envoi', JSON.stringify({ league_id, league_ids: league_ids || null, profile_id: profile_id || null, audience: audience || 'tous', category: category || null, organisateur: organizerOk, destinataires: 0, historique: inboxIds.length }));
      return json({ sent: 0, total: 0, recipients: allTargets.length });
    }

    const { data: subs, error: subsError } = await supabase
      .from('push_subscriptions').select('*').in('profile_id', targetProfileIds);
    if (subsError) throw subsError;

    const payload = JSON.stringify({ title: finalTitle, body: finalBody, url: finalUrl });

    let sent = 0;
    const staleIds: string[] = [];
    const failures: string[] = [];

    await Promise.all((subs || []).map(async (s: { id: string; endpoint: string; p256dh: string; auth: string; created_at?: string }) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          payload,
          { TTL: 86400, urgency: 'high' },
        );
        sent++;
      } catch (e) {
        const statusCode = (e as { statusCode?: number })?.statusCode;
        const host = (() => { try { return new URL(s.endpoint).host; } catch { return '?'; } })();
        failures.push(host + ' ' + (statusCode || '?') + ' ' + String((e as { body?: string })?.body || (e as Error)?.message || '').slice(0, 120));
        if (staleSub(e, s)) {
          staleIds.push(s.id);
        } else {
          console.error('Erreur envoi push', e);
        }
      }
    }));

    if (staleIds.length) {
      await supabase.from('push_subscriptions').delete().in('id', staleIds);
    }

    console.log('envoi', JSON.stringify({ league_id, league_ids: league_ids || null, profile_id: profile_id || null, audience: audience || 'tous', category: category || null, organisateur: organizerOk, destinataires: targetProfileIds.length, historique: inboxIds.length, appareils: (subs || []).length, envoyes: sent, echecs: failures, retires: staleIds.length }));
    return json({ sent, total: (subs || []).length, recipients: allTargets.length });
  } catch (e) {
    console.error(e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
