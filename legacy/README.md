# Project WOC – Tactical Map Render Lab V2

Eigenständiger visueller Three.js-Prototyp, inspiriert von den generierten Breakwater-Konzeptbildern. Kein Eingriff in das WOC-Repository oder die Simulation.

## Start (Windows / VS Code)

ZIP entpacken, den Ordner im Terminal öffnen:

```sh
npm install
npm start
```

Browser: http://127.0.0.1:8000

Alternativ ohne Installation: `npm start` (Three.js wird dann von einem CDN geladen, Internet nötig). Oder `python -m http.server 8000 --bind 127.0.0.1` für die CDN-Variante. Nach der Installation arbeitet `npm start` mit lokalen Three.js-Modulen, ohne CDN. Die Demo benötigt WebGL 2. Port 8000 lässt sich über die Umgebungsvariable PORT ändern.

## Neu in V2 – Map Detail Pass

- Straßen: Gehwege innerhalb der vorhandenen Straßenbreite, Bordsteinkanten, dunkle Fahrbahnen, goldene taktische Hauptstraßenakzente. Alle Straßenlayer netzweit gezeichnet, damit Kreuzungen zusammenhängend bleiben.
- 73 prozedurale Zebrastreifen an 20 Kreuzungen mit Hauptstraßenbeteiligung. Dekorative Low-Poly-Ampeln an geeigneten Hauptstraßen-Zufahrten; keine Verkehrssimulation und keine echten Signalphasen.
- Strände: gemeinsame gerundete Renderkontur für sandige Küstenabschnitte, Land und Wasser-Distanzfeld; feuchter/trockener Sand, dezente Materialvariation, kleine Steine. Hafenmauern bleiben kantig.
- Grün: gerundete Konturen, Farbvariation, kurvige Parkwege auf ausreichend großen Flächen, Büsche und Bäume. Platzierungsprüfungen vermeiden Straßen und Gebäude; Dekorationen verändern keine Navigation.
- Wolken: prozedurale, langsam driftende, transparente World-Space-Sprites mit weichem Zoom-Fade. Keine externen Bildassets.

| Sichtbare vertikale Weltspanne | Detail |
|---|---|
| unter 330 m | Ampeln und Zebrastreifen |
| 330 bis unter 590 m | Zebrastreifen ohne Ampeln |
| unter 550 m | Kleine Naturdekoration |
| unter 900 m | Mittelmarkierungen und Parkwege |
| ab 1080 m | Wolken faden ein, volle Demo-Deckkraft ab 1550 m |

Gehwege und Bordsteine bleiben als Teil des Straßenkörpers erhalten. Die Knöpfe „Nahansicht“ (200 m) und „Übersicht“ (1550 m) zeigen die neuen Details bzw. die Wolken. Ampeln/Zebrastreifen und Wolken sind separat deaktivierbar. Alle Schwellen sind Prototypwerte in `details.js` und können angepasst werden.

## Bedienung

- Mausrad: auf Cursorposition zoomen
- Linke Maustaste ziehen: Karte verschieben
- Rechte Maustaste oder Umschalt + linke Maustaste ziehen: drehen, neigen
- Automatische Neigung: flache Übersicht, geneigte Nahsicht
- Tag/Nacht, Bloom, Vegetation und Wasserlinien: links umschaltbar
- Gebäude oder Orte anklicken: Demo-Infofenster
- Nahansicht: Café Tide / Markthalle; Übersicht: gesamter Stadtausschnitt

## Inhalt

- `world.js`: renderrelevante Breakwater-Daten aus `content/public/worlds/breakwater/world.json` und `visual.json` (main, Abruf 30.11.2026). 40 Gebäude mit echten Höhen/Grundrissen, 13 Straßen, 6 Orte, fünf Grünflächen, 18 zusätzliche Flächen, zwei Stege. Navigation und Simulationsdaten absichtlich nicht übernommen. Gebäudeprofile vereinfacht; künstliche Außenränder des Landes visuell fortgeführt.
- `map.js`: Three.js-Szene, OrthographicCamera, Render-LOD, Schatten, Fensterinstanzen, Bauminstanzen, Straßenkonturen, Weltkoordinaten-Distanzfeld für Wasser, Bloom über EffectComposer, Markerprojektion und Auswahl.
- `details.js`: reine Geometrie-Helfer für Rundung, Kreuzungen, Wegabtastung und LOD. `details.test.js`: sechs Node-Tests.
- `index.html`: isoliertes HTML/CSS-HUD. Markerpositionen der drei Beispielcharaktere sind reine illustrative Platzhalter, keine Simulationsprojektion.
- `server.mjs`: lokaler HTTP-Server, keine Backend- oder Simulationsabhängigkeit.

## Übernahme in den bestehenden WOC-Renderer (Entwurf)

1. Theme-Variante `tactical` mit Tag-/Nachtfarbrollen definieren. Geometrie und IDs aus bestehenden World Packages unverändert lassen.
2. Straßen-/Wasser-Akzente und emissive Fassadenfenster als optionale visuelle Parameter ergänzen. Bloom nur als Clientoption, nicht als Voraussetzung für Lesbarkeit.
3. Vorhandenen Kamerapfad und die LOD-Regeln verwenden, statt diese Demo-Kamera zu kopieren. Vegetation deterministisch auf zulässigen Grünflächen erzeugen, mit Instancing.
4. Licht-/Materialwechsel aus der autoritativen Spieluhr ableiten; HTML-Marker, C++-Core, Navigation und Simulationsvertrag unverändert lassen.
5. Visuelle Vergleichsscreenshots und Performance (Framezeit, Draw Calls, Geometrie) auf Breakwater und einer importierten dichten 5×5-km-Welt messen. Erst danach Effekte standardmäßig aktivieren. Für große Karten Geometrie bündeln und räumlich gruppieren; die Demo ist kein optimierter Großkartenrenderer.

## Prüfstand V2

`npm run check`: JavaScript-Syntax und sechs Node-Tests erfolgreich (unveränderte Quelldaten, Rundung, Hafenkonturen, Kreuzungen, Wegabtastung und LOD). `world.js` ist bytegleich zur V1. Der lokale HTTP-Server wurde mit den neuen Dateien geprüft. Ein echter WebGL-Renderlauf ist nicht verifiziert: DNS/Netzwerkzugriff zur npm-Registry ist in der Erstellungsumgebung nicht verfügbar, Three.js ist dort nicht installiert. Keine FPS-Aussage; die Demo ist kein optimierter Großkartenrenderer. Kein Eingriff in GitHub oder in die C++-Simulation.
