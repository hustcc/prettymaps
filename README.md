# PrettyMaps

PrettyMaps is a browser-based tool in the AntV [L7 3.0](https://l7.antv.vision) ecosystem for turning OpenStreetMap data into map illustrations.

[Try PrettyMaps at prettymaps.hust.cc](https://prettymaps.hust.cc)

[Try PrettyMaps at prettymaps.app.weavefox.cn](https://prettymaps.app.weavefox.cn)

![PrettyMaps interface showing a circular map of Wulin Square in Hangzhou](./docs/screenshot.png)

## Features

- Search by place name or enter longitude and latitude. Set a radius, then pan and zoom within the frame.
- Choose from seven palettes and four frame shapes, including circle, square, landscape, and portrait.
- Edit the caption and export the current view as a PNG with OpenStreetMap attribution.

## Built on AntV L7 3.0

PrettyMaps uses the `@antv/l7` 3.0 Map API to render interactive maps in the browser. It turns OpenStreetMap features into GeoJSON, then uses L7 polygon layers for buildings, water, and green spaces, and line layers for roads and outlines. L7’s style accessors let PrettyMaps vary road widths by road type and give buildings consistent colors within each palette. [AntV L7](https://github.com/antvis/L7)

L7 also handles the map camera and provides the rendered image for export. PrettyMaps adds the controls for choosing a place and a frame, applies the selected palette, and composites the frame and caption onto the exported PNG. The web app reads vector tiles on demand from a PMTiles archive and requires no map service token.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). PrettyMaps is available under the [MIT License](./LICENSE).
