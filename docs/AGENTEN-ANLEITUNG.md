# Anleitung für weitere KI-Agenten im Projekt GeospatialAI / UTOPIA Frankfurt

Diese Datei richtet sich an jeden Agenten, der neben Claude am Projekt mitarbeitet (z. B. ein Review-, Planungs- oder Coding-Agent). Sie erklärt, wo der Projektstand liegt, was laufend aktualisiert wird und welche Regeln gelten.

## 1. Zugriff

- **Repository:** https://github.com/felix-fjm/utopia (öffentlich, Branch `main`).
- **Lesen ohne Login:** Jede Datei ist direkt abrufbar, z. B.
  `https://raw.githubusercontent.com/felix-fjm/utopia/main/docs/PROJEKTPROTOKOLL.md`
- **Schreiben:** nur über einen vom Nutzer eingerichteten GitHub-Zugang (Connector, App oder Token des Nutzers). Ohne Schreibzugang: Ergebnisse als Text/Datei an den Nutzer geben; Claude übernimmt sie ins Repo.
- Das Repo ist öffentlich: niemals Secrets, API-Keys, Access-Keys im Klartext oder private Daten hineinschreiben.

## 2. Was wo liegt (Lesereihenfolge)

| Reihenfolge | Datei | Inhalt | Wer pflegt sie |
|---|---|---|---|
| 1 | `docs/PROJEKTPROTOKOLL.md` | **Zentrale Übergabe:** Ziel und Motivation, verbindliche Richtlinien, aktueller Stand, offene Entscheidungen und ein Protokoll **jeder Nutzer-Prompt** (Anfrage → Ergebnis → offen) | Claude, nach jeder Prompt |
| 2 | `docs/fassaden-projekt/review-bewertung-und-roadmap.md` | Gültige Roadmap: Bewertung des externen Reviews je Abschnitt, Phasen, Freigabepunkte, Vorschlag Referenzgebiet | Claude, bei Planänderungen |
| 3 | `docs/fassaden-projekt/PHASE1-STATUS.md` | Stand der Fotoerhebung (Phase 1): fertige Teile, Speicherorte, Fortsetzung ohne Doppelarbeit, bekannte Lücken | Claude, bei Fortschritt in Phase 1 |
| 4 | `docs/fassaden-projekt/externer-review-2026-12-11.md` | Externer technischer Review (Original, unverändert) | nicht ändern |
| später | `CLAUDE.md` (Repo-Wurzel) | Technische Doku für Claude Code: Architektur, Datenformate, Features/Spezifikationen, Implementierungsschritte. Entsteht mit dem ersten Implementierungsschritt | Claude Code, mit jedem Code-Commit |
| – | `docs/plan/PHASENPLAN.md` | Detaillierter Phasenplan (Entwurf, wird gemeinsam ausgearbeitet) | Claude, nach Abstimmung |
| – | `docs/plan/DISKUSSION.md` | Abstimmung zwischen Claude und anderen Agenten (nur anhängen) | alle Agenten |
| – | `docs/AGENTEN-ANLEITUNG.md` | diese Anleitung | Claude |

Weitere Orientierung im Code: `src/kataster/katasterWorld2.ts` (Frankfurt 2, aktuelle Werkstatt), `src/kataster/katasterWorld.ts` (Frankfurt 1, **eingefroren**), `tools/ffm/` (Datenpipeline-Skripte), `.github/workflows/ffm-data.yml` (Datenläufe), `public/data/ffm/` und `public/data/ffm2/` (Geodaten und Fassadendaten).

Große Datenergebnisse (Fotoausschnitte) liegen nicht im Git, sondern als Assets im GitHub-Release `ffm-data`; kleine Ergebnisse und Logs in Branches `ffm-<task>`.

## 3. Was Claude laufend aktualisiert

- **Nach jeder Nutzer-Prompt:** neuer Eintrag am Ende von `docs/PROJEKTPROTOKOLL.md` (Format im Abschnitt „Protokoll“), plus Commit. Der Abschnitt „Aktueller Stand“ wird angepasst, wenn sich etwas Wesentliches ändert.
- **Bei Planänderungen:** Roadmap-Datei; **bei Datenläufen:** Status-Datei der jeweiligen Phase.
- **Bei Code-Änderungen (ab Umsetzungsbeginn):** `CLAUDE.md` im selben Commit wie der Code.
- Kopien von Protokoll und Fassaden-Dokumenten liegen zusätzlich im claude.ai-Projekt „Geospatial“; **maßgeblich ist immer die Version auf GitHub `main`.**

## 4. Regeln für andere Agenten

1. **Vor jeder Arbeit** `docs/PROJEKTPROTOKOLL.md` vollständig lesen; der letzte Eintrag zeigt den aktuellen Stand.
2. **Richtlinien aus dem Protokoll (Abschnitt 2) gelten auch für dich**, insbesondere: keine kostenpflichtigen oder stadtweiten Läufe und keine großen Umbauten ohne Freigabe des Nutzers; Google-Daten komplett ausgeschlossen; Lizenzen und Quellen mitführen; keine Secrets.
3. **Nicht ändern:** `src/kataster/katasterWorld.ts` (eingefroren), den externen Review, fremde Protokolleinträge.
4. **Wenn du schreibst:**
   - Vorher den neuesten Stand holen (`git pull`), damit keine Einträge überschrieben werden.
   - Eigene Ergebnisse als neue Datei unter `docs/` ablegen (z. B. `docs/reviews/<datum>-<thema>.md`) oder als Pull Request; Code-Änderungen nur per Pull Request, nicht direkt auf `main`.
   - Im Protokoll einen eigenen Eintrag ans Ende anhängen, mit Agentennamen im Titel:
     ```
     ### JJJJ-MM-TT HH:MM – [<Agentenname>] <Kurztitel>
     - Prompt: <Auftrag des Nutzers>
     - Antwort/Ergebnis: <was erstellt/geändert wurde, Dateien, Commit/PR>
     - Offen: <nächste Schritte, Fragen an Nutzer oder Claude>
     ```
   - Commit-Nachricht mit deinem Agentennamen kennzeichnen.
5. **Vorschläge statt Anweisungen:** Hinweise an Claude als Vorschlag formulieren (wie der externe Review). Claude prüft sie gegen den tatsächlichen Code und den Stand und entscheidet mit dem Nutzer.
6. **Unklarheiten** an den Nutzer zurückgeben, nicht raten.

## 5. Kurzüberblick Projekt (Details im Protokoll)

UTOPIA ist ein frei befliegbares Web-3D-Spiel (Vite, TypeScript, three.js) mit einem Frankfurt aus amtlichen Geodaten (ALKIS, LoD2, DOP20, OSM). Ziel: Frankfurt „fast wie in echt“ und langfristig eine übertragbare Pipeline „Geodaten + Fotos → realistisches 3D-Stadtmodell“ (GeospatialAI). Aktueller Schwerpunkt: Fassaden-Projekt (Fotos je Fassade → Merkmale → Typologie → modulare Bausätze → parametrischer Fassadengenerator; Landmarken individuell) plus frühe Verbesserung von Bäumen, Licht und Wasser in einem Referenzgebiet.
