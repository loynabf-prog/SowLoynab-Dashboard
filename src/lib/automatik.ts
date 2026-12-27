// Was von selbst laeuft -- und ob es das wirklich tut. Ein Job, der "ok"
// meldet, aber nichts geschafft hat, zaehlt hier als stehengeblieben.
// Quelle: system_status (schreiben die Edge Functions) und die Schnitt-Auftraege.

export interface AStatus { job: string; last_ok: string | null; last_error: string | null; detail: string | null }
export interface AAuftrag { status: string; chat_status: string | null; created_at: string }
export interface AutomatikEingang { jetzt: number; status: AStatus[]; auftraege: AAuftrag[]; /** Posts, die in Metricool warten */ eingeplant: number }

export interface Ablauf {
  key: string
  name: string
  was: string
  ok: boolean
  /** Letzter Erfolg (ISO) oder null */
  zuletzt: string | null
  stand: string
  /** Nur wenn etwas steht: was es heisst und was man tun kann */
  hilfe?: string
  ziel?: string
}

const STUNDE = 3600_000
const JOBS: { job: string; name: string; was: string; maxStunden: number | null; ziel?: string }[] = [
  { job: 'metricool-sync', name: 'Metricool-Abgleich', was: 'Dreimal täglich: was geplant ist und was raus ist', maxStunden: 26, ziel: '/plan' },
  { job: 'portal-einplanen', name: 'Einplanen für Portal-Kunden', was: 'Freigegebene Videos kommen in Metricool, ohne Antwort nach Ablauf der Frist', maxStunden: 26, ziel: '/plan' },
  { job: 'posts-abgleich', name: 'Neue Posts finden', was: 'Schaut auf TikTok und Instagram, was gepostet wurde', maxStunden: 26 },
  { job: 'fetch-post-links', name: 'Links holen', was: 'Sucht nach jedem Post den Link dazu', maxStunden: null },
  { job: 'refresh-stats', name: 'Views holen', was: 'Jeden Morgen frische Zahlen je Video', maxStunden: 26, ziel: '/analyse' },
  { job: 'refresh-account-stats', name: 'Follower holen', was: 'Jeden Montag je Account', maxStunden: 8 * 24, ziel: '/analyse' },
  { job: 'lexware-sync', name: 'Lexware-Abgleich', was: 'Tagsüber jede Stunde: Rechnungen und Zahlungen', maxStunden: 14, ziel: '/rechnungen' },
]

/** Hat der Lauf etwas geschafft? "0 aktualisiert von 36 fälligen" ist kein Erfolg. */
export function leerGelaufen(detail: string | null): number | null {
  const m = /^0 aktualisiert von (\d+) fälligen/.exec(detail ?? '')
  return m && Number(m[1]) > 0 ? Number(m[1]) : null
}
const istLimit = (t: string | null | undefined) => /limit exceeded|platform-feature-disabled/i.test(t ?? '')
const LIMIT_HILFE = 'Das Monatslimit bei Apify ist aufgebraucht. Limit dort erhöhen oder warten, bis der neue Abrechnungsmonat beginnt. Danach holt das CRM alles von selbst nach.'

export function ablaeufe(e: AutomatikEingang): Ablauf[] {
  const von = new Map(e.status.map((s) => [s.job, s]))
  const limit = e.status.some((s) => istLimit(s.last_error))
  const aus: Ablauf[] = []

  const haengt = e.auftraege.filter((a) => a.status === 'fehler' || a.chat_status === 'fehler' || (['offen', 'uebergeben'].includes(a.status) && e.jetzt - Date.parse(a.created_at) > 24 * STUNDE)).length
  const arbeitet = e.auftraege.filter((a) => a.status === 'laeuft' || (a.status !== 'erledigt' && ['laeuft', 'gesendet', 'wartet'].includes(a.chat_status ?? ''))).length
  aus.push({ key: 'schnitt', name: 'Schnitt', was: 'Claude setzt deine Änderungswünsche am Mac um', ok: haengt === 0, zuletzt: null, ziel: '/schnitt',
    stand: haengt ? `${haengt} ${haengt === 1 ? 'Auftrag hängt' : 'Aufträge hängen'}` : arbeitet ? `${arbeitet} in Arbeit` : 'Wartet auf dein nächstes OK',
    hilfe: haengt ? 'Öffnen, noch mal abschicken oder verwerfen.' : undefined })
  aus.push({ key: 'posten', name: 'Posten', was: 'Metricool veröffentlicht zur geplanten Zeit', ok: e.eingeplant > 0, zuletzt: null, ziel: '/plan',
    stand: e.eingeplant ? `${e.eingeplant} ${e.eingeplant === 1 ? 'Post wartet' : 'Posts warten'} auf ihren Termin` : 'Nichts eingeplant' })

  let limitGenannt = false
  for (const j of JOBS) {
    const s = von.get(j.job)
    const alt = j.maxStunden != null && (!s?.last_ok || e.jetzt - Date.parse(s.last_ok) > j.maxStunden * STUNDE)
    const leer = leerGelaufen(s?.detail ?? null)
    const ok = !!s && !alt && !s.last_error && leer == null
    // Alle drei holen ueber Apify: ist das Limit weg, liegt es auch bei den anderen daran
    const durchLimit = istLimit(s?.last_error) || (limit && ['refresh-stats', 'refresh-account-stats'].includes(j.job))
    aus.push({ key: j.job, name: j.name, was: j.was, ok, zuletzt: s?.last_ok ?? null, ziel: j.ziel,
      stand: ok ? 'Läuft' : !s ? 'Hat noch nie gemeldet' : leer != null ? `Lief, hat aber keins von ${leer} Videos geschafft` : durchLimit ? 'Steht still' : alt ? 'Überfällig' : 'Letzter Lauf mit Fehler',
      hilfe: ok ? undefined : durchLimit ? (limitGenannt ? 'Derselbe Grund: das Limit bei Apify.' : LIMIT_HILFE) : 'Sag Claude Bescheid: „Schau nach, warum ' + j.name + ' steht.“' })
    if (!ok && durchLimit) limitGenannt = true
  }
  // Was steht, nach oben -- sonst die feste Reihenfolge
  return [...aus.filter((a) => !a.ok), ...aus.filter((a) => a.ok)]
}

export function automatikSatz(a: Ablauf[]): string {
  const steht = a.filter((x) => !x.ok).length
  return steht === 0 ? 'Alles läuft von selbst.' : steht === 1 ? 'Ein Ablauf steht.' : `${steht} Abläufe stehen.`
}
