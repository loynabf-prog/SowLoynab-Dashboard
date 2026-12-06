// Gleichzeitige Termine (Fassie, 06.12.2026): im Tagesplan lagen sie uebereinander, einer war
// unsichtbar. Hier wird berechnet, wer sich mit wem ueberschneidet und wie die Bloecke
// nebeneinander passen. Reines Rechnen.
//
// Spuren: 'links' = erste Person, 'rechts' = zweite Person, 'beide' = Agentur (volle Breite).
// Ein Agentur-Termin kollidiert mit jedem; links und rechts kollidieren nicht miteinander.

export type Seite = 'links' | 'rechts' | 'beide'
export interface Zeitblock { id: string; a: number; z: number; seite: Seite }
export interface Lage { left: number; width: number; konflikt: boolean }

const BEREICH: Record<Seite, [number, number]> = { links: [0, 50], rechts: [50, 100], beide: [0, 100] }
const RANG: Record<Seite, number> = { links: 0, beide: 1, rechts: 2 }

export function treffenSich(x: Zeitblock, y: Zeitblock): boolean {
  if (x.a >= y.z || y.a >= x.z) return false
  return x.seite === 'beide' || y.seite === 'beide' || x.seite === y.seite
}

/** Position (in Prozent der Breite) fuer jeden Block; ueberlappende stehen nebeneinander. */
export function legeAus(bloecke: Zeitblock[]): Map<string, Lage> {
  const out = new Map<string, Lage>()
  const offen = new Set(bloecke.map((b) => b.id))
  const nachId = new Map(bloecke.map((b) => [b.id, b]))
  for (const start of bloecke) {
    if (!offen.has(start.id)) continue
    // Gruppe: alles, was ueber Ueberschneidungen zusammenhaengt
    const gruppe: Zeitblock[] = []
    const stapel = [start]
    offen.delete(start.id)
    while (stapel.length) {
      const b = stapel.pop()!
      gruppe.push(b)
      for (const id of [...offen]) {
        const c = nachId.get(id)!
        if (treffenSich(b, c)) { offen.delete(id); stapel.push(c) }
      }
    }
    if (gruppe.length === 1) {
      const [l, r] = BEREICH[start.seite]
      out.set(start.id, { left: l, width: r - l, konflikt: false })
      continue
    }
    const l = Math.min(...gruppe.map((b) => BEREICH[b.seite][0])), r = Math.max(...gruppe.map((b) => BEREICH[b.seite][1]))
    // Spalten fuellen: eigene Seite zuerst (links bleibt links), dann nach Beginn
    gruppe.sort((x, y) => RANG[x.seite] - RANG[y.seite] || x.a - y.a || x.z - y.z)
    const spalten: Zeitblock[][] = []
    const spalteVon = new Map<string, number>()
    for (const b of gruppe) {
      let i = spalten.findIndex((s) => s.every((c) => c.a >= b.z || b.a >= c.z))
      if (i < 0) { spalten.push([]); i = spalten.length - 1 }
      spalten[i].push(b)
      spalteVon.set(b.id, i)
    }
    const w = (r - l) / spalten.length
    for (const b of gruppe) out.set(b.id, { left: l + spalteVon.get(b.id)! * w, width: w, konflikt: gruppe.some((c) => c.id !== b.id && treffenSich(b, c)) })
  }
  return out
}

/** Paare, die sich wirklich in die Quere kommen (fuer den Warnhinweis). */
export function konflikte<T extends Zeitblock>(bloecke: T[]): [T, T][] {
  const paare: [T, T][] = []
  for (let i = 0; i < bloecke.length; i++) for (let j = i + 1; j < bloecke.length; j++) if (treffenSich(bloecke[i], bloecke[j])) paare.push([bloecke[i], bloecke[j]])
  return paare
}

export function alsMinuten(t: string | null | undefined): number | null {
  if (!t) return null
  const [h, m] = t.split(':').map(Number)
  return h * 60 + (m || 0)
}

/** Zeitfenster, in denen NIEMAND etwas hat (beide frei) -- mindestens `mind` Minuten lang. */
export function freieFenster(bloecke: { a: number; z: number }[], von: number, bis: number, mind = 60): { a: number; z: number }[] {
  const belegt = bloecke.map((b) => ({ a: Math.max(b.a, von), z: Math.min(b.z, bis) })).filter((b) => b.z > b.a).sort((x, y) => x.a - y.a)
  const frei: { a: number; z: number }[] = []
  let zeiger = von
  for (const b of belegt) {
    if (b.a - zeiger >= mind) frei.push({ a: zeiger, z: b.a })
    zeiger = Math.max(zeiger, b.z)
  }
  if (bis - zeiger >= mind) frei.push({ a: zeiger, z: bis })
  return frei
}

export function dauerText(min: number): string {
  const h = Math.floor(min / 60), m = min % 60
  return m ? (h ? `${h} Std ${m} Min` : `${m} Min`) : `${h} Std`
}
