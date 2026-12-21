// Pages d'aperçu des liens de tournoi (dinkeo.ca/t/<id>) : Facebook, Messenger, courriel et texto
// lisent ces balises sans exécuter le JavaScript de l'app. Chaque page renvoie ensuite vers l'app (/?t=<id>).
// Lancé par .github/workflows/share-pages.yml ; n'efface jamais une page déjà créée.
import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
const URL = 'https://gywgvldkljwhjclwxtgb.supabase.co', KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd5d2d2bGRrbGp3aGpjbHd4dGdiIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgxNDE5MzMsImV4cCI6MjEwMzcxNzkzM30.pB_pkDI5ru9HUPwSAMipwStovt02OYLtzTqpMtx0d30';
const rpc = async (name, body) => {
  const r = await fetch(URL + '/rest/v1/rpc/' + name, { method: 'POST', headers: { apikey: KEY, Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  if (!r.ok) throw new Error(name + ' ' + r.status + ' ' + (await r.text()));
  return r.json();
};
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const JOURS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const dateFr = (iso, withDay) => { if (!iso) return ''; const [y, m, d] = iso.split('-').map(Number); const dt = new Date(Date.UTC(y, m - 1, d)); return (withDay ? JOURS[dt.getUTCDay()] + ' ' : '') + (d === 1 ? '1er' : d) + ' ' + MOIS[m - 1] + ' ' + y; };
const hour = (h) => { if (!h) return ''; const [a, b] = h.split(':'); return Number(a) + ' h' + (b && b !== '00' ? ' ' + b : ''); };
const money = (n) => (Math.round(n * 100) / 100).toFixed(2).replace('.', ',') + ' $';
function priceTxt(pay) {
  if (!pay || !pay.amount) return '';
  const per = pay.unit === 'team' ? 'par équipe' : 'par joueur', tx = pay.tax ? ' + taxes' : '';
  let s = (pay.amount_nm && pay.amount_nm !== pay.amount ? money(pay.amount) + ' membre, ' + money(pay.amount_nm) + ' non-membre' : money(pay.amount)) + tx + ' ' + per;
  if (pay.multi && pay.multi.on) s += ' (rabais pour plusieurs catégories)';
  return s;
}
function page(p, o) {
  const id = p.id, divs = (o && o.divisions) || p.divisions || [];
  const when = [dateFr(p.event_date, true), p.end_date && p.end_date !== p.event_date ? 'au ' + dateFr(p.end_date, true) : '', p.start_time && !(p.settings && p.settings.hide_times && (p.settings.hide_times === true || p.settings.hide_times.indexOf(p.event_date) !== -1)) ? 'dès ' + hour(p.start_time) : ''].filter(Boolean).join(' ');
  const where = [p.venue, p.address].filter(Boolean).join(', ');
  const cats = divs.map((d) => d.name).join(', ');
  const open = p.status === 'open' && p.reg_open !== false;
  const lines = [open ? 'Inscriptions ouvertes' + (p.reg_deadline ? " jusqu'au " + dateFr(p.reg_deadline) : '') : 'Tournoi de pickleball', when, where, divs.length ? divs.length + ' catégorie' + (divs.length > 1 ? 's' : '') + ' : ' + cats : '', priceTxt(p.pay)].filter(Boolean);
  const title = p.name + (p.organization && p.name.indexOf(p.organization) === -1 ? ' · ' + p.organization : '');
  const desc = lines.join(' · ') + '. Inscription et paiement en ligne dans Dinkeo.';
  const url = 'https://dinkeo.ca/t/' + id;
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Inscription</title>
<meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Dinkeo">
<meta property="og:locale" content="fr_CA">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="https://dinkeo.ca/assets/hero.jpg"><meta property="og:image:width" content="1280"><meta property="og:image:height" content="720">
<meta property="og:image:alt" content="Raquettes et balle de pickleball sur un terrain">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" href="/assets/icon-180.png">
<meta http-equiv="refresh" content="0;url=/?t=${id}">
<script>location.replace('/?t=${id}' + (location.search.length > 1 ? '&' + location.search.slice(1) : '') + location.hash);</script>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0C2622;color:#F3F5EF;font-family:system-ui,sans-serif;text-align:center;padding:24px}a{color:#CFEA5C;font-weight:600;text-decoration:none}</style>
</head><body><div><h1 style="font-size:22px;margin:0 0 8px">${esc(p.name)}</h1><p style="color:#8FB3AE;margin:0 0 16px">${esc(lines.slice(0, 3).join(' · '))}</p><a href="/?t=${id}">Ouvrir dans Dinkeo</a></div></body></html>
`;
}
const list = await rpc('open_tournaments');
mkdirSync('t', { recursive: true });
let n = 0;
for (const o of list) {
  const p = await rpc('tournament_public', { p_id: o.id });
  if (!p || !p.ok) continue;
  const f = 't/' + o.id + '.html', html = page(p, o);
  if (existsSync(f) && readFileSync(f, 'utf8') === html) continue;
  writeFileSync(f, html); n++; console.log('page', f, '-', p.name);
}
console.log(list.length + ' tournoi(s) ouvert(s), ' + n + ' page(s) écrite(s)');
