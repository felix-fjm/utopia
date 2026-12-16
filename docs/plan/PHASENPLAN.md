# Phasenplan Fassaden- und Realismus-Projekt (Frankfurt 2)

**Status:** ENTWURF v1 von Claude (2026-12-16) – zur gemeinsamen Ausarbeitung mit dem anderen Agenten, danach Freigabe durch den Nutzer.
**Grundlage:** `docs/fassaden-projekt/review-bewertung-und-roadmap.md` (Roadmap), `docs/fassaden-projekt/PHASE1-STATUS.md`, externer Review.
**Ablauf der Abstimmung:** siehe `docs/plan/DISKUSSION.md`.

Jede Phase hat: Ziel · Eingaben · Schritte · Ergebnisse (Deliverables) · Abnahmekriterien · Nutzer-Entscheidungen · Aufwand/Kosten · Risiken · offene Fragen.
Freigabe-Status je Phase: `Entwurf` → `abgestimmt (Agenten)` → `freigegeben (Nutzer)` → `in Arbeit` → `abgeschlossen`.

---

## Phase 0 – Ausgangslage sichern · Status: abgeschlossen

- Phase-1-Grundlauf komplett (8 Teile, 11 970 Gebäude, 17 729 entzerrte Ausschnitte, Release `ffm-data`).
- Protokoll, Agenten-Anleitung, Roadmap, Review im Repo unter `docs/`.

---

## Phase 1 – Referenzgebiet und Pilotdaten · Status: Entwurf

**Ziel:** Ein Gebiet, in dem die ganze Pipeline zuerst vollständig und messbar funktioniert.

**Eingaben:** ALKIS/LoD2 (`public/data/ffm/`), Phase-1-Ausschnitte (Release `ffm-data`), `faces.json` je Teil.

**Schritte**
1. Gebiet festlegen (Vorschlag A: Hauptwache – Zeil West – Paulskirche – Römerberg – Neue Altstadt – Dom – Mainkai/Eiserner Steg, ca. 600 × 500 m; Zusatz B klein: Taunusanlage *oder* Kaiserstraße). Polygon als GeoJSON `docs/plan/referenzgebiet.geojson`.
2. Inventar je Fassade im Gebiet aus den 8 Teilen zusammenführen → **Manifest** `pilot/manifest.json`: Fassaden-ID (`<alkis>_<face>`), Geometrie, Ausschnitte (Quelle, ID, Datum, Lizenz, Qualitätswerte), Status (`ok` / `kein_foto` / `nur_schlecht`), Pipeline-Version.
3. Lücken im Gebiet gezielt nachholen: zweiter Lauf nur für Fassaden ohne Ausschnitt mit gelockerten Grenzen (Abstand bis 80 m, Blickwinkel bis 65°) und Originalfoto in voller Auflösung für spätere Landmarken. Ein einzelner kleiner Workflow-Lauf.
4. Sichtprüfung: Kontaktbogen aller Ausschnitte des Gebiets (HTML-Seite), Nutzer markiert grobe Fehler optional.
5. Lückenkarte des Gebiets (Fassaden ohne brauchbares Foto, priorisiert nach Sichtbarkeit von Hauptstraßen/Plätzen).

**Ergebnisse:** Referenzgebiet-Polygon · Manifest · Kontaktbogen · Lückenkarte.
**Abnahme:** ≥ 80 % der straßenseitigen Fassaden im Gebiet haben ≥ 1 Ausschnitt; Manifest vollständig und reproduzierbar erzeugbar.
**Nutzer-Entscheidungen:** Gebiet A/B; optional Fotospaziergang für Lücken.
**Aufwand/Kosten:** 1 Sitzung, 0 € (GitHub Actions).
**Risiken:** Mapillary-Abdeckung in Gassen der Altstadt; Posenfehler.
**Offene Fragen:** Gebiet B Hochhäuser oder Gründerzeit? Eigene Fotos lokal einlesen statt Mapillary-Upload?

---

## Phase 2 – Merkmale-Pilot (Architectural DNA) · Status: Entwurf

**Ziel:** Messen, wie gut ein Bildmodell Fassadenmerkmale aus unseren Ausschnitten erkennt, und Modell/Kosten festlegen.

**Schritte**
1. **Schema v2** (schlank, aus `tools/ffm/facade-schema.json`): je Fassade Typologie (Epoche, Familie, Untertyp), Layout (Geschosse, Fensterachsen, EG-Typ), Material/Farben, Elemente (Fensterform, Rahmung, Gesims, Balkone/Erker), Dach sichtbar; **je Merkmal** `status` (`observed`/`inferred`/`unknown`) und `confidence`; `null` statt Raten; `usable` je Foto; `landmark`.
2. **Stichprobe 200**: ~70 % Referenzgebiet, 30 % geschichtet aus der Innenstadt (Familie laut `facade.json`, Höhe, Fotoqualität, Fälle ohne Foto).
3. **Handlabels**: 200 Fassaden durch Claude beschriftet (Kontaktbögen), Teilmenge vom Nutzer gegengeprüft.
4. **Lauf**: Haiku 5.5 und Sonnet 5.5 über Batch-API auf identische Eingaben (2–4 Ausschnitte je Fassade, 512 px), JSON-Ausgabe gegen Schema validiert; Rohantworten, Prompt- und Modellversion gespeichert.
5. **Auswertung**: Trefferquote je Merkmal, Achsen-/Geschossfehler, Erkennung unbrauchbarer Fotos, Kosten/Fassade gemessen, Hochrechnung auf die Stadt; Kaskade (Haiku → Sonnet bei Widerspruch/geringer Sicherheit) simulieren.
6. Optionaler Test: klassische Bildverarbeitung für Fensterachsen/Geschosse auf entzerrten Ausschnitten vs. Modell.

**Ergebnisse:** Schema v2 · Handlabel-Set · Auswertungsbericht mit Empfehlung · Kostenhochrechnung.
**Abnahme:** Bericht beantwortet: welches Modell/Kaskade, erwartete Genauigkeit je Merkmal, Kosten stadtweit ≤ Budget.
**Nutzer-Entscheidungen:** API-Key anlegen; Modell/Kaskade und Budget freigeben.
**Aufwand/Kosten:** 1–2 Sitzungen, ~1–3 $.
**Risiken:** Ausschnitte zu klein/unscharf für Details; Modell zählt Achsen ungenau.
**Offene Fragen:** Mehrere Ausschnitte in einem Aufruf oder einzeln? Bildgröße 512 vs. 768?

---

## Phase 3 – Renderer-Basis im Referenzgebiet (parallel zu Phase 2) · Status: Entwurf

**Ziel:** Die größten Realismus-Schwächen außerhalb der Fassaden beheben und Messbarkeit herstellen.

**Schritte**
1. **Benchmark-Setup**: feste Kameraposen (58 / 154 / 220 m + 2 Straßenansichten) im Referenzgebiet, Script für Vorher/Nachher-Screenshots, FPS/Speicher-Messung auf dem MacBook (Messseite oder Debug-Overlay).
2. **Neutrales Tageslicht**: physikalisch plausible Sonne für Frankfurt (Datum/Uhrzeit), Himmel/Environment-Map, ACES/AgX-Tone-Mapping, Farbraum prüfen; bestehende Presets bleiben.
3. **Bäume**: Frankfurter Baumkataster prüfen (Art, Höhe, Krone, Lizenz) und mit den 85 000 Orthofoto-Bäumen abgleichen; 6–10 Arten mit je 2–3 Varianten als instanzierte Modelle (offene Lizenz oder prozedural), LOD + Impostors.
4. **Wasser**: Main-Shader mit Normalmaps, Fresnel, Reflexion des Himmels, saubere Uferkante.
5. **Dächer**: Material je Dachtyp aus LoD2 (Ziegel, Schiefer, Kies, Metall) statt Orthofoto-Unschärfe, Orthofoto-Farbe als Tönung.
6. (Später in Phase 6) Straßen/Plätze semantisch.

**Ergebnisse:** Benchmark-Script + Basiswerte · Licht · Bäume · Wasser · Dächer im Referenzgebiet (per URL-Schalter ein/aus).
**Abnahme:** Vorher/Nachher an allen Posen deutlich realistischer (Nutzerurteil); ≥ 30 FPS auf dem MacBook an allen Posen.
**Nutzer-Entscheidungen:** Bewertung der Vorher/Nachher-Bilder.
**Aufwand/Kosten:** 3–4 Sitzungen, 0 €.
**Risiken:** Baum-Assets mit passender Lizenz; Performance bei vielen Baumarten.
**Offene Fragen:** Baumkataster maschinenlesbar verfügbar? WebGPU testen oder bei WebGL2 bleiben?

---

## Phase 4 – Typologie und 5 Test-Bausätze · Status: Entwurf

**Ziel:** Nachweis, dass modulare KI-Bausätze + parametrischer Generator glaubwürdige Fassaden ergeben.

**Schritte**
1. **Typologie**: aus den Pilot-Merkmalen Familien → Untertypen ableiten (hierarchisch), Häufigkeit im Referenzgebiet; 5 Untertypen mit hoher Abdeckung + 1 Sonderfall wählen; je Untertyp ein reales Vorbildhaus (Medoid).
2. **Bausatz-Spezifikation v1**: Bogen-Layout mit festen Feldern und Maßen (Wandfläche kachelbar, Einzelfenster auf Magenta, Fensterachse, Gesimsband, 2–3 EG-Module, Ecke/Dachkante, Gesamtansicht), Pixel pro Meter, Benennung; Prompt-Vorlage mit Vorbildfoto.
3. Nutzer erzeugt 5 Bögen in ChatGPT.
4. **Import-Werkzeug**: zerschneiden, freistellen, Farbsäume prüfen, Kachelbarkeit prüfen, Farbe neutralisieren (Einfärbung per Maske), Metadaten; automatische Ablehnung fehlerhafter Bögen.
5. **Fassadengenerator v1** in `katasterWorld2.ts`: je Wand EG-Modul, Geschosse × Achsen aus Merkmalen (sonst aus Höhe/Länge geschätzt), Gesims, Ecken, Farbe; Materialklassen (Glas spiegelnd, Stein/Putz matt); bestehende Kacheln bleiben als Rückfall.
6. Darstellung im Referenzgebiet nur für die 5 Untertypen.

**Ergebnisse:** Typologie v1 · Bausatz-Spezifikation · 5 importierte Bausätze · Generator v1.
**Abnahme:** Nutzer beurteilt im Viewer; Achsen/Geschosse der Testhäuser stimmen mit den Fotos (≤ 1 Abweichung bei ≥ 80 %).
**Nutzer-Entscheidungen:** Vorbildhäuser bestätigen; 5 Bögen erzeugen; Qualität freigeben.
**Aufwand/Kosten:** 2–3 Sitzungen + Nutzerzeit für 5 Bögen, 0 €.
**Risiken:** ChatGPT hält Maße/Layout nicht ein; Einfärbung wirkt künstlich.
**Offene Fragen:** Spätere Bogen-Erzeugung per offizieller Bild-API statt manuell?

---

## Phase 5 – Referenzquartier fertigstellen und bewerten · Status: Entwurf

**Ziel:** Das Gebiet vollständig in neuer Qualität, inkl. Landmarken, mit messbarem Ergebnis als Entscheidungsgrundlage für die Skalierung.

**Schritte**
1. Merkmale für alle Fassaden des Gebiets (gewähltes Modell), restliche Untertypen des Gebiets als Bausätze (Nutzer, ChatGPT).
2. **Landmarken des Gebiets** (Römer, Paulskirche, Dom, Hauptwache, Katharinenkirche, Steinernes Haus …): bestes entzerrtes Foto je Seite → ChatGPT-Bereinigung (Verdeckungen weg, Raster bleibt) → exaktes Mapping; Herkunft markieren; belegte Geometriekorrekturen.
3. Qualitätsklasse A/B/C je Fassade im Manifest.
4. Benchmark: Vorher/Nachher an allen Posen; Metriken (Zuordnung, Stil-Treffer, Achsen/Geschosse, Landmarken erkennbar, FPS, Speicher, Ladezeit); Fehlerliste.

**Ergebnisse:** Fertiges Referenzquartier · Benchmark-Bericht · Kosten- und Aufwandshochrechnung für die Stadt.
**Abnahme:** Nutzer gibt Skalierung frei; Fehlerquoten unter gemeinsam festgelegten Schwellen.
**Aufwand/Kosten:** 2–3 Sitzungen + Nutzerzeit, wenige $.

---

## Phase 6 – Skalierung auf die Innenstadt · Status: Entwurf

1. Merkmale stadtweit (Kaskade, Budget ≤ 25 $), nur für Fassaden ohne gültiges Ergebnis.
2. Typologie erweitern nach gemessener Abdeckung; weitere Bausätze (Nutzer oder API).
3. Lückenkarte stadtweit + optionaler Fotospaziergang; Rest als Klasse C (geschätzt).
4. Bäume, Dächer, Wasser, Straßen/Plätze stadtweit; Streaming/LOD/KTX2 nach Messung.
5. Regressionstests (Benchmark-Posen, FPS, Speicher).

## Phase 7 – Landmarken stadtweit und Feinschliff · Status: Entwurf

Skyline-Hochhäuser, Brücken, Alte Oper, Hauptbahnhof, Museen; belegte Geometriekorrekturen; finale Stichproben.

## Phase 8 – Plattformfähigkeit (später) · Status: Entwurf

Regionale Konfiguration, Datenadapter, Asset-/Tile-Export – erst nach überzeugendem Frankfurt.

---

## Querschnitt (gilt für alle Phasen)

- **Herkunft & Lizenzen** je Asset und Merkmal (Quelle, ID, Lizenz, Bearbeitung, Modell/Prompt-Version).
- **Reproduzierbarkeit:** Skripte in `tools/ffm/`, Läufe über `ffm-data.yml`, Ergebnisse versioniert (Release/Branch), keine Doppelverarbeitung.
- **Dokumentation:** Protokoll je Prompt; `CLAUDE.md` mit jedem Code-Commit ab Phase 1.
- **Freigaben:** keine kostenpflichtigen oder stadtweiten Läufe ohne Nutzerfreigabe.
