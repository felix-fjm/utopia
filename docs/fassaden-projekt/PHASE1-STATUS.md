# Fassaden-Projekt – Phase 1 Status (pausiert)

Stand: 2026-12-11, ca. 03:10 MEZ; aktualisiert 2026-12-16 (alle Teile fertig). Phase 1 ist auf Wunsch des Nutzers **pausiert**. Nichts wurde gelöscht oder zurückgesetzt.

## Was Phase 1 macht

Für jedes ALKIS-Gebäude der Innenstadt (BBox lon 8.655–8.700, lat 50.100–50.122, 17 031 Gebäude ≥ 4 m):

1. Fassadenflächen = zusammengefasste gerade Abschnitte des ALKIS-Grundrisses (≥ 4 m), ohne Brandwände (Boden davor gehört zu einem anderen Gebäude). Traufhöhe aus den LoD2-Dachflächen hinter der Wand.
2. Fotokandidaten aus Mapillary (SfM-Pose) und Panoramax (GPS + Azimut). Filter: Kamera aufrecht (SfM-Roll/Pitch plausibel), Abstand 7–60 m, Blickwinkel zur Wandnormalen ≤ ~57°, ≥ 40 % der Wand im Bild und nicht durch andere LoD2-Gebäude verdeckt, ≥ 9 px/m.
3. Entzerrung jedes Fotos auf die Wandebene: frontal, echtes Seitenverhältnis, 20 px/m, max. 512 px; Hochhäuser nur die unteren 30 m.
4. Qualitätsprüfung des entzerrten Bildes: Geradheit (Anteil horizontal/vertikaler Kanten, Ausschluss < 0.32) und Himmel im oberen Rand (Abwertung).
5. Je Fassade die besten bis zu 4 Ausschnitte; Hauptfassade + bis zu 2 weitere Fassaden je Gebäude.

## Code (alles in `main` gepusht)

| Datei | Zweck |
|---|---|
| `tools/ffm/facphotos.mjs` | Phase-1-Skript (Kandidaten, Entzerrung, Qualität, Ausgabe) |
| `tools/ffm/fac-s0.mjs` … `fac-s7.mjs` | 8 parallele Teile, Gebäude mit `ALKIS-Index % 8 == k` |
| `tools/ffm/fac-smoke.mjs` | Test auf Altstadt/Zeil (alle Ausschnitte im Ergebnis-Branch) |
| `.github/workflows/ffm-data.yml` | Workflow `Frankfurt data`, Task-Eingabe = Skriptname; lädt `ffm-out/release/*` als Assets in das Release `ffm-data` hoch, Rest in Branch `ffm-<task>` |
| `tools/ffm/facade-schema.json` | Entwurf Merkmalsschema für Phase 2 (noch nicht final) |

Vorarbeiten (abgeschlossen, Grundlage): `tools/ffm/era.mjs`, `eraclass.py`, `era-truth-*.json` (~320 handbeschriftete Fotoausschnitte), Ergebnis `public/data/ffm2/facade.json` (Stilfamilie je Gebäude, live in Frankfurt 2).

## Ergebnisse und Speicherorte

| Teil | Status | Gebäude | davon mit Fotokandidaten | behaltene Ausschnitte | Speicherort |
|---|---|---|---|---|---|
| smoke | fertig | 471 | 302 | 1 003 | Release `ffm-data` → `facphotos-smoke.tar`; Branch `ffm-fac-smoke` (alle Ausschnitte) |
| s0 | **fertig** | 1 479 | 741 | 2 173 | Release `ffm-data` → `facphotos-0.tar` (27 MB); Branch `ffm-fac-s0` |
| s6 | **fertig** | 1 506 | 770 | 2 248 | Release `ffm-data` → `facphotos-6.tar` (29 MB); Branch `ffm-fac-s6` |
| s1 | fertig | 1 469 | 724 | 2 115 | `facphotos-1.tar`; Branch `ffm-fac-s1` |
| s2 | fertig | 1 524 | 809 | 2 481 | `facphotos-2.tar`; Branch `ffm-fac-s2` |
| s3 | fertig | 1 512 | 769 | 2 279 | `facphotos-3.tar`; Branch `ffm-fac-s3` |
| s4 | fertig | 1 482 | 757 | 2 177 | `facphotos-4.tar`; Branch `ffm-fac-s4` |
| s5 | fertig | 1 500 | 775 | 2 128 | `facphotos-5.tar`; Branch `ffm-fac-s5` |
| s7 | fertig | 1 498 | 743 | 2 128 | `facphotos-7.tar`; Branch `ffm-fac-s7` |
| **Summe s0–s7** | **komplett** | **11 970** | **6 088 (51 %)** | **17 729** | Release `ffm-data`, ~226 MB |

Inhalt jedes Tars: `crops/<alkis>_<fassade>_<k>.jpg`, `crops.json` (je Ausschnitt: Quelle mly/pnx, Bild-ID, Aufnahmedatum, Urheber, Lizenz, Abstand, Frontalität, px/m, Abdeckung, gültiger Anteil, Geradheit, Himmel, Score, Größe, m/px), `faces.json` (Geometrie aller Fassadenflächen des Teils, `used`-Flag). Die Branches enthalten zusätzlich `log.txt` und jede 40. Ausschnitt-Datei als Stichprobe.

Hinweis: Die Smoke-Daten stammen aus einer Version **vor** der Traufhöhen-Korrektur; s0/s6 nutzen die finale Version.

## Laufende Prozesse bei Pause (Nachtrag 16.12.: alle 8 Teile erfolgreich beendet, Phase-1-Grundlauf für die Innenstadt vollständig)

- Lokal: keine Prozesse.
- GitHub Actions: Teile s1, s2, s3, s4, s5, s7 (gestartet 02:25 MEZ) liefen noch. Sie speichern **nur am Ende**; ein Abbruch hätte ihre Zwischenergebnisse verworfen. Sie wurden deshalb nicht abgebrochen. Zeitlimit 340 min (spätestens ca. 08:05 MEZ). Teile s0/s6 brauchten 35 min; die übrigen sind auffällig langsamer (Ursache unbekannt, Logs erst nach Ende sichtbar; Verdacht: Drosselung der Mapillary-API bei 8 parallelen Läufen).

## Fortsetzen ohne Doppelarbeit

- Jeder Teil ist unabhängig und vollständig oder gar nicht gespeichert. Fertige Teile (Asset `facphotos-<k>.tar` vorhanden) **nicht** erneut starten.
- Fehlende Teile einzeln starten: `gh api -X POST repos/felix-fjm/utopia/actions/workflows/ffm-data.yml/dispatches -f ref=main -f 'inputs[task]=fac-s<k>'` – am besten höchstens 2–3 gleichzeitig.
- Phase 2 liest die Tars aus dem Release; `crops.json` enthält die Quell-IDs, damit Originalfotos bei Bedarf neu geholt werden können.

## Bekannte Lücken / offene Punkte

- Kein Manifest mit Status pro Fassade, kein Checkpointing innerhalb eines Teils (Wiederaufnahme nur auf Teil-Ebene).
- Hochauflösende Originale werden nicht gespeichert, nur entzerrte Ausschnitte ≤ 512 px (Original über Bild-ID wieder abrufbar).
- Panoramax praktisch ungenutzt (im Smoke-Gebiet nur 20 Fotos mit Azimut).
- Verdeckung durch Bäume, Autos, Gerüste wird nicht erkannt (vorgesehen: Bewertung durch das Bildmodell in Phase 2).
- Kameraposen teils ungenau: ~30 % der Kandidaten werden als schief verworfen; auch unter den behaltenen gibt es Fehlzuordnungen.
- Abdeckung: in s0/s6 haben ~50 % der Gebäude mindestens einen Ausschnitt (viele Hinterhäuser sind von der Straße aus nicht sichtbar).
- Secret `ANTHROPIC_API_KEY` für Phase 2: Status unbekannt (vom Nutzer anzulegen). `MAPILLARY_TOKEN` ist als Secret gesetzt.
