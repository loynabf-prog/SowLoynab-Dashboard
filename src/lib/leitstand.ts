// Leitstand: die Daten fuer den Fernseher (/tv) jenseits von "Heute" --
// Produktion (lib/pipeline.ts), die Woche, Vertrieb und Geld.
// Alles Rechnen ohne Datenbank (baueWoche, baueVertrieb), damit testbar.

import { supabase } from './supabase'
import { heute, datumPlus } from './datum'
import { liegtAn, terminFarbe, kategorieVon, AGENTUR, type Spur } from './kalender'
import { ladePipeline, istDreh, type Pipeline } from './pipeline'
import { umsatzStand, type SKunde, type SPlan, type UmsatzStand } from './spiel'
import { LEAD_STAGE_LABELS, type LeadStage } from './types'

export interface WTermin {
  id: string; title: string; kind: string; kategorie?: string | null; client_id?: string | null
  starts_on: string; ends_on: string | null; starts_at: string | null; ends_at: string | null
  member_ids?: string[] | null
  clients?: { name: string; brand_color?: string | null; logo_url?: string | null } | null
}
export interface WPost { id: string; title: string | null; scheduled_date: string; scheduled_time: string | null; status: string; clients?: { name: string; logo_url?: string | null } | null }
export interface WochenTag { tag: string; termine: (WTermin & { farbe: string; dreh: boolean })[]; posts: WPost[] }

/** Sieben Tage ab heute: Agentur-Termine (ohne Schichten und Sport) und was rausgeht. */
export function baueWoche(tag: string, termine: WTermin[], posts: WPost[], spuren: Spur[] = []): WochenTag[] {
  const tage: WochenTag[] = []
  for (let i = 0; i < 7; i++) {
    const t = datumPlus(tag, i)
    tage.push({
      tag: t,
      termine: termine
        .filter((e) => liegtAn(e, t) && ['dreh', 'kunde', 'termin'].includes(kategorieVon(e)))
        .sort((a, b) => (a.starts_at ?? '').localeCompare(b.starts_at ?? ''))
        .map((e) => ({ ...e, dreh: istDreh(e), farbe: terminFarbe(e, spuren.length ? spuren : [{ key: AGENTUR, name: 'Agentur' }]) })),
      posts: posts.filter((p) => p.scheduled_date === t).sort((a, b) => (a.scheduled_time ?? '99').localeCompare(b.scheduled_time ?? '99')),
    })
  }
  return tage
}

export interface VLead { id: string; name: string; stage: LeadStage; potential_fee: number | null; next_followup: string | null; source?: string | null }
export interface Vertrieb {
  stufen: { key: LeadStage; name: string; anzahl: number; potenzial: number }[]
  offen: number
  potenzial: number
  nachfassen: (VLead & { ueberfaellig: boolean })[]
  gespraeche: { id: string; beginnt_am: string; firma: string | null; name: string | null }[]
}

const OFFEN: LeadStage[] = ['new', 'contacted', 'talking', 'offer']

export function baueVertrieb(tag: string, leads: VLead[], gespraeche: Vertrieb['gespraeche'] = []): Vertrieb {
  const stufen = ([...OFFEN, 'won'] as LeadStage[]).map((key) => {
    const l = leads.filter((x) => x.stage === key)
    return { key, name: LEAD_STAGE_LABELS[key], anzahl: l.length, potenzial: l.reduce((s, x) => s + (Number(x.potential_fee) || 0), 0) }
  })
  const offene = leads.filter((l) => OFFEN.includes(l.stage))
  return {
    stufen,
    offen: offene.length,
    potenzial: offene.reduce((s, x) => s + (Number(x.potential_fee) || 0), 0),
    nachfassen: offene.filter((l) => l.next_followup && l.next_followup <= datumPlus(tag, 7))
      .sort((a, b) => a.next_followup!.localeCompare(b.next_followup!))
      .map((l) => ({ ...l, ueberfaellig: l.next_followup! < tag })),
    gespraeche: [...gespraeche].sort((a, b) => a.beginnt_am.localeCompare(b.beginnt_am)),
  }
}

export interface Leitstand { pipeline: Pipeline; woche: WochenTag[]; vertrieb: Vertrieb; umsatz: UmsatzStand; stand: string }

export async function ladeLeitstand(spuren: Spur[] = []): Promise<Leitstand> {
  const tag = heute()
  const bis = datumPlus(tag, 6)
  const [pipeline, e, v, l, g, k, p] = await Promise.all([
    ladePipeline(),
    supabase.from('events')
      .select('id, title, kind, kategorie, client_id, starts_on, ends_on, starts_at, ends_at, member_ids, clients(name, brand_color, logo_url)')
      .is('deleted_at', null).lte('starts_on', bis).or(`ends_on.gte.${tag},and(ends_on.is.null,starts_on.gte.${tag})`),
    supabase.from('videos').select('id, title, scheduled_date, scheduled_time, status, clients(name, logo_url)')
      .is('deleted_at', null).gte('scheduled_date', tag).lte('scheduled_date', bis),
    supabase.from('leads').select('id, name, stage, potential_fee, next_followup, source'),
    supabase.from('termin_slots').select('id, beginnt_am, gebucht_firma, gebucht_name').eq('status', 'gebucht').gte('beginnt_am', new Date().toISOString()),
    supabase.from('clients').select('id, name, client_type, monthly_fee, monthly_quota, active, pausiert_seit, logo_url, brand_color').is('deleted_at', null),
    supabase.from('client_month_plans').select('client_id, month_key, zahlstatus, betrag, quota, status, dabei'),
  ])
  // Erstgespraeche (g) duerfen fehlen; alles andere lieber als "keine Verbindung" melden als falsche Nullen zeigen
  for (const r of [e, v, l, k, p]) if (r.error) throw r.error
  return {
    pipeline,
    woche: baueWoche(tag, (e.data ?? []) as unknown as WTermin[], (v.data ?? []) as unknown as WPost[], spuren),
    vertrieb: baueVertrieb(tag, (l.data ?? []) as VLead[],
      ((g.data ?? []) as { id: string; beginnt_am: string; gebucht_firma: string | null; gebucht_name: string | null }[])
        .map((x) => ({ id: x.id, beginnt_am: x.beginnt_am, firma: x.gebucht_firma, name: x.gebucht_name }))),
    umsatz: umsatzStand((k.data ?? []) as SKunde[], (p.data ?? []) as SPlan[], tag),
    stand: new Date().toISOString(),
  }
}
