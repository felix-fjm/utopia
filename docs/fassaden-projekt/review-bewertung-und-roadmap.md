# Bewertung des externen Reviews und konsolidierte Roadmap

Stand: 2026-12-11. Grundlage: externer Review `externer-review-2026-12-11.md`, tatsächlicher Repo-Stand (`felix-fjm/utopia`, Frankfurt 2 = `?city=frankfurt&source=kataster2`), Phase-1-Status `PHASE1-STATUS.md`.

## 1. Tatsächliche Architektur (Kurzfassung)

- **Client:** Vite + TypeScript + three.js r187 (WebGL2), GitHub Pages. Frankfurt 1 (`katasterWorld.ts`) ist eingefroren, gearbeitet wird in `katasterWorld2.ts` (Frankfurt 2).
- **Geometrie:** ALKIS-Grundrisse (~62 000), LoD2-Dachflächen (eigenes Binärformat LR02); Wände werden aus den Dachkanten extrudiert. OSM-Gebäudeteile für Gebäude ohne LoD2. Amtliche Daten HVBG (dl-de/zero-2-0).
- **Boden:** DOP20-Orthofotos in 400-m-Kacheln (gestreamt, max. 24 scharfe Kacheln), Landnutzung aus ALKIS, Wasser als angehobene Fläche.
- **Fassaden:** Shader mit DataArrayTexture (42 Kacheln à 512², 7 Familien aus ChatGPT-Bögen). Je Gebäude eine Stilfamilie aus `public/data/ffm2/facade.json` (Zensus-Prior + CLIP-Fotoklassifikation + LoD2-Dachform), Farbvariante nach Fotofarbe, Erdgeschoss-Kachel. Hochhäuser teils mit eigenen Stilankern.
- **Vegetation:** ~85 000 Bäume aus Orthofoto-Erkennung, Low-Poly-Kronen, instanziert je Kachel, Distanz-Culling.
- **Licht:** Presets (Tag, Golden Hour, …), Schatten nur in der Kataster-Stadt.
- **Datenpipeline:** Workflow `Frankfurt data` in GitHub Actions (die Entwicklungsumgebung erreicht nur GitHub und npm). Große Ergebnisse als Assets im Release `ffm-data`, kleine in Branches `ffm-<task>`.

## 2. Bewertung je Arbeitspaket

| Review-Abschnitt | Urteil | Begründung |
|---|---|---|
| §2 Visuelle Prioritäten (Bäume, Licht, Wasser, Straßen früh) | **übernehmen** | Stimmt: Bäume und Licht sind heute die auffälligsten Schwächen und vergleichsweise günstig zu verbessern. Wird eigener früher Strang. |
| §3.1 Geometrische Zuordnung | **größtenteils vorhanden** | Fassaden-IDs aus Grundriss, Raycasting gegen LoD2, Pose-Filter, Frontalität, px/m, Seitenverhältnis bleibt erhalten. Bildgestützte Posen-Nachjustierung: **verschieben** (teuer). Stattdessen mehrere Kandidaten und Bewertung durch das Bildmodell. |
| §3.2 Manifest / Wiederaufnahme | **modifizieren** | Keine Datenbank nötig: ein Manifest (JSON) pro Teil mit Status je Fassade + Pipeline-Version reicht. Wiederaufnahme heute nur auf Teil-Ebene; feiner granular erst bei Skalierung. |
| §4 Merkmale / Modellvergleich | **übernehmen** | Geschichtete 200er-Stichprobe, JSON-Schema mit `null`, Kaskade Haiku → Sonnet, Kosten aus gemessenen Tokens hochrechnen. Fensterzählung per klassischer Bildverarbeitung: erst als kleiner Test, nur bei messbarem Nutzen. |
| §5 Architectural DNA | **modifizieren (schlank)** | Datensatz pro Fassade mit Herkunft je Merkmal (`observed` / `inferred` / `unknown` / `synthetic`). Fensterpositionen, Erker usw. erst später. `facade-schema.json` wird entsprechend umgebaut. |
| §6 Lücken & Landmarken | **übernehmen** | Lückenkarte nach Sichtbarkeit priorisieren. Eigene Fotos direkt lokal einlesen (einfacher als ein Mapillary-Upload). Landmarken inkl. Hochhäuser und Brücken; Geometriekorrekturen in der Landmarken-Phase. |
| §7 Hierarchische Grammatik | **übernehmen** | Familie → Untertyp → Module; die Zahl der Muster ergibt sich aus dem Pilot statt fest 200. Passt zu den vorhandenen Familien-Bögen. |
| §8 Asset-Qualität | **übernehmen** | Feste Slots, Maße, Masken, automatische Prüfung. Pilot manuell in ChatGPT; spätere Skalierung über eine offizielle Bild-API prüfen (Kosten separat). |
| §9 PBR / Geometrie-Details | **modifizieren** | Zunächst Material-Werte je Klasse + einfache Normal-Maps, Glas mit Environment-Reflexion (wichtig für Hochhäuser). Echte Laibungen/Gesimse als Geometrie nur in Nah-LOD, später. |
| §10 Vegetation | **übernehmen, früh** | Frankfurter Baumkataster prüfen (Art, Krone); mit den 85 000 Orthofoto-Bäumen kombinieren; 6–10 Arten × Varianten, Instancing, Impostors. |
| §11 Straßen / Wasser / Licht | **teilweise übernehmen** | Früh: neutrales Tageslicht + Tone-Mapping, Wasser-Shader, Dachmaterialien. Später: semantische Straßenflächen, Bordsteine, Stadtmobiliar. Orthofoto bleibt Basis. |
| §12 Qualitätsklassen A/B/C | **übernehmen** | Ein Feld pro Fassade, günstig. |
| §13 Performance | **übernehmen** | Messen statt schätzen; KTX2 bei Bedarf; kein Engine-Wechsel. WebGPU nur als späterer Test. |
| §14 Referenzgebiet & Benchmarks | **übernehmen** | Feste Kameraposen (58/154/220 m + Straße), Vorher/Nachher bei neutralem Licht, Metriken für Achsen/Geschosse. |
| §15 Rechte | **übernehmen** | Lizenz und Quelle werden je Fotoausschnitt bereits gespeichert; Inventar für generierte Assets ergänzen. Keine rechtliche Freigabe durch uns. |
| §17 Forschung (Splatting, Diffusion) | **verschieben** | Erst nach überzeugendem klassischen Renderer. |

## 3. Konsolidierte Roadmap

| # | Phase | Ergebnis | Abhängigkeit / Freigabe | Aufwand / Kosten |
|---|---|---|---|---|
| 0 | Checkpoint | Phase 1 gesichert, Status dokumentiert | erledigt (6 Teile laufen ggf. noch zu Ende) | – |
| 1 | Pilotdaten | Referenzgebiet festlegen; Fotos dort vervollständigen (vorhandene Teile wiederverwenden); Manifest je Fassade | **Nutzer wählt Referenzgebiet** | 0,5 Sitzung, 0 € |
| 2 | Merkmale-Pilot | Schlankes DNA-Schema; 200 geschichtete Gebäude; Haiku vs. Sonnet vs. Handlabels; Kosten pro Gebäude gemessen | API-Key; **Nutzer entscheidet Modell/Kaskade** | 1 Sitzung, ~1–3 $ |
| 3 | Renderer-Basis (parallel zu 2) | Neutrales Tageslicht + Tone-Mapping, Baumarten-Modelle (+ Baumkataster), Wasser-Shader, Dachmaterialien, Benchmark-Posen + Performance-Messung | – | 2–4 Sitzungen, 0 € |
| 4 | Typologie + 5 Testbausätze | Familienhierarchie aus Pilotmerkmalen; 5 Bögen (ChatGPT); Import + automatische Prüfung; parametrischer Fassadengenerator v1 (Achsen, Geschosse, EG, Gesims, Farbe) | **Nutzer erzeugt 5 Bögen und prüft im Viewer** | 2–3 Sitzungen |
| 5 | Referenzquartier-Benchmark | Vorher/Nachher, Metriken, Qualitätsklassen, Landmarken des Gebiets (erste Fotofassaden) | **Freigabe zur Skalierung** | 1–2 Sitzungen |
| 6 | Skalierung | Fehlende Phase-1-Teile (nur diese), stadtweiter Merkmalslauf mit Kaskade, weitere Bausätze nach gemessener Abdeckung, Lückenkarte + optionaler Fotospaziergang | Budget ≤ 25 $ | mehrere Sitzungen + Nutzerzeit für Bögen |
| 7 | Landmarken & Feinschliff | Individuelle Fassaden, belegte Geometriekorrekturen, Regressionstests | – | fortlaufend |
| 8 | Plattform | Regionale Konfiguration, Datenadapter, Export | erst nach überzeugendem Frankfurt | später |

## 4. Vorschlag Referenzgebiet und 200er-Stichprobe

- **Gebiet A (Hauptvorschlag), ca. 600 × 500 m:** Hauptwache – Zeil (West) – Paulskirche – Römerberg – Neue Altstadt – Dom – Mainkai / Eiserner Steg. Enthält: Fachwerk-Rekonstruktionen, Historismus, viel 50er-Wiederaufbau, 60er/70er (Zeil), moderne Bauten, Kirchen, Landmarken, Main, Bäume. Fehlt: Glashochhäuser und Gründerzeit-Wohnstraßen.
- **Gebiet B (Ergänzung, klein):** Taunusanlage / Bankenviertel (Hochhäuser, Park) oder Kaiserstraße / Bahnhofsviertel (Gründerzeit).
- **Stichprobe 200:** zu ~70 % aus A + B, Rest geschichtet aus der übrigen Innenstadt (Westend, Sachsenhausen, Bahnhofsviertel), nach heutiger Stilfamilie, Höhe, Fotoqualität und „ohne brauchbares Foto“. Vorhandene Daten aus Smoke, s0 und s6 decken Teile davon bereits ab.

## 5. Fortsetzung von Phase 1 (nach Freigabe, in einem neuen Chat)

1. Prüfen, welche Teile s1–s5/s7 fertig geworden sind (Release-Assets `facphotos-<k>.tar`).
2. Nur für das Referenzgebiet fehlende Gebäude nachholen (gezielter Teil-Lauf), nicht stadtweit.
3. Manifest je Fassade ergänzen; stadtweite Restläufe erst in Phase 6, höchstens 2–3 parallel.

## 6. Was der Nutzer selbst tun muss

1. Referenzgebiet bestätigen oder ändern.
2. Secret `ANTHROPIC_API_KEY` anlegen (Guthaben ~25 $).
3. Nach dem Merkmale-Pilot: Modell/Kaskade freigeben.
4. 5 Test-Bögen in ChatGPT erzeugen, später die weiteren Bögen.
5. Freigabe nach dem Referenzquartier-Benchmark.
6. Optional: Fotospaziergang für priorisierte Lücken.
