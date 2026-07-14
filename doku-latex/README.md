# LaTeX-Ausarbeitung — Aufbau

**Hauptdatei:** `doku-latex.tex` (Präambel, Titelseite, bindet alle Teile per `\include` ein).

**Kompilieren:**
```bash
pdflatex doku-latex && biber doku-latex && pdflatex doku-latex && pdflatex doku-latex
```
Ergebnis: `doku-latex.pdf`.

## Ordner

| Ordner | Inhalt |
|---|---|
| `vorspann/` | Selbständigkeitserklärung |
| `kapitel/` | Kapitel 1–7 (ein Kapitel = eine Datei, sprechend benannt) |
| `anhang/` | Anhänge A–D |
| `inc/` | Grafiken (`abb1`–`abb5`) + THM-MNI-Logo |
| `MyLit.bib` | Literaturquellen (biblatex/biber) |

## Anpassen

- **Inhalt eines Kapitels ändern:** die passende Datei in `kapitel/` bzw. `anhang/` öffnen.
- **Reihenfolge/Struktur ändern:** die `\include`-Liste in `doku-latex.tex`.
- **Titel/Autoren/Betreuung:** die Metadaten (`\title`, `\author`, `\publishers` …) oben in `doku-latex.tex`.
- **Grafik austauschen:** Datei in `inc/` ersetzen (gleicher Name → automatisch übernommen).

Build-Artefakte (`.aux`, `.log`, `.bbl` …) sind per `.gitignore` ausgeschlossen.
