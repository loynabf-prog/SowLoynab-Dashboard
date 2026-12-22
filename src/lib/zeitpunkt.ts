/** "heute 14:05", "gestern 14:05", sonst "14.12." -- fuer "zuletzt"-Angaben. */
export function wann(iso: string, jetzt = new Date()): string {
  const d = new Date(iso)
  const gestern = new Date(jetzt); gestern.setDate(jetzt.getDate() - 1)
  const uhr = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === jetzt.toDateString()) return `heute ${uhr}`
  if (d.toDateString() === gestern.toDateString()) return `gestern ${uhr}`
  return `am ${d.getDate()}.${d.getMonth() + 1}.`
}
