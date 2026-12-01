# WOC World Render — 0.3 (Render Lab)

Abstrakter, eigenständiger Three.js-Kartenrenderer für Project WOC. Er erhält geografische Geometrien und OSM-Tags in metrischen Chunks, nicht PostgreSQL-Verbindungen, Spiellogik oder fest verdrahtete Karten. Die einzige Demo ist der reale OSM-Ausschnitt Neustadt an der Weinstraße / Lambrecht / Hambach.

## Ausprobieren

- GitHub Pages (nach erfolgreichem Deployment): https://kevni92.github.io/woc-world-render/
- Lokal: Node.js 22+, OSM-Datenimport wie unten beschrieben, `npm install`, `npm start`, http://127.0.0.1:8000/.
- Maus: Scrollen zum Zoomen, links ziehen zum Verschieben, rechts ziehen zum Drehen/Neigen. Schalter für Tag/Nacht, Bloom und Wolken. Die Minimap rechts unten bleibt nach Norden ausgerichtet, zeigt den aktuellen auf den Boden projizierten Kameraausschnitt und erlaubt Navigation per Klick, Ziehen oder Pfeiltasten. Ihre 2D-Grundkarte wird aus denselben OSM-Chunks und Klassifizierungsregeln aufgebaut und bei Größen- oder Tag/Nacht-Wechsel neu gezeichnet; nur der Kameraindikator wird dynamisch aktualisiert.
- Die Demo verwendet lokale, versionierte Three.js-Module (kein CDN zur Laufzeit). Kein PostGIS-Zugang und keine Zugangsdaten im Browser.

## Live Style Editor

Über **Stil bearbeiten** öffnet sich links ein nicht-modaler Editor mit Kategorien für Grundfarben, Landflächen, Gewässer, Straßen, Gebäude, Vegetation, Infrastruktur, Beleuchtung, Effekte und LOD. Farbpicker und Hex-Felder sind getrennt nach Tag/Nacht, Straßen zusätzlich nach Nah-/Fernzoom. Belichtung, Lichtintensität, Bloom, Wolken, Leuchtkraft und Sichtbarkeitsgrenzen sind live einstellbar.

Änderungen aktualisieren vorhandene Materialien, LOD und Minimap; keine Chunks werden neu geladen oder kompiliert. Die Einstellungen werden im lokalen Browser gespeichert. **JSON exportieren** erzeugt eine transportierbare `woc-visual-settings.json` (Schema `version: 1`, `theme`, `profiles`); **JSON importieren** validiert und übernimmt die Werte. **Standard** setzt die Werte aus `render-config.json` zurück. Ungültige Versionen, Werte und fremde Felder werden abgelehnt. Die Datei enthält absichtlich keine OSM-Regeln, Gebäudehöhen, Straßenbreiten oder andere Geometrieparameter. GitHub Pages bleibt statisch: lokale Änderungen werden nicht automatisch ins Git-Repository geschrieben. Ein Export kann jedoch ohne Neubau in einem anderen Browser importiert werden.

Die Bibliothek bietet `WorldRenderer.setVisualSettings(settings)` für dieselbe visuelle Konfiguration, ohne DOM-Abhängigkeit. Kamera, Postprocessing und Szenenbeleuchtung werden weiterhin vom aufrufenden Viewer gesteuert.

## Bibliothek und Konfiguration

`src/world-renderer.js` exportiert `WorldRenderer`. Die Anwendung besitzt die Three.js-Szene, Kamera, Beleuchtung, Renderloop und Postprocessing. Der Renderer besitzt die erzeugten Chunk-Gruppen und Materialien. `src/index.d.ts` beschreibt den JavaScript-Vertrag für TypeScript-Verbraucher (Three.js-Typen im Verbrauchsprojekt installieren). Ein PostGIS-Adapter benötigt nur einen HTTP-Dienst mit dem unten definierten Vertrag; `HttpChunkSource` lädt versionierte JSON-Chunks mit AbortSignal. Die tatsächliche WOC-Backend-API ist noch nicht angebunden.

```js
import { WorldRenderer } from './src/world-renderer.js';
import { HttpChunkSource } from './src/chunk-source.js';
const style = await fetch('./render-config.json').then(r => r.json());
const map = new WorldRenderer(scene, style, {frameId: manifest.frameId, groundBounds: manifest.bounds});
const source = new HttpChunkSource('/api/world/chunks/');
map.setChunk(await source.load('c_0_0'));
// Pro Frame (spanM = vertikal sichtbare Weltspanne, nicht Kameraentfernung)
map.update({spanM: 300, focus: [0, 0], seconds: performance.now()/1000});
map.setNight(true);
map.removeChunk('c_0_0');
// Bei Weltwechsel: map.dispose();
```

`render-config.json` ist die zentrale Style-Datei. Regeln sind geordnet, die **erste passende Regel gewinnt**. `geometry` unterscheidet point/line/polygon, `match` enthält AND-Bedingungen, Listen sind OR-Werte, `*` bedeutet vorhandener, nicht leerer Tag (außer `no`). Fehlende/ unbekannte Profile werden nicht durch willkürliche Modelle ersetzt; nicht klassifizierte Features werden gezählt. Neue OSM-Tag-Zuordnungen benötigen keine neue Geometriefunktion. Neue Mesh-Familien/Shape-Implementierungen benötigen dagegen eine Renderer-Erweiterung.

| Profil | Beispiele OSM | Standard-Fahrbahn | Laternenabstand innerorts |
|---|---|---:|---:|
| road.arterial | motorway, trunk, primary, *_link | 12 m | 29 m |
| road.collector | secondary, tertiary, unclassified | 8 m | 43 m |
| road.local | residential, living_street, road | 5,8 m | 62 m |
| road.service | service, track, busway | 4 m | keine ohne explizite Beleuchtung |
| road.path | footway, cycleway, path, steps | 1,8 m | keine ohne explizite Beleuchtung |

Die Breiten, Höhen, Abstände, Farben, Baumdichten und LOD-Schwellen sind **visuelle Startwerte**. `width`, `lanes`, `sidewalk`, `lit`, `surface`, `height`, `building:levels`, `roof:shape`, `leaf_type` und `genus` verfeinern sie. `lit=no` verhindert generierte Lampen, Autobahnen erhalten ohne explizites `lit=yes` keine Lampen; tatsächliche OSM-Lampen haben Vorrang. Aus 25 highway-Werten werden fünf Renderprofile. Weitere Profile: sechs Gebäudeklassen, drei Baumformen, Flächenprofile für Wälder/Parks/Wiesen/Strände/Landnutzung, Meer/See/Fluss, Ampeln, Zebrastreifen und Stege. Tags selbst bleiben unverändert; `woc:surface=sea` ist ein ausdrücklich abgeleitetes Importtag.

## Chunk-Vertrag v1

Alle Koordinaten sind `[x,z]` in **Metern**, x nach Osten, z nach Süden. Ein gemeinsamer `frameId` identifiziert Projektion und Weltursprung; keine WGS84-Gradkoordinaten und keine einzelnen lokalen Chunk-Origins. Die Demo benutzt ETRS89 / UTM 32N (EPSG:25832), mit einem lokalen Offset. Polygonringe sind geschlossen, Löcher sind separate Ringe, Multi-Geometrien werden unterstützt. Die PostGIS-Seite transformiert und validiert vor dem Export. IDs pro renderbarem Feature/Teil sind stabil und eindeutig.

```json
{"version":1,"id":"c_0_0","frameId":"world-v1","features":[{"id":"way:123:line:0","tags":{"highway":"secondary","lit":"yes"},"geometry":{"type":"LineString","coordinates":[[0,0],[60,5]]}}],"context":[]}
```

**Ownership:** ein Feature wird vollständig genau einem Chunk zugeordnet. Große Features können über Chunkgrenzen reichen. Der Index muss reale Feature-Bounds liefern, damit sie bei räumlicher Auswahl nicht verschwinden. `context` enthält optionale nicht gerenderte Nachbarfeatures für Platzierung/Vermeidung von Straßen/Gebäuden/Wasser, nicht doppelte renderbare IDs. Die Bibliothek verweigert doppelte Ownership, Frame-Mismatch und invalide Ringe. `setChunk` ersetzt einen bereits geladenen Chunk; `removeChunk` gibt Chunk-Geometrien und Instanzdaten frei; `dispose` auch gemeinsame Materialien und Texturen. Es werden keine Datenbankzugriffe aus Three.js ausgelöst.

Die Demo lädt Detail-Chunks und Terrain abhängig vom Viewport. Der Host steuert Scheduling und Ressourcen; Worker-Kompilierung und vollständige Speicherlimits folgen separat. Es gibt keine Framezeit-Garantie für große Karten.

## Grafik

Tactical Cartography: matte neutralgraue Fahrbahnen in der Nahsicht, dezente warme Straßenhierarchie in der Fernsicht (450–2300 m weicher Farbwechsel; kein Emissionsmaterial), Gehwege/Bordsteine, dezente Lichtinseln aus Laternen, Fenster und POI-Akzente. Prozedurale Laternen, Fenster, Baumkronen und Stämme werden als Instanzen gezeichnet; Polygon-/Straßengeometrie wird nach Material pro Chunk gebündelt. Gebäude werden abhängig vom Zoom abgeflacht, Fenster/Ampeln/Laternen ausgeblendet, Wolken nur in der Fernansicht eingeblendet. Tag-/Nachtfarben sind Materialrollen und keine zweite Spiellogik. Landflächen nutzen gedeckte Grün- und Beige-Töne, neutrale Gebäude, warmgrauen Siedlungsboden und braun-ockerfarbene Feuchtgebiete. Die Minimap nutzt die konfigurierten overviewNight/overviewDay-Straßenfarben; Küstenbänder sind farblich abgestimmt, keine echte Bathymetrie. Schilf (reedbed), Sumpf, Feuchtwiese, Moor und Schlamm haben getrennte Profile; offene Gewässer bleiben blau. Kleingärten (`landuse=allotments`) werden unabhängig von Ackerflächen klassifiziert. Die neutralere Beleuchtung und Minimap verwenden dieselbe Palette. Nicht kartierte Gartenlauben werden noch nicht erzeugt. Dachprofile sind auf Flachdach und Satteldach für passende Rechteckgrundrisse beschränkt. Unbekannte Dachformen fallen auf Flachdach zurück. Reale OSM-Geometrien werden nicht willkürlich geglättet; sie folgen der Quelle. Die V2-Küsten-Distanztextur, Stranddetails und Parkwege sind noch nicht vollständig in die allgemeine Bibliothek portiert (Küstenbänder statt kontinuierlicher Tiefe). Geländehöhen werden separat unterstützt; keine Verkehrssimulation oder vollständig topologisch vereinigten Straßenkreuzungen. Kartierte Brücken besitzen eigene Tragwerke und Höhenprofile; Tunnel werden ausgeblendet. Beleuchtung ist angenähert, keine tausenden echten PointLights.

## Reale OSM-Demo: Neustadt an der Weinstraße, Rheinland-Pfalz

Die Bounding Box in `demo-region.json` (`west,south,east,north`) umfasst rund 10 × 10 km mit Neustadt, Lambrecht, Hambach, Pfälzerwald, Weinbergen und dem Übergang zur Rheinebene. OSM-Rohdatenquelle: [Geofabrik Rheinland-Pfalz](https://download.geofabrik.de/europe/germany/rheinland-pfalz.html). [Ausschnitt auf OpenStreetMap](https://www.openstreetmap.org/?minlon=8.045&minlat=49.31&maxlon=8.19&maxlat=49.40). Die Demo unterstützt ein separates Copernicus-Höhenraster (siehe Terrain). Ohne Terrain-Konfiguration bleibt sie flach.

**Lokales Dev-Tool, einmal pro Datenstand:** `scripts/demo_dataset.py`. In `demo-region.json` sind Download-URL (`source`), AOI (`bboxWgs84`, west/south/east/north), Halo (`extractHaloDegrees`) und Ablagepfad (`snapshotPbf`, unter `datasets/`) konfigurierbar. Standard: `datasets/neustadt.osm.pbf`. Der Halo dient vollständigen Multipolygonen und Kontext; der Renderer zeigt nur die AOI.

Voraussetzungen: Python 3.12, Osmium CLI (unter Linux/WSL: `sudo apt-get install osmium-tool`), Git. Unter Windows kann das Tool mit Python und einem installierten nativen Osmium CLI laufen, alternativ unter WSL. Osmium CLI ist nicht das Python-Paket osmium.

```bash
python -m pip install -r scripts/requirements.txt
python scripts/demo_dataset.py prepare
git status --short
git add demo-region.json datasets/neustadt.osm.pbf datasets/neustadt.osm.manifest.json
git commit -m "Update Neustadt OSM snapshot"
git push
```

Der vollständige Download liegt im ignorierten `demo-source/`-Cache und wird bei erneutem Prepare wiederverwendet. `prepare --refresh` lädt ihn neu. Mit `prepare --source-pbf /pfad/zur/rheinland-pfalz.osm.pbf` kann eine vorhandene regionale Datei verwendet werden (sie muss zur konfigurierten Quelle passen). `--osmium` akzeptiert einen abweichenden Programmpfad. Das Tool extrahiert mit `osmium extract --strategy smart`, prüft Way-Referenzen und den echten Chunk-Import, begrenzt die PBF-Datei auf unter 100 MiB und schreibt erst bei erfolgreicher Validierung PBF und Manifest mit Quell-/Snapshot-SHA-256, Größe, Lizenz und Bounds. Keine automatischen Git-Commits. Die vollständige Regionaldatei und `demo-data/` werden nicht eingecheckt. Bei einem Pfadwechsel alte, nicht mehr benötigte Snapshot-Dateien bewusst aus Git entfernen.

Für normale lokale Builds und CI: `python scripts/demo_dataset.py build` (kein OSM-Download, kein Osmium CLI nötig), danach `npm install` und `npm start`. Der Offline-Import validiert Manifest und SHA-256 und regeneriert alle Chunks. Küstenregionen (`coastal: true`, Standard) benötigen vollständige Küstenlinien; Binnenland (`coastal: false`) erzeugt kein Meerpolygon. Pyosmium/Shapely/PyProj erhalten OSM-Tags und Multipolygonlöcher. OSM-Daten: © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright). Keine Garantie auf Vollständigkeit oder Aktualität.

## CI / Pages

Workflow `.github/workflows/pages.yml` testet JS/Three.js und die Python-Geometrie, importiert den eingecheckten PBF-Snapshot offline, prüft deren Renderprofile, erstellt eine statische Site in `dist/` und veröffentlicht mit GitHub Pages. Fehlt der eingecheckte Snapshot oder stimmt er nicht mit dem Manifest überein, schlägt der Build bewusst fehl und die letzte funktionierende Pages-Version bleibt erhalten. Die CI testet den vollständigen Kartenstart in Chromium, Minimap-Navigation und die veröffentlichte Build-URL. Die Preview wird zusätzlich als Actions-Artefakt abgelegt. Einmalig im Repository **Settings → Pages → Source → GitHub Actions** einstellen und ggf. den Workflow erneut ausführen. Die Site ist öffentlich, keine privaten Datenbankdaten einbauen.

## Tests / Grenzen

Lokal: `npm run check`, `python -m unittest discover -s tests -p 'test_*.py'`. Die Node-Tests nutzen ausschließlich kleine künstliche Geometrie-Fixtures im Testverzeichnis, keine zweite Demo. CI verlangt Three.js, validiert echte OSM-Chunks und prüft den vollständigen Viewer in Chromium. Testergebnisse stehen im jeweiligen Actions-Lauf. Keine Änderungen an `project-woc` oder dessen Simulation. Keine Produktionsfreigabe.

## Straßenraum V2 (ROAD-001 bis ROAD-004)

Die clientseitige Pipeline arbeitet auf vollständigen metrischen Linien und einem nicht gerenderten Chunk-Kontext. `road-network.js` erzeugt gerundete Straßenkorridore mit Polygon-Union und schneidet gleichrangige/überlappende Flächen deterministisch zu. Fahrbahnen besitzen Vorrang vor Bordstein und Gehweg; Fußwege werden aus dem gesamten motorisierten Straßenkorridor ausgeschnitten. Brückenebenen werden separat verarbeitet. Kleine annähernd passende Fußwegenden werden maximal 0,9 m visuell an benachbarte Wege oder eine vorhandene Gehwegkante angeschlossen. OSM-Rohdaten und Navigationsgraph bleiben unverändert.

`crossing-builder.js` priorisiert explizite Querungswege, dann gegenüberliegende Wegenden und anschließend kartierte Querungspunkte. Explizite Breite/Schätzbreite hat Vorrang, sonst wird die größere anschließende Wegbreite verwendet. Zebrastreifen und Furten werden richtungsabhängig auf das tatsächliche Fahrbahnpolygon zugeschnitten. `lane-markings.js` erzeugt Spurstriche auch für ausreichend breite Wohnstraßen, respektiert `lane_markings=no`, reserviert Querungs- und Haltelinienbereiche und verschiebt Richtungspfeile bei Bedarf entlang der Fahrspur. Ampeln bleiben dekorativ und verwenden die lokale Zufahrtsrichtung. Kleine Wege und Zufahrten haben weiter konfigurierbares LOD.

Der Style Editor enthält jetzt **Markierungen**: Tag-/Nachtfarbe, Breite, Länge, Abstand. Die Maßregler aktualisieren bei Abschluss der Eingabe ausschließlich die Markierungsmeshes; Farben/LOD bleiben sofort wirksam. JSON-v1 bleibt kompatibel. `roadGeometry` in render-config.json enthält die geometrischen Fallbacks und Toleranzen.

Grenzen: Die Straßenvereinigung erfolgt über lokale Polygonmasken pro Feature und nicht über einen persistenten Knoten-/Spurgraphen. Keine vollständig ausgerundeten inneren Bordsteinecken, keine automatische Verkehrsinselmodellierung, keine exakte amtliche Markierungsgeometrie und keine automatische Verkehrsführung. Bei Mehrdeutigkeit werden Querungen/Ampeln nur konservativ abgeleitet. Die PostGIS-Vorverarbeitung und der erweiterte World-Service-Vertrag (Tags, Node-Referenzen, stabile IDs, Halo/Release) bleiben eine gesonderte Integration; die jetzige Demo benötigt keinen Datenbankserver. Für Produktion muss das geometrische Ergebnis über Kachelgrenzen mit echten OSM-Node-IDs und einem verbindlichen Release-/Rendervertrag abgesichert werden.

## Wohngebiete, Stellplätze und Spielplätze

Wohn-, Gewerbe-, Industrie- und Bahnflächen besitzen getrennte OSM-basierte Renderprofile. Wohngebiete erhalten einen graugrünen Rasen-/Gartenuntergrund, sofern keine spezifischere kartierte Landnutzung darüberliegt. Der Generator platziert deterministisch kleine Laubbäume und Büsche in freien Bereichen, mit Abstand zu Straßen/Gehwegen, Gebäuden, Wasser, expliziten Bäumen und kartierten Nutzflächen. Diese Pflanzen sind **generierte Renderdetails**, keine OSM-Objekte oder Grundstücksgrenzen. Überlappende Wohngebiete nutzen stabile IDs zur Platzierungspriorität. Das Altprofil area.urban bleibt für importierte visuelle Presets kompatibel.

Der PBF-Importer übernimmt amenity=parking, amenity=parking_space, leisure=playground und befestigte Fußgängerflächen sowie den Kontext benachbarter Flächen. Unterirdische und mehrstöckige Parkhäuser werden nicht als ebenerdige Parkplätze interpretiert. Kartierte Einzelstellplätze erhalten Randmarkierungen; größere oberirdische Parkplätze ohne bekannte Einzelstellplätze erhalten, wenn genug Platz vorhanden ist, eine konservativ abgeleitete Stellplatzreihe. Spielplätze erhalten einfache Sandkästen, Schaukeln und Rutschen nur dort, wo die Fläche ausreichend groß ist. Die Positionen der Geräte sind generiert, nicht amtlich kartiert. Alle neuen Farben und die LOD-Grenze für Parkplatz-/Spielplatzdetails sind im Style Editor konfigurierbar. Vegetationsabstand (gardenSpacingM) ist eine Geometrieeinstellung in render-config.json.

## Parkflächen und gemeinsamer Asphalt (historische Regression Norderstraße, Eckernförde)

OSM `amenity=parking_space` kann eine ganze Stellplatzgruppe umfassen (Beispiel Way 219659476, rund 295 m²; zugehörige Fahrgasse Way 219659475). Große Gruppen werden daher in Stellplatzreihen zerlegt. Einzelne kleine kartierte Flächen behalten ihren Grundriss. Der Renderer bevorzugt kartierte Fahrgassen; 2,5 × 5 m Standardstellplätze oder 2,5 × 6 m Längsparkplätze passen sich deren Richtung an. Ohne Fahrgasse wird bei ausreichendem Platz eine 6 m breite Rangierzone freigehalten. Eine kurze rein visuelle Verbindung kann bis zu 5 m von der Außenkante des Straßenraums ergänzt werden, sofern keine Gebäude, Gewässer oder andere kartierte Wege/Nutzflächen durchschnitten werden. Unverbundene größere Flächen bleiben unmarkiert, statt beliebige neue Straßen zu erfinden. Die OSM-Zugangsberechtigungen und Navigationsdaten ändern sich nicht. Bei einer Zufahrt bleibt der öffentliche Gehweg erhalten, der Bordstein wird an der Zufahrt unterbrochen. Parkplatzflächen werden geometrisch aus dem Straßenraum und anderen Ausschlussflächen ausgeschnitten.

Alle befestigten Kfz-Fahrbahnen und Parkflächen verwenden in der Detailansicht die gemeinsame Asphaltfarbe von `road.local` (im Style Editor unter Straßen). Fernzoomfarben bleiben separat konfigurierbar; unbefestigte Wege behalten ihre eigene Darstellung. Alte JSON-Presets bleiben lesbar, individuelle Nahfarben der anderen Straßenprofile werden nicht mehr verwendet. Stellplatzreihen und ergänzte Zufahrten sind prozedurale visuelle Annahmen, nicht vermessene Parkraumdaten oder garantierte Befahrbarkeit.

## Nahverkehr (erste Renderiteration)

Der OSM-Import übernimmt aktive Gleise, Bahnhofs- und Bahnsteiggeometrie, Bussteige, Busbahnhöfe, Haltepositionen sowie Bahnübergänge. Gleise verwenden metrische Spurweite, zwei Schienen, Schotter und Schwellen (LOD); Tunnel und stillgelegte Gleise werden ausgeblendet. Bussteige erhalten straßenseitige Markierungen und bei expliziten Tags sowie freiem Platz angenäherte Wartehäuschen/Sitzbänke. Stop-Positionen auf der Fahrbahn werden als Daten erhalten, nicht als zweite Haltestelle gerendert. Mehrfachgeometrien einer Quelle und sehr nahe gleichnamige Plattformen werden konservativ dedupliziert. Übergänge erfordern einen kartierten Übergangspunkt auf einem aktiven Gleis und einem gleichniveauigen Weg; Ausstattung nur anhand expliziter Tags, als vereinfachte statische Modelle. Keine Fahrpläne, Simulation oder Navigation. Der Style Editor bietet Nahverkehrsfarben und LOD. Relationsbasierte Zuordnung, Bahnhofsnamen als Labels, detaillierte Schrankenmodelle und visuelle Abnahme bleiben weitere Arbeiten.

## Gewerbeebene (erste interaktive Iteration)

`src/business-config.json` definiert neun abstrakte Typen (Supermarkt, Kleidung, Autohaus, Werkstatt, Tankstelle, Baumarkt, Friseur, Bar, Restaurant). Importer und Renderer teilen die OSM-Selektoren; Namen, Marke und Originaltags bleiben erhalten. Gewerbe sind unabhängig von der Gebäude-/Flächenklassifizierung. Ein POI im Gebäude bzw. ein kartiertes Gewerbepolygon kann einem vorhandenen Gebäude zugeordnet werden; mehrere Gewerbe teilen Fassaden in stabile Slots. Nahe gleichnamige Dubletten werden konservativ zusammengeführt. Nicht zuordenbare Standorte erhalten Marker statt erfundener Gebäude. Generierte Fassadenschilder nutzen englische generische Namen, abstrahierte Glasfronten/Tore/Markisen, und eine DOM-freie Schrifttextur; keine Markenlogos. Außenfahrzeuge, Zapfsäulen und Außenmöbel sind noch nicht prozedural platziert. LOD: Schilder bis 250 m, alle Marker bis 600 m, ausgewählte wichtige Marker bis 1500 m. Nahmarker bei fehlender Fassade. Farbe und Nachtleuchten im Style Editor, Zoomgrenzen unter LOD. Auswahl per Klick oder Demo-Auswahlliste; `getBusinesses()` und `pickBusiness(raycaster)` liefern Kopien der Metadaten. Keine Warenbestände, Öffnungszeiten-Simulation oder Änderungen am Spielzustand. Sichtbare Marker und Schilder werden mit den Chunks entfernt, gemeinsame Materialien/Texturen beim Dispose. Keine Garantie für reale Eingänge, Ladenfronten oder Vollständigkeit; sämtliche visuellen Fassadendetails sind abgeleitet.

### Nahverkehr: Lesbarkeit und Übersicht

Ab 450 m sichtbarer Weltspanne ersetzt eine 2 px breite, farblich kontrastierende Bildschirmraumlinie die metrischen Gleisdetails. In der Nahansicht bleiben zwei Schienen, Schwellen und Schotterbett erhalten. Zusätzliche dezente, kameragerichtete Symbole machen Bushaltestellen (H), Bahnhöfe, Busbahnhöfe und Bahnübergänge sichtbar; Busmarker bis 3200 m, Bahnhofsmarker bis 15000 m, Übergangsmarker bis 900 m. Separate Stil-/LOD-Einstellungen ergänzen alte Presets. Die Demo-Schaltfläche Bahnhof fokussiert den kartierten Bahnhof. `getTransitLocations()` liefert Kopien der tatsächlich gerenderten Standorte. Keine Änderung der OSM-Topologie.

### Interaktive Gewerbekarte

Dachnahe, bildschirmgrößenabhängige Piktogramme bleiben auch in der Draufsicht sichtbar. Gleichartige Gewerbe werden rein visuell mit zoomabhängigem Mindestabstand (35/85/180 m) ausgedünnt; alle OSM-Daten und Gebäude bleiben erhalten. Hover hebt den jeweiligen Standort hervor; die Auswahl nutzt echte gebatchte Gebäudeflächen mit Feature-ID statt nur Schilder. Filter über die rechte Gewerbeleiste und `setBusinessFilter(type)`; nicht passende Gebäude werden deckend abgedunkelt (keine Alpha-Transparenz, um Tiefensortierung und Batching zu erhalten). `setBusinessHover(id)` steuert die Hervorhebung; keine Änderungen am Spielzustand. Markerabstände sind erste, noch visuell zu prüfende Designwerte.

### Gemeinsame Kartenmarker

Gewerbe- und Nahverkehrsicons verwenden eine gemeinsame screen-space Kollisionsprüfung (orthografische Kamera als optionales `update({camera,viewportWidth,viewportHeight,...})`-Argument; metrischer Fallback für headless). Sichtbare Kandidaten werden deterministisch zu Clustern mit Anzahl zusammengefasst, gemischte Kategorien erhalten ein neutrales Zahlensymbol. Die Marker verwenden keinen Tiefentest und Renderorder 1000; sie liegen auch über Wolken. Gewerbe bleiben bis zur neuen `businessIconMaxSpanM`-Grenze sichtbar; bisherige Presets mit 1500 m behalten die Gebäudeauswahlgrenze, nicht die Markergrenze. Cluster anklicken zoomt hinein und öffnet die Mitgliederliste, auch bei mehreren Gewerben im selben Gebäude. `getMapMarkers()` / `pickMapMarker(raycaster)` liefern Standortlisten. `setTransitFilter()` ermöglicht Nahverkehrskategorien oder aus; aktive Gewerbefilter blenden Nahverkehrsmarker aus, nicht die physischen Gleise. Gebäude erhalten in Fernsicht einen eigenen helleren, konfigurierbaren Farbverlauf, keine Änderung der Grundrisse oder autoritativer Daten. Nahverkehrs-LOD bleibt im ungefilterten Modus erhalten. Visuelle Markeranzahl ist nicht die Zahl realer Haltestellenanlagen.

## Procedural Building Renderer V2

`building-layout.js` trennt acht visuelle Archetypen (Nebengebäude, Haus, Villa, Mehrfamilienhaus, Gewerbe, Industrie, Kirche, Turm) von OSM-Tags und bestehenden Farbprofilen. Explizite Höhen/Geschosse haben Vorrang. Ein räumlicher Index nutzt bekannte Nachbarhöhen, Grundfläche und Landnutzung; konservative Klassenlimits begrenzen generierte Geschosse. Villa ist eine visuelle Heuristik, keine Aussage zum realen Wohlstand. Seed und Parameter stehen in `buildingGeometry`; der Import enthält einen erweiterten Kontext-Halo (220 m). `roof-builder.js` schneidet vier stückweise planare Dachformen (flach, Sattel, Walm, Pult) an den echten Grundrissen inklusive Löchern zu. Komplexe Grundrisse sind approximiert, unbekannte explizite Dachformen fallen auf flach zurück. Kirche mit generiertem Dach erhält bei ausreichendem Platz einen integrierten Spitzenturm; kartierte Türme werden am tatsächlichen Polygon bzw. bei Punktdaten auf einem konservativ abgeleiteten Grundriss platziert. Polygon hat Vorrang vor überlappendem Turm-Punkt. Keine erfundenen Standorte. Fassaden nutzen regelmäßige Fensterachsen, Türen bevorzugt zur Straße, Balkone, Rahmen, Fensterbänke und Vordächer; keine Fenster auf erkannten gemeinsamen Wänden, Gewerbefronten behalten Vorrang. Details werden instanziert und im Fernzoom ausgeblendet (`buildingDetailSpanM`, Style Editor); Dach-/Wandbatching, Farbstil und Gewerbemarker bleiben erhalten. Alle abgeleiteten Maße/Modelle sind rein visuell, nicht vermessen. Dachfarben werden ignoriert. Keine Änderung an Simulation oder Navigation.

### Gewerbe-Dachfarbton und Hover-Glow

Die tatsächlichen gebatchten Dachflächen kartierter Gewerbe erhalten standardmäßig 30 % Farbton aus dem vorhandenen Gewerbeprofil (Tag/Nacht). Bei mehreren Gewerbetypen im selben Gebäude wird im ungefilterten Modus der Mittelwert der unterschiedlichen Typfarben genutzt; ein Filter oder Hover hebt die passende Kategorie hervor. Der Hover-Glow verwendet pro Feature animierte emissive Vertexattribute (ca. 220 ms Fade-in, 320 ms Fade-out bis 95 %); keine zusätzlichen Dachmeshes oder Draw Calls. Die Hover-Emission ist pro Farbkanal begrenzt, auch bei dunklen Gewerbefarben; sie bleibt ohne Bloom erkennbar. Dachumrandungen werden nicht mehr erzeugt. Wände, Marker und Picking bleiben erhalten. Nahverkehrsfilter deaktivieren den Gewerbefarbton; nicht passende Gewerbe erhalten keinen Farbton. Farbton, Glow und Fade-Zeiten sind unter Effekte im Style Editor konfigurierbar; alte Presets werden ergänzt. Die Zuordnung wird auch bei Chunk-Wechseln aktualisiert. Animation läuft mit dem bestehenden `update({seconds})`-Zeitwert (monoton in Sekunden; ohne Zeitangabe Performance-Uhr).

### Performance und robuste Geometrie
Straßen-, Parkflächen- und Kreuzungsoverlays verwenden Clipper 6.4.2 auf einem festen Mikrometer-Integer-Raster; der Browser-Build liefert die Bibliothek lokal aus. Chunk-Kontext besteht aus dem 220-m-Halo der Kachel und der tatsächlichen Ausdehnung überstehender relevanter Geometrien (nicht deren gemeinsamer Bounding Box). Bahnschwellen prüfen nur räumlich relevante Straßen. CI protokolliert jeden realen Chunk mit Kontextanzahl, Laufzeit und RSS; die vollständige Three.js-Prüfung hat ein 5-Minuten-Limit. PBF und sichtbarer Ausschnitt bleiben unverändert.

### Building Renderer V3

Komplexe geneigte Dächer werden entlang konkaver Grundrissecken in geometrisch geeignete Flügel unterteilt. Die Segmentierung erhält Fläche, Löcher und Feature-ID; die Segmente haben eigene Firstachsen und eine gemeinsame Traufhöhe. Untergeordnete Flügel erhalten eine proportional reduzierte Firsthöhe. Kleine oder ungeeignete Schnitte werden verworfen. Ein einfacher flacher Fallback greift bei stark unregelmäßiger Geometrie ohne explizite Dachform. Die Dachübergänge sind stilisierte Höhenstufen, keine exakte Rekonstruktion oder vollständige Kehlen-/Gratberechnung. Siehe docs/roof-renderer-v3-plan.md.

Dachdetails: flache Dächer mit niedriger Attika, statische Schornsteine, eingelassene stilisierte Dachfenster, dunkelblaugraue PV-Module und aufgeständerte Module auf Flachdächern. Der Dachflächen-Sampler arbeitet auf den tatsächlich erzeugten Dreiecken; Kandidaten müssen auf einer Ebene liegen, Kantenabstand und Kollisionsradius einhalten. Generierte Industriegebäude haben ohne explizite Dachparameter zu 85 % ein Flachdach. Die Wahrscheinlichkeiten stehen unter roofDetails in render-config.json. Dachdetails werden pro Material gebatcht und folgen Gebäude-LOD, mit eigener Sichtbarkeitsgrenze roofDetailSpanM. Gauben sowie Import/Zuordnung echter Gebäudeteile und kartierter PV bleiben getrennte nächste Schritte. Keine Raucheffekte.

## Terrain: Copernicus GLO-30 (Terrain v1)

Die statische Geografie und Höhenraster bleiben getrennt. `demo-region.json` konfiguriert `terrain.snapshot`, Rasterweite (50 m) und Halo (2 km); `render-config.json` enthält `theme.terrainScale` (0.5). Im Stil-Editor unter **Gelände → Höhenintensität** sind 0 bis 3 (0–300 %) einstellbar. Der Wert wird beim Loslassen des Reglers angewandt, im lokalen Stil gespeichert und mit JSON importiert/exportiert. Geometriepositionen, Instanzen, Fundamenthöhen, Marker und Kamera werden ohne OSM-Neuimport oder vollständigen Chunk-Neuaufbau angepasst; Gebäude behalten ihre Eigenhöhe. Die Höhen in Dezimetern (EGM2008) werden im gleichen EPSG:25832-Frame wie OSM auf einer gemeinsamen Gitterlattice gespeichert. Eine geglättete DSM-Oberfläche ist kein amtliches DGM. Vertikale Skalierung ist rein visuell. Copernicus GLO-30 stammt aus https://registry.opendata.aws/copernicus-dem/; Quelle, Hash, Attribution und Wertebereich bleiben im Snapshot. Zugriff: 30.11.2026 über AWS. [Copernicus DEM licence](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM). Lizenzhinweis für abgeleitete Daten: produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.

Einmalig lokal `python -m pip install -r scripts/requirements-terrain.txt`, dann `python scripts/prepare_terrain.py` (optionales `--refresh` oder vorhandenes Copernicus-GeoTIFF via `--local-tif`). Commit des erzeugten `datasets/neustadt.terrain.json.gz`. Reguläre CI nutzt ausschließlich eingecheckte Daten; `python scripts/demo_dataset.py build` packt die Tiles in `demo-data/terrain/` aus. Ein fehlender oder ungültiger konfigurierter Snapshot führt zum Fehler; ohne Terrain-Konfiguration bleibt der Renderer kompatibel zur flachen Karte. Separate Terrain-Tiles besitzen jeweils (n+1)² Samples und identische Randknoten. `TerrainField` akzeptiert einzelne Tiles; bei künftigem Streaming muss der Host alle für ein OSM-Feature und seinen Halo nötigen Terrain-Tiles vor `setChunk` laden. `removeTerrainTile` gibt das Mesh frei und lehnt die Entfernung noch benötigter Tiles ab. Die Demo lädt ihren kleinen Rasterbestand vollständig. Keine Datenbankpflicht; PostGIS Raster bzw. ein Dateispeicher kann später denselben Vertrag bereitstellen.

Straßen, Markierungen, Schienen, Vegetationsflächen und andere Oberflächen werden in Rasterdreiecke geschnitten und dem Gelände angepasst; Bauten bleiben senkrecht auf einer gemeinsamen Fundamenthöhe je Grundriss, Dach-/Fassadendetails werden mitverschoben. Im Fernzoom wird echte flache Grundrissgeometrie statt Skalierung der Geländeordinate verwendet. Marker, Kamera und Licht berücksichtigen die Höhe. Vereinfachung: Wasserflächen werden derzeit ebenfalls dem Raster angepasst (DSM-Wasser ist oft bereits geglättet); Brücken nutzen eigene visuelle Höhenprofile und Zufahrtsrampen; keine Geländekorrektur unter Gebäuden, keine geänderte Navigation. Terrain-LOD und die Auswahl der benötigten Raster-Tiles durch einen Streaming-Manager sind gesonderte Optimierungen.

## Einrichtungen und spezialisierte Gebäude

Die bisherige Gewerbe-Konfiguration enthält zusätzlich neun abstrakte Einrichtungstypen: Feuerwache, Polizei, Arztpraxis (einschließlich Klinik/Zahnarztpraxis), Krankenhaus, Bank, Lagerhalle, Industrieanlage, Kirche und Fitnessstudio. Apotheken sind bewusst nicht enthalten. Die JSON-Selektoren unterstützen alternative Tagkombinationen; Import und Renderer verwenden dieselben Regeln. `classificationBasis` unterscheidet funktionale Tags von aus der Gebäudebauart abgeleiteten Einrichtungen. Architektur und Nutzung bleiben getrennt: eine Arztpraxis oder ein Fitnessstudio in einem Mehrfamilienhaus ändert nicht dessen Bauart. Eindeutige dedizierte Gebäudetags bzw. klar zugeordnete Funktionspunkte für Feuerwehr/Polizei/Krankenhaus in generischen ausreichend großen Bauten erhalten eigene Archetypen. Explizite Höhen und Dachformen bleiben maßgeblich; Industrie und Lager erhalten Hallenformen, Lüftungsaufbauten und Tore, Feuerwachen markante rote Rolltore, Krankenhäuser große Baukörper und Eingangsvordächer, Kirchen behalten den bereits vorhandenen Spitzenturm. Geeignete flache Krankenhausdächer können eine stilisierte H-Markierung erhalten; kartierte Helipad-Punkte/Flächen werden als Kontext importiert, benachbarte kartierte Landeplätze unterdrücken generierte Dachmarkierungen. Bei benachbarten Krankenhausgebäuden erhält bevorzugt das größte Gebäude eine synthetische Markierung, sofern das Dach geeignet ist. Es handelt sich nicht um betriebliche Landeplätze oder neue Navigationsziele; separate bodennahe Helipad-Modelle sind noch offen. Die vorhandenen Icons, Cluster, Hover-Dachfärbung und Auswahl funktionieren auch für diese Kategorien; die rechte Filterliste gruppiert Gewerbe und Einrichtungen. Bestehende öffentliche API-Namen bleiben kompatibel. `feature/**`-Pushes führen die gleiche Validierung und Preview-Build aus, Pages-Deployment nur von `main`.

## Wald-Rendering

OSM `natural=wood` und `landuse=forest` behalten eine gemeinsame, kachelbare 128×128-Kronentextur mit Mipmaps. Bis 850 m Zoomspanne (Style Editor) ergänzen instanzierte, kameragerichtete Alpha-Cutout-Billboards aus einem gemeinsamen Laub-/Nadelbaum-Atlas die Waldfläche. Bis 85 m wechseln vollständige Chunks auf instanzierte Low-Poly-Bäume in 64-m-Zellen mit Frustum-Culling. Die deterministische Platzierung respektiert Polygonlöcher, kartierte Bäume, Gebäude, Straßen, Schienen und Gewässer. `forestGeometry` begrenzt die Dichte und die Zahl der Bäume pro Owner-Chunk (standardmäßig 2048). Sehr große Polygone werden gröber beprobt. Einzelbäume, Parks, Obstgärten und Gartenvegetation bleiben unabhängig.

### Gruppierte Dach-Photovoltaik

PV-Anlagen sind zusammenhängende rechteckige Felder mit schmalen Modulspalten, deterministischer Hoch-/Querformatauswahl und Ausrichtung an der tatsächlichen Dachfläche. Wohnhäuser erhalten höchstens ein Feld, Villen und Mehrfamilienhäuser höchstens zwei, Industrie bis zu vier Felder (maximal 48 Module). Flachdachreihen sind um 12° aufgeständert und haben Reihenabstände. Die Planung prüft ganze Feldgrundrisse inklusive Randabstand, Dachneigung, Innenhöfe und belegte Bereiche. Bestehende Wahrscheinlichkeiten und LOD bleiben erhalten. Lokale Feldvorlagen werden nach Zeilen/Spalten/Format/Montage gecacht und für den bestehenden Chunk-Materialbatch transformiert. Zwei Dreiecke pro Modul statt zwölf bei Einzelboxen; die vereinfachte Aufständerung benötigt keinen separaten Materialbatch. Damit bleibt maximal ein PV-Draw-Call pro sichtbarem Chunk erhalten, unabhängig von der Anzahl seiner Felder. `solarGroups` und `solarModules` zählen generierte Gruppen und Module. Platzierung und Maße sind visuelle Designwerte, keine realen Installationsdaten.

## Terrain bridges (BRIDGE-001)

Kartierte Straßen-, Fuß-/Radweg- und Schienenbrücken erhalten einen parametrischen Brückenkörper mit Widerlagern, geeigneten Pfeilern und Geländern. Balken-/Holzstege und vereinfachte Bogenbauwerke werden unterstützt; weitere Tragwerksarten verwenden vorläufig den Balken-Fallback. Verkehrsoberflächen und Markierungen verwenden dasselbe Höhenprofil und schließen mit sanften Übergängen an eindeutig passende, geometrisch verbundene Wege an. Die Höhe berücksichtigt das Gelände und kreuzende tieferliegende Verkehrswege; Maße und Stützen sind visuelle Näherungen, keine vermessenen Daten. Eindeutig zugeordnete Grundrisse können ein gemeinsames Tragwerk für geometrisch und höhenmäßig kompatible parallele Träger bilden; komplexe Mehrträgergrundrisse bleiben separat. Angehobene Zufahrten erhalten einen Geländeanschluss aus Stützwänden. Terrain-Relief kann live verändert werden, ohne Chunk-Neubau. Der Plan ist rein visuell, erzeugt keine neuen Brückenstandorte oder Routingverbindungen. Fehlende OSM-Topologie und unter Umständen sehr kurze Zufahrten begrenzen die Genauigkeit. Geländer werden im Fernzoom ausgeblendet, Tragwerke bleiben gebatcht.

### Render-Performance

Der Demo-Start lädt Vektordaten und Gelände parallel mit begrenzter Vektor-Prefetch-Queue, rendert früh einen progressiven Zwischenstand und aktualisiert globale Marker erst nach der Chunk-Kompilierung. `setChunk(chunk,{deferRefresh:true})` erlaubt Hosts dieselbe Batch-Strategie; anschließend `refreshBusinesses()` aufrufen. Waldflächen verwenden im Fernzoom die gemeinsame Textur; Instanzen sind auf die eingestellten Nah-/Mittel-LOD beschränkt. Die Ferntextur ist eine mipmapped, wiederholbare Kronentextur. Marker werden synchron bei geänderter Ansicht bzw. Daten/Filter neu gruppiert; die Minimap berechnet den Terrain-Viewport nur bei Änderung. Fernsicht verzichtet auf Bloom, im Stillstand ist die Ausgabe auf 30 FPS begrenzt. Kleine Dreiecke innerhalb eines Terrain-Rasterdreiecks überspringen unnötige Clipping-Schritte. Die Werte sind konservative Startparameter, keine garantierten FPS.

Segmentabstände vermeiden temporäre Vektoren und wiederholte Wurzelberechnungen. Im Demo-Stillstand bleibt die Shadow Map bis zur nächsten Kamera-/Terrainänderung gültig. Startup-Zeitwerte (erste Vorschau, Chunk-Kompilierung, vollständig bereit) werden in der Browserkonsole als `WOC startup metrics` ausgegeben.


## PERF-001: reproduzierbare Chunk-Baseline

Der Produktionsimport blieb in PERF-001 bei 2.000 m (`demo-region.json`). Der additive Index v2
(`version: 1, manifestVersion: 2`) enthält `chunkSizeM`, `cellBounds`, `featureBounds`
(und das kompatible `bounds`-Alias), Feature-/Kontextanzahlen und UTF-8-Dateibytes.
`queryChunkIndex` aus `src/chunk-index.js` selektiert nach tatsächlichen Bounds,
nicht nach der nominellen Zelle. Die öffentlichen WorldChunk-v1-Daten bleiben unverändert.

Vergleich vom selben committed PBF, ohne OSM-Download (Python-Abhängigkeiten und npm vorher installieren):

```sh
for size in 2000 1000 500; do
  python scripts/demo_dataset.py build --chunk-size "$size"
  node scripts/check-demo.mjs "perf-data/$size" "perf-data/$size.json"
done
python scripts/compare-chunks.py
```

Explizite Varianten landen getrennt in `perf-data/SIZE`; sie überschreiben niemals
`demo-data`. Direkter Importer: `--chunk-size 500 --output <neuer Pfad>`.
Terrain bleibt aus dem Originalsnapshot mit 50-m-Raster und unveränderter
Terrain-Kachelgröße/Datum. Der 220-m-Halo und geometrische Erweiterungen bleiben
unverändert. Vergleiche `contextProfiles` mit `ownedProfiles`: Straßen/Brücken brauchen
zusammenhängende Nachbarn; Gebäude und Business-POIs benötigen die Zuordnung,
Parkflächen und Stellplätze die angrenzenden Wege. Keine pauschale Halo-Reduktion.
Der Vergleich prüft vollständige Feature-Inhalte, IDs, Kontextreferenzen und Provenienz.
Der Faktor (Owned + Context) / Owned misst Kopien, nicht zusätzliche OSM-Features.

Browser-Baseline mit gleichem 900×600-Viewport, Übersicht, Minimap-Pan und Bahnhof:

```sh
node scripts/build.mjs --chunk-size 500
python scripts/check-browser.py perf-dist/500 --metrics perf-data/browser-500.json
```

Analog 2000/1000; der explizite Build liegt getrennt von `dist`. Im Browser enthält
`window.wocPerformance` Zeiten seit Navigation, Download/Body und JSON-Parse pro
Chunk, Compile, erste echte Karte und Bedienbarkeit, Render-Submit und Frameabstände,
Draw Calls, Dreiecke, Geometrien und Texturen. Render-Submit umfasst CPU-Treiberarbeit
und eventuell erste Uploads; GPU-Upload und GPU-Zeit sind nicht separat zuverlässig
messbar. Bufferbytes sind eine Schätzung, kein GPU-RAM. Node-RSS ist Stichproben-RSS,
kein GPU-RAM. Browser-CI nutzt SwiftShader; echte Pixel-/Mobilhardware fehlt.
500 m erst nach zusätzlichen Streaming-Messungen aktivieren, wenn die p95/maximalen Chunkkosten sinken und
zusätzlicher Kontext, Bytes, Draw Calls und visuelle Regressionen akzeptabel bleiben;
sonst 1000 m prüfen. Keine Verbesserung ohne Messergebnis behaupten.


## PERF-002: partieller Kartenstart und Viewport-Streaming

Produktionsraster 1.000 m; DEM weiterhin 2.000-m-Tiles mit 50-m-Samples und identischem
Snapshot. Der Host startet den Renderloop vor Detail-Downloads. Der Start blickt
auf 620 m am Kartenmittelpunkt; ab 3.000 m Span wird die kompakte, stilabhängige
Übersicht statt Vollwelt-Geometrie gezeigt. Minimap und globaler POI-Katalog
sind unabhängig von der Detailkarte; die Katalog-ID wird nach Chunk-Mount durch
den tatsächlichen Eintrag aufgelöst. Die Übersicht enthält vereinfachte OSM-Flächen
und Hauptwege; kleine Einzelgebäude und Nebenpfade bleiben im Detail sichtbar.
Coarse DEM behält Original-Tile-Ränder; der Host ersetzt nur tatsächlich geladene
Tiles. Höhen außerhalb der Fine-Coverage sind grobe Fallbacks, Raycast verwendet
geladene Höhen oder die lokale Fokus-Ebene.

`ChunkStreamingController` arbeitet mit tatsächlichen Feature-Bounds, projizierten
Kamerastrahlen auf ein konservatives Höhenintervall (inkl. Relief und 300 m Gebäude),
Sicherheitsrand und einer Randkachel. Sichtbare Bildschirmbeiträge zuerst, danach
Nähe; maximal 2 parallele Pipeline-Jobs auf kleinen/touch Geräten, 4 auf Desktop.
Stale Jobs werden abgebrochen, nach Prepare und Yield erneut geprüft. Fehler bleiben
lokal (3 Versuche, exponentieller Backoff); Ready-Cap 24/40, einfache LRU-Verdrängung
nicht benötigter Chunks; vollständige Speichereviction folgt in PERF-003.
Terrain-Requests teilen referenzgezählte Abhängigkeiten über Owned und Context;
Freigabe erst nach Chunk-Unmount. Kompilierung und JSON-Parsing laufen ausschließlich in Modul-Workern. Montage erfolgt über vorbereitete, atomare Scene-Commits.

`window.wocPerformance` enthält Startzeit, erste Karte, Eingabebereitschaft,
Initial-Settle, Chunk-/Terrain-Downloads und Bytes, Compile-Zeiten, Frameintervalle
und Render-Submit. `scripts/check-browser.py dist --metrics browser-baseline.json`
zeichnet Browser-Netzwerktrace und Kameraroute auf. Node-RSS/SwiftShader sind keine
Mobilmessung. Für einen reproduzierbaren Vergleich erzeugt die PERF-002-CI zusätzlich
eine Vollstart-Baseline des PERF-001-Commits mit derselben initialen 620-m-Kamera.

## PERF-003: Chunk-Culling und Residency

Der Renderer hält eine 3D-AABB aus allen Mesh-/Instanz-/Linien-Bounds je Chunk vor,
inklusive vollständiger Gebäudehöhe und einem konservativen Bereich für Terrain-Scale 0–3.
Aktuelle Bounds werden nach Relief- oder Markierungsänderungen neu berechnet. Der Host
übergibt die Hauptkamera und optional die gerichtete Schattenkamera; Gruppen außerhalb
beider Frusta werden deaktiviert. Markersicherheit: 64 px erweiterter Frustum, globale
Katalogdaten bleiben erhalten. Schatten-only-Gruppen bleiben für die Schattenkarte verfügbar. Der Demo-Host aktualisiert
bei Bedarf die Schattenkarte in einem separaten 1×1-Probe-Pass. Danach deaktiviert
`withMainPass()` alle Geometriegruppen der Offscreen-Chunks, während Marker am
Sicherheitsrand weiter zugelassen sind. Die Frame-Metrik enthält zusätzlich
`mainCalls`, `shadowCalls`, `mainTriangles`, `shadowTriangles`; der Gesamtzähler
enthält weiterhin alle Pässe einschließlich Postprocessing.

Konfigurierbare Limits im Controller für Anzahl, CPU-/GPU-Buffer-Schätzung und Pending-
Vektorbytes. Demo-Startwerte: Desktop 40 Chunks / 896 MiB CPU / 640 MiB GPU / 64 MiB pending;
Touch/kleine Viewports 24 / 384 / 256 / 32. Das sind keine gemessenen Hardware-Grenzen.
CPU-Schätzung umfasst Buffer, explizite typed arrays, Terrain-Samples und 2× serialisierte
Vektorbytes als Proxy für retenierte JS-Daten; GPU-Schätzung umfasst alle residenten
Geometriebuffer (auch nicht hochgeladene), geteilte Fine-Terrain-Buffer und Coarse-Übersicht.
Keine exakte JS-Heap-, Treiber-, Textur- oder GPU-Allokationsmessung. Kurzzeitige synchrone
Compile-Allokationen und notwendige geteilte Daten können das Budget transient überschreiten.
Bei Druck: veraltete/ferne Chunks zuerst, danach Randzone; sichtbare und ausgewählte
Prioritäten zuletzt. Falls selbst diese nicht passen, wird Detail deferred, bis sich die
Ansicht um 150 m ändert; globale Übersicht/Marker bleiben und dekorative LODs werden
reduziert. Bei Budgetdruck nutzt auch Fine-Terrain die kompakte Kartenübersicht als
Textur, damit zurückgestellte Detail-Chunks keine leeren Flächen erzeugen. Verdrängung berücksichtigt Distanz/LRU mit 1,2 s Hysterese; kein permanentes
Reload desselben budget-deferred Chunks. Pending/Prepared und montierte Residency sind
separat; tatsächlicher GPU-Upload erfolgt lazy in Three.js. Shared Terrain über Refcounts.

`window.wocResidency.snapshot()` zeigt Resident/Visible/Shadow-only, Terrain,
Owner, Cache, Evictions und Budget. `dispose()` bricht Jobs ab, wartet auf laufende
Abbruchpfade und räumt Geometrien/Terrain auf. Context-loss pausiert Jobstarts und Renderloop,
Restore setzt sie fort. Cluster-Texturcache 128 nicht referenzierte Einträge (aktive
Cluster werden nie vorzeitig entsorgt). PERF-003 vergleicht dieselbe Browser-Rundreise
mit PERF-002; keine ungemessenen FPS-/RAM-Versprechen.

## CPU Geometry Compiler (PERF-004)

`compileChunk(chunk, config, {terrain, quality: 'full', signal, checkpoint})` (also exported from `./geometry-compiler`) computes the chunk entirely on the CPU, without a Scene, WebGL, DOM, renderer materials or textures. It accepts a read-only metric chunk/config and an optional populated `TerrainField` (same frame; required tiles must be loaded). The synchronous cancellation hook is checked at phase boundaries; this is not yet a Worker scheduler.

The version-1 `CompiledChunk` contract contains compiler/schema versions, chunk/frame ID, configuration/data/terrain revision fingerprints, quality, ordered group descriptors, conservative bounds, counts, business/transit metadata and marker anchors. Mesh attributes are Float32Arrays with itemSize/normalized; optional triangle indices are Uint16/Uint32 arrays. Instance entries contain a primitive ID, material role, packed column-major matrices and optional base/raw terrain elevations. Rail overview entries contain segment positions and optional base/raw Y arrays. Feature ranges use vertex offsets; roof tint/glow are initially zero and updated by the mount-side hover/filter system. Primitive geometry and textures/materials are mount assets; business signs and markers are constructed there from plain metadata.

`transferList(payload)` returns every unique ArrayBuffer; transfer with `structuredClone(payload, {transfer: transferList(payload)})` or postMessage. Source chunk metadata remains available to rebuild road markings using the current terrain/style; callers must not mutate it. The receiving renderer owns all transferred buffers: mounting consumes them for mutable terrain, shading and roof effects, so do not mount the same payload twice or transfer it again while mounted. No retained second copy of vertex or instance arrays is needed. `validateCompiledChunk` checks versions, buffer budget, types, lengths, finite values, bounds, triangle indices and feature ranges. Revisions detect stale inputs, not malicious tampering.

`WorldRenderer.mountCompiledChunk(payload)` validates input, frame, material roles, ownership and current config/terrain/data revisions before constructing the replacement group. `setChunk(chunk)` remains the synchronous compile-and-mount wrapper. The normal renderer removal/terrain pinning and disposal path owns the mounted assets. Live terrain scaling updates retained raw elevation attributes; marking changes recompute only the road-marking output from retained source data, without retaining compiler closures. The initial format supports full quality; future Worker/quality scheduling belongs to later PERF issues.

Tests: `npm run check` exercises existing renderer fixtures and compiler roundtrips; `node scripts/check-compiler.mjs demo-data [baseline-checkout] [report.json]` tests transferred real chunks and compares mounted attributes, groups, counts, feature ranges and matched compile+mount timings (three representative chunks, three alternating measured runs after warmup). CI checks against the merged PERF-003 baseline; compile and mount timings are reported separately, including transfer/validated mount. The performance guard allows 35% paired-median noise or a 30 ms absolute difference; no speedup is assumed. The regular offline import, full demo compile, build and Chromium checks remain in place.

## Chunk Worker Pool (PERF-005)

The demo compiles the existing full-quality CPU payload in persistent module workers. The versioned Pages build bundles the worker and its Three/Clipper imports locally with esbuild; no importmap, CDN or cross-origin isolation in the worker. Defaults reserve CPU for the UI, cap workers at two on mobile and four on desktop, and reduce active slots under sustained frame/memory pressure. Streaming slots bound both input and completed payloads; desired chunk priority is read dynamically. Terrain snapshots include only required/padded tiles plus the immutable coarse fallback. Input buffers are cloned, output buffers transferred once. Active cancellation terminates the worker (synchronous compiler cannot receive a cancel message mid-call); one pool retry plus existing bounded streaming retries isolate failures. Unsupported Worker environments or explicit `?workers=0` use the synchronous renderer; a supported worker that repeatedly fails reports the chunk error rather than blocking the UI silently. `?workers=1`, `2`, `4` cap parallelism for comparisons. The atomic frame mount queue has a soft 4 ms budget; individual full payloads can exceed it and overruns are recorded. The current schema has only full quality. Fetch and JSON parse remain in the existing adapter pending measured benefit. `window.wocPerformance` exposes worker usage, mount queue overruns and compile timings.

Live road-marking edits use the same pool with a marking-only job and one extra reserved queue slot. Existing markings remain visible until each replacement is ready; edits cancel superseded jobs, and evicted chunks are ignored. The synchronous renderer API remains the default for external callers. The browser regression waits for actual marking replacements after editing and resetting the style, rather than only testing localStorage.

Large full-quality mounts now stage strict payload validation and individual geometry/business/transit entries in detached groups, yielding through the frame queue before an atomic ownership commit. Cancellation disposes staged assets. The 4 ms target is soft: individual identity, bounds, geometry or commit steps can still overrun; `mountQueue.slices`, `maxMs` and `overruns` quantify that. Browser benchmark timing uses a monotonic callback clock rather than the rAF frame timestamp.

Detached chunk preparation runs in independently scheduled, cooperative 4 ms CPU tasks (`TaskPreparationQueue`), not one slice per animation frame. Only the final ownership/scene commit runs in `FrameMountQueue`. Both queues expose separate slice/drain metrics; streaming slots continue to cap queued and detached results. Cancellation disposes staged objects and prevents stale commits. The browser startup timeout remains unchanged and reports pipeline diagnostics on failure.

Fetch/decode/JSON parsing for demo configuration, index, vector chunks and terrain assets runs in a single bounded version-local `json-worker.js` module worker (queue capped at 12), using the existing job timeout/cancellation/retry lifecycle. The compiler reserves one slot for the loader where possible; Module workers are required in the interactive demo. JSON structured-clone/deserialization and schema checks still cost main-thread time; `mainParseMs` only measures explicit decode/JSON.parse. Browser regression verifies worker URL, concurrency, zero main-thread explicit parsing and real chunk request coverage.

Pages startup: the versioned demo entry and both workers are locally bundled ES modules; source files remain available for benchmark and diagnostic imports. A module-fetch rejection is retried once with a fresh query URL, without retrying application exceptions. The hotfix PR simulates an initial entry-module network failure and asserts that a real map starts after recovery. Deployment additionally checks the canonical public URL in Chromium, including the release ID, JavaScript response, actual worker URLs and first rendered chunk; failed requests and console errors are logged. The earlier curl-only preview probe was insufficient to detect a broken module graph on the public CDN.

PERF-006 WIP: coarse, medium and full compiler payloads are versioned; the streaming controller can keep an existing resident while a replacement is prepared, and can retain residents in the overview. The public default `setChunk`/`compileChunk` remains full. This increment does not yet implement 500-m ownership/parent coverage or the matched real-scene LOD benchmark; do not merge until those requirements and browser checks are complete.

### PERF-006 follow-up: parent coverage and terrain seams
The default ownership grid is 500 m. The offline importer records 1 km and 2 km parent partitions and the original owner of each simplified overview feature (including long features crossing parent boundaries). The demo composes a 2048² terrain atlas from only the active parent owners. Near views replace individual owners immediately; far views display 2 km parent groups and retain bounded child residents. Parent features are raster overview representations, not pickable meshes. Global marker fallback is keyed to actual visible local entries. Coarse mesh, host height and worker fallback share exact triangulated DEM sampling and original 50 m border samples; camera ray picking can hit unloaded coarse terrain. The raster fallback changes the lighting appearance of terrain; browser screenshots and measured draw calls/compile time still need to be reviewed before merge.
The follow-up PR runs a matched coarse/medium/full benchmark on the same real 500 m chunks, checks ownership and payload/triangle reduction, records mounted renderable counts, and uploads actual Chromium camera-route metrics and screenshots. CPU mount/compile times are measured separately; mounted renderable counts are estimates, not actual GPU draw-call measurements.

### PERF-011 implementation in progress
The importer emits 100 m ownership-preserving detail-cell metadata inside the 500 m base grid, including local conservative DEM ranges from the original elevation samples. The browser now ranks these against the actual orthographic frustum and screen center before issuing compiler work. Off-screen siblings needed for parent coverage request coarse geometry only; already mounted higher quality is reused on zoom-out. The initial visible full request starts with medium geometry. Streaming diagnostics expose requested visible/background quality and per-job fetch/terrain/compile-wait/total time. This first increment still compiles entire 500 m base ownership chunks and is not the final independent microcell/layer compiler. Shader windows, incremental patches, persistent caches, prefetch and matched browser timings are still required.

Compiled geometry cache runs inside compiler workers: bounded RAM LRU (8/24 MiB per worker), shared IndexedDB (48/192 MiB, 256 entries), SHA-256 key over release, source, full configuration, quality and padded terrain input. RAM hits are cloned before transfer; disk entries are independently cloned by IndexedDB. Cache storage failure falls back to compilation. The cache's RAM reservation is included in streaming budget. `?cache=0` disables it for cold comparisons. A real Chromium test checks cold/RAM/new-worker IndexedDB parity and invalidation on quality change. This cache still operates at base-chunk granularity until independent detail layers are implemented.

## CI / Deployment (PERF-012)

One Pages workflow replaces the duplicate Feature and Forest jobs. PRs run once, older commits are cancelled. Fast scope keeps every JS/Python test, validates all chunk schemas, ownership, detail cells and terrain borders, compiles/mounts 16 deterministic real chunks in all three LODs, builds once, and starts the actual bundled map in Chromium under a subpath. The selected IDs, categories and timings are in `fast-demo.json`. Every pull request runs fast validation, regardless of changed files, including renderer, CI and dataset changes. Full geometry compilation and extended browser/performance regressions run only nightly or by explicit manual dispatch. See `scripts/ci-scope.py`. Nightly and manual full runs retain whole-dataset validation, detailed browser, worker/cache/LOD, recovery and residency tests, plus detail-layer comparisons if present. Historical baseline comparisons are available separately by manual dispatch on compatible revisions; they no longer run by branch name. Manual `fast` is useful for isolated latency measurements. Run manual `full` on the relevant revision when an issue requires explicit performance or regression evidence before merge; fast CI alone does not demonstrate a performance improvement.

Data cache keys include exact source snapshots, demo region, import/terrain scripts, requirements, Python and installed dependency versions, with no loose restore keys. Cache misses rebuild offline. Build still checks source/terrain identity; the PR validation checks all generated data even on cache hits. npm uses a lockfile if present (none is currently committed; direct dependencies are pinned), pip and Chromium downloads are cached. Theme-only config changes do not invalidate raw imported geometry. Main builds the exact merge SHA once, publishes only on push to main, then checks canonical public entry/version and real worker-backed browser startup. No full post-merge repetition. Do not bypass required CI via manual workflow: if branch protection currently requires the retired Feature/Forest contexts, an administrator must migrate those required contexts to the new `build` job before merge. The GitHub integration currently cannot read protection rules (403); do not assume there are no required checks. Deployment and warm/cold speed goals still need actual CI measurements. The open PERF-011 PR must be updated against this workflow after merge, keeping its detail-layer tests and without overwriting the new workflow.

### PERF-011 follow-up: building-detail layer
The demo compiles the original building shells and accurate roof shapes without facade/roof decoration, then requests independent 100 m building-decoration cells based on the camera frustum. The original owner chunk, picking and business roofs remain unchanged. The worker reuses the most recent building layout context and the cache includes the layer and cell identity. Only roofDetails/windows/buildingDetails groups are attached; higher-quality base replacement preserves existing compatible patches. Layers share the existing mount/preparation queues and are counted in chunk residency.  This is an incremental building layer implementation; street/terrain/vegetation layering, shader evaluation, background prefetch, adaptive shadows and matched browser performance evidence are still outstanding.
The follow-up includes a real-terrain compiler parity benchmark (four density quantiles), exact triangle and instance multiset comparison for all building-detail cells, and a scene regression that checks atomic attachment, unchanged feature ownership, persistence across base quality changes and disposal. Compiler timings are not end-to-end browser latency.

The matched Chromium detail benchmark uses a fresh browser context for each mode, disables the compiled cache, visits two actual building locations and returns to the first at 65 m span, and records first visible building body / complete visible cell readiness, frame metrics, and screenshots. Camera positions are selected deterministically from the real OSM data. Results are hardware-specific readiness measurements, not guaranteed frame or input latency. A detail result that is no longer visible is not committed; already-running work may finish to avoid destroying the worker's layout cache.

Fixed demo zoom policy (world meters, independent of screen height): above 1000 m use the uniform parent atlas and issue no child detail jobs; at 1000–301 m request simple building bodies, and at 300 m or closer permit windows, facade details, roof details and street lighting. Existing higher-quality payloads stay cached within residency budgets but cannot override these display thresholds. Visible medium requests skip the redundant coarse compilation because the parent atlas covers the area until activation.  Chromium regression revisits 1215 m and 900 m after warming full geometry and asserts no leaked detail layers.

The two world-meter limits are editable live under Stil bearbeiten → LOD / Zoom, defaulting to 1000 and 300 m. The existing version-1 visual preset stores, exports, imports and resets them; older presets receive defaults. The limits drive both streaming and visibility, with the old individual building/window/lamp thresholds hidden in world mode. Threshold-only edits do not clear resident geometry. The overview intentionally uses the same raster parent representation everywhere. At closer zoom, unavailable geometry still has a temporary lower-LOD fallback to avoid holes while it loads.

### PERF-011 latency follow-up
The real importer now records building-only candidate bounds and local DEM intervals inside each 100 m cell; empty or offscreen building cells never enter the building-detail queue. The scheduler permits a bounded number of concurrent jobs, including detached CPU preparation and pending frame commits. A per-source worker-input cache and per-slot context token avoid re-sending source/config/terrain while the same immutable snapshot remains resident; worker affinity favors the matching slot. Detail replies omit the duplicate source/IDs and the host restores the verified original source. Legacy payload/schema validation remains, but mounted source metadata is not recursively revalidated for every patch. Worker telemetry exposes context uploads/reuse, compact replies and peak detail concurrency. The identical camera benchmark is still required; none of these changes alone proves the end-to-end target.

Medium-to-full worker upgrades now omit already mounted building-shell/footprint buffers when their source, configuration and terrain fingerprints match. The renderer moves those exact existing scene objects into the replacement group, preserves building statistics and compatible detail patches, and rejects an upgrade without a matching resident base. Non-building full-quality geometry is still compiled; the standalone compiler remains available for offline geometry generation. No downgrade or detail-threshold change regenerates resident building geometry.

The matched camera report includes first visible body, first visible detail, all visible building-cell readiness, queue/worker counters, context reuse and base upgrade metrics. Historical timings before building-only selection are not directly comparable because empty and offscreen cells are no longer counted. The explicit `Explicit viewport detail benchmark` workflow runs manually or when the `benchmark:detail` label is added to a PR (remove/re-add to repeat), never on ordinary commits. The benchmark reports foreground latency and whether the 1 s target is achieved; a green functional run is not proof of speedup.

#### PERF-011: second latency iteration
The P0 matched report measured 6.38 s vs 6.99 s legacy; first visible building latency was still 5.70 s. The primary building owner is now prioritized ahead of long generic features, and individual resident chunks replace their own raster features without waiting for 1 km siblings. The raster draws only non-resident owners, maintaining whole-feature identity. A separate selection cap (24/40) and bounded residency cap (48/128) allow previously visited geometry to stay resident under existing CPU/GPU byte budgets. Detail patches have non-shadow-casting entries and do not request shadow regeneration.  the explicit benchmark compares legacy, P0 and the current renderer on identical building cells with persistent cache disabled. Full raster coverage and LOD regressions still need browser verification.

#### PERF-011: detail-first scheduling and incremental patch accounting
The independent owner / residency benchmark on f2a31cf measured 6.22 s mean against 9.66 s legacy and 8.21 s P0. Return to the resident area was 86 ms with no new jobs, but the two new locations still needed 9.78 and 8.79 s. The next iteration defers full environment upgrades while visible building detail work remains eligible (initial medium/base jobs still run, and failed/deferred work or exhausted budgets cannot intentionally block upgrades). Detail jobs wake after successful mounts instead of waiting for an additional animation frame. A committed detail patch updates cached chunk bounds and buffer accounting from the new layer alone rather than rescanning the entire chunk; tests compare the estimates with the canonical traversal. The current benchmark reports cold and return latency separately; compare archived revisions externally. The production pipeline uses incremental accounting. Material merging across cells, shader windows and predictive prefetch remain future work.

#### PERF-011: remove unsuccessful experiments
The fd5b274 shader experiment regressed foreground readiness (3.30 s vs 2.35 s mesh) and increased estimated GPU buffer bytes. The facade shader, optional mode, payload attributes and tests are removed; windows are exclusively real geometry. The f317d8b reversible cross-cell batching experiment reduced settled draw calls by 6–13 but held duplicate buffers without a demonstrated loading-time gain. It is also removed. Regular material batches and instancing within individual detail cells remain. Compare historical revisions externally, not by switching the production renderer.

Directional prefetch reads at most one speculative raw vector request when foreground work is settled, with bounded 4/8 MiB buffers, cooldown, cancellation and memory accounting. It performs no speculative compilation. Prefetch benefit still requires a continuous-pan measurement. The explicit camera benchmark measures the current production pipeline on a fixed route with cache disabled.

The interactive demo now requires current terrain, parent coverage, and 100 m building metadata and module Web Workers. Missing prerequisites are reported rather than silently switching pipelines. Historical renderer modes are removed. Compare older revisions through Git; the explicit camera benchmark exercises only the current implementation.

Only fixed world-meter LOD thresholds remain. Older per-feature LOD settings are ignored when importing visual presets so colors and other settings survive migration. Medium and full share the same building body/roof compiler. Offline compiler and direct library methods remain intentional APIs for data validation and tests, not browser fallback modes.

The streaming controller now accepts explicit viewport selections and requires a compiler, detached preparation and a mount queue. It no longer offers the old bounds-ranking, synchronous mounting, partial mount or overview-eviction path. Unit tests inject fake payloads through the same stage contract. This is a deliberate streaming API change; the standalone compiler remains available for offline use.

### PERF-007 – adaptive host graphics and demand-driven rendering
The demo exposes Auto / Mobile / Balanced / High, persisted independently of visual styles under `woc-world-render.quality.v1`. Manual profiles are fixed; Auto uses hardware only for its starting profile and changes DPR in steps after sustained active frame pressure, ignoring known streaming work and idle gaps; recovery is deliberately slower. Mobile disables bloom and shadow casting, Balanced limits shadow size/range, High uses the previous visual effects. Antialiasing is selected at WebGL context creation; switching profiles does not recreate the renderer. Bloom resources are lazy and released when inactive. The render loop wakes for interaction, terrain/geometry commits, streaming work, camera motion or actual roof/cloud animation, suspends while hidden and skips idle drawing. Marker camera changes are limited to 20 Hz during movement with an exact final update. The fixed, configurable world-meter building LOD thresholds and production geometry path are unchanged. Browser timing, idle frame counts, picking and visual regression validation are required before merge.

The issue-specific `Explicit graphics profile benchmark` workflow runs on demand or via `benchmark:quality` label. It checks full real geometry, the browser regression, matched High/Mobile camera motion at device scale factor 2, idle and synthetic hidden-tab suspension, profile persistence, resize and touch input. Reports distinguish actual frame intervals, CPU render submission and draw calls; SwiftShader is not representative of a physical phone GPU. Standard PR CI stays fast.

The first completed profile comparison (6217c11, SwiftShader, 900×600 CSS viewport, device scale factor 2) measured High/Mobile median frame interval 500/33.3 ms, p95 849.9/33.4 ms, median draw calls 307.5/244, route elapsed 7021.5/492 ms, and zero idle frames in both profiles. The subsequent full UI regression detected the attribution panel intercepting the station button at 900×600. The sidebar is now height-bounded by the actual attribution panel height, with internal scrolling and a hit-test regression assertion. No physical device FPS claim is made.

## Neighbour geometry prefetch and chunk diagnostics
The old raw-JSON-only speculation is replaced by the normal staged worker pipeline for a one-chunk-width expanded camera frustum. Up to 8 desktop / 4 mobile neighbouring owners and 24 / 8 nearby detail cells are selected; the last pan direction biases the order, but stationary cameras preload in all directions. Visible selection remains first; background starts only when foreground jobs and visible detail work are eligible/settled, with at most one speculative chunk pipeline at a time and 15% CPU/GPU headroom. Already mounted chunks are promoted without refetch/recompile if their quality satisfies the new visible target. Overview still requests no child chunks. Existing byte and residency limits remain authoritative; a fast pan or insufficient dwell/budget can still outrun prefetch. `?prefetch=0` disables speculation for cold benchmark comparisons, not a different rendering pipeline. Enable **Debug: Chunks & LOD** (or `?debug=1`) for the same colour-coded actual owner grid in the main map and minimap. Fill shows resident LOD (teal = full base with some detail cells absent), border shows job state and foreground/prefetch/cache selection, labels show loaded → requested LOD and resident/total building detail cells. Debug is off by default; `window.wocPerformance.prefetch` reports actual background readiness and promotions. Debug overlay is a separate pointer-transparent canvas, not extra WebGL draw calls.

The expensive expanded view scan is cached across short pans and refreshed on mouse release, significant movement or camera/LOD changes. Foreground details can reclaim speculative cell space, and budget-deferred neighbours get a new attempt on promotion. The opt-in `Explicit pan prefetch benchmark` (`benchmark:pan` label or manual dispatch) uses a real 220 m mouse drag at 202 m span in Chromium, compares cache-disabled prefetch/cold contexts, records first full owner/visible-detail readiness and asserts no refetch or recompile of a resident prefetched target. The nightly suite runs the same regression. The Fast-CI smoke test checks that both diagnostic overlays actually paint and can be disabled. Numerical performance improvement must be measured, not inferred from background queue size.

After PERF-007 merged, the geometry prefetch and debug layers use the demand-driven render loop and preserve the adaptive graphics controls. The pan benchmark chooses its route using the same real camera planner without moving the live camera or waiting for stale 10 Hz debug pixels. It asserts the production selection before drag, verifies a real map hit test, and retains the strict resident/no-refetch/no-recompile assertions, including one prefetched building detail cell. Initial foreground settlement explicitly wakes the loop to schedule the neighbour ring. Route rejection reasons are reported if no candidate qualifies.

## Streaming settings and zoom prefetch
Render Lab now exposes a persisted 0–5 chunk-ring prefetch radius (500 m per ring) and a 16–256 resident chunk limit. Mobile defaults to 48 and desktop to 128; CPU/GPU and pending-byte budgets still take precedence. Radius zero disables offscreen speculation, not preparation of visible overview owners. Overview remains exclusively raster-rendered, but the currently visible owners are ranked and prepared as hidden medium geometry before surrounding chunks. In overview, the selected set is capped by the user cache limit; closer zoom keeps the existing foreground selection cap while allowing the background ring to use the remaining capacity. Background work starts only after camera motion and foreground jobs settle. Decreasing the cache limit cancels excess selection and evicts stale residents immediately. Diagnostics distinguish zoom targets from ordinary offscreen targets and show ready counts. The benchmark query `?prefetch=0` still disables all speculation.

The overview texture now uses the same fixed 2048² allocation for a padded, quantised camera-local raster window rather than stretching one bitmap across the entire world. The atlas is regenerated from the vector overview, clipped by per-feature bounds, and reused for small pans. Coarse and fine terrain share the same world-to-local UV transform, trilinear filtering and bounded anisotropy. Only atlas-intersecting owner changes invalidate its content. CPU and mipmapped GPU texture bytes are accounted separately. The deterministic importer now simplifies overview geometries at 3 m rather than 12 m; feature selection remains unchanged, so the overview is still intentionally simpler than LOD1. Reimport of the committed PBF occurs in CI because the importer hash changed. `window.wocPerformance.overviewAtlas` exposes resolution and meters per pixel for comparison.

The explicit pan workflow also checks the real 1230 m → 900 m overview-to-medium transition: the target owner must be newly fetched as hidden medium geometry while overview is active, then promoted without new downloads/compiles. It validates camera-local pixel density, radius zero vs two rings, the live 16-chunk cache cap and persisted settings. Results are saved in overview-prefetch.json with before/after screenshots. Tests of the overview's rendering contract assert zero foreground owners, not zero background requests.

## Configurable parallel geometry streaming
Render Lab provides persistent Auto / 1–16 geometry workers and Auto / 1–16 concurrent prefetch jobs. Auto background uses all configured geometry workers; explicit limits never exceed the pool. Changes resize the live pool, letting in-flight jobs finish on shrink and retiring excess idle slots. JSON parsing and terrain acquisition capacity scale separately (up to 4 JSON workers and 8 terrain requests). Foreground chunks and detail jobs retain queue priority, and waiting foreground chunks can reclaim speculative pipeline slots. Background base and detail jobs share the same admission cap and start only while the camera is idle and foreground work is satisfied. Existing pending-byte, CPU/GPU and cache limits remain active; the selected worker count is a maximum, not a guarantee of utilization. Debug reports worker and background activity, peak background concurrency, and preemptions. `?workers=N` explicitly overrides geometry worker settings for controlled benchmarks.

The shared browser regression changes the live pool to four workers and the background cap to three, asserts at least two simultaneous background pipelines and actual worker activity, then shrinks to one without a page reload and verifies persistence. Foreground geometry waiting in the actual worker queue can reclaim lower-priority active speculative jobs by aborting their owning controller, rather than treating cancellations as failures. Queue bounds are sized for the maximum supported capacity so decreasing the pool during outstanding acquisition cannot cause queue-overflow errors.
