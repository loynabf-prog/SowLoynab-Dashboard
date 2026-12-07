-- 0093: "Passt – freigeben" loest das Final aus (07.12.2026)
-- ---------------------------------------------------------------------------
-- Korrektur-Player: Freigabe legt einen Auftrag art = 'final' an. Der Mac-Dienst
-- (zentrale/schnitt-dienst.py) gibt ihn an den Schnitt-Chat (Final.mp4 in voller
-- Qualitaet, ohne Metadaten), legt die Datei als "<Kunde> - <Idee>.mp4" nach
-- "3 Zum Posten" und meldet sie ueber die Funktion schnitt-dienst (op final_fertig).
-- Die Funktion schiebt den Arbeitsordner ins Archiv und ruft video_fertig().
-- Additiv und wiederholbar.

alter table video_aenderungen drop constraint if exists video_aenderungen_art_check;
alter table video_aenderungen add constraint video_aenderungen_art_check
  check (art in ('erstschnitt', 'aenderung', 'final'));
comment on column video_aenderungen.art is
  'erstschnitt = Video zum ersten Mal schneiden | aenderung = Wunsch zu einer Vorschau | final = nach der Freigabe Final exportieren + nach 3 Zum Posten (0093)';
