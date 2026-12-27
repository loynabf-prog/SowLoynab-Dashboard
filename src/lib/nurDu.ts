// "Nur du": was wirklich an einem Menschen haengt -- alles andere laeuft.
// ---------------------------------------------------------------------------
// Fassie, 22.12.2026: "Dass ich wirklich nur noch die Sachen machen muss, die
// ich selber machen muss. Alles andere hat einen festen Ablauf."
//
// Regel: Ein Kunde hat immer genau EINEN naechsten Schritt, und er steht nur
// da, wenn ihn kein Automat machen kann:
//   Vorschau ansehen -> einplanen -> drehen
// Davor gehen nur Dinge, bei denen gerade ein Post ausfaellt. Rechnungen,
// Leads und haengende Auftraege stehen je als eine Karte darunter.
//
// Reine Rechenlogik ohne Datenbank; laden: ladeNurDu() ganz unten.

import { supabase } from './supabase'
import { alsDatum, datumPlus, heute } from './datum'
import { phaseVon, type PVideo } from './pipeline'
import { rangVon } from './kundenart'
import { automatikHatZeit, postHindernis } from './portalStand'
import { ERSTKONTAKT, stapel } from './leadAblauf'
import type { LeadStage } from './types'

export interface NKunde {
  id: string
  name: string
  logo_url: string | null
  client_type: string | null
  ziel: number
  gepostet: number
  pausiert: boolean
  /** Hat ein Konto in Metricool: dort geht es von selbst raus. */
  metricool: boolean
  naechster_dreh: string | null
  /** Hat ein Kunden-Portal: die Cloud-Aufgabe plant nach Freigabe oder Frist in Metricool ein (0104, 0106) */
  portal?: boolean
}
export interface NVideo {
  id: string
  client_id: string
  title: string | null
  status: string
  produktion_stufe: string | null
  scheduled_date: string | null
  scheduled_time: string | null
  vorschau_am?: string | null
  prep_shot?: boolean | null
  script?: string | null
  caption?: string | null
  freigegeben_am?: string | null
  dropbox_pfad?: string | null
}
export interface NEinplanung { video_id: string; status: string; gestartet_am: string; grund: string | null }
export interface NUpload { client_id: string; video_id: string | null; datum: string; uhrzeit: string | null; status: string; titel?: string | null; ueberholt_am?: string | null }
export interface NAuftrag { id: string; video_id: string; client_id: string; art: string | null; status: string; chat_status: string | null; created_at: string }
export interface NRechnung { id: string; name: string; betrag: number; due_date: string }
export interface NLead { id: string; name: string; stage: LeadStage; next_followup: string | null; phone?: string | null; notes?: string | null }
export interface NJob { job: string; last_ok: string | null; last_error: string | null }

export interface NurDuEingang {
  tag: string
  /** Minuten seit Mitternacht (deutsche Zeit) */
  minuten: number
  jetzt: number
  kunden: NKunde[]
  /** Alle offenen (nicht geposteten) Videos */
  videos: NVideo[]
  uploads: NUpload[]
  auftraege: NAuftrag[]
  rechnungen: NRechnung[]
  leads: NLead[]
  /** So viele neue Leads wurden heute schon kontaktiert */
  leadsNeuHeute?: number
  jobs: NJob[]
  einplanung?: NEinplanung[]
}

export type SchrittArt = 'stoppen' | 'getauscht' | 'klemmt' | 'fehler' | 'posten' | 'bestaetigen' | 'metricool' | 'pruefen' | 'einplanen' | 'drehen' | 'haengt' | 'rechnung' | 'leads'

export interface Schritt {
  key: string
  art: SchrittArt
  prio: number
  kunde: { id: string; name: string; logo: string | null } | null
  titel: string
  satz: string
  aktion: string
  /** Wohin der Knopf fuehrt -- 'posten', 'bestaetigen' und 'einplanen' tun es direkt. */
  ziel: string
  anzahl: number
  videoIds: string[]
  /** Bei 'posten' und 'bestaetigen': jedes Video mit Namen -- verbucht wird nie ungesehen. */
  videos: { id: string; titel: string; datum: string | null }[]
}
export interface Laeuft { key: 'posten' | 'schnitt' | 'abgleich' | 'zahlen'; name: string; text: string; ok: boolean }
export interface NurDu { schritte: Schritt[]; laeuft: Laeuft[] }

const mal = (n: number, eins: string, viele: string) => `${n} ${n === 1 ? eins : viele}`
const kurz = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.`
const euro = (n: number) => n.toLocaleString('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
const minutenVon = (t: string | null) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null)
/** Unter so vielen Tagen Vorlauf muss Nachschub her. */
const VORLAUF_TAGE = 7
const STUNDE = 3600_000

const kern = (t: string | null | undefined) => (t ?? '').toLowerCase().replace(/[^a-z0-9äöüß]/g, '')
/** Ist der Metricool-Eintrag nachweislich dieses Video? Die Verknuepfung selbst
 *  entsteht oft nur ueber den Tag und beweist nichts. */
export function gleicheCaption(titel: string | null | undefined, caption: string | null | undefined): boolean {
  const k = kern(titel)
  return k.length >= 20 && kern(caption).startsWith(k)
}

export function wannText(datum: string, uhrzeit: string | null, tag: string): string {
  const d = datum === tag ? 'heute' : datum === datumPlus(tag, 1) ? 'morgen' : `am ${kurz(datum)}`
  return uhrzeit ? `${d} ${uhrzeit.slice(0, 5)}` : d
}

export function nurDu(e: NurDuEingang): NurDu {
  const { tag } = e
  const schritte: Schritt[] = []
  const laufend = new Set(e.auftraege.filter((a) => a.status === 'laeuft' || a.status === 'offen' || (a.status === 'uebergeben' && a.chat_status !== 'fehler')).map((a) => a.video_id))
  // Ein Video kann mehrere Eintraege haben: Fehler schlaegt veroeffentlicht schlaegt geplant.
  // Entwuerfe zaehlen nicht -- die gehen nicht raus.
  const RANG = ['geplant', 'veroeffentlicht', 'fehler']
  const uploadVon = new Map<string, NUpload>()
  for (const u of e.uploads) {
    if (!u.video_id || u.ueberholt_am || !RANG.includes(u.status)) continue
    const alt = uploadVon.get(u.video_id)
    if (!alt || RANG.indexOf(u.status) > RANG.indexOf(alt.status)) uploadVon.set(u.video_id, u)
  }
  const entwurf = new Set(e.uploads.filter((u) => u.video_id && u.status === 'entwurf').map((u) => u.video_id!))
  // Final oder Schnitt gescheitert: nicht "fertig" -- steht schon bei den haengenden Auftraegen
  const gescheitert = new Set(e.auftraege.filter((a) => a.status === 'fehler' || a.chat_status === 'fehler').map((a) => a.video_id))
  /** Einplanen gescheitert oder mittendrin abgebrochen: nie blind wiederholen */
  const klemmtBei = new Set((e.einplanung ?? []).filter((x) => x.status === 'fehler' || (x.status === 'laeuft' && e.jetzt - Date.parse(x.gestartet_am) > STUNDE)
    // eingeplant, aber im Abgleich nicht (mehr) zu finden
    || (x.status === 'fertig' && e.jetzt - Date.parse(x.gestartet_am) > 12 * STUNDE)).map((x) => x.video_id))
  const upStatus = (v: NVideo) => uploadVon.get(v.id)?.status
  /** Sicher raus: Metricool sagt veroeffentlicht UND die Caption passt */
  const sicherRaus = (v: NVideo) => v.status === 'planned' && upStatus(v) === 'veroeffentlicht' && gleicheCaption(uploadVon.get(v.id)!.titel, v.caption)
  const nenne = (vs: NVideo[]) => vs.map((v) => ({ id: v.id, titel: v.title ?? 'Video', datum: v.scheduled_date }))
  const phase = (v: NVideo) => phaseVon(v as unknown as PVideo, laufend.has(v.id) ? 'laeuft' : null)

  for (const k of e.kunden) {
    const kunde = { id: k.id, name: k.name, logo: k.logo_url }
    const bonus = rangVon(k.client_type) === 0 ? 5 : 0
    const vids = e.videos.filter((v) => v.client_id === k.id && v.status !== 'posted' && !sicherRaus(v))
    const setze = (s: Omit<Schritt, 'kunde' | 'key' | 'anzahl' | 'videos'> & { videos?: Schritt['videos'] }) =>
      schritte.push({ videos: [], ...s, prio: s.prio + bonus, kunde, key: `${s.art}-${k.id}`, anzahl: Math.max(1, s.videoIds.length) })

    // --- 0. Kunde will etwas aendern, der Post in Metricool zeigt aber noch die alte Fassung.
    // Das kann nur ein Mensch dort loesen -- gilt auch fuer pausierte Kunden.
    const alt = e.uploads.filter((u) => u.client_id === k.id && u.video_id && u.ueberholt_am && (u.status === 'veroeffentlicht' || (u.status === 'geplant' && u.datum >= tag)))
      .sort((a, b) => a.datum.localeCompare(b.datum))
    const ueberholt = new Set(alt.map((u) => u.video_id!))
    for (const u of alt) {
      const v = e.videos.find((x) => x.id === u.video_id)
      if (!v) continue
      const wann = wannText(u.datum, u.uhrzeit, tag)
      const neu = !!v.freigegeben_am && Date.parse(v.freigegeben_am) > Date.parse(u.ueberholt_am!)
      const s: Pick<Schritt, 'art' | 'titel' | 'satz' | 'aktion'> = u.status === 'veroeffentlicht'
        ? { art: 'getauscht', titel: `Alte Fassung ist draußen: ${v.title ?? 'Video'}`, satz: `Der Kunde wollte noch etwas ändern, der Post ging aber ${wann} raus.`, aktion: 'Ist geklärt' }
        : neu
          ? { art: 'getauscht', titel: `In Metricool tauschen: ${v.title ?? 'Video'}`, satz: `Die neue Fassung ist fertig. In Metricool steht ${wann} noch die alte.`, aktion: 'Ist getauscht' }
          : { art: 'stoppen', titel: `In Metricool stoppen: ${v.title ?? 'Video'}`, satz: `Der Kunde will etwas ändern. Der alte Post geht sonst ${wann} raus.`, aktion: 'Wunsch anhören' }
      if (schritte.some((x) => x.key === `${s.art}-${v.id}`)) continue
      schritte.push({ ...s, prio: 120 + bonus, kunde, key: `${s.art}-${v.id}`, anzahl: 1, ziel: `/schnitt/${v.id}`, videoIds: [v.id], videos: nenne([v]) })
    }
    if (k.pausiert) continue

    // --- 1. Hier faellt gerade ein Post aus -------------------------------
    const mitTermin = vids.filter((v) => v.status === 'planned' && v.scheduled_date)
    const kaputt = vids.filter((v) => !ueberholt.has(v.id) && uploadVon.get(v.id)?.status === 'fehler')
    if (kaputt.length) {
      setze({ art: 'fehler', prio: 110, titel: `${mal(kaputt.length, 'Post ist', 'Posts sind')} nicht rausgegangen`,
        satz: `Metricool meldet einen Fehler: ${kaputt[0].title ?? 'Video'}`, aktion: 'Ansehen', ziel: `/client/${k.id}?video=${kaputt[0].id}&open=1`, videoIds: kaputt.map((v) => v.id) })
    }
    const offen = mitTermin.filter((v) => !kaputt.includes(v) && !ueberholt.has(v.id))
    // Portal-Kunden: das Einplanen laeuft von selbst. Melden nur, wenn es klemmt, etwas fehlt oder es knapp wird.
    const automatisch = !!k.portal && k.metricool
    const klemmt = automatisch ? offen.filter((v) => v.scheduled_date! >= tag && !uploadVon.has(v.id) && klemmtBei.has(v.id)) : []
    for (const v of klemmt) {
      schritte.push({ key: `klemmt-${v.id}`, art: 'klemmt', prio: 105 + bonus, kunde, anzahl: 1, ziel: '/plan', videoIds: [v.id], videos: nenne([v]),
        titel: `Einplanen hat geklemmt: ${v.title ?? 'Video'}`, satz: `Soll ${wannText(v.scheduled_date!, v.scheduled_time, tag)} raus. Schau erst in Metricool, ob der Post schon da ist, sonst geht er doppelt raus.`, aktion: 'Ist nicht da, nochmal' })
    }
    const wartet = (v: NVideo) => automatisch && (klemmt.includes(v) || automatikHatZeit(v.scheduled_date!, v.scheduled_time, e.jetzt))
    const fehlt = automatisch ? offen.filter((v) => v.scheduled_date! >= tag && v.scheduled_date! <= datumPlus(tag, 3) && !uploadVon.has(v.id) && !klemmt.includes(v) && wartet(v) && postHindernis(v)) : []
    if (fehlt.length) {
      setze({ art: 'metricool', prio: 95, titel: `${mal(fehlt.length, 'Post kann', 'Posts können')} so noch nicht raus`,
        satz: fehlt.slice(0, 2).map((v) => `${v.title ?? 'Video'}: ${postHindernis(v)}`).join(' · '), aktion: 'Ansehen', ziel: `/client/${k.id}?video=${fehlt[0].id}&open=1`, videoIds: fehlt.map((v) => v.id) })
    }
    const heuteDran = offen.filter((v) => v.scheduled_date === tag && !uploadVon.has(v.id) && !wartet(v))
    if (heuteDran.length) {
      const v = heuteDran[0]
      setze({ art: 'posten', prio: 100, titel: heuteDran.length === 1 ? `Heute posten: ${v.title ?? 'Video'}` : `Heute ${heuteDran.length} Videos posten`,
        satz: heuteDran.some((x) => entwurf.has(x.id)) ? 'Liegt nur als Entwurf in Metricool – geht also nicht von selbst raus.' : k.metricool ? 'Steht nicht in Metricool – geht also nicht von selbst raus.' : 'Kunde ist im CRM nicht mit Metricool verbunden. Erst dort nachsehen, sonst geht es doppelt raus.',
        aktion: 'Ist raus', ziel: `/client/${k.id}?video=${v.id}&open=1`, videoIds: heuteDran.map((x) => x.id), videos: nenne(heuteDran) })
    }
    // Vorbei, aber niemand hat es bestaetigt. Steht der Post in Metricool,
    // kommt die Bestaetigung mit dem naechsten Abgleich -- einen Tag Geduld.
    const vorbei = offen.filter((v) => (v.scheduled_date! < tag && !(upStatus(v) === 'geplant' && v.scheduled_date === datumPlus(tag, -1)))
      || (v.scheduled_date === tag && upStatus(v) === 'veroeffentlicht' && (minutenVon(v.scheduled_time) ?? 1440) <= e.minuten))
      .sort((a, b) => a.scheduled_date!.localeCompare(b.scheduled_date!))
    if (vorbei.length) {
      setze({ art: 'bestaetigen', prio: 70, titel: vorbei.length === 1 ? `Ist „${vorbei[0].title ?? 'das Video'}“ rausgegangen?` : `Sind diese ${vorbei.length} Posts rausgegangen?`,
        satz: vorbei.every((v) => upStatus(v) === 'veroeffentlicht') ? 'Metricool meldet an dem Tag einen Post, aber der Text passt nicht sicher dazu.' : vorbei.length === 1 ? `Geplant für den ${kurz(vorbei[0].scheduled_date!)}, keine Bestätigung da.` : `Geplant ${kurz(vorbei[0].scheduled_date!)} bis ${kurz(vorbei[vorbei.length - 1].scheduled_date!)}, keine Bestätigung da.`,
        aktion: vorbei.length === 1 ? 'Ja, ist raus' : 'Ja, alle raus', ziel: `/client/${k.id}`, videoIds: vorbei.map((v) => v.id), videos: nenne(vorbei) })
    }
    const nurCrm = k.metricool ? offen.filter((v) => v.scheduled_date! > tag && v.scheduled_date! <= datumPlus(tag, 3) && !uploadVon.has(v.id) && !wartet(v)) : []
    if (nurCrm.length) {
      setze({ art: 'metricool', prio: 95, titel: `${mal(nurCrm.length, 'Post fehlt', 'Posts fehlen')} in Metricool`,
        satz: `Im CRM ${wannText(nurCrm[0].scheduled_date!, nurCrm[0].scheduled_time, tag)} geplant, würde aber nicht rausgehen.`, aktion: 'Ansehen', ziel: '/plan', videoIds: nurCrm.map((v) => v.id) })
    }

    // --- 2. Der eine naechste Schritt -------------------------------------
    const kommend = [...mitTermin.filter((v) => v.scheduled_date! >= tag).map((v) => v.scheduled_date!),
      ...e.uploads.filter((u) => u.client_id === k.id && u.status === 'geplant' && u.datum >= tag).map((u) => u.datum)].sort()
    const reicht = kommend[kommend.length - 1] ?? null
    const leer = k.ziel > 0 && !reicht
    const lage = reicht ? `Eingeplant bis ${kurz(reicht)}` : k.ziel > 0 ? 'Nichts eingeplant' : 'Ohne festes Ziel'
    const dringend = leer ? 90 : k.ziel > 0 ? (reicht! < datumPlus(tag, VORLAUF_TAGE) ? 80 : 60) : 40

    const pruefen = vids.filter((v) => phase(v) === 'pruefen').sort((a, b) => (a.vorschau_am ?? '9').localeCompare(b.vorschau_am ?? '9'))
    const bereit = vids.filter((v) => phase(v) === 'bereit' && !gescheitert.has(v.id))
    const material = vids.filter((v) => ['gedreht', 'schnitt'].includes(phase(v)))
    if (pruefen.length) {
      const seit = pruefen[0].vorschau_am ? Math.floor((e.jetzt - Date.parse(pruefen[0].vorschau_am)) / (24 * STUNDE)) : 0
      setze({ art: 'pruefen', prio: dringend, titel: `${mal(pruefen.length, 'Video', 'Videos')} ansehen`,
        satz: `${lage}${seit >= 2 ? ` · wartet seit ${seit} Tagen` : ''}`, aktion: 'Ansehen', ziel: `/schnitt/${pruefen[0].id}`, videoIds: pruefen.map((v) => v.id) })
    } else if (bereit.length) {
      setze({ art: 'einplanen', prio: dringend, titel: `${mal(bereit.length, 'fertiges Video', 'fertige Videos')} einplanen`,
        satz: `${lage}${k.metricool ? '' : ' · ohne Metricool-Konto'}`, aktion: 'Tage verteilen', ziel: `/client/${k.id}`, videoIds: bereit.map((v) => v.id) })
    } else if (k.ziel > 0 && !material.length && !k.naechster_dreh && (!reicht || reicht < datumPlus(tag, VORLAUF_TAGE))) {
      setze({ art: 'drehen', prio: dringend - 5, titel: 'Drehtag ansetzen', satz: `${lage} · kein Material da${k.gepostet < k.ziel ? ` · ${k.gepostet} von ${k.ziel} gepostet` : ''}`, aktion: 'Drehtag setzen', ziel: '/produktion?drehtage=1', videoIds: [] })
    }
  }

  // --- 3. Quer ueber alle Kunden ------------------------------------------
  const titel = new Map(e.videos.map((v) => [v.id, v.title ?? 'Video']))
  const pause = new Set(e.kunden.filter((k) => k.pausiert).map((k) => k.id))
  const haengt = e.auftraege.filter((a) => titel.has(a.video_id) && !pause.has(a.client_id) && (a.status === 'fehler' || a.chat_status === 'fehler' || (a.status !== 'laeuft' && e.jetzt - Date.parse(a.created_at) > 24 * STUNDE)))
  if (haengt.length) {
    const namen = [...new Set(haengt.map((a) => titel.get(a.video_id)!))]
    schritte.push({ key: 'haengt', art: 'haengt', prio: 75, kunde: null, videos: [], anzahl: haengt.length, videoIds: haengt.map((a) => a.video_id),
      titel: `${mal(haengt.length, 'Schnitt-Auftrag hängt', 'Schnitt-Aufträge hängen')}`, satz: namen.slice(0, 3).join(', ') + (namen.length > 3 ? ' …' : ''),
      aktion: 'Ansehen', ziel: namen.length === 1 ? `/schnitt/${haengt[0].video_id}` : '/schnitt' })
  }
  const mahnen = e.rechnungen.filter((r) => r.due_date < tag)
  if (mahnen.length) {
    schritte.push({ key: 'rechnung', art: 'rechnung', prio: 65, kunde: null, videos: [], anzahl: mahnen.length, videoIds: [],
      titel: `${mal(mahnen.length, 'Rechnung', 'Rechnungen')} überfällig`, satz: `${euro(mahnen.reduce((s, r) => s + r.betrag, 0))} · ${mahnen.slice(0, 2).map((r) => r.name).join(', ')}`, aktion: 'Ansehen', ziel: '/rechnungen' })
  }
  // Derselbe Stapel wie auf der Seite Leads: Laufendes zuerst, dazu hoechstens drei neue am Tag
  const dran = stapel(e.leads, tag, e.leadsNeuHeute ?? 0).dran
  if (dran.length) {
    const warm = dran.some((l) => l.stage !== 'new')
    schritte.push({ key: 'leads', art: 'leads', prio: warm ? 35 : 20, kunde: null, videos: [], anzahl: dran.length, videoIds: [],
      titel: `${mal(dran.length, 'Lead ist', 'Leads sind')} dran`,
      satz: dran.slice(0, 3).map((l) => l.name).join(', ') + (dran.length > 3 ? ' …' : ''), aktion: 'Durchgehen', ziel: '/leads' })
  }
  schritte.sort((a, b) => b.prio - a.prio || b.anzahl - a.anzahl || (a.kunde?.name ?? '').localeCompare(b.kunde?.name ?? ''))

  // --- 4. Was von selbst laeuft -------------------------------------------
  const name = new Map(e.kunden.map((k) => [k.id, k.name]))
  const raus = e.uploads.filter((u) => u.status === 'geplant' && (u.datum > tag || (u.datum === tag && (minutenVon(u.uhrzeit) ?? 1440) >= e.minuten)))
    .sort((a, b) => a.datum.localeCompare(b.datum) || (a.uhrzeit ?? '99').localeCompare(b.uhrzeit ?? '99'))
  const arbeitet = e.auftraege.filter((a) => a.status === 'laeuft' || ['laeuft', 'gesendet', 'wartet'].includes(a.chat_status ?? '')).length
  const job = (j: string) => e.jobs.find((x) => x.job === j)
  const alter = (j?: NJob) => (j?.last_ok ? e.jetzt - Date.parse(j.last_ok) : Infinity)
  const sync = job('metricool-sync')
  const zahlenFehler = [job('posts-abgleich'), job('refresh-stats')].map((j) => j?.last_error).find(Boolean)
  const laeuft: Laeuft[] = [
    { key: 'posten', name: 'Posten', ok: raus.length > 0,
      text: raus.length ? `${mal(raus.length, 'Post', 'Posts')} eingeplant, nächster ${wannText(raus[0].datum, raus[0].uhrzeit, tag)}${name.get(raus[0].client_id) ? ` · ${name.get(raus[0].client_id)}` : ''}` : 'In Metricool steht nichts an' },
    { key: 'schnitt', name: 'Schnitt', ok: true, text: arbeitet ? `${mal(arbeitet, 'Video', 'Videos')} in Arbeit` : 'Wartet auf dein nächstes OK' },
    { key: 'abgleich', name: 'Abgleich', ok: alter(sync) < 26 * STUNDE, text: sync?.last_ok ? (alter(sync) < 26 * STUNDE ? 'Metricool und CRM sind auf einem Stand' : `Metricool seit ${kurz(alsDatum(sync.last_ok))} nicht mehr abgeglichen`) : 'Metricool noch nie abgeglichen' },
    { key: 'zahlen', name: 'Zahlen', ok: !zahlenFehler, text: !zahlenFehler ? 'Views und Links kommen täglich' : /limit exceeded/i.test(zahlenFehler) ? 'Apify-Monatslimit erreicht – Views und Links stehen still' : 'Letzter Abruf hatte Fehler' },
  ]
  return { schritte, laeuft }
}

/** Alles laden und rechnen. */
export async function ladeNurDu(): Promise<NurDu> {
  const tag = heute()
  const [pk, cl, vi, up, au, re, le, jo, ek, po, ep] = await Promise.all([
    supabase.from('pilot_kunden').select('client_id, name, logo_url, client_type, ziel, gepostet, pausiert_seit, naechster_drehtag'),
    supabase.from('clients').select('id, name, metricool_brand_id'),
    supabase.from('videos').select('id, client_id, title, status, produktion_stufe, scheduled_date, scheduled_time, vorschau_am, prep_shot, script, caption, freigegeben_am, dropbox_pfad').is('deleted_at', null).neq('status', 'posted').limit(1500),
    supabase.from('uploads').select('client_id, video_id, datum, uhrzeit, status, titel, ueberholt_am').is('deleted_at', null).gte('datum', datumPlus(tag, -30)).limit(1000),
    supabase.from('video_aenderungen').select('id, video_id, client_id, art, status, chat_status, created_at').is('deleted_at', null).in('status', ['offen', 'laeuft', 'uebergeben', 'fehler']),
    supabase.from('invoices').select('id, client_id, recipient, gross, amount, open_amount, due_date').eq('status', 'sent').lt('due_date', tag),
    supabase.from('leads').select('id, name, stage, next_followup, phone, notes').is('deleted_at', null).in('stage', ['new', 'contacted', 'talking', 'offer']),
    supabase.from('system_status').select('job, last_ok, last_error'),
    supabase.from('activities').select('lead_id, created_at').not('lead_id', 'is', null).like('body', `${ERSTKONTAKT}%`).gte('created_at', `${datumPlus(tag, -1)}T00:00:00Z`),
    supabase.from('kunden_portale').select('client_id').eq('aktiv', true),
    supabase.from('portal_einplanung').select('video_id, status, gestartet_am, grund').gte('gestartet_am', `${datumPlus(tag, -7)}T00:00:00Z`),
  ])
  // Lieber der alte Stand als ein falsches "Alles erledigt"
  for (const r of [pk, cl, vi, up, au, re, le, jo, ek, po, ep]) if (r.error) throw r.error
  const c = new Map(((cl.data ?? []) as { id: string; name: string; metricool_brand_id: string | null }[]).map((x) => [x.id, x]))
  const portale = new Set(((po.data ?? []) as { client_id: string }[]).map((x) => x.client_id))
  const jetzt = new Date()
  const [h, m] = new Intl.DateTimeFormat('de-DE', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(jetzt).split(':').map(Number)
  return nurDu({
    tag, minuten: h * 60 + m, jetzt: jetzt.getTime(),
    kunden: ((pk.data ?? []) as any[]).map((k) => ({
      id: k.client_id, name: k.name, logo_url: k.logo_url, client_type: k.client_type, ziel: Number(k.ziel ?? 0), gepostet: Number(k.gepostet ?? 0),
      pausiert: !!k.pausiert_seit, metricool: !!c.get(k.client_id)?.metricool_brand_id, naechster_dreh: k.naechster_drehtag ?? null, portal: portale.has(k.client_id),
    })),
    videos: (vi.data ?? []) as NVideo[], uploads: (up.data ?? []) as NUpload[], auftraege: (au.data ?? []) as NAuftrag[],
    rechnungen: ((re.data ?? []) as any[]).map((r) => ({ id: r.id, name: c.get(r.client_id)?.name ?? r.recipient ?? 'Rechnung', betrag: Number(r.open_amount ?? r.gross ?? r.amount ?? 0), due_date: r.due_date })),
    leads: (le.data ?? []) as NLead[],
    leadsNeuHeute: new Set(((ek.data ?? []) as { lead_id: string; created_at: string }[]).filter((x) => alsDatum(x.created_at) === tag).map((x) => x.lead_id)).size,
    jobs: (jo.data ?? []) as NJob[], einplanung: (ep.data ?? []) as NEinplanung[],
  })
}

/**
 * "Ja, ist raus": als gepostet verbuchen -- zum geplanten Zeitpunkt, nicht zu jetzt.
 * Zaehlt nur, was JETZT noch eingeplant und vorbei ist: hat Lion es inzwischen
 * verschoben oder geloescht, bleibt es unberuehrt. Gibt zurueck, wie viele es waren.
 */
export async function rausBestaetigen(ids: string[]): Promise<{ anzahl: number; fehler: string | null }> {
  const tag = heute()
  const { data, error } = await supabase.from('videos').select('id, scheduled_date, scheduled_time')
    .in('id', ids).eq('status', 'planned').is('deleted_at', null).lte('scheduled_date', tag)
  if (error) return { anzahl: 0, fehler: error.message }
  let anzahl = 0
  for (const v of (data ?? []) as { id: string; scheduled_date: string; scheduled_time: string | null }[]) {
    if (v.scheduled_date === tag && (!v.scheduled_time || Date.parse(berlinZeit(v.scheduled_date, v.scheduled_time)) > Date.now())) continue
    const { data: neu, error: e } = await supabase.from('videos').update({
      status: 'posted', posted_at: nieInZukunft(berlinZeit(v.scheduled_date, v.scheduled_time ?? '12:00')),
      prep_shot: true, prep_edited: true, prep_scheduled: true,
      // Nicht ueber "das neueste Posting" verlinken -- das waere bei alten Posts das falsche.
      link_fetch_state: 'fertig', link_fetch_at: null,
    }).eq('id', v.id).eq('status', 'planned').eq('scheduled_date', v.scheduled_date).is('deleted_at', null).select('id')
    if (e) return { anzahl, fehler: e.message }
    anzahl += neu?.length ?? 0
  }
  if (anzahl) window.dispatchEvent(new Event('daten-geaendert'))
  return { anzahl, fehler: null }
}

const nieInZukunft = (iso: string) => (Date.parse(iso) > Date.now() ? new Date().toISOString() : iso)

/** Deutsche Ortszeit -> ISO, auch ueber die Zeitumstellung. */
export function berlinZeit(datum: string, zeit: string): string {
  const roh = Date.parse(`${datum}T${zeit.slice(0, 5)}:00Z`)
  const t = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Berlin', timeZoneName: 'longOffset' }).formatToParts(new Date(roh)).find((x) => x.type === 'timeZoneName')?.value ?? 'GMT+01:00'
  const std = Number(/GMT([+-]\d+)/.exec(t)?.[1] ?? 1)
  return new Date(roh - std * STUNDE).toISOString()
}

/** Alter Metricool-Post ist getauscht oder geklaert: der Abgleich zaehlt ihn wieder normal. */
export async function postGeklaert(ids: string[]): Promise<string | null> {
  const { error } = await supabase.rpc('portal_post_geklaert', { p_videos: ids })
  return error?.message ?? null
}

/** Post ist sicher nicht in Metricool: die Cloud-Aufgabe darf es nochmal versuchen. */
export async function nochmalEinplanen(id: string): Promise<string | null> {
  const { error } = await supabase.rpc('portal_einplanen_nochmal', { p_video: id })
  return error?.message ?? null
}
