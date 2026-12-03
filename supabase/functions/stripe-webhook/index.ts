// Edge Function Supabase : avis de paiement envoyés par le compte Stripe d'un centre.
// Adresse : stripe-webhook?org=<organisation>. Le point de terminaison est créé dans le compte du centre
// par stripe-key ; son secret de signature est gardé dans org_stripe_keys (sans accès public).
// Vérifie la signature Stripe avec le secret de CE centre, puis :
//   checkout.session.completed (payé) / async_payment_succeeded → l'inscription passe à « Payé » ;
//   checkout.session.expired → paiement abandonné.
// Appelée par Stripe, sans compte Dinkeo : la signature remplace la connexion (verify_jwt désactivé).

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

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
  const org = new URL(req.url).searchParams.get('org') || '';
  if (!/^[0-9a-f-]{36}$/i.test(org)) return new Response('Centre inconnu', { status: 400 });
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const { data: k } = await admin.from('org_stripe_keys').select('webhook_secret').eq('organization_id', org).maybeSingle();
  const payload = await req.text();
  if (!k || !(await verify(payload, req.headers.get('Stripe-Signature') || '', k.webhook_secret || ''))) return new Response('Signature invalide', { status: 400 });
  const ev = JSON.parse(payload);
  const obj = ev.data && ev.data.object;
  try {
    if ((ev.type === 'checkout.session.completed' && obj.payment_status === 'paid') || ev.type === 'checkout.session.async_payment_succeeded') {
      // Le paiement doit appartenir à ce centre.
      const { data: p } = await admin.from('tournament_payments').select('team_id, organization_id, status').eq('checkout_session_id', obj.id).maybeSingle();
      if (p && p.organization_id === org && p.status !== 'paid') {
        await admin.from('tournament_payments').update({ status: 'paid', paid_at: new Date().toISOString() }).eq('checkout_session_id', obj.id);
        if (p.team_id) await admin.from('tournament_teams').update({ paid: true, paid_at: new Date().toISOString(), paid_by: 'Carte (Stripe)' }).eq('id', p.team_id).eq('paid', false);
      }
    } else if (ev.type === 'checkout.session.expired') {
      await admin.from('tournament_payments').update({ status: 'expired' }).eq('checkout_session_id', obj.id).eq('organization_id', org).eq('status', 'pending');
    }
  } catch (e) {
    console.error('stripe-webhook', e);
    return new Response('Erreur', { status: 500 });
  }
  return new Response(JSON.stringify({ received: true }), { headers: { 'Content-Type': 'application/json' } });
});
