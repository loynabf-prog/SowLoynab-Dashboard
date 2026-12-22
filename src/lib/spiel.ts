// Das Spiel: die Agentur als Stadt, die waechst.
// ---------------------------------------------------------------------------
// Fassie (30.10.2026): "Wir sind beide die CEOs. Wir wollen gemeinsam aufs
// naechste Level -- kein Gegeneinander." Darum gibt es hier EIN Konto fuer
// die Agentur, keine Spieler.
//
// Alles, was Punkte bringt, ist echte Arbeit mit echten Zahlen aus dem CRM:
// gepostete Videos, Views, abgeschlossene Monate, bezahlte Rechnungen,
// gewonnene Kunden, erledigte Meilensteine. Nichts fuer Klicks.
//
// Die Regeln stehen in XP; die Level in LEVEL; alles Weitere rechnet
// spielStand() aus den rohen Zeilen. Reine Logik -- keine Datenbank.

export const XP = {
  video: 50,                // ein gepostetes Kundenvideo
  eigenesVideo: 80,         // Personal Brand zaehlt mehr: das ist der Hebel
  je10kViews: 25,           // je angefangene 10.000 Views
  viewsDeckelJeVideo: 500,  // ... hoechstens so viel je Video
  hit: 150,                 // Video >= 2x so gut wie der typische Post des Kunden
  monatGruen: 300,          // Kontrollstempel steht auf dem Monatsende
  rechnungBezahlt: 200,     // Monat eines Kunden bezahlt
  je100Euro: 10,            // ... und je 100 EUR, die bezahlt wurden (Umsatz zaehlt)
  neuerKunde: 1000,         // zahlender Kunde mit erstem geposteten Video
  streakWoche: 100,         // je volle Woche Posting-Streak (aktuell)
  je1000Follower: 1000,     // je volle 1.000 Follower der Personal Brand (TikTok + Instagram)
} as const

/** Umsatz-Meilensteine je Monat (gestellt), EUR. */
export const MEILENSTEINE = [2_500, 5_000, 7_500, 10_000, 15_000, 20_000, 30_000, 50_000, 100_000]

export interface Level { nr: number; name: string; ab: number; satz: string; schaltetFrei: string | null }

export const LEVEL: Level[] = [
  { nr: 0, name: 'Garage', ab: 0, satz: 'Zwei Leute, ein Handy, eine Idee.', schaltetFrei: null },
  { nr: 1, name: 'Studio', ab: 3_000, satz: 'Die ersten Kunden zahlen. Es wird ernst.', schaltetFrei: 'Personal Brand' },
  { nr: 2, name: 'Agentur', ab: 8_000, satz: 'Ihr habt einen Namen in Münster.', schaltetFrei: 'Empfehlungsprogramm' },
  { nr: 3, name: 'Boutique', ab: 16_000, satz: 'Kunden kommen zu euch, nicht umgekehrt.', schaltetFrei: 'Neon-Schild' },
  { nr: 4, name: 'Haus', ab: 32_000, satz: 'Zu zweit reicht es nicht mehr.', schaltetFrei: 'Erster Mitarbeiter' },
  { nr: 5, name: 'Powerhouse', ab: 64_000, satz: 'Die Agentur, über die man redet.', schaltetFrei: 'Ads-Budget' },
  { nr: 6, name: 'Imperium', ab: 128_000, satz: 'Dreißig Kunden. Das Ziel.', schaltetFrei: null },
]

export interface SVideo {
  id: string
  client_id: string
  title: string | null
  posted_at: string | null
  views: number | null
  /** Posting-Tag (fuer Kalender/Streak, wenn posted_at fehlt) */
  scheduled_date?: string | null
}

export interface SKunde {
  id: string
  name: string
  client_type: string | null
  monthly_fee: number | string | null
  monthly_quota: number | null
  active: boolean
  pausiert_seit: string | null
  logo_url: string | null
  brand_color: string | null
}

export interface SKontrolle { client_id: string; month_key: string; geprueft_bis: string }
export interface SPlan {
  client_id: string
  month_key: string
  zahlstatus: string | null
  betrag: number | string | null
  quota: number | null
  /** geplant | unsicher | fest | abgeschlossen */
  status?: string | null
  /** false = in diesem Monat bewusst nicht dabei */
  dabei?: boolean | null
}

export interface UmsatzKunde { id: string; name: string; betrag: number; zahlstatus: string; geschaetzt: boolean }

export interface UmsatzStand {
  monat: string
  /** Was diesen Monat in Rechnung geht (Monatsplan; ohne Plan: Honorar des aktiven Kunden) */
  gestellt: number
  bezahlt: number
  offen: number
  proKunde: UmsatzKunde[]
  vormonat: { gestellt: number; bezahlt: number }
  /** Alles, was je bezahlt wurde */
  gesamtBezahlt: number
  bester: { key: string; betrag: number } | null
  naechster: number | null
  /** 0..1 dieses Monats bis zum naechsten Meilenstein */
  fortschritt: number
  erreicht: number[]
}
export interface SQuest {
  id: string
  titel: string
  beschreibung: string | null
  xp: number
  art: 'meilenstein' | 'aufgabe'
  status: 'offen' | 'erledigt'
  faellig: string | null
  ab_level: number
  sort: number
  erledigt_am: string | null
}


// ------------------------------------------------------------------ Ziele
// Ein Ziel haengt an einem echten Wert. Ist es erreicht, darf es eingeloest
// werden -- mit der echten Belohnung, die dransteht.
export type ZielTyp = 'follower' | 'umsatz' | 'videos' | 'kunden' | 'level' | 'datum'
export const ZIEL_TYPEN: { key: ZielTyp; name: string; einheit: string }[] = [
  { key: 'follower', name: 'Follower', einheit: 'Follower' },
  { key: 'umsatz', name: 'Monatsumsatz', einheit: '€ im Monat' },
  { key: 'videos', name: 'Videos', einheit: 'Videos gepostet' },
  { key: 'kunden', name: 'Kunden', einheit: 'zahlende Kunden' },
  { key: 'level', name: 'Level', einheit: 'Level' },
  { key: 'datum', name: 'Datum', einheit: '' },
]

export interface SZiel {
  id: string
  titel: string
  belohnung: string | null
  typ: ZielTyp
  wert: number | string | null
  datum: string | null
  schluessel: string | null
  eingeloest_am: string | null
  sort: number
}

export interface ZielStand {
  ziel: SZiel
  ist: number
  soll: number
  /** 0..1 */
  fortschritt: number
  erreicht: boolean
  eingeloest: boolean
  /** "1.302 von 5.000 Follower" bzw. "in 20 Tagen" */
  text: string
}

export interface FollowerStand {
  tiktok: number
  instagram: number
  gesamt: number
  /** volle Tausender, die schon geknackt sind */
  marken: number
  naechste: number
  /** 0..1 bis zur naechsten 1.000er-Marke */
  fortschritt: number
}

export function followerStand(f: { tiktok: number; instagram: number } | undefined): FollowerStand {
  const tiktok = Math.max(0, n(f?.tiktok)), instagram = Math.max(0, n(f?.instagram))
  const gesamt = tiktok + instagram
  const marken = Math.floor(gesamt / 1000)
  return { tiktok, instagram, gesamt, marken, naechste: (marken + 1) * 1000, fortschritt: (gesamt % 1000) / 1000 }
}

/** Tage von a bis b (beide "YYYY-MM-DD"); negativ, wenn b vor a liegt. */
export function tageBis(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86_400_000)
}

export interface ZielWerte { follower: number; umsatz: number; videos: number; kunden: number; level: number; heute: string }

export function zielStand(z: SZiel, w: ZielWerte): ZielStand {
  const eingeloest = !!z.eingeloest_am
  if (z.typ === 'datum') {
    const tage = z.datum ? tageBis(w.heute, z.datum) : 0
    const erreicht = tage <= 0
    const text = erreicht ? 'Der Tag ist da' : tage === 1 ? 'morgen' : `in ${tage} Tagen`
    // Countdown ueber die letzten 60 Tage sichtbar machen
    return { ziel: z, ist: 0, soll: 0, fortschritt: erreicht ? 1 : Math.max(0, 1 - tage / 60), erreicht, eingeloest, text }
  }
  const soll = Math.max(0, n(z.wert))
  const ist = w[z.typ]
  const erreicht = soll > 0 ? ist >= soll : true
  const einheit = ZIEL_TYPEN.find((t) => t.key === z.typ)?.einheit ?? ''
  const zahl = (v: number) => Math.round(v).toLocaleString('de-DE')
  const text = z.typ === 'level' ? `Level ${ist} von ${soll}` : `${zahl(Math.min(ist, soll))} von ${zahl(soll)} ${einheit}`
  return { ziel: z, ist, soll, fortschritt: soll > 0 ? Math.min(1, ist / soll) : 1, erreicht, eingeloest, text }
}

/** Wo spielt das Studio? Im Cafe, bis das Buero-Ziel (schluessel 'buero') erreicht ist. Ohne so ein Ziel: Buero. */
export type Ort = 'cafe' | 'buero'

export interface SpielEingang {
  kunden: SKunde[]
  videos: SVideo[]
  kontrollen: SKontrolle[]
  plaene: SPlan[]
  quests: SQuest[]
  heute: string
  /** Follower der Personal Brand (letzter Stand je Plattform) */
  follower?: { tiktok: number; instagram: number }
  ziele?: SZiel[]
}

export interface XpPosten { key: string; label: string; anzahl: number; xp: number }

export interface Monatsbilanz {
  key: string
  videos: number
  views: number
  umsatz: number
  gruen: number
  xp: number
  rekordViews: boolean
  rekordVideos: boolean
}

export interface SpielStand {
  xp: number
  level: Level
  naechstes: Level | null
  /** 0..1 bis zum naechsten Level */
  fortschritt: number
  posten: XpPosten[]
  streak: number
  streakBeste: number
  follower: FollowerStand
  ziele: ZielStand[]
  ort: Ort
  /** Tage bis zum Einzug (nur im Cafe) */
  bueroIn: number | null
  /** Heute schon gepostet? */
  heuteGepostet: boolean
  hits: { video: SVideo; faktor: number }[]
  monate: Monatsbilanz[]
  /** Quests, die auf diesem Level sichtbar sind (offen zuerst) */
  quests: (SQuest & { gesperrt: boolean })[]
  rekorde: { label: string; wert: string; wann: string }[]
  umsatz: UmsatzStand
}

/** Umsatz: Monatsplaene sind die Wahrheit; fehlt ein Plan, zaehlt das Honorar des aktiven Kunden als Schaetzung. */
export function umsatzStand(kunden: SKunde[], plaene: SPlan[], heute: string): UmsatzStand {
  const monat = heute.slice(0, 7)
  const vm = (() => { const d = new Date(heute + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7) })()
  const kundeVon = new Map(kunden.map((k) => [k.id, k]))

  const fuerMonat = (key: string): UmsatzKunde[] => {
    const aus: UmsatzKunde[] = []
    const gesehen = new Set<string>()
    for (const p of plaene) {
      if (p.month_key !== key || !p.client_id) continue
      gesehen.add(p.client_id)
      if (p.dabei === false) continue
      const betrag = n(p.betrag)
      if (betrag <= 0) continue
      aus.push({ id: p.client_id, name: kundeVon.get(p.client_id)?.name ?? '—', betrag, zahlstatus: p.zahlstatus ?? 'offen', geschaetzt: false })
    }
    // nur fuer den laufenden Monat schaetzen -- fruehere Monate ohne Plan waren wohl ohne Rechnung
    if (key === monat) {
      for (const k of kunden) {
        if (gesehen.has(k.id) || !k.active || k.client_type !== 'zahlend' || k.pausiert_seit) continue
        const fee = n(k.monthly_fee)
        if (fee > 0) aus.push({ id: k.id, name: k.name, betrag: fee, zahlstatus: 'offen', geschaetzt: true })
      }
    }
    return aus.sort((a, b) => b.betrag - a.betrag)
  }

  const dieser = fuerMonat(monat)
  const gestellt = dieser.reduce((s, k) => s + k.betrag, 0)
  const bezahlt = dieser.filter((k) => k.zahlstatus === 'bezahlt').reduce((s, k) => s + k.betrag, 0)
  const vorher = fuerMonat(vm)

  const jeMonat = new Map<string, number>()
  let gesamtBezahlt = 0
  for (const p of plaene) {
    if (p.dabei === false || !p.client_id) continue
    const b = n(p.betrag)
    if (b <= 0) continue
    jeMonat.set(p.month_key, (jeMonat.get(p.month_key) ?? 0) + b)
    if (p.zahlstatus === 'bezahlt') gesamtBezahlt += b
  }
  jeMonat.set(monat, Math.max(jeMonat.get(monat) ?? 0, gestellt))
  let bester: UmsatzStand['bester'] = null
  for (const [key, betrag] of jeMonat) if (!bester || betrag > bester.betrag) bester = { key, betrag }

  const hoechster = Math.max(0, ...jeMonat.values())
  const erreicht = MEILENSTEINE.filter((m) => hoechster >= m)
  const naechster = MEILENSTEINE.find((m) => m > gestellt) ?? null
  const vorheriger = [...MEILENSTEINE].reverse().find((m) => m <= gestellt) ?? 0
  const fortschritt = naechster ? Math.min(1, (gestellt - vorheriger) / (naechster - vorheriger)) : 1

  return {
    monat, gestellt, bezahlt, offen: gestellt - bezahlt, proKunde: dieser,
    vormonat: { gestellt: vorher.reduce((s, k) => s + k.betrag, 0), bezahlt: vorher.filter((k) => k.zahlstatus === 'bezahlt').reduce((s, k) => s + k.betrag, 0) },
    gesamtBezahlt, bester, naechster, fortschritt, erreicht,
  }
}

// ----------------------------------------------------------- Das Studio
// Jedes Moebelstueck ist ein Knopf ins CRM. Was dasteht, haengt vom Level ab:
// gesperrte Stuecke stehen als Umriss im Raum, bis das Level erreicht ist.

export type StudioZiel = { art: 'crm'; pfad: string } | { art: 'reiter'; reiter: 'quests' | 'bilanz' }

export interface Ausstattung {
  key: string
  name: string
  /** Was man damit im CRM macht -- ein Satz */
  tut: string
  abLevel: number
  ziel: StudioZiel
}

export const AUSSTATTUNG: Ausstattung[] = [
  { key: 'cafetisch', name: 'Euer Tisch im Café', tut: 'Der Pilot: was heute ansteht, bevor es brennt.', abLevel: 0, ziel: { art: 'crm', pfad: '/automatik' } },
  { key: 'schreibtisch', name: 'Schreibtisch', tut: 'Der Pilot: was heute ansteht, bevor es brennt.', abLevel: 0, ziel: { art: 'crm', pfad: '/automatik' } },
  { key: 'ofen', name: 'Backstube', tut: 'Was gerade geschnitten wird — und was fertig zum Posten ist.', abLevel: 0, ziel: { art: 'crm', pfad: '/ofen' } },
  { key: 'kalender', name: 'Posting-Plan', tut: 'Welches Video wann rausgeht.', abLevel: 0, ziel: { art: 'crm', pfad: '/plan' } },
  { key: 'pinnwand', name: 'Pinnwand', tut: 'Quests und Meilensteine der Agentur.', abLevel: 0, ziel: { art: 'reiter', reiter: 'quests' } },
  { key: 'kundenwand', name: 'Kundenwand', tut: 'Alle Kunden, alle Akten.', abLevel: 1, ziel: { art: 'crm', pfad: '/kunden' } },
  { key: 'aktenschrank', name: 'Aktenschrank', tut: 'Dokumente der Agentur: Gewerbeanmeldung, Verträge, Scans.', abLevel: 1, ziel: { art: 'crm', pfad: '/dokumente' } },
  { key: 'pflanze', name: 'Monstera', tut: 'Steht einfach da. Wächst mit.', abLevel: 1, ziel: { art: 'crm', pfad: '/' } },
  { key: 'kasse', name: 'Kasse', tut: 'Umsatz: gestellt, bezahlt, offen — und die Monate.', abLevel: 2, ziel: { art: 'reiter', reiter: 'bilanz' } },
  { key: 'kaffee', name: 'Kaffeemaschine', tut: 'Der Kalender: Termine, Drehtage, Deadlines.', abLevel: 2, ziel: { art: 'crm', pfad: '/kalender' } },
  { key: 'neon', name: 'Neon-Schild', tut: 'Die Personal Brand: eure eigenen Videos.', abLevel: 3, ziel: { art: 'crm', pfad: '/brand' } },
  { key: 'pokale', name: 'Pokalregal', tut: 'Hits und Rekorde — Videos, die 2× besser liefen als sonst.', abLevel: 3, ziel: { art: 'reiter', reiter: 'bilanz' } },
  { key: 'sofa', name: 'Lounge', tut: 'Das Team.', abLevel: 4, ziel: { art: 'crm', pfad: '/team' } },
  { key: 'tisch2', name: 'Zweiter Schreibtisch', tut: 'Für den ersten Mitarbeiter.', abLevel: 4, ziel: { art: 'crm', pfad: '/team' } },
  { key: 'konferenz', name: 'Konferenztisch', tut: 'Firma: Verträge, Zahlen, Einstellungen.', abLevel: 5, ziel: { art: 'crm', pfad: '/firma' } },
]

const n = (v: unknown): number => (typeof v === 'number' ? v : Number(v ?? 0)) || 0

export function tagVon(iso: string | null | undefined): string | null {
  if (!iso) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
  } catch { return null }
}

export function datumPlus(iso: string, tage: number): string {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + tage)
  return d.toISOString().slice(0, 10)
}

export function monatsEnde(key: string): string {
  const j = Number(key.slice(0, 4)), m = Number(key.slice(5, 7))
  return `${key}-${String(new Date(Date.UTC(j, m, 0)).getUTCDate()).padStart(2, '0')}`
}

function median(w: number[]): number | null {
  const s = [...w].sort((a, b) => a - b)
  if (!s.length) return null
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export function levelFuer(xp: number): { level: Level; naechstes: Level | null; fortschritt: number } {
  let level = LEVEL[0]
  for (const l of LEVEL) if (xp >= l.ab) level = l
  const naechstes = LEVEL.find((l) => l.nr === level.nr + 1) ?? null
  const fortschritt = naechstes ? Math.min(1, (xp - level.ab) / (naechstes.ab - level.ab)) : 1
  return { level, naechstes, fortschritt }
}

/** Views-XP eines Videos: je angefangene 10k, gedeckelt. */
export function viewsXp(views: number | null): number {
  if (!views || views <= 0) return 0
  return Math.min(XP.viewsDeckelJeVideo, Math.ceil(views / 10_000) * XP.je10kViews)
}

/** Posting-Streak: Tage in Folge mit mindestens einem Post, bis heute (oder gestern). */
export function streakVon(tage: Set<string>, heute: string): { aktuell: number; beste: number; heute: boolean } {
  const heuteGepostet = tage.has(heute)
  let aktuell = 0
  let t = heuteGepostet ? heute : datumPlus(heute, -1)
  while (tage.has(t)) { aktuell++; t = datumPlus(t, -1) }
  // beste Serie ueberhaupt
  let beste = 0
  const sortiert = [...tage].sort()
  let lauf = 0, vorher: string | null = null
  for (const d of sortiert) {
    lauf = vorher && datumPlus(vorher, 1) === d ? lauf + 1 : 1
    beste = Math.max(beste, lauf)
    vorher = d
  }
  return { aktuell, beste: Math.max(beste, aktuell), heute: heuteGepostet }
}

export function spielStand(e: SpielEingang): SpielStand {
  const kundeVon = new Map(e.kunden.map((k) => [k.id, k]))
  const gepostet = e.videos.filter((v) => v.posted_at)
  const posten: XpPosten[] = []

  // --- Videos ----------------------------------------------------------------
  const eigene = gepostet.filter((v) => kundeVon.get(v.client_id)?.client_type === 'eigen')
  const kundenVideos = gepostet.length - eigene.length
  posten.push({ key: 'videos', label: 'Kundenvideos gepostet', anzahl: kundenVideos, xp: kundenVideos * XP.video })
  posten.push({ key: 'eigene', label: 'Eigene Videos (Personal Brand)', anzahl: eigene.length, xp: eigene.length * XP.eigenesVideo })

  // --- Views ---------------------------------------------------------------------
  const viewsXpSumme = gepostet.reduce((s, v) => s + viewsXp(v.views), 0)
  const viewsGesamt = gepostet.reduce((s, v) => s + n(v.views), 0)
  posten.push({ key: 'views', label: 'Views', anzahl: viewsGesamt, xp: viewsXpSumme })

  // --- Hits: >= 2x Median des Kunden ------------------------------------------
  const proKunde = new Map<string, number[]>()
  for (const v of gepostet) if (v.views != null) proKunde.set(v.client_id, [...(proKunde.get(v.client_id) ?? []), n(v.views)])
  const hits: { video: SVideo; faktor: number }[] = []
  for (const v of gepostet) {
    const l = proKunde.get(v.client_id) ?? []
    if (l.length < 5 || v.views == null) continue
    const m = median(l)
    if (m && n(v.views) / m >= 2) hits.push({ video: v, faktor: n(v.views) / m })
  }
  hits.sort((a, b) => b.faktor - a.faktor)
  posten.push({ key: 'hits', label: 'Hits (2× besser als sonst)', anzahl: hits.length, xp: hits.length * XP.hit })

  // --- Monate gruen ----------------------------------------------------------
  const gruene = e.kontrollen.filter((k) => k.geprueft_bis >= monatsEnde(k.month_key))
  posten.push({ key: 'gruen', label: 'Monate abgeschlossen', anzahl: gruene.length, xp: gruene.length * XP.monatGruen })

  // --- Rechnungen bezahlt ----------------------------------------------------
  const bezahlt = e.plaene.filter((p) => p.zahlstatus === 'bezahlt' && p.dabei !== false)
  posten.push({ key: 'bezahlt', label: 'Rechnungen bezahlt', anzahl: bezahlt.length, xp: bezahlt.length * XP.rechnungBezahlt })
  const umsatz = umsatzStand(e.kunden, e.plaene, e.heute)
  posten.push({ key: 'umsatz', label: 'Umsatz bezahlt (je 100 €)', anzahl: Math.round(umsatz.gesamtBezahlt), xp: Math.floor(umsatz.gesamtBezahlt / 100) * XP.je100Euro })

  // --- Kunden: zahlend mit mindestens einem Post ----------------------------
  const zahlend = e.kunden.filter((k) => k.client_type === 'zahlend' && gepostet.some((v) => v.client_id === k.id))
  posten.push({ key: 'kunden', label: 'Zahlende Kunden gewonnen', anzahl: zahlend.length, xp: zahlend.length * XP.neuerKunde })

  // --- Quests ----------------------------------------------------------------
  const erledigt = e.quests.filter((q) => q.status === 'erledigt')
  posten.push({ key: 'quests', label: 'Meilensteine & Aufgaben', anzahl: erledigt.length, xp: erledigt.reduce((s, q) => s + n(q.xp), 0) })

  // --- Follower der Personal Brand ------------------------------------------
  const follower = followerStand(e.follower)
  posten.push({ key: 'follower', label: 'Follower Personal Brand (je 1.000)', anzahl: follower.gesamt, xp: follower.marken * XP.je1000Follower })

  // --- Streak ----------------------------------------------------------------
  const tage = new Set(gepostet.map((v) => tagVon(v.posted_at)).filter(Boolean) as string[])
  const st = streakVon(tage, e.heute)
  const streakXp = Math.floor(st.aktuell / 7) * XP.streakWoche
  posten.push({ key: 'streak', label: 'Posting-Streak (je volle Woche)', anzahl: st.aktuell, xp: streakXp })

  const xp = posten.reduce((s, p) => s + p.xp, 0)
  const { level, naechstes, fortschritt } = levelFuer(xp)

  // --- Monatsbilanzen -------------------------------------------------------
  const monatMap = new Map<string, Monatsbilanz>()
  const bilanz = (key: string) => {
    if (!monatMap.has(key)) monatMap.set(key, { key, videos: 0, views: 0, umsatz: 0, gruen: 0, xp: 0, rekordViews: false, rekordVideos: false })
    return monatMap.get(key)!
  }
  for (const v of gepostet) {
    const key = tagVon(v.posted_at)!.slice(0, 7)
    const b = bilanz(key)
    b.videos++
    b.views += n(v.views)
    b.xp += (kundeVon.get(v.client_id)?.client_type === 'eigen' ? XP.eigenesVideo : XP.video) + viewsXp(v.views)
  }
  for (const h of hits) bilanz(tagVon(h.video.posted_at)!.slice(0, 7)).xp += XP.hit
  for (const k of gruene) { const b = bilanz(k.month_key); b.gruen++; b.xp += XP.monatGruen }
  for (const p of e.plaene) {
    if (!p.client_id) continue
    const b = bilanz(p.month_key)
    if (p.zahlstatus === 'bezahlt' && p.dabei !== false) { b.umsatz += n(p.betrag); b.xp += XP.rechnungBezahlt + Math.floor(n(p.betrag) / 100) * XP.je100Euro }
  }
  const monate = [...monatMap.values()].sort((a, b) => b.key.localeCompare(a.key))
  const maxViews = Math.max(0, ...monate.map((m) => m.views))
  const maxVideos = Math.max(0, ...monate.map((m) => m.videos))
  for (const m of monate) { m.rekordViews = m.views > 0 && m.views === maxViews; m.rekordVideos = m.videos > 0 && m.videos === maxVideos }

  // --- Quests sichtbar ------------------------------------------------------
  const quests = e.quests
    .map((q) => ({ ...q, gesperrt: q.ab_level > level.nr }))
    .filter((q) => q.status === 'offen' || q.erledigt_am)
    .sort((a, b) => Number(a.status === 'erledigt') - Number(b.status === 'erledigt') || Number(a.gesperrt) - Number(b.gesperrt) || a.sort - b.sort)

  // --- Rekorde --------------------------------------------------------------
  const rekorde: SpielStand['rekorde'] = []
  const top = [...gepostet].sort((a, b) => n(b.views) - n(a.views))[0]
  if (top) rekorde.push({ label: 'Bestes Video', wert: `${kurzZahl(n(top.views))} Views · ${top.title ?? 'Video'}`, wann: tagVon(top.posted_at) ?? '' })
  const bm = monate.find((m) => m.rekordViews)
  if (bm) rekorde.push({ label: 'Bester Monat', wert: `${kurzZahl(bm.views)} Views · ${bm.videos} Videos`, wann: bm.key })
  rekorde.push({ label: 'Längster Streak', wert: `${st.beste} ${st.beste === 1 ? 'Tag' : 'Tage'}`, wann: '' })

  if (umsatz.bester) rekorde.push({ label: 'Bester Umsatz-Monat', wert: `${Math.round(umsatz.bester.betrag).toLocaleString('de-DE')} €`, wann: umsatz.bester.key })

  // --- Ziele -----------------------------------------------------------------
  const hoechsterUmsatz = Math.max(umsatz.gestellt, umsatz.bester?.betrag ?? 0)
  const werte: ZielWerte = {
    follower: follower.gesamt, umsatz: hoechsterUmsatz, videos: gepostet.length,
    kunden: e.kunden.filter((k) => k.client_type === 'zahlend' && k.active && !k.pausiert_seit).length,
    level: level.nr, heute: e.heute,
  }
  const ziele = (e.ziele ?? [])
    .map((z) => zielStand(z, werte))
    .sort((a, b) => Number(a.eingeloest) - Number(b.eingeloest) || Number(b.erreicht) - Number(a.erreicht) || b.fortschritt - a.fortschritt || a.ziel.sort - b.ziel.sort)
  const buero = ziele.find((z) => z.ziel.schluessel === 'buero')
  const ort: Ort = buero && !buero.erreicht ? 'cafe' : 'buero'
  const bueroIn = buero && !buero.erreicht && buero.ziel.datum ? tageBis(e.heute, buero.ziel.datum) : null

  return { xp, level, naechstes, fortschritt, posten, streak: st.aktuell, streakBeste: st.beste, heuteGepostet: st.heute, follower, ziele, ort, bueroIn, hits, monate, quests, rekorde, umsatz }
}

export function kurzZahl(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(1).replace('.', ',')} Mio.`
  if (v >= 1_000) return `${Math.round(v / 1_000)}k`
  return String(v)
}

export function monatName(key: string): string {
  const M = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
  return `${M[Number(key.slice(5, 7)) - 1] ?? key} ${key.slice(0, 4)}`
}

// --------------------------------------------------------------- Die Stadt
// Jeder Kunde ist ein Gebaeude. Hoehe aus Honorar und Videomenge, Fenster
// leuchten je gepostetem Video im Monat, Kran = wird gerade geschnitten,
// Fahne = Monat abgeschlossen. Pausierte Gebaeude werden grau.

export interface Gebaeude {
  id: string
  name: string
  kurz: string
  farbe: string
  /** Stockwerke 1..12 */
  stockwerke: number
  /** Breite in Rastereinheiten 1..3 */
  breite: number
  fensterAn: number
  fensterGesamt: number
  kran: boolean
  fahne: boolean
  grau: boolean
  eigen: boolean
  logo: string | null
  ziel: number
  gepostet: number
}

const PALETTE = ['#ff5f1f', '#0a84ff', '#30d158', '#ffd60a', '#bf5af2', '#ff375f', '#64d2ff', '#ff9f0a', '#5e5ce6', '#ac8e68']

export function gebaeudeFuer(k: SKunde, i: number, stand: { gepostet: number; ziel: number; imOfen: number; gruen: boolean }): Gebaeude {
  const fee = n(k.monthly_fee)
  const quota = n(k.monthly_quota)
  // Hoehe: Honorar (bis 3000) + Videos (bis 20) -> 1..12 Stockwerke
  const stock = Math.max(2, Math.min(12, Math.round(fee / 300 + quota / 2.5)))
  const breite = fee >= 1500 || quota >= 15 ? 3 : fee >= 800 || quota >= 8 ? 2 : 1
  const fenster = Math.max(stand.ziel, stand.gepostet, 4)
  const worte = k.name.replace(/&/g, ' ').split(/\s+/).filter(Boolean)
  return {
    id: k.id, name: k.name,
    kurz: worte.length > 1 ? (worte[0][0] + worte[1][0]).toUpperCase() : k.name.slice(0, 2).toUpperCase(),
    farbe: k.brand_color || PALETTE[i % PALETTE.length],
    stockwerke: k.client_type === 'eigen' ? 6 : stock,
    breite: k.client_type === 'eigen' ? 2 : breite,
    fensterAn: Math.min(fenster, stand.gepostet), fensterGesamt: fenster,
    kran: stand.imOfen > 0, fahne: stand.gruen, grau: !!k.pausiert_seit, eigen: k.client_type === 'eigen',
    logo: k.logo_url, ziel: stand.ziel, gepostet: stand.gepostet,
  }
}

// ------------------------------------------------------------- Das Haus
// Die Agentur ist ein Haus, das Etage fuer Etage waechst (Fassie, 11.11.2026:
// von aussen der Block mit den Kunden-Laeden, innen das Haus im Querschnitt).
// Gebaut wird der Reihe nach: eine Etage steht erst, wenn ihre Bedingung
// stimmt UND alles darunter steht.

export type EtageBedingung =
  | { typ: 'immer' }
  | { typ: 'ziel'; schluessel: string }
  | { typ: 'level'; wert: number }
  | { typ: 'follower'; wert: number }

export interface Etage { key: string; name: string; satz: string; farbe: string; bedingung: EtageBedingung }

export const ETAGEN: Etage[] = [
  { key: 'cafe', name: 'Café', satz: 'Hier fing alles an: ein Tisch, zwei Laptops.', farbe: '#6b4d3d', bedingung: { typ: 'immer' } },
  { key: 'backstube', name: 'Backstube', satz: 'Der Schnitt: hier werden die Videos gebacken.', farbe: '#7a4234', bedingung: { typ: 'level', wert: 1 } },
  { key: 'buero', name: 'Büro', satz: 'Das eigene Büro in Münster.', farbe: '#2f3d4f', bedingung: { typ: 'ziel', schluessel: 'buero' } },
  { key: 'studio', name: 'Studio', satz: 'Die Personal Brand: eure eigenen Videos.', farbe: '#3d2f5c', bedingung: { typ: 'follower', wert: 2000 } },
  { key: 'team', name: 'Team-Etage', satz: 'Platz für den ersten Mitarbeiter.', farbe: '#27505a', bedingung: { typ: 'level', wert: 4 } },
  { key: 'chef', name: 'Chefetage', satz: 'Verträge, Zahlen, Strategie.', farbe: '#4f3f2a', bedingung: { typ: 'level', wert: 5 } },
]

export interface EtageStand {
  etage: Etage
  /** steht (Bedingung erfuellt und alles darunter steht) */
  frei: boolean
  /** eigene Bedingung, 0..1 */
  fortschritt: number
  /** "ab 2.000 Follower · 1.305" / "in 20 Tagen" / "steht" */
  text: string
}

export function etagenStand(s: Pick<SpielStand, 'xp' | 'level' | 'follower' | 'ziele'>): EtageStand[] {
  const zahl = (v: number) => Math.round(v).toLocaleString('de-DE')
  let darunterSteht = true
  return ETAGEN.map((etage) => {
    const b = etage.bedingung
    let erfuellt = true, fortschritt = 1, text = ''
    if (b.typ === 'ziel') {
      const z = s.ziele.find((x) => x.ziel.schluessel === b.schluessel)
      erfuellt = z ? z.erreicht : true
      fortschritt = z ? z.fortschritt : 1
      text = z && !z.erreicht ? z.text : ''
    } else if (b.typ === 'level') {
      const ab = LEVEL[b.wert]?.ab ?? 0
      erfuellt = s.level.nr >= b.wert
      fortschritt = ab > 0 ? Math.min(1, s.xp / ab) : 1
      text = erfuellt ? '' : `ab Level ${b.wert} · ${LEVEL[b.wert]?.name ?? ''} (${zahl(Math.max(0, ab - s.xp))} XP fehlen)`
    } else if (b.typ === 'follower') {
      erfuellt = s.follower.gesamt >= b.wert
      fortschritt = Math.min(1, s.follower.gesamt / b.wert)
      text = erfuellt ? '' : `ab ${zahl(b.wert)} Follower · jetzt ${zahl(s.follower.gesamt)}`
    }
    const frei = erfuellt && darunterSteht
    if (erfuellt && !darunterSteht) text = 'wartet auf die Etage darunter'
    darunterSteht = frei
    return { etage, frei, fortschritt: frei ? 1 : fortschritt, text: frei ? 'steht' : text }
  })
}

// ---------------------------------------------------------------- Beute
// Das Dorf (Fassie, 11.11.2026: "wie Clash of Clans"): echte Arbeit laesst
// ueber den Gebaeuden XP-Blasen entstehen -- drei Videos gepostet, drei Mal
// 50 XP ueber dem Laden des Kunden. Erst das Einsammeln zaehlt sie in die
// Leiste. Gerechnet wird weiter nur aus echten Daten: "jetzt" ist, was die
// Agentur je Quelle verdient hat; "gesammelt" (Tabelle spiel_beute), was davon
// schon eingesammelt wurde. Die Differenz liegt als Blase im Dorf.

/** XP je Quelle, wie sie jetzt verdient sind. Summe = stand.xp. */
export function beuteJetzt(stand: Pick<SpielStand, 'xp' | 'posten'>, videosJeKunde: Record<string, number>, eigenIds: string[]): Record<string, number> {
  const aus: Record<string, number> = {}
  for (const [id, anzahl] of Object.entries(videosJeKunde)) {
    if (eigenIds.includes(id) || anzahl <= 0) continue
    aus[`kunde:${id}`] = anzahl * XP.video
  }
  for (const p of stand.posten) if (p.key !== 'videos') aus[p.key] = p.xp
  // Sicherheitsnetz: was sich nicht zuordnen laesst, geht an die Zentrale
  const rest = stand.xp - Object.values(aus).reduce((a, b) => a + b, 0)
  if (rest !== 0) aus.rest = rest
  return aus
}

export interface BeuteOffen { key: string; xp: number }

/** Was verdient, aber noch nicht eingesammelt ist. */
export function beuteOffen(jetzt: Record<string, number>, gesammelt: Record<string, number>): BeuteOffen[] {
  return Object.entries(jetzt)
    .map(([key, xp]) => ({ key, xp: Math.round(xp - (gesammelt[key] ?? 0)) }))
    .filter((b) => b.xp > 0)
}

/** Ueber welchem Gebaeude eine Quelle als Blase liegt. Kunden ohne eigenen Laden -> Zentrale. */
export function beuteOrt(key: string, laeden: string[]): string {
  if (key.startsWith('kunde:')) return laeden.includes(key.slice(6)) ? key : 'zentrale'
  if (key === 'eigene' || key === 'follower') return 'turm'
  if (key === 'gruen' || key === 'bezahlt' || key === 'umsatz') return 'bank'
  if (key === 'quests') return 'brett'
  return 'zentrale'
}

/** Ein Laden waechst mit den Videos, die fuer den Kunden je gepostet wurden. */
export const LADEN_STUFEN = [0, 10, 25, 50, 100]
export function ladenStufe(videos: number): { stufe: number; naechste: number | null } {
  let stufe = 1
  LADEN_STUFEN.forEach((ab, i) => { if (videos >= ab) stufe = i + 1 })
  return { stufe, naechste: LADEN_STUFEN[stufe] ?? null }
}
