// Edge Function Supabase : brancher le compte Stripe d'un centre avec sa propre clé (aucun compte Stripe pour Dinkeo).
// Le centre crée dans SON compte Stripe une clé limitée (clé restreinte) et la colle dans Dinkeo.
// La clé est vérifiée auprès de Stripe, puis gardée dans org_stripe_keys (table sans accès public :
// seules les fonctions serveur la lisent). Dinkeo crée aussi, dans le compte du centre, le point de terminaison
// qui l'avise des paiements (stripe-webhook?org=…) et garde son secret de signature.
// POST { action: 'status' | 'save' | 'remove', organization_id, key? }. Réservé aux administrateurs du centre.

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const EVENTS = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.expired'];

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
export async function stripe(key: string, method: string, path: string, params?: Record<string, unknown>) {
  const r = await fetch('https://api.stripe.com/v1' + path, { method, headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/x-www-form-urlencoded' }, body: method === 'GET' || method === 'DELETE' ? undefined : enc(params || {}) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (data && data.error && data.error.message) || 'Erreur Stripe';
    const err = new Error(msg) as Error & { status?: number; code?: string };
    err.status = r.status; err.code = data && data.error && data.error.code;
    throw err;
  }
  return data;
}
// Clé secrète (sk_) ou restreinte (rk_), de test ou réelle. Jamais une clé publiable (pk_).
export function keyInfo(k: string) {
  const m = /^(sk|rk)_(test|live)_[A-Za-z0-9]{10,}$/.exec(k);
  return m ? { kind: m[1], livemode: m[2] === 'live', last4: k.slice(-4) } : null;
}
function friendly(e: Error & { status?: number }, step: string) {
  if (e.status === 401) return 'Stripe ne reconnaît pas cette clé. Vérifie qu\'elle est copiée en entier.';
  if (e.status === 403) return `La clé n'a pas la permission nécessaire (${step}). Dans Stripe, donne-lui « Écriture » pour « Checkout Sessions » et pour « Webhook Endpoints ». Détail : ${e.message}`;
  return `Stripe : ${e.message}`;
}
// deno-lint-ignore no-explicit-any
function publicState(row: any) {
  return row ? { state: row.webhook_secret ? 'ready' : 'pending', last4: row.key_last4, livemode: !!row.livemode } : { state: 'none' };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    const body = await req.json().catch(() => ({}));
    const orgId = String(body.organization_id || '');
    if (!/^[0-9a-f-]{36}$/i.test(orgId)) return json({ error: 'Organisation manquante.' }, 400);
    const user = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } } });
    const { data: ok } = await user.rpc('can_admin_org', { oid: orgId });
    if (ok !== true) return json({ error: 'Réservé aux administrateurs du centre.' }, 403);
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data: row } = await admin.from('org_stripe_keys').select('*').eq('organization_id', orgId).maybeSingle();

    if (body.action === 'status') return json(publicState(row));

    if (body.action === 'remove') {
      if (row && row.webhook_endpoint_id) await stripe(row.secret_key, 'DELETE', '/webhook_endpoints/' + row.webhook_endpoint_id).catch(() => null);
      await admin.from('org_stripe_keys').delete().eq('organization_id', orgId);
      return json({ state: 'none' });
    }

    if (body.action === 'save') {
      const key = String(body.key || '').trim();
      const info = keyInfo(key);
      if (!info) return json({ error: /^pk_/.test(key) ? 'C\'est la clé publiable (pk_…). Il faut la clé restreinte (rk_…) ou secrète (sk_…).' : 'Ce n\'est pas une clé Stripe valide. Elle commence par rk_test_, rk_live_, sk_test_ ou sk_live_.' }, 400);
      // 1. La clé fonctionne et peut lire les pages de paiement.
      try { await stripe(key, 'GET', '/checkout/sessions?limit=1'); } catch (e) { return json({ error: friendly(e as Error, 'Checkout Sessions') }, 400); }
      // 2. Point de terminaison des avis de paiement, dans le compte du centre (remplace l'ancien s'il y en a un).
      const url = SUPABASE_URL.replace(/\/$/, '') + '/functions/v1/stripe-webhook?org=' + orgId;
      let ep;
      try {
        if (row && row.webhook_endpoint_id) await stripe(row.secret_key, 'DELETE', '/webhook_endpoints/' + row.webhook_endpoint_id).catch(() => null);
        const list = await stripe(key, 'GET', '/webhook_endpoints?limit=100');
        // deno-lint-ignore no-explicit-any
        for (const e of (list.data || []).filter((x: any) => x.url === url)) await stripe(key, 'DELETE', '/webhook_endpoints/' + e.id);
        ep = await stripe(key, 'POST', '/webhook_endpoints', { url, enabled_events: { ...EVENTS }, description: 'Dinkeo : paiements des inscriptions aux tournois' });
      } catch (e) { return json({ error: friendly(e as Error, 'Webhook Endpoints') }, 400); }
      const rec = { organization_id: orgId, secret_key: key, key_last4: info.last4, livemode: info.livemode, webhook_endpoint_id: ep.id, webhook_secret: ep.secret, updated_at: new Date().toISOString() };
      const { error } = await admin.from('org_stripe_keys').upsert(rec);
      if (error) return json({ error: 'Enregistrement impossible : ' + error.message }, 500);
      return json(publicState(rec));
    }
    return json({ error: 'Action inconnue.' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message || 'Erreur' }, 500);
  }
});
