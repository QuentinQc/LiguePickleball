// Edge Function Supabase : fichier calendrier (.ics) d'un tournoi publié, servi par une vraie adresse web.
// L'iPhone (Safari et l'app installée) ouvre alors « Ajouter au calendrier » ; un ordinateur télécharge le fichier.
// Un fichier créé dans la page (lien data:) ne fonctionne pas sur l'iPhone, d'où cette fonction.
// Public (sans connexion) : seulement le nom, les dates, les heures et le lieu d'un tournoi qui n'est pas un brouillon.
// GET ?id=<tournoi>&c=<catégories, facultatif>
import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const TZ = 'America/Toronto'; // heure du Québec

// Heure locale du Québec (jour AAAA-MM-JJ, heure HH:MM) → horodatage UTC du calendrier (AAAAMMJJTHHMMSSZ).
function utcStamp(day: string, hm: string) {
  const [y, mo, d] = day.split('-').map(Number);
  const m = /^(\d{1,2}):(\d{2})/.exec(hm || '') || ['', '8', '00'];
  const guess = Date.UTC(y, mo - 1, d, Number(m[1]), Number(m[2]));
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess));
  const g = (t: string) => Number((parts.find((p) => p.type === t) || { value: '0' }).value);
  const asLocal = Date.UTC(g('year'), g('month') - 1, g('day'), g('hour'), g('minute'));
  return new Date(guess + (guess - asLocal)).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
}
const esc = (v: unknown) => String(v || '').replace(/\\/g, '\\\\').replace(/[,;]/g, (c) => '\\' + c).replace(/\r?\n/g, '\\n');
// Lignes de 75 octets au plus (règle du format calendrier).
function fold(line: string) {
  const out: string[] = []; let cur = '';
  for (const ch of line) {
    if (new TextEncoder().encode(cur + ch).length > 73) { out.push(cur); cur = ' ' + ch; } else cur += ch;
  }
  out.push(cur);
  return out.join('\r\n');
}

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const id = u.searchParams.get('id') || '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('Tournoi introuvable', { status: 404 });
  const cats = (u.searchParams.get('c') || '').slice(0, 200);
  const sb = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);
  const { data: t } = await sb.from('tournaments').select('id, name, event_date, end_date, start_time, end_time, venue, address, status').eq('id', id).maybeSingle();
  if (!t || t.status === 'draft' || !t.event_date) return new Response('Tournoi introuvable', { status: 404 });
  const link = 'https://dinkeo.ca/?t=' + t.id;
  const now = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dinkeo//Tournoi//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    'UID:' + t.id + '@dinkeo.ca', 'DTSTAMP:' + now,
    'DTSTART:' + utcStamp(t.event_date, t.start_time || '08:00'),
    'DTEND:' + utcStamp(t.end_date || t.event_date, t.end_time || '17:00'),
    'SUMMARY:' + esc(t.name),
    t.venue || t.address ? 'LOCATION:' + esc([t.venue, t.address].filter(Boolean).join(', ')) : '',
    'DESCRIPTION:' + esc((cats ? 'Catégories : ' + cats + '\n' : '') + 'Horaire et appels de match dans Dinkeo : ' + link),
    'URL:' + link,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + esc(t.name), 'TRIGGER:-PT12H', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean).map(fold).join('\r\n') + '\r\n';
  const file = (String(t.name || 'tournoi').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tournoi') + '.ics';
  return new Response(lines, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="' + file + '"', 'Cache-Control': 'no-store' } });
});
