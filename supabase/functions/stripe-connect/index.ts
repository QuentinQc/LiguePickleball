// Edge Function Supabase : bouton « Se connecter avec Stripe » (Stripe Connect, comptes Standard, OAuth).
// Le centre se connecte à SON compte Stripe et accepte : Dinkeo garde seulement l'identifiant du compte (acct_…).
// Les paiements sont créés « au nom du » centre : l'argent et les frais Stripe sont chez lui, Dinkeo ne reçoit rien.
// Configuration côté Dinkeo (secrets des fonctions Supabase) : STRIPE_SECRET_KEY (clé de la plateforme Dinkeo)
// et STRIPE_CLIENT_ID (ca_…, Stripe → Connect → Paramètres → OAuth). L'adresse de retour de cette fonction
// doit être ajoutée dans les redirections OAuth de Stripe.
// POST { action: 'status' | 'start' | 'remove', organization_id, return_url? } : réservé aux administrateurs du centre.
// GET ?code=…&state=… : retour de Stripe après « Accepter » (navigateur, sans jeton : verify_jwt désactivé,
//   la demande est reconnue par son « state » à usage unique, créé par 'start').

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const STRIPE_KEY = (Deno.env.get('STRIPE_SECRET_KEY') || '').trim();
const CLIENT_ID = (Deno.env.get('STRIPE_CLIENT_ID') || '').trim();
const SELF_URL = SUPABASE_URL.replace(/\/$/, '') + '/functions/v1/stripe-connect';
const HOOK_URL = SUPABASE_URL.replace(/\/$/, '') + '/functions/v1/stripe-webhook?connect=1';
const EVENTS = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.expired', 'account.application.deauthorized'];
const LIVE = /^(sk|rk)_live_/.test(STRIPE_KEY);

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' };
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
async function stripe(method: string, url: string, params?: Record<string, unknown>) {
  const r = await fetch(url.indexOf('https://') === 0 ? url : 'https://api.stripe.com/v1' + url, { method, headers: { Authorization: 'Bearer ' + STRIPE_KEY, 'Content-Type': 'application/x-www-form-urlencoded' }, body: method === 'GET' || method === 'DELETE' ? undefined : enc(params || {}) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data && ((data.error && data.error.message) || data.error_description || data.error)) || 'Erreur Stripe');
  return data;
}
// Retour seulement vers Dinkeo.
export function safeReturn(u: unknown) {
  const s = String(u || '');
  return /^https:\/\/(www\.)?dinkeo\.ca(\/|$)/.test(s) || /^https:\/\/quentinqc\.github\.io\//.test(s) ? s : 'https://dinkeo.ca/';
}
export function withParams(base: string, p: Record<string, string>) {
  const q = Object.entries(p).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
  return base + (base.indexOf('?') === -1 ? '?' : '&') + q;
}
function redirect(to: string) { return new Response(null, { status: 302, headers: { Location: to } }); }

// Point de terminaison « comptes connectés » de la plateforme (avis de paiement de tous les centres) :
// créé automatiquement la première fois ; son secret de signature est gardé dans app_secrets (sans accès public).
// deno-lint-ignore no-explicit-any
async function ensureEndpoint(admin: any) {
  const name = 'stripe_connect_webhook_' + (LIVE ? 'live' : 'test');
  const { data: have } = await admin.from('app_secrets').select('value').eq('key', name).maybeSingle();
  const list = await stripe('GET', '/webhook_endpoints?limit=100');
  // deno-lint-ignore no-explicit-any
  const mine = (list.data || []).filter((e: any) => e.url === HOOK_URL);
  if (have && mine.length) return;
  for (const e of mine) await stripe('DELETE', '/webhook_endpoints/' + e.id);
  const ep = await stripe('POST', '/webhook_endpoints', { url: HOOK_URL, connect: 'true', enabled_events: { ...EVENTS }, description: 'Dinkeo : paiements des inscriptions (comptes des centres)' });
  await admin.from('app_secrets').upsert({ key: name, value: ep.secret, updated_at: new Date().toISOString() });
}

// deno-lint-ignore no-explicit-any
function publicState(row: any) {
  // Une connexion faite en mode test ne sert pas en mode réel (et inversement) : il faut reconnecter.
  if (!row || !!row.livemode !== LIVE) return { state: 'none', livemode: LIVE };
  return { state: 'ready', account: row.stripe_account_id, name: row.account_name || '', livemode: !!row.livemode };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

  // ---- Retour de Stripe (navigateur) ----
  if (req.method === 'GET') {
    const q = new URL(req.url).searchParams;
    const nonce = q.get('state') || '';
    if (!/^[A-Za-z0-9_-]{20,}$/.test(nonce)) return new Response('Demande inconnue.', { status: 400 });
    const { data: st } = await admin.from('stripe_oauth_states').delete().eq('nonce', nonce).select('*').maybeSingle();
    if (!st) return new Response('Demande expirée. Recommence depuis Dinkeo.', { status: 400 });
    const back = safeReturn(st.return_url);
    if (Date.now() - new Date(st.created_at).getTime() > 30 * 60 * 1000) return redirect(withParams(back, { stripe: 'err', msg: 'La demande a expiré. Recommence.' }));
    if (q.get('error')) return redirect(withParams(back, { stripe: 'err', msg: q.get('error') === 'access_denied' ? 'Connexion annulée.' : (q.get('error_description') || 'Stripe a refusé la connexion.') }));
    try {
      const tok = await stripe('POST', 'https://connect.stripe.com/oauth/token', { grant_type: 'authorization_code', code: q.get('code') || '' });
      const acct = tok.stripe_user_id as string;
      let name = '';
      try { const a = await stripe('GET', '/accounts/' + acct); name = (a.business_profile && a.business_profile.name) || (a.settings && a.settings.dashboard && a.settings.dashboard.display_name) || a.email || ''; } catch (_e) { /* nom facultatif */ }
      const { error } = await admin.from('org_stripe_accounts').upsert({ organization_id: st.organization_id, stripe_account_id: acct, livemode: !!tok.livemode, account_name: name, connected_by: st.profile_id, updated_at: new Date().toISOString() });
      if (error) throw new Error('Enregistrement impossible : ' + error.message);
      return redirect(withParams(back, { stripe: 'ok' }));
    } catch (e) {
      return redirect(withParams(back, { stripe: 'err', msg: (e as Error).message || 'Erreur' }));
    }
  }

  // ---- Actions de l'app ----
  try {
    const body = await req.json().catch(() => ({}));
    const orgId = String(body.organization_id || '');
    if (!/^[0-9a-f-]{36}$/i.test(orgId)) return json({ error: 'Organisation manquante.' }, 400);
    const user = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: req.headers.get('Authorization') || '' } } });
    const { data: u } = await user.auth.getUser();
    const uid = u && u.user && u.user.id;
    const { data: ok } = uid ? await user.rpc('can_admin_org', { oid: orgId }) : { data: false };
    if (ok !== true) return json({ error: 'Réservé aux administrateurs du centre.' }, 403);
    if (!STRIPE_KEY || !CLIENT_ID) return json({ state: 'off', error: 'Le paiement par carte n\'est pas encore activé dans Dinkeo.' });
    const { data: row } = await admin.from('org_stripe_accounts').select('*').eq('organization_id', orgId).maybeSingle();

    if (body.action === 'status') return json(publicState(row));

    if (body.action === 'start') {
      await ensureEndpoint(admin);
      const nonce = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
      await admin.from('stripe_oauth_states').delete().lt('created_at', new Date(Date.now() - 24 * 3600 * 1000).toISOString());
      const { error } = await admin.from('stripe_oauth_states').insert({ nonce, organization_id: orgId, profile_id: uid, return_url: safeReturn(body.return_url) });
      if (error) return json({ error: 'Enregistrement impossible : ' + error.message }, 500);
      const { data: org } = await admin.from('organizations').select('name').eq('id', orgId).maybeSingle();
      const url = withParams('https://connect.stripe.com/oauth/authorize', {
        response_type: 'code', client_id: CLIENT_ID, scope: 'read_write', state: nonce, redirect_uri: SELF_URL,
        'stripe_user[country]': 'CA', 'stripe_user[business_name]': (org && org.name) || '',
      });
      return json({ url });
    }

    if (body.action === 'remove') {
      if (row) await stripe('POST', 'https://connect.stripe.com/oauth/deauthorize', { client_id: CLIENT_ID, stripe_user_id: row.stripe_account_id }).catch(() => null);
      await admin.from('org_stripe_accounts').delete().eq('organization_id', orgId);
      return json({ state: 'none', livemode: LIVE });
    }
    return json({ error: 'Action inconnue.' }, 400);
  } catch (e) {
    return json({ error: (e as Error).message || 'Erreur' }, 500);
  }
});
