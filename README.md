# Sandton City — unofficial walkthrough guide

An interactive mall guide for getting around efficiently:

- **2D floor plans**: switch floors, pan and zoom, search shops, and filter by category.
- **3D view**: the floors stacked in 3D. Orbit around them and click any shop.
- **Directions**: turn-by-turn walking routes from an entrance or a shop, including escalators and lifts between floors, with walking time and distance.
- **Step-free mode**: routes that use lifts only.
- **Shopping trip planner**: add several shops and the guide orders the stops for the shortest total walk. You can also choose to finish back where you started.
- **Walkthrough**: an animated walker follows the route. In 3D the camera follows behind it.

## Run it

It's a static site with no build step. Serve the folder with any web server, for example:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. Opening `index.html` directly from disk won't work, because browsers block JavaScript modules on `file://` pages. GitHub Pages works as-is.

## Data

`data/mall.js` holds the floors, shops, categories and entrances. **It is sample data.** The shop names are typical tenants, but their floors, unit numbers, positions and hours are illustrative, not the mall's real layout. To use real data, replace the shop lists in that file. `js/layout.js` places shops into unit slots in list order, and also defines the concourses, escalators and lifts.

This guide isn't affiliated with or endorsed by the mall.

## Files

| Path | What it does |
| --- | --- |
| `index.html`, `css/style.css` | Page layout and styling |
| `js/app.js` | UI, routing panel, trip planner, walkthrough |
| `js/layout.js` | Builds the floor geometry and walking graph |
| `js/route.js` | Shortest paths, turn-by-turn steps, stop ordering |
| `js/map2d.js` | SVG floor-plan renderer with pan and zoom |
| `js/view3d.js` | three.js 3D view |
| `vendor/` | three.js r170 (MIT licence) |
| `.mcp.json` | Playwright MCP server for Claude Code |
