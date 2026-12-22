// Beispieldaten fuer /vorschau/leads, aufgaben, plan, rechnungen, drehplan,
// automatik, erkenntnisse, kunde und anleitung (nur beim Entwickeln).
import type { ReactNode } from 'react'
import Leads from '../pages/Leads'
import Tasks from '../pages/Tasks'
import Posting from '../pages/Posting'
import Invoices from '../pages/Invoices'
import Automatik from '../pages/Automatik'
import Anleitung from '../pages/Anleitung'
import DrehPlaner from '../components/DrehPlaner'
import Erkenntnisse from '../components/Erkenntnisse'
import KundeJetzt from '../components/KundeJetzt'
import { ablaeufe } from '../lib/automatik'
import { erkenntnisse, type EVideo } from '../lib/erkenntnisse'
import { pilot, type PilotKunde } from '../lib/pilot'
import { heute, datumPlus } from '../lib/datum'

const tag = heute()
const t = (d: number) => datumPlus(tag, d)
const iso = (d: number, uhr = '10:00') => `${t(d)}T${uhr}:00Z`
const K = ['Fahrschule Beispiel', 'Studio Muster', 'Eiscafé Probe', 'Imbiss Test'].map((name, i) => ({ id: `k${i + 1}`, name }))
/* eslint-disable @typescript-eslint/no-explicit-any */

const maps = (art: string, note: string) => `${art}\nBeispielstraße ${note.length}, 48143 Münster\n${note}\nhttps://maps.google.com/?cid=1`
const lead = (i: number, name: string, stage: string, x: object = {}) => ({ id: `l${i}`, name, stage, phone: '0251 000000', email: null, contact_person: null, notes: maps('Restaurant', '4,6 (312 Bewertungen)'), potential_fee: null, next_followup: null, created_at: iso(-3), updated_at: iso(-3), deleted_at: null, ...x })
const leads = [lead(1, 'Bäckerei Anders', 'talking', { next_followup: t(-1), potential_fee: 900 }), lead(2, 'Friseur Beispiel', 'contacted', { next_followup: tag }),
  ...['Pizzeria Uno', 'Burger Zwei', 'Café Drei', 'Sushi Vier', 'Grill Fünf'].map((n, i) => lead(3 + i, n, 'new')), lead(9, 'Hotel Sonne', 'offer', { next_followup: t(4), potential_fee: 1500 }), lead(10, 'Studio Gewonnen', 'won')]
const task = (i: number, title: string, due: string | null, alt = -2) => ({ id: `t${i}`, title, notes: null, done: false, done_at: null, due_date: due, due_time: null, priority: 0, client_id: i % 2 ? 'k1' : null, assignee_ids: [], created_at: iso(alt), updated_at: iso(alt), clients: i % 2 ? { name: K[0].name } : null })

const kk = K.map((k, i) => ({ ...k, client_type: 'zahlend', brand_color: ['#3d7a80', '#8e8e93', '#ff2d92', '#34c759'][i], metricool_brand_id: i === 1 ? null : `m${i}`, logo_url: null }))
const pv = (i: number, k: number, d: number | null, status: string, title: string) => ({ id: `p${i}`, title, client_id: K[k].id, status, scheduled_date: d == null ? null : t(d), scheduled_time: '16:00', prep_scheduled: k === 1, caption: null, posted_at: status === 'posted' ? iso(d ?? 0) : null, produktion_stufe: null, tiktok_url: null, instagram_url: null, clients: { name: K[k].name, logo_url: null } })
const pvs = [pv(1, 0, -3, 'posted', 'Kreisverkehr'), pv(2, 2, -1, 'planned', 'Waffeln'), pv(3, 0, 0, 'planned', 'Rechts vor links'), pv(4, 2, 1, 'planned', 'Winterbecher'), pv(5, 1, 2, 'planned', 'Rundgang'), pv(6, 3, 3, 'planned', 'Lahmacun'), pv(7, 0, 5, 'planned', 'Prüfung')]
const plan = { videos: pvs, ohneTag: [pv(20, 2, null, 'ready', 'Crêpe'), pv(21, 2, null, 'ready', 'Eis im Winter'), pv(22, 1, null, 'ready', 'Challenge')],
  uploads: [3, 4, 7].map((i) => ({ metricool_id: `x${i}`, client_id: pvs[i - 1].client_id, video_id: `p${i}`, datum: pvs[i - 1].scheduled_date, uhrzeit: '16:00:00', status: 'geplant', titel: pvs[i - 1].title })), kunden: kk, stand: iso(0, '06:00') }

const re = (i: number, k: number, netto: number, s: string, faellig: number, x: object = {}) => ({ id: `r${i}`, client_id: K[k].id, number: `RE00${10 + i}`, name: K[k].name, amount: netto, gross: Math.round(netto * 1.19), open_amount: s === 'paid' ? 0 : Math.round(netto * 1.19), status: s === 'paid' ? 'paid' : 'sent', lexware_status: s, issued_on: t(faellig - 14), due_date: t(faellig), paid_on: s === 'paid' ? t(faellig) : null, service_period: null, ...x })
const rechnungen = { rechnungen: [re(1, 0, 1500, 'overdue', -9), re(2, 1, 1200, 'open', 5), re(3, 2, 900, 'paid', -20), re(4, 3, 800, 'draft', 12)],
  kunden: K.map((k, i) => ({ ...k, client_type: 'zahlend', active: true, pausiert_seit: null, monthly_fee: 800 + i * 100, contract_end: null })),
  plaene: K.map((k) => ({ client_id: k.id, month_key: datumPlus(`${tag.slice(0, 7)}-01`, -1).slice(0, 7), betrag: 900, status: 'fest', zahlstatus: 'offen', dabei: true })) }

const pk = (i: number, x: Partial<PilotKunde>): PilotKunde => ({ client_id: K[i].id, name: K[i].name, logo_url: null, client_type: 'zahlend', zustaendig_id: null, pausiert_seit: null, contract_end: null, heute: tag, monat: tag.slice(0, 7), ziel: 12, ziel_naechster: 12, gepostet: 8, offen_monat: 0, gepostet_7t: 2, eingeplant: 3, fertig_ohne_termin: 0, im_ofen: 1, zettel: 0, raus: 0, belegt: 2, teig: 4, ideen: 6, links_fehlen: 0, zahlen_alt: 0, zuletzt_gepostet: null, naechster_drehtag: null, drehtag_videos: 0, vormonat_status: null, vormonat_zahlstatus: null, vormonat_quota: null, ...x })
const automatik = {
  ablaeufe: ablaeufe({ jetzt: Date.now(), eingeplant: 14, auftraege: [{ status: 'fehler', chat_status: null, created_at: iso(-4) }], status: [
    { job: 'metricool-sync', last_ok: new Date(Date.now() - 3600_000).toISOString(), last_error: null, detail: null }, { job: 'posts-abgleich', last_ok: iso(0, '02:02'), last_error: 'Apify 403 Monthly usage hard limit exceeded', detail: null },
    { job: 'fetch-post-links', last_ok: iso(-6), last_error: null, detail: null }, { job: 'refresh-stats', last_ok: iso(0, '05:30'), last_error: null, detail: '0 aktualisiert von 36 fälligen' },
    { job: 'refresh-account-stats', last_ok: iso(-2), last_error: null, detail: null }, { job: 'lexware-sync', last_ok: new Date(Date.now() - 1800_000).toISOString(), last_error: null, detail: null }] }),
  pilot: pilot({ kunden: [pk(0, { gepostet: 3, belegt: 0, eingeplant: 0 }), pk(1, { fertig_ohne_termin: 2 }), pk(2, { gepostet: 12, eingeplant: 9 }), pk(3, { raus: 2 })], erfolge: [{ client_id: 'k3', video_id: 'v', title: 'Waffeln', faktor: 2.6 }] }),
}

const titel = ['Vorfahrt erklärt', 'Kreisel erklärt', 'Schild erklärt', 'Black Week', 'Angebot der Woche', 'Black Friday', 'Reality in der Prüfung']
const ev = titel.map((title, i) => ({ id: `e${i}`, client_id: 'k1', title, caption_live: null })) as unknown as EVideo[]
const idx = new Map([1.8, 2.6, 1.5, 0.3, 0.5, 0.4, 4.1].map((w, i) => [`e${i}`, w]))
const lern = [{ kunde: { ...K[0], logo_url: null }, e: erkenntnisse('k1', ev, idx) }, { kunde: { ...K[1], logo_url: null }, e: erkenntnisse('k2', ev.map((v) => ({ ...v, client_id: 'k2' })), new Map([...idx].map(([a, b]) => [a, 1 / b]))) }]
const schritt = (x: object) => ({ key: 'a', art: 'pruefen', prio: 90, kunde: { id: 'k1', name: K[0].name, logo: null }, titel: '3 Videos ansehen', satz: 'Nichts eingeplant · wartet seit 4 Tagen', aktion: 'Ansehen', ziel: '/schnitt/x', anzahl: 3, videoIds: [], videos: [], ...x })

export function seitenDemo(was: string): ReactNode {
  switch (was) {
    case 'leads': return <Leads demo={{ leads, kontakte: [] } as any} />
    case 'aufgaben': return <Tasks demo={{ tasks: [task(1, 'Angebot an Studio schicken', tag), task(2, 'Speicherkarte bestellen', t(-1)), task(3, 'Drehgenehmigung klären', t(3)), task(4, 'Neue Website-Texte', null), task(5, 'Flyer Sommerfest abholen', t(-40), -60), task(6, 'Visitenkarten nachdrucken', null, -80)], clients: K } as any} />
    case 'plan': return <Posting demo={plan as any} />
    case 'rechnungen': return <Invoices demo={rechnungen as any} />
    case 'drehplan': return <DrehPlaner onClose={() => {}} onSaved={() => {}} demo={[
      { clientId: 'k1', name: K[0].name, logo: null, videos: 14, fehlt: 18, frage: 'Vertrag endete am 30.11. Erst verlängern?', tage: [{ datum: t(7), von: '14:00', bis: '17:00' }, { datum: t(8), von: '11:00', bis: '14:00' }] },
      { clientId: 'k2', name: K[1].name, logo: null, videos: 6, fehlt: 6, frage: null, tage: [{ datum: t(9), von: '14:00', bis: '17:00' }, { datum: t(10), von: '10:00', bis: '13:00' }] }]} />
    case 'automatik': return <Automatik demo={automatik} />
    case 'erkenntnisse': return <Erkenntnisse liste={lern} zeitraum="letzte 90 Tage" demo />
    case 'kunde': return <KundeJetzt client={{ id: 'k1', client_type: 'zahlend' as any, pausiert_seit: null, contract_end: t(-20) }} mengen={new Map([[tag.slice(0, 7), 15]])} drehtage={[t(6)]} stand={null} onPlan={() => {}} onVertrag={() => {}} onNeu={() => {}}
      demo={{ schritte: [schritt({}), schritt({ key: 'b', art: 'metricool', titel: '1 Post fehlt in Metricool', satz: 'Im CRM morgen 16:00 geplant, würde aber nicht rausgehen.', ziel: '/plan' })] as any, learnings: [{ id: 'w', titel: 'Was die Zahlen sagen', inhalt: '- Mehr: Erklärvideos (6 Videos, 2,1× so viele Views wie der Rest).\n- Weniger: Angebote und Preise.' }] }} />
    case 'anleitung': return <Anleitung />
    default: return null
  }
}
