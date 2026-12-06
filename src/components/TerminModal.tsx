// Einen Termin anlegen oder aendern: Arbeitszeit, Spiel, sonstiger Termin.
// ---------------------------------------------------------------------------
// Alles, was den Tag belegt, aber weder Video noch Aufgabe ist. Ohne das
// weiss der eine nie, wann der andere kann.
//
// "Für wen" ist die wichtigste Angabe und steht deshalb weit oben:
// niemand ausgewaehlt heisst "fuer alle" -- der haeufigere Fall, fuer den
// man nichts tun muss.

import { useEffect, useMemo, useRef, useState } from 'react'
import Modal from './Modal'
import { supabase } from '../lib/supabase'
import { useTeam } from '../context/TeamContext'
import type { CalEventRow, EventKind } from '../lib/types'
import { heute } from '../lib/datum'
import { KATEGORIEN, kategorieVon, WT, ausIso, type Kategorie } from '../lib/kalender'
import { leseTermin } from '../lib/terminText'
import { alsMinuten } from '../lib/ueberlappung'


export default function TerminModal({
  termin,
  datum,
  kunde,
  artVorgabe,
  werVorgabe,
  zeitVorgabe,
  kundenListe,
  userId,
  onClose,
  onSaved,
}: {
  termin: CalEventRow | null
  /** Vorbelegtes Datum, wenn man im Kalender auf einen Tag getippt hat. */
  datum?: string
  /** Vorbelegter Kunde, wenn man von einer Kundenseite kommt. */
  kunde?: { id: string; name: string }
  artVorgabe?: EventKind
  /** Vorbelegt "fuer wen" (Tipp in eine Kalenderspalte): [] = Agentur. */
  werVorgabe?: string[]
  /** Vorbelegte Uhrzeit (Tipp in die Zeitleiste), "HH:MM". */
  zeitVorgabe?: string
  /** Kunden schon geladen? Dann nicht noch einmal holen. */
  kundenListe?: { id: string; name: string }[]
  userId: string | null
  onClose: () => void
  onSaved: () => void
}) {
  const { members } = useTeam()
  const [kunden, setKunden] = useState<{ id: string; name: string }[]>(kundenListe ?? [])
  const [clientId, setClientId] = useState<string>(termin?.client_id ?? kunde?.id ?? '')
  const [title, setTitle] = useState(termin?.title ?? '')
  // Drehtage bleiben Drehtage (kind 'dreh', Kategorie "Dreh") -- die Seite Produktion haengt daran.
  const [kind, setKind] = useState<EventKind>(termin?.kind ?? artVorgabe ?? 'termin')
  const [von, setVon] = useState(termin?.starts_on ?? datum ?? heute())
  const [bis, setBis] = useState(termin?.ends_on ?? '')
  const [startZeit, setStartZeit] = useState(termin?.starts_at?.slice(0, 5) ?? zeitVorgabe ?? '')
  const [endZeit, setEndZeit] = useState(termin?.ends_at?.slice(0, 5) ?? (zeitVorgabe ? `${String(Number(zeitVorgabe.slice(0, 2)) + 1).padStart(2, '0')}${zeitVorgabe.slice(2)}` : ''))
  const [wer, setWer] = useState<string[]>(termin?.member_ids ?? werVorgabe ?? [])
  const [notes, setNotes] = useState(termin?.notes ?? '')
  const [kategorie, setKategorie] = useState<Kategorie>(() => kategorieVon({ kategorie: termin?.kategorie, kind: termin?.kind ?? artVorgabe, client_id: termin?.client_id ?? kunde?.id }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Neuer Termin: Tag, Uhrzeit, Dauer und Kunde aus dem Text lesen ("Mi 14 Uhr Abstimmung Hajo").
  // Was man von Hand einstellt, gewinnt immer -- der Text fasst das Feld dann nicht mehr an.
  const hand = useRef({ tag: false, zeit: false, kunde: false, kategorie: false })
  const basis = useRef({ von, startZeit, endZeit, clientId, kategorie, kind })
  const lesung = useMemo(() => leseTermin(title, { heute: heute(), kunden }), [title, kunden])
  const liest = !termin
  useEffect(() => {
    if (!liest) return
    const b = basis.current
    if (!hand.current.tag) setVon(lesung.datum ?? b.von)
    if (!hand.current.zeit) { setStartZeit(lesung.start ?? b.startZeit); setEndZeit(lesung.start ? lesung.ende ?? '' : b.endZeit) }
    if (!hand.current.kunde) setClientId(lesung.clientId ?? b.clientId)
    if (!hand.current.kategorie) {
      const kunde = hand.current.kunde ? clientId : lesung.clientId ?? b.clientId
      if (lesung.dreh) { setKategorie('dreh'); setKind('dreh') }
      else if (kunde && b.kategorie === 'termin') { setKategorie('kunde'); setKind('termin') }
      else { setKategorie(b.kategorie); setKind(b.kind) }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesung, liest])
  const erkannt = liest ? [
    lesung.datum && `${WT[(ausIso(lesung.datum).getDay() + 6) % 7]} ${ausIso(lesung.datum).getDate()}.${ausIso(lesung.datum).getMonth() + 1}.`,
    lesung.start && `${lesung.start}–${lesung.ende}`,
    lesung.kundeName && `Kunde ${lesung.kundeName}`,
    lesung.dreh && 'Drehtag',
  ].filter(Boolean) as string[] : []
  const titelFertig = liest ? lesung.titel : title.trim()

  // Warnen, bevor gespeichert wird: liegt zur selben Zeit schon etwas bei derselben Person (oder der Agentur)?
  const [gleichzeitig, setGleichzeitig] = useState<{ id: string; title: string; starts_at: string; ends_at: string | null }[]>([])
  const werKey = wer.join(',')
  useEffect(() => {
    const a = alsMinuten(startZeit)
    if (a == null || !von || (bis && bis !== von)) { setGleichzeitig([]); return }
    const z = Math.max(alsMinuten(endZeit) ?? a + 60, a + 1)
    let ab = false
    const t = window.setTimeout(async () => {
      const { data } = await supabase.from('events').select('id, title, starts_at, ends_at, member_ids, ends_on')
        .is('deleted_at', null).eq('starts_on', von).not('starts_at', 'is', null)
      if (ab) return
      const team = members.map((m) => m.id)
      const eigen = (ids: string[] | null) => { const x = (ids ?? []).filter((i) => team.includes(i)); return x.length === 1 ? x[0] : null }
      const ich = eigen(wer)
      setGleichzeitig(((data ?? []) as { id: string; title: string; starts_at: string; ends_at: string | null; member_ids: string[] | null }[]).filter((e) => {
        if (e.id === termin?.id) return false
        const ea = alsMinuten(e.starts_at)!, ez = Math.max(alsMinuten(e.ends_at) ?? ea + 60, ea + 1)
        if (ea >= z || a >= ez) return false
        const er = eigen(e.member_ids)
        return !ich || !er || ich === er
      }))
    }, 350)
    return () => { ab = true; window.clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [von, bis, startZeit, endZeit, werKey, members.length])

  useEffect(() => {
    if (kundenListe) return
    supabase.from('clients').select('id, name').is('deleted_at', null).order('name')
      .then(({ data }) => setKunden((data ?? []) as { id: string; name: string }[]))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function speichern(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim() || !von) return
    setBusy(true)
    setError(null)
    const daten = {
      title: titelFertig || title.trim(),
      kind,
      starts_on: von,
      ends_on: bis && bis !== von ? bis : null,
      starts_at: startZeit || null,
      ends_at: endZeit || null,
      member_ids: wer,
      notes: notes.trim() || null,
      client_id: clientId || null,
      kategorie,
    }
    const { error: e1 } = termin
      ? await supabase.from('events').update(daten).eq('id', termin.id)
      : await supabase.from('events').insert({ ...daten, created_by: userId })
    setBusy(false)
    if (e1) {
      setError(/client_id|planned_videos/i.test(e1.message)
        ? 'Dafür fehlt noch das Skript 0034 in der Datenbank.'
        : /does not exist|schema cache/i.test(e1.message)
          ? 'Dafür fehlt noch das Skript 0032 in der Datenbank.'
          : e1.message)
      return
    }
    onSaved()
  }

  async function loeschen() {
    if (!termin) return
    if (!confirm(`„${termin.title}" löschen?`)) return
    await supabase.from('events').update({ deleted_at: new Date().toISOString() }).eq('id', termin.id)
    onSaved()
  }

  return (
    <Modal title={termin ? 'Termin bearbeiten' : 'Neuer Termin'} onClose={onClose}>
      <form className="stack" onSubmit={speichern}>
        {error && <div className="error-box">{error}</div>}

        <div>
          <label>Kategorie</label>
          <div className="wer-wahl">
            {KATEGORIEN.map((k) => (
              <button
                type="button"
                key={k.key}
                className={`wer-btn ${kategorie === k.key ? 'on' : ''}`}
                style={kategorie === k.key ? { background: k.farbe, borderColor: k.farbe, color: '#fff' } : { borderColor: k.farbe, color: k.farbe }}
                onClick={() => { hand.current.kategorie = true; setKategorie(k.key); setKind(k.key === 'dreh' ? 'dreh' : k.key === 'sport' ? 'spiel' : k.key === 'arbeit' ? 'arbeit' : 'termin') }}
              >
                {k.name}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="tmtitle">Was? *</label>
          <input
            id="tmtitle"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={kind === 'arbeit' ? 'z. B. Spätschicht' : kind === 'spiel' ? 'z. B. Auswärtsspiel' : 'z. B. Mi 14 Uhr Abstimmung Hajo'}
            autoFocus
            required
          />
          {liest && erkannt.length > 0 && (
            <p className="tm-erkannt" aria-live="polite">
              <span>Erkannt:</span> {erkannt.map((x) => <b key={x}>{x}</b>)}
              {titelFertig !== title.trim() && <em>Titel: „{titelFertig}“</em>}
            </p>
          )}
          {liest && erkannt.length === 0 && !title && <p className="muted" style={{ fontSize: 12, marginTop: 5 }}>Tipp: Tag, Uhrzeit und Kunde einfach mitschreiben – „Mi 14 Uhr Abstimmung Hajo“.</p>}
        </div>

        <div>
          <label htmlFor="tmkunde">Kunde <span className="muted">(optional)</span></label>
          <select id="tmkunde" value={clientId} onChange={(e) => { hand.current.kunde = true; setClientId(e.target.value) }}>
            <option value="">— kein Kunde, interner Termin —</option>
            {kunden.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}
          </select>
        </div>

        {/* Für wen steht weit oben: das ist die Angabe, die entscheidet, wer
            es im Handy-Kalender sieht. */}
        <div>
          <label>Wessen Termin?</label>
          <div className="wer-wahl">
            {members.map((m) => {
              const an = wer.length === 1 && wer[0] === m.id
              return (
                <button
                  type="button"
                  key={m.id}
                  className={`wer-btn ${an ? 'on' : ''}`}
                  style={an ? { background: m.color, borderColor: m.color, color: '#fff' } : undefined}
                  onClick={() => setWer([m.id])}
                >
                  {(m.name ?? '').split(' ')[0]}
                </button>
              )
            })}
            <button
              type="button"
              className={`wer-btn ${wer.length !== 1 ? 'on' : ''}`}
              style={wer.length !== 1 ? { background: '#ff6a1f', borderColor: '#ff6a1f', color: '#fff' } : undefined}
              onClick={() => setWer([])}
            >
              Agentur
            </button>
          </div>
          <p className="muted" style={{ fontSize: 12, marginTop: 5 }}>
            {wer.length === 1
              ? `Privat / eigener Termin von ${members.find((m) => m.id === wer[0])?.name?.split(' ')[0] ?? '—'} — die Person ist da nicht frei.`
              : 'Agentur-Termin — betrifft euch beide.'}
          </p>
        </div>

        <div className="row" style={{ gap: 12 }}>
          <div style={{ flex: 1 }}>
            <label htmlFor="tmvon">Von *</label>
            <input id="tmvon" type="date" value={von} onChange={(e) => { hand.current.tag = true; setVon(e.target.value) }} required />
          </div>
          <div style={{ flex: 1 }}>
            <label htmlFor="tmbis">Bis <span className="muted">(optional)</span></label>
            <input id="tmbis" type="date" value={bis} min={von} onChange={(e) => setBis(e.target.value)} />
          </div>
        </div>

        <div className="row" style={{ gap: 12 }}>
          <div style={{ flex: 1 }}>
            <label htmlFor="tmvz">Ab</label>
            <input id="tmvz" type="time" value={startZeit} onChange={(e) => { hand.current.zeit = true; setStartZeit(e.target.value) }} />
          </div>
          <div style={{ flex: 1 }}>
            <label htmlFor="tmbz">Bis</label>
            <input id="tmbz" type="time" value={endZeit} onChange={(e) => { hand.current.zeit = true; setEndZeit(e.target.value) }} />
          </div>
        </div>
        <p className="muted" style={{ fontSize: 12, marginTop: -6 }}>
          Beide Zeiten leer = ganztägig.
        </p>
        {gleichzeitig.length > 0 && (
          <div className="tm-doppelt" role="alert">
            <strong>Achtung, da ist schon etwas:</strong>
            {gleichzeitig.slice(0, 3).map((e) => <span key={e.id}>„{e.title}“ {e.starts_at.slice(0, 5)}{e.ends_at ? `–${e.ends_at.slice(0, 5)}` : ''}</span>)}
            <small>Du kannst trotzdem speichern – im Kalender stehen beide nebeneinander.</small>
          </div>
        )}

        <div>
          <label htmlFor="tmnotes">Notiz <span className="muted">(optional)</span></label>
          <input id="tmnotes" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </div>

        <div className="modal-actions">
          {termin && (
            <button type="button" className="btn btn-sm btn-danger" onClick={loeschen}>Löschen</button>
          )}
          <div className="spacer" />
          <button type="button" className="btn btn-ghost" onClick={onClose}>Abbrechen</button>
          <button type="submit" className="btn btn-primary" disabled={busy || !title.trim()}>
            {busy ? 'Speichere …' : 'Speichern'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
