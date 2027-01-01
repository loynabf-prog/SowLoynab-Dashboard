// Schnitt-Raum: Helfer fuer Liste und Korrektur-Player (0081).
// Fassie 17.11.2026: Kunden -> Videos, nach Deadline; im Player pausieren,
// Text schreiben, Claude weiss die genaue Sekunde.

import { dropbox, type Eintrag } from './medien'
import { alsDatum } from './datum'

export interface Kommentar {
  id: string
  video_id: string
  datei: string | null
  sekunde: number
  bis_sekunde: number | null
  x: number | null
  y: number | null
  text: string
  erledigt: boolean
  aenderung_id: string | null
  member_id: string | null
  created_at: string
  allgemein?: boolean
  standbild?: string | null
  audio_pfad?: string | null
  transkript_status?: 'wartet' | 'laeuft' | 'fertig' | 'fehler' | null
  vorschau_version?: number | null
  /** Kam vom Kunden ueber den Freigabe-Link (0097) */
  kunde_name?: string | null
  /** Vorlaeufiger Text der Browser-Erkennung, bis Whisper fertig ist (0098). */
  diktat_text?: string | null
}

/** Text einer Korrektur: Whisper-/getippter Text, sonst der vorlaeufige Diktat-Text. */
export function korrekturInhalt(k: Pick<Kommentar, 'text' | 'diktat_text' | 'transkript_status'>): string {
  const text = (k.text ?? '').trim()
  const diktat = (k.diktat_text ?? '').trim()
  const wartet = k.transkript_status === 'wartet' || k.transkript_status === 'laeuft'
  return wartet || !text ? [text, diktat].filter(Boolean).join(' ') : text
}

/** Stand eines Videos im Schnitt (Anzeige unter /schnitt). Quelle: produktion_stufe + Mac-Dienst (0092). */
export interface SchnittStand {
  produktion_stufe: string | null
  status: string
  schnitt_in_arbeit?: boolean | null
  vorschau_version?: number | null
  vorschau_pfad?: string | null
  dropbox_pfad?: string | null
}
export type SchnittLage = 'korrektur' | 'in_arbeit' | 'vorschau' | 'fertig' | 'eingeplant' | 'offen'

export function schnittLage(v: SchnittStand): SchnittLage {
  if (v.status === 'planned' || v.status === 'posted') return 'eingeplant'
  if (v.produktion_stufe === 'feinschliff') return 'korrektur'
  // 'ready' + Pruefung = war fertig, wird wieder angefasst (z. B. Wunsch aus dem Kunden-Portal)
  if (v.produktion_stufe === 'fertig' || (v.status === 'ready' && v.produktion_stufe !== 'pruefung')) return 'fertig'
  if (v.schnitt_in_arbeit) return 'in_arbeit'
  if (v.produktion_stufe === 'pruefung' || v.vorschau_pfad) return 'vorschau'
  if (v.produktion_stufe === 'roh') return 'in_arbeit'
  return 'offen'
}

export function schnittLageText(v: SchnittStand): string {
  const nr = v.vorschau_version ? ` v${v.vorschau_version}` : ''
  switch (schnittLage(v)) {
    case 'korrektur': return 'Korrektur läuft'
    case 'in_arbeit': return v.vorschau_version ? `Wird geschnitten · v${v.vorschau_version} da` : 'Wird geschnitten'
    case 'vorschau': return `Vorschau${nr} da`
    case 'fertig': return v.dropbox_pfad?.includes('/3 Zum Posten/') ? 'Final in 3 Zum Posten' : braucheFinal(v.dropbox_pfad) ? 'Freigegeben · Final läuft' : 'Freigegeben'
    case 'eingeplant': return 'Eingeplant'
    default: return 'Noch kein Schnitt'
  }
}

export const IN_ARBEIT = '/Sow & Loynab Media/2 In Arbeit/'

/**
 * Nach "Passt – freigeben" macht der Schnitt-Chat das Final (volle Qualitaet, ohne Metadaten),
 * der Mac-Dienst legt es nach 3 Zum Posten und den Arbeitsordner ins Archiv (0093).
 * Geht nur, wenn das Video einen eigenen Ordner direkt in "2 In Arbeit" hat.
 */
export function braucheFinal(pfad: string | null | undefined): boolean {
  if (!pfad?.startsWith(IN_ARBEIT)) return false
  const name = pfad.slice(IN_ARBEIT.length).replace(/\/+$/, '')
  return name.length > 0 && !name.includes('/') && !name.includes('..')
}

export const FPS = 30

/** 12.4 -> "0:12". Fassie (17.11.): ungefaehre Stelle reicht, keine Frames. */
export function zeit(s: number): string {
  const t = Math.max(0, Math.round(s))
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
}

/** Deadline-Ampel: ueberfaellig / bald (<= 2 Tage) / ok / ohne */
export function deadlineLage(datum: string | null, heute: string): 'ueber' | 'bald' | 'ok' | 'ohne' {
  if (!datum) return 'ohne'
  if (datum < heute) return 'ueber'
  const tage = (Date.parse(datum) - Date.parse(heute)) / 86400_000
  return tage <= 2 ? 'bald' : 'ok'
}

export function deadlineText(datum: string | null, heute: string): string {
  if (!datum) return 'ohne Termin'
  const tage = Math.round((Date.parse(datum) - Date.parse(heute)) / 86400_000)
  if (tage === 0) return 'heute'
  if (tage === 1) return 'morgen'
  if (tage === -1) return 'seit gestern'
  if (tage < 0) return `seit ${-tage} Tagen`
  if (tage < 7) return `in ${tage} Tagen`
  return new Date(datum + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })
}

/** Der Bestellzettel fuer den Schnitt-Chat: "bei 0:07 – …", am Ende "allgemein – …". */
export function korrekturText(titel: string, kunde: string, datei: string | null, liste: Kommentar[]): string {
  // Auch Kundentext landet hier: ein Umbruch darf keine eigene Anweisungszeile werden
  const einzeilig = (x: string) => x.replace(/[\r\n]+/g, ' ').trim()
  const mitZeit = liste.filter((k) => !k.allgemein).sort((a, b) => a.sekunde - b.sekunde)
  const allgemein = liste.filter((k) => k.allgemein)
  const zeilen = mitZeit.map((k) => {
    const wann = k.bis_sekunde != null ? `${zeit(k.sekunde)}–${zeit(k.bis_sekunde)}` : zeit(k.sekunde)
    const wo = k.x != null && k.y != null ? ` [zeigt ungefähr auf: ${Math.round(k.x * 100)} % von links, ${Math.round(k.y * 100)} % von oben]` : ''
    return `• bei ${wann} – ${einzeilig(korrekturInhalt(k))}${wo}`
  })
  return [
    `Korrekturen ${einzeilig(kunde)} – ${einzeilig(titel)}`,
    datei ? `Vorschau: ${einzeilig(datei)}` : null,
    '',
    ...zeilen,
    ...allgemein.map((k) => `• allgemein – ${einzeilig(korrekturInhalt(k))}`),
  ].filter((z) => z !== null).join('\n')
}

/** Vorschau-Dateien eines Videos aus Dropbox, neueste zuerst (Vorschau*.mp4 bevorzugt). */
export async function vorschauDateien(ordner: string[]): Promise<Eintrag[]> {
  const alle: Eintrag[] = []
  for (const o of ordner) {
    try {
      const liste = await dropbox.liste(o)
      alle.push(...liste.filter((e) => e.art === 'video'))
      for (const unter of liste.filter((e) => e.ordner && /vorschau|export|render/i.test(e.name))) {
        try { alle.push(...(await dropbox.liste(unter.pfad)).filter((e) => e.art === 'video')) } catch { /* egal */ }
      }
      if (alle.length) break
    } catch { /* Ordner fehlt: naechsten probieren */ }
  }
  const punkte = (e: Eintrag) => (/vorschau|preview/i.test(e.name) ? 1 : 0)
  return alle.sort((a, b) => punkte(b) - punkte(a) || (b.geaendert ?? '').localeCompare(a.geaendert ?? ''))
}

// ---------- Gemerkte Korrekturen / Serien-Vorgaben (0095, 08.12.2026)

export interface Vorgabe {
  id: string
  client_id: string
  /** Titel-Praefix der Serie (z. B. "MHZ S1"); null = alle Videos des Kunden */
  serie: string | null
  text: string
  referenz_video_id: string | null
  referenz_sekunde: number | null
  automatisch: boolean
  created_at: string
  referenz?: { title: string | null; dropbox_pfad: string | null; archiv_pfad: string | null } | null
}

/** Serie aus dem Titel: alles vor " – " / " - " (z. B. "MHZ S1 – Sulti Kebab" -> "MHZ S1"). */
export function serieVon(titel: string | null | undefined): string | null {
  const m = (titel ?? '').match(/^(.+?)\s+[–—-]\s+\S/)
  const s = m?.[1]?.trim()
  return s && s.length >= 2 ? s : null
}

/** Aktion fuer die Schnitt-Liste (23.12.2026): "MHZ S1 – Elben" -> Samstag 1, "Beauty Day 16.12. – …" -> Beauty Day 16.12. */
export function aktionVon(titel: string | null | undefined): string | null {
  const serie = serieVon(titel)
  if (!serie) return null
  const samstag = serie.match(/^MHZ S(\d+)$/i)
  if (samstag) return `Samstag ${Number(samstag[1])}`
  return /^MHZ$/i.test(serie) ? 'Alle Samstage' : serie
}

/** Titel ohne den Aktions-Teil davor ("MHZ S1 – Elben" -> "Elben"). */
export function titelOhneAktion(titel: string | null | undefined): string {
  const t = titel ?? ''
  return serieVon(t) ? t.replace(/^(.+?)\s+[–—-]\s+/, '') : t
}

export interface AktionsGruppe<T> { name: string | null; videos: T[]; fertig: number; vorschau: number; laeuft: number; offen: number }

/** Videos eines Kunden nach Aktion: Samstage zuerst (1, 2, 3 …), dann Sondertage, Rest (name = null) am Ende. */
export function nachAktion<T extends SchnittStand & { title: string | null }>(videos: T[]): AktionsGruppe<T>[] {
  const m = new Map<string | null, T[]>()
  for (const v of videos) { const a = aktionVon(v.title); m.set(a, [...(m.get(a) ?? []), v]) }
  const rang = (n: string | null) => (n === null ? 3 : /^Samstag \d+$/.test(n) ? 0 : n === 'Alle Samstage' ? 1 : 2)
  const reihe: SchnittLage[] = ['vorschau', 'korrektur', 'in_arbeit', 'offen', 'fertig', 'eingeplant']
  return [...m.entries()]
    .sort(([a], [b]) => rang(a) - rang(b) || (a ?? '').localeCompare(b ?? '', 'de', { numeric: true }))
    .map(([name, vs]) => {
      const zahl = (...l: SchnittLage[]) => vs.filter((v) => l.includes(schnittLage(v))).length
      return {
        name,
        videos: [...vs].sort((a, b) => reihe.indexOf(schnittLage(a)) - reihe.indexOf(schnittLage(b)) || (a.title ?? '').localeCompare(b.title ?? '', 'de')),
        fertig: zahl('fertig', 'eingeplant'), vorschau: zahl('vorschau'), laeuft: zahl('in_arbeit', 'korrektur'), offen: zahl('offen'),
      }
    })
}

/** Gilt die Vorgabe fuer dieses Video? (gleicher Kunde, Serie passt oder gilt fuer alle) */
export function vorgabePasst(g: Pick<Vorgabe, 'client_id' | 'serie'>, v: { client_id: string; title: string | null }): boolean {
  if (g.client_id !== v.client_id) return false
  if (!g.serie) return true
  return serieVon(v.title)?.toLowerCase() === g.serie.toLowerCase()
}

/** Automatische Vorgaben, die bei der naechsten Korrektur dieses Videos mitgehen. */
export function offeneVorgaben(alle: Vorgabe[], schonErledigt: Set<string>, v: { id: string; client_id: string; title: string | null }): Vorgabe[] {
  return alle.filter((g) => g.automatisch && g.referenz_video_id !== v.id && !schonErledigt.has(g.id) && vorgabePasst(g, v))
}

/** Kurzer Text fuer die Schnellauswahl / Korrektur ("…, so wie in „Biano“ bei 0:12"). */
export function vorgabeKurz(g: Vorgabe): string {
  const ref = g.referenz?.title ? ` – Vorbild: „${g.referenz.title}“${g.referenz_sekunde != null ? ` bei ${zeit(Number(g.referenz_sekunde))}` : ''}` : ''
  return `${g.text.trim()}${ref}`
}

/** Abschnitt fuer den Korrektur-Zettel an den Schnitt-Chat. */
export function vorgabenText(liste: Vorgabe[]): string {
  if (!liste.length) return ''
  const einzeilig = (x: string) => x.replace(/[\r\n]+/g, ' ').trim()
  const zeilen = liste.map((g) => {
    // Nur den Ordnernamen (direkt in "2 In Arbeit"); den echten Pfad prueft der Mac-Dienst selbst.
    const name = braucheFinal(g.referenz?.dropbox_pfad) ? g.referenz!.dropbox_pfad!.slice(IN_ARBEIT.length).replace(/\/+$/, '') : null
    const vorbild = g.referenz?.title
      ? `\n  Vorbild: Video „${einzeilig(g.referenz.title)}“${g.referenz_sekunde != null ? ` bei ${zeit(Number(g.referenz_sekunde))}` : ''}${name ? `\n  Vorbild-Ordner: ${einzeilig(name)}` : ''}`
      : ''
    return `• ${einzeilig(g.text)}${vorbild}`
  })
  return '\n\n' + [
    `Serien-Vorgaben (gelten für ${liste.some((g) => g.serie) ? 'die ganze Serie' : 'alle Videos des Kunden'} – Stil übernehmen, aber an dieses Video und seine Höhepunkte anpassen):`,
    ...zeilen,
  ].join('\n')
}

// ---------------------------------------------------------------------------
// Sammelrunde (08.12.2026): gemerkte Vorgaben mit einem Tipp an alle Videos eines
// Kunden schicken, die gerade mit Vorschau auf Fassie warten. Laeuft ueber Fassies
// eigenen Login (wie "Korrektur abschicken"), nur eben fuer viele Videos auf einmal.

export interface SammelVideo extends SchnittStand {
  id: string
  title: string | null
  client_id: string
}

export interface SammelPlan<V extends SammelVideo> {
  senden: { v: V; vorgaben: Vorgabe[] }[]
  uebersprungen: { v: V; grund: string }[]
}

/**
 * Welche Videos bekommen jetzt welche Vorgaben?
 * - nur Videos mit Vorschau, die auf Fassie warten (Stufe 'pruefung' bzw. Vorschau da)
 * - kein offener Auftrag (Korrektur/Final wartet oder laeuft)
 * - keine eigenen, noch nicht abgeschickten Korrekturen (die soll Fassie selbst mitschicken)
 * - mindestens eine offene automatische Vorgabe
 */
export function sammelPlan<V extends SammelVideo>(
  videos: V[],
  vorgaben: Vorgabe[],
  erledigt: Map<string, Set<string>>,
  offeneAuftraege: Set<string>,
  offeneKorrekturen: Map<string, number>,
): SammelPlan<V> {
  const plan: SammelPlan<V> = { senden: [], uebersprungen: [] }
  for (const v of videos) {
    // wartet mit Vorschau auf Fassie (auch wenn der Posting-Status schon "ready" ist)
    const wartet = v.produktion_stufe !== 'fertig' && v.produktion_stufe !== 'feinschliff' && !v.schnitt_in_arbeit && v.status !== 'planned' && v.status !== 'posted'
      && (v.produktion_stufe === 'pruefung' || schnittLage(v) === 'vorschau')
    if (!wartet) continue
    const gs = offeneVorgaben(vorgaben, erledigt.get(v.id) ?? new Set(), v)
    if (!gs.length) continue
    if (offeneAuftraege.has(v.id)) { plan.uebersprungen.push({ v, grund: 'Auftrag läuft schon' }); continue }
    const n = offeneKorrekturen.get(v.id) ?? 0
    if (n > 0) { plan.uebersprungen.push({ v, grund: `${n} eigene Korrektur${n === 1 ? '' : 'en'} noch nicht abgeschickt` }); continue }
    plan.senden.push({ v, vorgaben: gs })
  }
  return plan
}

// ---------- "Kürzlich geändert" (31.12.2026)

export interface AktivesVideo extends SchnittStand {
  id: string
  title: string | null
  updated_at?: string | null
  vorschau_am?: string | null
}

/** Letzte Änderung: Video selbst, neue Vorschau, Korrektur oder Auftrag -- was am neuesten ist (ms). */
export function zuletztGeaendert(v: AktivesVideo, korrekturen: Map<string, string>): number {
  return Math.max(0, ...[v.updated_at, v.vorschau_am, korrekturen.get(v.id)].map((x) => (x ? Date.parse(x) || 0 : 0)))
}

/** "gerade eben", "vor 5 Min.", "vor 3 Std.", "gestern", "vor 4 Tagen", danach das Datum */
export function wannText(ms: number, jetzt = Date.now()): string {
  const min = Math.floor((jetzt - ms) / 60_000)
  if (min < 1) return 'gerade eben'
  if (min < 60) return `vor ${min} Min.`
  const tage = Math.round((Date.parse(alsDatum(jetzt)) - Date.parse(alsDatum(ms))) / 86400_000)
  if (tage === 0) return `vor ${Math.floor(min / 60)} Std.`
  if (tage === 1) return 'gestern'
  if (tage < 7) return `vor ${tage} Tagen`
  return `am ${alsDatum(ms).split('-').reverse().slice(0, 2).join('.')}.`
}

/**
 * Neueste Änderung zuerst. Videos ganz ohne Schnitt und ohne Korrektur stehen dahinter: sie werden
 * oft in Sammel-Eintragungen angefasst und würden sonst das zuletzt bearbeitete Video verdrängen.
 */
export function nachAenderung<V extends AktivesVideo>(liste: V[], korrekturen: Map<string, string>): V[] {
  const ruht = (v: V) => Number(schnittLage(v) === 'offen' && !korrekturen.has(v.id))
  return [...liste].sort((a, b) => ruht(a) - ruht(b) || zuletztGeaendert(b, korrekturen) - zuletztGeaendert(a, korrekturen) || (a.title ?? '').localeCompare(b.title ?? '', 'de'))
}

// ---------- Waechter fuers Abspielen (01.01.2027)

/** Abstand der Messungen und wie viele gleiche hintereinander "haengt" bedeuten (5 x 500 ms = 2,5 s). */
export const WACHE_MS = 500
const WACHE_GLEICH = 5

/**
 * Laeuft das Video nach dem Play wirklich? Bewertet nur gemessene Stellen untereinander, nie gegen die
 * Stelle beim Antippen: beim zweiten Ansehen steht die noch am Ende, das Video beginnt aber wieder bei 0.
 * Genau dieser Vergleich hat bis 01.01.2027 jedes zweite Ansehen nach 2,5 s stumm geschaltet.
 */
export function abspielLage(stellen: number[]): 'laeuft' | 'haengt' | 'unklar' {
  const n = stellen.length
  if (n >= 2 && stellen[n - 1] > stellen[n - 2] + 0.02) return 'laeuft'
  const letzte = stellen.slice(-WACHE_GLEICH)
  return letzte.length === WACHE_GLEICH && letzte.every((s) => Math.abs(s - letzte[0]) <= 0.02) ? 'haengt' : 'unklar'
}

// ---------- Flow (20.12.2026): nach Abschicken/Freigeben direkt zum naechsten Video

export interface FlowVideo extends SchnittStand {
  id: string
  title: string | null
  client_id: string
  scheduled_date: string | null
  /** Laeuft fuer das Video gerade ein Auftrag (Korrektur/Final)? */
  auftrag_offen?: boolean
}

/** Wartet das Video auf Fassies Abnahme? (Vorschau da, nichts laeuft) */
export function wartetAufAbnahme(v: FlowVideo): boolean {
  return schnittLage(v) === 'vorschau' && !v.auftrag_offen
}

/**
 * Naechstes Video im Flow: nur Videos, die auf Abnahme warten. Zuerst die in dieser
 * Runde noch nicht gesehenen (gleicher Kunde zuerst, dann nach Deadline), danach die
 * schon gesehenen, deren neue Version inzwischen da ist (in der Reihenfolge von damals).
 */
export function naechstesVideo(liste: FlowVideo[], aktuell: { id: string; client_id: string } | null, gesehen: string[]): FlowVideo | null {
  const offen = liste.filter((v) => v.id !== aktuell?.id && wartetAufAbnahme(v))
  const frist = (v: FlowVideo) => v.scheduled_date ?? '9999-12-31'
  const neu = offen.filter((v) => !gesehen.includes(v.id)).sort((a, b) =>
    Number(b.client_id === aktuell?.client_id) - Number(a.client_id === aktuell?.client_id) ||
    frist(a).localeCompare(frist(b)) || (a.title ?? '').localeCompare(b.title ?? ''))
  if (neu.length) return neu[0]
  const wieder = offen.filter((v) => gesehen.includes(v.id)).sort((a, b) => gesehen.indexOf(a.id) - gesehen.indexOf(b.id))
  return wieder[0] ?? null
}

// ---------- Sichere Zonen (20.12.2026): wo TikTok/Instagram ueber dem Video etwas einblenden.
// Anteile vom 9:16-Bild (1080x1920). Gleiche Werte in agentur/Regeln/Sichere-Zonen.md und im Rohschnitt.
export const SICHERE_ZONEN = {
  /** oben: Statusleiste, "Folge ich | Für dich" (TikTok ~150 px) */
  oben: 0.08,
  /** unten: Name, Caption, Musik (TikTok ~ 420 px, Reels ~ 380 px) */
  unten: 0.22,
  /** rechts: Profilbild, Like, Kommentar, Speichern, Teilen (TikTok ~ 130 px breit) */
  rechts: 0.12,
  /** rechte Leiste vertikal von ... bis (Anteil der Hoehe) */
  rechtsVon: 0.38,
  rechtsBis: 0.78,
  /** Rand links (Text nie ganz an die Kante) */
  links: 0.04,
} as const
