-- 0098 (20.12.2026): Vorlaeufiger Text der Browser-Spracherkennung, bis Whisper auf dem Mac
-- den sauberen Text liefert. Schlaegt Whisper fehl, bleibt dieser Text als Korrektur.
alter table public.video_kommentare add column if not exists diktat_text text;
