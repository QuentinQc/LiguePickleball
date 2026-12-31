// Edge Function Supabase : flux iCal (abonnement calendrier Apple / Google /
// Outlook) propre à chaque compte. Appelée par les applications calendrier
// avec ?t=<jeton secret> : pas d'en-tête d'authentification possible.
//
// Déploiement : Supabase > Edge Functions > nouvelle fonction « calendar-feed »,
// coller ce fichier et DÉSACTIVER « Verify JWT ». Aucun secret à ajouter.

import { createClient } from 'npm:@supabase/supabase-js@2';

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const TZ = 'America/Toronto';

// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;

const esc = (s: string) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line: string): string {
  const out: string[] = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const b = new TextEncoder().encode(ch).length;
    if (bytes + b > 74) { out.push(cur); cur = ' ' + ch; bytes = 1 + b; }
    else { cur += ch; bytes += b; }
  }
  out.push(cur);
  return out.join('\r\n');
}
const ymd = (s: string) => s.replace(/-/g, '');
function addDays(s: string, n: number): string {
  const d = new Date(s + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
// « 19h », « Mardi 19h30 », « 19:30 » -> '19:00' / '19:30'
function parseTime(label: string | null | undefined): string | null {
  const m = String(label ?? '').match(/(\d{1,2})\s*(?:h|:)\s*(\d{2})?/i);
  if (!m) return null;
  const h = parseInt(m[1], 10), mn = m[2] ? parseInt(m[2], 10) : 0;
  if (h > 23 || mn > 59) return null;
  return String(h).padStart(2, '0') + ':' + String(mn).padStart(2, '0');
}
const hm = (t: string) => String(t).slice(0, 5);
const mins = (t: string) => { const [h, m] = hm(t).split(':').map(Number); return h * 60 + m; };
const frH = (t: string) => { const [h, m] = hm(t).split(':'); return parseInt(h, 10) + ' h' + (m !== '00' ? ' ' + m : ''); };
// Début + durée (minutes) -> { endDate, endTime } (gère le passage de minuit)
function endOf(date: string, start: string, durMin: number) {
  const [h, m] = hm(start).split(':').map(Number);
  const tot = h * 60 + m + durMin;
  const endDate = addDays(date, Math.floor(tot / 1440));
  const e = tot % 1440;
  return { endDate, endTime: String(Math.floor(e / 60)).padStart(2, '0') + ':' + String(e % 60).padStart(2, '0') };
}
// Fuseau America/Toronto déclaré dans le flux : Apple/Google affichent l'heure exacte, même si l'abonné voyage.
const VTIMEZONE = [
  'BEGIN:VTIMEZONE', 'TZID:America/Toronto', 'X-LIC-LOCATION:America/Toronto',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:-0500', 'TZOFFSETTO:-0400', 'TZNAME:EDT', 'DTSTART:19700308T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:-0400', 'TZOFFSETTO:-0500', 'TZNAME:EST', 'DTSTART:19701101T020000', 'RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU', 'END:STANDARD',
  'END:VTIMEZONE',
];
function addMonthsStr(s: string, n: number): string {
  const d = new Date(s + 'T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
}
function todayStr(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

// Deux plages horaires (data.slots) : les « top » premiers groupes jouent à la plage topSlot, les suivants à l'autre.
// Brouillon (active false) ou avant la date d'entrée en vigueur : horaire habituel.
function slotsLive(d: Row, date: string): boolean {
  const s = d.slots;
  return !!(s && s.active && Array.isArray(s.times) && s.times.length === 2 && s.times[0] && s.times[1] && (!s.from || date >= s.from));
}
function slotOfGroup(d: Row, gid: string | null | undefined): number {
  const s = d.slots; if (!s || !gid) return -1;
  const gs = (d.groups || []).slice().sort((a: Row, b: Row) => (a.order || 0) - (b.order || 0));
  const i = gs.findIndex((g: Row) => g.id === gid); if (i < 0) return -1;
  const ts = s.topSlot ? 1 : 0;
  return i < (parseInt(String(s.top), 10) || 0) ? ts : 1 - ts;
}

Deno.serve(async (req) => {
  const token = new URL(req.url).searchParams.get('t') || '';
  if (!/^[a-f0-9]{32,128}$/.test(token)) return new Response('Not found', { status: 404 });

  const { data: tk } = await supabase.from('calendar_tokens').select('profile_id').eq('token', token).maybeSingle();
  if (!tk) return new Response('Not found', { status: 404 });
  const profileId = tk.profile_id as string;

  const { data: profile } = await supabase.from('profiles').select('id, role, organization_id').eq('id', profileId).maybeSingle();
  if (!profile) return new Response('Not found', { status: 404 });

  // Ligues et organisations concernées par ce compte.
  const orgIds = new Set<string>();
  if (profile.organization_id) orgIds.add(profile.organization_id);
  const { data: adminOrgs } = await supabase.from('organization_admins').select('organization_id').eq('profile_id', profileId);
  (adminOrgs || []).forEach((r: Row) => orgIds.add(r.organization_id));
  const { data: links } = await supabase.from('profile_players').select('league_id, player_id').eq('profile_id', profileId);
  const leagueIds = new Set<string>((links || []).map((r: Row) => r.league_id));
  // Joueur(s) de ce compte dans chaque ligue : sert à donner l'heure de sa plage.
  const myPlayers: Record<string, string[]> = {};
  (links || []).forEach((r: Row) => { if (r.player_id) (myPlayers[r.league_id] = myPlayers[r.league_id] || []).push(r.player_id); });
  // Organisateur : seulement les ligues dont il est organisateur (Réglages › Organisateurs), pas toutes celles de l'organisation.
  const { data: orgz } = await supabase.from('league_organizers').select('league_id').eq('profile_id', profileId);
  (orgz || []).forEach((r: Row) => leagueIds.add(r.league_id));
  const ids = [...leagueIds];
  const { data: leagues } = ids.length ? await supabase.from('leagues').select('id, name, organization_id, schedule_label').in('id', ids) : { data: [] };
  (leagues || []).forEach((l: Row) => orgIds.add(l.organization_id));
  const nameOf: Record<string, string> = {};
  const labelOf: Record<string, string> = {};
  (leagues || []).forEach((l: Row) => { nameOf[l.id] = l.name || 'Ligue'; labelOf[l.id] = l.schedule_label || ''; });

  const { data: ldata } = ids.length ? await supabase.from('league_data').select('league_id, data').in('league_id', ids) : { data: [] };
  const today = todayStr();
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const ev: string[] = [];

  const allDay = (uid: string, date: string, summary: string, desc?: string, loc?: string) => {
    ev.push('BEGIN:VEVENT', `UID:${uid}@dinkeo.ca`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${ymd(date)}`, `DTEND;VALUE=DATE:${ymd(addDays(date, 1))}`,
      `SUMMARY:${esc(summary)}`, ...(desc ? [`DESCRIPTION:${esc(desc)}`] : []), ...(loc ? [`LOCATION:${esc(loc)}`] : []), 'TRANSP:TRANSPARENT', 'END:VEVENT');
  };

  // Événement avec heure précise (fuseau Toronto) ; sans heure, il reste « toute la journée ».
  const timed = (uid: string, date: string, start: string, durMin: number, summary: string, desc?: string, loc?: string) => {
    const { endDate, endTime } = endOf(date, start, durMin);
    ev.push('BEGIN:VEVENT', `UID:${uid}@dinkeo.ca`, `DTSTAMP:${stamp}`,
      `DTSTART;TZID=${TZ}:${ymd(date)}T${hm(start).replace(':', '')}00`, `DTEND;TZID=${TZ}:${ymd(endDate)}T${endTime.replace(':', '')}00`,
      `SUMMARY:${esc(summary)}`, ...(desc ? [`DESCRIPTION:${esc(desc)}`] : []), ...(loc ? [`LOCATION:${esc(loc)}`] : []), 'END:VEVENT');
  };
  // Une session : heure de la ligue (réglage ou étiquette « Mardi 19h ») sinon journée entière.
  const sessionEvent = (uid: string, date: string, start: string | null, dur: number, summary: string, desc: string) =>
    start ? timed(uid, date, start, dur, summary, desc) : allDay(uid, date, summary, desc);

  // Sessions de ligue (réelles + prévues d'après le jour de jeu habituel).
  (ldata || []).forEach((row: Row) => {
    const d = row.data || {};
    const name = nameOf[row.league_id] || 'Ligue';
    const startT: string | null = d.playTime ? hm(d.playTime) : parseTime(labelOf[row.league_id]);
    const dur = Number(d.sessionDurationMin) > 0 ? Number(d.sessionDurationMin) : 120;
    const mine = myPlayers[row.league_id] || [];
    const me = (d.players || []).find((p: Row) => mine.indexOf(p.id) !== -1);
    // Heure d'une séance : plage du groupe du joueur quand la séance est publiée ; sinon toute la soirée.
    const emit = (uid: string, date: string, sess: Row | null) => {
      if (!slotsLive(d, date)) { sessionEvent(uid, date, startT, dur, `🏓 ${name}`, 'Session de ligue'); return; }
      const t = d.slots.times.map(hm);
      const absent = !!(sess && me && (sess.absences || []).indexOf(me.id) !== -1);
      const si = sess && sess.published && me && !absent ? slotOfGroup(d, me.groupId) : -1;
      if (si >= 0) { timed(uid, date, t[si], dur, `🏓 ${name}`, `Session de ligue · plage ${si + 1} (${frH(t[si])})`); return; }
      const a = Math.min(mins(t[0]), mins(t[1])), b = Math.max(mins(t[0]), mins(t[1]));
      const first = mins(t[0]) <= mins(t[1]) ? t[0] : t[1];
      timed(uid, date, first, b - a + dur, `🏓 ${name}`, `Session de ligue · ${frH(t[0])} ou ${frH(t[1])} selon ton groupe (connu à la publication)`);
    };
    const real = new Set<string>();
    (d.sessions || []).forEach((s: Row) => {
      if (!s.date) return;
      real.add(s.date);
      if (s.date < today) return; // le flux ne contient que les sessions À VENIR (peu importe leur état)
      emit(`session-${row.league_id}-${s.id || s.date}`, s.date, s);
    });
    const blocked = new Set<string>(d.blockedDates || []);
    if (typeof d.playDayOfWeek === 'number') {
      const start = d.seasonStartDate && d.seasonStartDate > today ? d.seasonStartDate : today;
      const horizon = addMonthsStr(today, 3); // fenêtre de 3 mois
      const end = d.seasonEndDate && d.seasonEndDate < horizon ? d.seasonEndDate : horizon;
      for (let day = start; day <= end; day = addDays(day, 1)) {
        if (new Date(day + 'T00:00:00Z').getUTCDay() !== d.playDayOfWeek) continue;
        if (real.has(day) || blocked.has(day)) continue;
        emit(`planned-${row.league_id}-${day}`, day, null);
      }
    }
  });

  // Événements de l'organisation.
  if (orgIds.size) {
    const { data: events } = await supabase.from('social_events').select('*').in('organization_id', [...orgIds]);
    (events || []).forEach((e: Row) => {
      if (!e.event_date) return;
      if (e.event_time) {
        const dur = Number(e.duration_min) > 0 ? Number(e.duration_min) : 120;
        timed(`event-${e.id}`, e.event_date, hm(e.event_time), dur, '🎉 ' + (e.title || 'Événement'), e.description || undefined, e.location || undefined);
      } else {
        allDay(`event-${e.id}`, e.event_date, '🎉 ' + (e.title || 'Événement'), e.description || undefined, e.location || undefined);
      }
    });
  }

  // Recherches de partenaire ouvertes.
  if (ids.length) {
    const { data: posts } = await supabase.from('partner_posts').select('*').in('league_id', ids).neq('status', 'closed');
    (posts || []).forEach((p: Row) => {
      if (!p.play_date || p.play_date < addDays(today, -7)) return;
      const title = `🤝 ${p.author_name || 'Un joueur'} cherche un partenaire`;
      if (p.play_time) timed(`partner-${p.id}`, p.play_date, hm(p.play_time), 90, title, p.message || undefined);
      else allDay(`partner-${p.id}`, p.play_date, title, p.message || undefined);
    });
  }

  // Tournois où ce compte est inscrit : un événement par journée où il joue, à l'heure de sa première catégorie de la journée.
  {
    const { data: me } = await supabase.from('profiles').select('email').eq('id', profileId).maybeSingle();
    const mail = me && me.email ? String(me.email).toLowerCase() : '';
    let q = supabase.from('tournament_teams').select('tournament_id, division_id, status, p1_profile, p2_profile, p1_email, p2_email, p1_name, p2_name, is_test').eq('status', 'registered');
    q = mail ? q.or(`p1_profile.eq.${profileId},p2_profile.eq.${profileId},p1_email.ilike."${mail}",p2_email.ilike."${mail}"`) : q.or(`p1_profile.eq.${profileId},p2_profile.eq.${profileId}`);
    const { data: allTeams } = await q;
    const myTeams = (allTeams || []).filter((x: Row) => !x.is_test);
    const tIds = [...new Set((myTeams || []).map((x: Row) => x.tournament_id))];
    if (tIds.length) {
      const [{ data: ts }, { data: ds }] = await Promise.all([
        supabase.from('tournaments').select('id, name, event_date, end_date, start_time, end_time, venue, address, status').in('id', tIds).in('status', ['open', 'closed']),
        supabase.from('tournament_divisions').select('id, name, period').in('tournament_id', tIds),
      ]);
      (ts || []).forEach((t: Row) => {
        if (!t.event_date || (t.end_date || t.event_date) < today) return;
        const loc = [t.venue, t.address].filter(Boolean).join(', ') || undefined;
        // Journée -> catégories (nom, heure, partenaire).
        const byDay: Record<string, { start: string | null; cats: string[] }> = {};
        (myTeams || []).filter((x: Row) => x.tournament_id === t.id).forEach((x: Row) => {
          const d = (ds || []).find((y: Row) => y.id === x.division_id) || {} as Row;
          const per = String(d.period || ''), day = /^\d{4}-\d{2}-\d{2}/.test(per) ? per.slice(0, 10) : t.event_date;
          const hm4 = (per.split('|')[1] || ''), start = /^\d{4}$/.test(hm4) ? hm4.slice(0, 2) + ':' + hm4.slice(2) : (t.start_time ? hm(t.start_time) : null);
          const mineP1 = x.p1_profile === profileId || (mail && String(x.p1_email || '').toLowerCase() === mail);
          const mate = mineP1 ? x.p2_name : x.p1_name;
          const g = byDay[day] = byDay[day] || { start: null, cats: [] };
          if (start && (!g.start || start < g.start)) g.start = start;
          g.cats.push((d.name || 'Catégorie') + (mate ? ' avec ' + mate : '') + (start ? ' (' + frH(start) + ')' : ''));
        });
        Object.keys(byDay).forEach((day) => {
          if (day < today) return;
          const g = byDay[day], title = t.name || 'Tournoi', desc = g.cats.join('\n');
          if (g.start) {
            const endT = t.end_time ? hm(t.end_time) : null;
            const dur = endT && mins(endT) > mins(g.start) + 60 ? mins(endT) - mins(g.start) : 300;
            timed(`tourn-${t.id}-${day}`, day, g.start, dur, title, desc, loc);
          } else allDay(`tourn-${t.id}-${day}`, day, title, desc, loc);
        });
      });
    }
  }

  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Dinkeo//Calendrier//FR', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:Dinkeo', `X-WR-TIMEZONE:${TZ}`, 'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H', ...VTIMEZONE, ...ev, 'END:VCALENDAR'];
  return new Response(lines.map(fold).join('\r\n') + '\r\n', {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-cache', 'Content-Disposition': 'inline; filename="dinkeo.ics"' },
  });
});
