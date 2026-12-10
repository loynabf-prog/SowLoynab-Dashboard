// Supabase Edge Function: kunden-freigabe (0097, 10.12.2026)
// -------------------------------------------------------------------------
// Oeffentliche Freigabe-Seite /freigabe/:token (ohne Login). Absichtlich OHNE
// Tuersteher – der lange Zufalls-Token im Link ist der Ausweis. Er erlaubt nur
// Zugriff auf genau EIN Video und nur diese Aktionen:
//   laden       Video-Infos, signierter Vorschau-Link (2 h), eigene Notizen dieser Runde
//   notiz       Korrektur merken (ungefaehre Stelle oder allgemein)
//   aendern     eigenen Text aendern (nur vor dem Abschicken)
//   loeschen    eigene Notiz loeschen (nur vor dem Abschicken)
//   abschicken  alle Notizen der Runde -> video_kommentare (kunde_name), Push an Fassie/Lion
//   freigeben   Video freigeben = wie "Passt – freigeben" im Player
// Kunden-Text geht nie direkt an den Schnitt-Chat, immer erst in den Player (Pruefung).
// verify_jwt = false (Kunde hat keinen Login).

import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, 'content-type': 'application/json' } })

const URL_ = Deno.env.get('SUPABASE_URL')!
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const db = createClient(URL_, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } })

const IN_ARBEIT = '/Sow & Loynab Media/2 In Arbeit/'
const MAX_NOTIZEN = 80

function zeit(s: number): string {
  const t = Math.max(0, Math.round(s))
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}
const zahl = (x: unknown): number | null => {
  const n = Number(x)
  return Number.isFinite(n) && n >= 0 && n < 36000 ? Math.round(n * 100) / 100 : null
}

async function push(memberIds: string[], title: string, body: string, link: string) {
  for (const member_id of memberIds) {
    await fetch(`${URL_}/functions/v1/send-push`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${SERVICE}`, 'content-type': 'application/json' },
      body: JSON.stringify({ member_id, title, body, link, tag: `freigabe-${link}` }),
    }).catch(() => {})
  }
}

/** Wer bekommt Bescheid: wer den Link erstellt hat, sonst der Bearbeiter des Videos. */
function empfaengerVon(f: { member_id: string | null }, v: { bearbeiter_id: string | null }): string[] {
  return [...new Set([f.member_id, v.bearbeiter_id].filter(Boolean) as string[])]
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (req.method !== 'POST') return json({ error: 'Nur POST' }, 405)

  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  const token = String(body.token ?? '')
  if (!/^[0-9a-f]{48}$/.test(token)) return json({ error: 'Link ungültig.' }, 404)

  const { data: f } = await db.from('kunden_freigaben')
    .select('id, video_id, empfaenger, status, runde, vorschau_pfad, vorschau_version, erstellt_von, member_id, geschickt_am, eingereicht_am, freigegeben_am')
    .eq('token', token).is('deleted_at', null).maybeSingle()
  if (!f || f.status === 'zurueckgezogen') return json({ error: 'Dieser Link ist nicht mehr gültig.' }, 404)

  const { data: v } = await db.from('videos')
    .select('id, title, client_id, dropbox_pfad, produktion_stufe, vorschau_version, bearbeiter_id, deleted_at, clients(name)')
    .eq('id', f.video_id).maybeSingle()
  if (!v || v.deleted_at) return json({ error: 'Video nicht gefunden.' }, 404)
  const kunde = (v.clients as unknown as { name: string } | null)?.name ?? ''

  const aktion = String(body.aktion ?? 'laden')
  const offen = f.status === 'beim_kunden'

  if (aktion === 'laden') {
    await db.from('kunden_freigaben').update({ zuletzt_geoeffnet: new Date().toISOString() }).eq('id', f.id)
    let link: string | null = null
    if (f.vorschau_pfad) {
      const r = await db.storage.from('schnitt-vorschau').createSignedUrl(f.vorschau_pfad, 2 * 3600)
      link = r.data?.signedUrl ?? null
    }
    const { data: notizen } = await db.from('kunden_kommentare')
      .select('id, sekunde, bis_sekunde, allgemein, text, standbild, eingereicht, created_at')
      .eq('freigabe_id', f.id).eq('runde', f.runde).order('allgemein').order('sekunde')
    return json({
      titel: v.title, kunde, empfaenger: f.empfaenger, status: f.status, runde: f.runde,
      version: f.vorschau_version, link, notizen: notizen ?? [],
      eingereicht_am: f.eingereicht_am, freigegeben_am: f.freigegeben_am,
    })
  }

  if (!offen) {
    return json({ error: f.status === 'freigegeben' ? 'Das Video ist schon freigegeben.' : 'Deine Korrekturen sind schon bei uns – du bekommst die neue Version über denselben Link.' }, 409)
  }

  if (aktion === 'notiz') {
    const text = String(body.text ?? '').trim().slice(0, 2000)
    if (!text) return json({ error: 'Bitte etwas schreiben.' }, 400)
    const { count } = await db.from('kunden_kommentare').select('id', { count: 'exact', head: true }).eq('freigabe_id', f.id).eq('runde', f.runde)
    if ((count ?? 0) >= MAX_NOTIZEN) return json({ error: 'Zu viele Anmerkungen auf einmal – bitte erst abschicken.' }, 429)
    const allgemein = body.allgemein === true
    const sekunde = allgemein ? 0 : zahl(body.sekunde) ?? 0
    let bis = allgemein ? null : zahl(body.bis_sekunde)
    if (bis != null && bis <= sekunde) bis = null
    const bild = typeof body.standbild === 'string' && /^data:image\/(jpeg|png);base64,/.test(body.standbild) && body.standbild.length < 60000 ? body.standbild : null
    const { data, error } = await db.from('kunden_kommentare').insert({
      freigabe_id: f.id, runde: f.runde, sekunde, bis_sekunde: bis, allgemein, text, standbild: allgemein ? null : bild,
    }).select('id, sekunde, bis_sekunde, allgemein, text, standbild, eingereicht, created_at').single()
    if (error) return json({ error: 'Konnte nicht gespeichert werden.' }, 500)
    return json({ notiz: data })
  }

  if (aktion === 'aendern' || aktion === 'loeschen') {
    const id = String(body.id ?? '')
    const q = db.from('kunden_kommentare').select('id').eq('id', id).eq('freigabe_id', f.id).eq('runde', f.runde).eq('eingereicht', false).maybeSingle()
    const { data: n } = await q
    if (!n) return json({ error: 'Anmerkung nicht gefunden.' }, 404)
    if (aktion === 'loeschen') await db.from('kunden_kommentare').delete().eq('id', id)
    else {
      const text = String(body.text ?? '').trim().slice(0, 2000)
      if (!text) return json({ error: 'Bitte etwas schreiben.' }, 400)
      await db.from('kunden_kommentare').update({ text }).eq('id', id)
    }
    return json({ ok: true })
  }

  if (aktion === 'abschicken') {
    const { data: notizen } = await db.from('kunden_kommentare')
      .select('id, sekunde, bis_sekunde, allgemein, text, standbild')
      .eq('freigabe_id', f.id).eq('runde', f.runde).eq('eingereicht', false)
    if (!notizen?.length) return json({ error: 'Noch keine Anmerkungen.' }, 400)
    const zeilen = notizen.map((n) => ({
      video_id: v.id, datei: null, vorschau_version: f.vorschau_version,
      sekunde: n.sekunde, bis_sekunde: n.bis_sekunde, allgemein: n.allgemein,
      text: n.text, standbild: n.standbild, member_id: null,
      kunde_name: f.empfaenger, kunden_freigabe_id: f.id,
    }))
    const { error } = await db.from('video_kommentare').insert(zeilen)
    if (error) return json({ error: 'Konnte nicht abgeschickt werden.' }, 500)
    const jetzt = new Date().toISOString()
    await db.from('kunden_kommentare').update({ eingereicht: true }).in('id', notizen.map((n) => n.id))
    await db.from('kunden_freigaben').update({ status: 'korrektur', eingereicht_am: jetzt }).eq('id', f.id)
    await db.from('team_log').insert({ id: crypto.randomUUID(), client_id: v.client_id, video_id: v.id, was: `${f.empfaenger} hat ${notizen.length} Korrektur(en) zu „${v.title}“ (${kunde}) geschickt – wartet im Korrektur-Player auf Prüfung.` }).then(() => {}, () => {})
    await push(empfaengerVon(f, v), `${f.empfaenger}: ${notizen.length} Korrektur${notizen.length > 1 ? 'en' : ''}`,
      `${v.title ?? 'Video'} – kurz prüfen und abschicken`, `/schnitt/${v.id}`)
    return json({ ok: true, anzahl: notizen.length, zusammenfassung: notizen.map((n) => n.allgemein ? `allgemein – ${n.text}` : `${zeit(Number(n.sekunde))} – ${n.text}`) })
  }

  if (aktion === 'freigeben') {
    const jetzt = new Date().toISOString()
    // offene, noch nicht abgeschickte Notizen verwerfen wir nicht still – erst fragen (Seite)
    await db.from('kunden_freigaben').update({ status: 'freigegeben', freigegeben_am: jetzt }).eq('id', f.id)
    if (v.produktion_stufe !== 'fertig') {
      await db.from('videos').update({
        produktion_stufe: 'fertig', schnitt_in_arbeit: false, freigegeben_am: jetzt, freigegeben_von: f.member_id,
      }).eq('id', v.id)
      // Final wie nach "Passt – freigeben" (Trigger 0094 greift ohne Login nicht):
      // fester Text, kein Kunden-Text, im Namen dessen, der den Link erstellt hat.
      const ordner = v.dropbox_pfad ?? ''
      const rest = ordner.startsWith(IN_ARBEIT) ? ordner.slice(IN_ARBEIT.length).replace(/\/+$/, '') : ''
      if (rest && !rest.includes('/') && !rest.includes('..') && f.erstellt_von) {
        await db.from('video_aenderungen').insert({
          video_id: v.id, client_id: v.client_id, art: 'final', status: 'uebergeben', ziel: 'schnitt-chat',
          chat_status: 'wartet', erstellt_von: f.erstellt_von,
          wunsch: `Vom Kunden (${f.empfaenger}) freigegeben – Final exportieren (Vorschau v${f.vorschau_version ?? v.vorschau_version ?? 1})`,
        })
      }
    }
    await db.from('team_log').insert({ id: crypto.randomUUID(), client_id: v.client_id, video_id: v.id, was: `${f.empfaenger} hat „${v.title}“ (${kunde}) freigegeben – Final läuft.` }).then(() => {}, () => {})
    await push(empfaengerVon(f, v), `${f.empfaenger} hat freigegeben ✓`, `${v.title ?? 'Video'} – Final wird exportiert`, `/schnitt/${v.id}`)
    return json({ ok: true })
  }

  return json({ error: 'Unbekannte Aktion' }, 400)
})
