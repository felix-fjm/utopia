# GeospatialAI – Technischer Review und Überarbeitung der Entwicklungsroadmap

**Stand:** 11. Dezember 2026  
**Adressat:** Implementierungsagent / Claude Code  
**Status:** Externer Architektur- und Planungsreview zur kritischen Prüfung, keine unmittelbare Implementierungsanweisung

## 0. Auftrag an den Implementierungsagenten

Bewerte die folgenden Vorschläge gegen den tatsächlich vorhandenen Quellcode, die vorhandenen Geodaten, den aktuellen Renderer und den bereits begonnenen Phase-1-Lauf. Übernimm Vorschläge nicht blind. Identifiziere, was bereits implementiert ist, was technisch sinnvoll ergänzt werden kann, welche Änderungen unverhältnismäßig aufwendig wären und welche Annahmen nicht zutreffen. Erhalte sämtliche brauchbaren Ergebnisse des bisherigen Laufs. Erstelle anschließend eine konsolidierte Roadmap mit Abhängigkeiten, Prioritäten, Entscheidungspunkten, konkreten Deliverables, Aufwand und offenen Fragen. Beginne bis zur Freigabe weder einen neuen stadtweiten Batchlauf noch einen größeren Umbau.

## 1. Ausgangslage und Zielbild

Der bestehende frei befliegbare Frankfurter Stadtprototyp nutzt nach den vorliegenden Screenshots und der Planbeschreibung hessische Geobasisdaten (ALKIS, LoD2, Orthofotos) sowie OSM-Informationen. Bereits sichtbar sind Main, Brücken, Stadtstruktur, Gebäudevolumen, Fassadentexturen, Vegetationsplatzhalter und verschiedene Beleuchtungsmodi. Die aktuelle Planungsrichtung kombiniert Mapillary/Panoramax-Fotos, multimodale Merkmalsextraktion, etwa 200 Fassadenvorbilder, generierte modulare Bausätze, einen prozeduralen Fassadengenerator und individuelle Landmarken. Google bleibt ausgeschlossen. Zielhardware ist das MacBook Pro M5 Pro mit 48 GB Unified Memory; die iPhone-Optimierung ist nicht mehr primär.

Kurzfristig soll ein visuell überzeugendes, geometrisch kontrollierbares Frankfurt entstehen. Langfristig soll die zugrunde liegende Technologie auch für andere Städte und verschiedene B2B-Anwendungen nutzbar sein (Architektur, Immobilienentwicklung, Stadtplanung, Simulation, Tourismus, historische Visualisierung). Die Kernleistung ist eine automatisierbare Real-World-Reconstruction-and-Rendering-Pipeline, nicht das manuelle Erstellen eines einzelnen Stadtmodells.

**Leitprinzip:** Beobachtete Realität hat Vorrang vor statistischer Schätzung. Fotorealismus und tatsächliche Übereinstimmung mit der Realität sind zwei unterschiedliche Qualitätsdimensionen. Geometrie, Gebäudeidentität und Herkunft der Informationen sollen erhalten bleiben. KI-Arbeit möglichst offline durchführen; interaktive Ansichten sollen primär aus persistenten, wiederverwendbaren Assets gerendert werden.

## 2. Visuelle Bestandsaufnahme und Prioritäten

Die drei Screenshots (ca. 220 m, 154 m und 58 m Flughöhe) zeigen eine brauchbare räumliche Grundlage, aber auch folgende offensichtliche visuelle Schwächen:

| Komponente | Beobachtung | Empfehlung |
|---|---|---|
| Stadtstruktur / Gebäudevolumen | Bereits erkennbar; tatsächliche Genauigkeit nicht geprüft | Vorhandene Geometrie erhalten, Fehler gezielt verifizieren |
| Fassaden | Stark repetitiv; Fensterraster, Farb- und Materialverteilung oft synthetisch | Fotografisch informierte, parametrische Fassaden |
| Hochhäuser | Generische, teils zufällig wirkende Fenster- und Rastertexturen | Eigene Typologie für Curtain Walls, Rasterfassaden und markante Türme |
| Dächer | Unscharfe oder wenig differenzierte Flächen | Dachmaterialien, orthofotobasierte Zuordnung, selektive Dachaufbauten |
| Vegetation | Auffällige polygonale Platzhalter | Reale Baumpositionen, Arten-/Größenklassen, instanzierte 3D-Assets |
| Straßen / Plätze | Dunkle, verwaschene Orthofotos | Semantische Oberflächen und plausible Bordsteine, Markierungen, Pflaster |
| Wasser | Repetitive, unnatürliche Textur | Physikalisch plausibler Wasser-Shader |
| Beleuchtung | Stark eingefärbte Golden-Hour-Ansicht, wenig natürlich wirkende Licht-/Schattenverteilung | Neutraler Tageslicht-Baseline-Modus, korrekte Beleuchtung und Farbverarbeitung |

Die Fassadenpipeline ist richtig, aber nicht der einzige wesentliche Realismushebel. Vegetation, Licht, Wasser und Bodenflächen sollten früh in einem kleinen Referenzgebiet gemeinsam verbessert werden. Nicht erst alle Fassaden Frankfurts erzeugen und danach den restlichen Renderer überarbeiten.

## 3. Phase 1: Fotografische Datenerhebung und Sichtbarkeitsprüfung

Den aktuellen Ansatz mit Mapillary und Panoramax grundsätzlich beibehalten. Je Gebäude und relevanter Fassadenseite zunächst großzügig 4–6 geeignete Bildkandidaten suchen; die Zahl anhand realer Abdeckung und API-Kosten variabel halten. Entfernte Bilder können geeigneter sein als nahe Bilder.

### 3.1 Geometrische Zuordnung

- Gebäudestabile IDs und separate Fassaden-IDs aus der tatsächlichen LoD2-Geometrie ableiten; Koordinatensysteme und Kameraorientierung konsistent umrechnen.
- Kameraposition, Blickrichtung, Sichtfeld, Entfernung, Winkel zur Wandnormalen, projizierte Pixelauflösung und Fassadenanteil berücksichtigen. Bei Panoramen das relevante Sichtsegment extrahieren.
- Sichtbarkeit mittels Raycasting gegen die Gebäudestruktur prüfen; Verdeckung durch Bäume, Fahrzeuge und andere Objekte ergänzend über Bildsegmentierung oder Qualitätsbewertung erkennen. LoD2 allein bildet solche Verdeckungen nicht vollständig ab.
- Kandidaten nach Qualität, Sichtwinkel, Schärfe, Verdeckungsgrad, Aktualität und Übereinstimmung mit dem Zielgebäude bewerten. Falschzuordnungen sind besonders kritisch.
- Kameraposen sind nicht immer präzise genug. Fassadengrenzen und Projektionsgeometrie bei Bedarf bildgestützt nachjustieren. Homographien eignen sich primär für annähernd planare Fassaden; Erker, Balkone und starke Perspektivverdeckungen separat behandeln.
- Eine 512-px-Vorschau für Stil- und Grobklassifikation erzeugen, hochauflösende Originale bzw. zulässige Referenzen behalten und Detailausschnitte bei Bedarf nutzen. Seitenverhältnis erhalten; keine erzwungene Verzerrung auf 512 × 512.

### 3.2 Persistenz, Wiederaufnahme und Nachvollziehbarkeit

Vor Fortsetzung des aktuellen Laufs prüfen, ob Skripte, Rohdaten, abgeleitete Ausschnitte und Statusdaten bereits dauerhaft gespeichert sind. Keine vorhandenen Ergebnisse unnötig neu herunterladen oder analysieren.

Empfohlen wird ein idempotenter, inkrementeller Workflow mit persistentem Manifest (z. B. SQLite/PostgreSQL oder vorhandenes robustes Format), stabilen IDs, pro Fassadenseite gespeicherten Zuständen, Quell-IDs, Aufnahmezeit, Kamera-Metadaten, Lizenz, Hash, Qualitätswert, Fehlerstatus und Pipeline-Version. Erfolgreich verarbeitete Einheiten überspringen, fehlgeschlagene gezielt wiederholen, unvollständige Dateien validieren. Rate Limits, Retries mit Backoff, atomare Dateischreibvorgänge, regelmäßige Checkpoints und kontrollierte Unterbrechung berücksichtigen. Erlaubte Speicherung und API-Nutzung je Quelle separat prüfen.

**Deliverable:** Wiederaufnehmbarer Pilotlauf mit sichtbarer Abdeckung, Qualitätsverteilung, Kosten und Fehlerkategorien. Bestehende Phase-1-Daten zuerst inventarisieren, dann gezielt ergänzen.

## 4. Phase 2: Merkmalsextraktion und Modellbewertung

Den geplanten 200-Gebäude-Test mit Handlabels und Haiku/Sonnet-Vergleich (Budgetobergrenze 25 USD) beibehalten. Die Stichprobe möglichst repräsentativ nach Baustil, Gebäudetyp, Fotoqualität, Verdeckung, Höhe und Stadtgebiet stratifizieren. Hochhäuser, historische Fassaden, Nachkriegsbauten, Neubauten und Fälle ohne brauchbare Bilder explizit berücksichtigen.

- Strukturierte, maschinenvalidierbare JSON-Ausgaben statt Freitext; Schema und erlaubte Werte vor dem Batchlauf festlegen. Unbekannte Werte als `null` speichern, nicht erfinden.
- Modelle auf denselben Eingaben vergleichen; Erkennungsqualität pro Merkmal, Fehler bei Gebäudezuordnung, Kosten je Gebäude, Laufzeit, Anteil unbrauchbarer Fotos und Anteil notwendiger Nachprüfung messen.
- Modellkaskade erwägen: kostengünstiges Modell für einfache Fälle, stärkeres Modell für Widersprüche, hohe Relevanz oder geringe Datenqualität, manuelle Prüfung für kritische Restfälle. Selbstberichtete Konfidenz ist nicht automatisch kalibriert; anhand Handlabels und Bildübereinstimmung bewerten.
- Fensterachsen, Geschosse und Fensterpositionen möglichst durch geometrische Rasteranpassung, Objektdetektion oder klassische Bildverarbeitung ergänzen, statt ausschließlich ein VLM zählen zu lassen. Erst testen, ob der Zusatzaufwand im gegebenen Datensatz einen messbaren Vorteil bringt.
- Fotoauswahl bereits geometrisch vorsortieren; das VLM nur innerhalb brauchbarer Kandidaten entscheiden lassen. Mehrere Ansichten zur Konsistenzprüfung nutzen.
- Kosten des stadtweiten Laufs aus tatsächlich gemessenen Tokenmengen, Bildern, Wiederholungen und Modellkaskade hochrechnen. Die bisherige Laufzeitannahme von bis zu 24 h ist zu messen, nicht garantiert. Batch-API und aktuelle Preismodelle bei Eignung prüfen.
- Modell- und Prompt-Version, Eingabefotos, Rohantwort und normalisierte Merkmale versionieren, damit Ergebnisse reproduzierbar bleiben.

**Freigabepunkt:** Nutzer entscheidet nach Vergleich der 200 Gebäude über Modellkaskade, Qualitätsgrenzen und Kostenrahmen; kein stadtweiter VLM-Lauf vor belastbarem Schema und Pilotbefund.

## 5. Zentrales Datenmodell: Architectural DNA

Die Fassaden nicht als bloße Textur-IDs verwalten, sondern als gebäude- und fassadenspezifische parametrische Beschreibungen. Gebäudeweite Attribute (Typologie, Nutzung, Dach) von wand- bzw. abschnittsspezifischen Attributen (Fensterachsen, Eingänge, Material, Farbe) trennen. Die folgende Struktur ist ein Vorschlag, kein Zwang zur Migration des bestehenden Formats:

```json
{
  "building_id": "example-building",
  "facade_id": "example-facade",
  "typology": {"period": "1880-1914", "family": "historicist", "subtype": "neo_renaissance"},
  "layout": {"floors": 5, "window_axes": 7, "floor_heights_m": [4.1, 3.4, 3.3, 3.2, 3.0], "symmetry": true},
  "materials": {"wall": "plaster", "wall_color": "#D8C6AE", "ornament": "red_sandstone"},
  "elements": {"window_type": "tall_double_sash", "cornice": "ornate", "ground_floor": "retail", "balconies": true},
  "evidence": {"window_axes": {"status": "observed", "source_ids": ["photo-id"], "confidence": 0.87}, "period": {"status": "inferred", "source_ids": []}}
}
```

Alle Werte im Beispiel sind illustrativ. Zusätzlich sollten Fassadenabschnitte, tatsächliche Fensterpositionen, unregelmäßige Abstände, Erker, Balkone, Gebäudeecken, Eingänge, Sockel, Giebel und Brandwände darstellbar sein. Nicht jedes Merkmal muss bereits im MVP implementiert werden. Wichtig ist, dass das Schema ohne vollständigen Umbau erweiterbar ist.

Konfidenz und Herkunft möglichst pro Merkmal speichern, nicht nur pauschal pro Gebäude. Unterscheide mindestens `observed`, `reconstructed`, `inferred`, `unknown` und bei visuellen Ergänzungen `synthetic`. Verknüpfe Originalreferenzen, Transformationsschritte und Asset-Versionen. Gebäudewerte wie Baujahr aus aggregierten Zensusdaten nur als statistischen Prior verwenden; nicht als gesicherte Einzelhausinformation behandeln.

## 6. Fotolücken und Landmarkenpriorisierung

Die geplante Lückenliste mit optionalem Fotospaziergang ist sinnvoll. Nicht jede fehlende Fassade ist gleich wichtig. Priorität nach Sichtbarkeit von Hauptstraßen, touristischer Relevanz, Skyline-Bedeutung, typischen Flug-/Kamerarouten, Nähe zu Referenzprojekten und Unsicherheit wählen. Eine Karte mit gebündelten Fotostandorten und Blickrichtungen ist nützlicher als eine Liste aller Lücken.

Eigene Fotos möglichst mit Standort, Blickrichtung, ausreichender Auflösung und mehreren Blickwinkeln aufnehmen; rechtliche Rahmenbedingungen sowie Personen-/Kennzeichenschutz beachten. Eigene Fotos können unabhängig von einer Veröffentlichung direkt in die Pipeline aufgenommen werden, sofern dies zum Projekt passt. Eine Veröffentlichung bei Mapillary ist optional und keine technische Voraussetzung, wenn die lokale Ingestion eigene Fotos unterstützt.

Landmarken (bisher 30–50 geplant) gesondert priorisieren. Nicht nur historische Gebäude, sondern auch charakteristische Skyline-Hochhäuser, Brücken und markante öffentliche Gebäude berücksichtigen. Bei Landmarken stimmt möglicherweise die grobe LoD2-Geometrie nicht mit der tatsächlichen Bauform überein; individuelle Geometriekorrekturen können wichtiger sein als eine bessere Textur. Nur belegte Korrekturen als solche kennzeichnen.

## 7. Fassadenbibliothek: Hierarchische Grammatik statt isolierter Tapeten

Die Idee, jedes Muster an einem realen Frankfurter Referenzhaus zu orientieren, ist gut. Die Zahl von etwa 200 Mustern sollte jedoch eine offene Zielgröße sein und nicht vor dem Pilotversuch festgeschrieben werden. Statt 200 unabhängig voneinander aufgebauter Komplettsets wird eine hierarchische, kombinierbare Architekturtypologie empfohlen.

Beispielhafte Familien (gegen lokale Bestandsdaten prüfen):

| Familie | Mögliche Untertypen |
|---|---|
| Historischer Bestand | Fachwerk, verputztes Fachwerk, klassizistische Bürgerhäuser |
| Historismus / Gründerzeit | Neorenaissance, Neobarock, neugotische Elemente, Sichtbackstein, Sandstein, Putz |
| Jugendstil / Reformarchitektur | Florale Ornamente, Erker, reduzierte historistische Formen |
| Zwischenkriegszeit | Neues Frankfurt, Siedlungsbau, Backsteinexpressionismus, traditionelle Wohnbauten |
| Wiederaufbau / Nachkriegsmoderne | Rasterfassaden, schlichter Putz, Beton, Geschäftshäuser |
| Zeitgenössische Architektur | Klinker, Putz, große Fenster, moderne Wohnanlagen |
| Hochhäuser / Gewerbe | Glasfassade, Natursteinraster, Pfosten-Riegel, Beton, Metall |

Eine Fassadengrammatik bestimmt Struktur und erlaubte Kombinationen. Wiederverwendbare Komponenten enthalten Wandmaterial, Fenstertyp, Einfassung, Sockel, Gesims, Dachkante, Tür, Erdgeschossmodule usw. Farbe, Geschosszahl, Fensterachsen und Abstände werden soweit beobachtet individuell gesetzt. Nicht wahllos kombinieren: Stil-, Maßstabs- und Materialkompatibilität muss durch Regeln gesichert sein.

30–50 Grundgrammatiken mit Varianten wären eine mögliche Alternative zu 200 separaten Bausätzen, aber noch keine validierte Zielzahl. Zuerst 5 repräsentative Muster und Sonderfälle testen; anschließend Abdeckung und Fehlerverteilung messen. Erst danach entscheiden, wie viele Typologien, Varianten und individuelle Texturen nötig sind. Die Bibliothek so strukturieren, dass weitere Regionen zusätzliche Module und Regeln statt eines kompletten Neubaus benötigen.

## 8. Bausatzgenerierung und Asset-Qualität

Das bestehende Layout (nahtlos kachelbare Wand, Fenster, Fensterachse, Gesims, 2–3 Erdgeschossmodule, Ecke/Dachkante, Gesamtansicht) als Pilot beibehalten. Folgende Ergänzungen prüfen:

- Pro Modul fixe Layout-Slots, Metadaten und physische Referenzmaße; Maße aus beobachteten Gebäudeparametern oder ausdrücklich gekennzeichneten Typwerten ableiten.
- Möglichst frontale, orthografische, neutral beleuchtete Oberflächen ohne fest eingebrannte Schlagschatten, Glanzlichter und Perspektivverzerrung.
- Magenta-Hintergrund nur als praktische Freistellungshilfe verwenden; nach Segmentierung auf Farbsäume, Löcher und Alpha-Artefakte prüfen. Alternative: direkte Masken oder kontrollierter einfarbiger Hintergrund.
- Wandmaterial und dekorative Bauteile getrennt halten. Farbanpassung selektiv über Materialmasken; Glas, Sandstein und Ornamente nicht versehentlich zusammen einfärben. In linearem Farbraum arbeiten; aus Fotos geschätzte Farbe ist wegen Beleuchtung und Weißabgleich unsicher.
- Automatische Prüfung auf Layouttreue, Auflösung, Seitenverhältnis, nahtlose Kachelung, plausible Fensterproportionen, Maßstab, Masken und Kompatibilität. Fehlerhafte Assets automatisch markieren und gezielt regenerieren, nicht ungeprüft stapelweise übernehmen.
- 5 Testbausätze zuerst im Renderer beurteilen, dann Prompt- und Layout-Spezifikation festschreiben. Manuelle ChatGPT-Erzeugung für die erste kleine Serie ist akzeptabel. Für die spätere Skalierung eine zulässige API-basierte oder lokale Generierung mit Job-Queue, Prompt-Versionen, Kostenlimit und Qualitätsprüfung evaluieren. Keine inoffizielle Automatisierung der ChatGPT-Oberfläche oder Umgehung von Nutzungslimits voraussetzen.
- Wiederverwendbare hochwertige kommerziell nutzbare Assets und prozedurale Materialgeneratoren ebenfalls prüfen; generative KI nicht für Komponenten einsetzen, die klassisch zuverlässiger und günstiger erzeugbar sind.

## 9. Physikalisch basierte Materialien und Fassadengeometrie

Für Luftansichten können flache, individuell zusammengesetzte Fassadentexturen ausreichen. Für die 58-m-Ansicht und spätere Straßenperspektiven werden fehlende Tiefe, Reflexionen und Schatten sichtbar. Deshalb PBR und detailabhängige Geometrie früh testen.

| Materialkanal | Zweck |
|---|---|
| Base Color / Albedo | Möglichst beleuchtungsfreie Materialfarbe |
| Normal Map | Kleine räumliche Strukturen |
| Roughness | Reflexionsschärfe / Oberflächenrauheit |
| Metallic | Metallische Materialien, nicht pauschal Glas |
| Height / optional Parallax | Kleinere Vertiefungen und Erhebungen |
| Emissive | Optionale Nachtbeleuchtung |
| Masken | Trennung von Glas, Stein, Putz, Metall, Ornamenten |

Normal-, Roughness- und Height-Maps können aus Fotos oder generierten Albedos geschätzt werden, sind aber ohne Messung keine physikalisch verifizierten Materialparameter. Zunächst materialklassenbasierte Werte und einfache Normalmaps verwenden. Beleuchtung aus dem Bild möglichst entfernen, um doppelte Schatten zu vermeiden.

Fensterlaibungen, Gesimse, Erker, Balkone und größere Dachaufbauten bei Bedarf als tatsächliche Geometrie oder instanzierte Module abbilden. Glasreflexionen und glaubwürdige Hochhausfassaden über Materialshader statt zufällig eingefärbte Fensterraster lösen. Gebäudesilhouetten und amtliche Geometrie nicht durch unbelegte Ergänzungen überschreiben; zusätzliche Geometrie kennzeichnen.

LOD-Konzept: weit entfernt vereinfachte oder gebackene Fassaden; im mittleren Bereich modulare PBR-Oberflächen; nah ausgewählte geometrische Details. Textur- und Geometriedetails abhängig von projizierter Bildschirmgröße priorisieren.

## 10. Vegetation als früher paralleler Qualitätsstrang

Die Bäume sind aktuell ein besonders auffälliger Schwachpunkt. Ein früher Austausch der Low-Poly-Platzhalter kann den gesamten Eindruck stärker verbessern als die Erweiterung von 50 auf 200 Fassadenmuster.

- Frankfurter Baumkataster als zusätzliche Quelle evaluieren (insbesondere öffentliche Bäume, Kronendurchmesser und weitere tatsächlich vorhandene Attribute). Abdeckung, Lizenz und maschinenlesbaren Zugriff prüfen. Fehlende Privatbäume ggf. aus Luftbildern/LiDAR und OSM ergänzen; geschätzte Positionen markieren.
- Mit einer kleinen Bibliothek regional plausibler Baumarten starten (z. B. Platane, Linde, Ahorn, Rosskastanie, Eiche, Pappel; tatsächliche Verteilung aus Daten ableiten). Zielgröße 10–20 Arten ist ein Vorschlag, nicht Voraussetzung des Piloten. Mehrere Varianten pro Art, plausible Höhen-/Kronenverhältnisse, deterministische Rotation und Skalierung.
- GPU-Instancing, LODs, vereinfachte entfernte Kronen bzw. Impostors, sparsames Blattmaterial und Schatten-LOD einsetzen. Keine individuelle schwere Baumgeometrie für jeden Baum laden.
- Perspektivisch Jahreszeiten, Wind und zusätzliche Sträucher; zunächst neutrales Sommerlaub und stabile Performance.

## 11. Straßen, Boden, Dächer, Wasser und Beleuchtung

Diese Komponenten als eigenständige Arbeitspakete in die Roadmap aufnehmen. Nicht sämtliche Details vor dem ersten Pilot fertigstellen, aber die auffälligsten Defizite gemeinsam beheben.

| Bereich | Konkreter Ansatz |
|---|---|
| Straßen | OSM-/amtliche Straßenflächen und Luftbild als Geometrie-/Farbprior; PBR-Asphalt, plausible Fahrbahnmarkierungen, Kreuzungen |
| Gehwege / Plätze | Semantische Materialflächen, Pflaster, Bordsteine und soweit belegt Gehwegbreiten |
| Grünflächen | Gras-/Bodenmaterialien, Wege, Parks, Uferbereiche; Orthofoto-Farbe als Referenz |
| Dächer | Dachtypen aus LoD2, passende Ziegel/Schiefer/Kies/Metall, selektive belegte Dachaufbauten |
| Main | Wasserfläche aus Geodaten; maßstäbliche Wellen/Normalmaps, Fresnel, Reflexionen und Lichtglanz, korrekte Uferabgrenzung |
| Licht | Neutraler Tageslicht-Referenzmodus; geografisch plausibler Sonnenstand, HDR-/Environment-Lighting, Schatten und Tone Mapping |
| Atmosphäre | Plausible Himmelsfarbe und Luftperspektive; Golden Hour und Nacht später konsistent ergänzen |
| Stadtmobiliar | Instanzierte Lampen, Bänke, Ampeln, Fahrzeuge; beobachtete und dekorative Platzierung trennen |

Orthofotos nicht einfach komplett ersetzen: Sie enthalten wertvolle reale Informationen zur Flächennutzung und Struktur. Selektive semantische Überlagerung und Materialverbesserung testen. Eingebrannte Luftbildschatten sind bei dynamischer Beleuchtung zu berücksichtigen.

## 12. Individuelle Fassaden und Qualitätsklassen

Drei Qualitätsstufen für die spätere Nutzung sind sinnvoll:

| Stufe | Bedeutung |
|---|---|
| A – Reconstructed | Individuelle fotografische Rekonstruktion; reale Details soweit sichtbar erhalten, ergänzte Teile separat kennzeichnen |
| B – Observed & Generated | Fotobasierte Merkmale und Anordnung; prozedural/generativ ergänzte Oberflächen und Details |
| C – Inferred | Plausible Schätzung aus Gebäudeform, Nutzung, statistischem Baualter, Nachbarschaft und regionalen Regeln |

Die Klassifizierung sollte nach Fassadenseite und Merkmal differenzierbar sein. Stufe A ist keine Garantie für Vermessungsgenauigkeit. Auch dort bleiben verdeckte Details unbekannt oder synthetisch. Landmarken möglichst anhand mehrerer entzerrter Fotos rekonstruieren, Fotofassaden auf die tatsächliche Wand mappen und Fensterpositionen erhalten. KI-Inpainting zur Entfernung von Bäumen, Fahrzeugen und Verdeckungen erzeugt plausible Hypothesen; Originale und Masken der ersetzten Bereiche erhalten. Aus verschiedenen Ansichten beobachtbare Flächen haben Vorrang gegenüber Inpainting.

## 13. Performance, Streaming und langfristige Skalierung

Das MacBook als primäre Zielplattform ist sinnvoll, rechtfertigt aber keine unbeschränkte Asset-Komplexität. Unified Memory wird auch vom Betriebssystem und anderen Anwendungen genutzt; tatsächliche GPU-/Speicherbudgets und die Browser-/Engine-Limits müssen gemessen werden.

- Bestehenden Stack prüfen; keinen Engine-Wechsel allein aufgrund dieses Reviews. Falls Three.js eingesetzt wird: InstancedMesh, Material-/Texturatlanten, KTX2/Basis Universal, Mipmaps, Frustum-Culling und ggf. WebGPU als separat getestete Option.
- Wiederverwendbare Komponenten nicht pro Haus duplizieren. Räumliches Tiling, Kamera-abhängiges LOD, Sichtbarkeitsprüfung, Streaming und Cache-Eviction; nicht die ganze Stadt gleichzeitig in voller Qualität laden.
- Orthofoto-/Geodaten-Streaming mit dem vorhandenen System abstimmen. Stabile deterministische Asset-Zuordnung verhindern, dass Häuser beim erneuten Laden anders aussehen.
- LOD-Budgets nach Bildschirmgröße, Kameraentfernung und Sichtbarkeit; für Landmarken selektiv höhere Priorität.
- GPU-Upload, Draw Calls, CPU/GPU-Framezeit, Speicherverbrauch, Ladezeit und Bildqualität messen. Zielwerte für Referenzauflösung und Framerate erst nach Baseline festlegen; z. B. 30 FPS als Mindestziel und 60 FPS als Wunschziel unter konkret definierten Bedingungen diskutieren.

**Speicherbeispiel:** 5.000 Gebäude × 4 individuelle Fassaden × 2.048² Pixel × 4 Bytes × 4/3 für Mipmaps ≈ 416,7 GiB unkomprimierte RGBA-Texturen. Bei 4:1 Kompression ≈ 104,2 GiB, bei 8:1 ≈ 52,1 GiB. Weitere Materialkanäle und Geometrie sind nicht enthalten. Das ist eine illustrative Obergrenze ohne Wiederverwendung oder Streaming, kein gemessener Bedarf des aktuellen Renderers. Eine modulare Assetbibliothek ist daher wesentlich.

Langfristig regionale Parameter, Datenanbieter und Assetbibliotheken vom Kernrenderer entkoppeln. Für weitere Städte sollen neue Datenadapter und regionale Stilregeln genügen, soweit Datenqualität und Geometrie vergleichbar sind. Persistente Assets und Geotiles später über API/SDK bzw. einen Szeneneditor bereitstellen.

## 14. Qualitätssicherung und belastbare Freigabepunkte

Vor stadtweitem Ausbau ein kleines, repräsentatives Referenzgebiet (Vorschlag: ca. 500 × 500 m, alternativ mehrere kleinere Teilgebiete für Altbau, Hochhaus und Mainufer) mit vollständiger Pipeline aufwerten. Auswahl mit dem Nutzer abstimmen. Die Größe ist kein zwingender Parameter.

- Reproduzierbare feste Kameraposen auf verschiedenen Höhen (z. B. 58, 154 und 220 m analog zu den Screenshots, zusätzlich Straßenebene falls relevant).
- Vorher/Nachher-Vergleich unter gleichem neutralem Tageslicht, gleicher Kamerapose und Auflösung.
- Fotografische Referenzen aus rechtmäßig nutzbaren Quellen und möglichst passende Aufnahmezeit, Perspektive, Jahreszeit berücksichtigen. Visuelle Vergleiche zu nicht identischen Kameraposen als qualitative Referenz behandeln.
- Getrennt messen: Fassaden-Zuordnung, Stil-/Materialtreffer, Fensterachsen-/Geschossfehler, erkennbare Landmarken, Fotorealismus, tatsächliche Identitätstreue, geometrische Abweichungen sowie zeitliche/räumliche Konsistenz beim Flug.
- Objektbezogene Testmetriken (z. B. exakte Trefferquote für Geschosse/Fensterachsen, mittlere absolute Zählabweichung), manuelle Bewertungen und Stichproben. Bildmetriken nur bei passenden, ausgerichteten Referenzen nutzen; keine einzelne KI-Bewertung als Beweis für Realitätstreue.
- Technische Regressionstests: fehlerhafte Zuordnungen, Texture-Seams, UV-Fehler, Farbsäume, Flackern, LOD-Übergänge, Ladezeit, Framerate und Speicherverbrauch.
- Freigabeschwellen und erlaubte Fehlerquote nach dem ersten Pilot gemeinsam festlegen. Eine subjektive Verbesserung allein reicht nicht für stadtweiten Batchlauf.

## 15. Datenrechte und kommerzielle Verwendbarkeit

Google bleibt vollständig außen vor. Trotzdem ist Open Data nicht automatisch frei von Pflichten. Mapillary, Panoramax, OSM, hessische Geobasisdaten, Baumkataster, Zensus und externe Assetbibliotheken jeweils mit ihren konkreten Nutzungsbedingungen, Datenlizenzen, API-Regeln und Attributionspflichten prüfen. Für Mapillary ist insbesondere CC BY-SA relevant; bei Panoramax die Bedingungen der konkret genutzten Instanz und Bilder. ODbL bei OSM-Daten und daraus abgeleiteten Datenbanken separat bewerten. Kommerzielle Nutzung kann zulässig sein, aber Share-Alike, Quellenangaben und Trennung von Daten/Assets können relevant werden. Die Rechtsfolgen generativer Ableitungen und die Nutzung externer VLM-/Bild-APIs sind gesondert zu prüfen; dieser Bericht gibt keine rechtliche Freigabe.

Originalreferenzen, extrahierte Merkmale, bearbeitete Fototexturen, generierte Assets, zugelieferte Bibliotheken und proprietären Code getrennt inventarisieren. Pro Asset Herkunft, Lizenz, Quellen-ID, Bearbeitung und Generierungsmodell dokumentieren. Auch Datenschutz, Bildrechte, Gesichter/Kennzeichen und vertragliche Datenverarbeitung bei externen APIs berücksichtigen. Quellnachweise nicht aus dem Viewer entfernen, sofern erforderlich.

## 16. Empfohlene überarbeitete Roadmap

Diese Reihenfolge ist ein Vorschlag; der Implementierungsagent soll sie anhand des tatsächlichen Repositories konkretisieren. Kleine unabhängige Arbeitspakete können parallel laufen, sofern sie keine kostenintensiven unfreigegebenen Jobs auslösen.

| Phase | Deliverable | Freigabe / Abhängigkeit |
|---|---|---|
| 0 – Checkpoint | Phase-1-Fortschritt inventarisiert und sicher wiederaufnehmbar; bestehende Architektur dokumentiert | Sofort; keine Daten löschen |
| 1 – Foto-Pilot | 200 repräsentative Gebäude, Kandidatenranking, Verdeckung, Entzerrung, Qualitätsmanifest | Vorhandene Fotos wiederverwenden |
| 2 – Merkmale & Schema | Architectural DNA, Handlabel-Vergleich, Modellkaskade, Kosten-/Qualitätsmessung | Nutzer entscheidet über Modelle und Schema |
| 3 – Lücken & Typologie | Priorisierte Lückenkarte, vorläufige Referenzmuster, Landmarkenliste | Fotospaziergang optional; kein globaler Fotobedarf als Blocker |
| 4 – 5 Testbausätze | Modulares Asset-Schema, fünf kontrollierte Bausätze, automatischer Import | Nutzer prüft Vorbilder, Bausatzqualität und Ergebnisse im Viewer |
| 5 – Renderer-Pilot | Parametrische Fassaden, grundlegendes PBR, ausgewählte 3D-Details; realistische Bäume, Licht, Wasser und Boden im Referenzgebiet | Bestehende Engine bevorzugen; kein kompletter Rewrite |
| 6 – Referenzquartier & Benchmark | Vergleichsbilder, Fehleranalyse, Qualitätsklassen, Performance und Kosten | Nutzerfreigabe vor Skalierung |
| 7 – Skalierung | Notwendige Typologien/Assets erweitern, automatisierte Qualitätskontrolle, freigegebener stadtweiter Foto-/VLM-Batch | Anzahl der Muster anhand gemessener Abdeckung bestimmen |
| 8 – Stadtweite Integration | Inkrementelle Fassadengenerierung, Streaming, Vegetation und weitere Oberflächen skalieren | Keine Duplikation bereits verarbeiteter Daten |
| 9 – Landmarken & Feinschliff | Individuelle Landmarken, ausgewählte geometrische Korrekturen, finale Stichproben und Regressionstests | Landmarken des Pilotgebiets ggf. schon früher |
| 10 – Plattformfähigkeit | Regionale Konfiguration, Datenadapter, Asset-/Tile-Export, optional interaktiver Szeneneditor | Erst nach belastbarem Frankfurt-Prototyp |

### Was sich gegenüber dem ursprünglichen Plan wesentlich ändert

- Phase 1 bleibt grundsätzlich erhalten, wird jedoch explizit inkrementell, geometrisch überprüfbar und ausfallsicher gestaltet.
- Stadtweite Analyse und Erzeugung von ca. 200 Bausätzen werden hinter einen vollständigen End-to-End-Piloten verschoben, statt sie vor der Qualitätsvalidierung fest einzuplanen.
- Die Fassadenbibliothek wird modularer und hierarchischer; eine belastbare Anzahl von Mustern ergibt sich aus dem Pilot.
- PBR, geometrische Fassadendetails, Vegetation, Licht, Straßen, Dächer und Wasser werden früh als eigene Qualitätsstränge integriert.
- Herkunft, Unsicherheit und Lizenzinformationen werden Teil des Datenmodells; Qualitätsprüfung und Performance werden messbar gemacht.
- Manuelle Nutzerarbeit wird auf Entscheidungen, Pilot-Assets und optional notwendige Fotos konzentriert. Die spätere Massengenerierung soll möglichst automatisiert werden.

## 17. Langfristiger Forschungsausblick – ausdrücklich nicht MVP-Pflicht

Die aktuelle prozedurale Lösung ist eine geeignete geometrisch kontrollierbare Basis für spätere neuronale Aufwertung. Denkbare Erweiterungen: geografisch konditionierte Bild-/Materialgeneration, geometriekonditioniertes Diffusions-Postprocessing, cross-view-konsistente Texturrekonstruktion, lokale Gaussian-Splatting-Repräsentationen für komplexe Vegetation und Fassadendetails, hybride Mesh-/Gaussian-Renderer und Relighting. Bestehende Geometrie und Objektidentitäten für Kollision, Planung, Editierbarkeit und Messbarkeit erhalten.

Gaussian Splatting ist keine Voraussetzung für das aktuelle Produkt und stellt keine automatische Lösung für fehlende reale Beobachtungen dar. Skalierung, Speicher, Beleuchtungsänderungen, Editierbarkeit und verdeckte Bereiche erfordern eigene Lösungen. Keine grundlegende neuronale Neuentwicklung, bevor der klassische Renderer und die Datenpipeline überzeugen. Der langfristige Wettbewerbsvorteil könnte gerade in der Kombination aus geospatialer Rekonstruktion, regionaler Typologie, kontrollierter generativer Ergänzung, Datenprovenienz und effizientem Rendering liegen.

## 18. Erwartete Rückmeldung des Implementierungsagenten

Bitte zunächst ausschließlich analysieren und eine überarbeitete Roadmap vorschlagen. Die Antwort soll enthalten:

1. Inventar und Speicherorte des bisherigen Phase-1-Fortschritts, Status laufender Prozesse, Wiederaufnahmemöglichkeit und bekannte Datenlücken.
2. Kurze Beschreibung der tatsächlichen aktuellen Architektur, der vorhandenen Geometrie-/Fassaden-/Materialpipeline und des Renderers.
3. Bewertung der Vorschläge je Arbeitspaket: bereits vorhanden / übernehmen / modifizieren / verschieben / verwerfen, jeweils mit konkreter Begründung.
4. Überarbeitete Phasen mit konkreten Ergebnissen, Abhängigkeiten, grober Aufwands- und Kostenschätzung, Testkriterien und klaren Nutzerfreigaben.
5. Empfohlene Auswahl für den 200-Gebäude-Pilot und das Referenzgebiet; Alternativen, wenn ein Gebiet nicht alle relevanten Typologien enthält.
6. Entscheidungsvorschlag, ob und wie Phase 1 nach Freigabe fortgesetzt werden soll, ohne bereits gesammelte Daten unnötig erneut zu verarbeiten.
7. Klare Liste der wenigen Entscheidungen und Aufgaben, die der Nutzer wirklich selbst übernehmen muss. Möglichst viel reproduzierbar automatisieren.

## 19. Referenzpunkte zur Verifikation

- Mapillary API / Dokumentation: https://www.mapillary.com/developer/api-documentation
- Panoramax: https://panoramax.fr/ und https://docs.panoramax.fr/
- Hessische Geobasisdaten: https://gds.hessen.de/
- Frankfurter Geoportal / Baumkataster: https://geoportal.frankfurt.de/baumkataster
- OpenStreetMap-Lizenzhinweise: https://www.openstreetmap.org/copyright
- Zensus 2022: https://www.zensus2022.de/
- Anthropic Batch Processing: https://platform.claude.com/docs/en/build-with-claude/batch-processing
- Three.js (falls im Repository eingesetzt): https://threejs.org/docs/ (InstancedMesh, KTX2Loader, PBR-Materialien)
- Optionale spätere Forschung: https://research.nvidia.com/labs/toronto-ai/texfusion/ und https://dekuliutesla.github.io/citygs/

Die Links dienen als technische Prüf- und Recherchepunkte, nicht als Nachweis, dass jede konkrete Ressource für das geplante kommerzielle Produkt freigegeben ist. Aktuelle Bedingungen vor Verwendung verifizieren.

---

**Review-Grenzen:** Dieser Bericht basiert auf dem übermittelten zehnphasigen Plan, den drei Screenshots und der vorangegangenen Architektur-Diskussion. Der tatsächliche Quellcode, konkrete Datenbestände, der laufende Prozess, die API-Kosten, die Bildabdeckung und die Performance wurden nicht inspiziert oder gemessen. Architekturvarianten, Zahlen und Prioritäten sind begründete Vorschläge zur Prüfung durch den Implementierungsagenten, keine Feststellungen über den Ist-Zustand des Repositories.
