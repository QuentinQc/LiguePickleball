// Edge Function Supabase : avis automatiques de Stripe (point de terminaison « comptes connectés »).
// Vérifie la signature Stripe (STRIPE_WEBHOOK_SECRET), puis :
//   checkout.session.completed / async_payment_succeeded (payé) → l'inscription passe à « Payé » ;
//   checkout.session.expired → paiement abandonné ;
//   account.updated → état du compte Stripe du centre (prêt à recevoir des paiements ou non).
// Appelée par Stripe, sans compte Dinkeo : la signature remplace la connexion (verify_jwt désactivé).
// GET ?setup=1 : crée ce point de terminaison chez Stripe s'il n'existe pas encore (avec STRIPE_SECRET_KEY),
// et garde son secret de signature dans app_secrets (table sans accès public). Sans effet s'il existe déjà.

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ENV_WEBHOOK_SECRET = Deno.env.get('STRIPE_WEBHOOK_SECRET') || '';
const STRIPE_KEY = Deno.env.get('STRIPE_SECRET_KEY') || '';
const ENDPOINT_URL = SUPABASE_URL.replace(/\/$/, '') + '/functions/v1/stripe-webhook';
const EVENTS = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.expired', 'account.updated'];

function enc(obj: Record<string, unknown>, prefix = '', out: string[] = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') enc(v as Record<string, unknown>, key, out);
    else out.push(encodeURIComponent(key) + '=' + encodeURIComponent(String(v)));
  }
  return out.join('&');
}
async function stripe(method: string, path: string, params?: Record<string, unknown>) {
  const r = await fetch('https://api.stripe.com/v1' + path, { method, headers: { Authorization: 'Bearer ' + STRIPE_KEY, 'Content-Type': 'application/x-www-form-urlencoded' }, body: method === 'GET' || method === 'DELETE' ? undefined : enc(params || {}) });
  const data = await r.json();
  if (!r.ok) throw new Error((data && data.error && data.error.message) || 'Erreur Stripe');
  return data;
}
// deno-lint-ignore no-explicit-any
async function storedSecret(admin: any) {
  if (ENV_WEBHOOK_SECRET) return ENV_WEBHOOK_SECRET;
  const { data } = await admin.from('app_secrets').select('value').eq('key', 'stripe_webhook_secret').maybeSingle();
  return (data && data.value) || '';
}
// Crée le point de terminaison « comptes connectés » s'il manque. Le secret n'est donné par Stripe qu'à la création :
// un point de terminaison existant dont on n'a pas le secret est remplacé.
// deno-lint-ignore no-explicit-any
export async function ensureEndpoint(admin: any) {
  if (!STRIPE_KEY) return { ok: false, error: 'Clé STRIPE_SECRET_KEY manquante dans Supabase.' };
  const have = await storedSecret(admin);
  const list = await stripe('GET', '/webhook_endpoints?limit=100');
  // deno-lint-ignore no-explicit-any
  const mine = (list.data || []).filter((e: any) => e.url === ENDPOINT_URL);
  if (have && mine.length) return { ok: true, created: false };
  for (const e of mine) await stripe('DELETE', '/webhook_endpoints/' + e.id);
  const ep = await stripe('POST', '/webhook_endpoints', { url: ENDPOINT_URL, connect: 'true', enabled_events: { ...EVENTS }, description: 'Dinkeo : paiements des inscriptions (comptes des centres)' });
  const { error } = await admin.from('app_secrets').upsert({ key: 'stripe_webhook_secret', value: ep.secret, updated_at: new Date().toISOString() });
  if (error) return { ok: false, error: 'Secret non enregistré : ' + error.message };
  return { ok: true, created: true, livemode: !!ep.livemode };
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
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  if (req.method !== 'POST') {
    if (new URL(req.url).searchParams.get('setup') !== '1') return new Response('ok');
    try { return new Response(JSON.stringify(await ensureEndpoint(admin)), { headers: { 'Content-Type': 'application/json' } }); }
    catch (e) { return new Response(JSON.stringify({ ok: false, error: (e as Error).message }), { status: 500, headers: { 'Content-Type': 'application/json' } }); }
  }
  const payload = await req.text();
  if (!(await verify(payload, req.headers.get('Stripe-Signature') || '', await storedSecret(admin)))) return new Response('Signature invalide', { status: 400 });
  const ev = JSON.parse(payload);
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
