# WebGIS

An online GIS in the browser, in the style of QGIS: https://landsmeer.github.io/webgis/

- **Open:** shapefile (.zip, or .shp + .dbf + .prj together), GeoPackage, GeoJSON, KML/KMZ, GPX, GML, CSV (x/y or WKT), GeoTIFF
- **Web layers:** PDOK (BRT, aerial photos, BGT, BAG, cadastral map, AHN) and any WMS, WMTS, WFS or XYZ address
- **Work:** style by category or number range, labels, filters, attribute table, field calculator, draw and edit with undo, measure
- **Processing:** buffer, clip, difference, intersection, dissolve, join by location, count points, centroids, convex hull, simplify, check geometry
- **Export:** GeoPackage, shapefile, GeoJSON, CSV, KML, and maps as PDF (true to scale) or PNG

The map runs in RD New (EPSG:28992) by default.

## Publishing maps and data
- **Publish > Publish this map** puts a map in the `maps` folder. It then has its own page: `viewer.html?map=name`.
- **Publish > Publish layer as data** puts a layer in the `data` folder, as GeoJSON at `data/name.geojson`, for QGIS and other maps. It also opens as a map at `viewer.html?map=name`.
- Publishing goes straight to this repository with a personal GitHub key (fine-grained, only this repository, only Contents). The key stays with the user: in memory, or encrypted on their computer (with a password, or tied to the browser). It must never be put in this repository.
- Fields are checked for signs of personal data first. The check cannot recognise everything.
- `share.html` lists everything that is published, makes embed code for websites and explains the API.
- Files in `maps` and `data` are public. Deleting a file here takes it offline, but it stays visible in the history of this repository.

## Privacy
Opened files are processed in the browser and are not uploaded. The current project is kept in that browser only, without encryption, until you choose Project > New project or 7 days pass without changes. Background maps, web layers and place search send the requested area or search text to the service concerned (such as PDOK). Unknown EPSG codes are looked up at epsg.io.

## Security
- A content security policy only lets the site run its own code.
- **Private mode** (Project menu) makes the browser block all contact with other servers and keeps nothing.
- The kept project is removed after 7 days without changes.
- Project files from others are checked: they cannot add HTML, styles or addresses that are not https.
- There is no login or access log. Do not use this site for confidential or personal data without approval from your organisation.

## Changing the code
The files in the main folder are built from `src/`. With Node.js installed: `npm install`, then `node build.mjs`. The result appears in `dist/`; copy it to the main folder.

Built with OpenLayers, proj4js, JSTS, shpjs, sql.js, fflate, Lucide icons and the Archivo typeface.
