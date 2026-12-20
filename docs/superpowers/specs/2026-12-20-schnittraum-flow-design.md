# Schnittraum 2.0 – Verstehen, Flow, Handy, Zonen (20.12.2026)

Von Fassie freigegeben am 20.12.2026 („passt so, alles umsetzen“).

## Warum
Korrekturen im Player funktionieren gut. Jetzt soll das Durchgehen vieler Videos ein Fließband werden:
besser verstanden werden, ohne Klicks zum nächsten Video, am Handy genauso gut, größer, schicker,
und man sieht sofort, ob Untertitel/Titel in die TikTok/Insta-Zonen rutschen.

## Entscheidungen
1. **Verstehen** – Sprachkorrekturen werden *immer* aufgenommen und auf dem Mac mit Whisper
   (large-v3-turbo, Beam-Search) umgeschrieben. Prompt: Wörterbuch + Kunde + Videotitel + Schnittbegriffe.
   Am Mac läuft parallel die Browser-Erkennung als vorläufige Live-Anzeige (`video_kommentare.diktat_text`),
   Whisper ersetzt sie. Am Handy (iOS) nur Aufnahme (Browser-Erkennung und Aufnahme stören sich dort).
   Schlägt Whisper fehl, bleibt der vorläufige Text. Abschicken wartet bis zu 30 s auf ausstehende Texte.
   Verworfen: Sprachmemo direkt an Claude – Claude kann kein Audio hören.
2. **Flow** – Nach Abschicken/Freigeben einmal Frage „Zurück zur Liste / Weiter zum nächsten Video“.
   „Weiter“ schaltet den Flow an (sessionStorage). Im Flow springt jedes Abschicken/Freigeben nach 2 s
   automatisch weiter (Knopf „Hierbleiben“). Reihenfolge (`naechstesVideo` in `lib/schnitt.ts`):
   Videos mit Vorschau und ohne laufende Korrektur; erst gleicher Kunde, dann nach Deadline; bereits
   in dieser Runde gesehene nach hinten. Leer → „Alles durch“-Bildschirm, wartet live auf die nächste Vorschau.
3. **Handy** – Video fast bildschirmfüllend (wie TikTok). Tipp aufs Video = Pause + Mikro an;
   nochmal tippen = merken + weiter. Korrekturliste als Blatt von unten, Abschicken/Freigeben unten.
4. **Mac** – Player volle Höhe (≈ 100vh − Kopf), Liste rechts.
5. **Zonen** – halbtransparente TikTok/Insta-Zonen über dem Video, standardmäßig an, Knopf zum Ausblenden
   (localStorage). Maße als Konstante `SICHERE_ZONEN` (Anteil von 1080×1920), gleiche Werte in
   `agentur/Regeln` und im Rohschnitt-Skill.
6. **Design** – dunkler Kino-Modus im Schnittraum, Akzent Augengrau #3D7A80 / #8EC3C3.

## Nicht-Ziele
Kein neues Backend für die Warteschlange (alles aus `videos`), keine Änderung an der Schnitt-Chat-Logik.
