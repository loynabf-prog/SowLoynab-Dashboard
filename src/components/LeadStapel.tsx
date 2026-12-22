// Der Lead-Stapel: oben gross der eine Lead, der jetzt dran ist -- mit Nummer,
// Leitfaden und den moeglichen Ergebnissen. Ein Tipp auf das Ergebnis traegt den
// Kontakt ein, setzt den naechsten Termin und holt den naechsten Lead nach vorn.
// Regeln: lib/leadAblauf.ts.

import { useState } from 'react'
import { AtSign, Check, ChevronRight, Copy, Globe, MapPin, MessageCircle, Phone } from 'lucide-react'
import { kurzDatum } from '../lib/pilot'
import { datumPlus } from '../lib/datum'
import { useToast } from '../context/ToastContext'
import { ERGEBNISSE, leadInfo, leitfaden, moeglich, nachricht, nummer, stapel, warumDran, type ALead, type Ergebnis } from '../lib/leadAblauf'
import { LEAD_STAGE_LABELS } from '../lib/types'
import '../styles/nurdu.css'
import '../styles/leads.css'

const sicher = (url: string | null) => (url && /^https?:\/\//i.test(url) ? url : url && /^[\w-]+(\.[\w-]+)+/.test(url) ? `https://${url}` : null)
const sterne = (n: number) => n.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

interface Props<T extends ALead> {
  leads: T[]
  tag: string
  ich: string
  neuHeute: number
  /** Vergebliche Anrufe am Stueck je Lead */
  vergeblich: Map<string, number>
  onErgebnis: (l: T, e: Ergebnis) => Promise<void>
  onOeffnen: (l: T) => void
}

export default function LeadStapel<T extends ALead>({ leads, tag, ich, neuHeute, vergeblich, onErgebnis, onOeffnen }: Props<T>) {
  const { toast } = useToast()
  const [vorne, setVorne] = useState<string | null>(null)
  const [tut, setTut] = useState(false)
  const s = stapel(leads, tag, neuHeute)
  const erste = s.dran.find((l) => l.id === vorne) ?? s.dran[0]
  const rest = s.dran.filter((l) => l !== erste)

  async function ergebnis(e: Ergebnis) {
    if (!erste || tut) return
    setTut(true)
    try { await onErgebnis(erste, e); setVorne(null) } finally { setTut(false) }
  }
  async function kopieren(text: string) {
    try { await navigator.clipboard.writeText(text); toast('Kopiert') } catch { toast('Kopieren hat nicht geklappt') }
  }

  const info = erste ? leadInfo(erste.notes) : null
  const nr = erste ? nummer(erste.phone) : null
  const text = erste ? nachricht(erste, ich) : null
  const versuche = erste ? vergeblich.get(erste.id) ?? 0 : 0
  const web = sicher(erste?.website ?? null)
  const ig = erste?.handle_ig?.replace(/^@/, '').trim()

  return (
    <div className="ls">
      {erste && info ? (
        <article className="nd-eins ls-eins" key={erste.id}>
          <div className="ls-kopf">
            <span>{warumDran(erste, tag)}{versuche > 0 ? `, ${versuche}-mal nicht erreicht` : ''}</span>
            <button className="nd-leise" onClick={() => onOeffnen(erste)}>Details</button>
          </div>
          <h2>{erste.name}</h2>
          <p>{[erste.contact_person, info.kategorie, info.adresse ?? erste.city].filter(Boolean).join(', ') || LEAD_STAGE_LABELS[erste.stage]}</p>
          {info.note != null && <p className="ls-note">{sterne(info.note)} Sterne{info.bewertungen ? ` aus ${info.bewertungen.toLocaleString('de-DE')} Bewertungen` : ''}</p>}
          {info.rest && <p className="ls-notiz">{info.rest}</p>}

          <div className="ls-wege">
            {nr && <a className="nd-los" href={`tel:${nr.tel}`}><Phone strokeWidth={2.2} />Anrufen</a>}
            {ig && <a className="ls-weg" href={`https://instagram.com/${encodeURIComponent(ig)}`} target="_blank" rel="noopener noreferrer"><AtSign strokeWidth={2.1} />Instagram</a>}
            {web && <a className="ls-weg" href={web} target="_blank" rel="noopener noreferrer"><Globe strokeWidth={2.1} />Website</a>}
            {info.maps && <a className="ls-weg" href={info.maps} target="_blank" rel="noopener noreferrer"><MapPin strokeWidth={2.1} />Karte</a>}
          </div>
          {!nr && !ig && !web && <p className="ls-fehlt">Keine Kontaktdaten hinterlegt. Unter „Details“ eintragen.</p>}

          {text ? (
            <div className="ls-text">
              <p>{text}</p>
              <div className="nd-knoepfe">
                {nr && <a className="ls-weg" href={`https://wa.me/${nr.wa}?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer"><MessageCircle strokeWidth={2.1} />In WhatsApp öffnen</a>}
                <button className="ls-weg" onClick={() => kopieren(text)}><Copy strokeWidth={2.1} />Kopieren</button>
              </div>
            </div>
          ) : (
            <details className="ls-text">
              <summary>Das kannst du sagen</summary>
              <ol>{leitfaden(erste, ich).map((z) => <li key={z}>{z}</li>)}</ol>
            </details>
          )}

          <div className="ls-ergebnis" role="group" aria-label="Was kam heraus?">
            <span>Was kam heraus?</span>
            {ERGEBNISSE.filter((e) => moeglich(erste.stage).includes(e.key)).map((e) => (
              <button key={e.key} disabled={tut} className={['interesse', 'zusage', 'angebot'].includes(e.key) ? 'gut' : ''} onClick={() => ergebnis(e.key)}>{e.name}</button>
            ))}
          </div>
        </article>
      ) : (
        <div className="nd-leer"><Check strokeWidth={2.4} /><span>{s.warten.length ? `Für heute durch. Morgen kommen die nächsten von ${s.warten.length} neuen Leads.` : s.geplant.length ? `Für heute durch. Der nächste ist am ${kurzDatum(s.geplant[0].next_followup!)} dran.` : 'Keine offenen Leads. Über Google Maps kommen neue dazu.'}</span></div>
      )}

      {rest.length > 0 && (
        <div className="nd-rest">
          {rest.map((l) => (
            <button key={l.id} className="nd-zeile" onClick={() => { setVorne(l.id); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>
              <span className="nd-zeile-text"><strong>{l.name}</strong><small>{warumDran(l, tag)}</small></span>
              <ChevronRight className="nd-pfeil" />
            </button>
          ))}
        </div>
      )}

      {(s.geplant.length > 0 || s.warten.length > 0) && (
        <section className="ls-danach">
          <h2>Kommt von selbst wieder</h2>
          <dl>
            {s.geplant.slice(0, 6).map((l) => (
              <div key={l.id}><dt>{l.next_followup === datumPlus(tag, 1) ? 'Morgen' : kurzDatum(l.next_followup!)}</dt><dd><button onClick={() => onOeffnen(l)}>{l.name}</button><small>{LEAD_STAGE_LABELS[l.stage]}</small></dd></div>
            ))}
            {s.geplant.length > 6 && <div><dt>Später</dt><dd>{s.geplant.length - 6} weitere mit Termin</dd></div>}
            {s.warten.length > 0 && <div><dt>Danach</dt><dd>{s.warten.length} neue, höchstens drei am Tag</dd></div>}
          </dl>
        </section>
      )}
    </div>
  )
}
