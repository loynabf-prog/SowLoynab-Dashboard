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
- **Es wird nie auf die Freigabe des Kunden gewartet.** Einplanen und Posten laufen normal weiter. Der Kunde kann fertige und eingeplante Videos bis 24 Stunden vor dem Posten (`SPERRE_STUNDEN`) noch ändern lassen. Freigegebenes verschwindet aus „Ansehen“; die Freigabe gilt nur für die gesehene Fassung (`vorschau_version`).
- **24-Stunden-Regel (0104/0105):** In Metricool soll ein Video von Portal-Kunden erst 24 Stunden vor dem Termin, ab dann kann der Kunde nichts mehr ändern. Einplanen läuft über `portal_einplanen_lauf` / `_start` / `_fertig` / `_fehler`; jede Zeile in `portal_einplanung` sperrt einen zweiten Versuch (Doppelpost-Schutz). **Die Cloud-Aufgabe dafür läuft noch nicht** – bis dahin Portal-Kunden von Hand einplanen.
- Kundenwunsch: Video geht auf `ready` + `pruefung` zurück, der Termin bleibt; nach unserer Freigabe und dem neuen Final geht es von selbst wieder auf `planned`. Wunsch und Freigabe schreiben nur `portal_wunsch` / `portal_freigabe`.
- Ein Wunsch des Kunden landet als Sprachnachricht im Korrektur-Player bei Fassie, **nie direkt beim Schnitt-Chat**. Erst Fassie schickt die Korrektur ab; dabei holt `holeAusArchiv` den Projektordner zurück nach `2 In Arbeit`.
- Edge Function `kunden-portal` benutzt `src/lib/phase.ts` und `src/lib/portalStand.ts`. Nach Änderungen daran neu einspielen: `supabase functions deploy kunden-portal --no-verify-jwt --use-api --yes --project-ref kxrbeyecsdvejhvxtrin`.

## Prüfen vor dem Hochladen
`npm run typecheck && npm test && npm run build`. Ansicht ohne Login mit Beispieldaten (nur lokal): `/vorschau/tv`, `/vorschau/produktion`. Vor dem Live-Schalten den Prüfer `crm-sicherheit` laufen lassen.
