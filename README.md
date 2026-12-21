# NatureFlix (*Nat-Flix*)

Live nature, wildlife, ocean, volcano, space, and coastal cameras — **100% static and browser-powered** for GitHub Pages.

**Live Site:** https://philm013.github.io/NatureFlix/

## What's Inside
- **317 verified live cameras** across 11 groups and 9 curated Drift tours (`cams.json`):
  - **302** YouTube embeds (verified `oEmbed 200` embeddable)
  - **13** HTTPS direct HLS feeds (San Diego Zoo, Smithsonian National Zoo, St. Augustine Skycams — CORS-verified)
  - **2** Twitch embeds (uses `location.hostname` dynamically over HTTPS)
- **Cinema-style browsing:** Hero spotlights, Netflix-style category shelves, World Map with live solar terminator, Drift Expeditions (with in-place Picture-in-Picture switching), 2×2 / 1+3 Mosaic Wall, ambient soundscapes, keyboard & TV D-pad navigation, and installable PWA (`Nat-Flix`).
- **Scene X-Ray (Beta):** Opt-in live context overlay powered directly by CORS-enabled public browser APIs:
  - **iNaturalist Field Guide** (200 species/page + pagination, search, taxon filters, `Cam Focus` / `All Wildlife & Plants`)
  - **Open-Meteo Weather**, **WhereTheISS Orbital Telemetry**, **USGS Seismic Feed** (Volcano cams), and **Local Solar** phase/time.

## Notes
- All paths are relative (`./`), so it works seamlessly at `https://<user>.github.io/<repo>/` or a custom domain.
- Twitch embeds require HTTPS with a valid hostname (they won't play from `file://` URLs).
- Embedded YouTube/Twitch streams use their built-in Picture-in-Picture controls; direct HLS streams use the player's PiP button.
