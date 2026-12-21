/* World Observatory Map — Natural Earth I Projection, Real 110m Borders & Solar Terminator */
window.ObservatoryMap = (() => {
  "use strict";

  const MAP_W = 1000;
  const MAP_H = 524;
  const PAD_X = 18;
  const PAD_Y = 14;
  const RAD = Math.PI / 180;
  const DEG = 180 / Math.PI;

  // Natural Earth I polynomial coefficients (Tom Patterson / D3 geoNaturalEarth1)
  const A0 = 0.8707;
  const A1 = -0.131979;
  const A2 = -0.013791;
  const A3 = 0.003971;
  const A4 = -0.001529;
  const B0 = 1.007226;
  const B1 = 0.015085;
  const B2 = -0.044475;
  const B3 = 0.028874;
  const B4 = -0.005916;
  const MAX_X = Math.PI * A0; // ~2.7354
  const MAX_Y = 1.4224;
  const INNER_W = MAP_W - PAD_X * 2;
  const INNER_H = MAP_H - PAD_Y * 2;

  function project(lonDeg, latDeg) {
    const lon = Math.max(-180, Math.min(180, Number(lonDeg) || 0));
    const lat = Math.max(-85, Math.min(85, Number(latDeg) || 0));
    const lam = lon * RAD;
    const phi = lat * RAD;
    const phi2 = phi * phi;
    const phi4 = phi2 * phi2;
    const nx = lam * (A0 + phi2 * (A1 + phi2 * (A2 + phi4 * (A3 + phi2 * A4))));
    const ny = phi * (B0 + phi2 * (B1 + phi4 * (B2 + phi2 * (B3 + phi2 * B4))));
    const x = PAD_X + ((nx + MAX_X) / (2 * MAX_X)) * INNER_W;
    const y = PAD_Y + ((MAX_Y - ny) / (2 * MAX_Y)) * INNER_H;
    return [x, y];
  }

  function polyToPath(flatArr, close = true) {
    if (!flatArr || flatArr.length < 4) return "";
    let d = "";
    for (let i = 0; i < flatArr.length; i += 2) {
      const [x, y] = project(flatArr[i], flatArr[i + 1]);
      d += `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`;
    }
    return close ? d + "Z" : d;
  }

  function buildGlobeOutlinePath() {
    const pts = [];
    for (let lat = -85; lat <= 85; lat += 5) pts.push(project(-180, lat));
    for (let lon = -175; lon <= 180; lon += 5) pts.push(project(lon, 85));
    for (let lat = 80; lat >= -85; lat -= 5) pts.push(project(180, lat));
    for (let lon = 175; lon >= -180; lon -= 5) pts.push(project(lon, -85));
    return pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join("") + "Z";
  }

  function buildGraticules() {
    const lines = [];
    for (let lon = -150; lon <= 150; lon += 30) {
      const pts = [];
      for (let lat = -85; lat <= 85; lat += 5) pts.push(project(lon, lat));
      const d = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
      lines.push(`<path d="${d}" class="map-grid-line ${lon === 0 ? "prime" : ""}" />`);
    }
    for (const lat of [-60, -30, 0, 30, 60]) {
      const pts = [];
      for (let lon = -180; lon <= 180; lon += 6) pts.push(project(lon, lat));
      const d = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
      lines.push(`<path d="${d}" class="map-grid-line ${lat === 0 ? "equator" : ""}" />`);
    }
    for (const lat of [-66.5, -23.5, 23.5, 66.5]) {
      const pts = [];
      for (let lon = -180; lon <= 180; lon += 6) pts.push(project(lon, lat));
      const d = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
      lines.push(`<path d="${d}" class="map-grid-line tropic" />`);
    }
    return lines.join("");
  }

  // Build cached static geometry ONCE from bundled Natural Earth 110m dataset
  const ATLAS = window.WORLD_ATLAS_DATA || { land: [], borders: [] };
  const GLOBE_D = buildGlobeOutlinePath();
  const LAND_D = (ATLAS.land || []).map((r) => polyToPath(r, true)).join(" ");
  const BORDERS_D = (ATLAS.borders || []).map((r) => polyToPath(r, false)).join(" ");
  const GRATICULE_HTML = buildGraticules();

  function regionBox(lonMin, latMin, lonMax, latMax) {
    const corners = [
      project(lonMin, latMax),
      project(lonMax, latMax),
      project(lonMin, latMin),
      project(lonMax, latMin),
      project((lonMin + lonMax) / 2, latMax),
      project((lonMin + lonMax) / 2, latMin),
    ];
    const xs = corners.map((c) => c[0]);
    const ys = corners.map((c) => c[1]);
    const x0 = Math.max(0, Math.min(...xs));
    const y0 = Math.max(0, Math.min(...ys));
    const x1 = Math.min(MAP_W, Math.max(...xs));
    const y1 = Math.min(MAP_H, Math.max(...ys));
    return [x0, y0, x1 - x0, y1 - y0];
  }

  const MAP_REGIONS = [
    { id: "globe", label: "All Earth", vb: [0, 0, MAP_W, MAP_H] },
    { id: "americas", label: "Americas", vb: regionBox(-170, -56, -32, 74) },
    { id: "euraf", label: "Europe & Africa", vb: regionBox(-24, -38, 60, 72) },
    { id: "asiapac", label: "Asia & Pacific", vb: regionBox(58, -48, 180, 70) },
    { id: "orbit", label: "Arctic & Orbit", vb: [0, 0, MAP_W, 185] },
  ];

  // Solar astronomy helpers
  function solarParams(date = new Date()) {
    const start = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
    const dayOfYear = (date - start) / 86400000;
    const utcHours =
      date.getUTCHours() +
      date.getUTCMinutes() / 60 +
      date.getUTCSeconds() / 3600;

    const gamma = ((2 * Math.PI) / 365) * (dayOfYear - 1 + (utcHours - 12) / 24);
    const decl =
      0.006918 -
      0.399912 * Math.cos(gamma) +
      0.070257 * Math.sin(gamma) -
      0.006758 * Math.cos(2 * gamma) +
      0.000907 * Math.sin(2 * gamma) -
      0.002697 * Math.cos(3 * gamma) +
      0.00148 * Math.sin(3 * gamma);

    const eqTimeMin =
      229.18 *
      (0.000075 +
        0.001868 * Math.cos(gamma) -
        0.032077 * Math.sin(gamma) -
        0.014615 * Math.cos(2 * gamma) -
        0.040849 * Math.sin(2 * gamma));

    let subsolarLon = ((12 - utcHours) * 15) - (eqTimeMin / 4);
    while (subsolarLon > 180) subsolarLon -= 360;
    while (subsolarLon < -180) subsolarLon += 360;
    return { decl, subsolarLon, subsolarLat: decl * DEG };
  }

  function solarElevationDeg(lat, lon, date = new Date()) {
    const { decl, subsolarLon } = solarParams(date);
    const latR = lat * RAD;
    const haR = (lon - subsolarLon) * RAD;
    const sinAlt = Math.sin(latR) * Math.sin(decl) + Math.cos(latR) * Math.cos(decl) * Math.cos(haR);
    return Math.asin(Math.max(-1, Math.min(1, sinAlt))) * DEG;
  }

  function getStreamTelemetry(stream, date = new Date()) {
    const geo = stream.geo || { lat: 20, lon: 0, tz: "UTC", orbit: false };
    let localTime = "";
    try {
      localTime = new Intl.DateTimeFormat([], {
        timeZone: geo.tz || "UTC",
        hour: "numeric",
        minute: "2-digit",
      }).format(date);
    } catch {
      localTime = date.toUTCString().slice(17, 22) + " UTC";
    }

    if (geo.orbit) {
      return {
        localTime: localTime + " UTC",
        phase: "orbit",
        label: "Orbit",
        icon: "orbit",
        elevDeg: 45,
      };
    }

    const elev = solarElevationDeg(geo.lat, geo.lon, date);
    let phase = "day";
    let label = "Daylight";
    let icon = "sun";
    if (elev < -6) {
      phase = "night";
      label = "Night";
      icon = "moon";
    } else if (elev < 0) {
      phase = "twilight";
      label = "Twilight";
      icon = "twilight";
    } else if (elev < 9) {
      phase = "golden";
      label = "Golden Hr";
      icon = "sun";
    }

    return { localTime, phase, label, icon, elevDeg: elev };
  }

  function formatCoords(geo) {
    if (!geo || geo.orbit) return "Low Earth Orbit / Global";
    const lat = Number(geo.lat);
    const lon = Number(geo.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return "";
    return `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? "N" : "S"}, ${Math.abs(lon).toFixed(2)}° ${lon >= 0 ? "E" : "W"}`;
  }

  function buildNightPaths(date = new Date()) {
    const { decl, subsolarLon, subsolarLat } = solarParams(date);
    const sinDecl = Math.sin(decl);
    const cosDecl = Math.cos(decl);
    const darkPoleLat = decl >= 0 ? -85 : 85;

    const buildBand = (elevOffsetDeg) => {
      const sinOff = Math.sin(elevOffsetDeg * RAD);
      const pts = [];
      for (let lon = -180; lon <= 180; lon += 3) {
        const ha = (lon - subsolarLon) * RAD;
        let termLat;
        if (Math.abs(sinDecl) < 1e-4) {
          termLat = Math.cos(ha) >= 0 ? -darkPoleLat : darkPoleLat;
        } else {
          // Exact-ish twilight latitude offset
          const base = Math.atan(-Math.cos(ha) * (cosDecl / sinDecl)) * DEG;
          const shift = elevOffsetDeg !== 0 ? (sinOff / (sinDecl >= 0 ? 1 : -1)) * 22 : 0;
          termLat = Math.max(-85, Math.min(85, base - shift));
        }
        pts.push(project(lon, termLat));
      }
      const lineD = pts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
      // Close along the dark polar edge following Natural Earth curvature
      const edgePts = [];
      for (let lon = 180; lon >= -180; lon -= 6) edgePts.push(project(lon, darkPoleLat));
      const closeD = edgePts.map(([x, y]) => `L${x.toFixed(1)},${y.toFixed(1)}`).join("");
      return { lineD, areaD: `${lineD}${closeD}Z` };
    };

    const night = buildBand(0);
    const twilight = buildBand(-6);
    const [sunX, sunY] = project(subsolarLon, subsolarLat);
    return {
      nightD: night.areaD,
      twilightD: twilight.areaD,
      lineD: night.lineD,
      sunX,
      sunY,
    };
  }

  function clusterStreams(streams) {
    const buckets = new Map();
    for (const s of streams) {
      const g = s.geo || { lat: 20, lon: 0, orbit: false };
      if (g.orbit) {
        const key = "ORBIT";
        if (!buckets.has(key)) buckets.set(key, { key, x: MAP_W / 2, y: 38, orbit: true, streams: [] });
        buckets.get(key).streams.push(s);
        continue;
      }
      const qLat = Math.round(g.lat / 2.2) * 2.2;
      const qLon = Math.round(g.lon / 2.2) * 2.2;
      const key = `${qLat.toFixed(1)},${qLon.toFixed(1)}`;
      if (!buckets.has(key)) {
        const [x, y] = project(g.lon, g.lat);
        buckets.set(key, { key, x, y, lat: g.lat, lon: g.lon, orbit: false, streams: [] });
      }
      buckets.get(key).streams.push(s);
    }
    return [...buckets.values()];
  }

  function escHtml(s) {
    return String(s || "").replace(/[&<>"']/g, (c) => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
    ));
  }

  function positionCallout(container, pinEl, cl, now) {
    const callout = container.querySelector("#map-hover-callout");
    const shell = container.querySelector(".map-canvas-shell");
    if (!callout || !shell || !pinEl || !cl) return;

    const primary = cl.streams[0];
    const tel = getStreamTelemetry(primary, now);
    const title = cl.orbit
      ? `Orbit & Global (${cl.streams.length})`
      : cl.streams.length > 1
        ? `${primary.location || primary.group} (${cl.streams.length})`
        : primary.name;
    const meta = cl.streams.length > 1
      ? `${cl.streams.length} live streams • ${tel.localTime} • ${tel.label}`
      : `${primary.group} • ${tel.localTime} • ${tel.label}`;

    callout.innerHTML =
      `<div class="mhc-row">` +
        `<span class="mhc-dot phase-${tel.phase}"></span>` +
        `<div class="mhc-copy">` +
          `<div class="mhc-title">${escHtml(title)}</div>` +
          `<div class="mhc-sub">${escHtml(meta)}</div>` +
        `</div>` +
      `</div>`;
    callout.classList.remove("hidden");

    const sr = shell.getBoundingClientRect();
    const pr = pinEl.getBoundingClientRect();
    const cr = callout.getBoundingClientRect();
    const px = pr.left + pr.width / 2 - sr.left;
    const py = pr.top + pr.height / 2 - sr.top;

    let left = px - cr.width / 2;
    left = Math.max(8, Math.min(sr.width - cr.width - 8, left));
    let top = py - cr.height - 18;
    if (top < 8) top = py + 22;
    top = Math.max(8, Math.min(sr.height - cr.height - 30, top));

    callout.style.left = `${Math.round(left)}px`;
    callout.style.top = `${Math.round(top)}px`;
  }

  function hideCallout(container) {
    const callout = container && container.querySelector("#map-hover-callout");
    if (callout) callout.classList.add("hidden");
  }

  function updatePinSelection(container, selectedKey) {
    if (!container) return;
    container.querySelectorAll(".map-pin").forEach((pin) => {
      const sel = pin.dataset.cluster === selectedKey;
      pin.classList.toggle("is-selected", sel);
      let ring = pin.querySelector(".pin-select-ring");
      if (sel && !ring && !pin.classList.contains("is-orbit")) {
        const core = pin.querySelector(".pin-core");
        const r = (parseFloat(core?.getAttribute("r")) || 5) + 8;
        ring = document.createElementNS("http://www.w3.org/2000/svg", "circle");
        ring.setAttribute("r", r.toFixed(1));
        ring.setAttribute("class", "pin-select-ring");
        pin.insertBefore(ring, pin.querySelector(".pin-halo"));
      } else if (!sel && ring) {
        ring.remove();
      }
    });
  }

  function getStreamsInRegion(streams, regionId = "globe") {
    const activeReg = MAP_REGIONS.find((r) => r.id === regionId) || MAP_REGIONS[0];
    if (!activeReg || activeReg.id === "globe") return [...(streams || [])];
    const [vx, vy, vw, vh] = activeReg.vb;
    return (streams || []).filter((s) => {
      if (activeReg.id === "orbit" && s.geo && s.geo.orbit) return true;
      if (!s.geo || typeof s.geo.lat !== "number" || typeof s.geo.lon !== "number") return false;
      const [px, py] = project(s.geo.lon, s.geo.lat);
      return px >= vx && px <= vx + vw && py >= vy && py <= vy + vh;
    });
  }

  function renderInto(container, streams, opts = {}) {
    const {
      activeId,
      selectedClusterKey = null,
      realmColorFn,
      onSelectCluster,
      onPreviewCluster,
      onClearSelection,
      region = "globe",
      onChangeRegion,
      onDriftRegion,
      infoPanelHtml = "",
      infoPanelOpen = false,
      onBindPanel,
    } = opts;

    const now = new Date();
    const { nightD, twilightD, lineD, sunX, sunY } = buildNightPaths(now);
    const clusters = clusterStreams(streams);
    const activeReg = MAP_REGIONS.find((r) => r.id === region) || MAP_REGIONS[0];
    const [vx, vy, vw, vh] = activeReg.vb;
    const zoomScale = vw / MAP_W;

    let dayCnt = 0;
    let nightCnt = 0;
    let orbitCnt = 0;
    for (const s of streams) {
      const p = getStreamTelemetry(s, now).phase;
      if (p === "orbit") orbitCnt++;
      else if (p === "night") nightCnt++;
      else dayCnt++;
    }

    // Subtle latitude/longitude labels projected at real coordinates
    const tickSize = Math.max(5.5, 8.2 * zoomScale);
    const ticks = [];
    for (const lat of [60, 30, 0, -30, -60]) {
      const [x, y] = project(-177, lat);
      if (y > vy + 14 * zoomScale && y < vy + vh - 14 * zoomScale && x >= vx && x < vx + vw - 40 * zoomScale) {
        const lbl = lat === 0 ? "EQ" : `${Math.abs(lat)}°${lat > 0 ? "N" : "S"}`;
        ticks.push(`<text x="${(x + 12 * zoomScale).toFixed(1)}" y="${(y - 2.5 * zoomScale).toFixed(1)}" style="font-size:${tickSize.toFixed(1)}px" class="map-tick-label">${lbl}</text>`);
      }
    }
    for (const lon of [-120, -60, 0, 60, 120]) {
      const [x, y] = project(lon, -80);
      if (x > vx + 22 * zoomScale && x < vx + vw - 22 * zoomScale && y > vy && y < vy + vh) {
        const lbl = lon === 0 ? "0°" : `${Math.abs(lon)}°${lon > 0 ? "E" : "W"}`;
        ticks.push(`<text x="${x.toFixed(1)}" y="${(Math.min(vy + vh - 8 * zoomScale, y)).toFixed(1)}" style="font-size:${tickSize.toFixed(1)}px" class="map-tick-label center">${lbl}</text>`);
      }
    }

    // Sinusoidal orbital inclination hint (ISS ~51.6°)
    const orbPts = [];
    for (let lon = -180; lon <= 180; lon += 6) {
      const lat = 51.6 * Math.sin((lon + 35) * RAD);
      orbPts.push(project(lon, lat));
    }
    const orbitArc = `<path d="${orbPts.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)},${y.toFixed(1)}`).join("")}" class="map-orbit-arc" />`;

    const sr = Math.max(3.5, 5.2 * zoomScale);
    const subsolarHtml = (
      `<g class="map-subsolar" transform="translate(${sunX.toFixed(1)}, ${sunY.toFixed(1)})" pointer-events="none">` +
        `<circle r="${(sr * 3.4).toFixed(1)}" class="sun-glow" />` +
        `<circle r="${(sr * 1.6).toFixed(1)}" class="sun-ring" />` +
        `<circle r="${(sr * 0.7).toFixed(1)}" class="sun-core" />` +
      `</g>`
    );

    const orbitCluster = clusters.find((c) => c.orbit);
    const nonOrbit = clusters.filter((c) => !c.orbit);

    const pinsHtml = nonOrbit.map((cl) => {
      const primary = cl.streams[0];
      const hasActive = cl.streams.some((s) => s.id === activeId);
      const isSelected = cl.key === selectedClusterKey;
      const col = realmColorFn ? realmColorFn(primary.group) : "#38bdf8";
      const count = cl.streams.length;
      const baseR = count > 8 ? 8.2 : count > 1 ? 6.4 : 4.6;
      const r = baseR * Math.max(0.56, zoomScale);
      const hitR = Math.max(11, 16 * zoomScale);
      const tel = getStreamTelemetry(primary, now);
      const label = count > 1
        ? `${primary.location || primary.group} (${count} streams)`
        : `${primary.name} (${primary.location || primary.group})`;
      return (
        `<g class="map-pin ${hasActive ? "is-active" : ""} ${isSelected ? "is-selected" : ""} phase-${tel.phase}" ` +
        `transform="translate(${cl.x.toFixed(1)}, ${cl.y.toFixed(1)})" ` +
        `data-cluster="${cl.key}" tabindex="0" role="button" aria-label="${escHtml(label)}" style="--pin-col:${col}">` +
          `<circle r="${hitR.toFixed(1)}" fill="transparent" />` +
          (isSelected ? `<circle r="${(r + 8.5 * Math.max(0.6, zoomScale)).toFixed(1)}" class="pin-select-ring" />` : "") +
          `<circle r="${(r + 5.5 * Math.max(0.6, zoomScale)).toFixed(1)}" class="pin-halo" />` +
          `<circle r="${r.toFixed(1)}" class="pin-core" />` +
          (count > 1 ? `<text y="${(2.6 * Math.max(0.65, zoomScale)).toFixed(1)}" style="font-size:${(7.2 * Math.max(0.65, zoomScale)).toFixed(1)}px" class="pin-count">${count}</text>` : "") +
        `</g>`
      );
    }).join("");

    let orbitHtml = "";
    if (orbitCluster) {
      const n = orbitCluster.streams.length;
      const hasActive = orbitCluster.streams.some((s) => s.id === activeId);
      const isSelected = selectedClusterKey === "ORBIT";
      const ox = vx + vw / 2;
      const oy = vy + Math.max(18, 28 * zoomScale);
      const os = Math.max(0.55, zoomScale);
      orbitHtml = (
        `<g class="map-pin is-orbit ${hasActive ? "is-active" : ""} ${isSelected ? "is-selected" : ""}" ` +
        `transform="translate(${ox.toFixed(1)}, ${oy.toFixed(1)}) scale(${os.toFixed(2)})" data-cluster="ORBIT" tabindex="0" role="button" aria-label="Orbit and Global (${n} streams)" style="--pin-col:#a78bfa">` +
          `<rect x="-86" y="-17" width="172" height="34" rx="8" fill="transparent" />` +
          `<rect x="-80" y="-12" width="160" height="24" rx="6" class="orbit-pill-bg" />` +
          `<circle cx="-61" cy="0" r="4" class="pin-core" />` +
          `<text x="6" y="3.5" class="orbit-pill-txt">ORBIT &amp; GLOBAL (${n})</text>` +
        `</g>`
      );
    }

    const regionBtns = MAP_REGIONS.map((reg) => (
      `<button class="map-reg-btn ${reg.id === activeReg.id ? "active" : ""}" data-map-region="${reg.id}">${reg.label}</button>`
    )).join("");
    const regionStreams = getStreamsInRegion(streams, activeReg.id);
    const mapDriftBtn = onDriftRegion && regionStreams.length
      ? `<button class="map-drift-btn" id="btn-map-drift" type="button" title="Start a drift with all ${regionStreams.length} cameras in ${activeReg.label}">▶ Drift ${regionStreams.length}</button>`
      : "";

    container.innerHTML = (
      `<div class="world-map-wrap ${infoPanelOpen ? "has-panel" : ""}">` +
        `<div class="map-toolbar">` +
          `<div class="map-region-bar">${regionBtns}</div>` +
          `<div class="map-toolbar-right">` +
            mapDriftBtn +
            `<div class="map-stats">` +
              `<span class="ms-chip"><i class="leg-dot day"></i>${dayCnt} Day</span>` +
              `<span class="ms-chip"><i class="leg-dot night"></i>${nightCnt} Night</span>` +
              `<span class="ms-chip"><i class="leg-dot orbit"></i>${orbitCnt} Orbit</span>` +
            `</div>` +
          `</div>` +
        `</div>` +
        `<div class="map-stage-row">` +
          `<div class="map-canvas-shell">` +
            `<svg class="world-map-svg" viewBox="${vx.toFixed(1)} ${vy.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}" preserveAspectRatio="xMidYMid meet">` +
              `<defs>` +
                `<radialGradient id="oceanGlow" cx="50%" cy="46%" r="62%">` +
                  `<stop offset="0%" stop-color="#113457" />` +
                  `<stop offset="52%" stop-color="#091f38" />` +
                  `<stop offset="100%" stop-color="#040d1a" />` +
                `</radialGradient>` +
                `<linearGradient id="landFill" x1="0%" y1="0%" x2="0%" y2="100%">` +
                  `<stop offset="0%" stop-color="#4e6886" />` +
                  `<stop offset="18%" stop-color="#314c6b" />` +
                  `<stop offset="52%" stop-color="#243c57" />` +
                  `<stop offset="86%" stop-color="#314761" />` +
                  `<stop offset="100%" stop-color="#5d728c" />` +
                `</linearGradient>` +
                `<radialGradient id="sunGlowGrad" cx="50%" cy="50%" r="50%">` +
                  `<stop offset="0%" stop-color="#fde047" stop-opacity="0.6" />` +
                  `<stop offset="45%" stop-color="#f59e0b" stop-opacity="0.18" />` +
                  `<stop offset="100%" stop-color="#f59e0b" stop-opacity="0" />` +
                `</radialGradient>` +
                `<clipPath id="globeClip"><path d="${GLOBE_D}" /></clipPath>` +
              `</defs>` +
              `<path d="${GLOBE_D}" class="map-globe-outer-glow" />` +
              `<g clip-path="url(#globeClip)">` +
                `<path d="${GLOBE_D}" fill="url(#oceanGlow)" />` +
                `<g class="map-graticules">${GRATICULE_HTML}</g>` +
                `${orbitArc}` +
                `<path d="${LAND_D}" class="map-land-shelf" />` +
                `<path d="${LAND_D}" class="map-land" />` +
                `<path d="${BORDERS_D}" class="map-borders" />` +
                `<path d="${twilightD}" class="map-twilight-band" />` +
                `<path d="${nightD}" class="map-night-shadow" />` +
                `<path d="${lineD}" class="map-terminator-line" />` +
                `${subsolarHtml}` +
              `</g>` +
              `<path d="${GLOBE_D}" class="map-globe-rim" />` +
              `<g class="map-ticks">${ticks.join("")}</g>` +
              `<g class="map-pins">${pinsHtml}${orbitHtml}</g>` +
            `</svg>` +
            `<div class="map-hover-callout hidden" id="map-hover-callout" role="status" aria-live="polite"></div>` +
            `<div class="map-legend">` +
              `<span><i class="leg-dot day"></i>Daylight</span>` +
              `<span><i class="leg-dot sun"></i>Solar Noon</span>` +
              `<span><i class="leg-dot night"></i>Night</span>` +
              `<span><i class="leg-dot orbit"></i>Orbit</span>` +
              `<span class="map-legend-hint">Hover or D-pad to preview • Select for details</span>` +
            `</div>` +
          `</div>` +
          `<aside class="map-popover map-info-panel ${infoPanelOpen ? "" : "hidden"}" id="map-popover" aria-label="Location Details">${infoPanelHtml}</aside>` +
        `</div>` +
      `</div>`
    );

    const clusterByKey = new Map(clusters.map((c) => [c.key, c]));
    const svg = container.querySelector(".world-map-svg");
    const popover = container.querySelector("#map-popover");

    // Expose live cluster lookup for in-place hover/focus previews without re-rendering SVG
    container.__mapClusters = clusterByKey;

    container.querySelectorAll("[data-map-region]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (onChangeRegion) {
          onChangeRegion(btn.dataset.mapRegion);
        } else {
          renderInto(container, streams, { ...opts, region: btn.dataset.mapRegion });
        }
      });
    });
    const driftBtn = container.querySelector("#btn-map-drift");
    if (driftBtn && onDriftRegion) {
      driftBtn.addEventListener("click", () => {
        onDriftRegion(regionStreams, activeReg);
      });
    }

    svg.addEventListener("pointerover", (e) => {
      const pin = e.target.closest(".map-pin");
      if (!pin) return;
      const cl = clusterByKey.get(pin.dataset.cluster);
      if (cl && (popover.classList.contains("hidden") || pin.dataset.cluster !== selectedClusterKey)) {
        positionCallout(container, pin, cl, now);
      }
    });
    svg.addEventListener("pointerout", (e) => {
      const pin = e.target.closest(".map-pin");
      if (!pin) return;
      if (e.relatedTarget && pin.contains(e.relatedTarget)) return;
      hideCallout(container);
    });
    svg.addEventListener("focusin", (e) => {
      const pin = e.target.closest(".map-pin");
      if (!pin) return;
      const cl = clusterByKey.get(pin.dataset.cluster);
      if (!cl) return;
      if (popover.classList.contains("hidden")) positionCallout(container, pin, cl, now);
      else hideCallout(container);
      if (onPreviewCluster) onPreviewCluster(cl, pin);
    });

    svg.addEventListener("click", (e) => {
      const pin = e.target.closest(".map-pin");
      if (!pin) {
        hideCallout(container);
        if (onClearSelection) onClearSelection();
        else popover.classList.add("hidden");
        return;
      }
      const cl = clusterByKey.get(pin.dataset.cluster);
      if (!cl) return;
      if (onSelectCluster) {
        onSelectCluster(cl, popover, pin);
      }
    });

    if (onBindPanel && infoPanelOpen && popover) {
      onBindPanel(popover);
    }
  }

  return {
    MAP_REGIONS,
    getStreamsInRegion,
    getStreamTelemetry,
    formatCoords,
    clusterStreams,
    positionCallout,
    hideCallout,
    updatePinSelection,
    renderInto,
  };
})();
