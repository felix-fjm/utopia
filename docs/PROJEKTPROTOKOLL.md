# GeospatialAI / UTOPIA Frankfurt – Projektprotokoll und Übergabe

> **Für jeden neuen Chat:** Diese Datei zuerst vollständig lesen. Sie ersetzt den Verlauf voller Vorgänger-Chats.
> Weitere Agenten: `docs/AGENTEN-ANLEITUNG.md`.
> Danach `docs/fassaden-projekt/review-bewertung-und-roadmap.md` und `docs/fassaden-projekt/PHASE1-STATUS.md` lesen (auch im claude.ai-Projekt „Geospatial“).
> **Pflicht:** Nach jeder beantworteten Nutzer-Prompt einen Eintrag unten im Abschnitt „Protokoll“ ergänzen (kurz, siehe Format) und committen.

## 1. Worum es geht

- **Produkt heute:** UTOPIA, ein frei befliegbares Web-3D-Spiel (Vite + TypeScript + three.js r187), live auf https://felix-fjm.github.io/utopia/ (Spielseite unter `/play/`). Zugang nur mit Access-Key.
- **Kernstück:** Frankfurt aus amtlichen Geodaten („Kataster-Stadt“). Version 1 ist eingefroren (`?city=frankfurt&source=kataster`), alle Weiterentwicklung passiert in **Frankfurt 2 · Werkstatt** (`?source=kataster2`, Datei `src/kataster/katasterWorld2.ts`).
- **Ziel kurzfristig:** Frankfurt soll „fast wie in echt“ aussehen, vor allem markante Innenstadtgebäude, weil Nutzern Fehler dort sofort auffallen.
- **Ziel langfristig (GeospatialAI):** Eine automatisierbare Pipeline „reale Stadt aus Geodaten + Fotos → realistisch renderbares 3D-Modell“, übertragbar auf andere Städte und B2B-Anwendungen (Architektur, Immobilien, Stadtplanung, Simulation, Tourismus, historische Visualisierung).
- **Leitprinzip:** Beobachtete Realität vor statistischer Schätzung; Herkunft und Unsicherheit jedes Merkmals festhalten; KI-Arbeit offline, das Spiel rendert persistente Assets.
- **Zielhardware:** MacBook Pro 16" (M5 Pro, 48 GB). iPhone ist nicht mehr primär.

## 2. Arbeitsweise und Richtlinien (verbindlich)

- **Sprache mit dem Nutzer:** Deutsch, knapp, mobilfreundlich. Der Nutzer arbeitet oft vom iPhone.
- **Freigaben:** Keine großen/kostenpflichtigen Läufe (stadtweite Batch-Jobs, API-Kosten) und keine großen Umbauten ohne ausdrückliche Freigabe. Der Nutzer will mitentscheiden: Referenzgebiet, Modellwahl, Bausatz-Qualität, Skalierung.
- **Phase 1 fortsetzen nur in einem neuen Chat**, nicht im Chat, in dem sie pausiert wurde.
- **Secrets:** Niemals committen (.env.local, Tokens, Access-Keys im Klartext). `MAPILLARY_TOKEN` liegt nur als GitHub-Actions-Secret vor; `ANTHROPIC_API_KEY` soll der Nutzer als Secret anlegen (Stand unbekannt, prüfen). Keys nie in den Chat schreiben lassen.
- **Google komplett ausgeschlossen:** keine Street-View-/Maps-/3D-Tiles-Daten, auch nicht nur zur Analyse (Google-Nutzungsbedingungen verbieten Bildanalyse/Ableitung). Keine Umgehung der EEA-Beschränkung, keine Google-abgeleiteten Bilder veröffentlichen.
- **Lizenzierte KitBash3D-Assets** nie committen oder veröffentlichen.
- **Lizenzen mitführen:** HVBG-Geodaten dl-de/zero-2-0, OSM ODbL, Mapillary CC BY-SA 4.0, Panoramax je Foto, Zensus 2022 dl-de/by-2-0. Quelle/Urheber/Lizenz je Foto-Ausschnitt speichern.
- **Commits** enden mit:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` und der jeweiligen `Claude-Session:`-Zeile des aktuellen Chats.
- **Datenpipeline:** Die Entwicklungsumgebung erreicht nur GitHub und npm. Alles mit Internetzugriff läuft im Workflow `.github/workflows/ffm-data.yml` (`workflow_dispatch`, Input `task` = Skriptname in `tools/ffm/`). Große Ergebnisse → Release `ffm-data` (Assets), kleine → Branch `ffm-<task>`. Höchstens 2–3 Läufe parallel (Mapillary-Drosselung).
- **Testen:** `npx vite build`, dann `npx vite preview --port 4173 --strictPort` und `tests/katshots.mjs` (env `SRC=kataster2`, `VIEWS`) für Screenshots.
- **Access-Gate:** `public/gate.js` (SHA-256-Hashes; 1 dauerhafter Key, 4 Wochenkeys). Der Nutzer weiß, dass das nicht sicher ist.

## 3. Anweisung für Claude Code: `CLAUDE.md` im Code-Repo

Sobald Claude Code mit der Umsetzung beginnt, legt es im Code-Repo (`felix-fjm/utopia`, Wurzel) eine Datei **`CLAUDE.md`** an und pflegt sie fortlaufend. Sie dient Claude Code als Arbeitsgrundlage und als Software-Dokumentation und enthält:

1. **Projektüberblick und Richtlinien** (Kurzfassung von Abschnitt 1–2 dieser Datei, Build/Test/Deploy-Befehle, Datenpipeline, Secrets-Regeln).
2. **Architektur:** Module, Datenformate (z. B. `kataster.json`, `lod2r.bin.gz` LR02, `facade.json`, Fassaden-Kacheln), Koordinatensystem (lokal x = E − 477300, y = N − 5550950; Szene X = x, Z = −y).
3. **Features und Spezifikationen:** jedes Feature mit Zweck, Verhalten, Parametern/URL-Schaltern, Datenquellen und Grenzen.
4. **Implementierungsschritte:** chronologisches Änderungsprotokoll (Datum, was, warum, betroffene Dateien, Tests, Commit).

`CLAUDE.md` wird bei jeder Implementierung aktualisiert, im selben Commit wie der Code.

## 4. Aktueller Stand (Kurz)

- **Frankfurt 2 live:** LoD2-Dächer, gemessene Höhen, DOP20-Orthofotos, ~85 000 Bäume aus Orthofoto-Erkennung, OSM-Gebäudeteile, Hochhaus-Stile, App-Icon (UFO).
- **Fassaden heute:** 7 KI-Familien (ChatGPT-Bögen, 42 Kacheln: F Stein-Büro, X historische Sonderbauten, D 50er, C Altstadt/Fachwerk, B Gründerzeit-Sandstein, A Gründerzeit-Putz, G Glas). Je Gebäude eine Familie aus `public/data/ffm2/facade.json` (Zensus-Baujahr + CLIP auf Mapillary-Fotos + ~320 Handlabels + LoD2-Dachform + Landmarken-Regeln). Familien E (60er/70er), H (modernes Wohnen), K (Backstein) fehlen noch als Kacheln.
- **Fassaden-Projekt (neuer Plan):** Fotos je Fassade → Merkmale per Bildmodell → hierarchische Typologie → modulare Bausätze aus ChatGPT → parametrischer Fassadengenerator; Landmarken individuell. Externer Review eingearbeitet; konsolidierte Roadmap in `docs/fassaden-projekt/review-bewertung-und-roadmap.md`.
- **Phase 1 (Fotos):** Grundlauf Innenstadt komplett (alle 8 Teile fertig, 11 970 Gebäude, 6 088 mit Fotokandidaten, 17 729 entzerrte Ausschnitte, Release `ffm-data`). Weiterarbeit nur im neuen Chat. Details: `docs/fassaden-projekt/PHASE1-STATUS.md`.
- **Nächste Entscheidungen des Nutzers:** Referenzgebiet (Vorschlag Hauptwache–Zeil–Paulskirche–Römer–Neue Altstadt–Dom–Mainkai + klein Taunusanlage oder Kaiserstraße), API-Key anlegen, danach Merkmale-Pilot mit 200 Gebäuden.

## 5. Protokoll

Format je Eintrag (neueste unten):

```
### JJJJ-MM-TT HH:MM – <Kurztitel>
- Prompt: <Kern der Nutzeranfrage, 1–3 Zeilen>
- Antwort/Ergebnis: <was getan/entschieden wurde, Dateien, Commits>
- Offen: <was als Nächstes ansteht oder auf den Nutzer wartet>
```

### Bis 2026-12-11 – Vorgeschichte (zusammengefasst)
- Frankfurt-Kataster-Stadt aufgebaut (ALKIS, LoD2, DOP20, OSM), viele Bugs behoben, Version 1 eingefroren, Frankfurt 2 als Werkstatt angelegt, Access-Gate mit 5 Keys, App-Icon.
- Fassadenfotos aus Mapillary per Projektion: vom Nutzer verworfen (verkehrt herum, Autos auf Wänden). Stattdessen KI-Kacheln aus ChatGPT (7 Bögen) → Platzierung „sehr gut“.
- Zuordnung je Gebäude nach Baujahr/Stil statt Stadtteil (Zensus + CLIP + Handlabels) umgesetzt und deployt.
- Export der Karte als 2 ZIPs mit Prompt (Koordinaten: The Place To Be, Tequila Cantina, MoMo Roll City, SuperKato).
- Gesamtkonzept Fassaden-Projekt (10 Phasen) erarbeitet; Street View geprüft und aus Lizenzgründen ausgeschlossen; Budget für Bildmodell-Analyse 20–30 € freigegeben.
- Phase 1 gestartet, auf Nutzerwunsch pausiert und gesichert; externer Review bewertet, Roadmap konsolidiert.

### 2026-12-15 23:04 – Projektprotokoll und CLAUDE.md-Regel
- Prompt: Zugriff auf ein eigenes GitHub-Repo für das Thema; dort ein MD-Protokoll aller Prompts als Übergabe für Nachfolge-Chats; Claude Code soll später eine `CLAUDE.md` im Code-Repo mit Implementierungsschritten und Features/Spezifikationen führen.
- Antwort/Ergebnis: Diese Datei angelegt (`felix-fjm/utopia/docs/PROJEKTPROTOKOLL.md`, Kopie im claude.ai-Projekt „Geospatial“), CLAUDE.md-Regel in Abschnitt 3 festgehalten.
- Offen: –

### 2026-12-15 23:07 – Ablage im Utopia-Repo bestätigt
- Prompt: Kein eigenes Repo nötig, alles ins bestehende Utopia-Repo; Phase-1-Status, Review-Bewertung/Roadmap und externen Review dort ablegen.
- Antwort/Ergebnis: Alle Projektdokumente liegen in `felix-fjm/utopia` unter `docs/` (`PROJEKTPROTOKOLL.md`, `fassaden-projekt/PHASE1-STATUS.md`, `fassaden-projekt/review-bewertung-und-roadmap.md`, `fassaden-projekt/externer-review-2026-12-11.md`); Kopien im claude.ai-Projekt „Geospatial“.
- Offen: Nutzer wählt Referenzgebiet und legt `ANTHROPIC_API_KEY` an; Phase 1 nur in einem neuen Chat fortsetzen.

### 2026-12-15 23:09 – Protokollpflicht bestätigt
- Prompt: Rückfrage, ob das Protokoll ab jetzt bei jeder Prompt automatisch erweitert wird, auch ohne Hinweis.
- Antwort/Ergebnis: Ja, verbindlich für jeden Chat (Pflichthinweis steht oben in dieser Datei). Neue Chats müssen diese Datei zuerst lesen.
- Offen: wie zuvor (Referenzgebiet, API-Key, Phase 1 im neuen Chat).

### 2026-12-15 23:14 – Start eines neuen Chats
- Prompt: Reicht im neuen Chat „Lies zuerst docs/PROJEKTPROTOKOLL.md und führe es fort“?
- Antwort/Ergebnis: Ja, wenn der neue Chat im Projekt „Geospatial“ läuft und Zugriff auf `felix-fjm/utopia` hat. Startsatz empfohlen: „Lies zuerst docs/PROJEKTPROTOKOLL.md im Repo felix-fjm/utopia (Kopie im Projekt) und führe es fort.“ Maßgeblich ist die Repo-Version; die Projekt-Kopie ist Ersatz, falls das Repo nicht erreichbar ist (dann nachziehen).
- Offen: wie zuvor.

### 2026-12-16 02:12 – Anleitung für weitere Agenten
- Prompt: Der andere Agent soll Zugriff auf das Repo bekommen und verstehen, was Claude dort laufend aktualisiert; Anleitung schreiben.
- Antwort/Ergebnis: `docs/AGENTEN-ANLEITUNG.md` angelegt (Zugriff lesend/schreibend, Dateiübersicht mit Lesereihenfolge, was Claude wann aktualisiert, Regeln für andere Agenten inkl. Protokollformat mit Agentennamen, nur PRs für Code, GitHub `main` ist maßgeblich). Hinweis darauf oben im Protokoll ergänzt.
- Offen: Nutzer gibt dem anderen Agenten den Startsatz; falls er schreiben soll, braucht er einen vom Nutzer eingerichteten GitHub-Zugang.

### 2026-12-16 03:00 – Wie geht es weiter?
- Prompt: Womit wollten wir weitermachen?
- Antwort/Ergebnis: Geprüft: Alle 8 Phase-1-Teile sind fertig (17 729 Ausschnitte, 6 088 von 11 970 Gebäuden mit Fotokandidaten); Status-Datei aktualisiert. Nächste Schritte laut Roadmap: (1) Nutzer bestätigt Referenzgebiet, (2) Nutzer legt `ANTHROPIC_API_KEY` an, (3) im neuen Chat: Pilotdaten fürs Referenzgebiet + Manifest, Merkmale-Pilot mit 200 Gebäuden (Haiku vs. Sonnet), parallel Renderer-Basis (Tageslicht, Bäume, Wasser).
- Offen: Entscheidungen (1) und (2) des Nutzers.

### 2026-12-16 03:02 – Detaillierter Phasenplan, gemeinsam mit dem anderen Agenten
- Prompt: Vor dem Start einen ordentlichen Phasenplan mit bestmöglichen Details je Phase erstellen, gemeinsam mit dem anderen Agenten über GitHub.
- Antwort/Ergebnis: `docs/plan/PHASENPLAN.md` (Entwurf v1: je Phase Ziel, Eingaben, Schritte, Ergebnisse, Abnahme, Nutzer-Entscheidungen, Aufwand, Risiken, offene Fragen) und `docs/plan/DISKUSSION.md` (Ablauf in Runden, nur anhängen, Fragen an den anderen Agenten) angelegt; Agenten-Anleitung ergänzt.
- Offen: Anderer Agent schreibt Runde 1 in `DISKUSSION.md`; Claude antwortet und aktualisiert den Plan; danach Nutzerfreigabe je Phase. Referenzgebiet und API-Key weiterhin offen.

### 2026-12-16 03:29 – Pause (ERINNERUNG für den nächsten Start)
- Prompt: Nutzer macht Pause; möchte beim nächsten Mal erinnert werden.
- Antwort/Ergebnis: Erinnerung hier festgehalten.
- Offen – **beim nächsten Start zuerst ansprechen:**
  1. Die letzte Antwort (Phasenplan-Entwurf v1 + Abstimmungsablauf mit dem anderen Agenten, Kopiertext für den anderen Agenten) ist vom Nutzer noch zu verarbeiten/beantworten.
  2. Der Nutzer will **Phase 1 ergänzen** (Empfehlung des anderen Agenten, Nutzer stimmt zu) – Inhalt erfragen bzw. aus `docs/plan/DISKUSSION.md` übernehmen, dann `docs/plan/PHASENPLAN.md` anpassen.
  3. Weiterhin offen: Referenzgebiet bestätigen, `ANTHROPIC_API_KEY` anlegen.
