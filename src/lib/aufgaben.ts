// Aufgaben: heute, spaeter, ohne Tag -- und eine Frage zu allem, was liegen blieb.
// Reine Rechenlogik. Geloescht wird nie von selbst (Fassie entscheidet mit einem Tipp).
import { alsDatum, datumPlus } from './datum'
import { leseTermin, type TerminKunde } from './terminText'
import type { Task } from './types'

/** So lange darf etwas ueberfaellig sein, bevor gefragt wird, ob es noch stimmt. */
export const ALT_FAELLIG = 7
/** So lange darf etwas ohne Tag liegen. */
export const ALT_OHNE_TAG = 30

type ATask = Pick<Task, 'done' | 'due_date' | 'created_at' | 'updated_at' | 'priority'> & { due_time?: string | null }
export interface Aufgabenlage<T> { heute: T[]; spaeter: T[]; ohneTag: T[]; alt: T[] }

export function aufgabenLage<T extends ATask>(tasks: T[], tag: string): Aufgabenlage<T> {
  const aus: Aufgabenlage<T> = { heute: [], spaeter: [], ohneTag: [], alt: [] }
  for (const t of tasks) {
    if (t.done) continue
    if (t.due_date) {
      if (t.due_date > tag) aus.spaeter.push(t)
      else if (t.due_date < datumPlus(tag, -ALT_FAELLIG)) aus.alt.push(t)
      else aus.heute.push(t)
    } else if (alsDatum(t.updated_at > t.created_at ? t.updated_at : t.created_at) < datumPlus(tag, -ALT_OHNE_TAG)) aus.alt.push(t)
    else aus.ohneTag.push(t)
  }
  const wichtig = (a: T, b: T) => (b.priority ?? 0) - (a.priority ?? 0)
  const wann = (a: T, b: T) => (a.due_date ?? '9').localeCompare(b.due_date ?? '9') || (a.due_time ?? '99').localeCompare(b.due_time ?? '99')
  // Heute: was eine Uhrzeit hat, in deren Reihenfolge; sonst das Wichtigste zuerst
  aus.heute.sort((a, b) => (a.due_time ?? '99').localeCompare(b.due_time ?? '99') || wichtig(a, b) || wann(a, b))
  aus.spaeter.sort((a, b) => wann(a, b) || wichtig(a, b))
  aus.ohneTag.sort((a, b) => wichtig(a, b) || b.created_at.localeCompare(a.created_at))
  aus.alt.sort((a, b) => (a.due_date ?? alsDatum(a.created_at)).localeCompare(b.due_date ?? alsDatum(b.created_at)))
  return aus
}

/** "Freitag 14 Uhr Steuerberater anrufen" -> Aufgabe. Ohne Tag im Text: heute; "irgendwann" -> ohne Tag. */
export function leseAufgabe(text: string, tag: string, kunden: TerminKunde[] = []): { title: string; due_date: string | null; due_time: string | null; client_id: string | null; kunde: string | null } {
  const irgendwann = /(^|\s)irgendwann(?=\s|$)/i
  const l = leseTermin(text.replace(irgendwann, ' ').trim(), { heute: tag, kunden })
  return {
    title: l.titel.replace(/^bis\s+/i, '').replace(/^./, (c) => c.toUpperCase()),
    due_date: l.datum ?? (irgendwann.test(text) ? null : tag),
    due_time: l.start ?? null, client_id: l.clientId ?? null, kunde: l.kundeName ?? null,
  }
}

/** Seit wann liegt es? Ein halber Satz fuer die Aufraeum-Karte. */
export function liegtSeit(t: Pick<ATask, 'due_date' | 'created_at'>, tag: string): string {
  const seit = t.due_date ?? alsDatum(t.created_at)
  const tage = Math.max(1, Math.round((Date.parse(tag) - Date.parse(seit)) / 86_400_000))
  const dauer = tage < 14 ? `${tage} Tagen` : tage < 60 ? `${Math.round(tage / 7)} Wochen` : `${Math.round(tage / 30)} Monaten`
  return t.due_date ? `Seit ${dauer} überfällig` : `Liegt seit ${dauer} ohne Tag`
}
