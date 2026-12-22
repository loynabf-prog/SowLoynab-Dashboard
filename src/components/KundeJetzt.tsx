// Oben in der Kundenakte: der naechste Schritt fuer genau diesen Kunden
// (dieselbe Rechnung wie auf Heute), darunter Vertrag, naechster Monat, Dreh
// und was wir ueber seine Videos gelernt haben.
import { useCallback, useEffect, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { ladeNurDu, type Schritt } from '../lib/nurDu'
import { kundeStand } from '../lib/kundeStand'
import { heute } from '../lib/datum'
import type { Client } from '../lib/types'
import { NurDuListe } from './NurDu'
import '../styles/kundejetzt.css'

interface Learning { id: string; titel: string; inhalt: string }
export interface KundeJetztDemo { schritte: Schritt[]; learnings: Learning[] }

export default function KundeJetzt({ client, mengen, drehtage, stand, onPlan, onVertrag, onNeu, demo }: {
  client: Pick<Client, 'id' | 'client_type' | 'pausiert_seit' | 'contract_end'>
  mengen: Map<string, number>
  drehtage: string[]
  /** Aendert sich, wenn die Videos des Kunden neu geladen wurden */
  stand: unknown
  onPlan: (monat: string) => void
  onVertrag: () => void
  onNeu: () => void
  demo?: KundeJetztDemo
}) {
  const [schritte, setSchritte] = useState<Schritt[]>(demo?.schritte ?? [])
  const [learnings, setLearnings] = useState<Learning[]>(demo?.learnings ?? [])

  const laden = useCallback(() => {
    if (demo) return
    // Faellt das aus, bleibt der Rest der Akte benutzbar
    ladeNurDu().then((n) => setSchritte(n.schritte.filter((s) => s.kunde?.id === client.id))).catch(() => {})
  }, [client.id, demo])
  useEffect(() => { laden() }, [laden, stand])
  useEffect(() => {
    if (demo) return
    supabase.from('wissen').select('id, titel, inhalt').eq('client_id', client.id).eq('kategorie', 'learning').is('deleted_at', null).order('updated_at', { ascending: false })
      .then(({ data }) => setLearnings((data ?? []) as Learning[]))
  }, [client.id, demo])

  const zeilen = kundeStand({ heute: heute(), client_type: client.client_type ?? null, pausiert: !!client.pausiert_seit, contract_end: client.contract_end ?? null, mengen, drehtage })
  return (
    <div className="kj">
      {schritte.length > 0 && <NurDuListe schritte={schritte} imKunden={client.id} onNeu={() => { laden(); onNeu() }} />}
      {zeilen.length > 0 && (
        <dl className="kj-stand">
          {zeilen.map((z) => (
            <div key={z.key} className={z.warnt ? 'warnt' : ''}>
              <dt>{z.name}</dt>
              <dd>{z.text}</dd>
              {z.warnt && z.key === 'monat' && <button onClick={() => onPlan(z.monat!)}>Planen</button>}
              {z.warnt && z.key === 'vertrag' && <button onClick={onVertrag}>Ändern</button>}
            </div>
          ))}
        </dl>
      )}
      {learnings.length > 0 && (
        <details className="kj-wissen">
          <summary>Was wir gelernt haben<ChevronDown /></summary>
          {learnings.map((l) => <div key={l.id}><strong>{l.titel}</strong><p>{l.inhalt}</p></div>)}
        </details>
      )}
    </div>
  )
}
