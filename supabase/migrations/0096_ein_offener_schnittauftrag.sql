-- 0096 (08.12.2026): Pro Video hoechstens eine wartende/laufende Korrektur (art aenderung) im Schnitt-Chat. Finals haben ihren eigenen Schutz (0094).
-- Schutz gegen doppelte Auftraege, wenn zwei Geraete gleichzeitig "Korrektur abschicken"
-- bzw. "Vorgaben an alle schicken" tippen (Pruefen-dann-Anlegen in der App ist nicht atomar).
-- Der zweite Insert schlaegt fehl und erscheint in der App als Fehler.
create unique index if not exists video_aenderungen_ein_offener_schnittauftrag
  on public.video_aenderungen (video_id)
  where ziel = 'schnitt-chat' and art = 'aenderung' and chat_status in ('wartet', 'laeuft') and deleted_at is null;
