// Edge Function Supabase : avis automatiques de Stripe (point de terminaison « comptes connectés »).
// Vérifie la signature Stripe (STRIPE_WEBHOOK_SECRET), puis :
//   checkout.session.completed / async_payment_succeeded (payé) → l'inscription passe à « Payé » ;
//   checkout.session.expired → paiement abandonné ;
//   account.updated → état du compte Stripe du centre (prêt à recevoir des paiements ou non).
// Appelée par Stripe, sans compte Dinkeo : la signature remplace la connexion (verify_jwt désactivé).

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const WEBHOOK_SECRET = Deno.env.get('STRIPE_WEBHOOK_SECRET') || '';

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
  const payload = await req.text();
  if (!(await verify(payload, req.headers.get('Stripe-Signature') || '', WEBHOOK_SECRET))) return new Response('Signature invalide', { status: 400 });
  const ev = JSON.parse(payload);
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const obj = ev.data && ev.data.object;
  try {
    if ((ev.type === 'checkout.session.completed' && obj.payment_status === 'paid') || ev.type === 'checkout.session.async_payment_succeeded') {
      // Le paiement doit venir du compte du centre noté au moment de créer la page de paiement.
      const { data: p } = await admin.from('tournament_payments').select('team_id, stripe_account_id, status').eq('checkout_session_id', obj.id).maybeSingle();
      if (p && p.stripe_account_id === ev.account && p.status !== 'paid') {
        await admin.from('tournament_payments').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('checkout_session_id', obj.id);
        if (p.team_id) await admin.from('tournament_teams').update({ paid: true, paid_at: new Date().toISOString(), paid_by: 'Carte (Stripe)' }).eq('id', p.team_id).eq('paid', false);
      }
    } else if (ev.type === 'checkout.session.expired') {
      await admin.from('tournament_payments').update({ status: 'expired' }).eq('checkout_session_id', obj.id).eq('status', 'pending');
    } else if (ev.type === 'account.updated' && obj && obj.id) {
      await admin.from('org_stripe_accounts').update({ charges_enabled: !!obj.charges_enabled, details_submitted: !!obj.details_submitted, updated_at: new Date().toISOString() }).eq('stripe_account_id', obj.id);
    }
  } catch (e) {
    console.error('stripe-webhook', e);
    return new Response('Erreur', { status: 500 });
  }
  return new Response(JSON.stringify({ received: true }), { headers: { 'Content-Type': 'application/json' } });
});
