/* NatureFlix (Nat-Flix) — Pure Browser Scene X-Ray (Beta) */
window.XRayUI = (() => {
  "use strict";

  const GROUP_TAXA_FILTER = {
    "Birds & Raptors": "Aves",
    "Ocean & Aquariums": "Actinopterygii,Mammalia,Reptilia,Mollusca,Aves",
    "Wildlife & Safaris": "Mammalia,Aves,Reptilia,Amphibia",
    "Zoos & Sanctuaries": "Mammalia,Aves,Reptilia,Amphibia",
    "St. Augustine Live Cams": "Aves,Mammalia,Reptilia,Actinopterygii",
    "St. Augustine Skycams": "Aves",
  };

  const WMO_CODES = {
    0: "Clear Sky", 1: "Mainly Clear", 2: "Partly Cloudy", 3: "Overcast",
    45: "Fog", 48: "Rime Fog", 51: "Light Drizzle", 53: "Drizzle", 55: "Dense Drizzle",
    61: "Light Rain", 63: "Rain", 65: "Heavy Rain", 71: "Light Snow", 73: "Snow", 75: "Heavy Snow",
    80: "Rain Showers", 81: "Moderate Showers", 82: "Heavy Showers", 85: "Snow Showers",
    95: "Thunderstorm", 96: "Thunderstorm & Hail", 99: "Severe Thunderstorm",
  };

  const xrayState = {
    open: false,
    tab: "scene", // scene | guide | sources
    streamId: null,
    data: null,
    loading: false,
    error: "",
    selectedSpecies: null,
    guideAllTaxa: false,
    guideTaxon: "ALL",
    guideQuery: "",
    guideLimit: 48,
    sceneLimit: 8,
    guideLoadingMore: false,
    reqSeq: 0,
    hooks: null,
  };

  function normWords(str) {
    return String(str || "")
      .toLowerCase()
      .replace(/[^a-z0-9\s]+/g, " ")
      .split(/\s+/)
      .filter(Boolean);
  }

  function singularize(word) {
    if (word.length <= 3) return word;
    if (word.endsWith("ies") && word.length > 4) return word.slice(0, -3) + "y";
    if (word.endsWith("es") && (word.endsWith("ches") || word.endsWith("shes") || word.endsWith("xes") || word.endsWith("zes"))) {
      return word.slice(0, -2);
    }
    if (word.endsWith("s") && !word.endsWith("ss") && !word.endsWith("us") && !word.endsWith("is")) {
      return word.slice(0, -1);
    }
    return word;
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
    ));
  }

  function relTime(unixSec) {
    if (!unixSec) return "";
    const diff = Math.max(0, Math.floor(Date.now() / 1000) - Number(unixSec));
    if (diff < 60) return "just now";
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return `${Math.floor(diff / 86400)}d ago`;
  }

  function taxonLabel(taxon) {
    const map = {
      Aves: "Bird",
      Mammalia: "Mammal",
      Reptilia: "Reptile",
      Amphibia: "Amphibian",
      Actinopterygii: "Fish",
      Mollusca: "Marine",
      Insecta: "Insect",
      Plantae: "Plant",
      Fungi: "Fungi",
      Arachnida: "Arachnid",
    };
    return map[taxon] || taxon || "Species";
  }

  function panelEl() {
    return document.getElementById("xray-panel");
  }

  function curStream() {
    return xrayState.hooks ? xrayState.hooks.getCurrentStream() : null;
  }

  function isEnabled() {
    return !!(xrayState.hooks && xrayState.hooks.isEnabled());
  }

  async function fetchInatPage(geo, taxaFilter, page = 1, perPage = 200, radiusKm = 45) {
    const month = new Date().getUTCMonth() + 1;
    const q = new URLSearchParams({
      lat: String(Number(geo.lat).toFixed(2)),
      lng: String(Number(geo.lon).toFixed(2)),
      radius: String(radiusKm),
      month: String(month),
      per_page: String(perPage),
      page: String(page),
      order: "desc",
      order_by: "votes",
      verifiable: "true",
    });
    if (taxaFilter) q.set("iconic_taxa", taxaFilter);
    const r = await fetch(`https://api.inaturalist.org/v1/observations/species_counts?${q}`);
    if (!r.ok) throw new Error(`iNaturalist HTTP ${r.status}`);
    const d = await r.json();
    const total = Number(d.total_results || 0);
    const items = (d.results || []).map((row) => {
      const tx = row.taxon || {};
      const cs = tx.conservation_status || {};
      return {
        taxon_id: tx.id,
        name: tx.preferred_common_name || tx.name || "Unknown species",
        scientific_name: tx.name || "",
        iconic_taxon: tx.iconic_taxon_name || "Life",
        count: Number(row.count || 0),
        photo: (tx.default_photo && tx.default_photo.medium_url) || "",
        wiki_url: tx.wikipedia_url || "",
        conservation: cs.status_name || cs.status || "",
        conservation_code: String(cs.status || "").toUpperCase(),
        source: "iNaturalist",
      };
    });
    return {
      items,
      total: Math.max(total, items.length),
      page,
      has_more: page * perPage < total,
      taxa_filter: taxaFilter,
    };
  }

  async function fetchClientSceneData(stream, allTaxa) {
    const geo = stream.geo || { lat: 20, lon: 0, orbit: false };
    const monthName = new Date().toLocaleString([], { month: "long" });
    const out = {
      ok: true,
      stream_id: stream.id,
      stream_name: stream.name,
      group: stream.group,
      location: stream.location || "",
      geo,
      month_name: monthName,
      weather: null,
      iss: null,
      quakes: [],
      species: [],
      species_total: 0,
      species_page: 1,
      species_per_page: 200,
      species_has_more: false,
      taxa_mode: "group",
      taxa_filter: "",
      errors: {},
    };

    if (geo.orbit) {
      try {
        const r = await fetch("https://api.wheretheiss.at/v1/satellites/25544");
        if (r.ok) {
          const d = await r.json();
          out.iss = {
            lat: Math.round(d.latitude * 100) / 100,
            lon: Math.round(d.longitude * 100) / 100,
            altitude_km: Math.round(d.altitude * 10) / 10,
            velocity_kmh: Math.round(d.velocity),
            visibility: d.visibility || "",
            footprint_km: Math.round(d.footprint || 0),
          };
        }
      } catch (e) {
        out.errors.iss = e.message || "ISS lookup failed";
      }
      return out;
    }

    const baseTaxa = allTaxa ? "" : (GROUP_TAXA_FILTER[stream.group] || "");
    const tasks = [
      (async () => {
        try {
          let res = await fetchInatPage(geo, baseTaxa, 1, 200, 45);
          if (res.items.length < 4 && baseTaxa) {
            res = await fetchInatPage(geo, "", 1, 200, 60);
          }
          out.species = res.items;
          out.species_total = res.total;
          out.species_page = res.page;
          out.species_has_more = res.has_more;
          out.taxa_filter = res.taxa_filter;
          out.taxa_mode = res.taxa_filter ? "group" : "all";
        } catch (e) {
          out.errors.inaturalist = e.message || "Species lookup failed";
        }
      })(),
      (async () => {
        try {
          const q = new URLSearchParams({
            latitude: String(Number(geo.lat).toFixed(2)),
            longitude: String(Number(geo.lon).toFixed(2)),
            current: "temperature_2m,relative_humidity_2m,weather_code,cloud_cover,wind_speed_10m,is_day",
            temperature_unit: "fahrenheit",
            wind_speed_unit: "mph",
          });
          const r = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`);
          if (r.ok) {
            const d = await r.json();
            const cur = d.current || {};
            const code = typeof cur.weather_code === "number" ? cur.weather_code : -1;
            out.weather = {
              temp_f: cur.temperature_2m,
              humidity_pct: cur.relative_humidity_2m,
              cloud_cover_pct: cur.cloud_cover,
              wind_mph: cur.wind_speed_10m,
              condition: WMO_CODES[code] || "Live Weather",
              is_day: !!cur.is_day,
            };
          }
        } catch (e) {
          out.errors.weather = e.message || "Weather lookup failed";
        }
      })(),
    ];

    if (stream.group === "Volcanoes & Geology") {
      tasks.push((async () => {
        try {
          const start = new Date(Date.now() - 7 * 86400 * 1000).toISOString().slice(0, 10);
          const q = new URLSearchParams({
            format: "geojson",
            latitude: String(Number(geo.lat).toFixed(2)),
            longitude: String(Number(geo.lon).toFixed(2)),
            maxradiuskm: "160",
            minmagnitude: "1.8",
            starttime: start,
            limit: "8",
            orderby: "time",
          });
          const r = await fetch(`https://earthquake.usgs.gov/fdsnws/event/1/query?${q}`);
          if (r.ok) {
            const d = await r.json();
            out.quakes = (d.features || []).map((f) => {
              const p = f.properties || {};
              return {
                mag: p.mag,
                place: p.place || "Nearby tremor",
                ts: Math.floor(Number(p.time || 0) / 1000),
              };
            });
          }
        } catch (e) {
          out.errors.usgs = e.message || "Seismic lookup failed";
        }
      })());
    }

    await Promise.all(tasks);
    return out;
  }

  async function loadSceneData(force = false, opts = {}) {
    const stream = curStream();
    if (!stream) return;
    const switchTaxa = opts.allTaxa !== undefined;
    if (!force && !switchTaxa && xrayState.streamId === stream.id && xrayState.data) return;

    const seq = ++xrayState.reqSeq;
    const streamChanged = xrayState.streamId !== stream.id;
    xrayState.streamId = stream.id;
    if (switchTaxa) xrayState.guideAllTaxa = !!opts.allTaxa;
    else if (streamChanged) xrayState.guideAllTaxa = false;
    if (streamChanged || switchTaxa || force) {
      xrayState.guideTaxon = "ALL";
      xrayState.guideQuery = "";
      xrayState.guideLimit = 48;
      xrayState.sceneLimit = 8;
      xrayState.selectedSpecies = null;
    }
    xrayState.loading = true;
    xrayState.error = "";
    render();

    try {
      const data = await fetchClientSceneData(stream, xrayState.guideAllTaxa);
      if (seq !== xrayState.reqSeq) return;
      xrayState.data = data;
    } catch (e) {
      if (seq !== xrayState.reqSeq) return;
      xrayState.error = e.message || "Could not load regional scene data.";
    } finally {
      if (seq === xrayState.reqSeq) {
        xrayState.loading = false;
        render();
      }
    }
  }

  async function loadMoreSpeciesFromApi() {
    const stream = curStream();
    const d = xrayState.data;
    if (!stream || !d || xrayState.guideLoadingMore || !d.species_has_more) return;
    const nextPage = Number(d.species_page || 1) + 1;
    const targetId = stream.id;
    xrayState.guideLoadingMore = true;
    render();
    try {
      const res = await fetchInatPage(stream.geo || { lat: 20, lon: 0 }, d.taxa_filter || "", nextPage, 200, 45);
      if (xrayState.streamId !== targetId) return;
      const seen = new Set((d.species || []).map((s) => s.taxon_id || s.scientific_name));
      for (const sp of res.items) {
        const key = sp.taxon_id || sp.scientific_name;
        if (!seen.has(key)) {
          seen.add(key);
          d.species.push(sp);
        }
      }
      d.species_page = res.page;
      d.species_total = res.total || d.species_total || d.species.length;
      d.species_has_more = res.has_more;
      xrayState.guideLimit = Math.max(xrayState.guideLimit + 60, 108);
    } catch {
      xrayState.hooks?.showToast?.("Could not load more species right now");
    } finally {
      xrayState.guideLoadingMore = false;
      render();
    }
  }

  function renderContextCards(d, stream) {
    const parts = [];
    const tel = window.ObservatoryMap && stream ? window.ObservatoryMap.getStreamTelemetry(stream, new Date()) : null;
    if (d && d.iss) {
      parts.push(
        `<div class="xr-stat-card accent">` +
          `<span class="xr-stat-k">ISS Position</span>` +
          `<strong>${d.iss.lat.toFixed(1)}°, ${d.iss.lon.toFixed(1)}°</strong>` +
          `<small>${d.iss.altitude_km} km • ${Math.round(d.iss.velocity_kmh).toLocaleString()} km/h</small>` +
        `</div>`
      );
    }
    if (d && d.weather && d.weather.temp_f !== null && d.weather.temp_f !== undefined) {
      parts.push(
        `<div class="xr-stat-card">` +
          `<span class="xr-stat-k">Live Weather</span>` +
          `<strong>${Math.round(d.weather.temp_f)}°F • ${esc(d.weather.condition)}</strong>` +
          `<small>Wind ${d.weather.wind_mph ?? "—"} mph • Clouds ${d.weather.cloud_cover_pct ?? "—"}%</small>` +
        `</div>`
      );
    }
    if (tel) {
      parts.push(
        `<div class="xr-stat-card">` +
          `<span class="xr-stat-k">Local Solar</span>` +
          `<strong>${esc(tel.label)}</strong>` +
          `<small>${esc(tel.localTime)}</small>` +
        `</div>`
      );
    }
    if (d && d.quakes && d.quakes.length) {
      const q0 = d.quakes[0];
      parts.push(
        `<div class="xr-stat-card warn">` +
          `<span class="xr-stat-k">Recent Seismic (${d.quakes.length})</span>` +
          `<strong>M${q0.mag} nearby</strong>` +
          `<small>${esc(q0.place)} • ${relTime(q0.ts)}</small>` +
        `</div>`
      );
    }
    return parts.length ? `<div class="xr-stats-grid">${parts.join("")}</div>` : "";
  }

  function renderSpeciesRow(sp, idx) {
    return (
      `<button class="xr-sp-card" data-xr-sp="${idx}" type="button">` +
        `<div class="xr-sp-thumb">` +
          (sp.photo ? `<img src="${esc(sp.photo)}" alt="" loading="lazy" onerror="this.remove()" />` : `<span>${esc(taxonLabel(sp.iconic_taxon))}</span>`) +
          `<i class="xr-sp-taxon">${esc(taxonLabel(sp.iconic_taxon))}</i>` +
        `</div>` +
        `<div class="xr-sp-info">` +
          `<div class="xr-sp-name">${esc(sp.name)}</div>` +
          `<div class="xr-sp-sci">${esc(sp.scientific_name)}</div>` +
          `<div class="xr-sp-meta">` +
            `<span>${sp.count.toLocaleString()} nearby</span>` +
            (sp.conservation_code ? `<span class="xr-cons">${esc(sp.conservation_code)}</span>` : "") +
          `</div>` +
        `</div>` +
      `</button>`
    );
  }

  function buildSpeciesControlsHtml(d, compact = false) {
    const spList = (d && d.species) || [];
    const taxaCounts = {};
    for (const sp of spList) {
      const t = sp.iconic_taxon || "Life";
      taxaCounts[t] = (taxaCounts[t] || 0) + 1;
    }
    const taxonButtons = Object.entries(taxaCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, compact ? 5 : 7)
      .map(([t, c]) => (
        `<button class="xr-chip-btn ${xrayState.guideTaxon === t ? "active" : ""}" data-xr-taxon="${esc(t)}" type="button">${esc(taxonLabel(t))} (${c})</button>`
      )).join("");
    const hasGroupFilter = !!d?.taxa_filter || xrayState.guideAllTaxa;
    return (
      `<div class="xr-guide-controls">` +
        `<input class="xr-search-input" id="xr-sp-search" type="search" placeholder="Search species or scientific name…" value="${esc(xrayState.guideQuery)}" autocomplete="off" />` +
        (hasGroupFilter && !compact
          ? `<div class="xr-scope-row">` +
              `<button class="xr-chip-btn ${!xrayState.guideAllTaxa ? "active" : ""}" data-xr-scope="group" type="button">Cam Focus</button>` +
              `<button class="xr-chip-btn ${xrayState.guideAllTaxa ? "active" : ""}" data-xr-scope="all" type="button">All Wildlife &amp; Plants</button>` +
            `</div>`
          : "") +
        (taxonButtons
          ? `<div class="xr-chip-row">` +
              `<button class="xr-chip-btn ${xrayState.guideTaxon === "ALL" ? "active" : ""}" data-xr-taxon="ALL" type="button">All (${spList.length})</button>` +
              taxonButtons +
            `</div>`
          : "") +
        `<div class="xr-sp-count-line" id="xr-sp-count-line"></div>` +
      `</div>`
    );
  }

  function renderSceneTab(d, stream) {
    const spList = (d && d.species) || [];
    const totalSp = (d && (d.species_total || spList.length)) || 0;
    const { countTxt, gridHtml } = renderSpeciesResultsHtml(d, true);
    const controlsHtml = spList.length
      ? buildSpeciesControlsHtml(d, true).replace(
          '<div class="xr-sp-count-line" id="xr-sp-count-line"></div>',
          `<div class="xr-sp-count-line" id="xr-sp-count-line">${esc(countTxt)}</div>`
        )
      : "";
    return (
      `<div class="xr-section">` +
        renderContextCards(d, stream) +
        (spList.length
          ? `<div class="xr-block">` +
              `<div class="xr-block-head">` +
                `<h4>Likely Nearby (${esc(d.month_name || "Now")})</h4>` +
                `<button class="xr-link-btn" data-xr-tab="guide" type="button">See all ${totalSp.toLocaleString()} ›</button>` +
              `</div>` +
              controlsHtml +
              `<div id="xr-sp-results">${gridHtml}</div>` +
              `<div class="xr-disclaimer">Regional sightings via iNaturalist within 45 km — wildlife commonly recorded near this site.</div>` +
            `</div>`
          : (xrayState.loading
              ? `<div class="xr-loading"><div class="xr-spinner"></div><span>Loading regional wildlife &amp; telemetry…</span></div>`
              : (d && d.iss
                  ? `<div class="xr-hint">Orbital feed — live ISS telemetry is updated directly from WhereTheISS. Regional species lookup is skipped from Low Earth Orbit.</div>`
                  : (xrayState.error ? `<div class="xr-callout err">${esc(xrayState.error)}</div>` : "")))) +
      `</div>`
    );
  }

  function getFilteredSpecies(spList) {
    const q = xrayState.guideQuery.trim().toLowerCase();
    const qSing = normWords(q).map(singularize);
    const tx = xrayState.guideTaxon;
    const out = [];
    for (let i = 0; i < spList.length; i++) {
      const sp = spList[i];
      if (tx !== "ALL" && sp.iconic_taxon !== tx) continue;
      if (q) {
        const hay = `${sp.name || ""} ${sp.scientific_name || ""} ${taxonLabel(sp.iconic_taxon)}`.toLowerCase();
        const hayTokens = normWords(hay).map(singularize);
        const tokenHit = qSing.length > 0 && qSing.every((qt) => hay.includes(qt) || hayTokens.some((ht) => ht.includes(qt)));
        if (!hay.includes(q) && !tokenHit) continue;
      }
      out.push({ sp, idx: i });
    }
    return out;
  }

  function renderSpeciesResultsHtml(d, isScene = false) {
    const spList = (d && d.species) || [];
    const totalDoc = Number(d?.species_total || spList.length || 0);
    const filtered = getFilteredSpecies(spList);
    const limit = isScene ? xrayState.sceneLimit : xrayState.guideLimit;
    const shown = filtered.slice(0, limit);
    const localMore = filtered.length > shown.length;
    const apiMore = !!d?.species_has_more;

    const countTxt = filtered.length === spList.length
      ? `Showing ${shown.length} of ${spList.length}${totalDoc > spList.length ? ` (${totalDoc.toLocaleString()} documented)` : ""}`
      : `${filtered.length} matching • showing ${shown.length}`;

    let footer = "";
    if (localMore) {
      const rem = filtered.length - shown.length;
      if (isScene) {
        footer += `<button class="xr-more-btn" id="xr-sp-more-scene" type="button">Show ${Math.min(12, rem)} more (${rem} remaining)</button>`;
      } else {
        footer += `<button class="xr-more-btn" id="xr-sp-more-local" type="button">Show ${Math.min(60, rem)} more (${rem} loaded)</button>`;
      }
    } else if (!isScene && apiMore) {
      const rem = Math.max(0, totalDoc - spList.length);
      footer += `<button class="xr-more-btn" id="xr-sp-more-api" type="button" ${xrayState.guideLoadingMore ? "disabled" : ""}>` +
        `${xrayState.guideLoadingMore ? "Loading more from iNaturalist…" : `Load more species (${rem.toLocaleString()} more on iNaturalist)`}` +
        `</button>`;
    }

    let emptyHtml = "";
    if (!shown.length) {
      const q = xrayState.guideQuery.trim();
      const extBtns = q
        ? `<div class="xr-ext-links">` +
            `<a class="xr-wiki-btn" href="https://www.inaturalist.org/search?q=${encodeURIComponent(q)}" target="_blank" rel="noopener noreferrer">Search iNaturalist for "${esc(q)}" ↗</a>` +
            `<a class="xr-wiki-btn" href="https://en.wikipedia.org/w/index.php?search=${encodeURIComponent(q)}" target="_blank" rel="noopener noreferrer">Search Wikipedia ↗</a>` +
          `</div>`
        : "";
      emptyHtml = `<div class="xr-hint">${xrayState.loading ? "Loading regional species…" : "No species in the loaded local checklist match this filter."}${extBtns}</div>`;
    }

    return {
      countTxt,
      gridHtml: shown.length
        ? `<div class="xr-sp-grid">${shown.map((e) => renderSpeciesRow(e.sp, e.idx)).join("")}</div>${footer}`
        : emptyHtml,
    };
  }

  function bindGuideGridEvents(container) {
    container.querySelectorAll("[data-xr-sp]").forEach((b) => {
      b.onclick = () => {
        xrayState.selectedSpecies = Number(b.dataset.xrSp);
        xrayState.tab = "guide";
        render();
      };
    });
    container.querySelector("#xr-sp-more-scene")?.addEventListener("click", () => {
      xrayState.sceneLimit += 12;
      refreshSpeciesGridOnly();
    });
    container.querySelector("#xr-sp-more-local")?.addEventListener("click", () => {
      xrayState.guideLimit += 60;
      refreshSpeciesGridOnly();
    });
    container.querySelector("#xr-sp-more-api")?.addEventListener("click", loadMoreSpeciesFromApi);
  }

  function refreshSpeciesGridOnly() {
    const resEl = document.getElementById("xr-sp-results");
    const cntEl = document.getElementById("xr-sp-count-line");
    if (!resEl || !xrayState.data) return;
    const { countTxt, gridHtml } = renderSpeciesResultsHtml(xrayState.data, xrayState.tab === "scene");
    if (cntEl) cntEl.textContent = countTxt;
    resEl.innerHTML = gridHtml;
    bindGuideGridEvents(resEl);
  }

  function renderGuideTab(d) {
    const spList = (d && d.species) || [];
    if (xrayState.selectedSpecies !== null && spList[xrayState.selectedSpecies]) {
      const sp = spList[xrayState.selectedSpecies];
      return (
        `<div class="xr-section">` +
          `<button class="xr-back-btn" id="xr-sp-back" type="button">‹ Back to Field Guide</button>` +
          `<div class="xr-sp-detail">` +
            (sp.photo ? `<img class="xr-sp-detail-img" src="${esc(sp.photo)}" alt="${esc(sp.name)}" />` : "") +
            `<div class="xr-sp-detail-body">` +
              `<span class="xr-source-tag likely">iNaturalist • Likely Nearby</span>` +
              `<h3>${esc(sp.name)}</h3>` +
              `<div class="xr-sp-detail-sci">${esc(sp.scientific_name)}</div>` +
              `<div class="xr-stats-grid">` +
                `<div class="xr-stat-card"><span class="xr-stat-k">Group</span><strong>${esc(taxonLabel(sp.iconic_taxon))}</strong></div>` +
                `<div class="xr-stat-card"><span class="xr-stat-k">${esc(d.month_name || "This Month")}</span><strong>${sp.count.toLocaleString()} reports</strong></div>` +
                (sp.conservation ? `<div class="xr-stat-card warn"><span class="xr-stat-k">Conservation</span><strong>${esc(sp.conservation)}</strong></div>` : "") +
              `</div>` +
              (sp.wiki_url ? `<a class="xr-wiki-btn" href="${esc(sp.wiki_url)}" target="_blank" rel="noopener noreferrer">Open Field Summary (Wikipedia) ↗</a>` : "") +
            `</div>` +
          `</div>` +
        `</div>`
      );
    }
    const totalDoc = Number(d?.species_total || spList.length || 0);
    const { countTxt, gridHtml } = renderSpeciesResultsHtml(d, false);
    const controlsHtml = buildSpeciesControlsHtml(d, false).replace(
      '<div class="xr-sp-count-line" id="xr-sp-count-line"></div>',
      `<div class="xr-sp-count-line" id="xr-sp-count-line">${esc(countTxt)}</div>`
    );
    return (
      `<div class="xr-section">` +
        `<div class="xr-banner likely"><strong>${totalDoc.toLocaleString()}</strong> documented species within 45 km in <strong>${esc(d?.month_name || "this month")}</strong> (iNaturalist).</div>` +
        controlsHtml +
        `<div id="xr-sp-results">${gridHtml}</div>` +
      `</div>`
    );
  }

  function renderSourcesTab() {
    const rows = [
      { n: "iNaturalist Field Guide", s: "Live regional species checklists fetched directly in your browser (200/page + Load More)." },
      { n: "Open-Meteo Weather", s: "Current temperature, wind speed, cloud cover, and sky conditions at each site." },
      { n: "WhereTheISS Orbital Feed", s: "Live latitude, longitude, altitude, and velocity for Low Earth Orbit streams." },
      { n: "USGS Seismic Feed", s: "Recent earthquakes within 160 km on Volcanoes & Geology cameras." },
      { n: "Local Solar Calculator", s: "On-device day, twilight, and night terminator computed directly in JavaScript." },
    ];
    return (
      `<div class="xr-section">` +
        `<div class="xr-block">` +
          `<div class="xr-block-head"><h4>Live Browser Data Sources</h4><button class="xr-link-btn" id="xr-btn-refresh" type="button">↻ Refresh</button></div>` +
          `<div class="xr-tool-list">` +
          rows.map((r) => (
            `<div class="xr-tool-row">` +
              `<div><strong>${esc(r.n)}</strong><small>${esc(r.s)}</small></div>` +
              `<span class="xr-pill-tag ok">Live</span>` +
            `</div>`
          )).join("") +
          `</div>` +
        `</div>` +
        `<div class="xr-hint">This public GitHub Pages edition runs 100% client-side with zero backend server, keeping only browser-compatible live data feeds.</div>` +
        `<button class="xr-disable-btn" id="xr-btn-disable-beta" type="button">Turn Off Scene X-Ray Beta</button>` +
      `</div>`
    );
  }

  function render() {
    const panel = panelEl();
    if (!panel) return;
    const btn = document.getElementById("btn-xray");
    if (btn) {
      btn.classList.toggle("hidden", !isEnabled());
      btn.classList.toggle("is-open", xrayState.open);
      btn.setAttribute("aria-expanded", xrayState.open ? "true" : "false");
    }
    if (!xrayState.open || !isEnabled()) {
      panel.classList.add("hidden");
      document.body.classList.remove("xray-open");
      return;
    }

    const stream = curStream();
    const d = xrayState.data;
    panel.classList.remove("hidden");
    document.body.classList.add("xray-open");

    const bodyHtml = xrayState.tab === "guide"
      ? renderGuideTab(d)
      : xrayState.tab === "sources"
        ? renderSourcesTab()
        : renderSceneTab(d, stream);

    const guideTotal = d ? (d.species_total || d.species?.length || 0) : 0;
    panel.innerHTML = (
      `<div class="xr-head">` +
        `<div class="xr-brand">` +
          `<span class="xr-wordmark">X-RAY</span>` +
          `<span class="beta-tag">BETA</span>` +
        `</div>` +
        `<button class="pop-close-x" id="xr-close" type="button" aria-label="Close X-Ray">&times;</button>` +
      `</div>` +
      `<div class="xr-stream-sub">` +
        `<div class="xr-stream-title">${esc(stream?.name || "Live Stream")}</div>` +
        `<div class="xr-stream-loc">${esc(stream?.location || stream?.group || "")}</div>` +
      `</div>` +
      `<div class="xr-tabs" role="tablist">` +
        `<button class="xr-tab ${xrayState.tab === "scene" ? "active" : ""}" data-xr-tab="scene" type="button">In This Scene</button>` +
        `<button class="xr-tab ${xrayState.tab === "guide" ? "active" : ""}" data-xr-tab="guide" type="button">Field Guide${guideTotal ? ` (${guideTotal.toLocaleString()})` : ""}</button>` +
        `<button class="xr-tab ${xrayState.tab === "sources" ? "active" : ""}" data-xr-tab="sources" type="button">Sources</button>` +
      `</div>` +
      `<div class="xr-body" id="xray-body">${bodyHtml}</div>`
    );

    panel.querySelector("#xr-close").onclick = () => close();
    panel.querySelectorAll("[data-xr-tab]").forEach((b) => {
      b.onclick = () => {
        xrayState.tab = b.dataset.xrTab;
        xrayState.selectedSpecies = null;
        render();
      };
    });
    panel.querySelector("#xr-btn-refresh")?.addEventListener("click", () => loadSceneData(true));
    panel.querySelector("#xr-sp-back")?.addEventListener("click", () => {
      xrayState.selectedSpecies = null;
      render();
    });
    panel.querySelector("#xr-sp-search")?.addEventListener("input", (e) => {
      xrayState.guideQuery = e.target.value || "";
      xrayState.guideLimit = 48;
      xrayState.sceneLimit = 8;
      refreshSpeciesGridOnly();
    });
    panel.querySelectorAll("[data-xr-taxon]").forEach((b) => {
      b.onclick = () => {
        xrayState.guideTaxon = b.dataset.xrTaxon;
        xrayState.guideLimit = 48;
        xrayState.sceneLimit = 8;
        render();
      };
    });
    panel.querySelectorAll("[data-xr-scope]").forEach((b) => {
      b.onclick = () => {
        const wantAll = b.dataset.xrScope === "all";
        if (wantAll !== xrayState.guideAllTaxa) {
          loadSceneData(true, { allTaxa: wantAll });
        }
      };
    });
    bindGuideGridEvents(panel);
    panel.querySelector("#xr-btn-disable-beta")?.addEventListener("click", () => {
      xrayState.hooks?.disableBeta?.();
    });
  }

  function open(opts = {}) {
    if (!isEnabled()) return false;
    xrayState.open = true;
    if (opts.tab) xrayState.tab = opts.tab;
    render();
    const shouldAuto = !!(xrayState.hooks?.shouldAutoLoad?.() ?? true);
    if (shouldAuto || opts.force) loadSceneData(!!opts.force);
    xrayState.hooks?.onOpen?.();
    return true;
  }

  function close(opts = {}) {
    if (!xrayState.open) return false;
    xrayState.open = false;
    render();
    xrayState.hooks?.onClose?.(opts);
    return true;
  }

  function toggle() {
    if (xrayState.open) close();
    else open();
  }

  function handleBack() {
    if (!xrayState.open) return false;
    if (xrayState.tab === "guide" && xrayState.selectedSpecies !== null) {
      xrayState.selectedSpecies = null;
      render();
      return true;
    }
    close({ restoreFocus: true });
    return true;
  }

  function onStreamChanged(stream) {
    if (!isEnabled() || !xrayState.open || !stream) return;
    if (xrayState.streamId !== stream.id) {
      loadSceneData(false);
    }
  }

  function syncPrefs() {
    if (!isEnabled() && xrayState.open) {
      xrayState.open = false;
    }
    render();
  }

  function init(hooks) {
    xrayState.hooks = hooks;
    document.getElementById("btn-xray")?.addEventListener("click", toggle);
    render();
  }

  return {
    init,
    open,
    close,
    toggle,
    isOpen: () => xrayState.open && isEnabled(),
    handleBack,
    onStreamChanged,
    syncPrefs,
  };
})();
