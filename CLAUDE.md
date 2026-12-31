# SowLoynab-Dashboard (CRM) – Arbeitsregeln für Claude

Fassie und Lion tragen nichts von Hand ein – Claude trägt auf Zuruf ein. Das CRM ist die Anzeige (läuft auf dem Fernseher: `/tv`).

## Ein Ort pro Sache
| Was | Wo im CRM | Wo in der Datenbank |
|---|---|---|
| Wo steht jedes Video | `/produktion` (Brett mit 7 Stufen) | `videos` – Stufe wird in `src/lib/pipeline.ts` (`phaseVon`) berechnet, nirgends sonst |
| Skript | Video anklicken auf `/produktion` | `videos.script` |
| Drehtag | Streifen oben auf `/produktion`, Kalender (Kategorie „Dreh“) | `events` mit `kind='dreh'`, `client_id`, `planned_videos`; Videos hängen über `videos.shoot_event_id` dran |
| Posting (Kalender, Verteilen, Metricool-Stand) | `/plan` | `videos.scheduled_date/time`, `status='planned'`, nach dem Posten `status='posted'` + `posted_at` |
| Schnitt + Änderungswünsche | `/schnitt/:id` | `videos.produktion_stufe`, `video_aenderungen` |
| Kunden-Portal (Freigabe, Wünsche, Upload) | Kundenakte, Karte „Kunden-Portal“; Kunde sieht `/portal/:token` | `kunden_portale`, `portal_rueckmeldungen`, `portal_uploads`; Bereich wird in `src/lib/portalStand.ts` berechnet |
| Monats-Soll je Kunde | Balken unten auf `/produktion`, `/monate` | `client_month_plans.quota` (sonst `clients.monthly_quota`) |
| Anfragen / Erstgespräche | `/leads`, `/termine` | `leads`, `termin_slots` |
| Was von selbst läuft, was steht | `/automatik` | `system_status` (Sätze in `src/lib/automatik.ts`) |
| Drehtag-Vorschläge | `/produktion?drehtage=1` | `src/lib/drehplan.ts`, legt `events` an |
| Learnings je Kunde | `/analyse`, Kundenakte | `wissen` (`kategorie='learning'`) |
| Fernseher | `/tv` (4 Szenen, wechseln von selbst; `/tv?szene=produktion` hält eine fest) | `src/lib/leitstand.ts` |

## Stufen eines Videos (genau diese Reihenfolge)
Idee → Skript (`script` gefüllt) → Gedreht (`prep_shot`) → Schnitt (`produktion_stufe='roh'` oder offener Änderungswunsch) → Prüfen (`pruefung`/`feinschliff`) → Bereit (`fertig` oder `status='ready'`) → Eingeplant (`status='planned'`) → Gepostet.

## Beim Eintragen
- Neuer Drehtag: `events` anlegen (`kind='dreh'`, `kategorie='dreh'`, Kunde, Datum, Uhrzeit, `planned_videos`), dann die Videos des Drehs mit `shoot_event_id` verknüpfen. Nach dem Dreh `prep_shot=true` setzen.
- Skript fertig: Text in `videos.script` (nicht in `notes`).
- Keine neue Stufen-Logik in Seiten schreiben – immer `phaseVon` aus `lib/pipeline.ts` benutzen.

## Kunden-Portal (seit 27.12.2026)
- **Freigeben ist endgültig (0106):** Das Video verschwindet beim Kunden aus „Freigeben“, steht unter „Fertig“ nur noch mit Termin und Symbolen, ist nicht mehr abspielbar und darf sofort in Metricool. Spätere Änderungen laufen nur über uns (WhatsApp → Chat). Dem Kunden nie sagen, dass er nichts tun muss; der Timer heißt „Noch 13 Stunden zum Freigeben“, nie „zum Ändern“.
- **Caption gehört zur Freigabe (31.12.2026):** Der Kunde sieht den Text unter dem Video und gibt Video und Text zusammen frei; Wünsche zu beidem in einer Memo. Caption also eintragen, BEVOR das Video zum Kunden geht, und nach seiner Freigabe nicht mehr ändern. Immer genau 5 Hashtags (`HASHTAGS_MAX`).
- **Ohne Antwort** wird nach der Frist eingeplant. Frist je Kunde: `kunden_portale.frist_stunden` (24, Ziel 72), Rechnung in `fristMs` (portalStand.ts) = `portal_frist` (0106), beide immer zusammen ändern. Kurzfristige Videos bekommen 24 Stunden ab Eintragen des Termins, höchstens bis 6 Stunden vor dem Post.
- **Änderungswunsch:** Video geht auf `ready` + `pruefung`, der Termin bleibt. Im Schnitt-Raum entscheiden wir: „Nochmal zum Kunden“ oder „Direkt einplanen“ (`portal_direkt`).
- **Einplanen** über `portal_einplanen_lauf` / `_start` / `_fertig` / `_fehler`, Auftragstext der Cloud-Aufgabe: `zentrale/portal-einplanen-auftrag.md`. Jede Zeile in `portal_einplanung` sperrt einen zweiten Versuch (Doppelpost-Schutz). Wer von Hand einplant, schaut vorher dort nach. Ab 3 Stunden vor dem Post plant nur noch ein Mensch ein.
- Ein Wunsch des Kunden landet als Sprachnachricht im Korrektur-Player bei Fassie, **nie direkt beim Schnitt-Chat**. Erst Fassie schickt die Korrektur ab; dabei holt `holeAusArchiv` den Projektordner zurück nach `2 In Arbeit`.
- Edge Function `kunden-portal` benutzt `src/lib/phase.ts` und `src/lib/portalStand.ts`. Nach Änderungen daran neu einspielen: `supabase functions deploy kunden-portal --no-verify-jwt --use-api --yes --project-ref kxrbeyecsdvejhvxtrin`.

## Prüfen vor dem Hochladen
`npm run typecheck && npm test && npm run build`. Ansicht ohne Login mit Beispieldaten (nur lokal): `/vorschau/tv`, `/vorschau/produktion`. Vor dem Live-Schalten den Prüfer `crm-sicherheit` laufen lassen.
