# Building Renderer V3 – segmentierte Dächer und Dachdetails

Basis: main @ 0d12c998e95aea150d7801fb03c7751b31a911f3. Entwicklung nur auf feature/roof-segments-and-details; kein Pages-Deployment vor Merge/Abnahme.

## Abfolge und Abnahmekriterien

1. **Geometrische Segmentierung:** Bei komplexen orthogonalen/annähernd orthogonalen Grundrissen entlang konkaver Ecken schneiden. Flügel mit eigener Dachachse, gemeinsamer Traufhöhe, begrenzter Firsthöhe. Kleine Vorsprünge nicht unnötig zerteilen. Rechteckige Häuser und Sonderbauten bleiben unverändert. Polygonflächen vollständig erhalten, keine Überdeckung von Innenhöfen. Explizite OSM-Dachform vor Fallback; bei unlösbarem Grundriss ohne Dachangaben flach. Keine neuen OSM-/Gameplay-IDs. Regression für L/T/U-Formen und den Wohnkomplex Eckernförde Way 100002246.
2. **Dachdetails:** Dachoberfläche mit Höhen-/Normalenabfrage aus tatsächlicher triangulierter Geometrie. Deterministische Dachfenster, PV, kleine statische Kamine; Gauben als eigener Schritt. Flachdächer mit Attika, Industrie überwiegend flach (85 % ohne explizite Vorgaben), aufgeständerte PV in Gruppen. Platzierung vollständig innerhalb geeigneter Dachfläche, Abstand zu Kanten und konkurrierenden Objekten, keine Rauch-/Partikeleffekte. Batching und eigener LOD.
3. **Kartierte Gebäudeteile und PV:** Import von building:part, type=building und generator:source=solar/location=roof; Zuordnung über Relation oder eindeutige geometrische Abdeckung. Äußeren Gebäudeumriss nur dort als Volumen verwenden, wo kein Teil ihn ersetzt. min_height, building:min_level, Höhenbezug und Teilüberlagerung korrekt behandeln. Eigentümerchunk, Gewerbe-Picking, Parent-ID und Kontext erhalten. Kartierte PV vor generierter. Keine echten Standorte aus Heuristik behaupten. Diese Phase erfordert eigene Import-/Ownership-Regressionen; keine naive doppelte Extrusion.
4. **Visuelle Abnahme:** Tag/Nacht, Nah-/Fernzoom, Way 100002246 aus dem bisherigen Eckernförde-Snapshot, neue Demo-Region Neustadt/Lambrecht sobald verfügbar. Vergleich von Vorher/Nachher, Geometrieprüfung, Browserprüfung, Messung von Dreiecken/Instanzen. Kein automatischer Merge.

## Tests und Konfiguration

Branch-CI führt npm run check und Python-Tests unabhängig von externen OSM-Downloads aus. Aktuelle main-CI scheitert bereits beim Datenbezug für die neue Demo-Region; getrennt von dieser Änderung behandeln. Konfigurierbare Wahrscheinlichkeiten sind Designwerte, keine Statistik realer Gebäude. Geometrie und autoritativer Spielzustand getrennt halten.
