// Leads: vorne der Stapel fuer heute (ein Lead gross, Ergebnis antippen, der
// naechste kommt), dahinter die Tafel mit allen Stufen. Ablauf: lib/leadAblauf.ts.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { MapPinned, Plus, Trash2 } from 'lucide-react'
import LeadStapel from '../components/LeadStapel'
import { ERGEBNISSE, ERSTKONTAKT, nachKontakt, stapel, vergeblicheVersuche, type Ergebnis } from '../lib/leadAblauf'
import { alsDatum, heute } from '../lib/datum'
import { celebrate } from '../lib/confetti'
import { supabase } from '../lib/supabase'
import { normHandle } from '../lib/accounts'
import { useAuth } from '../context/AuthContext'
import { euro, dateRelative } from '../lib/format'
import { LEAD_STAGE_LABELS, LEAD_STAGE_ORDER, type Lead, type LeadStage } from '../lib/types'
import { usePointerBoard } from '../lib/usePointerBoard'
import Modal from '../components/Modal'
import ActivityLog from '../components/ActivityLog'
import { AssigneePicker, AssigneeChips } from '../components/Assignee'
import { useTeam } from '../context/TeamContext'
import { useIdentity } from '../context/IdentityContext'
import { useToast } from '../context/ToastContext'
import { funktionsFehler } from '../lib/funktion'

type Kontakt = { lead_id: string; body: string; created_at: string }

export default function Leads({ demo }: { demo?: { leads: Lead[]; kontakte: Kontakt[] } } = {}) {
  const { user } = useAuth()
  const { members, byId } = useTeam()
  const { memberId } = useIdentity()
  const { toast } = useToast()
  const [leads, setLeads] = useState<Lead[]>(demo?.leads ?? [])
  const [kontakte, setKontakte] = useState<Kontakt[]>(demo?.kontakte ?? [])
  const [ansicht, setAnsicht] = useState<'heute' | 'alle'>('heute')
  const [loading, setLoading] = useState(!demo)
  const [error, setError] = useState<string | null>(null)
  const [editing, setEditing] = useState<Lead | null>(null)
  const [creating, setCreating] = useState(false)
  const [mapsOpen, setMapsOpen] = useState(false)
  const [q, setQ] = useState('')
  const [filterMember, setFilterMember] = useState<string>('')
  const { dragId, drop, startDrag } = usePointerBoard(moveLead)

  const load = useCallback(async () => {
    if (demo) return
    setError(null)
    const [l, k] = await Promise.all([
      supabase.from('leads').select('*').order('created_at', { ascending: true }),
      supabase.from('activities').select('lead_id, body, created_at').not('lead_id', 'is', null).order('created_at', { ascending: false }).limit(1000),
    ])
    const fehler = l.error ?? k.error
    if (fehler) setError(fehler.message)
    else {
      setLeads((l.data ?? []).filter((x: any) => !x.deleted_at) as Lead[])
      setKontakte((k.data ?? []) as Kontakt[])
    }
    setLoading(false)
  }, [demo])

  const tag = heute()
  const vergeblich = useMemo(() => {
    const je = new Map<string, string[]>()
    for (const k of kontakte) je.set(k.lead_id, [...(je.get(k.lead_id) ?? []), k.body])
    return new Map([...je].map(([id, t]) => [id, vergeblicheVersuche(t)]))
  }, [kontakte])
  const neuHeute = useMemo(() => new Set(kontakte.filter((k) => k.body.startsWith(ERSTKONTAKT) && alsDatum(k.created_at) === tag).map((k) => k.lead_id)).size, [kontakte, tag])
  const anzahlHeute = useMemo(() => stapel(leads, tag, neuHeute).dran.length, [leads, tag, neuHeute])

  /** Ein Tipp: Kontakt in den Verlauf, Stufe und naechster Termin nach festem Ablauf. */
  async function ergebnis(l: Lead, e: Ergebnis) {
    const { patch, text } = nachKontakt(l, e, vergeblich.get(l.id) ?? 0, tag)
    if (demo) { setLeads((x) => x.map((y) => (y.id === l.id ? { ...y, ...patch } : y))); return }
    // Erst der Lead: gilt nur, wenn ihn nicht gerade jemand anders weitergeschoben hat
    const { data, error } = await supabase.from('leads').update(patch).eq('id', l.id).eq('stage', l.stage).select('id')
    if (error) { toast('Konnte nicht speichern: ' + error.message); return }
    if (!data?.length) { toast('Hat sich inzwischen geändert – neu geladen'); await load(); return }
    const v = await supabase.from('activities').insert({ kind: 'call', body: text, lead_id: l.id, client_id: null, created_by: user?.id ?? null }).select('id').single()
    if (v.error) toast('Termin steht, aber der Verlauf wurde nicht gespeichert: ' + v.error.message)
    if (e === 'zusage') celebrate()
    window.dispatchEvent(new Event('daten-geaendert'))
    await load()
    const name = ERGEBNISSE.find((x) => x.key === e)!.name
    toast(patch.next_followup ? `${name} – wieder dran am ${Number(patch.next_followup.slice(8))}.${Number(patch.next_followup.slice(5, 7))}.` : name, {
      label: 'Rückgängig',
      onClick: async () => {
        // Nur zuruecknehmen, was noch so dasteht, wie wir es gesetzt haben
        const q = supabase.from('leads').update({ stage: l.stage, next_followup: l.next_followup }).eq('id', l.id).eq('stage', patch.stage ?? l.stage)
        const r = await (patch.next_followup ? q.eq('next_followup', patch.next_followup) : q.is('next_followup', null)).select('id')
        if (r.error) { toast('Konnte nicht zurücknehmen: ' + r.error.message); return }
        if (!r.data?.length) { toast('Hat sich inzwischen geändert – neu geladen'); load(); return }
        if (v.data) {
          const w = await supabase.from('activities').delete().eq('id', (v.data as { id: string }).id)
          if (w.error) toast('Zurückgenommen, aber der Verlaufseintrag steht noch da')
        }
        load()
      },
    })
  }

  function orderVal(l: Lead) {
    return l.sort_order ?? new Date(l.created_at).getTime() / 1000
  }

  async function moveLead(leadId: string, targetStage: string, beforeId: string | null) {
    const col = leads
      .filter((l) => l.stage === targetStage && l.id !== leadId)
      .sort((a, b) => orderVal(a) - orderVal(b))
    let newOrder: number
    if (!beforeId) {
      newOrder = (col.length ? orderVal(col[col.length - 1]) : 0) + 1
    } else {
      const idx = col.findIndex((l) => l.id === beforeId)
      const target = col[idx]
      const prev = col[idx - 1]
      newOrder = idx <= 0 ? orderVal(target) - 1 : (orderVal(prev) + orderVal(target)) / 2
    }
    await patchLead(leadId, { stage: targetStage as LeadStage, sort_order: newOrder })
  }

  useEffect(() => {
    if (demo) return
    load()
    const ch = supabase
      .channel('leads-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'leads' }, () => load())
      .subscribe()
    return () => {
      supabase.removeChannel(ch)
    }
  }, [demo, load])

  async function patchLead(id: string, patch: Partial<Lead>) {
    setLeads((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)))
    const { error } = await supabase.from('leads').update(patch).eq('id', id)
    if (error) {
      setError(error.message)
      load()
    }
  }

  async function deleteLead(id: string) {
    setLeads((prev) => prev.filter((l) => l.id !== id))
    const { error } = await supabase
      .from('leads')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id)
    if (error) {
      setError(error.message)
      load()
      return
    }
    toast('In den Papierkorb', {
      label: 'Rückgängig',
      onClick: async () => {
        await supabase.from('leads').update({ deleted_at: null }).eq('id', id)
        load()
      },
    })
  }

  async function convertToClient(lead: Lead) {
    if (lead.converted_client_id) return
    if (!confirm(`"${lead.name}" als Kunde anlegen?`)) return
    const { data, error } = await supabase
      .from('clients')
      .insert({
        name: lead.name,
        handle_ig: lead.handle_ig,
        notes: lead.notes,
        monthly_fee: lead.potential_fee,
        created_by: user?.id ?? null,
      })
      .select('id')
      .single()
    if (error) {
      setError(error.message)
      return
    }
    const neueId = (data as any).id as string
    // Handle auch als Social-Account anlegen -- sonst holt der Nachtlauf fuer
    // den frischen Kunden keine Zahlen (er geht die Accounts durch).
    const h = normHandle(lead.handle_ig)
    if (h) await supabase.from('client_accounts').insert({ client_id: neueId, platform: 'instagram', handle: h, sort: 0 })
    await patchLead(lead.id, { converted_client_id: neueId, stage: 'won' })
  }

  const totalOpen = leads
    .filter((l) => l.stage !== 'won' && l.stage !== 'lost')
    .reduce((s, l) => s + (l.potential_fee ?? 0), 0)

  const shown = leads.filter((l) => {
    if (filterMember && !(l.assignee_ids ?? []).includes(filterMember)) return false
    if (q.trim()) {
      const hay = [l.name, l.city, l.contact_person, l.email, l.handle_ig]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
      if (!hay.includes(q.trim().toLowerCase())) return false
    }
    return true
  })

  return (
    <>
      <div className="lead-kopf">
        <h1>{loading ? 'Leads' : error && !leads.length ? 'Stand unbekannt.' : anzahlHeute === 0 ? 'Heute kein Lead offen.' : anzahlHeute === 1 ? 'Ein Lead ist dran.' : `${anzahlHeute} Leads sind dran.`}</h1>
        <button className="btn" onClick={() => setMapsOpen(true)}><MapPinned size={17} /> Google Maps</button>
        <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus size={17} /> Lead</button>
      </div>

      <div className="n-segment" role="tablist" aria-label="Ansicht">
        <button role="tab" aria-selected={ansicht === 'heute'} className={ansicht === 'heute' ? 'on' : ''} onClick={() => setAnsicht('heute')}>Heute <small>{anzahlHeute}</small></button>
        <button role="tab" aria-selected={ansicht === 'alle'} className={ansicht === 'alle' ? 'on' : ''} onClick={() => setAnsicht('alle')}>Alle <small>{leads.length}</small></button>
      </div>

      {error && <div className="error-box" style={{ marginBottom: 16 }}>{error}</div>}

      {ansicht === 'heute' && !loading && !(error && !leads.length) && (
        <LeadStapel leads={leads} tag={tag} ich={(memberId && byId(memberId)?.name) || 'Fassie'} neuHeute={neuHeute} vergeblich={vergeblich} onErgebnis={ergebnis} onOeffnen={setEditing} />
      )}

      {ansicht === 'alle' && <>
      <p className="p-fuss" style={{ margin: '0 4px 14px' }}>{leads.filter((l) => l.stage === 'won').length} gewonnen{totalOpen > 0 ? `, offen sind ${euro(totalOpen)} im Monat` : ''}</p>
      <div className="toolbar-row">
        <input
          className="search-input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Lead suchen (Name, Ort, Kontakt …)"
        />
        <select value={filterMember} onChange={(e) => setFilterMember(e.target.value)} className="filter-select">
          <option value="">Alle Zuständigen</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>{m.name}</option>
          ))}
        </select>
        {memberId && (
          <button
            className={`btn ${filterMember === memberId ? 'btn-primary' : ''}`}
            onClick={() => setFilterMember(filterMember === memberId ? '' : memberId)}
          >
            Nur meine
          </button>
        )}
      </div>

      <div className="pipeline">
        {LEAD_STAGE_ORDER.map((stage) => {
          const items = shown
            .filter((l) => l.stage === stage)
            .sort((a, b) => orderVal(a) - orderVal(b))
          const sum = items.reduce((s, l) => s + (l.potential_fee ?? 0), 0)
          return (
            <div
              className={`pipe-col stage-${stage} ${drop?.lane === stage && dragId ? 'drop-active' : ''}`}
              key={stage}
              data-lane={stage}
            >
              <div className="pipe-head">
                <span className="pipe-dot" />
                {LEAD_STAGE_LABELS[stage]}
                <span className="col-count">{items.length}</span>
              </div>
              {sum > 0 && <div className="pipe-sum">{euro(sum)}/Mon.</div>}
              <div className="col-body">
                {items.length === 0 && (
                  <div className="col-empty">{dragId ? 'hierher ziehen' : 'noch nichts'}</div>
                )}
                {items.map((l) => {
                  const fu = dateRelative(l.next_followup)
                  return (
                    <div
                      className={`lead-card drag-wrap ${dragId === l.id ? 'ghost-source' : ''}`}
                      key={l.id}
                      data-card={l.id}
                    >
                      {drop?.lane === stage && drop.beforeId === l.id && <div className="drop-line" />}
                      <div
                        className="vc-grip"
                        data-drag-handle
                        title="Zum Verschieben ziehen"
                        onPointerDown={(e) => startDrag(e, l.id, stage)}
                      >
                        <span /><span /><span />
                      </div>
                      <div className="lead-name">
                        {l.name}
                        <AssigneeChips ids={l.assignee_ids ?? []} />
                      </div>
                      {(l.city || l.contact_person) && (
                        <div className="lead-sub">
                          {[l.city, l.contact_person].filter(Boolean).join(' · ')}
                        </div>
                      )}
                      {l.source && <span className="chip lead-source">{l.source}</span>}
                      {l.potential_fee != null && (
                        <div className="lead-fee">{euro(l.potential_fee)}/Mon.</div>
                      )}
                      {l.next_followup && (
                        <div className={`lead-followup ${fu.overdue ? 'overdue' : fu.soon ? 'soon' : ''}`}>
                          Follow-up: {fu.text}
                        </div>
                      )}

                      <select
                        className="stage-select"
                        value={l.stage}
                        onChange={(e) => patchLead(l.id, { stage: e.target.value as LeadStage })}
                      >
                        {LEAD_STAGE_ORDER.map((s) => (
                          <option key={s} value={s}>
                            {LEAD_STAGE_LABELS[s]}
                          </option>
                        ))}
                      </select>

                      <div className="lead-actions">
                        <button className="btn btn-sm" onClick={() => setEditing(l)}>
                          Details
                        </button>
                        {l.converted_client_id ? (
                          <Link className="btn btn-sm" to={`/client/${l.converted_client_id}`}>
                            → Kunde
                          </Link>
                        ) : (
                          l.stage === 'won' && (
                            <button className="btn btn-sm btn-primary" onClick={() => convertToClient(l)}>
                              In Kunde
                            </button>
                          )
                        )}
                        <div className="spacer" />
                        <button className="btn btn-sm btn-danger" onClick={() => deleteLead(l.id)} aria-label={`${l.name} löschen`}><Trash2 size={15} /></button>
                      </div>
                    </div>
                  )
                })}
                {drop?.lane === stage && drop.beforeId === null && dragId && <div className="drop-line" />}
              </div>
            </div>
          )
        })}
      </div>
      </>}

      {(creating || editing) && (
        <LeadModal
          lead={editing}
          userId={user?.id ?? null}
          onClose={() => {
            setCreating(false)
            setEditing(null)
          }}
          onSaved={() => {
            setCreating(false)
            setEditing(null)
            load()
            toast('Gespeichert')
          }}
        />
      )}

      {mapsOpen && (
        <GoogleMapsSearchModal
          userId={user?.id ?? null}
          onClose={() => setMapsOpen(false)}
          onImported={(n) => {
            setMapsOpen(false)
            load()
            toast(`${n} Leads importiert`)
          }}
        />
      )}
    </>
  )
}

// ============================ Google Maps -> Leads ============================
interface Place {
  name: string
  address: string | null
  city: string | null
  phone: string | null
  website: string | null
  category: string | null
  rating: number | null
  reviews: number | null
  mapsUrl: string | null
}

const MAPS_CATEGORIES = ['Restaurant', 'Café', 'Imbiss', 'Eisdiele', 'Bar']

function GoogleMapsSearchModal({
  userId,
  onClose,
  onImported,
}: {
  userId: string | null
  onClose: () => void
  onImported: (count: number) => void
}) {
  const [category, setCategory] = useState('Restaurant')
  const [city, setCity] = useState('Münster')
  const [maxResults, setMaxResults] = useState(60)
  const [results, setResults] = useState<Place[] | null>(null)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [existingNames, setExistingNames] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const norm = (s: string) => s.toLowerCase().trim()
    Promise.all([
      supabase.from('leads').select('name').is('deleted_at', null),
      supabase.from('clients').select('name').is('deleted_at', null),
    ]).then(([l, c]) => {
      const names = new Set<string>()
      ;(l.data ?? []).forEach((r: any) => names.add(norm(r.name)))
      ;(c.data ?? []).forEach((r: any) => names.add(norm(r.name)))
      setExistingNames(names)
    })
  }, [])

  function isDuplicate(name: string): boolean {
    return existingNames.has(name.toLowerCase().trim())
  }

  async function runSearch() {
    if (!category.trim()) { setError('Bitte eine Kategorie angeben.'); return }
    setBusy(true)
    setError(null)
    setResults(null)
    try {
      const query = `${category.trim()} in ${city.trim() || 'Münster'}`
      const { data, error } = await supabase.functions.invoke('apify-places-search', { body: { query, maxResults } })
      if (error) throw new Error(await funktionsFehler(error))
      if (data?.error) throw new Error(data.error)
      const places = (data?.places ?? []) as Place[]
      setResults(places)
      setSelected(new Set(places.map((_, i) => i).filter((i) => !isDuplicate(places[i].name))))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  function toggle(i: number) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })
  }

  async function importSelected() {
    if (!results || selected.size === 0) return
    setBusy(true)
    setError(null)
    try {
      const rows = results
        .filter((_, i) => selected.has(i))
        .map((p) => ({
          name: p.name,
          phone: p.phone,
          website: p.website,
          city: p.city || city.trim() || null,
          stage: 'new',
          source: 'Google Maps',
          notes: [p.category, p.address, p.rating != null ? `${p.rating}${p.reviews != null ? ` (${p.reviews} Bewertungen)` : ''}` : null, p.mapsUrl]
            .filter(Boolean)
            .join('\n'),
          created_by: userId,
        }))
      const { error } = await supabase.from('leads').insert(rows)
      if (error) throw error
      onImported(rows.length)
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Modal title="Google Maps durchsuchen" onClose={onClose}>
      <div className="stack">
        {error && <div className="error-box">{error}</div>}

        {!results ? (
          <>
            <div className="info-box" style={{ fontSize: 13 }}>
              Sucht öffentliche Google-Maps-Einträge (Name, Adresse, Telefon, Website, Bewertung) und schlägt sie dir zum Import vor. Kostet ca. 4 $ pro 1.000 Ergebnisse bei Apify.
            </div>
            <div>
              <label>Kategorie</label>
              <div className="cat-chips">
                {MAPS_CATEGORIES.map((c) => (
                  <button type="button" key={c} className={`cat-chip ${category === c ? 'on' : ''}`} onClick={() => setCategory(c)}>
                    {c}
                  </button>
                ))}
              </div>
              <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="oder eigener Begriff, z. B. Bäckerei" style={{ marginTop: 8 }} />
            </div>
            <div className="row" style={{ gap: 12 }}>
              <div style={{ flex: 1 }}>
                <label>Ort</label>
                <input value={city} onChange={(e) => setCity(e.target.value)} />
              </div>
              <div style={{ flex: 1 }}>
                <label>Max. Ergebnisse</label>
                <select value={maxResults} onChange={(e) => setMaxResults(Number(e.target.value))}>
                  {[30, 60, 100, 150].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={onClose}>Abbrechen</button>
              <button type="button" className="btn btn-primary" onClick={runSearch} disabled={busy || !category.trim()}>
                {busy ? 'Suche läuft …' : 'Suchen'}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="muted">{results.length} gefunden{results.length > 0 ? `, ${selected.size} ausgewählt` : ''}. Bereits vorhandene sind abgewählt.</p>
            {results.length === 0 && <div className="col-empty">Nichts gefunden. Anderen Begriff oder Ort versuchen.</div>}
            <div className="ai-idea-list">
              {results.map((p, i) => (
                <label className={`ai-idea ${selected.has(i) ? 'on' : ''}`} key={i}>
                  <input type="checkbox" checked={selected.has(i)} onChange={() => toggle(i)} />
                  <span>
                    <span className="ai-idea-title">
                      {p.name}
                      {isDuplicate(p.name) && <span className="muted"> · bereits vorhanden</span>}
                    </span>
                    <span className="ai-idea-notes">
                      {[p.category, p.address, p.rating != null ? `${p.rating}` : null].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            <div className="modal-actions">
              <button type="button" className="btn btn-ghost" onClick={() => setResults(null)}>← Neue Suche</button>
              <div className="spacer" />
              <button type="button" className="btn btn-primary" onClick={importSelected} disabled={busy || selected.size === 0}>
                {busy ? 'Importiere …' : `${selected.size} Leads importieren`}
              </button>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

function LeadModal({
  lead,
  userId,
  onClose,
  onSaved,
}: {
  lead: Lead | null
  userId: string | null
  onClose: () => void
  onSaved: () => void
}) {
  const [f, setF] = useState({
    name: lead?.name ?? '',
    contact_person: lead?.contact_person ?? '',
    phone: lead?.phone ?? '',
    email: lead?.email ?? '',
    handle_ig: lead?.handle_ig ?? '',
    website: lead?.website ?? '',
    city: lead?.city ?? '',
    stage: lead?.stage ?? ('new' as LeadStage),
    source: lead?.source ?? '',
    quelle_kanal_id: lead?.quelle_kanal_id ?? '',
    potential_fee: lead?.potential_fee != null ? String(lead.potential_fee) : '',
    next_followup: lead?.next_followup ?? '',
    notes: lead?.notes ?? '',
  })
  const [assignees, setAssignees] = useState<string[]>(lead?.assignee_ids ?? [])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: keyof typeof f, v: string) => setF((p) => ({ ...p, [k]: v }))
  // Unsere Personal-Brand-Accounts: ueber welchen kam der Lead?
  const [eigeneKanaele, setEigeneKanaele] = useState<{ id: string; name: string }[]>([])
  useEffect(() => {
    supabase.from('client_channels').select('id, name, sort, clients!inner(client_type, deleted_at)')
      .eq('clients.client_type', 'eigen').is('clients.deleted_at', null).order('sort')
      .then(({ data }) => setEigeneKanaele(((data ?? []) as any[]).map((k) => ({ id: k.id, name: k.name }))))
  }, [])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!f.name.trim()) return
    setBusy(true)
    setError(null)
    const payload = {
      name: f.name.trim(),
      contact_person: f.contact_person.trim() || null,
      phone: f.phone.trim() || null,
      email: f.email.trim() || null,
      handle_ig: f.handle_ig.trim() || null,
      website: f.website.trim() || null,
      city: f.city.trim() || null,
      stage: f.stage,
      source: f.source.trim() || null,
      ...(f.quelle_kanal_id || lead?.quelle_kanal_id ? { quelle_kanal_id: f.quelle_kanal_id || null } : {}),
      potential_fee: f.potential_fee ? Number(f.potential_fee.replace(',', '.')) : null,
      next_followup: f.next_followup || null,
      notes: f.notes.trim() || null,
      // assignee_ids nur mitschicken, wenn Team-Feature aktiv (Skript 5)
      ...(assignees.length ? { assignee_ids: assignees } : {}),
    }
    const res = lead
      ? await supabase.from('leads').update(payload).eq('id', lead.id)
      : await supabase.from('leads').insert({ ...payload, created_by: userId })
    setBusy(false)
    if (res.error) setError(res.error.message)
    else onSaved()
  }

  return (
    <Modal title={lead ? 'Lead bearbeiten' : 'Neuen Lead anlegen'} onClose={onClose}>
      <form className="stack" onSubmit={save}>
        {error && <div className="error-box">{error}</div>}
        <div>
          <label>Restaurant / Name *</label>
          <input value={f.name} onChange={(e) => set('name', e.target.value)} autoFocus required />
        </div>
        <div className="row" style={{ gap: 12 }}>
          <div style={{ flex: 1 }}>
            <label>Ansprechpartner</label>
            <input value={f.contact_person} onChange={(e) => set('contact_person', e.target.value)} />
          </div>
          <div style={{ flex: 1 }}>
            <label>Ort</label>
            <input value={f.city} onChange={(e) => set('city', e.target.value)} />
          </div>
        </div>
        <div className="row" style={{ gap: 12 }}>
          <div style={{ flex: 1 }}>
            <label>Telefon</label>
            <input value={f.phone} onChange={(e) => set('phone', e.target.value)} />
          </div>
          <div style={{ flex: 1 }}>
            <label>E-Mail</label>
            <input type="email" value={f.email} onChange={(e) => set('email', e.target.value)} />
          </div>
        </div>
        <div className="row" style={{ gap: 12 }}>
          <div style={{ flex: 1 }}>
            <label>Instagram</label>
            <input value={f.handle_ig} onChange={(e) => set('handle_ig', e.target.value)} placeholder="restaurant_xy" />
          </div>
          <div style={{ flex: 1 }}>
            <label>Website</label>
            <input value={f.website} onChange={(e) => set('website', e.target.value)} />
          </div>
        </div>
        <div className="row" style={{ gap: 12 }}>
          <div style={{ flex: 1 }}>
            <label>Phase</label>
            <select value={f.stage} onChange={(e) => set('stage', e.target.value)}>
              {LEAD_STAGE_ORDER.map((s) => (
                <option key={s} value={s}>
                  {LEAD_STAGE_LABELS[s]}
                </option>
              ))}
            </select>
          </div>
          <div style={{ flex: 1 }}>
            <label>Potenzial €/Mon.</label>
            <input value={f.potential_fee} onChange={(e) => set('potential_fee', e.target.value)} placeholder="z. B. 500" inputMode="decimal" />
          </div>
        </div>
        <div className="row" style={{ gap: 12 }}>
          <div style={{ flex: 1 }}>
            <label>Nächster Follow-up</label>
            <input type="date" value={f.next_followup} onChange={(e) => set('next_followup', e.target.value)} />
          </div>
          <div style={{ flex: 1 }}>
            <label>Quelle</label>
            <select value={f.source} onChange={(e) => set('source', e.target.value)}>
              <option value="">— unbekannt —</option>
              {['Instagram', 'TikTok', 'Google Maps', 'Empfehlung', 'Kaltakquise', 'Website', 'Netzwerk', 'Sonstige'].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
        </div>
        {eigeneKanaele.length > 0 && (f.source === 'Instagram' || f.source === 'TikTok' || f.quelle_kanal_id) && (
          <div>
            <label>Über welchen Account?</label>
            <select value={f.quelle_kanal_id} onChange={(e) => set('quelle_kanal_id', e.target.value)}>
              <option value="">— weiß nicht —</option>
              {eigeneKanaele.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
            </select>
          </div>
        )}
        <div>
          <label>Zuständig</label>
          <AssigneePicker value={assignees} onChange={setAssignees} />
        </div>
        <div>
          <label>Notizen</label>
          <textarea value={f.notes} onChange={(e) => set('notes', e.target.value)} />
        </div>
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy || !f.name.trim()}>
            {busy ? 'Speichere …' : lead ? 'Speichern' : 'Anlegen'}
          </button>
        </div>
      </form>

      {lead && (
        <div className="section-block" style={{ marginTop: 22 }}>
          <h2 className="section-title">Verlauf</h2>
          <ActivityLog leadId={lead.id} />
        </div>
      )}
    </Modal>
  )
}
