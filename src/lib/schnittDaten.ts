// Datenzugriff des Korrektur-Players (07.12.2026). Eine Schnittstelle, zwei Quellen:
// supabaseDaten (echt) und eine Demo in src/vorschau (lokal ohne Login testen).

import { supabase } from './supabase'
import { dropbox } from './medien'
import { braucheFinal, IN_ARBEIT, type FlowVideo, type Kommentar, type Vorgabe } from './schnitt'

export interface SVideo {
  scheduled_time?: string | null
  vorschau_am?: string | null
  freigegeben_am?: string | null
  id: string
  title: string | null
  client_id: string
  status: string
  produktion_stufe: string | null
  scheduled_date: string | null
  dropbox_pfad: string | null
  archiv_pfad: string | null
  video_url: string | null
  vorschau_pfad: string | null
  vorschau_version: number | null
  vorschau_datei: string | null
  schnitt_in_arbeit: boolean | null
  chat_session: string | null
  clients: { name: string } | null
}

export interface SAuftrag {
  id: string
  /** 'aenderung' = Korrektur, 'final' = nach der Freigabe das Final exportieren (0093) */
  art?: string | null
  status: string
  chat_status: string | null
  chat_weg: string | null
  notiz: string | null
  created_at: string
}

export type NeueKorrektur = Pick<Kommentar, 'video_id' | 'datei' | 'sekunde' | 'bis_sekunde' | 'x' | 'y' | 'text' | 'member_id'> &
  Required<Pick<Kommentar, 'allgemein' | 'standbild' | 'audio_pfad' | 'transkript_status' | 'vorschau_version'>> &
  Pick<Kommentar, 'diktat_text'>

export type NeueVorgabe = Pick<Vorgabe, 'client_id' | 'serie' | 'text' | 'referenz_video_id' | 'referenz_sekunde' | 'automatisch'>

export const VORGABE_FELDER = 'id, client_id, serie, text, referenz_video_id, referenz_sekunde, automatisch, created_at, referenz:videos!referenz_video_id(title, dropbox_pfad, archiv_pfad)'

export interface SchnittDaten {
  ladeVideo(id: string): Promise<SVideo | null>
  vorschauLink(pfad: string): Promise<string | null>
  ladeKommentare(videoId: string): Promise<Kommentar[]>
  ladeAuftrag(videoId: string): Promise<SAuftrag | null>
  /** Live-Aenderungen; gibt die Abmelde-Funktion zurueck. */
  abonnieren(videoId: string, bei: { kommentare: () => void; auftrag: () => void; video: () => void }): () => void
  sprachUpload(videoId: string, blob: Blob, endung: string): Promise<string>
  neueKorrektur(k: NeueKorrektur): Promise<void>
  aendereText(id: string, text: string): Promise<void>
  loesche(k: Kommentar): Promise<void>
  /** Kurzlebiger Link zum Anhoeren einer Sprachaufnahme */
  tonLink(pfad: string): Promise<string>
  abschicken(v: SVideo, zettel: string, kommentarIds: string[], vorgabeIds?: string[]): Promise<SAuftrag>
  freigeben(v: SVideo, memberId: string | null): Promise<void>
  /** Hat der Kunde im Portal zu diesem Video schon geantwortet? Dann entscheiden wir, ob er die neue Fassung nochmal sieht. */
  kundeKenntEs(v: SVideo): Promise<boolean>
  /** Der Kunde muss nicht nochmal schauen: die neue Fassung gilt als freigegeben (0106). */
  ohneKunden(videoId: string): Promise<void>
  /** Gemerkte Korrekturen des Kunden + welche davon dieses Video schon bekommen/uebersprungen hat (0095). */
  ladeVorgaben(clientId: string, videoId: string): Promise<{ vorgaben: Vorgabe[]; erledigt: string[] }>
  merkeVorgabe(g: NeueVorgabe): Promise<void>
  vorgabeUeberspringen(vorgabeId: string, videoId: string): Promise<void>
  vorgabeBeenden(vorgabeId: string): Promise<void>
  /** Final nochmal anstossen (z. B. nach einem Fehler oder einer Freigabe aus einer alten App-Version). */
  finalNeu(v: SVideo): Promise<void>
  /** Alle Videos fuer den Flow (Reihenfolge macht naechstesVideo in lib/schnitt). */
  warteschlange(): Promise<FlowVideo[]>
}

const VIDEO_FELDER = 'id, title, client_id, status, produktion_stufe, scheduled_date, scheduled_time, dropbox_pfad, archiv_pfad, video_url, vorschau_pfad, vorschau_version, vorschau_datei, vorschau_am, freigegeben_am, schnitt_in_arbeit, chat_session, clients(name)'
const AUFTRAG_FELDER = 'id, art, status, chat_status, chat_weg, notiz, created_at'

export const zahlen = (k: Kommentar): Kommentar => ({ ...k, sekunde: Number(k.sekunde), bis_sekunde: k.bis_sekunde == null ? null : Number(k.bis_sekunde) })

function pruefe<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

/** War das Video schon fertig (Final in "3 Zum Posten", Projekt im Archiv), braucht der
 *  Schnitt-Chat den Projektordner zurueck in "2 In Arbeit" (0102, Wuensche aus dem Kunden-Portal).
 *  Der neue Pfad steht im CRM, BEVOR der Ordner umzieht: sonst legt der Mac-Dienst eine Dublette an. */
async function holeAusArchiv(v: SVideo): Promise<void> {
  if (!v.archiv_pfad || !v.dropbox_pfad || braucheFinal(v.dropbox_pfad)) return
  const alt = { dropbox_pfad: v.dropbox_pfad, archiv_pfad: v.archiv_pfad }
  const name = (alt.dropbox_pfad.split('/').pop() ?? '').replace(/\.[a-z0-9]{2,4}$/i, '').trim()
  if (!name) throw new Error('Projektordner nicht gefunden – im CRM fehlt der Name der fertigen Datei.')
  const ziel = IN_ARBEIT + name
  pruefe(await supabase.from('videos').update({ dropbox_pfad: ziel, archiv_pfad: null }).eq('id', v.id))
  try {
    const neu = await dropbox.umbenennen(alt.archiv_pfad, ziel)
    if (neu && neu !== ziel) pruefe(await supabase.from('videos').update({ dropbox_pfad: neu }).eq('id', v.id))
    // Altes Final weg aus "3 Zum Posten", damit niemand die alte Fassung postet. Klappt das nicht, ist es kein Beinbruch.
    if (alt.dropbox_pfad.includes('/3 Zum Posten/')) await dropbox.umbenennen(alt.dropbox_pfad, `${neu || ziel}/Alte Fassung.mp4`).catch(() => {})
  } catch (e) {
    await supabase.from('videos').update(alt).eq('id', v.id)
    throw new Error('Der Projektordner ließ sich nicht aus dem Archiv holen: ' + (e as Error).message)
  }
}

export const supabaseDaten: SchnittDaten = {
  async ladeVideo(id) {
    const { data } = await supabase.from('videos').select(VIDEO_FELDER).eq('id', id).maybeSingle()
    return (data as unknown as SVideo) ?? null
  },
  async vorschauLink(pfad) {
    const { data, error } = await supabase.storage.from('schnitt-vorschau').createSignedUrl(pfad, 12 * 3600)
    if (error) console.warn('Vorschau aus Speicher:', error.message)
    return data?.signedUrl ?? null
  },
  async ladeKommentare(videoId) {
    const { data } = await supabase.from('video_kommentare').select('*').eq('video_id', videoId).order('sekunde')
    return ((data ?? []) as Kommentar[]).map(zahlen)
  },
  async ladeAuftrag(videoId) {
    const { data } = await supabase.from('video_aenderungen').select(AUFTRAG_FELDER)
      .eq('video_id', videoId).eq('ziel', 'schnitt-chat').is('deleted_at', null).order('created_at', { ascending: false }).limit(1)
    return ((data ?? [])[0] as SAuftrag) ?? null
  },
  abonnieren(videoId, bei) {
    const ch = supabase.channel(`schnitt-${videoId}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'video_kommentare', filter: `video_id=eq.${videoId}` }, bei.kommentare)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'video_aenderungen', filter: `video_id=eq.${videoId}` }, bei.auftrag)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'videos', filter: `id=eq.${videoId}` }, bei.video)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  },
  async sprachUpload(videoId, blob, endung) {
    const pfad = `${videoId}/${crypto.randomUUID()}.${endung}`
    pruefe(await supabase.storage.from('schnitt-sprache').upload(pfad, blob, { contentType: blob.type || 'audio/mp4' }))
    return pfad
  },
  async neueKorrektur(k) {
    pruefe(await supabase.from('video_kommentare').insert(k))
  },
  async aendereText(id, text) {
    pruefe(await supabase.from('video_kommentare').update({ text }).eq('id', id))
  },
  async loesche(k) {
    pruefe(await supabase.from('video_kommentare').delete().eq('id', k.id))
    if (k.audio_pfad) await supabase.storage.from('schnitt-sprache').remove([k.audio_pfad])
  },
  async tonLink(pfad) {
    return (pruefe(await supabase.storage.from('schnitt-sprache').createSignedUrl(pfad, 3600)) as { signedUrl: string }).signedUrl
  },
  async abschicken(v, zettel, kommentarIds, vorgabeIds = []) {
    await holeAusArchiv(v)
    const a = pruefe(await supabase.from('video_aenderungen').insert({
      video_id: v.id, client_id: v.client_id, art: 'aenderung', status: 'uebergeben',
      ziel: 'schnitt-chat', chat_status: 'wartet', wunsch: zettel,
    }).select(AUFTRAG_FELDER).single()) as SAuftrag
    if (kommentarIds.length) pruefe(await supabase.from('video_kommentare').update({ aenderung_id: a.id }).in('id', kommentarIds))
    if (vorgabeIds.length) {
      pruefe(await supabase.from('schnitt_vorgabe_videos').upsert(
        vorgabeIds.map((g) => ({ vorgabe_id: g, video_id: v.id, status: 'mitgegeben', aenderung_id: a.id })),
        { onConflict: 'vorgabe_id,video_id' },
      ))
    }
    pruefe(await supabase.from('videos').update({ produktion_stufe: 'feinschliff' }).eq('id', v.id))
    return a
  },
  async freigeben(v, memberId) {
    // Neue Fassung nach der Freigabe: erst zurueck auf Pruefen, sonst startet der Trigger 0094 kein neues Final
    if (v.produktion_stufe === 'fertig') pruefe(await supabase.from('videos').update({ produktion_stufe: 'pruefung' }).eq('id', v.id))
    pruefe(await supabase.from('videos').update({
      produktion_stufe: 'fertig', schnitt_in_arbeit: false, freigegeben_am: new Date().toISOString(), freigegeben_von: memberId,
    }).eq('id', v.id))
    // Den Final-Auftrag legt die Datenbank an (Trigger 0094), damit auch alte App-Versionen ihn ausloesen.
  },
  async kundeKenntEs(v) {
    const [p, r] = await Promise.all([
      supabase.from('kunden_portale').select('id').eq('client_id', v.client_id).eq('aktiv', true).limit(1),
      supabase.from('portal_rueckmeldungen').select('id').eq('video_id', v.id).limit(1),
    ])
    return !!p.data?.length && !!r.data?.length
  },
  async ohneKunden(videoId) {
    pruefe(await supabase.rpc('portal_direkt', { p_video: videoId }))
  },
  async ladeVorgaben(clientId, videoId) {
    const [g, e] = await Promise.all([
      supabase.from('schnitt_vorgaben').select(VORGABE_FELDER).eq('client_id', clientId).is('deleted_at', null).order('created_at', { ascending: false }),
      supabase.from('schnitt_vorgabe_videos').select('vorgabe_id').eq('video_id', videoId),
    ])
    return {
      vorgaben: ((g.data ?? []) as unknown as Vorgabe[]).map((x) => ({ ...x, referenz_sekunde: x.referenz_sekunde == null ? null : Number(x.referenz_sekunde) })),
      erledigt: ((e.data ?? []) as { vorgabe_id: string }[]).map((x) => x.vorgabe_id),
    }
  },
  async merkeVorgabe(g) {
    pruefe(await supabase.from('schnitt_vorgaben').insert(g))
  },
  async vorgabeUeberspringen(vorgabeId, videoId) {
    pruefe(await supabase.from('schnitt_vorgabe_videos').upsert({ vorgabe_id: vorgabeId, video_id: videoId, status: 'uebersprungen' }, { onConflict: 'vorgabe_id,video_id' }))
  },
  async vorgabeBeenden(vorgabeId) {
    pruefe(await supabase.from('schnitt_vorgaben').update({ deleted_at: new Date().toISOString() }).eq('id', vorgabeId))
  },
  async finalNeu(v) {
    if (!braucheFinal(v.dropbox_pfad)) throw new Error('Ordner liegt nicht in „2 In Arbeit“ – Final kann nicht starten.')
    pruefe(await supabase.from('video_aenderungen').insert({
      video_id: v.id, client_id: v.client_id, art: 'final', status: 'uebergeben',
      ziel: 'schnitt-chat', chat_status: 'wartet', wunsch: `Freigegeben – Final exportieren (Vorschau v${v.vorschau_version ?? 1}, neu gestartet)`,
    }))
  },
  async warteschlange() {
    const [{ data: vs, error }, { data: au }] = await Promise.all([
      supabase.from('videos')
        .select('id, title, client_id, status, produktion_stufe, scheduled_date, dropbox_pfad, schnitt_in_arbeit, vorschau_version, vorschau_pfad, clients(active, deleted_at)')
        .is('deleted_at', null).not('status', 'in', '(posted,planned)').not('vorschau_pfad', 'is', null),
      supabase.from('video_aenderungen').select('video_id').is('deleted_at', null).in('chat_status', ['wartet', 'laeuft', 'gesendet']),
    ])
    if (error) throw new Error(error.message)
    const laeuft = new Set(((au ?? []) as { video_id: string }[]).map((a) => a.video_id))
    type Z = FlowVideo & { clients: { active: boolean | null; deleted_at: string | null } | null }
    return ((vs ?? []) as unknown as Z[])
      .filter((v) => v.clients && v.clients.active !== false && !v.clients.deleted_at)
      .map(({ clients: _c, ...v }) => ({ ...v, auftrag_offen: laeuft.has(v.id) }))
  },
}
