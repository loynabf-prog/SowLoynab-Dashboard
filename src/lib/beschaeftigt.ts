// Laeuft gerade etwas, das ein Neuladen der Seite zerstoeren wuerde (Upload, Aufnahme)?
// swUpdate laedt bei einer neuen Version sonst von selbst neu.
const gruende = new Set<string>()
export const setzeBeschaeftigt = (grund: string, an: boolean) => { if (an) gruende.add(grund); else gruende.delete(grund) }
export const istBeschaeftigt = () => gruende.size > 0
