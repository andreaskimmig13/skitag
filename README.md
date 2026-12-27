# Skitag
Zeigt für die nächsten 7 Tage, ob und wo sich Skifahren lohnt.

- `score.js` – Bewertung (Punkte und Sterne)
- `app.js` – Oberfläche und Datenabruf
- `prices.js` – Skipasspreise und Talstationen (jede Saison erneuern)
- `criteria.js` – Seite „Kriterien“ (erklärt die Bewertung)
- `abgleich/` – täglicher Vergleich der Schneerechnung mit gemeldeten Zuständen (läuft über GitHub Actions, Ergebnis in `daten.csv`; die Spalten `neu_…` rechnen seit dem 27.12.2026 mit Feuchttemperatur, die Zeile vom 26.12. noch mit Lufttemperatur)
- `schneehoehen/` – offizielle Schneehöhen für Gebiete ohne passende Werte bei LiftRadar (GitHub Actions, zweimal täglich, Ergebnis in `werte.json`)
- `forecast.js` – Zusatzwerte im Block „Wettervorhersage“ und Auswahl der Sonnenvorhersage aus drei Modellen
- `blue.js` – Zusatzinfo „Blaue Pisten“ (nur Anzeige)
- `comment.js` – Kommentare zu den Gebieten nach festen Regeln
- `sora.woff2` – Schrift Sora (Lizenz: `sora-LICENSE.txt`)
- `test.js` – Prüfung der Bewertung: `node test.js`

Pistenstand: LiftRadar (CC BY 4.0). Wetter: Open-Meteo (CC BY 4.0, nicht kommerziell). Favoriten und Einstellungen liegen nur im Browser. Keine Schlüssel, kein Login.
