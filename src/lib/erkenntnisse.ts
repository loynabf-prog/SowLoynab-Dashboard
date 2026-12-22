// Was wir aus den Zahlen machen: je Kunde, welche Art Video zieht und welche
// nicht -- und ein Satz, der als Learning ins gemeinsame Wissen geht. Von dort
// liest Claude ihn beim naechsten Skript.
// ---------------------------------------------------------------------------
// Ehrlich bleiben: Aussagen erst ab MIN_ART Videos auf beiden Seiten und ab
// einem Viertel Unterschied. Darunter sagt die Seite, was noch fehlt.

import { median, type AnalyseVideo } from './analyse'

export const MIN_ART = 3
const MIN_UNTERSCHIED = 1.25

// Ein Video kann mehreres sein (Strasse UND Challenge). Gelesen wird aus
// Titel, Caption und der FORMAT-Zeile im Skript.
export const ARTEN: { key: string; name: string; ist: RegExp }[] = [
  { key: 'angebot', name: 'Angebote und Preise', ist: /angebot|black.?(week|friday|november)|cyber.?mond|gespart|sparen|rabatt|günstiger|preisgarantie|für nur|nur \d+([.,]\d+)?\s?€/i },
  { key: 'gewinn', name: 'Gewinnspiele', ist: /gewinnspiel|verlos|gewinner|gewinn geht|zahlt dein gym|zahl meine miete|kostenlos|gratis/i },
  { key: 'challenge', name: 'Challenges und Spiele', ist: /challenge|blind bowl|quiz|würdest du|welche zutat|nächste zutat|oder ein .* gratis|tier.?list|ranking/i },
  { key: 'strasse', name: 'Leute auf der Straße', ist: /straßeninterview|strassen?|leute auf der straße|durch münster gelaufen|ausgefragt|interview|umfrage/i },
  { key: 'erklaert', name: 'Erklärvideos', ist: /erklärt|erklaert|unterschied|so läuft|hotspot|ort-check|vorfahrt|woran du|übung|spoiler:/i },
  { key: 'mythos', name: 'Mythen und Reaktionen', ist: /reaktion|mythos|mythen|bro-science|einordnung|spar dir|auch gelernt/i },
  { key: 'story', name: 'Gespielte Szenen', ist: /reality|skit|\bpov\b|hausverbot|confessional|prüfer sagt/i },
  { key: 'frage', name: 'Einstieg mit einer Frage', ist: /^[^\n.!]{5,110}[?❓]/ },
]

export interface EVideo extends AnalyseVideo { caption_live?: string | null; format?: string | null }
/** "FORMAT: Reality-TV mit … | Tempo: schnell" -> "Reality-TV mit …" */
export function formatAus(script: string | null | undefined): string | null {
  const m = /FORMAT:\s*([^\n|]+)/i.exec(script ?? '')
  return m ? m[1].trim() : null
}

export function artenVon(v: Pick<EVideo, 'title' | 'caption_live' | 'format'>): string[] {
  const text = [v.title, v.caption_live, v.format].filter(Boolean).join('\n')
  // Die Frage zaehlt nur als Einstieg: erste Zeile der Caption, sonst der Titel
  const einstieg = (v.caption_live || v.title || '').trim()
  return ARTEN.filter((a) => a.ist.test(a.key === 'frage' ? einstieg : text)).map((a) => a.key)
}

export interface Befund { key: string; name: string; n: number; faktor: number; beispiele: string[] }
export interface KundenErkenntnis {
  clientId: string
  anzahl: number
  mehr: Befund[]
  weniger: Befund[]
  /** Die staerksten Einzelvideos, als Vorlage */
  vorbilder: { id: string; titel: string; faktor: number }[]
  satz: string
}

export function erkenntnisse(clientId: string, alle: EVideo[], idx: Map<string, number>): KundenErkenntnis {
  const videos = alle.filter((v) => v.client_id === clientId && idx.has(v.id))
  const wert = (v: EVideo) => idx.get(v.id)!
  const arten = new Map(videos.map((v) => [v.id, artenVon(v)]))
  const mehr: Befund[] = [], weniger: Befund[] = []
  for (const a of ARTEN) {
    const mit = videos.filter((v) => arten.get(v.id)!.includes(a.key))
    const ohne = videos.filter((v) => !arten.get(v.id)!.includes(a.key))
    if (mit.length < MIN_ART || ohne.length < MIN_ART) continue
    const mM = median(mit.map(wert))!, mO = median(ohne.map(wert))!
    if (!mO || !mM) continue
    const faktor = mM / mO
    const sortiert = [...mit].sort((x, y) => faktor >= 1 ? wert(y) - wert(x) : wert(x) - wert(y))
    const b = { key: a.key, name: a.name, n: mit.length, faktor, beispiele: sortiert.slice(0, 2).map((v) => v.title || 'Video') }
    if (faktor >= MIN_UNTERSCHIED) mehr.push(b)
    else if (faktor <= 1 / MIN_UNTERSCHIED) weniger.push(b)
  }
  mehr.sort((a, b) => b.faktor - a.faktor)
  weniger.sort((a, b) => a.faktor - b.faktor)
  const vorbilder = videos.filter((v) => wert(v) >= 2).sort((a, b) => wert(b) - wert(a)).slice(0, 3).map((v) => ({ id: v.id, titel: v.title || 'Video', faktor: wert(v) }))
  const satz = mehr[0] && weniger[0] ? `Mehr ${mehr[0].name}, weniger ${weniger[0].name}.`
    : mehr[0] ? `Mehr ${mehr[0].name}.`
    : weniger[0] ? `Weniger ${weniger[0].name}.`
    : vorbilder[0] ? `„${vorbilder[0].titel}“ als Vorlage nehmen.`
    : videos.length < MIN_ART * 2 ? 'Noch zu wenig Videos mit Zahlen für eine klare Aussage.' : 'Alle Arten laufen ähnlich. Kein klarer Gewinner.'
  return { clientId, anzahl: videos.length, mehr, weniger, vorbilder, satz }
}

const mal = (f: number) => `${f.toLocaleString('de-DE', { maximumFractionDigits: 1 })}×`
export function befundText(b: Befund): string {
  return b.faktor >= 1 ? `${mal(b.faktor)} so viele Views wie der Rest` : `nur ${Math.round(b.faktor * 100)} % der Views vom Rest`
}

/** Der Text fuers gemeinsame Wissen. Immer mit Datum und Anzahl, damit man ihm trauen kann. */
export function learningText(e: KundenErkenntnis, tag: string, zeitraum: string): string {
  const d = `${tag.slice(8, 10)}.${tag.slice(5, 7)}.${tag.slice(0, 4)}`
  return [
    `Stand ${d}, ${e.anzahl} Videos (${zeitraum}), verglichen mit dem Median des Kunden.`,
    ...e.mehr.map((b) => `- Mehr: ${b.name} (${b.n} Videos, ${befundText(b)}), z. B. ${b.beispiele.map((x) => `„${x}“`).join(', ')}.`),
    ...e.weniger.map((b) => `- Weniger: ${b.name} (${b.n} Videos, ${befundText(b)}).`),
    ...(e.vorbilder.length ? [`- Als Vorlage: ${e.vorbilder.map((v) => `„${v.titel}“ (${mal(v.faktor)})`).join(', ')}.`] : []),
  ].join('\n')
}
export const LEARNING_TITEL = 'Was die Zahlen sagen'
export const hatInhalt = (e: KundenErkenntnis) => e.mehr.length + e.weniger.length + e.vorbilder.length > 0
