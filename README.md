# Sandton City — unofficial walkthrough guide

An interactive mall guide for getting around efficiently:

- **2D floor plans**: switch floors, pan and zoom, search shops, and filter by category.
- **3D building**: the mall from outside, with the 141 m Sandton City Office Tower (pyramid crown and spire), the pyramid skylight roof, Nelson Mandela Square, entrances, a parking deck with working boom gates, and the streets and trees around it. Switch to **Inside** to see the floors stacked in 3D, then orbit around them and click any shop.
- **Directions**: turn-by-turn walking routes from an entrance or a shop, including escalators and lifts between floors, with walking time and distance.
- **Step-free mode**: routes that use lifts only.
- **Shopping trip planner**: add several shops and the guide orders the stops for the shortest total walk. You can also choose to finish back where you started.
- **Walkthrough**: an animated walker follows a smooth, rounded path. It eases in and out, and rides the escalators and lifts. The route draws itself in, the part you've walked lights up, and the current step is highlighted. In 2D the map follows the walker; in 3D a chase camera does. You can drag the progress bar to scrub, or click any step to jump to it.
- **My pass** (personal wallet):
  - **Membership**: creates a membership number with a check digit, plus a member card and QR code to show at the till.
  - **Virtual parking ticket**: "drive in" at a boom to get a ticket with a QR code, entry time, a live parking timer and a fee estimate. It remembers your entrance so it can route you back to your car.
  - **Slips**: purchase slips matched to your membership and to the parking visit they happened in, with spending for this visit, this month and by category.
  - **Privacy**: everything is stored only in the browser (`localStorage`), and nothing is sent anywhere. You can download or delete your data at any time.

## Run it

It's a static site with no build step. Serve the folder with any web server, for example:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. The site opens on the 3D building; add `?2d` to the address to start on the 2D map. Opening `index.html` directly from disk won't work, because browsers block JavaScript modules on `file://` pages. GitHub Pages works as-is.

## What's simulated

This is a front-end prototype with no server, so some parts are simulated:

- **Boom gates**: the virtual ticket isn't connected to real booms, so it can't open them or pay for parking. A live system would need the parking operator to issue tickets to the app, for example by scanning the member QR code or recognising the number plate at the boom.
- **Till slips**: "Simulate a till slip" creates a sample slip, and you can also add slips by hand. For real slips, shops' point-of-sale systems would need to send slips to a backend under the customer's membership number.
- **Parking tariff**: the rates are sample values, not the mall's real tariff.

The plan for making these real (partners, architecture, APIs, POPIA and a phased roadmap) is in [docs/backend-plan.md](docs/backend-plan.md).

## Data

`data/mall.js` holds the floors, shops, categories and entrances.

- **Shop numbers and levels are real.** About 50 stores were collected in December 2026 from public listings: the mall's directory pages (as shown in search results), retailers' own store locators, and two directory sites. Each shop records its source. The listings aren't verified on site and may be out of date. Where sources disagreed (Louis Vuitton U25 vs Shop 26, adidas U317 vs L326), the mall's directory was preferred and the conflict is noted in the shop's description.
- **Levels** come from the shop-number prefix: **B** (banking and services), **L** (Lower), **U** (Upper), and **C/F** (cinema and food court). The vertical order of B and C/F relative to L and U is assumed.
- **Positions are approximate.** A shop number isn't a map coordinate, and the mall's floor plan isn't published in a usable form. `js/layout.js` places shops on their level in number order around the concourse loop, puts 300-series units (the 2011 south-east extension) in the south-east wing, and puts anchor units such as U0A and L0D at the ends. Units with no listing yet show as "Not yet mapped".
- **Not collected yet:** most of the mall's roughly 300 stores, opening hours, and the real entrance positions.

To place shops exactly, the mall's floor plan (or its map data) is needed. With that, `js/layout.js` can take real unit coordinates instead of generated slots.

This guide isn't affiliated with or endorsed by the mall.

## Files

| Path | What it does |
| --- | --- |
| `index.html`, `css/style.css` | Page layout and styling |
| `js/app.js` | UI, routing panel, trip planner, walkthrough |
| `js/layout.js` | Builds the floor geometry and walking graph |
| `js/route.js` | Shortest paths, turn-by-turn steps, stop ordering |
| `js/track.js` | Smooth walkthrough path: rounded corners, escalator ramps, arc-length positions |
| `js/wallet.js` | Membership, virtual parking tickets and slips, stored in the browser |
| `js/map2d.js` | SVG floor-plan renderer with pan and zoom |
| `js/view3d.js` | three.js 3D view: building exterior, interior floors, route and follow camera |
| `vendor/` | three.js r170 and qrcode-generator 1.4.4 (both MIT licence) |
| `.mcp.json` | Playwright MCP server for Claude Code |
