// Die Bereiche der Agentur -- und welche Seiten zu welchem gehoeren.
// ---------------------------------------------------------------------------
// Neu sortiert am 24.10.2026 (Fassie: "alles so schwer zu finden"). Vorher
// lagen 16 Seiten in 9 Bereichen hinter dem Profilbild. Jetzt:
//
//   Unten (Handy) / oben (Desktop): Heute, Plan, Monate, Kunden -- das, was
//   taeglich gebraucht wird.
//   Alles andere auf der Seite "Mehr" (/mehr) in 7 Bereichen, jede Seite mit
//   einem Satz, der sagt, wofuer sie da ist. Zusammengehoerige Seiten haben
//   oben Reiter (BereichReiter), damit man nicht zurueck muss.
//
// Jeder Bereich kann spaeter einem Mitarbeiter zugeordnet werden: wer nur
// "analyse" hat, sieht in der Navigation nur die Analyse. Leer (null) heisst
// "sieht alles" -- der Normalfall fuer die Gruender. Das ist Uebersicht,
// keine Zugriffssperre: alle teilen sich einen Login.

export type BereichKey =
  | 'alltag' | 'produktion' | 'kunden' | 'geld' | 'analyse' | 'team' | 'system'

export interface Seite {
  to: string
  label: string
  /** Ein Satz: wofuer ist die Seite da? Steht auf "Mehr" und in der Suche. */
  was: string
  /** Suchwoerter fuer ⌘K, z. B. "Dropbox" fuer Medien. */
  suche?: string[]
  end?: boolean
  /** Reiter-Gruppe: Seiten mit gleichem Schluessel bekommen oben Reiter. */
  reiter?: string
  /** Kaum genutzt (Seitenaufrufe): liegt auf "Mehr" eingeklappt im Archiv. */
  archiv?: boolean
}

export interface Bereich {
  key: BereichKey
  label: string
  /** Ein Satz, wofuer der Bereich da ist -- steht in den Team-Einstellungen. */
  zweck: string
  seiten: Seite[]
}

/** Was in den vier Raeumen (lib/raeume.ts) als Reiter steht -- "Mehr" zeigt es nicht nochmal. */
export const HAUPT_PFADE = ['/', '/kalender', '/plan', '/kunden', '/monate', '/leads', '/produktion', '/upload', '/schnitt', '/lexikon', '/umsatz', '/rechnungen', '/finanzen', '/analyse']

export const BEREICHE: Bereich[] = [
  { key: 'alltag', label: 'Alltag', zweck: 'Was heute und diese Woche dran ist',
    seiten: [
      { to: '/', label: 'Heute', was: 'Dein Tag: was jetzt dran ist, abhaken und weiter', end: true, suche: ['start', 'übersicht', 'fokus'] },
      { to: '/pilot', label: 'Pilot', was: 'Das CRM denkt mit: was fehlt, bevor es brennt — je Kunde mit einem Knopf', suche: ['pilot', 'autopilot', 'empfehlung', 'vorschlag', 'prognose', 'lage', 'einplanen'], archiv: true },
      { to: '/plan', label: 'Plan', was: 'Was wann rausgeht — die Seite, die der Kunde sieht', suche: ['posting', 'posts', 'kalender'] },
      { to: '/upload', label: 'Upload-Kalender', was: 'Monat auf einen Blick: grün = alles gepostet oder bei Metricool eingeplant, rot = da fehlt noch was', suche: ['upload', 'metricool', 'eingeplant', 'grün', 'rot', 'monat'] },
      { to: '/kalender', label: 'Kalender', was: 'Gemeinsamer Kalender: Fassie, Lion, Agentur — wer wann frei ist', suche: ['termine', 'woche', 'drehtag'] },
      { to: '/aufgaben', label: 'Aufgaben', was: 'Offene To-dos, Erinnerungen und wer was macht', suche: ['todo', 'erinnerung', 'tasks'] },
      { to: '/zentrale', label: 'Zentrale', was: 'Was du per Knopf am iPhone gesagt hast – und was daraufhin erledigt wurde', suche: ['zentrale', 'sprache', 'knopf', 'action', 'kurzbefehl', 'verlauf', 'sprachnachricht'] },
      { to: '/tv', label: 'Fernseher', was: 'Die Wand-Ansicht: Heute, Produktion, Woche und Zahlen im Wechsel – ohne Menü', suche: ['tv', 'fernseher', 'wand', 'leitstand', 'monitor'] },
      { to: '/chat', label: 'Chat', was: 'Team-Chat mit Lion und Claude, Aufgaben direkt zuweisen', suche: ['nachrichten', 'anstupsen', 'claude'], archiv: true },
    ] },
  { key: 'produktion', label: 'Produktion', zweck: 'Backstube, Videoideen und Formate',
    seiten: [
      { to: '/produktion', label: 'Produktion', was: 'Drehtage, Skripte und jedes Video in seiner Stufe – von der Idee bis gepostet', suche: ['produktion', 'pipeline', 'drehtag', 'dreh', 'skript', 'stufe', 'board', 'engpass'] },
      { to: '/schnitt', label: 'Schnitt', was: 'Alle offenen Videos nach Kunde und Deadline – Vorschau ansehen, sekundengenau korrigieren, freigeben', suche: ['schnitt', 'korrektur', 'vorschau', 'freigabe', 'player', 'anmerkung', 'deadline'] },
      { to: '/werkstatt', label: 'Werkstatt', was: 'Videos aussuchen und im Chat mit Claude schneiden', suche: ['schneiden', 'schnitt', 'werkstatt', 'chat', 'produktion'], archiv: true },
      { to: '/ofen', label: 'Videos', was: 'Fertige Videos übernehmen, bearbeiten, bereit zum Posten, gepostet', suche: ['ofen', 'schnittofen', 'pizza', 'warteschlange', 'schnitt', 'produktion', 'vorschau', 'freigabe', 'medien'], archiv: true },
      { to: '/lexikon', label: 'Lexikon', was: 'Formate und Videoideen je Branche — für jeden Kunden etwas aussuchen', suche: ['lexikon', 'formate', 'ideen', 'branche', 'fahrschule'] },
      { to: '/medien', label: 'Medien', was: 'Rohmaterial und Exporte aus der Dropbox durchsehen', suche: ['dropbox', 'dateien', 'rohmaterial', 'clips'], archiv: true },
      { to: '/inspirationen', label: 'Inspirationen', was: 'Gespeicherte Videos anderer als Vorlage für eigene Ideen', suche: ['ideen', 'referenz', 'vorlage'], archiv: true },
    ] },
  { key: 'kunden', label: 'Kunden & Vertrieb', zweck: 'Kundenakten, Verträge, neue Kunden gewinnen',
    seiten: [
      { to: '/kunden', label: 'Kunden', was: 'Alle Kundenakten: Verträge, Ideen, Termine, Zahlen je Kunde', reiter: 'kunden', suche: ['akte', 'vertrag', 'briefing'] },
      { to: '/brand', label: 'Personal Brand', was: 'Unsere eigenen Accounts: Posts, Analyse, Leads je Account', reiter: 'kunden', suche: ['eigen', 'agentur-account', 'sowloynab', 'personal brand', 'ads'] },
      { to: '/leads', label: 'Leads', was: 'Interessenten von der ersten Nachricht bis zum Vertrag', reiter: 'kunden', suche: ['akquise', 'pipeline', 'google maps', 'vertrieb'] },
      { to: '/termine', label: 'Termine', was: 'Zeiten für Erstgespräche freigeben – die Website zeigt sie zum Buchen', suche: ['termin', 'erstgespräch', 'calendly', 'buchung', 'buchen', 'freigeben'] },
    ] },
  { key: 'geld', label: 'Geld & Verwaltung', zweck: 'Monate, Rechnungen, Konto, Firmendaten, Dokumente',
    seiten: [
      { to: '/monate', label: 'Monate', was: 'Je Monat: wer wie viele Videos bekommt und was reinkommt', reiter: 'geld', suche: ['monat', 'abschließen', 'einnahmen'] },
      { to: '/rechnungen', label: 'Rechnungen', was: 'Rechnungen schreiben, als PDF senden, bezahlt abhaken', reiter: 'geld', suche: ['invoice', 'pdf', 'mahnung'] },
      { to: '/finanzen', label: 'Finanzen', was: 'Einnahmen, Ausgaben und Fixkosten vom Geschäftskonto', reiter: 'geld', suche: ['konto', 'ausgaben', 'buchungen', 'abos'] },
      { to: '/firma', label: 'Firmendaten', was: 'Steuernummer, USt-IdNr., Adresse, Bank — antippen und kopieren', reiter: 'geld', suche: ['steuernummer', 'ust-id', 'ustid', 'umsatzsteuer', 'adresse', 'iban', 'firma', 'finanzamt', 'unternehmensdaten'] },
      { to: '/dokumente', label: 'Dokumente', was: 'Gewerbeanmeldung, Steuer, Verträge, Versicherung — Scans und PDFs der Agentur', reiter: 'geld', suche: ['dokumente', 'gewerbeanmeldung', 'scan', 'pdf', 'akten', 'unterlagen', 'bescheid', 'police', 'vertrag', 'ablage'] },
    ] },
  { key: 'analyse', label: 'Analyse', zweck: 'Zahlen der geposteten Videos',
    seiten: [
      { to: '/analyse', label: 'Analyse', was: 'Was bei unseren Videos funktioniert: Views, beste Zeiten, Top-Videos', reiter: 'analyse', suche: ['statistik', 'views', 'reichweite', 'zahlen'] },
      { to: '/umsatz', label: 'Umsatz', was: 'Umsatz des Monats: gestellt, bezahlt, offen — und die Meilensteine', reiter: 'analyse', suche: ['umsatz', 'geld', 'einnahmen', 'meilenstein'] },
      { to: '/leistung', label: 'Leistung', was: 'Zahlen je Video nachtragen, wenn sie nicht automatisch kamen', reiter: 'analyse', suche: ['nachtragen', 'aufrufe', 'likes'], archiv: true },
    ] },
  { key: 'team', label: 'Team', zweck: 'Wer gehört dazu, Postfach',
    seiten: [
      { to: '/zeiten', label: 'Zeiterfassung', was: 'In welchem Job steckt wie viel Zeit – und was kommt dabei raus', suche: ['zeit', 'zeiterfassung', 'stempeln', 'stunden', 'job', 'rolle', 'stoppuhr'] },
      { to: '/team', label: 'Team', was: 'Mitglieder, wer welche Bereiche sieht, Kalender aufs Handy', suche: ['mitglieder', 'lion', 'bereiche'] },
      { to: '/anleitung', label: 'Anleitung', was: 'Wie das CRM gedacht ist: Backstube, Pilot, Tagesablauf — zum Nachlesen und für neue Leute', suche: ['anleitung', 'tutorial', 'hilfe', 'erklärung', 'wie funktioniert', 'handbuch'], archiv: true },
      { to: '/postfach', label: 'Postfach', was: 'Agentur-Mails lesen und beantworten', suche: ['mail', 'e-mail', 'zoho'], archiv: true },
    ] },
  { key: 'system', label: 'System', zweck: 'Einstellungen und Papierkorb',
    seiten: [
      { to: '/einstellungen', label: 'Einstellungen', was: 'Pakete, Caption-Vorgabe, Verbindungen, Systemstatus', suche: ['firma', 'pakete', 'passwort', 'bank', 'zoho', 'kategorien'] },
      { to: '/papierkorb', label: 'Papierkorb', was: 'Gelöschtes wiederherstellen', suche: ['gelöscht', 'wiederherstellen', 'trash'] },
    ] },
]

/** Alle Seiten flach -- fuer Suche und Reiter. */
export const ALLE_SEITEN: Seite[] = BEREICHE.flatMap((b) => b.seiten)

/** Bereich einer Seite (nach Pfad). */
export function bereichVon(pfad: string): Bereich | undefined {
  return BEREICHE.find((b) => b.seiten.some((s) => s.to === pfad))
}

/** Die Reiter-Nachbarn einer Seite (inkl. ihr selbst), leer wenn keine. */
export function reiterVon(pfad: string): Seite[] {
  const s = ALLE_SEITEN.find((x) => x.to === pfad)
  if (!s?.reiter) return []
  return ALLE_SEITEN.filter((x) => x.reiter === s.reiter)
}

/**
 * Alte Bereichsschluessel (vor dem 24.10.2026), die noch in team_members
 * stehen koennen -- auf die neuen abbilden, damit niemand Seiten verliert.
 */
const ALT: Record<string, BereichKey[]> = {
  posting: ['alltag'], vertrieb: ['kunden', 'alltag'], buchhaltung: ['geld'],
  kommunikation: ['alltag', 'team'], inhalte: ['produktion'], verwaltung: ['system', 'team'],
}

/**
 * Welche Bereiche sieht dieses Mitglied? null/leer = alle. System bleibt
 * immer erreichbar, sonst sperrt man sich die Einstellungen weg.
 */
export function sichtbareBereiche(erlaubt: string[] | null | undefined): Bereich[] {
  if (!erlaubt || erlaubt.length === 0) return BEREICHE
  const keys = new Set<string>()
  for (const k of erlaubt) for (const n of ALT[k] ?? [k]) keys.add(n)
  return BEREICHE.filter((b) => b.key === 'system' || keys.has(b.key))
}
