// Edge Function Supabase : payer une inscription de tournoi par carte, directement au centre.
// La page de paiement Stripe est créée dans le compte Stripe du centre :
//   - centre connecté avec « Se connecter avec Stripe » (org_stripe_accounts) : clé de la plateforme Dinkeo
//     + en-tête Stripe-Account (paiement direct au centre, sans commission) ;
//   - ancien branchement par clé du centre (org_stripe_keys), encore accepté.
// L'argent et les frais Stripe sont chez le centre ; Dinkeo ne reçoit rien.
// POST { action: 'pay', team_id, return_url } → { url } : page de paiement Stripe.
// POST { action: 'sync', team_id } → { paid } : relit chez Stripe les paiements en attente de l'équipe
//   (filet de sécurité si l'avis automatique de Stripe n'est pas encore arrivé).
// Le montant est toujours recalculé ici, à partir des prix du tournoi (jamais envoyé par l'app).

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
// deno-lint-ignore no-explicit-any
export function teamLines(pay: any, team: any) {
  if (!pay) return [];
  const a = parseFloat(pay.amount) > 0 ? parseFloat(pay.amount) : 0, b = parseFloat(pay.amount_nm) > 0 ? parseFloat(pay.amount_nm) : 0;
  const amount = a || b; if (!amount) return [];
  const dual = !!(a && b && a !== b), unit = pay.unit === 'player' ? 'player' : 'team';
  const solo = !team.p2_name;
  const payers = unit === 'player' && !solo ? [team.member, team.member2] : [team.member];
  const lines: { label: string; cents: number; qty: number }[] = [];
  for (const m of payers) {
    const price = !dual ? amount : (m === false ? (b || amount) : amount);
    const label = !dual ? '' : (m === false ? 'non-membre' : 'membre');
    const cents = Math.round(price * 100);
    const g = lines.find((x) => x.label === label && x.cents === cents);
    if (g) g.qty++; else lines.push({ label, cents, qty: 1 });
  }
  return lines;
}

// Paiement confirmé : on note le paiement et l'équipe passe à « Payé ».
// deno-lint-ignore no-explicit-any
async function markPaid(admin: any, sessionId: string) {
  const { data: p } = await admin.from('tournament_payments').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('checkout_session_id', sessionId).neq('status', 'paid').select('team_id').maybeSingle();
  const teamId = p && p.team_id;
  if (teamId) await admin.from('tournament_teams').update({ paid: true, paid_at: new Date().toISOString(), paid_by: 'Carte (Stripe)' }).eq('id', teamId).eq('paid', false);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const body = await req.json().catch(() => ({}));
    const teamId = String(body.team_id || '');
    const user = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } } });
    const { data: u } = await user.auth.getUser();
    const uid = u && u.user && u.user.id;
    if (!uid) return json({ error: 'Connecte-toi pour payer.' }, 401);
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data: team } = await admin.from('tournament_teams').select('*').eq('id', teamId).maybeSingle();
    if (!team || (team.p1_profile !== uid && team.p2_profile !== uid)) return json({ error: 'Inscription introuvable.' }, 404);

    if (body.action === 'sync') {
      const { data: pend } = await admin.from('tournament_payments').select('checkout_session_id, organization_id, stripe_account_id').eq('team_id', teamId).eq('status', 'pending');
      for (const p of pend || []) {
        let d: Dest | null = null;
        if (/^acct_/.test(p.stripe_account_id || '')) d = PLATFORM_KEY ? { key: PLATFORM_KEY, account: p.stripe_account_id } : null;
        else {
          const { data: k } = await admin.from('org_stripe_keys').select('secret_key').eq('organization_id', p.organization_id).maybeSingle();
          d = k ? { key: k.secret_key } : null;
        }
        if (!d) continue;
        const s = await stripe('GET', '/checkout/sessions/' + p.checkout_session_id, null, d);
        if (s.payment_status === 'paid') await markPaid(admin, p.checkout_session_id);
        else if (s.status === 'expired') await admin.from('tournament_payments').update({ status: 'expired' }).eq('checkout_session_id', p.checkout_session_id);
      }
      const { data: t2 } = await admin.from('tournament_teams').select('paid').eq('id', teamId).maybeSingle();
      return json({ paid: !!(t2 && t2.paid) });
    }

    if (body.action !== 'pay') return json({ error: 'Action inconnue.' }, 400);
    if (team.paid) return json({ error: 'Cette inscription est déjà payée.' }, 409);
    if (team.status !== 'registered') return json({ error: 'Le paiement se fait une fois l\'inscription confirmée (pas en liste d\'attente).' }, 409);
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
    const lines = teamLines(pay, team);
    if (!lines.length) return json({ error: 'Aucun montant à payer.' }, 409);
    const { data: div } = await admin.from('tournament_divisions').select('name').eq('id', team.division_id).maybeSingle();
    const what = `${t.name} · ${(div && div.name) || 'Inscription'}`;
    const back = safeReturn(body.return_url);
    // deno-lint-ignore no-explicit-any
    const line_items: Record<string, any> = {};
    lines.forEach((l, i) => {
      line_items[i] = { quantity: l.qty, price_data: { currency: 'cad', unit_amount: l.cents, product_data: { name: what + (l.label ? ` (${l.label})` : ''), description: team.p2_name ? `${team.p1_name} et ${team.p2_name}` : team.p1_name } } };
    });
    const session = await stripe('POST', '/checkout/sessions', {
      mode: 'payment', locale: 'fr-CA', line_items,
      success_url: back + (back.indexOf('?') === -1 ? '?' : '&') + 'paye=' + teamId,
      cancel_url: back,
      customer_email: (u.user && u.user.email) || undefined,
      client_reference_id: teamId,
      metadata: { team_id: teamId, tournament_id: t.id },
      payment_intent_data: { description: what, metadata: { team_id: teamId, tournament_id: t.id } },
    }, dest);
    const cents = lines.reduce((s, l) => s + l.cents * l.qty, 0);
    const { error } = await admin.from('tournament_payments').insert({ tournament_id: t.id, team_id: teamId, organization_id: t.organization_id, stripe_account_id: label, checkout_session_id: session.id, amount_cents: cents, payer_profile: uid });
    if (error) return json({ error: 'Enregistrement impossible : ' + error.message }, 500);
    return json({ url: session.url });
  } catch (e) {
    return json({ error: (e as Error).message || 'Erreur' }, 500);
  }
});
