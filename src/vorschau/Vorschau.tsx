// Nur beim Entwickeln (npm run dev): /vorschau/tv und /vorschau/produktion
// zeigen die Seiten mit erfundenen Beispieldaten -- zum Pruefen des Aussehens
// ohne Login. Kommt nicht in den Build (App.tsx laedt es nur bei DEV).
import { useParams } from 'react-router-dom'
import { seitenDemo } from './seitenDemo'
import Fernseher, { type TvDemo } from '../pages/Fernseher'
import Produktion from '../pages/Produktion'
import SchnittRaum from '../pages/SchnittRaum'
import SchnittListe, { type V as SchnittV } from '../pages/SchnittListe'
import Overview from '../pages/Overview'
import { nurDu, type NVideo } from '../lib/nurDu'
import KundenPortal from '../pages/KundenPortal'
import { portalDemo } from './portalDemo'
import '../styles/start.css'
import { baueSchnittDemo } from './schnittDemo'
import TerminModal from '../components/TerminModal'
import Tagesplan from '../components/Tagesplan'
import Wochenplan from '../components/Wochenplan'
import '../styles/kalender.css'
import { bauePipeline, type PVideo, type PTermin } from '../lib/pipeline'
import { baueWoche, baueVertrieb } from '../lib/leitstand'
import { umsatzStand } from '../lib/spiel'
import { heute, datumPlus } from '../lib/datum'
import type { CalEventRow } from '../lib/types'

const tag = heute()
const K = [
  { id: 'k1', name: 'Fahrschule Beispiel', farbe: '#ff6a1f', soll: 15, fee: 1500 },
  { id: 'k2', name: 'Studio Muster', farbe: '#8e8e93', soll: 10, fee: 1200 },
  { id: 'k3', name: 'Eiscafé Probe', farbe: '#ff2d92', soll: 8, fee: 900 },
  { id: 'k4', name: 'Imbiss Test', farbe: '#34c759', soll: 6, fee: 800 },
  { id: 'k5', name: 'Praxis Demo', farbe: '#0a84ff', soll: 4, fee: 600 },
]
const kunde = (k: typeof K[number]) => ({ name: k.name, logo_url: null, brand_color: k.farbe, client_type: 'zahlend', monthly_quota: k.soll, active: true })
let n = 0
const video = (k: typeof K[number], x: Partial<PVideo>): PVideo => ({ id: `v${++n}`, title: x.title ?? `Video ${n}`, client_id: k.id, status: 'todo', scheduled_date: null, clients: kunde(k), ...x })
const SKRIPT = 'Hook: Wusstest du, dass … Mittelteil, Auflösung, Schluss mit Aufruf.'
const videos: PVideo[] = []
K.forEach((k, i) => {
  for (let j = 0; j < 2 + (i % 3); j++) videos.push(video(k, { title: `Idee ${j + 1}`, scheduled_date: datumPlus(tag, 9 + j * 2) }))
  for (let j = 0; j < 1 + (i % 2); j++) videos.push(video(k, { title: `Skript steht ${j + 1}`, script: SKRIPT, shoot_event_id: i === 0 ? 'e1' : null }))
  for (let j = 0; j < i % 3; j++) videos.push(video(k, { title: `Gedreht ${j + 1}`, prep_shot: true, script: SKRIPT }))
  if (i < 2) videos.push(video(k, { title: 'Im Schnitt', produktion_stufe: 'roh', prep_shot: true }))
  for (let j = 0; j < (i === 0 ? 9 : 3 - (i % 2)); j++) videos.push(video(k, { title: `Vorschau ${j + 1}`, produktion_stufe: 'pruefung', scheduled_date: datumPlus(tag, j - 1) }))
  for (let j = 0; j < 2; j++) videos.push(video(k, { title: `Fertig ${j + 1}`, produktion_stufe: 'fertig', status: 'ready', scheduled_date: datumPlus(tag, 3 + j) }))
  for (let j = 0; j < 1 + (i % 2); j++) videos.push(video(k, { title: `Eingeplant ${j + 1}`, status: 'planned', scheduled_date: datumPlus(tag, 1 + j + i) }))
  for (let j = 0; j < 1 + i; j++) videos.push(video(k, { title: `Gepostet ${j + 1}`, status: 'posted', posted_at: `${tag.slice(0, 7)}-0${1 + j}T10:00:00Z`, scheduled_date: `${tag.slice(0, 7)}-0${1 + j}` }))
})
const ev = (id: string, k: typeof K[number] | null, plus: number, zeit: string | null, title: string, kind = 'termin', planned: number | null = null): PTermin & CalEventRow => ({
  id, title, kind: kind as CalEventRow['kind'], kategorie: kind === 'dreh' ? 'dreh' : k ? 'kunde' : 'termin', client_id: k?.id ?? null, planned_videos: planned,
  starts_on: datumPlus(tag, plus), ends_on: null, starts_at: zeit, ends_at: zeit ? `${String(Number(zeit.slice(0, 2)) + 2).padStart(2, '0')}:00` : null,
  member_ids: [], notes: null, deleted_at: null, created_by: null, created_at: '',
  clients: k ? { name: k.name, brand_color: k.farbe, logo_url: null } : null,
} as PTermin & CalEventRow)
const termine = [
  ev('e0', null, 0, '10:00', 'Wochenplanung'), ev('e9', K[3], 0, '15:00', 'Abstimmung'),
  ev('e1', K[0], 2, '12:30', 'Drehtag Fahrschule', 'dreh', 6), ev('e2', K[2], 4, '14:00', 'Drehtag Eiscafé', 'dreh', 4),
  ev('e3', K[1], 1, '18:00', 'Abstimmung Januar'), ev('e4', K[4], 5, '15:00', 'Drehtag Praxis', 'dreh', 3), ev('e5', null, 3, '09:00', 'Steuerberater'),
]
const pipeline = bauePipeline({ videos, termine, tag, auftraege: [{ video_id: 'v3', status: 'laeuft' }] })
const posts = videos.filter((v) => v.scheduled_date && v.status !== 'posted').map((v) => ({ id: v.id, title: v.title, scheduled_date: v.scheduled_date!, scheduled_time: '18:00', status: v.status, clients: { name: v.clients!.name, logo_url: null } }))
const kunden = K.map((k) => ({ id: k.id, name: k.name, client_type: 'zahlend', monthly_fee: k.fee, monthly_quota: k.soll, active: true, pausiert_seit: null, logo_url: null, brand_color: k.farbe }))
const plaene = K.map((k, i) => ({ client_id: k.id, month_key: tag.slice(0, 7), zahlstatus: i < 2 ? 'bezahlt' : 'offen', betrag: k.fee, quota: k.soll }))
const leads = ['Bäckerei A', 'Friseur B', 'Autohaus C', 'Café D', 'Studio E', 'Praxis F', 'Hotel G', 'Imbiss H', 'Optiker I'].map((name, i) => ({
  id: `l${i}`, name, stage: (['new', 'new', 'new', 'new', 'contacted', 'talking', 'talking', 'offer', 'won'] as const)[i], potential_fee: 900 + i * 100, next_followup: i % 2 ? datumPlus(tag, i - 3) : null,
}))
const demo: TvDemo = {
  leitstand: {
    pipeline, stand: new Date().toISOString(),
    woche: baueWoche(tag, termine, posts),
    vertrieb: baueVertrieb(tag, leads, [{ id: 'g1', beginnt_am: `${datumPlus(tag, 1)}T09:30:00Z`, firma: 'Bäckerei A', name: 'Test' }]),
    umsatz: umsatzStand(kunden, plaene, tag),
  },
  termine: termine.filter((t) => t.starts_on === tag),
  posts: posts.filter((p) => p.scheduled_date <= tag).map((p) => ({ id: p.id, title: p.title, scheduled_date: p.scheduled_date, scheduled_time: p.scheduled_time, kunde: p.clients.name, logo: null })),
  aufgaben: [{ id: 'a1', title: 'Rechnung Dezember stellen', due_date: tag, due_time: null, kunde: 'Studio Muster' }, { id: 'a2', title: 'Angebot nachfassen', due_date: datumPlus(tag, -1), due_time: null, kunde: null }],
  erledigt: [{ key: 'x1', text: 'Gepostet: Vorfahrt am Kreisel', unter: 'Fahrschule Beispiel', wann: '09:12' }],
}

const schnittDemo = baueSchnittDemo()
const vorMin = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
const schnittListe = {
  videos: videos.filter((v) => v.status !== 'posted').map((v, i) => ({
    id: v.id, title: v.title, client_id: v.client_id, status: v.status, produktion_stufe: v.produktion_stufe ?? null, scheduled_date: v.scheduled_date, prep_shot: v.prep_shot ?? null,
    dropbox_pfad: null, schnitt_in_arbeit: null, vorschau_version: v.produktion_stufe === 'pruefung' ? 1 : null, vorschau_pfad: null, vorschau_datei: null, vorschau_am: null,
    updated_at: vorMin(v.produktion_stufe ? 60 + i * 97 : 5), clients: { name: v.clients!.name, logo_url: null, active: true, pausiert_seit: null, deleted_at: null },
  })) as SchnittV[],
  aktiv: new Map([[videos.filter((v) => v.produktion_stufe === 'pruefung')[7].id, vorMin(2)]]),
}

// Startseite: erfundene Lage, die jede Kartenart einmal zeigt
const nv = (id: string, k: number, x: Partial<NVideo>): NVideo => ({ id, client_id: K[k].id, title: id, status: 'todo', produktion_stufe: null, scheduled_date: null, scheduled_time: null, ...x })
const heuteDemo = {
  nurDu: nurDu({
    tag, minuten: 9 * 60, jetzt: Date.now(),
    kunden: K.map((k, i) => ({ id: k.id, name: k.name, logo_url: null, client_type: 'zahlend', ziel: k.soll, gepostet: 3 + i, pausiert: false, metricool: i !== 1, naechster_dreh: null })),
    videos: [
      ...[1, 2, 3].map((j) => nv(`Vorschau ${j}`, 0, { produktion_stufe: 'pruefung', vorschau_am: `${datumPlus(tag, -15 + j)}T10:00:00Z` })),
      nv('Rundgang', 1, { status: 'ready', produktion_stufe: 'fertig' }), nv('Challenge', 1, { status: 'ready', produktion_stufe: 'fertig' }),
      nv('Eis im Winter', 2, { status: 'planned', scheduled_date: tag }), nv('Kaffee', 2, { status: 'planned', scheduled_date: datumPlus(tag, 12) }),
      nv('Dönerteller', 3, { status: 'planned', scheduled_date: datumPlus(tag, -2) }), nv('Lahmacun aus dem Steinofen', 3, { status: 'planned', scheduled_date: datumPlus(tag, -3) }), nv('Falafel', 3, { produktion_stufe: 'fertig', status: 'planned', scheduled_date: datumPlus(tag, 9) }),
    ],
    uploads: [{ client_id: 'k3', video_id: 'Eis im Winter', datum: tag, uhrzeit: '16:00:00', status: 'geplant' }, { client_id: 'k3', video_id: 'Kaffee', datum: datumPlus(tag, 12), uhrzeit: null, status: 'geplant' }, { client_id: 'k4', video_id: 'Falafel', datum: datumPlus(tag, 9), uhrzeit: null, status: 'geplant' }],
    auftraege: [{ id: 'x', video_id: 'Falafel', client_id: 'k4', art: 'final', status: 'uebergeben', chat_status: 'fehler', created_at: `${datumPlus(tag, -5)}T10:00:00Z` }],
    rechnungen: [{ id: 'r1', name: 'Studio Muster', betrag: 1200, due_date: datumPlus(tag, -4) }],
    leads: leads.map((l) => ({ ...l })),
    jobs: [{ job: 'metricool-sync', last_ok: new Date().toISOString(), last_error: null }, { job: 'refresh-stats', last_ok: new Date().toISOString(), last_error: 'Apify 403: Monthly usage hard limit exceeded' }],
  }),
  termine: termine as CalEventRow[], personen: ['f', 'l'],
  spuren: [{ key: 'f', name: 'Fassie', farbe: '#1d1d1f' }, { key: 'l', name: 'Lion', farbe: '#1d1d1f' }, { key: 'agentur', name: 'Agentur', farbe: '#1d1d1f' }],
}

export default function Vorschau() {
  const { was } = useParams()
  const seite = seitenDemo(was ?? '')
  if (seite) return <div className="n-inhalt" style={{ padding: 16, margin: 0, maxWidth: 'none', background: 'var(--bg)', minHeight: '100vh' }}><div className="page" style={{ margin: '0 auto' }}>{seite}</div></div>
  if (was === 'heute') return <div className="n-inhalt" style={{ padding: 16, margin: 0, maxWidth: 'none', background: 'var(--bg)', minHeight: '100vh' }}><div className="page" style={{ margin: '0 auto' }}><Overview demo={heuteDemo} /></div></div>
  if (was === 'schnitt') return <div style={{ padding: 12, background: 'var(--bg)', minHeight: '100vh' }}><SchnittRaum daten={schnittDemo} demoId="demo" /></div>
  if (was === 'schnittliste') return <div style={{ padding: 12, background: 'var(--bg)', minHeight: '100vh' }}><SchnittListe demo={schnittListe} /></div>
  if (was === 'portal') return <KundenPortal zugang={portalDemo} />
  if (was === 'tv') return <Fernseher demo={demo} />
  if (was === 'kalender') {
    // naechster Montag als gewaehlter Tag -- so sieht man eine kommende Woche mit "beide frei"
    const mo = datumPlus(tag, ((8 - new Date(`${tag}T12:00:00`).getDay()) % 7) || 7)
    const e = (id: string, title: string, a: string, z: string, wer: string[]) => ({ id, title, kind: 'termin', kategorie: 'termin', client_id: null, starts_on: mo, ends_on: null, starts_at: a, ends_at: z, member_ids: wer, notes: null }) as unknown as CalEventRow
    const liste = [e('1', 'Zahnarzt', '09:00', '10:00', ['f']), e('2', 'Bank', '09:30', '10:30', ['f']), e('3', 'Uni', '09:00', '11:00', ['l']),
      e('4', 'Kundengespräch', '14:00', '15:30', []), e('5', 'Friseur', '15:00', '16:00', ['f']), e('6', 'Abendessen mit Kunde', '21:00', '22:30', [])]
    const mehr = [...liste, { ...e('7', 'Dreh Fahrschule', '10:00', '13:00', []), starts_on: datumPlus(mo, 2) }, { ...e('8', 'Sport', '18:00', '19:30', ['l']), starts_on: datumPlus(mo, 1) }, { ...e('9', 'Steuerberater', '11:00', '12:00', ['f']), starts_on: datumPlus(mo, 3) }] as CalEventRow[]
    return <div className="kal" style={{ padding: 16, background: 'var(--bg)', minHeight: '100vh' }}><Wochenplan tag={mo} heute={tag} termine={mehr} personen={['f', 'l']} spuren={[{ key: 'f', name: 'Fassie', farbe: '#ff6a1f' }, { key: 'l', name: 'Lion', farbe: '#0a84ff' }]} sichtbar={['f', 'l', 'agentur']} onTag={() => {}} /><Tagesplan tag={mo} heute={tag} termine={liste} personen={['f', 'l']} spuren={[{ key: 'f', name: 'Fassie', farbe: '#ff6a1f' }, { key: 'l', name: 'Lion', farbe: '#0a84ff' }]} sichtbar={['f', 'l', 'agentur']} onTermin={() => {}} onNeu={() => {}} /></div>
  }
  if (was === 'termin') return <TerminModal termin={null} kundenListe={K} userId={null} onClose={() => {}} onSaved={() => {}} />
  return <div style={{ padding: 24, background: 'var(--bg)', minHeight: '100vh' }}><Produktion demo={pipeline} /></div>
}
