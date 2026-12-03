// Edge Function Supabase : relier le compte Stripe d'un centre (Stripe Connect, comptes « Standard »).
// Le centre a son propre compte Stripe : l'argent des inscriptions va directement chez lui.
// Dinkeo ne garde que l'identifiant du compte (acct_…), jamais de données bancaires.
// POST { action: 'status' | 'link', organization_id, return_url }
//   status : état du compte du centre (aucun, à terminer, prêt), relu chez Stripe.
//   link   : crée le compte au besoin, puis renvoie le lien d'inscription Stripe (à ouvrir par l'organisateur).
// Réservé aux administrateurs de l'organisation (can_admin_org).

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const STRIPE_KEY = Deno.env.get('STRIPE_SECRET_KEY') || '';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
function json(body: unknown, status = 200) { return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } }); }

// Paramètres Stripe en x-www-form-urlencoded (objets imbriqués : a[b][c]=v).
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
  const r = await fetch('https://api.stripe.com/v1' + path, {
    method,
    headers: { Authorization: 'Bearer ' + STRIPE_KEY, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: method === 'GET' ? undefined : enc(params || {}),
  });
  const data = await r.json();
  if (!r.ok) throw new Error((data && data.error && data.error.message) || 'Erreur Stripe');
  return data;
}
// Retour seulement vers Dinkeo.
function safeReturn(u: unknown) {
  const s = String(u || '');
  return /^https:\/\/(www\.)?dinkeo\.ca(\/|$)/.test(s) || /^https:\/\/quentinqc\.github\.io\//.test(s) ? s : 'https://dinkeo.ca/';
}
function state(row: { charges_enabled: boolean; details_submitted: boolean } | null) {
  return !row ? 'none' : row.charges_enabled ? 'ready' : 'pending';
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  try {
    if (!STRIPE_KEY) return json({ error: 'Stripe n\'est pas encore configuré sur le serveur (clé manquante).' }, 503);
    const body = await req.json().catch(() => ({}));
    const orgId = String(body.organization_id || '');
    if (!orgId) return json({ error: 'Organisation manquante.' }, 400);
    const user = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } } });
    const { data: ok } = await user.rpc('can_admin_org', { oid: orgId });
    if (ok !== true) return json({ error: 'Réservé aux administrateurs du centre.' }, 403);
    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
    const { data: row } = await admin.from('org_stripe_accounts').select('*').eq('organization_id', orgId).maybeSingle();

    if (body.action === 'status') {
      if (!row) return json({ state: 'none' });
      const acct = await stripe('GET', '/accounts/' + row.stripe_account_id);
      const upd = { charges_enabled: !!acct.charges_enabled, details_submitted: !!acct.details_submitted, updated_at: new Date().toISOString() };
      await admin.from('org_stripe_accounts').update(upd).eq('organization_id', orgId);
      return json({ state: state(upd), account: row.stripe_account_id, name: (acct.business_profile && acct.business_profile.name) || acct.email || '' });
    }

    if (body.action === 'link') {
      // Point de terminaison Stripe (avis de paiement) : créé automatiquement la première fois.
      await fetch(SUPABASE_URL.replace(/\/$/, '') + '/functions/v1/stripe-webhook?setup=1').catch(() => null);
      let acctId = row && row.stripe_account_id;
      if (!acctId) {
        const { data: org } = await admin.from('organizations').select('name').eq('id', orgId).maybeSingle();
        const acct = await stripe('POST', '/accounts', { type: 'standard', country: 'CA', business_profile: { name: (org && org.name) || undefined }, metadata: { organization_id: orgId } });
        acctId = acct.id;
        const { error } = await admin.from('org_stripe_accounts').insert({ organization_id: orgId, stripe_account_id: acctId });
        if (error) return json({ error: 'Enregistrement impossible : ' + error.message }, 500);
      }
      const back = safeReturn(body.return_url);
      const link = await stripe('POST', '/account_links', { account: acctId, refresh_url: back, return_url: back, type: 'account_onboarding' });
      return json({ url: link.url });
    }
    return json({ error: 'Action inconnue.' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message || 'Erreur' }, 500);
  }
});
