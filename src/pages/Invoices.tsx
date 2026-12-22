// Rechnungen: erst was zu tun ist, dann der Rest. Quelle ist ausschliesslich
// Lexware (Abgleich tagsueber stuendlich). Hier wird nichts gebucht und nichts
// verschickt -- der Erinnerungstext wird nur kopiert. Regeln: lib/rechnungen.ts.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronDown, ChevronRight, Copy } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useToast } from '../context/ToastContext'
import { heute } from '../lib/datum'
import { monatName } from '../lib/monate'
import { datum, erinnerung, mahnStufe, rechnungsLage, zuZahlen, type RKunde, type RPlan, type RRechnung } from '../lib/rechnungen'
import LexwareStand from '../components/LexwareStand'
import '../styles/rechnungen.css'

const euro = (v: number) => v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR', minimumFractionDigits: v % 1 ? 2 : 0 })
export interface RechnungsDaten { rechnungen: RRechnung[]; kunden: RKunde[]; plaene: RPlan[] }

export default function Invoices({ demo }: { demo?: RechnungsDaten } = {}) {
  const { toast } = useToast()
  const [d, setD] = useState<RechnungsDaten>(demo ?? { rechnungen: [], kunden: [], plaene: [] })
  const [geladen, setGeladen] = useState(!!demo)
  const [laedt, setLaedt] = useState(!demo)
  const [fehler, setFehler] = useState<string | null>(null)
  const [kopiert, setKopiert] = useState<string | null>(null)
  const [alle, setAlle] = useState(false)
  const tag = heute()

  const laden = useCallback(async () => {
    if (demo) return
    const [r, k, p] = await Promise.all([
      supabase.from('invoices').select('id, client_id, recipient, number, amount, gross, open_amount, status, lexware_status, issued_on, due_date, paid_on, service_period, clients(name)').order('issued_on', { ascending: false }),
      supabase.from('clients').select('id, name, client_type, active, pausiert_seit, monthly_fee, contract_end').is('deleted_at', null),
      supabase.from('client_month_plans').select('client_id, month_key, betrag, status, zahlstatus, dabei').eq('month_key', heute().slice(0, 7)),
    ])
    const f = r.error ?? k.error ?? p.error
    setFehler(f ? f.message : null)
    if (!f) setGeladen(true)
    if (!f) setD({
      rechnungen: ((r.data ?? []) as unknown as (RRechnung & { recipient: string | null; clients: { name: string } | null })[]).map((x) => ({ ...x, amount: Number(x.amount), name: x.clients?.name ?? x.recipient ?? 'Ohne Kunde' })),
      kunden: (k.data ?? []) as RKunde[], plaene: (p.data ?? []) as RPlan[],
    })
    setLaedt(false)
  }, [demo])

  useEffect(() => {
    if (demo) return
    laden()
    const ch = supabase.channel('inv-changes').on('postgres_changes', { event: '*', schema: 'public', table: 'invoices' }, () => laden()).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [demo, laden])

  const l = useMemo(() => rechnungsLage(d.rechnungen, d.kunden, d.plaene, tag), [d, tag])
  const summe = (x: RRechnung[]) => x.reduce((s, r) => s + zuZahlen(r), 0)
  const offen = summe(l.nachhaken) + summe(l.unterwegs)

  async function kopieren(r: RRechnung) {
    try { await navigator.clipboard.writeText(erinnerung(r, tag)); setKopiert(r.id); toast('Text kopiert') }
    catch { toast('Kopieren hat nicht geklappt') }
  }

  const zeile = (r: RRechnung, rechts: string) => (
    <div key={r.id} className="re-zeile">
      <span><strong>{r.name}</strong><small>{[r.number, rechts].filter(Boolean).join(', ')}</small></span>
      <b>{euro(zuZahlen(r))}</b>
    </div>
  )

  if (laedt) return <div className="re"><h1>Rechnungen</h1></div>
  return (
    <div className="re">
      <h1>{!geladen ? 'Stand unbekannt.' : l.nachhaken.length ? `${euro(summe(l.nachhaken))} sind überfällig.` : offen ? `${euro(offen)} sind unterwegs.` : 'Alles bezahlt.'}</h1>
      <LexwareStand />
      {fehler && <div className="error-box" style={{ marginBottom: 16 }}>Konnte nicht laden: {fehler}</div>}

      {l.nachhaken.map((r) => {
        const s = mahnStufe(r, tag)
        return (
          <section key={r.id} className="re-karte">
            <div className="re-kopf"><strong>{r.name}</strong><b>{euro(zuZahlen(r))}</b></div>
            <p className="re-rot">{r.number}, seit {s.tage} {s.tage === 1 ? 'Tag' : 'Tagen'} überfällig</p>
            <p className="re-text">{erinnerung(r, tag)}</p>
            <button className="btn btn-primary" onClick={() => kopieren(r)}>{kopiert === r.id ? <Check size={17} /> : <Copy size={17} />}{kopiert === r.id ? 'Kopiert' : `${s.name}: Text kopieren`}</button>
          </section>
        )
      })}

      {l.fehlt.length > 0 && (
        <section className="re-gruppe">
          <h2>Ohne Rechnung im {monatName(l.fehlt[0].monat).split(' ')[0]}</h2>
          <div className="re-liste">
            {l.fehlt.map((f) => (
              <Link key={f.kundeId} to="/monate" className="re-zeile">
                <span><strong>{f.name}</strong><small>{f.frage}</small></span><b>{euro(f.betrag)}</b><ChevronRight size={18} />
              </Link>
            ))}
          </div>
          <p className="re-fuss">Beträge netto laut Monatsplan oder Honorar. Sag Claude „Rechnungsentwurf für …“, abschicken machst du in Lexware.</p>
        </section>
      )}

      {l.entwurf.length > 0 && <section className="re-gruppe"><h2>Entwürfe in Lexware</h2><div className="re-liste">{l.entwurf.map((r) => zeile(r, 'noch nicht verschickt'))}</div></section>}
      {l.unterwegs.length > 0 && <section className="re-gruppe"><h2>Unterwegs</h2><div className="re-liste">{l.unterwegs.map((r) => zeile(r, r.due_date ? `fällig am ${datum(r.due_date)}` : 'ohne Fälligkeit'))}</div></section>}
      {l.bezahlt.length > 0 && (
        <section className="re-gruppe">
          <h2>Bezahlt</h2>
          <div className="re-liste">{l.bezahlt.slice(0, alle ? undefined : 5).map((r) => <div key={r.id} className="re-zeile"><span><strong>{r.name}</strong><small>{[r.number, r.paid_on && `am ${datum(r.paid_on)}`].filter(Boolean).join(', ')}</small></span><b>{euro(Number(r.gross ?? r.amount))}</b></div>)}</div>
          {l.bezahlt.length > 5 && !alle && <button className="btn btn-sm btn-ghost" onClick={() => setAlle(true)}><ChevronDown size={16} /> Alle {l.bezahlt.length} zeigen</button>}
        </section>
      )}
      {d.rechnungen.length === 0 && !fehler && <p className="re-fuss">Noch keine Rechnungen in Lexware.</p>}
    </div>
  )
}
