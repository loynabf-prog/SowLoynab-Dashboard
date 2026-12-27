// Kunden-Portal in der Kundenakte (0102): Link anlegen, schicken, Hochladen an/aus,
// Stand der Freigaben. Was der Kunde antwortet, kommt als Meldung bei uns an.
import { useCallback, useEffect, useState } from 'react'
import { Copy, ExternalLink, Send, Smartphone } from 'lucide-react'
import { useIdentity } from '../context/IdentityContext'
import { useToast } from '../context/ToastContext'
import { aenderePortal, ladePortal, legePortalAn, portalLink, portalNachricht, portalStand, type Portal, type PortalStand } from '../lib/portal'
import { whatsappLink } from '../lib/vertragAkte'
import { seit } from '../lib/format'
import type { Client } from '../lib/types'

/** Ordnername fuer "1 Briefkasten": ohne Zeichen, die Dropbox nicht mag. */
const ordnerName = (name: string) => name.replace(/[/\\<>:"|?*]/g, ' ').replace(/^[.\s]+/, '').replace(/\s+/g, ' ').trim().slice(0, 100)

export default function PortalKarte({ client, stand }: { client: Pick<Client, 'id' | 'name' | 'contact_person' | 'phone'>; stand: unknown }) {
  const { toast } = useToast()
  const { memberId } = useIdentity()
  const [p, setP] = useState<Portal | null>(null)
  const [s, setS] = useState<PortalStand | null>(null)
  const [geladen, setGeladen] = useState(false)
  const [busy, setBusy] = useState(false)

  const laden = useCallback(async () => {
    try { const x = await ladePortal(client.id); setP(x); setS(x ? await portalStand(client.id) : null); setGeladen(true) } catch { /* der Rest der Akte bleibt benutzbar */ }
  }, [client.id])
  useEffect(() => { laden() }, [laden, stand])

  async function tu(was: () => Promise<unknown>, ok: string) {
    setBusy(true)
    try { await was(); toast(ok) } catch (e) { toast('Hat nicht geklappt: ' + (e as Error).message) }
    setBusy(false); laden()
  }
  if (!geladen) return null
  if (!p) return (
    <div className="card portal-karte">
      <h3><Smartphone size={18} /> Kunden-Portal</h3>
      <p>Eigene Seite fürs Handy: fertige Videos freigeben oder Wünsche einsprechen, bevor sie rausgehen.</p>
      <button className="btn btn-primary" disabled={busy} onClick={() => tu(() => legePortalAn({ client_id: client.id, ansprechpartner: client.contact_person?.trim().split(/\s+/)[0] || 'Kunde', member_id: memberId, upload_ordner: null }), 'Portal ist da')}>Portal anlegen</button>
    </div>
  )
  const saetze = s ? [
    s.ansehen.length && `${s.ansehen.length} warten auf seine Antwort`,
    s.freigegeben.length && `${s.freigegeben.length} freigegeben, noch ohne Tag`,
    s.bearbeitung.length && `${s.bearbeitung.length} mit Änderungswunsch`,
  ].filter(Boolean) : []
  return (
    <div className="card portal-karte">
      <h3><Smartphone size={18} /> Kunden-Portal</h3>
      <p>{saetze.join(', ') || 'Gerade liegt nichts beim Kunden.'}<br />
        <small>Freigegebenes wird sofort eingeplant, ohne Antwort nach Ablauf der Frist. </small>
        <small>{p.zuletzt_geoeffnet ? `Zuletzt geöffnet ${seit(p.zuletzt_geoeffnet)}` : 'Noch nie geöffnet'}</small></p>
      <div className="portal-knoepfe">
        <a className="btn btn-primary" href={whatsappLink(portalNachricht(p), client.phone)} target="_blank" rel="noreferrer"><Send size={16} />Per WhatsApp schicken</a>
        <button className="btn" onClick={() => navigator.clipboard.writeText(portalLink(p.token)).then(() => toast('Link kopiert'), () => toast('Kopieren ging nicht'))}><Copy size={16} />Link kopieren</button>
        <a className="btn" href={portalLink(p.token)} target="_blank" rel="noreferrer"><ExternalLink size={16} />Ansehen</a>
      </div>
      <label className="portal-schalter"><input type="checkbox" checked={!!p.upload_ordner} disabled={busy}
        onChange={(e) => { const an = e.target.checked; tu(() => aenderePortal(p.id, { upload_ordner: an ? ordnerName(client.name) : null }), an ? 'Kunde kann jetzt Videos hochladen' : 'Hochladen ist aus') }} />
        Kunde kann Videos hochladen{p.upload_ordner ? ` (1 Briefkasten/${p.upload_ordner})` : ''}</label>
      <label className="portal-schalter">Zeit zum Freigeben bis
        <select value={p.frist_stunden} disabled={busy} onChange={(e) => { const h = Number(e.target.value); tu(() => aenderePortal(p.id, { frist_stunden: h }), `Frist: ${h} Stunden vor dem Post`) }}>
          {[...new Set([24, 48, 72, p.frist_stunden])].sort((a, b) => a - b).map((h) => <option key={h} value={h}>{h} Stunden vor dem Post</option>)}
        </select></label>
      <button className="portal-weg" disabled={busy} onClick={() => confirm(`Portal von ${client.name} abschalten? Der Link geht dann nicht mehr. Ein neues Portal bekommt einen neuen Link.`) && tu(() => aenderePortal(p.id, { aktiv: false }), 'Portal ist aus')}>Portal abschalten</button>
    </div>
  )
}
