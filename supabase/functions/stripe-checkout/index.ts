// Edge Function Supabase : payer une inscription de tournoi par carte, directement au centre.
// La page de paiement Stripe est créée dans le compte Stripe du centre :
//   - centre connecté avec « Se connecter avec Stripe » (org_stripe_accounts) : clé de la plateforme Dinkeo
//     + en-tête Stripe-Account (paiement direct au centre, sans commission) ;
//   - ancien branchement par clé du centre (org_stripe_keys), encore accepté.
// L'argent et les frais Stripe sont chez le centre ; Dinkeo ne reçoit rien.
// POST { action: 'pay', team_id | team_ids: [...], return_url } → { url } : page de paiement Stripe.
//   Plusieurs inscriptions du même tournoi (plusieurs catégories) peuvent être payées en un seul paiement :
//   une ligne par joueur et par catégorie (nom, tarif, rabais), et toutes passent à « Payé » ensemble.
// POST { action: 'sync', team_id } → { paid } : relit chez Stripe les paiements en attente de l'équipe
//   (filet de sécurité si l'avis automatique de Stripe n'est pas encore arrivé).
// Le montant est toujours recalculé ici, à partir des prix du tournoi (jamais envoyé par l'app).
// Si le tournoi a pay.tax, Stripe ajoute la TPS et la TVQ au total ; amount_cents reste le montant avant taxes.

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const PLATFORM_KEY = (Deno.env.get('STRIPE_SECRET_KEY') || '').trim();
const LIVE = /^(sk|rk)_live_/.test(PLATFORM_KEY);

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
function json(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } }); }

function enc(obj: Record<string, unknown>, prefix = '', out: string[] = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') enc(v as Record<string, unknown>, key, out);
    else out.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(v)));
  }
  return out.join('&');
}
// Qui paie-t-on : { key } (clé du centre) ou { key: clé plateforme, account: acct_… } (centre connecté).
type Dest = { key: string; account?: string };
async function stripe(method: string, path: string, params: Record<string, unknown> | null, d: Dest) {
  const headers: Record<string, string> = { Authorization: 'Bearer ' + d.key, 'Content-Type': 'application/x-www-form-urlencoded' };
  if (d.account) headers['Stripe-Account'] = d.account;
  const r = await fetch('https://api.stripe.com/v1' + path, {
    method,
    headers,
    body: method === 'GET' ? undefined : enc(params || {}),
  });
  const data = await r.json();
  if (!r.ok) throw new Error((data && data.error && data.error.message) || 'Erreur Stripe');
  return data;
}
function safeReturn(u: unknown) {
  const s = String(u || '');
  return /^https:\/\/(www\.)?dinkeo\.ca(\/|$)/.test(s) || /^https:\/\/quentinqc\.github\.io\//.test(s) ? s : 'https://dinkeo.ca/';
}

// Mêmes règles que l'app (tournPay, tournPrice, trPayers) : prix membre / non-membre, par équipe ou par joueur.
// Rabais multi-catégories (même calcul que l'app : tournMultiNorm / tournPrice).
// deno-lint-ignore no-explicit-any
export function multiNorm(mu: any) {
  if (!mu || !mu.on) return null;
  const n = (v: unknown) => { const x = parseFloat(String(v)); return x > 0 ? Math.round(x * 100) / 100 : null; };
  if (mu.mode === 'pct') {
    const p2 = n(mu.pct2), p3 = n(mu.pct3);
    if (!p2 || p2 >= 100) return null;
    return { mode: 'pct', pct2: p2, pct3: p3 && p3 < 100 ? p3 : null } as const;
  }
  const p2 = n(mu.p2); if (!p2) return null;
  return { mode: 'price', p2, p2_nm: n(mu.p2_nm), p3: n(mu.p3), p3_nm: n(mu.p3_nm) } as const;
}
// Prix en simple (même calcul que l'app : tournPay) : { amount, amount_nm } ou null (même prix que les autres).
// deno-lint-ignore no-explicit-any
export function singleNorm(sg: any) {
  if (!sg) return null;
  const sa = parseFloat(sg.amount) > 0 ? parseFloat(sg.amount) : 0, sb = parseFloat(sg.amount_nm) > 0 ? parseFloat(sg.amount_nm) : 0;
  return sa || sb ? { amount: sa || sb, amount_nm: sb || sa } : null;
}
// Prix d'un joueur, en cents, selon son tarif et son rang de catégorie (1 = plein prix).
// sgl : joueur d'une catégorie en simple (prix en simple s'il est réglé).
// deno-lint-ignore no-explicit-any
export function playerCents(pay: any, m: unknown, rank: number, sgl = false): number {
  const a = parseFloat(pay.amount) > 0 ? parseFloat(pay.amount) : 0, b = parseFloat(pay.amount_nm) > 0 ? parseFloat(pay.amount_nm) : 0;
  const amount = a || b; if (!amount) return 0;
  const dual = !!(a && b && a !== b);
  const sp = sgl ? singleNorm(pay.single) : null, A = sp ? sp.amount : amount, B = sp ? sp.amount_nm : b;
  const base = !dual ? A : (m === false ? (B || A) : A);
  const baseC = Math.round(base * 100);
  const mu = multiNorm(pay.multi); if (!mu || !(rank > 1)) return baseC;
  if (mu.mode === 'pct') { const pc = rank >= 3 && mu.pct3 ? mu.pct3 : mu.pct2; return Math.round(baseC * (100 - pc) / 100); }
  const nm = dual && m === false;
  const p2 = nm && mu.p2_nm ? mu.p2_nm : mu.p2, p3 = nm ? mu.p3_nm : mu.p3;
  const px = Math.round((rank >= 3 && p3 ? p3 : p2) * 100);
  return sp ? Math.min(px, baseC) : px;
}
// Lignes de paiement d'une équipe : [{ label, cents, qty }]. ranks = rang de catégorie de chaque joueur.
// deno-lint-ignore no-explicit-any
export function teamLines(pay: any, team: any, ranks: number[] = [1, 1], singles = false) {
  if (!pay) return [];
  const a = parseFloat(pay.amount) > 0 ? parseFloat(pay.amount) : 0, b = parseFloat(pay.amount_nm) > 0 ? parseFloat(pay.amount_nm) : 0;
  const amount = a || b; if (!amount) return [];
  const dual = !!(a && b && a !== b), multi = !!multiNorm(pay.multi), unit = pay.unit === 'player' || multi ? 'player' : 'team';
  const solo = !team.p2_name, sgl = solo && singles;
  const payers = unit === 'player' && !solo ? [team.member, team.member2] : [team.member];
  // Une ligne par joueur (prix par joueur), ou une seule ligne pour l'équipe (prix par équipe), avec le nom.
  const lines: { label: string; cents: number; qty: number; who: string }[] = [];
  payers.forEach((m, i) => {
    const r = multi ? (ranks[i] || 1) : 1;
    const cents = playerCents(pay, m, r, sgl), full = playerCents(pay, m, 1, sgl);
    const who = unit === 'player' || solo ? String((i ? team.p2_name : team.p1_name) || 'Joueur') : `${team.p1_name} et ${team.p2_name}`;
    const rank = !multi ? '' : r > 1 && cents < full ? `rabais ${r}e catégorie, au lieu de ${(full / 100).toFixed(2).replace('.', ',')} $` : '1re catégorie, plein prix';
    const label = [dual ? (m === false ? 'non-membre' : 'membre') : '', rank].filter(Boolean).join(' · ');
    lines.push({ label, cents, qty: 1, who });
  });
  return lines;
}

// Inscriptions couvertes par un paiement : toutes celles du paiement groupé, sinon la seule équipe.
// deno-lint-ignore no-explicit-any
export function paymentTeams(p: any): string[] {
  const ids = Array.isArray(p && p.team_ids) && p.team_ids.length ? p.team_ids : (p && p.team_id ? [p.team_id] : []);
  return ids.filter((x: unknown, i: number, a: unknown[]) => typeof x === 'string' && a.indexOf(x) === i);
}
// Paiement confirmé : on note le paiement et chaque inscription couverte passe à « Payé ».
// Une inscription déjà payée (autre paiement, ou argent comptant) n'est pas comptée deux fois :
// le montant reçu en trop est noté sur l'équipe (dup_paid_cents) pour que l'organisateur le rembourse.
// deno-lint-ignore no-explicit-any
export async function markPaid(admin: any, sessionId: string) {
  const { data: p } = await admin.from('tournament_payments').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('checkout_session_id', sessionId).neq('status', 'paid').select('team_id, team_ids, team_cents, amount_cents, balance_ids').maybeSingle();
  const ids = paymentTeams(p);
  if (!ids.length) return;
  const bal: string[] = Array.isArray(p.balance_ids) ? p.balance_ids : [];
  const { data: rows } = await admin.from('tournament_teams').select('id, paid, paid_cents, dup_paid_cents').in('id', ids);
  for (const id of ids) {
    // deno-lint-ignore no-explicit-any
    const x = (rows || []).find((r: any) => r.id === id); if (!x) continue;
    const tc0 = p && p.team_cents && typeof p.team_cents === 'object' ? Number(p.team_cents[id]) : NaN;
    const tc = tc0 > 0 ? Math.round(tc0) : (ids.length === 1 ? Number(p.amount_cents) || 0 : 0);
    if (x.paid && bal.indexOf(id) === -1) {
      await admin.from('tournament_teams').update({ dup_paid_cents: (Number(x.dup_paid_cents) || 0) + tc }).eq('id', id);
      console.log('paiement en double', JSON.stringify({ session: sessionId, team: id, cents: tc }));
      continue;
    }
    const patch: Record<string, unknown> = { paid: true, paid_cents: (Number(x.paid_cents) || 0) + tc };
    if (!x.paid) { patch.paid_at = new Date().toISOString(); patch.paid_by = 'Carte (Stripe)'; }
    await admin.from('tournament_teams').update(patch).eq('id', id);
  }
}
// Taxes du Québec ajoutées à la caisse (case « Ajouter la TPS et la TVQ au paiement » du tournoi) :
// deux taux (TPS 5 %, TVQ 9,975 %), créés une seule fois dans le compte Stripe du centre, puis réutilisés.
const QC_RATES = [
  { key: 'tps', display_name: 'TPS', percentage: 5, tax_type: 'gst', jurisdiction: 'Canada' },
  { key: 'tvq', display_name: 'TVQ', percentage: 9.975, tax_type: 'qst', jurisdiction: 'Québec' },
];
async function qcTaxRates(d: Dest): Promise<string[]> {
  const list = await stripe('GET', '/tax_rates?active=true&limit=100', null, d);
  const out: string[] = [];
  for (const r of QC_RATES) {
    // deno-lint-ignore no-explicit-any
    const found = ((list && list.data) || []).find((x: any) => x.metadata && x.metadata.dinkeo === r.key && !x.inclusive && Number(x.percentage) === r.percentage);
    if (found) { out.push(found.id); continue; }
    const c = await stripe('POST', '/tax_rates', { display_name: r.display_name, percentage: r.percentage, inclusive: false, country: 'CA', state: 'QC', jurisdiction: r.jurisdiction, tax_type: r.tax_type, metadata: { dinkeo: r.key } }, d);
    out.push(c.id);
  }
  return out;
}
// Compte Stripe d'un paiement déjà enregistré.
// deno-lint-ignore no-explicit-any
async function destOf(admin: any, p: any): Promise<Dest | null> {
  if (/^acct_/.test(p.stripe_account_id || '')) return PLATFORM_KEY ? { key: PLATFORM_KEY, account: p.stripe_account_id } : null;
  const { data: k } = await admin.from('org_stripe_keys').select('secret_key').eq('organization_id', p.organization_id).maybeSingle();
  return k ? { key: k.secret_key } : null;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const body = await req.json().catch(() => ({}));
    const wanted: string[] = (Array.isArray(body.team_ids) && body.team_ids.length ? body.team_ids : [body.team_id])
      .map((x: unknown) => String(x || '')).filter((x: string, i: number, a: string[]) => /^[0-9a-f-]{36}$/i.test(x) && a.indexOf(x) === i);
    if (!wanted.length) return json({ error: 'Inscription introuvable.' }, 404);
    if (wanted.length > 10) return json({ error: 'Trop d\'inscriptions dans un même paiement.' }, 400);
    const teamId = wanted[0];
    const user = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } } });
    const { data: u } = await user.auth.getUser();
    const uid = u && u.user && u.user.id;
    if (!uid) return json({ error: 'Connecte-toi pour payer.' }, 401);
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data: team } = await admin.from('tournament_teams').select('*').eq('id', teamId).maybeSingle();
    if (!team || (team.p1_profile !== uid && team.p2_profile !== uid)) return json({ error: 'Inscription introuvable.' }, 404);

    if (body.action === 'sync') {
      const { data: pend } = await admin.from('tournament_payments').select('checkout_session_id, organization_id, stripe_account_id').or(`team_id.eq.${teamId},team_ids.cs.{${teamId}}`).eq('status', 'pending');
      for (const p of pend || []) {
        const d = await destOf(admin, p);
        if (!d) continue;
        const s = await stripe('GET', '/checkout/sessions/' + p.checkout_session_id, null, d);
        if (s.payment_status === 'paid') await markPaid(admin, p.checkout_session_id);
        else if (s.status === 'expired') await admin.from('tournament_payments').update({ status: 'expired' }).eq('checkout_session_id', p.checkout_session_id);
      }
      const { data: t2 } = await admin.from('tournament_teams').select('paid').eq('id', teamId).maybeSingle();
      return json({ paid: !!(t2 && t2.paid) });
    }

    if (body.action !== 'pay') return json({ error: 'Action inconnue.' }, 400);
    // Toutes les inscriptions demandées : à moi, du même tournoi, confirmées et pas encore payées.
    const { data: teamRows } = await admin.from('tournament_teams').select('*').in('id', wanted);
    // deno-lint-ignore no-explicit-any
    const teams: any[] = wanted.map((id) => (teamRows || []).find((x: any) => x.id === id)).filter(Boolean);
    if (teams.length !== wanted.length || teams.some((x) => (x.p1_profile !== uid && x.p2_profile !== uid) || x.tournament_id !== team.tournament_id)) return json({ error: 'Inscription introuvable.' }, 404);
    const alreadyPaid = wanted.length > 1 ? 'Une de ces inscriptions est déjà payée. Recharge la page.' : 'Cette inscription est déjà payée.';
    if (teams.some((x) => x.status !== 'registered')) return json({ error: 'Le paiement se fait une fois l\'inscription confirmée (pas en liste d\'attente).' }, 409);
    const { data: t } = await admin.from('tournaments').select('id, name, organization_id, settings').eq('id', team.tournament_id).maybeSingle();
    const pay = t && t.settings && t.settings.pay;
    if (!t || !pay || !pay.stripe) return json({ error: 'Ce tournoi n\'accepte pas le paiement par carte.' }, 409);
    let dest: Dest | null = null, label = '';
    const { data: con } = await admin.from('org_stripe_accounts').select('stripe_account_id, livemode').eq('organization_id', t.organization_id).maybeSingle();
    if (con && PLATFORM_KEY && !!con.livemode === LIVE) { dest = { key: PLATFORM_KEY, account: con.stripe_account_id }; label = con.stripe_account_id; }
    else {
      const { data: acct } = await admin.from('org_stripe_keys').select('secret_key, key_last4, webhook_secret').eq('organization_id', t.organization_id).maybeSingle();
      if (acct && acct.webhook_secret) { dest = { key: acct.secret_key }; label = 'cle …' + acct.key_last4; }
    }
    if (!dest) return json({ error: 'Le compte Stripe du centre n\'est pas encore connecté.' }, 409);
    const { data: divs } = await admin.from('tournament_divisions').select('id, name, format, singles').in('id', teams.map((x) => x.division_id));
    // deno-lint-ignore no-explicit-any
    const divName = (id: string) => { const d = (divs || []).find((x: any) => x.id === id); return (d && d.name) || 'Inscription'; };
    const what = teams.length > 1 ? `${t.name} · ${teams.length} catégories` : `${t.name} · ${divName(team.division_id)}`;
    const back = safeReturn(body.return_url);
    // Une ou plusieurs lignes par inscription (prix membre / non-membre), nommées par catégorie.
    // deno-lint-ignore no-explicit-any
    const line_items: Record<string, any> = {};
    let n = 0, cents = 0;
    const teamCents: Record<string, number> = {};
    const balanceIds: string[] = [];
    const multi = !!multiNorm(pay.multi);
    const taxed = pay.tax === true;
    const taxRates = taxed ? await qcTaxRates(dest) : null;
    for (const x of teams) {
      // Rabais multi-catégories : rang de catégorie de chaque joueur, calculé par la base.
      let ranks = [1, 1];
      if (multi) { const { data: rk } = await admin.rpc('tournament_team_ranks', { p_team: x.id }); if (Array.isArray(rk)) ranks = rk; }
      // deno-lint-ignore no-explicit-any
      const dv = (divs || []).find((d: any) => d.id === x.division_id);
      let ls = teamLines(pay, x, ranks, !!(dv && dv.singles && dv.format !== 'rotation'));
      if (!ls.length) return json({ error: 'Aucun montant à payer.' }, 409);
      // Déjà payé en partie (tarif corrigé, ou rang de catégorie changé après le paiement) : on ne fait payer que le solde.
      const credit = Number(x.paid_cents) > 0 ? Math.round(Number(x.paid_cents)) : 0;
      if (x.paid && !credit) return json({ error: alreadyPaid }, 409);
      if (credit) {
        const bal = ls.reduce((s, l) => s + l.cents * l.qty, 0) - credit;
        if (bal <= 0) return json({ error: x.paid ? alreadyPaid : 'Aucun solde à payer.' }, 409);
        ls = [{ label: 'solde à payer (tarif ou rang de catégorie modifié)', cents: bal, qty: 1, who: x.p2_name ? `${x.p1_name} et ${x.p2_name}` : x.p1_name }];
        balanceIds.push(x.id);
      }
      for (const l of ls) {
        line_items[n++] = { quantity: l.qty, tax_rates: taxRates || undefined, price_data: { currency: 'cad', unit_amount: l.cents, product_data: { name: `${divName(x.division_id)} · ${l.who}`, description: [t.name, l.label ? l.label.charAt(0).toUpperCase() + l.label.slice(1) : ''].filter(Boolean).join(' · ') } } };
        cents += l.cents * l.qty;
        teamCents[x.id] = (teamCents[x.id] || 0) + l.cents * l.qty;
      }
    }
    const ids = teams.map((x) => x.id);
    // Une page de paiement est déjà ouverte pour ces inscriptions : on la réutilise (même montant), sinon on la
    // ferme chez Stripe avant d'en créer une nouvelle. Un paiement déjà passé est pris en compte tout de suite.
    const { data: open } = await admin.from('tournament_payments').select('checkout_session_id, organization_id, stripe_account_id, team_id, team_ids, amount_cents')
      .or(ids.map((id) => `team_id.eq.${id},team_ids.cs.{${id}}`).join(',')).eq('status', 'pending');
    const sameSet = (p: { team_id?: string; team_ids?: string[] }) => { const a = paymentTeams(p).slice().sort().join(','); return a === ids.slice().sort().join(','); };
    for (const p of open || []) {
      const d = await destOf(admin, p);
      if (!d) continue;
      let s;
      try { s = await stripe('GET', '/checkout/sessions/' + p.checkout_session_id, null, d); } catch (_) { continue; }
      if (s.payment_status === 'paid') { await markPaid(admin, p.checkout_session_id); return json({ error: 'Ce paiement vient d\'être reçu. Recharge la page.' }, 409); }
      const sTaxed = !!(s.total_details && Number(s.total_details.amount_tax) > 0);
      if (s.status === 'open' && sameSet(p) && Number(p.amount_cents) === cents && sTaxed === taxed && s.url) return json({ url: s.url });
      if (s.status === 'open') { try { await stripe('POST', '/checkout/sessions/' + p.checkout_session_id + '/expire', {}, d); } catch (_) { /* déjà fermée */ } }
      await admin.from('tournament_payments').update({ status: 'expired' }).eq('checkout_session_id', p.checkout_session_id).eq('status', 'pending');
    }
    const base = {
      mode: 'payment', locale: 'fr-CA', line_items,
      success_url: back + (back.indexOf('?') === -1 ? '?' : '&') + 'paye=' + teamId,
      cancel_url: back,
      customer_email: (u.user && u.user.email) || undefined,
      client_reference_id: teamId,
      metadata: { team_id: teamId, team_ids: ids.join(','), tournament_id: t.id },
      payment_intent_data: { description: what, metadata: { team_id: teamId, team_ids: ids.join(','), tournament_id: t.id } },
    };
    // Facture Stripe après le paiement (nom du centre, numéros de taxes réglés dans son compte Stripe, une ligne par joueur),
    // envoyée au joueur par Stripe. Si Stripe refuse l'option, la page de paiement s'ouvre quand même, sans facture.
    const invoice = {
      enabled: true,
      invoice_data: {
        description: what,
        footer: 'Merci de votre participation. Inscription faite avec Dinkeo.',
        metadata: { team_id: teamId, team_ids: ids.join(','), tournament_id: t.id },
      },
    };
    let session;
    try { session = await stripe('POST', '/checkout/sessions', Object.assign({}, base, { invoice_creation: invoice }), dest); }
    catch (e) {
      console.error('facture Stripe refusée, paiement sans facture', (e as Error).message);
      session = await stripe('POST', '/checkout/sessions', base, dest);
    }
    const { error } = await admin.from('tournament_payments').insert({ tournament_id: t.id, team_id: teamId, team_ids: ids, organization_id: t.organization_id, stripe_account_id: label, checkout_session_id: session.id, amount_cents: cents, team_cents: teamCents, balance_ids: balanceIds.length ? balanceIds : null, payer_profile: uid });
    if (error) return json({ error: 'Enregistrement impossible : ' + error.message }, 500);
    return json({ url: session.url });
  } catch (e) {
    return json({ error: (e as Error).message || 'Erreur' }, 500);
  }
});
