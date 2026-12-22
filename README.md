# WebGIS

An online GIS in the browser, in the style of QGIS: https://landsmeer.github.io/webgis/

- **Open:** shapefile (.zip, or .shp + .dbf + .prj together), GeoPackage, GeoJSON, KML/KMZ, GPX, GML, CSV (x/y or WKT), GeoTIFF
- **Web layers:** PDOK (BRT, aerial photos, BGT, BAG, cadastral map, AHN) and any WMS, WMTS, WFS or XYZ address
- **Work:** style by category or number range, labels, filters, attribute table, field calculator, draw and edit with undo, measure
- **Processing:** buffer, clip, difference, intersection, dissolve, join by location, count points, centroids, convex hull, simplify, check geometry
- **Export:** GeoPackage, shapefile, GeoJSON, CSV, KML, and maps as PDF (true to scale) or PNG

The map runs in RD New (EPSG:28992) by default.

## Privacy
Opened files are processed in the browser and are not uploaded. The current project is kept in that browser only, until you choose Project > New project. Background maps, web layers and place search send the requested area or search text to the service concerned (such as PDOK). Unknown EPSG codes are looked up at epsg.io.

## Changing the code
The files in the main folder are built from `src/`. With Node.js installed: `npm install`, then `node build.mjs`. The result appears in `dist/`; copy it to the main folder.

Built with OpenLayers, proj4js, JSTS, shpjs, sql.js, fflate, Lucide icons and the Archivo typeface.
