# Concourse — an unofficial walking guide to Sandton City

Concourse is an independent guide. It isn't affiliated with or endorsed by Sandton City, and it deliberately uses its own name, mark and colours rather than the mall's branding. The parking ticket and membership card in "My pass" are demos and are marked "not valid at the mall".

**Look and feel:** a light, warm-stone theme with charcoal text and a single bronze accent. Headings use Cormorant Garamond and the interface uses Inter. The 3D view is a daylight scene with soft shadows.

An interactive mall guide for getting around efficiently:

- **2D floor plans**: switch floors, pan and zoom, search shops, and filter by category.
- **3D building in its real neighbourhood**: the mall's real footprint, the 141 m Sandton City Office Tower (pyramid crown and spire), the pyramid skylight roof and the parking booms, surrounded by about 280 real buildings and 900 street segments within roughly 1 km, from Overture Maps / OpenStreetMap. Landmarks such as The Leonardo, Michelangelo Towers, Nelson Mandela Square and the Gautrain station are labelled, with a north marker. Heights are exaggerated 2.5× so the skyline reads at this scale. Switch to **Inside** to see the floors stacked in 3D; the surroundings fade back so you can orbit the floors and click any shop.
- **Shop websites**: a shop's detail card links to its page on the mall's website (www.sandtoncity.com/shops/…). Shops without a known page link to the mall's home page.
- **Phone layout**: the panel is a bottom sheet. Drag the handle or the "Starting from" bar down to tuck it away and see the whole floor plan, swipe up from the bottom edge to bring it back, or drag it up to full height. Tapping the handle steps between half and full height.
- **Directions**: turn-by-turn walking routes from an entrance or a shop, including escalators and lifts between floors, with walking time and distance.
- **Step-free mode**: routes that use lifts only.
- **Shopping trip planner**: add several shops and the guide orders the stops for the shortest total walk. You can also choose to finish back where you started.
- **Realistic interior**: each floor is built at real scale (10 m floor to floor, 2.4 m units under a tiled ceiling with lights). Shops have glazed shopfronts with a doorway, mullions and a lit name sign, and their insides are fitted by type: wood floors with garment rails and tables for fashion, display cases for luxury, shelving and checkouts for grocery and pharmacy, counters and seating for food, and so on. Concourses are stone-paved with benches and planters, and Centre Court has a skylight, a glass lift and glass-sided escalators. The fit-outs are generic, not photos of the real stores.
- **Walk mode (first person)**: choose **Walk** in the 3D view, or **Walk in · first person** on any shop, and walk the mall at eye height. You can't walk through walls, and you can walk through a shop's door to look around inside. Controls: W A S D or the arrow keys to move, drag to look around, hold Shift to hurry, Esc to leave. On a phone, use the on-screen joystick. Near an escalator or lift, buttons let you ride to another floor. If a route is open, **Play** turns the walkthrough into a first-person walk along it, with a slim guide line on the floor.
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

### Surroundings

`data/surroundings.json` holds building footprints, heights and streets around the mall from [Overture Maps](https://overturemaps.org) release 2026-11-18.0. That data combines OpenStreetMap (ODbL, © OpenStreetMap contributors) with open machine-learned building footprints (CDLA Permissive 2.0). Google Maps' own building data can only be used through its paid Maps APIs under Google's terms, so this guide uses the same kind of open map data instead.

The scripts in `tools/` rebuild the file: `fetch_overture_buildings.py` and `fetch_overture_roads.py` read Overture's public S3 bucket with pyarrow, and `gen_surroundings.py` projects everything into the 3D scene's frame (the mall's long axis is 100 world units). Heights come from the data where it has them, otherwise from floor counts (3.6 m a floor), otherwise from an estimate based on footprint size. Those estimated buildings are flagged with `e: 1`.

### Shop pages

`SHOP_PAGES` in `data/mall.js` maps 24 shops to their page addresses on the mall's website. Only addresses seen in search results are listed; none are guessed.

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
| `js/view3d.js` | three.js 3D view: building exterior, fitted-out interior floors, route, follow camera and first-person walk mode |
| `data/surroundings.json`, `tools/` | Real neighbourhood buildings and streets (Overture Maps), and the scripts that build them |
| `vendor/` | three.js r170 (with its `BufferGeometryUtils` add-on) and qrcode-generator 1.4.4 (both MIT licence) |
| `.mcp.json` | Playwright MCP server for Claude Code |

## 360° tour

`tour/` is a photoreal 360° walkthrough: 56 panoramas rendered in Blender (Cycles), 3072 × 1536 each, viewed with three.js. Drag to look around, tap the floor arrows to move, ride the escalators between levels, or search a shop and choose "Walk me there". The building, fit-outs and lighting are a generic reconstruction, not photos of the real mall. Each panorama is stored as a small script (`tour/pano/vNN.js`) so the tour also works when opened straight from disk.

## 3D map

`3d-map.html` is a second, stand-alone 3D map with all 159 shops: a first-person walk mode (Shift to sprint, walk onto an escalator or press U/J to change level), search that flashes the shop on the map, shop cards with typical ranges, trading hours and phone numbers, and a "Plan your visit" planner that orders your stops into the quickest route. It links to the 360° tour.

A **Show** bar above the map hides or shows each panel (Plan your visit, Directions, Shops & offers), or everything at once with **Map only**. The choice is remembered on that device. A shop card you open still appears while the shop list is hidden.
