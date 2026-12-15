// Edge Function Supabase : avis de paiement de Stripe.
// Deux adresses :
//   stripe-webhook?connect=1 : point de terminaison « comptes connectés » de la plateforme Dinkeo (créé par stripe-connect),
//     secret dans app_secrets ; l'avis porte le compte du centre (event.account), qui doit être celui du paiement ;
//   stripe-webhook?org=<organisation> : ancien branchement par clé du centre (secret dans org_stripe_keys).
// Vérifie la signature Stripe, puis :
//   checkout.session.completed (payé) / async_payment_succeeded → l'inscription (ou toutes celles d'un paiement groupé) passe à « Payé »,
//     et le joueur reçoit le courriel « Inscription confirmée et payée » (send-session-notification) ;
//   checkout.session.expired → paiement abandonné ;
//   account.application.deauthorized → le centre a retiré l'accès à Dinkeo dans Stripe : il n'est plus connecté.
// Appelée par Stripe, sans compte Dinkeo : la signature remplace la connexion (verify_jwt désactivé).

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const LIVE = /^(sk|rk)_live_/.test((Deno.env.get('STRIPE_SECRET_KEY') || '').trim());

// Copie de stripe-checkout (paymentTeams, markPaid) : garder les deux pareilles.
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
// Demande à send-session-notification le courriel de confirmation du paiement (montant réel payé, taxes comprises).
// deno-lint-ignore no-explicit-any
async function confirmMail(obj: any) {
  try {
    const r = await fetch(SUPABASE_URL.replace(/\/$/, '') + '/functions/v1/send-session-notification', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + SERVICE_ROLE_KEY, apikey: SERVICE_ROLE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ tournament_confirm: { state: 'paid', session_id: String(obj.id || ''), total_cents: Number(obj.amount_total) || 0 } }),
    });
    if (!r.ok) console.error('courriel de confirmation', r.status, await r.text());
  } catch (e) {
    console.error('courriel de confirmation', e);
  }
}
function hex(buf: ArrayBuffer) { return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join(''); }
function same(a: string, b: string) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }
// En-tête Stripe-Signature : t=horodatage,v1=signature (HMAC-SHA256 de « t.corps »). Tolérance : 5 minutes.
export async function verify(payload: string, header: string, secret: string, now = Date.now()) {
  const parts = header.split(',').map((x) => x.split('='));
  const t = (parts.find((p) => p[0] === 't') || [])[1];
  const sigs = parts.filter((p) => p[0] === 'v1').map((p) => p[1]);
  if (!t || !sigs.length || !secret) return false;
  if (Math.abs(now / 1000 - parseInt(t, 10)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(t + '.' + payload)));
  return sigs.some((s) => same(s, mac));
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('ok');
  const q = new URL(req.url).searchParams;
  const connect = q.get('connect') === '1', org = q.get('org') || '';
  if (!connect && !/^[0-9a-f-]{36}$/i.test(org)) return new Response('Centre inconnu', { status: 400 });
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  let secret = '';
  if (connect) {
    const { data: s } = await admin.from('app_secrets').select('value').eq('key', 'stripe_connect_webhook_' + (LIVE ? 'live' : 'test')).maybeSingle();
    secret = (s && s.value) || '';
  } else {
    const { data: k } = await admin.from('org_stripe_keys').select('webhook_secret').eq('organization_id', org).maybeSingle();
    secret = (k && k.webhook_secret) || '';
  }
  const payload = await req.text();
  if (!(await verify(payload, req.headers.get('Stripe-Signature') || '', secret))) return new Response('Signature invalide', { status: 400 });
  const ev = JSON.parse(payload);
  const obj = ev.data && ev.data.object;
  // deno-lint-ignore no-explicit-any
  const mine = (p: any) => connect ? !!ev.account && p.stripe_account_id === ev.account : p.organization_id === org;
  try {
    if ((ev.type === 'checkout.session.completed' && obj.payment_status === 'paid') || ev.type === 'checkout.session.async_payment_succeeded') {
      // Le paiement doit appartenir à ce centre.
      const { data: p } = await admin.from('tournament_payments').select('organization_id, stripe_account_id, status').eq('checkout_session_id', obj.id).maybeSingle();
      // Paiement groupé : toutes les inscriptions couvertes passent à « Payé » ; une inscription déjà payée
      // n'est pas comptée deux fois (montant en trop noté pour remboursement, voir markPaid).
      if (p && mine(p) && p.status !== 'paid') await markPaid(admin, obj.id);
      // Courriel « Inscription confirmée et payée » au joueur : envoyé seulement ici, quand Stripe confirme
      // (même si l'app a déjà vu le paiement au retour). Un échec n'empêche jamais la réponse à Stripe.
      if (p && mine(p)) await confirmMail(obj);
    } else if (ev.type === 'checkout.session.expired') {
      const { data: p } = await admin.from('tournament_payments').select('organization_id, stripe_account_id').eq('checkout_session_id', obj.id).maybeSingle();
      if (p && mine(p)) await admin.from('tournament_payments').update({ status: 'expired' }).eq('checkout_session_id', obj.id).eq('status', 'pending');
    } else if (connect && ev.type === 'account.application.deauthorized' && ev.account) {
      await admin.from('org_stripe_accounts').delete().eq('stripe_account_id', ev.account);
    }
  } catch (e) {
    console.error('stripe-webhook', e);
    return new Response('Erreur', { status: 500 });
  }
  return new Response(JSON.stringify({ received: true }), { headers: { 'Content-Type': 'application/json' } });
});
