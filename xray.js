/* NatureFlix (Nat-Flix) — Pure Browser Scene X-Ray (Beta) + Opt-In BirdNET+ V3.0 */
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

  const GENERIC_PRED_TERMS = new Set([
    "animal", "wildlife", "object", "scene", "human", "person",
    "vehicle", "blank", "mammal", "reptile", "amphibian", "fish", "unknown", "sound",
  ]);

  const xrayState = {
    open: false,
    tab: "scene", // scene | guide | sources
    streamId: null,
    data: null,
    loading: false,
    error: "",
    selectedSpecies: null,
    detailPhotoIdx: 0,
    taxonDetailCache: new Map(),
    guideAllTaxa: false,
    guideTaxon: "ALL",
    guideQuery: "",
    guideMatchedOnly: false,
    guideLimit: 48,
    sceneLimit: 8,
    guideLoadingMore: false,
    jumpTargets: [],
    reqSeq: 0,
    hooks: null,
    // BirdNET+ V3.0 in-browser state
    bnSource: "auto", // auto | hls | tab | mic
    bnStatus: "idle", // idle | loading | prompt | listening | error
    bnStatusText: "",
    bnError: "",
    bnProgress: null, // { phase, file, loadedBytes, totalBytes, cached }
    bnLevel: { rmsDb: -90, pct: 0, fillPct: 0 },
    bnResult: null,
    bnCached: false,
    bnCacheChecked: false,
    bnMatchSig: "",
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

  function stripHtml(html) {
    if (!html) return "";
    try {
      const doc = new DOMParser().parseFromString(String(html), "text/html");
      return (doc.body.textContent || "").replace(/\s+/g, " ").trim();
    } catch {
      return String(html).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    }
  }

  function relTime(unixSec) {
    if (!unixSec) return "";
    const diff = Math.max(0, Math.floor(Date.now() / 1000) - Number(unixSec));
    if (diff < 60) return "just now";
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return `${Math.floor(diff / 86400)}d ago`;
  }

  function fmtMb(bytes) {
    return `${(Number(bytes || 0) / 1048576).toFixed(1)} MB`;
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

  function isHlsActive() {
    return !!(xrayState.hooks && xrayState.hooks.isHlsActive && xrayState.hooks.isHlsActive());
  }

  function getActiveBnSource() {
    const hasTab = !!navigator.mediaDevices?.getDisplayMedia;
    const hlsOk = isHlsActive();
    if (xrayState.bnSource === "hls" && hlsOk) return "hls";
    if (xrayState.bnSource === "tab" && hasTab) return "tab";
    if (xrayState.bnSource === "mic") return "mic";
    if (hlsOk) return "hls";
    if (hasTab) return "tab";
    return "mic";
  }

  function collectActivePredictions() {
    const out = [];
    const seen = new Set();
    for (const det of xrayState.bnResult?.detections || []) {
      if (!det || det.isSound) continue;
      const label = String(det.label || "").trim();
      const sci = String(det.scientific_name || "").trim();
      const iconic = String(det.iconic_taxon || det.className || "").trim();
      if (!label && !sci) continue;
      if (!sci && GENERIC_PRED_TERMS.has(label.toLowerCase())) continue;
      const key = `${sci.toLowerCase()}|${label.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ label, scientific_name: sci, taxon_id: null, category: iconic === "Aves" ? "bird" : "wildlife", iconic_taxon: iconic });
    }
    return out;
  }

  function scoreSpeciesMatch(sp, pred) {
    if (!sp || !pred) return null;
    if (pred.taxon_id && sp.taxon_id && Number(pred.taxon_id) === Number(sp.taxon_id)) {
      return { score: 100, label: pred.label || sp.name, reason: "Exact Match" };
    }
    const spSci = String(sp.scientific_name || "").trim().toLowerCase();
    const prSci = String(pred.scientific_name || "").trim().toLowerCase();
    if (spSci && prSci && spSci === prSci) {
      return { score: 95, label: pred.label || sp.name, reason: "Heard Live" };
    }
    const spName = String(sp.name || "").trim().toLowerCase();
    const prName = String(pred.label || "").trim().toLowerCase();
    if (spName && prName && spName === prName) {
      return { score: 88, label: pred.label, reason: "Heard Live" };
    }
    if (spSci && prSci) {
      const spGen = spSci.split(/\s+/)[0];
      const prGen = prSci.split(/\s+/)[0];
      if (spGen.length >= 3 && spGen === prGen) {
        return { score: 74, label: pred.label || prSci, reason: "Related Genus" };
      }
    }
    if (prName && !GENERIC_PRED_TERMS.has(prName) && prName !== "bird" && prName !== "birds") {
      const prTokens = normWords(prName).map(singularize).filter((w) => w.length >= 4 && !GENERIC_PRED_TERMS.has(w) && w !== "bird");
      const spTokens = new Set(normWords(`${spName} ${spSci}`).map(singularize));
      if (prTokens.length && prTokens.some((t) => spTokens.has(t))) {
        return { score: 62, label: pred.label, reason: "Similar" };
      }
    }
    return null;
  }

  function bestSpeciesMatch(sp, preds) {
    let best = null;
    for (const p of preds) {
      const m = scoreSpeciesMatch(sp, p);
      if (m && (!best || m.score > best.score)) best = m;
    }
    return best;
  }

  function registerJumpTarget(item) {
    const idx = xrayState.jumpTargets.length;
    xrayState.jumpTargets.push({
      label: String(item.label || "").trim(),
      scientific_name: String(item.scientific_name || "").trim(),
      taxon_id: item.taxon_id ? Number(item.taxon_id) : null,
      category: String(item.category || (item.className === "Aves" ? "bird" : "")).toLowerCase(),
      iconic_taxon: String(item.iconic_taxon || item.className || "").trim(),
    });
    return idx;
  }

  function jumpToPrediction(pred) {
    const d = xrayState.data;
    const spList = (d && d.species) || [];
    if (!pred) return;
    let best = null;
    let bestIdx = -1;
    for (let i = 0; i < spList.length; i++) {
      const m = scoreSpeciesMatch(spList[i], pred);
      if (m && (!best || m.score > best.score || (m.score === best.score && (spList[i].count || 0) > (spList[bestIdx].count || 0)))) {
        best = m;
        bestIdx = i;
      }
    }
    xrayState.tab = "guide";
    xrayState.guideLimit = 48;
    if (best && best.score >= 85 && bestIdx >= 0) {
      xrayState.selectedSpecies = bestIdx;
      xrayState.detailPhotoIdx = 0;
      loadTaxonDetail(spList[bestIdx]);
      render();
      return;
    }
    xrayState.selectedSpecies = null;
    xrayState.guideMatchedOnly = false;
    if (best && best.score >= 62) {
      xrayState.guideTaxon = "ALL";
      const tokens = normWords(pred.label).map(singularize).filter((w) => w.length >= 4 && !GENERIC_PRED_TERMS.has(w) && w !== "bird");
      const gen = (pred.scientific_name || "").split(/\s+/)[0];
      xrayState.guideQuery = best.score === 74 && gen ? gen : (tokens[tokens.length - 1] || pred.label);
    } else {
      xrayState.guideTaxon = "ALL";
      xrayState.guideQuery = pred.label || pred.scientific_name || "";
      if (!best) xrayState.hooks?.showToast?.(`No local checklist match for ${pred.label || "detection"}`);
    }
    render();
  }

  function getDetailPhotos(sp, detail) {
    const out = [];
    const seen = new Set();
    const push = (url, attr) => {
      const u = String(url || "").trim();
      if (!u || seen.has(u)) return;
      seen.add(u);
      out.push({ url: u, attribution: String(attr || "").trim() });
    };
    for (const tp of detail?.photos || []) push(tp.url, tp.attribution);
    if (sp?.photo) push(sp.photo, "");
    return out.slice(0, 6);
  }

  async function loadTaxonDetail(sp) {
    const tid = Number(sp?.taxon_id || 0);
    if (!tid) return;
    const prev = xrayState.taxonDetailCache.get(tid);
    if (prev && (prev.loading || prev.detail)) return;
    xrayState.taxonDetailCache.set(tid, { loading: true, error: "", detail: null, obs: [] });

    const stream = curStream();
    const geo = stream?.geo || xrayState.data?.geo || { lat: 20, lon: 0, orbit: false };
    const fetchTaxa = fetch(`https://api.inaturalist.org/v1/taxa/${encodeURIComponent(tid)}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
    const fetchObs = (!geo.orbit && Number.isFinite(Number(geo.lat)) && Number.isFinite(Number(geo.lon)))
      ? fetch(`https://api.inaturalist.org/v1/observations?taxon_id=${encodeURIComponent(tid)}&lat=${Number(geo.lat).toFixed(2)}&lng=${Number(geo.lon).toFixed(2)}&radius=45&per_page=4&order_by=observed_on&verifiable=true`)
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      : Promise.resolve(null);

    const [taxaJson, obsJson] = await Promise.all([fetchTaxa, fetchObs]);
    const tx = taxaJson?.results?.[0] || null;
    let detail = null;
    if (tx) {
      const photos = (tx.taxon_photos || [])
        .map((tp) => tp?.photo)
        .filter((p) => p && (p.medium_url || p.url))
        .slice(0, 6)
        .map((p) => ({
          url: p.medium_url || p.url,
          attribution: p.attribution || "",
        }));
      const desiredRanks = new Set(["class", "order", "family", "genus"]);
      const ancList = (tx.ancestors || []).filter((a) => desiredRanks.has(a.rank));
      const crumbParts = (ancList.length ? ancList : (tx.ancestors || []).slice(-4))
        .map((a) => a.preferred_common_name || a.name)
        .filter(Boolean);
      const statuses = Array.isArray(tx.conservation_statuses) ? tx.conservation_statuses : [];
      const cs = statuses.find((s) => !s.place && /iucn/i.test(s.authority || ""))
        || statuses.find((s) => !s.place)
        || statuses[0]
        || tx.conservation_status
        || null;
      detail = {
        photos,
        summary: stripHtml(tx.wikipedia_summary || ""),
        wikipedia_url: tx.wikipedia_url || "",
        observations_count: Number(tx.observations_count || 0),
        breadcrumb: crumbParts,
        extinct: !!tx.extinct,
        conservation: cs ? {
          status: cs.status_name || cs.status || "",
          code: String(cs.status || "").toUpperCase(),
          authority: cs.authority || "",
          place: cs.place?.display_name || "",
        } : null,
      };
    }
    const obs = (obsJson?.results || []).slice(0, 4).map((o) => {
      const rawUrl = o.photos?.[0]?.url || "";
      const thumb = rawUrl ? rawUrl.replace("/square.", "/small.") : "";
      return {
        id: o.id,
        date: o.observed_on || (o.time_observed_at ? String(o.time_observed_at).slice(0, 10) : ""),
        place: o.place_guess || "",
        user: o.user?.login || "",
        thumb,
        url: o.id ? `https://www.inaturalist.org/observations/${encodeURIComponent(o.id)}` : "",
      };
    });
    xrayState.taxonDetailCache.set(tid, {
      loading: false,
      error: detail ? "" : "Extra iNaturalist details unavailable right now.",
      detail,
      obs,
    });
    const curSp = xrayState.selectedSpecies !== null ? xrayState.data?.species?.[xrayState.selectedSpecies] : null;
    if (xrayState.open && xrayState.tab === "guide" && Number(curSp?.taxon_id || 0) === tid) {
      render();
    }
  }

  function syncSettingsBirdnetChip() {
    const chip = document.getElementById("beta-chip-birdnet");
    if (!chip) return;
    if (xrayState.bnStatus === "listening") {
      chip.className = "beta-cap-chip ok";
      chip.textContent = "BirdNET+ V3.0 Listening";
    } else if (xrayState.bnCached) {
      chip.className = "beta-cap-chip ok";
      chip.textContent = "BirdNET+ V3.0 Cached";
    } else {
      chip.className = "beta-cap-chip muted";
      chip.textContent = "BirdNET+ V3.0 (Opt-In)";
    }
  }

  async function refreshBirdnetCacheStatus() {
    if (!window.BirdNetWeb) return;
    const st = await window.BirdNetWeb.getCacheStatus();
    xrayState.bnCached = !!st.cached;
    xrayState.bnCacheChecked = true;
    syncSettingsBirdnetChip();
    if (xrayState.open && (xrayState.tab === "scene" || xrayState.tab === "sources")) {
      const btn = document.getElementById("xr-bn-toggle");
      if (btn && xrayState.bnStatus === "idle") {
        btn.textContent = xrayState.bnCached ? "Start Listening" : "Download & Listen (~78 MB)";
      }
      const badge = document.getElementById("xr-bn-cache-pill");
      if (badge && xrayState.bnStatus === "idle") {
        badge.className = `xr-pill-tag ${xrayState.bnCached ? "ok" : "opt"}`;
        badge.textContent = xrayState.bnCached ? "Cached" : "On-Demand";
      }
    }
  }

  function updateBirdnetLiveDom() {
    const progWrap = document.getElementById("xr-bn-progress-wrap");
    const progBar = document.getElementById("xr-bn-progress-bar");
    const progTxt = document.getElementById("xr-bn-progress-txt");
    if (progWrap && progBar && progTxt) {
      const p = xrayState.bnProgress;
      const show = !!p && (xrayState.bnStatus === "loading" || p.phase === "downloading" || p.phase === "compiling" || p.phase === "runtime");
      progWrap.classList.toggle("hidden", !show);
      if (show) {
        const pct = p.totalBytes ? Math.min(100, Math.round((p.loadedBytes / p.totalBytes) * 100)) : 0;
        progBar.style.width = `${p.phase === "compiling" || p.phase === "runtime" ? 100 : pct}%`;
        progTxt.textContent = p.phase === "downloading"
          ? `Downloading ${p.file}… ${fmtMb(p.loadedBytes)} / ${fmtMb(p.totalBytes)} (${pct}%)`
          : p.phase === "compiling"
            ? "Initializing BirdNET+ V3.0 WASM…"
            : p.phase === "runtime"
              ? "Loading ONNX Runtime Web…"
              : `Loading cached ${p.file}…`;
      }
    }
    const meterFill = document.getElementById("xr-bn-meter-fill");
    const meterDb = document.getElementById("xr-bn-meter-db");
    const bufLbl = document.getElementById("xr-bn-buf-lbl");
    if (meterFill) meterFill.style.width = `${xrayState.bnLevel.pct || 0}%`;
    if (meterDb) meterDb.textContent = xrayState.bnLevel.rmsDb > -89 ? `${xrayState.bnLevel.rmsDb} dB` : "—";
    if (bufLbl) {
      bufLbl.textContent = xrayState.bnStatus === "listening"
        ? (xrayState.bnLevel.fillPct < 100 ? `Buffering 3s window (${xrayState.bnLevel.fillPct}%)` : "Analyzing live 3s windows")
        : (xrayState.bnStatusText || "Ready");
    }
  }

  function renderBirdnetDetsHtml() {
    const res = xrayState.bnResult;
    if (!res) return "";
    const dets = res.detections || [];
    if (!dets.length) {
      return `<div class="xr-hint">No bird/wildlife calls crossed the threshold in the latest 3s window (${(res.elapsedMs / 1000).toFixed(1)}s inference${res.geoActive ? " • geo-filtered" : ""}).</div>`;
    }
    return (
      `<div class="xr-det-list">` +
      dets.map((d) => {
        const pct = Math.round((d.confidence || 0) * 100);
        const geoPct = d.geoScore !== null && d.geoScore !== undefined ? `${Math.round(d.geoScore * 100)}% local` : "";
        const meta = [d.className && d.className !== "Aves" ? taxonLabel(d.className) : "Bird", geoPct, d.isSound ? "Ambient" : ""].filter(Boolean).join(" • ");
        if (d.isSound) {
          return (
            `<div class="xr-det-item">` +
              `<div class="xr-det-main"><strong>${esc(d.label)}</strong><small>${esc(meta)}</small></div>` +
              `<div class="xr-det-meta"><span class="xr-conf">${pct}%</span><span class="xr-source-tag likely">Audio</span></div>` +
            `</div>`
          );
        }
        const jIdx = registerJumpTarget(d);
        return (
          `<div class="xr-det-item confirmed is-link">` +
            `<div class="xr-det-main">` +
              `<button class="xr-det-jump-btn" data-xr-jump="${jIdx}" type="button">` +
                `<strong>${esc(d.label)}</strong><span class="xr-jump-cue">Guide ›</span>` +
              `</button>` +
              (d.scientific_name ? `<em>${esc(d.scientific_name)}</em>` : "") +
              `<small>${esc(meta)}</small>` +
            `</div>` +
            `<div class="xr-det-meta"><span class="xr-conf">${pct}%</span><span class="xr-source-tag confirmed">V3.0</span></div>` +
          `</div>`
        );
      }).join("") +
      `</div>` +
      `<div class="xr-disclaimer">BirdNET+ V3.0 ran on-device in ${(res.elapsedMs / 1000).toFixed(1)}s${res.geoActive ? " with Geomodel V4.0 regional filter" : ""} • ${relTime(res.ts)}.</div>`
    );
  }

  function renderBirdnetCard() {
    if (!window.BirdNetWeb) return "";
    const activeSrc = getActiveBnSource();
    const hlsOk = isHlsActive();
    const hasTab = !!navigator.mediaDevices?.getDisplayMedia;
    const isListening = xrayState.bnStatus === "listening";
    const isBusy = xrayState.bnStatus === "loading" || xrayState.bnStatus === "prompt";
    const statusCls = isListening ? "ok" : (xrayState.bnCached ? "ok" : "opt");
    const statusLbl = isListening ? "Live" : (isBusy ? "Starting" : (xrayState.bnCached ? "Cached" : "On-Demand"));
    const srcHint = activeSrc === "hls"
      ? "Direct CORS HLS stream — audio tapped straight from the player."
      : activeSrc === "tab"
        ? "Desktop Chrome/Edge: select this browser tab & check 'Share tab audio' to analyze YouTube/Twitch streams."
        : "Uses your device microphone (good near speakers or outdoors).";
    const btnLbl = isListening
      ? "Stop Listening"
      : isBusy
        ? (xrayState.bnStatus === "prompt" ? "Waiting for permission…" : "Loading BirdNET+…")
        : (xrayState.bnCached ? "Start Listening" : "Download & Listen (~78 MB)");
    const showProg = !!xrayState.bnProgress && (xrayState.bnStatus === "loading");
    const pct = xrayState.bnProgress?.totalBytes
      ? Math.min(100, Math.round((xrayState.bnProgress.loadedBytes / xrayState.bnProgress.totalBytes) * 100))
      : 0;

    return (
      `<div class="xr-bn-card">` +
        `<div class="xr-snap-head">` +
          `<span class="xr-tool-badge ${isListening ? "tool-ok" : "tool-info"}">BirdNET+ V3.0 Audio ID</span>` +
          `<span class="xr-pill-tag ${statusCls}" id="xr-bn-cache-pill">${esc(statusLbl)}</span>` +
        `</div>` +
        `<div class="xr-bn-sources" role="group" aria-label="Audio Source">` +
          `<button class="xr-bn-src-btn${activeSrc === "hls" ? " active" : ""}" data-xr-bn-src="hls" type="button" ${hlsOk ? "" : `disabled title="Direct HLS stream required — use Tab Audio for YouTube/Twitch"`}>HLS</button>` +
          `<button class="xr-bn-src-btn${activeSrc === "tab" ? " active" : ""}" data-xr-bn-src="tab" type="button" ${hasTab ? "" : `disabled title="Desktop Chrome/Edge required for Tab Audio"`}>Tab Audio</button>` +
          `<button class="xr-bn-src-btn${activeSrc === "mic" ? " active" : ""}" data-xr-bn-src="mic" type="button">Mic</button>` +
        `</div>` +
        `<div class="xr-bn-hint">${esc(srcHint)}</div>` +
        `<button class="xr-bn-run-btn${isListening ? " is-live" : ""}" id="xr-bn-toggle" type="button" ${isBusy ? "disabled" : ""}>${esc(btnLbl)}</button>` +
        `<div class="xr-bn-progress${showProg ? "" : " hidden"}" id="xr-bn-progress-wrap">` +
          `<div class="xr-meter-track"><i id="xr-bn-progress-bar" style="width:${pct}%"></i></div>` +
          `<small id="xr-bn-progress-txt">${showProg ? `Downloading ${esc(xrayState.bnProgress.file)}… ${fmtMb(xrayState.bnProgress.loadedBytes)} / ${fmtMb(xrayState.bnProgress.totalBytes)}` : ""}</small>` +
        `</div>` +
        (xrayState.bnError ? `<div class="xr-callout err">${esc(xrayState.bnError)}</div>` : "") +
        ((isListening || xrayState.bnResult)
          ? `<div class="xr-audio-meter">` +
              `<div class="xr-meter-row"><span id="xr-bn-buf-lbl">${isListening ? (xrayState.bnLevel.fillPct < 100 ? `Buffering 3s window (${xrayState.bnLevel.fillPct}%)` : "Analyzing live 3s windows") : "Last scan"}</span><strong id="xr-bn-meter-db">${xrayState.bnLevel.rmsDb > -89 ? `${xrayState.bnLevel.rmsDb} dB` : "—"}</strong></div>` +
              `<div class="xr-meter-track"><i id="xr-bn-meter-fill" style="width:${xrayState.bnLevel.pct || 0}%"></i></div>` +
            `</div>`
          : "") +
        `<div id="xr-bn-dets">${renderBirdnetDetsHtml()}</div>` +
        (!xrayState.bnCached && !isListening
          ? `<div class="xr-disclaimer">Opt-in: downloads public BirdBox-Live ONNX models once (~78 MB) into browser cache. Nothing is sent to any backend.</div>`
          : "") +
      `</div>`
    );
  }

  async function toggleBirdnetListening() {
    if (!window.BirdNetWeb) return;
    if (window.BirdNetWeb.isListening()) {
      window.BirdNetWeb.stopListening();
      xrayState.bnStatus = "idle";
      xrayState.bnProgress = null;
      syncSettingsBirdnetChip();
      render();
      return;
    }
    const stream = curStream();
    const source = getActiveBnSource();
    const videoEl = source === "hls" ? xrayState.hooks?.getActiveVideoEl?.() : null;
    const geo = stream?.geo || {};
    const skipGeo = !!geo.orbit || stream?.group === "Zoos & Sanctuaries";
    xrayState.bnError = "";
    xrayState.bnStatus = "loading";
    xrayState.bnStatusText = "Starting…";
    render();
    try {
      await window.BirdNetWeb.startListening({
        source,
        videoEl,
        lat: geo.lat,
        lon: geo.lon,
        skipGeo,
        threshold: 0.30,
        onStatus: (st) => {
          xrayState.bnStatus = st.state === "idle" ? "idle" : st.state;
          xrayState.bnStatusText = st.label || "";
          if (st.state === "listening") xrayState.bnCached = true;
          syncSettingsBirdnetChip();
          if (xrayState.open && xrayState.tab === "scene") render();
        },
        onProgress: (p) => {
          xrayState.bnProgress = p;
          if (p.phase === "ready") {
            xrayState.bnCached = true;
            syncSettingsBirdnetChip();
          }
          updateBirdnetLiveDom();
        },
        onLevel: (lv) => {
          xrayState.bnLevel = lv;
          updateBirdnetLiveDom();
        },
        onDetections: (res) => {
          xrayState.bnResult = res;
          const sig = (res.detections || []).filter((d) => !d.isSound).map((d) => d.scientific_name || d.label).join("|");
          const sigChanged = sig !== xrayState.bnMatchSig;
          xrayState.bnMatchSig = sig;
          const detsEl = document.getElementById("xr-bn-dets");
          if (detsEl && document.activeElement?.id !== "xr-sp-search") {
            if (sigChanged && xrayState.open && xrayState.tab === "scene") {
              render();
            } else {
              detsEl.innerHTML = renderBirdnetDetsHtml();
              bindJumpEvents(detsEl);
            }
          }
          if (res.detections?.some((d) => !d.isSound) && sigChanged) {
            const first = res.detections.find((d) => !d.isSound);
            xrayState.hooks?.showToast?.(`BirdNET+ heard ${first.label} (${Math.round(first.confidence * 100)}%)`, 2800);
          }
        },
        onError: (msg) => {
          xrayState.bnStatus = "idle";
          xrayState.bnError = msg;
          xrayState.bnProgress = null;
          syncSettingsBirdnetChip();
          if (xrayState.open) render();
        },
      });
    } catch {
      // handled in onError
    }
  }

  async function preloadBirdnetModels() {
    if (!window.BirdNetWeb || xrayState.bnStatus === "loading") return;
    xrayState.bnError = "";
    xrayState.bnStatus = "loading";
    render();
    try {
      await window.BirdNetWeb.loadModels((p) => {
        xrayState.bnProgress = p;
        updateBirdnetLiveDom();
      });
      xrayState.bnCached = true;
      xrayState.bnStatus = "idle";
      xrayState.bnProgress = null;
      syncSettingsBirdnetChip();
      xrayState.hooks?.showToast?.("BirdNET+ V3.0 cached offline for instant listening");
    } catch (e) {
      xrayState.bnStatus = "idle";
      xrayState.bnProgress = null;
      xrayState.bnError = e.message || "Could not download BirdNET+ models.";
    }
    render();
  }

  async function clearBirdnetCache() {
    if (!window.BirdNetWeb) return;
    await window.BirdNetWeb.clearModelCache();
    xrayState.bnCached = false;
    xrayState.bnStatus = "idle";
    xrayState.bnProgress = null;
    xrayState.bnResult = null;
    xrayState.bnMatchSig = "";
    syncSettingsBirdnetChip();
    xrayState.hooks?.showToast?.("BirdNET+ V3.0 cache cleared");
    render();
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
      xrayState.guideMatchedOnly = false;
      xrayState.guideLimit = 48;
      xrayState.sceneLimit = 8;
      xrayState.selectedSpecies = null;
      xrayState.detailPhotoIdx = 0;
    }
    if (streamChanged && window.BirdNetWeb) {
      const geo = stream.geo || {};
      window.BirdNetWeb.setLocation(geo.lat, geo.lon, { skipGeo: !!geo.orbit || stream.group === "Zoos & Sanctuaries" });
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

  function renderSpeciesRow(sp, idx, matchInfo = null) {
    const matchCls = matchInfo ? " is-match" : "";
    const matchBadge = matchInfo
      ? `<i class="xr-match-badge" title="Matches detection: ${esc(matchInfo.label)}">${esc(matchInfo.reason)}</i>`
      : "";
    return (
      `<button class="xr-sp-card${matchCls}" data-xr-sp="${idx}" type="button">` +
        `<div class="xr-sp-thumb">` +
          (sp.photo ? `<img src="${esc(sp.photo)}" alt="" loading="lazy" onerror="this.remove()" />` : `<span>${esc(taxonLabel(sp.iconic_taxon))}</span>`) +
          `<i class="xr-sp-taxon">${esc(taxonLabel(sp.iconic_taxon))}</i>` +
          matchBadge +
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

  function buildSpeciesControlsHtml(d, preds, matchedCount, compact = false) {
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
        `<button class="xr-chip-btn ${xrayState.guideTaxon === t && !xrayState.guideMatchedOnly ? "active" : ""}" data-xr-taxon="${esc(t)}" type="button">${esc(taxonLabel(t))} (${c})</button>`
      )).join("");
    const hasGroupFilter = !!d?.taxa_filter || xrayState.guideAllTaxa;
    const matchChip = matchedCount > 0
      ? `<button class="xr-chip-btn is-match-chip ${xrayState.guideMatchedOnly ? "active" : ""}" data-xr-matched="1" type="button">Matched (${matchedCount})</button>`
      : "";
    return (
      `<div class="xr-guide-controls">` +
        `<input class="xr-search-input" id="xr-sp-search" type="search" placeholder="Search species or scientific name…" value="${esc(xrayState.guideQuery)}" autocomplete="off" />` +
        (hasGroupFilter && !compact
          ? `<div class="xr-scope-row">` +
              `<button class="xr-chip-btn ${!xrayState.guideAllTaxa ? "active" : ""}" data-xr-scope="group" type="button">Cam Focus</button>` +
              `<button class="xr-chip-btn ${xrayState.guideAllTaxa ? "active" : ""}" data-xr-scope="all" type="button">All Wildlife &amp; Plants</button>` +
            `</div>`
          : "") +
        ((taxonButtons || matchChip)
          ? `<div class="xr-chip-row">` +
              `<button class="xr-chip-btn ${xrayState.guideTaxon === "ALL" && !xrayState.guideMatchedOnly ? "active" : ""}" data-xr-taxon="ALL" type="button">All (${spList.length})</button>` +
              matchChip +
              taxonButtons +
            `</div>`
          : "") +
        `<div class="xr-sp-count-line" id="xr-sp-count-line"></div>` +
      `</div>`
    );
  }

  function renderSceneTab(d, stream, preds) {
    const spList = (d && d.species) || [];
    const totalSp = (d && (d.species_total || spList.length)) || 0;
    const matchedCount = preds.length ? spList.filter((sp) => !!bestSpeciesMatch(sp, preds)).length : 0;
    const { countTxt, gridHtml } = renderSpeciesResultsHtml(d, preds, true);
    const controlsHtml = spList.length
      ? buildSpeciesControlsHtml(d, preds, matchedCount, true).replace(
          '<div class="xr-sp-count-line" id="xr-sp-count-line"></div>',
          `<div class="xr-sp-count-line" id="xr-sp-count-line">${esc(countTxt)}</div>`
        )
      : "";
    return (
      `<div class="xr-section">` +
        renderContextCards(d, stream) +
        renderBirdnetCard() +
        (spList.length
          ? `<div class="xr-block">` +
              `<div class="xr-block-head">` +
                `<h4>Likely Nearby (${esc(d.month_name || "Now")})</h4>` +
                `<button class="xr-link-btn" data-xr-tab="guide" type="button">See all ${totalSp.toLocaleString()} ›</button>` +
              `</div>` +
              controlsHtml +
              `<div id="xr-sp-results">${gridHtml}</div>` +
              `<div class="xr-disclaimer">${matchedCount > 0 ? `${matchedCount} species matched live BirdNET+ detections and are pinned first. ` : ""}Regional sightings via iNaturalist within 45 km — wildlife commonly recorded near this site.</div>` +
            `</div>`
          : (xrayState.loading
              ? `<div class="xr-loading"><div class="xr-spinner"></div><span>Loading regional wildlife &amp; telemetry…</span></div>`
              : (d && d.iss
                  ? `<div class="xr-hint">Orbital feed — live ISS telemetry is updated directly from WhereTheISS. Regional species lookup is skipped from Low Earth Orbit.</div>`
                  : (xrayState.error ? `<div class="xr-callout err">${esc(xrayState.error)}</div>` : "")))) +
      `</div>`
    );
  }

  function getFilteredSpecies(spList, preds) {
    const q = xrayState.guideQuery.trim().toLowerCase();
    const qSing = normWords(q).map(singularize);
    const tx = xrayState.guideTaxon;
    const onlyMatched = !!xrayState.guideMatchedOnly;
    const out = [];
    for (let i = 0; i < spList.length; i++) {
      const sp = spList[i];
      const match = preds.length ? bestSpeciesMatch(sp, preds) : null;
      if (onlyMatched && !match) continue;
      if (!onlyMatched && tx !== "ALL" && sp.iconic_taxon !== tx) continue;
      if (q) {
        const hay = `${sp.name || ""} ${sp.scientific_name || ""} ${taxonLabel(sp.iconic_taxon)}`.toLowerCase();
        const hayTokens = normWords(hay).map(singularize);
        const tokenHit = qSing.length > 0 && qSing.every((qt) => hay.includes(qt) || hayTokens.some((ht) => ht.includes(qt)));
        if (!hay.includes(q) && !tokenHit) continue;
      }
      out.push({ sp, idx: i, match });
    }
    if (preds.length) {
      out.sort((a, b) => {
        const sa = a.match ? a.match.score : 0;
        const sb = b.match ? b.match.score : 0;
        if (sa !== sb) return sb - sa;
        return (b.sp.count || 0) - (a.sp.count || 0);
      });
    }
    return out;
  }

  function renderSpeciesResultsHtml(d, preds, isScene = false) {
    const spList = (d && d.species) || [];
    const totalDoc = Number(d?.species_total || spList.length || 0);
    const filtered = getFilteredSpecies(spList, preds);
    const limit = isScene ? xrayState.sceneLimit : xrayState.guideLimit;
    const shown = filtered.slice(0, limit);
    const localMore = filtered.length > shown.length;
    const apiMore = !!d?.species_has_more;
    const matchedShown = filtered.filter((e) => !!e.match).length;

    let countTxt;
    if (xrayState.guideMatchedOnly) {
      countTxt = `${filtered.length} matched detection${filtered.length === 1 ? "" : "s"} • showing ${shown.length}`;
    } else if (filtered.length === spList.length) {
      countTxt = `Showing ${shown.length} of ${spList.length}${totalDoc > spList.length ? ` (${totalDoc.toLocaleString()} documented)` : ""}${matchedShown ? ` • ${matchedShown} matched` : ""}`;
    } else {
      countTxt = `${filtered.length} matching • showing ${shown.length}`;
    }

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
        ? `<div class="xr-sp-grid">${shown.map((e) => renderSpeciesRow(e.sp, e.idx, e.match)).join("")}</div>${footer}`
        : emptyHtml,
    };
  }

  function bindJumpEvents(container) {
    container.querySelectorAll("[data-xr-jump]").forEach((el) => {
      el.addEventListener("click", () => {
        const pred = xrayState.jumpTargets[Number(el.dataset.xrJump)];
        if (pred) jumpToPrediction(pred);
      });
    });
  }

  function bindGuideGridEvents(container) {
    container.querySelectorAll("[data-xr-sp]").forEach((b) => {
      b.onclick = () => {
        const idx = Number(b.dataset.xrSp);
        xrayState.selectedSpecies = idx;
        xrayState.detailPhotoIdx = 0;
        xrayState.tab = "guide";
        const sp = xrayState.data?.species?.[idx];
        if (sp) loadTaxonDetail(sp);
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

  function bindDetailEvents(container, sp, entry) {
    const photos = getDetailPhotos(sp, entry?.detail);
    container.querySelectorAll("[data-xr-photo]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.xrPhoto);
        if (!photos[idx]) return;
        xrayState.detailPhotoIdx = idx;
        const hero = document.getElementById("xr-detail-hero-img");
        if (hero) hero.src = photos[idx].url;
        const attr = document.getElementById("xr-photo-attr");
        if (attr) {
          attr.textContent = photos[idx].attribution || "";
          attr.classList.toggle("hidden", !photos[idx].attribution);
        }
        container.querySelectorAll("[data-xr-photo]").forEach((el) => {
          el.classList.toggle("active", Number(el.dataset.xrPhoto) === idx);
        });
      });
    });
  }

  function refreshSpeciesGridOnly() {
    const resEl = document.getElementById("xr-sp-results");
    const cntEl = document.getElementById("xr-sp-count-line");
    if (!resEl || !xrayState.data) return;
    const preds = collectActivePredictions();
    const { countTxt, gridHtml } = renderSpeciesResultsHtml(xrayState.data, preds, xrayState.tab === "scene");
    if (cntEl) cntEl.textContent = countTxt;
    resEl.innerHTML = gridHtml;
    bindGuideGridEvents(resEl);
  }

  function renderGuideTab(d, preds) {
    const spList = (d && d.species) || [];
    if (xrayState.selectedSpecies !== null && spList[xrayState.selectedSpecies]) {
      const sp = spList[xrayState.selectedSpecies];
      const match = preds.length ? bestSpeciesMatch(sp, preds) : null;
      const tid = Number(sp.taxon_id || 0);
      const entry = tid ? xrayState.taxonDetailCache.get(tid) : null;
      const det = entry?.detail || null;
      const photos = getDetailPhotos(sp, det);
      const pIdx = Math.min(xrayState.detailPhotoIdx, Math.max(0, photos.length - 1));
      const heroPhoto = photos[pIdx] || null;
      const consLabel = det?.conservation?.status || sp.conservation || "";
      const consMeta = [det?.conservation?.authority, det?.conservation?.place].filter(Boolean).join(" • ");
      const consCode = det?.conservation?.code || sp.conservation_code || "";
      const wikiUrl = det?.wikipedia_url || sp.wiki_url || "";
      const inatUrl = tid ? `https://www.inaturalist.org/taxa/${encodeURIComponent(tid)}` : "";
      const isThreatened = ["CR", "EN", "VU", "NT", "EW", "EX"].includes(consCode);
      const statusTags = [];
      if (det?.extinct) statusTags.push(`<span class="xr-status-chip extinct">Extinct</span>`);
      else if (isThreatened && consLabel) statusTags.push(`<span class="xr-status-chip warn">${esc(consLabel)}</span>`);
      const obsList = entry?.obs || [];

      return (
        `<div class="xr-section">` +
          `<button class="xr-back-btn" id="xr-sp-back" type="button">‹ Back to Field Guide</button>` +
          `<div class="xr-sp-detail">` +
            (heroPhoto
              ? `<div class="xr-detail-hero">` +
                  `<img class="xr-sp-detail-img" id="xr-detail-hero-img" src="${esc(heroPhoto.url)}" alt="${esc(sp.name)}" />` +
                  `<div class="xr-photo-attr${heroPhoto.attribution ? "" : " hidden"}" id="xr-photo-attr">${esc(heroPhoto.attribution)}</div>` +
                `</div>`
              : "") +
            (photos.length > 1
              ? `<div class="xr-gallery-strip">` +
                  photos.map((ph, i) => (
                    `<button class="xr-gallery-thumb${i === pIdx ? " active" : ""}" data-xr-photo="${i}" type="button" aria-label="Photo ${i + 1}">` +
                      `<img src="${esc(ph.url)}" alt="" loading="lazy" />` +
                    `</button>`
                  )).join("") +
                `</div>`
              : "") +
            `<div class="xr-sp-detail-body">` +
              `<div class="xr-detail-tags">` +
                `<span class="xr-source-tag ${match ? "confirmed" : "likely"}">${match ? `${esc(match.reason)} • ${esc(match.label)}` : "iNaturalist • Likely Nearby"}</span>` +
                statusTags.join("") +
              `</div>` +
              `<h3>${esc(sp.name)}</h3>` +
              `<div class="xr-sp-detail-sci">${esc(sp.scientific_name)}</div>` +
              (det?.breadcrumb?.length ? `<div class="xr-taxa-crumb">${det.breadcrumb.map((b) => esc(b)).join(" <span>›</span> ")}</div>` : "") +
              `<div class="xr-stats-grid">` +
                `<div class="xr-stat-card"><span class="xr-stat-k">Group</span><strong>${esc(taxonLabel(sp.iconic_taxon))}</strong></div>` +
                `<div class="xr-stat-card"><span class="xr-stat-k">${esc(d.month_name || "This Month")}</span><strong>${sp.count.toLocaleString()} nearby</strong></div>` +
                (det?.observations_count ? `<div class="xr-stat-card"><span class="xr-stat-k">Global Reports</span><strong>${det.observations_count.toLocaleString()}</strong></div>` : "") +
                (consLabel ? `<div class="xr-stat-card${isThreatened ? " warn" : ""}"><span class="xr-stat-k">Conservation</span><strong>${esc(consLabel)}</strong>${consMeta ? `<small>${esc(consMeta)}</small>` : ""}</div>` : "") +
              `</div>` +
              (entry?.loading ? `<div class="xr-detail-loading"><div class="xr-spinner"></div><span>Loading photos, summary &amp; recent sightings…</span></div>` : "") +
              (det?.summary ? `<p class="xr-detail-summary">${esc(det.summary)}</p>` : "") +
              (obsList.length
                ? `<div class="xr-block">` +
                    `<div class="xr-block-head"><h4>Recent Nearby Sightings</h4></div>` +
                    `<div class="xr-obs-grid">` +
                      obsList.map((o) => (
                        `<a class="xr-obs-card" href="${esc(o.url)}" target="_blank" rel="noopener noreferrer">` +
                          `<div class="xr-obs-thumb">${o.thumb ? `<img src="${esc(o.thumb)}" alt="" loading="lazy" onerror="this.remove()" />` : `<span>No photo</span>`}</div>` +
                          `<div class="xr-obs-meta">` +
                            `<strong>${esc(o.date || "Recent")}</strong>` +
                            `<span>${esc(o.place || (o.user ? `@${o.user}` : "Nearby"))}</span>` +
                          `</div>` +
                        `</a>`
                      )).join("") +
                    `</div>` +
                  `</div>`
                : "") +
              `<div class="xr-detail-actions">` +
                (inatUrl ? `<a class="xr-wiki-btn primary" href="${esc(inatUrl)}" target="_blank" rel="noopener noreferrer">View on iNaturalist ↗</a>` : "") +
                (wikiUrl ? `<a class="xr-wiki-btn" href="${esc(wikiUrl)}" target="_blank" rel="noopener noreferrer">Wikipedia ↗</a>` : "") +
              `</div>` +
            `</div>` +
          `</div>` +
        `</div>`
      );
    }
    const matchedCount = preds.length ? spList.filter((sp) => !!bestSpeciesMatch(sp, preds)).length : 0;
    const totalDoc = Number(d?.species_total || spList.length || 0);
    const { countTxt, gridHtml } = renderSpeciesResultsHtml(d, preds, false);
    const controlsHtml = buildSpeciesControlsHtml(d, preds, matchedCount, false).replace(
      '<div class="xr-sp-count-line" id="xr-sp-count-line"></div>',
      `<div class="xr-sp-count-line" id="xr-sp-count-line">${esc(countTxt)}</div>`
    );
    return (
      `<div class="xr-section">` +
        `<div class="xr-banner likely"><strong>${totalDoc.toLocaleString()}</strong> documented species within 45 km in <strong>${esc(d?.month_name || "this month")}</strong> (iNaturalist).${matchedCount > 0 ? ` <strong>${matchedCount}</strong> match live BirdNET+ detections.` : ""}</div>` +
        controlsHtml +
        `<div id="xr-sp-results">${gridHtml}</div>` +
      `</div>`
    );
  }

  function renderSourcesTab() {
    const rows = [
      {
        n: "BirdNET+ V3.0 + Geomodel V4.0",
        s: xrayState.bnCached
          ? "Cached locally in browser storage (~78 MB). Runs 100% on-device via ONNX Runtime Web."
          : "Opt-in via BirdBox-Live CDN (~78 MB downloaded once when you start listening).",
        tag: xrayState.bnStatus === "listening" ? "Live" : (xrayState.bnCached ? "Cached" : "Opt-In"),
        ok: xrayState.bnCached || xrayState.bnStatus === "listening",
      },
      { n: "iNaturalist Field Guide", s: "Live regional species checklists, multi-photo galleries, taxonomy & nearby sightings.", tag: "Live", ok: true },
      { n: "Open-Meteo Weather", s: "Current temperature, wind speed, cloud cover, and sky conditions at each site.", tag: "Live", ok: true },
      { n: "WhereTheISS Orbital Feed", s: "Live latitude, longitude, altitude, and velocity for Low Earth Orbit streams.", tag: "Live", ok: true },
      { n: "USGS Seismic Feed", s: "Recent earthquakes within 160 km on Volcanoes & Geology cameras.", tag: "Live", ok: true },
      { n: "Local Solar Calculator", s: "On-device day, twilight, and night terminator computed directly in JavaScript.", tag: "Live", ok: true },
    ];
    const showProg = !!xrayState.bnProgress && xrayState.bnStatus === "loading";
    const pct = xrayState.bnProgress?.totalBytes
      ? Math.min(100, Math.round((xrayState.bnProgress.loadedBytes / xrayState.bnProgress.totalBytes) * 100))
      : 0;
    return (
      `<div class="xr-section">` +
        `<div class="xr-block">` +
          `<div class="xr-block-head"><h4>Live Browser Data &amp; AI</h4><button class="xr-link-btn" id="xr-btn-refresh" type="button">↻ Refresh</button></div>` +
          `<div class="xr-tool-list">` +
          rows.map((r) => (
            `<div class="xr-tool-row">` +
              `<div><strong>${esc(r.n)}</strong><small>${esc(r.s)}</small></div>` +
              `<span class="xr-pill-tag ${r.ok ? "ok" : "opt"}">${esc(r.tag)}</span>` +
            `</div>`
          )).join("") +
          `</div>` +
          (window.BirdNetWeb
            ? `<div class="xr-bn-cache-actions">` +
                (xrayState.bnCached
                  ? `<button class="xr-more-btn" id="xr-bn-clear" type="button">Clear BirdNET+ Model Cache (~78 MB)</button>`
                  : `<button class="xr-bn-run-btn" id="xr-bn-preload" type="button" ${xrayState.bnStatus === "loading" ? "disabled" : ""}>${xrayState.bnStatus === "loading" ? "Downloading…" : "Pre-Download BirdNET+ V3.0 (~78 MB)"}</button>`) +
                `<div class="xr-bn-progress${showProg ? "" : " hidden"}" id="xr-bn-progress-wrap">` +
                  `<div class="xr-meter-track"><i id="xr-bn-progress-bar" style="width:${pct}%"></i></div>` +
                  `<small id="xr-bn-progress-txt">${showProg ? `Downloading ${esc(xrayState.bnProgress.file)}… ${fmtMb(xrayState.bnProgress.loadedBytes)} / ${fmtMb(xrayState.bnProgress.totalBytes)}` : ""}</small>` +
                `</div>` +
              `</div>`
            : "") +
        `</div>` +
        `<div class="xr-hint">This public GitHub Pages edition runs 100% client-side with zero backend server. BirdNET+ ONNX models stream directly from BirdBox-Live on demand and stay cached in your browser.</div>` +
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
    xrayState.jumpTargets = [];
    const preds = collectActivePredictions();
    panel.classList.remove("hidden");
    document.body.classList.add("xray-open");

    const bodyHtml = xrayState.tab === "guide"
      ? renderGuideTab(d, preds)
      : xrayState.tab === "sources"
        ? renderSourcesTab()
        : renderSceneTab(d, stream, preds);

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
    panel.querySelector("#xr-bn-toggle")?.addEventListener("click", toggleBirdnetListening);
    panel.querySelector("#xr-bn-preload")?.addEventListener("click", preloadBirdnetModels);
    panel.querySelector("#xr-bn-clear")?.addEventListener("click", clearBirdnetCache);
    panel.querySelectorAll("[data-xr-bn-src]").forEach((b) => {
      b.onclick = () => {
        xrayState.bnSource = b.dataset.xrBnSrc;
        xrayState.bnError = "";
        if (window.BirdNetWeb?.isListening()) {
          window.BirdNetWeb.stopListening();
          xrayState.bnStatus = "idle";
        }
        render();
      };
    });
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
        xrayState.guideMatchedOnly = false;
        xrayState.guideLimit = 48;
        xrayState.sceneLimit = 8;
        render();
      };
    });
    panel.querySelectorAll("[data-xr-matched]").forEach((b) => {
      b.onclick = () => {
        xrayState.guideMatchedOnly = !xrayState.guideMatchedOnly;
        if (xrayState.guideMatchedOnly) xrayState.guideTaxon = "ALL";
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
    bindJumpEvents(panel);
    bindGuideGridEvents(panel);
    if (xrayState.tab === "guide" && xrayState.selectedSpecies !== null && xrayState.data?.species?.[xrayState.selectedSpecies]) {
      const selSp = xrayState.data.species[xrayState.selectedSpecies];
      bindDetailEvents(panel, selSp, xrayState.taxonDetailCache.get(Number(selSp.taxon_id || 0)));
    }
    panel.querySelector("#xr-btn-disable-beta")?.addEventListener("click", () => {
      xrayState.hooks?.disableBeta?.();
    });
  }

  function open(opts = {}) {
    if (!isEnabled()) return false;
    xrayState.open = true;
    if (opts.tab) xrayState.tab = opts.tab;
    render();
    if (!xrayState.bnCacheChecked) refreshBirdnetCacheStatus();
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
    if (stream && window.BirdNetWeb) {
      const geo = stream.geo || {};
      window.BirdNetWeb.setLocation(geo.lat, geo.lon, { skipGeo: !!geo.orbit || stream.group === "Zoos & Sanctuaries" });
    }
    if (!isEnabled() || !xrayState.open || !stream) return;
    if (xrayState.streamId !== stream.id) {
      loadSceneData(false);
    }
  }

  function syncPrefs() {
    if (!isEnabled()) {
      if (window.BirdNetWeb?.isListening()) {
        window.BirdNetWeb.stopListening();
        xrayState.bnStatus = "idle";
      }
      if (xrayState.open) xrayState.open = false;
    }
    syncSettingsBirdnetChip();
    render();
  }

  function init(hooks) {
    xrayState.hooks = hooks;
    document.getElementById("btn-xray")?.addEventListener("click", toggle);
    refreshBirdnetCacheStatus();
    render();
  }

  function stopHlsAudio() {
    if (window.BirdNetWeb?.isListening() && window.BirdNetWeb.getSourceKind?.() === "hls") {
      window.BirdNetWeb.stopListening();
      xrayState.bnStatus = "idle";
      xrayState.bnProgress = null;
      syncSettingsBirdnetChip();
      if (xrayState.open) render();
    }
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
    stopHlsAudio,
  };
})();
