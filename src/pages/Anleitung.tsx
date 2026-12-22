// /anleitung: Der feste Ablauf -- fuer Lion und alle, die spaeter dazukommen.
// Neu geschrieben am 22.12.2026: links steht, was ihr macht, daneben, was
// danach von selbst passiert. Mehr muss niemand wissen, um anzufangen.
import { Link } from 'react-router-dom'
import '../styles/anleitung.css'

const ABLAUF: { was: string; ihr: string; dann: string; wo: [string, string] }[] = [
  { was: 'Drehtag setzen', ihr: 'Auf „Drehtage“ tippen und die Vorschläge übernehmen.', dann: 'Das CRM sucht freie Zeiten, rechnet aus, wie viele Videos fehlen, und schreibt die Nachricht an den Kunden vor.', wo: ['/produktion', 'Produktion'] },
  { was: 'Drehen', ihr: 'Danach alle Clips in den Dropbox-Ordner „1 Briefkasten“ ziehen und Claude sagen: „Schneide den Dreh.“', dann: 'Die Clips werden den Ideen zugeordnet, Claude schneidet und legt je Video eine Vorschau an.', wo: ['/produktion', 'Produktion'] },
  { was: 'Prüfen', ihr: 'Vorschau ansehen. Sagen, was anders soll, oder freigeben.', dann: 'Deine Änderungen gehen an Claude, die neue Fassung kommt zurück. Nach dem OK entsteht das Final.', wo: ['/schnitt', 'Schnitt'] },
  { was: 'Einplanen', ihr: 'Einmal auf „Verteilen“ tippen.', dann: 'Fertige Videos bekommen freie Tage zur besten Uhrzeit. Grün ist ein Tag erst, wenn der Post wirklich in Metricool steht.', wo: ['/plan', 'Plan'] },
  { was: 'Posten', ihr: 'Nichts, solange der Kunde in Metricool ist.', dann: 'Metricool postet, das CRM hakt ab und holt Link und Views.', wo: ['/automatik', 'Automatik'] },
  { was: 'Lernen', ihr: 'Unter Analyse auf „Als Learning merken“ tippen.', dann: 'Claude liest es beim nächsten Skript für diesen Kunden.', wo: ['/analyse', 'Analyse'] },
  { was: 'Abrechnen', ihr: 'Den Rechnungsentwurf in Lexware prüfen und verschicken.', dann: 'Zahlungen kommen aus Lexware zurück. Ist etwas überfällig, steht die Erinnerung fertig zum Kopieren da.', wo: ['/rechnungen', 'Rechnungen'] },
]

export default function Anleitung() {
  return (
    <div className="page al">
      <h1>So läuft es bei uns</h1>
      <p className="al-vor">Morgens „Heute“ öffnen und die Karte oben erledigen, dann die nächste. Mehr müsst ihr euch nicht merken. Der Rest hat diesen Ablauf:</p>
      <ol className="al-ablauf">
        {ABLAUF.map((a) => (
          <li key={a.was}>
            <h2>{a.was}</h2>
            <p><b>Ihr</b>{a.ihr}</p>
            <p><b>Danach</b>{a.dann}</p>
            <Link to={a.wo[0]}>{a.wo[1]} öffnen</Link>
          </li>
        ))}
      </ol>
      <h2 className="al-zwei">Gut zu wissen</h2>
      <ul className="al-wissen">
        <li><b>Leads</b> kommen als Stapel: einer nach dem anderen, höchstens drei neue am Tag.</li>
        <li><b>Views</b> vergleichen wir immer mit dem Kunden selbst. 2,0 heißt: doppelt so gut wie sein typisches Video.</li>
        <li><b>Pausierte Kunden</b> verschwinden aus Heute und aus dem Plan. In der Akte bleibt alles da.</li>
        <li><b>Etwas soll anders laufen?</b> Sag es Claude im Chat: „Ab jetzt soll …“</li>
      </ul>
    </div>
  )
}
