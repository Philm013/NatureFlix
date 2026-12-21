(() => {
  "use strict";

  const STORAGE = {
    FAVS: "natflix_favs_v1",
    LAST: "natflix_last_v1",
    RECENT: "natflix_recent_v1",
    MOSAIC: "natflix_mosaic_v1",
    PREFS: "natflix_prefs_v1",
    CUSTOM_DRIFTS: "natflix_custom_drifts_v1",
    LOCAL_LIB: "natflix_local_lib_v1",
    STREAM_FLAGS: "natflix_stream_flags_v1",
    MUTED: "natflix_muted_v1",
    VOL: "natflix_vol_v1",
  };

  const REALM_COLORS = {
    "Wildlife & Safaris": "#f59e0b",
    "Ocean & Aquariums": "#06b6d4",
    "Volcanoes & Geology": "#f97316",
    "Space & Earth": "#38bdf8",
    "Astronomy & Auroras": "#a78bfa",
    "Birds & Raptors": "#34d399",
    "Zoos & Sanctuaries": "#4ade80",
    "St. Augustine Live Cams": "#2dd4bf",
    "St. Augustine Skycams": "#60a5fa",
    "Severe Weather": "#f43f5e",
    "Science & Engineering": "#818cf8",
    "News": "#94a3b8",
  };

  const DEFAULT_PREFS = {
    fit: "contain",
    tone: "natural",
    ambilight: true,
    dwellSec: 180,
    soundscape: "off",
    soundscapeVol: 0.25,
    mosaicLayout: "grid",
    defaultLaunch: "home", // home | last | mosaic | drift
    homeDensity: "comfortable", // comfortable | compact
    heroAutoRotate: true,
    showCardBadges: true,
    homeShowHero: true,
    homeShowRealms: true,
    homeShowContinue: true,
    homeShowSaved: true,
    homeShowTop10: true,
    homeShowExpeditions: true,
    homeShowSunlit: true,
    homeShowNight: true,
    hudTimeoutSec: 7,
    driftSkipOffline: true,
    driftSkipNight: false,
    skipFlaggedInDrift: true,
    peekOnSkip: true,
    uiModeOverride: "auto", // auto | tv | standard
    xrayBetaEnabled: false,
    xrayAutoLoad: true,
  };

  const state = {
    streams: [],
    baseStreams: [],
    byId: new Map(),
    tours: [],
    baseTours: [],
    hiddenStreams: [],
    hiddenTours: [],
    libStats: { addedStreams: 0, editedStreams: 0, hiddenStreams: 0, editedTours: 0, hiddenTours: 0, customDrifts: 0 },
    localLib: { addedStreams: [], streamEdits: {}, hiddenStreamIds: [], tourEdits: {}, hiddenTourIds: [] },
    groups: [],
    capabilities: { ytdlp: false, deno: false },
    hasBackend: false,

    favorites: new Set(loadJSON(STORAGE.FAVS, [])),
    recents: [],
    prefs: { ...DEFAULT_PREFS, ...loadJSON(STORAGE.PREFS, {}) },
    userMuted: !!loadJSON(STORAGE.MUTED, false),
    userVol: (() => {
      const v = loadJSON(STORAGE.VOL, 1);
      return typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
    })(),
    mosaicIds: loadJSON(STORAGE.MOSAIC, []),
    mosaicName: "",
    mosaicDraft: { ids: [], layout: "grid", name: "", pickingSlot: -1, filterGroup: "ALL", search: "", directTileIdx: -1 },
    activeSettingsTab: "display",
    mosaicFocusAudio: 0,
    mosaicNextSlot: 0,
    mosaicPlayers: [],
    mosaicSelectedIdx: -1,
    mosaicSelectTimer: null,

    mode: "window", // window | mosaic | drift
    current: null,
    tuneSeq: 0,
    activeSlot: "a",
    slots: {
      a: { el: null, hls: null, streamId: null },
      b: { el: null, hls: null, streamId: null },
    },

    // Single-deck YouTube IFrame API controller state
    ytPlayer: null,
    ytReady: false,
    ytVideoId: null,
    ytPaused: false,
    ytMuted: false,
    ytSeq: 0,
    ytAutoplayBlocked: false,
    ytAutoplayTimer: null,
    docPipWin: null,
    embedLayerEl: null,

    // Drift Expedition state
    driftTour: null,
    driftQueue: [],
    driftOriginalQueue: [],
    driftShuffled: false,
    driftIdx: 0,
    driftElapsed: 0,
    driftConsecutiveErrors: 0,
    driftHeld: false,
    driftQueueQuery: "",
    driftQueueEditing: false,
    driftQueueOpen: false,
    driftPreloadedId: null,
    driftPreloadingId: null,
    customDrifts: [],
    sleepEndsAt: 0,
    sleepMinutes: 0,
    offlineIds: new Map(),
    flaggedStreams: {},
    flagTargetId: null,

    // Home Media Hub state
    heroPicks: [],
    heroIdx: 0,
    heroTick: 0,
    heroPaused: false,
    homeTab: "featured", // featured | continue | saved | day | night | <group>
    homeGridView: false,
    homeSearch: "",

    // Atlas UI filters
    atlasOpen: false,
    tvFocusEl: null,
    lastPopoverTrigger: null,
    lastAtlasTrigger: null,
    lastHomeTrigger: null,
    rowFocusMemory: new Map(),
    homeRowsCache: null,
    lastKeyTs: 0,
    remoteFastTimer: null,
    atlasTab: "portals",
    selectedGroup: "ALL",
    solarFilter: "all",
    only24x7: false,
    search: "",
    mapRegion: "globe",
    mapSelection: { clusterKey: null, streamId: null, addMenuOpen: false },
    atlasOpenedFromHome: true,
    watchOrigin: null,

    onHome: true,
    hudTimer: null,
    peekTimer: null,
    zen: false,
    touchX: 0,
    touchY: 0,
    lastTouchTs: 0,
    wasSwipe: false,
  };

  const $ = (id) => document.getElementById(id);
  const soundscapes = new window.SoundscapeEngine.SoundscapeEngine();
  state.prefs.soundscape = "off";

  function loadJSON(k, fallback) {
    try {
      const raw = localStorage.getItem(k);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }
  function saveJSON(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
  }

  function esc(str) {
    return String(str || "").replace(/[&<>"']/g, (c) => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
    ));
  }

  function realmColor(group) {
    return REALM_COLORS[group] || "#38bdf8";
  }

  function setRealmAccent(group) {
    document.documentElement.style.setProperty("--realm", realmColor(group));
  }

  function baseShareUrl() {
    try {
      return new URL("./", location.href).toString();
    } catch {
      return `${location.origin}${location.pathname}`;
    }
  }

  function buildShareUrl(params) {
    const u = new URL(baseShareUrl());
    Object.entries(params || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v) !== "") {
        u.searchParams.set(k, String(v));
      }
    });
    return u.toString();
  }

  function copyTextFallback(text) {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;";
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  async function shareLink(url, title, text) {
    if (!url) return;
    const preferNativeShare = typeof navigator.share === "function" &&
      (window.matchMedia?.("(pointer: coarse)").matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent));
    if (preferNativeShare) {
      try {
        await navigator.share({ title: title || "NatureFlix", text: text || "", url });
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
    }
    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function" && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(url);
        copied = true;
      } catch {}
    }
    if (!copied) copied = copyTextFallback(url);
    showToast(copied ? "Share link copied to clipboard" : url, copied ? 2400 : 4800);
  }

  function shareStream(stream, asMapPin = false) {
    if (!stream) return;
    const url = asMapPin
      ? buildShareUrl({ map: stream.id })
      : buildShareUrl({ stream: stream.id });
    shareLink(url, `${stream.name} — NatureFlix`, stream.location || stream.group || "Watch live on NatureFlix");
  }

  function shareTour(tour, stopStream = null) {
    if (!tour) return;
    const params = { drift: tour.id };
    if (stopStream && stopStream.id) params.stop = stopStream.id;
    const url = buildShareUrl(params);
    const label = stopStream ? `${tour.name} (starting at ${stopStream.name})` : tour.name;
    shareLink(url, `${tour.name} — NatureFlix Drift`, `Watch ${label} live on NatureFlix`);
  }

  function shareCurrentDrift() {
    if (state.mode !== "drift" || !state.driftQueue.length) {
      if (state.current) shareStream(state.current);
      return;
    }
    const cur = state.driftQueue[state.driftIdx] || state.current;
    if (state.driftTour && state.driftTour.id && state.byId && state.tours.some((t) => t.id === state.driftTour.id)) {
      shareTour(state.driftTour, cur);
      return;
    }
    const ids = state.driftQueue.slice(0, 24).map((s) => s.id).join(",");
    const name = state.driftTour?.name || "Custom Drift";
    const url = buildShareUrl({ cams: ids, name, stop: cur?.id || "" });
    shareLink(url, `${name} — NatureFlix`, `Watch ${name} live on NatureFlix`);
  }

  function shareCurrentMosaic() {
    const ids = (state.mosaicIds || []).slice(0, 4).filter((id) => state.byId.has(id));
    if (!ids.length) return;
    const params = {
      mosaic: ids.join(","),
      layout: state.prefs.mosaicLayout || "grid",
    };
    if (state.mosaicName) params.name = state.mosaicName;
    const url = buildShareUrl(params);
    shareLink(url, `${state.mosaicName || "4-Cam Mosaic"} — NatureFlix`, "Watch this 4-camera live wall on NatureFlix");
  }

  function applyInitialDeepLink() {
    const rawSearch = location.search || (location.hash.includes("?") ? location.hash.slice(location.hash.indexOf("?")) : "");
    if (!rawSearch) return false;
    const qs = new URLSearchParams(rawSearch);

    const streamId = qs.get("stream") || qs.get("cam") || qs.get("s");
    if (streamId && state.byId.has(streamId)) {
      tuneStream(state.byId.get(streamId));
      return true;
    }

    const driftId = qs.get("drift") || qs.get("tour");
    if (driftId) {
      const tour = state.tours.find((t) => t.id === driftId);
      if (tour) {
        const stopId = qs.get("stop") || "";
        startExpedition(tour, stopId ? { startStreamId: stopId } : {});
        return true;
      }
    }

    const camsRaw = qs.get("cams");
    if (camsRaw) {
      const queue = camsRaw.split(",").map((id) => state.byId.get(id.trim())).filter(Boolean);
      if (queue.length) {
        const label = qs.get("name") || "Shared Drift";
        const stopId = qs.get("stop") || "";
        const stopIdx = stopId ? Math.max(0, queue.findIndex((s) => s.id === stopId)) : 0;
        startCustomDrift(queue, label, null, { startIdx: stopIdx });
        return true;
      }
    }

    const mosaicRaw = qs.get("mosaic");
    if (mosaicRaw) {
      const ids = mosaicRaw.split(",").map((id) => id.trim()).filter((id) => state.byId.has(id)).slice(0, 4);
      if (ids.length) {
        while (ids.length < 4) ids.push(ids[0]);
        state.mosaicIds = ids;
        const lay = qs.get("layout");
        if (lay === "grid" || lay === "focus") state.prefs.mosaicLayout = lay;
        state.mosaicName = qs.get("name") || "Shared Mosaic";
        saveJSON(STORAGE.MOSAIC, state.mosaicIds);
        setMode("mosaic");
        return true;
      }
    }

    const mapId = qs.get("map");
    if (mapId && state.byId.has(mapId)) {
      const s = state.byId.get(mapId);
      let cKey = null;
      try {
        const cls = window.ObservatoryMap.clusterStreams(state.streams);
        const hit = cls.find((c) => (c.streams || []).some((x) => x.id === s.id));
        if (hit) cKey = hit.key;
      } catch {}
      state.mapSelection = { clusterKey: cKey, streamId: s.id, addMenuOpen: false };
      openAtlas("map", { preserveSelection: true });
      return true;
    }

    return false;
  }

  function showToast(msg, ms = 2000) {
    const el = $("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.add("hidden"), ms);
  }

  function activeVideoEl() {
    return state.slots[state.activeSlot].el;
  }


  function standbySlotKey() {
    return state.activeSlot === "a" ? "b" : "a";
  }

  function isVideoInPip(el) {
    if (!el) return false;
    return document.pictureInPictureElement === el ||
      el.webkitPresentationMode === "picture-in-picture";
  }

  function getPipSlotKey() {
    if (isVideoInPip(state.slots.a?.el)) return "a";
    if (isVideoInPip(state.slots.b?.el)) return "b";
    return null;
  }

  function syncDocPipMeta() {
    const pw = state.docPipWin;
    if (!pw || pw.closed) return;
    const t = pw.document.getElementById("nf-pip-title");
    if (t) t.textContent = state.current?.name || "NatureFlix";
    const pb = pw.document.getElementById("nf-pip-play");
    if (pb) pb.textContent = isCurrentPaused() ? "▶" : "❚❚";
    const mb = pw.document.getElementById("nf-pip-mute");
    if (mb) mb.textContent = (isYtActive() ? (state.ytMuted || state.userMuted) : state.userMuted) ? "🔇" : "🔊";
  }

  function embedLayerEl() {
    return state.embedLayerEl || $("embed-layer");
  }

  async function openDocumentPipForEmbed() {
    if (state.docPipWin && !state.docPipWin.closed) {
      state.docPipWin.close();
      return true;
    }
    if (!window.documentPictureInPicture || typeof window.documentPictureInPicture.requestWindow !== "function") {
      return false;
    }
    const embedLayer = embedLayerEl();
    const videoFrame = $("video-frame");
    if (!embedLayer || embedLayer.classList.contains("hidden") || !videoFrame) return false;
    state.embedLayerEl = embedLayer;

    const pipWin = await window.documentPictureInPicture.requestWindow({ width: 480, height: 304 });
    state.docPipWin = pipWin;
    const pd = pipWin.document;
    pd.title = state.current?.name ? `${state.current.name} — NatureFlix` : "NatureFlix PiP";
    const st = pd.createElement("style");
    st.textContent = `
      html,body{margin:0;width:100%;height:100%;background:#000;color:#f8fafc;overflow:hidden;font-family:system-ui,-apple-system,sans-serif;display:flex;flex-direction:column}
      .embed-layer{position:relative;flex:1;min-height:0;width:100%;background:#000}
      .embed-layer iframe,.embed-layer .yt-player-host{position:absolute;inset:0;width:100%;height:100%;border:0}
      .embed-shield{position:absolute;inset:0;z-index:2;background:transparent}
      .nf-pip-bar{display:flex;align-items:center;gap:6px;padding:5px 8px;background:#0b111c;border-top:1px solid rgba(255,255,255,.12);flex-shrink:0}
      .nf-pip-title{flex:1;min-width:0;font-size:11.5px;font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#e2e8f0}
      .nf-pip-btn{border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.08);color:#f8fafc;border-radius:5px;padding:3px 7px;font-size:11px;cursor:pointer;line-height:1.2}
      .nf-pip-btn:hover{background:rgba(52,211,153,.24);border-color:rgba(52,211,153,.55)}
    `;
    pd.head.appendChild(st);
    const bar = pd.createElement("div");
    bar.className = "nf-pip-bar";
    bar.innerHTML =
      `<span class="nf-pip-title" id="nf-pip-title">${esc(state.current?.name || "NatureFlix")}</span>` +
      `<button class="nf-pip-btn" id="nf-pip-prev" type="button" title="Previous">⏮</button>` +
      `<button class="nf-pip-btn" id="nf-pip-play" type="button" title="Play/Pause">❚❚</button>` +
      `<button class="nf-pip-btn" id="nf-pip-mute" type="button" title="Mute/Unmute">🔊</button>` +
      `<button class="nf-pip-btn" id="nf-pip-next" type="button" title="Next">⏭</button>`;
    pd.body.appendChild(embedLayer);
    pd.body.appendChild(bar);
    pd.getElementById("nf-pip-prev").onclick = () => stepStream(-1, { quiet: true });
    pd.getElementById("nf-pip-next").onclick = () => stepStream(1, { quiet: true });
    pd.getElementById("nf-pip-play").onclick = () => $("btn-play")?.click();
    pd.getElementById("nf-pip-mute").onclick = () => $("btn-mute")?.click();
    syncDocPipMeta();

    const holder = document.createElement("div");
    holder.className = "pip-placeholder";
    holder.id = "pip-placeholder";
    holder.style.cssText = "position:absolute;inset:0;display:grid;place-items:center;background:#07090f;color:#94a3b8;font-size:13px;z-index:3;";
    holder.textContent = "Playing in floating Picture-in-Picture window";
    videoFrame.appendChild(holder);

    pipWin.addEventListener("pagehide", () => {
      document.getElementById("pip-placeholder")?.remove();
      if (embedLayer && videoFrame && !videoFrame.contains(embedLayer)) {
        videoFrame.appendChild(embedLayer);
      }
      state.docPipWin = null;
      updatePlayUI();
      updateAudioUI();
    });
    return true;
  }

  function exitPipIfActive(reasonToast = "") {
    if (state.docPipWin && !state.docPipWin.closed) {
      return false; // Document PiP keeps switching YouTube/HLS seamlessly!
    }
    try {
      if (document.pictureInPictureElement && typeof document.exitPictureInPicture === "function") {
        document.exitPictureInPicture().catch(() => {});
        if (reasonToast) showToast(reasonToast, 3200);
        return true;
      }
      const pipKey = getPipSlotKey();
      const el = pipKey ? state.slots[pipKey]?.el : null;
      if (el && typeof el.webkitSetPresentationMode === "function" && el.webkitPresentationMode === "picture-in-picture") {
        el.webkitSetPresentationMode("inline");
        if (reasonToast) showToast(reasonToast, 3200);
        return true;
      }
    } catch {}
    return false;
  }

  // Initialize recents, custom drifts & local library after `state` exists (avoids TDZ when checking state.tours)
  state.recents = normalizeRecents(loadJSON(STORAGE.RECENT, []));
  state.customDrifts = Array.isArray(loadJSON(STORAGE.CUSTOM_DRIFTS, [])) ? loadJSON(STORAGE.CUSTOM_DRIFTS, []) : [];
  state.localLib = window.LocalLibraryUI
    ? window.LocalLibraryUI._helpers.normalizeLocalLib(loadJSON(STORAGE.LOCAL_LIB, null))
    : state.localLib;
  const rawFlags = loadJSON(STORAGE.STREAM_FLAGS, {});
  state.flaggedStreams = (rawFlags && typeof rawFlags === "object" && !Array.isArray(rawFlags)) ? rawFlags : {};

  function getFlagBadgeLabel(flag) {
    if (!flag) return "";
    return flag.reason === "highlight" ? "REEL" : flag.reason === "placeholder" ? "OFFLINE" : "BROKEN";
  }

  function syncFlagButton() {
    const curFlag = state.current ? state.flaggedStreams[state.current.id] : null;
    const btn = $("btn-flag-stream");
    if (btn) {
      btn.classList.toggle("is-flagged", !!curFlag);
      btn.title = curFlag
        ? `Flagged (${getFlagBadgeLabel(curFlag)}) — click to edit/clear (G)`
        : "Flag Stream (Highlight Reel / Offline / Broken) (G)";
    }
    const db = $("btn-drawer-flag-cam");
    if (db) db.textContent = curFlag ? `Flagged: ${getFlagBadgeLabel(curFlag)}` : "Flag Reel / Offline";
  }

  function openFlagModal(streamId) {
    const s = streamId ? state.byId.get(streamId) : state.current;
    if (!s) return;
    state.flagTargetId = s.id;
    const cur = state.flaggedStreams[s.id] || null;
    if ($("flag-modal-sub")) $("flag-modal-sub").textContent = s.name;
    if ($("flag-note-input")) $("flag-note-input").value = cur?.note || "";
    if ($("chk-flag-hide")) $("chk-flag-hide").checked = false;
    document.querySelectorAll("#flag-modal [data-flag-reason]").forEach((b) => {
      b.classList.toggle("is-active", !!(cur && cur.reason === b.dataset.flagReason));
    });
    if ($("btn-flag-clear")) $("btn-flag-clear").classList.toggle("hidden", !cur);
    closePopovers();
    $("flag-modal")?.classList.remove("hidden");
    $("pop-backdrop")?.classList.remove("hidden");
  }

  function saveStreamFlag(id, reason, note = "", alsoHide = false) {
    const s = state.byId.get(id);
    if (!id) return;
    state.flaggedStreams[id] = {
      reason: ["highlight", "placeholder", "broken"].includes(reason) ? reason : "placeholder",
      note: String(note || "").trim().slice(0, 120),
      ts: Date.now(),
      name: s?.name || id,
    };
    saveJSON(STORAGE.STREAM_FLAGS, state.flaggedStreams);
    if (alsoHide && s) {
      if (s._isCustom) {
        state.localLib.addedStreams = state.localLib.addedStreams.filter((x) => x.id !== id);
      } else if (!state.localLib.hiddenStreamIds.includes(id)) {
        state.localLib.hiddenStreamIds.push(id);
      }
      saveLocalLibAndRebuild();
    } else {
      syncFlagButton();
      renderPortalsGrid();
      if (state.driftQueueOpen) renderDriftQueueList();
    }
    showToast(`Flagged "${s?.name || id}" as ${getFlagBadgeLabel(state.flaggedStreams[id])}`, 2400);
  }

  function clearStreamFlag(id) {
    if (!state.flaggedStreams[id]) return;
    delete state.flaggedStreams[id];
    saveJSON(STORAGE.STREAM_FLAGS, state.flaggedStreams);
    syncFlagButton();
    renderPortalsGrid();
    if (state.driftQueueOpen) renderDriftQueueList();
    showToast("Flag cleared — back in rotation", 2000);
  }

  function getAllFlaggedList() {
    return Object.entries(state.flaggedStreams)
      .map(([id, f]) => ({ id, ...f }))
      .sort((a, b) => (b.ts || 0) - (a.ts || 0));
  }

  function syncRailWrap(wrap) {
    if (!wrap) return;
    const scroller = wrap.querySelector(".media-rail, .welcome-realms, .biome-ribbon, .solar-filters");
    if (!scroller) return;
    const maxScroll = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
    const noOverflow = maxScroll <= 4;
    const atStart = noOverflow || scroller.scrollLeft <= 2;
    const atEnd = noOverflow || scroller.scrollLeft >= maxScroll - 2;
    wrap.classList.toggle("no-overflow", noOverflow);
    wrap.classList.toggle("is-at-start", atStart);
    wrap.classList.toggle("is-at-end", atEnd);
    if (wrap.classList.contains("filter-rail-wrap")) {
      wrap.classList.toggle("has-left-fade", !noOverflow && !atStart);
      wrap.classList.toggle("has-right-fade", !noOverflow && !atEnd);
    }
  }

  function syncAllRailButtons() {
    document.querySelectorAll(".rail-wrap, .filter-rail-wrap").forEach(syncRailWrap);
  }

  function applyLocalCatalog(opts = {}) {
    if (!window.LocalLibraryUI) return;
    const merged = window.LocalLibraryUI._helpers.mergeCatalog({
      baseStreams: state.baseStreams,
      baseTours: state.baseTours,
      localLib: state.localLib,
      customDrifts: state.customDrifts,
    });
    state.streams = merged.streams;
    state.byId = merged.byId;
    state.tours = merged.tours;
    state.groups = merged.groups;
    state.hiddenStreams = merged.hiddenStreams;
    state.hiddenTours = merged.hiddenTours;
    state.libStats = merged.stats;
    if ($("dock-count")) $("dock-count").textContent = String(state.streams.length);
    if ($("atlas-sub")) $("atlas-sub").textContent = `${state.streams.length} live windows across Earth & Orbit`;
    if ($("welcome-stats")) $("welcome-stats").textContent = `${state.streams.length} LIVE`;
    if (opts.skipRender) return;
    initDefaultMosaicIds();
    rebuildHeroPicks();
    if (state.onHome) renderHomeHero(0);
    renderWelcomeRealms();
    renderHomeShelves();
    renderBiomeRibbon();
    renderPortalsGrid();
    renderExpeditions();
    if (state.atlasOpen && state.atlasTab === "map") renderWorldMap();
    if (state.current) {
      const updated = state.byId.get(state.current.id);
      if (updated) {
        state.current = updated;
        updatePlacard(updated);
      } else if (!state.onHome && state.streams.length) {
        tuneStream(state.streams[0]);
      }
    }
    updateSettingsStats();
  }

  function saveLocalLibAndRebuild() {
    saveJSON(STORAGE.LOCAL_LIB, state.localLib);
    applyLocalCatalog();
  }

  // ---------------------------------------------------------------------------
  // Catalog Bootstrap (Static ./cams.json for GitHub Pages)
  // ---------------------------------------------------------------------------
  async function loadCatalog() {
    state.hasBackend = false;
    state.capabilities = { ytdlp: false };
    try {
      const resp = await fetch("./cams.json", { cache: "no-store" });
      if (!resp.ok) throw new Error("Catalog HTTP " + resp.status);
      const data = await resp.json();
      state.baseStreams = data.streams || [];
      state.baseTours = data.tours || [];
    } catch (err) {
      showToast("Could not load cams.json — check your connection");
      console.error("[natflix] Failed loading ./cams.json:", err);
      return;
    }

    applyLocalCatalog({ skipRender: true });
    state.recents = normalizeRecents(state.recents);
    saveJSON(STORAGE.RECENT, state.recents);

    const lastId = loadJSON(STORAGE.LAST, null);
    if (lastId && state.byId.has(lastId)) {
      $("btn-enter-label").textContent = "Resume Live";
    }

    initDefaultMosaicIds();
    rebuildHeroPicks();
    renderHomeHero(0);
    renderWelcomeRealms();
    renderHomeShelves();
    renderBiomeRibbon();
    renderExpeditions();
    renderSoundscapeControls();
    applyVisualPrefs();
    updateNavHighlight();

    if (applyInitialDeepLink()) {
      return;
    }

    if (state.onHome && !state.atlasOpen && state.prefs.defaultLaunch !== "home") {
      const dl = state.prefs.defaultLaunch;
      if (dl === "last") {
        const t = (lastId && state.byId.get(lastId)) || pickCuratedFeatured()[0] || state.streams[0];
        if (t) { tuneStream(t); return; }
      } else if (dl === "mosaic") {
        setMode("mosaic");
        return;
      } else if (dl === "drift") {
        setMode("drift");
        return;
      }
    }

    if (typeof window.__natflixAutoFocusHome === "function") {
      window.__natflixAutoFocusHome();
    }
  }

  // ---------------------------------------------------------------------------
  // Curated Picks, Media Player Home Screen Hero & Streaming Shelves
  // ---------------------------------------------------------------------------
  function pickCuratedFeatured(limit = 5) {
    const preferredIds = [
      "space.sen.iss4k",
      "wild.africam.tembe",
      "volc.usgs.kilauea_v1",
      "ocean.coral_city",
      "wild.namibia.desert",
      "astro.subaru_maunakea",
      "sta.yt.lighthouse",
    ];
    const picked = [];
    for (const id of preferredIds) {
      const s = state.byId.get(id);
      if (s && picked.length < limit) picked.push(s);
    }
    for (const s of state.streams) {
      if (picked.length >= limit) break;
      if (!picked.includes(s) && s.cadence === "24/7") picked.push(s);
    }
    return picked;
  }

  function initDefaultMosaicIds() {
    const valid = (state.mosaicIds || []).filter((id) => state.byId.has(id));
    if (valid.length >= 4) {
      state.mosaicIds = valid.slice(0, 4);
      return;
    }
    state.mosaicIds = pickCuratedFeatured(4).map((s) => s.id);
    saveJSON(STORAGE.MOSAIC, state.mosaicIds);
  }

  function resolveDriftTourId(entry) {
    const tours = (state && Array.isArray(state.tours)) ? state.tours : [];
    if (entry.tourId && entry.tourId !== "custom") {
      if (!tours.length || tours.some((t) => t.id === entry.tourId)) {
        return entry.tourId;
      }
    }
    const rawName = String(entry.name || "").trim().toLowerCase();
    if (rawName && tours.length) {
      const hit = tours.find((t) => String(t.name || "").trim().toLowerCase() === rawName);
      if (hit) return hit.id;
    }
    return null;
  }

  function canonicalRecentKey(entry) {
    if (!entry || !entry.type) return "";
    if (entry.type === "stream") {
      return `stream:${entry.id}`;
    }
    if (entry.type === "mosaic") {
      const ids = [...new Set((entry.streamIds || []).filter(Boolean).slice(0, 4))].sort();
      return ids.length ? `mosaic:${ids.join("|")}` : String(entry.id || "");
    }
    if (entry.type === "drift") {
      const tid = resolveDriftTourId(entry);
      if (tid) return `drift:${tid}`;
      const ids = [...new Set((entry.streamIds || []).filter(Boolean))].sort();
      if (ids.length) return `drift:cams:${ids.join("|")}`;
      const slug = String(entry.name || "drift").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_");
      return `drift:name:${slug}`;
    }
    return String(entry.id || "");
  }

  function normalizeRecents(raw) {
    if (!Array.isArray(raw)) return [];
    const parsed = [];
    for (const item of raw) {
      if (typeof item === "string" && item) {
        parsed.push({ type: "stream", id: item, ts: 0 });
      } else if (item && typeof item === "object" && item.id && item.type) {
        parsed.push({ ...item, ts: Number(item.ts) || 0 });
      }
    }
    // Sort newest-first so deduping always retains the latest saved stop & timestamp
    parsed.sort((a, b) => (b.ts || 0) - (a.ts || 0));

    const seenKeys = new Set();
    const seenDriftNames = new Set();
    const out = [];
    for (const item of parsed) {
      const key = canonicalRecentKey(item);
      if (!key || seenKeys.has(key)) continue;
      if (item.type === "drift") {
        const dName = String(item.name || "").trim().toLowerCase();
        if (dName && seenDriftNames.has(dName)) continue;
        if (dName) seenDriftNames.add(dName);
        const tid = resolveDriftTourId(item);
        const normalized = {
          ...item,
          id: key,
          tourId: tid || null,
          currentStreamId: item.currentStreamId || null,
          stopIdx: typeof item.stopIdx === "number" ? item.stopIdx : 0,
        };
        seenKeys.add(key);
        out.push(normalized);
      } else {
        seenKeys.add(key);
        out.push(item.type === "mosaic" ? { ...item, id: key } : item);
      }
      if (out.length >= 14) break;
    }
    return out;
  }

  function recordRecentEntry(entry) {
    if (!entry || !entry.id || !entry.type) return;
    const stamped = { ...entry, ts: Date.now() };
    state.recents = normalizeRecents([stamped, ...state.recents]);
    saveJSON(STORAGE.RECENT, state.recents);
  }

  function recordRecent(id) {
    if (!id) return;
    recordRecentEntry({ type: "stream", id });
  }

  function recordDriftProgress() {
    if (!state.driftQueue.length) return;
    const tourId = state.driftTour?.id && state.driftTour.id !== "custom" ? state.driftTour.id : null;
    const label = state.driftTour?.name || "Drift Expedition";
    const cur = state.driftQueue[state.driftIdx];
    const ids = state.driftQueue.map((s) => s.id);
    const id = tourId ? `drift:${tourId}` : `drift:cams:${[...new Set(ids)].sort().join("|")}`;
    recordRecentEntry({
      type: "drift",
      id,
      tourId,
      name: label,
      streamIds: ids,
      currentStreamId: cur ? cur.id : null,
      stopIdx: state.driftIdx,
    });
  }

  function getValidRecents() {
    const out = [];
    const seen = new Set();
    for (const entry of state.recents) {
      const ck = canonicalRecentKey(entry);
      if (seen.has(ck)) continue;
      if (entry.type === "stream") {
        if (state.byId.has(entry.id)) {
          seen.add(ck);
          out.push(entry);
        }
      } else if (entry.type === "drift") {
        const tid = resolveDriftTourId(entry);
        const tour = tid ? state.tours.find((t) => t.id === tid) : null;
        const ids = tour?.stream_ids?.length ? tour.stream_ids : (entry.streamIds || []);
        const valid = ids.filter((id) => state.byId.has(id));
        if (valid.length) {
          seen.add(ck);
          out.push({ ...entry, id: ck, tourId: tid || null, name: tour?.name || entry.name || "Drift Expedition", streamIds: valid });
        }
      } else if (entry.type === "mosaic") {
        const valid = (entry.streamIds || []).filter((id) => state.byId.has(id));
        if (valid.length) {
          seen.add(ck);
          out.push({ ...itemSafeMosaic(entry, valid, ck) });
        }
      }
    }
    return out;
  }

  function itemSafeMosaic(entry, valid, ck) {
    return { ...entry, id: ck, streamIds: valid.slice(0, 4) };
  }

  function rebuildHeroPicks() {
    const active = state.current || state.byId.get(loadJSON(STORAGE.LAST, null));
    const curated = pickCuratedFeatured(8);
    const list = [];
    if (active) list.push(active);
    for (const s of curated) {
      if (list.length >= 7) break;
      if (!list.some((x) => x.id === s.id)) list.push(s);
    }
    state.heroPicks = list;
    if (state.heroIdx >= list.length) state.heroIdx = 0;
  }

  const heroResolvedSrc = new Map();

  function getYouTubeIdForThumb(s) {
    if (s?.video_id && /^[a-zA-Z0-9_-]{11}$/.test(s.video_id)) return s.video_id;
    const m = String(s?.logo || "").match(/i\.ytimg\.com\/vi(?:_webp)?\/([a-zA-Z0-9_-]{11})\//i);
    return m ? m[1] : "";
  }

  function getHeroImgCandidates(s) {
    const out = [];
    const push = (u) => { if (u && !out.includes(u)) out.push(u); };
    const vid = getYouTubeIdForThumb(s);
    const cached = vid ? heroResolvedSrc.get(vid) : "";
    if (cached) push(cached);
    const isDefaultYt = /i\.ytimg\.com\/vi(?:_webp)?\/[a-zA-Z0-9_-]{11}\/(?:maxresdefault|sddefault|hqdefault|mqdefault|default|hq720)(?:_live)?\.jpg/i.test(s?.logo || "");
    if (s?.logo && !isDefaultYt) push(s.logo);
    if (vid) {
      push(`https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`);
      push(`https://i.ytimg.com/vi/${vid}/sddefault.jpg`);
      if (s?.logo && isDefaultYt) push(s.logo);
      push(`https://i.ytimg.com/vi/${vid}/hqdefault.jpg`);
    } else if (s?.logo) {
      push(s.logo);
    }
    return out;
  }

  function bindHeroImgFallbacks(rail, picks) {
    rail.querySelectorAll(".hero-bg[data-hero-slide]").forEach((img) => {
      const idx = Number(img.dataset.heroSlide);
      const s = picks[idx];
      if (!s) return;
      const vid = getYouTubeIdForThumb(s);
      const cands = getHeroImgCandidates(s);
      if (!cands.length) { img.remove(); return; }
      let ci = Math.max(0, cands.indexOf(img.getAttribute("src") || cands[0]));

      const advance = () => {
        ci += 1;
        if (ci < cands.length) {
          img.classList.remove("loaded", "is-yt-43");
          img.src = cands[ci];
        } else {
          img.remove();
        }
      };

      const onLoad = () => {
        const curSrc = img.currentSrc || img.getAttribute("src") || "";
        const isYtThumb = /i\.ytimg\.com\/vi/i.test(curSrc);
        if (isYtThumb && img.naturalWidth > 0 && img.naturalWidth <= 200 && ci + 1 < cands.length) {
          advance();
          return;
        }
        if (vid && curSrc) heroResolvedSrc.set(vid, curSrc);
        const isYt43 = /i\.ytimg\.com\/vi(?:_webp)?\/[^/]+\/(?:sd|hq)default(?:_live)?\.jpg/i.test(curSrc) &&
          img.naturalHeight > 0 && (img.naturalWidth / img.naturalHeight) < 1.5;
        img.classList.toggle("is-yt-43", isYt43);
        img.classList.add("loaded");
      };

      img.addEventListener("load", onLoad);
      img.addEventListener("error", advance);
      if (img.complete) {
        if (img.naturalWidth > 0) onLoad();
        else advance();
      }
    });
  }

  function renderHomeHero(initialIdx = 0) {
    if (!state.heroPicks.length) rebuildHeroPicks();
    const picks = state.heroPicks;
    if (!picks.length) return;
    state.heroIdx = ((initialIdx % picks.length) + picks.length) % picks.length;
    const now = new Date();
    const rail = $("home-hero-rail");
    const dots = $("hero-dots");

    rail.innerHTML = picks.map((s, idx) => {
      const col = realmColor(s.group);
      const tel = window.ObservatoryMap.getStreamTelemetry(s, now);
      const icon = tel.icon === "moon" ? "☽" : tel.icon === "orbit" ? "◎" : tel.icon === "twilight" ? "◐" : "☀";
      const isResume = !!(state.current && s.id === state.current.id);
      const isFav = state.favorites.has(s.id);
      const ed = s.editorial || {};
      const subTxt = ed.commentary || s.description || `${s.location || s.group} live stream`;
      const heroSrc = getHeroImgCandidates(s)[0] || "";
      return (
        `<article class="hero-slide ${idx === state.heroIdx ? "is-active" : ""}" data-slide-idx="${idx}" style="--slide-col:${col}">` +
          (heroSrc ? `<img class="hero-bg" data-hero-slide="${idx}" src="${esc(heroSrc)}" alt="" loading="${idx === 0 ? "eager" : "lazy"}" fetchpriority="${idx === 0 ? "high" : "auto"}" decoding="${idx === 0 ? "auto" : "async"}" />` : "") +
          `<div class="hero-scrim" aria-hidden="true"></div>` +
          `<div class="hero-content">` +
            `<div class="hero-kicker">` +
              `<span class="nf-live-pill"><i class="pulse-dot"></i>${isResume ? "RESUME" : "LIVE"}</span>` +
              `<span class="hero-cat">${esc(s.group)}</span>` +
              `<span class="hero-meta-sep">•</span>` +
              `<span class="hero-tel">${icon} ${esc(tel.localTime)}</span>` +
              (s.cadence === "24/7" ? `<span class="hero-hd-tag">24/7</span>` : "") +
            `</div>` +
            `<h2 class="hero-title">${esc(s.name)}</h2>` +
            `<p class="hero-desc">${esc(ed.title ? `${ed.title} — ${subTxt}` : subTxt)}</p>` +
            `<div class="hero-actions">` +
              `<button class="cta-nf-play" data-hero-play="${esc(s.id)}">` +
                `<svg class="ic" viewBox="0 0 24 24" fill="currentColor"><polygon points="6,4 20,12 6,20"/></svg>` +
                `<span>${isResume ? "Resume" : "Play"}</span>` +
              `</button>` +
              `<button class="cta-nf-list ${isFav ? "fav-on" : ""}" data-hero-fav="${esc(s.id)}">` +
                `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2">${isFav ? '<polyline points="20 6 9 17 4 12"/>' : '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>'}</svg>` +
                `<span>${isFav ? "In My List" : "My List"}</span>` +
              `</button>` +
              `<button class="cta-nf-icon hide-mob-inline" data-hero-mosaic="${esc(s.id)}" title="${esc(mosaicSlotTooltip())}" aria-label="${esc(mosaicSlotTooltip())}">` +
                `<svg class="ic mosaic-slot-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="transform:rotate(${mosaicSlotAngle()}deg)"><rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="8" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/><path d="M17 13v8M13 17h8"/></svg>` +
              `</button>` +
              `<button class="cta-nf-icon" data-hero-share="${esc(s.id)}" title="Share Stream Link" aria-label="Share Stream">` +
                `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>` +
              `</button>` +
            `</div>` +
          `</div>` +
        `</article>`
      );
    }).join("");

    bindHeroImgFallbacks(rail, picks);

    dots.innerHTML = picks.map((_, i) => (
      `<button class="hero-dot ${i === state.heroIdx ? "active" : ""}" data-hero-dot="${i}" aria-label="Spotlight ${i + 1}"><i></i></button>`
    )).join("");

    if (state.heroIdx > 0 && rail.clientWidth) {
      rail.scrollTo({ left: state.heroIdx * rail.clientWidth, behavior: "auto" });
    }
  }

  function syncHeroActiveState(idx) {
    state.heroIdx = idx;
    $("home-hero-rail")?.querySelectorAll(".hero-slide").forEach((s, i) => {
      s.classList.toggle("is-active", i === idx);
    });
    $("hero-dots")?.querySelectorAll(".hero-dot").forEach((d, i) => {
      const was = d.classList.contains("active");
      d.classList.toggle("active", i === idx);
      if (i === idx && !was) {
        const bar = d.querySelector("i");
        if (bar) {
          bar.style.animation = "none";
          void bar.offsetWidth;
          bar.style.animation = "";
        }
      }
    });
    state.homeRowsCache = null;
  }

  function scrollHeroTo(idx, smooth = true) {
    const rail = $("home-hero-rail");
    const total = state.heroPicks.length;
    if (!rail || !total) return;
    const target = ((idx % total) + total) % total;
    state.heroTick = 0;
    rail.scrollTo({ left: target * rail.clientWidth, behavior: smooth ? "smooth" : "auto" });
    syncHeroActiveState(target);
  }

  function renderWelcomeRealms() {
    const el = $("welcome-realms");
    if (!el) return;
    const pills = [
      { id: "featured", label: "Featured", col: "#38bdf8" },
    ];
    if (getValidRecents().length) {
      pills.push({ id: "continue", label: "Keep Watching", col: "#60a5fa" });
    }
    if (state.favorites.size > 0) {
      pills.push({ id: "saved", label: "Saved", col: "#fbbf24" });
    }
    pills.push({ id: "day", label: "☀ Sunlit", col: "#f59e0b" });
    pills.push({ id: "night", label: "☽ Night", col: "#a78bfa" });
    for (const g of state.groups) {
      pills.push({ id: g.name, label: g.name, col: realmColor(g.name) });
    }
    el.innerHTML = pills.map((p) => (
      `<button class="realm-pill ${state.homeTab === p.id ? "active" : ""}" data-home-tab="${esc(p.id)}" style="--pill-col:${p.col}">` +
        `<i></i><span>${esc(p.label)}</span>` +
      `</button>`
    )).join("");
  }

  function formatViewerCount(n) {
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0) return "";
    if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, "")}M`;
    if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K`;
    return Math.round(n).toLocaleString();
  }

  function getFeaturedMixList() {
    const buckets = new Map();
    for (const g of state.groups) buckets.set(g.name, []);
    for (const s of state.streams) {
      if (s.cadence === "24/7" && buckets.has(s.group)) buckets.get(s.group).push(s);
    }
    const mix = [];
    let added = true;
    while (added && mix.length < 24) {
      added = false;
      for (const arr of buckets.values()) {
        if (arr.length && mix.length < 24) {
          mix.push(arr.shift());
          added = true;
        }
      }
    }
    return mix.length ? mix : state.streams.slice(0, 24);
  }

  function getTop10Streams() {
    const withViewers = state.streams
      .filter((s) => typeof s.live_viewers === "number" && Number.isFinite(s.live_viewers) && s.live_viewers >= 0)
      .sort((a, b) => {
        if (b.live_viewers !== a.live_viewers) return b.live_viewers - a.live_viewers;
        return (b.cadence === "24/7" ? 1 : 0) - (a.cadence === "24/7" ? 1 : 0);
      });
    const out = withViewers.slice(0, 10);
    const rankedCount = out.length;
    if (out.length < 10) {
      const seen = new Set(out.map((s) => s.id));
      for (const cand of getFeaturedMixList()) {
        if (out.length >= 10) break;
        if (!seen.has(cand.id)) {
          out.push(cand);
          seen.add(cand.id);
        }
      }
    }
    return { items: out, rankedCount };
  }

  function buildMediaCardHtml(s, now, opts = {}) {
    const col = realmColor(s.group);
    const isFav = state.favorites.has(s.id);
    const isLive = state.current && state.current.id === s.id;
    const tel = window.ObservatoryMap.getStreamTelemetry(s, now);
    const icon = tel.icon === "moon" ? "☽" : tel.icon === "orbit" ? "◎" : tel.icon === "twilight" ? "◐" : "☀";
    const loadMode = opts.eager ? "eager" : "lazy";
    const media = s.logo
      ? `<img src="${esc(s.logo)}" alt="" loading="${loadMode}" decoding="async" onload="this.classList.add('loaded')" onerror="this.style.display='none';this.nextElementSibling.classList.remove('hidden')" />` +
        `<div class="portal-fallback-art hidden">${esc(s.group)}</div>`
      : `<div class="portal-fallback-art">${esc(s.group)}</div>`;
    const recentAttr = opts.recentKey ? ` data-recent-key="${esc(opts.recentKey)}"` : "";

    const locBase = s.location || s.group;
    const hasViewers = typeof s.live_viewers === "number" && Number.isFinite(s.live_viewers) && s.live_viewers >= 0;
    const viewersLbl = hasViewers ? `${formatViewerCount(s.live_viewers)} watching` : "";
    const locHtml = opts.ranked && hasViewers
      ? `<span class="viewer-inline"><i></i>${esc(viewersLbl)}</span> • ${esc(locBase)}`
      : (hasViewers && s.live_viewers > 0
        ? `${esc(locBase)} • ${esc(viewersLbl)}`
        : esc(locBase));
    const cardHtml = (
      `<article class="media-card ${isLive ? "is-live" : ""} ${opts.ranked ? "is-ranked" : ""}" data-id="${esc(s.id)}"${recentAttr} style="--card-col:${col}" tabindex="0">` +
        `<div class="media-thumb">` +
          media +
          `<div class="portal-scrim"></div>` +
          `<div class="portal-top">` +
            `<span class="p-badge"><i class="card-live-dot"></i>${icon} ${esc(tel.localTime)}</span>` +
            `<button class="p-mini-btn ${isFav ? "fav-on" : ""}" data-fav="${esc(s.id)}" title="${isFav ? "Remove from My List" : "Add to My List"}">${isFav ? "✓" : "+"}</button>` +
          `</div>` +
          `<div class="card-hover-play" aria-hidden="true">` +
            `<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="7,4 20,12 7,20"/></svg>` +
          `</div>` +
          (opts.progress ? `<div class="card-progress"><i></i></div>` : "") +
        `</div>` +
        `<div class="media-body">` +
          `<div class="media-name">${esc(s.name)}</div>` +
          `<div class="media-loc">${locHtml}</div>` +
        `</div>` +
      `</article>`
    );

    if (opts.rank) {
      return (
        `<div class="top10-item">` +
          `<span class="top10-num" aria-hidden="true">${opts.rank}</span>` +
          cardHtml +
        `</div>`
      );
    }
    return cardHtml;
  }

  function buildRecentCardHtml(entry, now) {
    if (entry.type === "stream") {
      const s = state.byId.get(entry.id);
      return s ? buildMediaCardHtml(s, now, { progress: true, recentKey: entry.id, eager: true }) : "";
    }
    const cams = (entry.streamIds || []).map((id) => state.byId.get(id)).filter(Boolean);
    if (!cams.length) return "";
    const isDrift = entry.type === "drift";
    const tiles = (isDrift ? cams.slice(0, 3) : cams.slice(0, 4)).map((cam) => (
      `<div class="rc-tile" style="--exp-col:${realmColor(cam.group)}">` +
        (cam.logo ? `<img src="${esc(cam.logo)}" alt="" loading="eager" decoding="async" onload="this.classList.add('loaded')" onerror="this.remove()" />` : `<span>${esc(cam.group)}</span>`) +
      `</div>`
    )).join("");
    let resumeIdx = 0;
    if (isDrift) {
      if (entry.currentStreamId) {
        const found = cams.findIndex((c) => c.id === entry.currentStreamId);
        if (found >= 0) resumeIdx = found;
        else if (typeof entry.stopIdx === "number") resumeIdx = Math.max(0, Math.min(cams.length - 1, entry.stopIdx));
      } else if (typeof entry.stopIdx === "number") {
        resumeIdx = Math.max(0, Math.min(cams.length - 1, entry.stopIdx));
      }
    }
    const resumeCam = cams[resumeIdx] || cams[0];
    const progressPct = isDrift && cams.length > 1 ? Math.round(((resumeIdx + 1) / cams.length) * 100) : 100;
    const badge = isDrift ? `DRIFT • ${cams.length} stops` : `MOSAIC • ${entry.layout === "focus" ? "1+3" : "2×2"}`;
    const isActive = isDrift
      ? (state.mode === "drift" && state.driftTour && (state.driftTour.id === entry.tourId || state.driftTour.name === entry.name))
      : (state.mode === "mosaic" && state.mosaicIds.slice(0, 4).join("|") === cams.slice(0, 4).map((c) => c.id).join("|"));
    const accent = isDrift ? "#a78bfa" : "#38bdf8";
    const subtitle = isDrift
      ? `Stop ${resumeIdx + 1}/${cams.length} • ${resumeCam.name}`
      : cams.slice(0, 2).map((c) => c.name).join(" · ");
    return (
      `<article class="media-card is-collection ${isDrift ? "is-drift" : "is-mosaic"} ${isActive ? "is-live" : ""}" data-recent-key="${esc(entry.id)}" style="--card-col:${accent}" tabindex="0">` +
        `<div class="media-thumb">` +
          `<div class="rc-collage ${isDrift ? "cols-3" : "cols-2x2"}">${tiles}</div>` +
          `<div class="portal-scrim"></div>` +
          `<div class="portal-top">` +
            `<span class="p-badge badge-mode ${isDrift ? "drift" : "mosaic"}">${esc(badge)}</span>` +
          `</div>` +
          `<div class="card-hover-play" aria-hidden="true">` +
            `<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="7,4 20,12 7,20"/></svg>` +
          `</div>` +
          `<div class="card-progress"><i style="width:${progressPct}%"></i></div>` +
        `</div>` +
        `<div class="media-body">` +
          `<div class="media-name">${esc(entry.name || (isDrift ? "Drift Expedition" : "4-Cam Mosaic"))}</div>` +
          `<div class="media-loc">${esc(subtitle)}</div>` +
        `</div>` +
      `</article>`
    );
  }

  function sortForDrift(streams) {
    return [...(streams || [])].sort(
      (a, b) => (b.cadence === "24/7" ? 1 : 0) - (a.cadence === "24/7" ? 1 : 0)
    );
  }

  function startDriftFromQueue(queue, label, tourId, opts = {}) {
    const base = (queue || []).filter(Boolean);
    const clean = opts.preserveOrder ? base : sortForDrift(base);
    if (!clean.length) {
      showToast("No live streams available to drift");
      return false;
    }
    const id = tourId || `custom:${label}`;
    startCustomDrift(clean, label, { id, name: label }, opts);
    showToast(`Drifting ${label} (${clean.length} cam${clean.length === 1 ? "" : "s"})`, 2600);
    return true;
  }

  function getShelfDriftPayload(driftKey) {
    const now = new Date();
    if (!driftKey) return null;
    if (driftKey === "saved") {
      const items = state.streams.filter((s) => state.favorites.has(s.id));
      return { queue: items, label: "My List Drift", tourId: "home:saved" };
    }
    if (driftKey === "continue") {
      const items = getValidRecents().filter((r) => r.type === "stream").map((r) => state.byId.get(r.id)).filter(Boolean);
      return { queue: items, label: "Recently Watched Drift", tourId: "home:continue" };
    }
    if (driftKey === "top10") {
      const { items } = getTop10Streams();
      return { queue: items, label: "Top 10 Featured Drift", tourId: "home:top10", preserveOrder: true };
    }
    if (driftKey === "day") {
      const items = state.streams.filter((s) => {
        const tel = window.ObservatoryMap.getStreamTelemetry(s, now);
        return tel.phase === "day" || tel.phase === "golden";
      });
      return { queue: items, label: "Sunlit Drift", tourId: "home:day" };
    }
    if (driftKey === "night") {
      const items = state.streams.filter((s) => {
        const tel = window.ObservatoryMap.getStreamTelemetry(s, now);
        return tel.phase === "night" || tel.phase === "twilight";
      });
      return { queue: items, label: "After Dark Drift", tourId: "home:night" };
    }
    const grpItems = state.streams.filter((s) => s.group === driftKey);
    if (grpItems.length) {
      return { queue: grpItems, label: `${driftKey} Drift`, tourId: `realm:${driftKey}` };
    }
    return null;
  }

  function getHomeGridDriftPayload() {
    const q = state.homeSearch.trim();
    if (q) {
      const slug = q.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 40) || "query";
      return { queue: getHomeChannelList(), label: `"${q}" Drift`, tourId: `search:${slug}` };
    }
    const tab = state.homeTab;
    const fromKey = getShelfDriftPayload(tab);
    if (fromKey) return fromKey;
    return { queue: getHomeChannelList(), label: `${homeTabTitle()} Drift`, tourId: `home:${tab}` };
  }

  function describeAtlasDrift() {
    const parts = [];
    if (state.solarFilter === "day") parts.push("Sunlit");
    else if (state.solarFilter === "night") parts.push("Night");
    else if (state.solarFilter === "fav") parts.push("Saved");
    else if (state.solarFilter === "flagged") parts.push("Flagged");
    if (state.only24x7) parts.push("24/7");
    const grp = state.selectedGroup !== "ALL" ? state.selectedGroup : "";
    const q = state.search.trim();
    let base = grp || (q ? `"${q}"` : "All Realms");
    if (grp && q) base = `${grp} (${q})`;
    const nameCore = parts.length ? `${parts.join(" • ")} ${base}` : base;
    const label = `${nameCore} Drift`;
    const isPlainGroup = grp && !parts.length && !q;
    const slug = nameCore.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 48) || "all";
    const tourId = isPlainGroup ? `realm:${grp}` : `atlas:${slug}`;
    return { label, tourId };
  }

  function buildShelfHtml({ title, subtitle = "", items, now, seeAllTab, driftKey = "", driftCount = 0, isRanked = false, isContinue = false, rowId = "", eager = false, customCardsHtml = "" }) {
    if (!customCardsHtml && !items.length) return "";
    const cardsHtml = customCardsHtml || items.slice(0, isRanked ? 10 : 20)
      .map((s, idx) => buildMediaCardHtml(s, now, { rank: isRanked ? idx + 1 : 0, ranked: isRanked, progress: isContinue, eager }))
      .join("");
    const seeAllBtn = seeAllTab
      ? `<button class="shelf-see-all" data-see-all-tab="${esc(seeAllTab)}">Explore All ›</button>`
      : "";
    const subHtml = subtitle ? `<span class="shelf-subtitle">${esc(subtitle)}</span>` : "";
    const count = driftCount || items.length;
    const driftBtn = driftKey && count > 0
      ? `<button class="shelf-drift-btn" data-shelf-drift="${esc(driftKey)}" type="button" title="Start a drift with all ${count} cameras in ${esc(title)}" aria-label="Drift all ${count} ${esc(title)} cameras">▶ Drift ${count}</button>`
      : "";
    return (
      `<section class="media-shelf ${isRanked ? "shelf-top10" : ""}">` +
        `<div class="shelf-head">` +
          `<div class="shelf-title-wrap">` +
            `<h2 class="shelf-title">${esc(title)}</h2>` +
            subHtml +
            seeAllBtn +
          `</div>` +
          (driftBtn ? `<div class="shelf-actions">${driftBtn}</div>` : "") +
        `</div>` +
        `<div class="rail-wrap">` +
          `<button class="rail-paddle prev" data-rail-scroll="-1" type="button" tabindex="-1" aria-label="Scroll left"><span class="rail-paddle-cap"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg></span></button>` +
          `<div class="media-rail ${isRanked ? "rail-top10" : ""}" ${rowId ? `id="${esc(rowId)}"` : ""}>${cardsHtml}</div>` +
          `<button class="rail-paddle next" data-rail-scroll="1" type="button" tabindex="-1" aria-label="Scroll right"><span class="rail-paddle-cap"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></span></button>` +
        `</div>` +
      `</section>`
    );
  }

  function getHomeChannelList() {
    const q = state.homeSearch.trim().toLowerCase();
    const now = new Date();
    if (q) {
      return state.streams.filter((s) => {
        const hay = `${s.name} ${s.group} ${s.location} ${s.category} ${s.description}`.toLowerCase();
        return hay.includes(q);
      });
    }
    const tab = state.homeTab;
    if (tab === "continue") {
      return getValidRecents().filter((r) => r.type === "stream").map((r) => state.byId.get(r.id)).filter(Boolean);
    }
    if (tab === "saved") {
      return state.streams.filter((s) => state.favorites.has(s.id));
    }
    if (tab === "day" || tab === "night") {
      return state.streams.filter((s) => {
        const tel = window.ObservatoryMap.getStreamTelemetry(s, now);
        return tab === "day"
          ? (tel.phase === "day" || tel.phase === "golden")
          : (tel.phase === "night" || tel.phase === "twilight");
      });
    }
    if (tab === "featured") {
      return getFeaturedMixList();
    }
    return state.streams
      .filter((s) => s.group === tab)
      .sort((a, b) => (b.cadence === "24/7" ? 1 : 0) - (a.cadence === "24/7" ? 1 : 0));
  }

  function homeTabTitle() {
    const map = {
      featured: "Live Windows",
      continue: "Keep Watching",
      saved: "Saved Channels",
      day: "Sunlit Right Now",
      night: "Night & Stargazing",
    };
    return map[state.homeTab] || state.homeTab;
  }

  function renderHomeShelves() {
    const container = $("home-shelves");
    if (!container) return;
    const now = new Date();
    const list = getHomeChannelList();
    const searching = state.homeSearch.trim() !== "";

    if (searching || state.homeGridView || state.homeTab !== "featured") {
      const isContinueView = !searching && state.homeTab === "continue";
      const validRecents = isContinueView ? getValidRecents() : [];
      const count = isContinueView ? validRecents.length : list.length;
      const heading = searching ? `Results (${count})` : `${homeTabTitle()} (${count})`;
      const gridHtml = isContinueView
        ? validRecents.map((entry) => buildRecentCardHtml(entry, now)).join("")
        : list.map((s) => buildMediaCardHtml(s, now)).join("");
      const gridDrift = getHomeGridDriftPayload();
      const gridDriftCount = gridDrift?.queue?.length || 0;
      const gridDriftBtn = gridDriftCount > 0
        ? `<button class="shelf-drift-btn is-prominent" data-home-grid-drift="1" type="button" title="Start a drift with all ${gridDriftCount} cameras in this view">▶ Drift ${gridDriftCount}</button>`
        : "";
      container.innerHTML = (
        `<section class="media-shelf is-grid-view">` +
          `<div class="shelf-head">` +
            `<div class="shelf-title-wrap"><h2 class="shelf-title">${esc(heading)}</h2></div>` +
            `<div class="shelf-actions">${gridDriftBtn}<button class="shelf-back-btn" data-home-clear="1">← Back to Browse</button></div>` +
          `</div>` +
          (count
            ? `<div class="home-filtered-grid">${gridHtml}</div>`
            : `<div style="padding:36px 4px;color:var(--text-dim)">No live streams match that filter.</div>`) +
        `</section>`
      );
      state.homeRowsCache = null;
      return;
    }

    const sections = [];

    // 1. Keep Watching (recent streams, drifts, and mosaic walls)
    const recentEntries = state.prefs.homeShowContinue ? getValidRecents() : [];
    if (recentEntries.length) {
      const recentHtml = recentEntries.slice(0, 20).map((e) => buildRecentCardHtml(e, now)).join("");
      const recentStreamCount = recentEntries.filter((r) => r.type === "stream" && state.byId.has(r.id)).length;
      sections.push(buildShelfHtml({
        title: "Keep Watching",
        items: [],
        customCardsHtml: recentHtml,
        now,
        seeAllTab: "continue",
        driftKey: recentStreamCount > 0 ? "continue" : "",
        driftCount: recentStreamCount,
        isContinue: true,
        rowId: "row-continue",
      }));
    }

    // 2. My List (favorites)
    const favItems = state.prefs.homeShowSaved ? state.streams.filter((s) => state.favorites.has(s.id)) : [];
    if (favItems.length) {
      sections.push(buildShelfHtml({
        title: "My List",
        items: favItems,
        now,
        seeAllTab: "saved",
        driftKey: "saved",
        rowId: "row-saved",
        eager: true,
      }));
    }

    // 3. Top 10 Live Right Now (ranked by live YouTube viewers when available)
    const top10Info = state.prefs.homeShowTop10 ? getTop10Streams() : { items: [], rankedCount: 0 };
    if (top10Info.items.length) {
      sections.push(buildShelfHtml({
        title: "Top 10 Featured Windows",
        subtitle: top10Info.rankedCount > 0 ? "by live viewers" : "",
        items: top10Info.items,
        now,
        driftKey: "top10",
        isRanked: true,
        rowId: "row-top10",
        eager: true,
      }));
    }

    // 4. Auto-Pilot Expeditions
    if (state.prefs.homeShowExpeditions && state.tours.length) {
      const expCards = state.tours.map((t) => {
        const sampleCams = (t.stream_ids || []).map((id) => state.byId.get(id)).filter(Boolean).slice(0, 3);
        const tilesHtml = sampleCams.map((cam) => (
          `<div class="exp-tile" style="--exp-col:${realmColor(cam.group)}">` +
            `<span class="exp-tile-label">${esc(cam.name)}</span>` +
            (cam.logo ? `<img src="${esc(cam.logo)}" alt="" loading="eager" decoding="async" onload="this.classList.add('loaded')" onerror="this.remove()" />` : "") +
          `</div>`
        )).join("");
        return (
          `<article class="exp-rail-card">` +
            `<div class="exp-collage">${tilesHtml}</div>` +
            `<div class="exp-rail-body">` +
              `<div class="exp-rail-meta">` +
                `<h4>${esc(t.name)}</h4>` +
                `<span>${(t.stream_ids || []).length} live cams • auto-pilot tour</span>` +
              `</div>` +
              `<div class="exp-rail-btns">` +
                `<button class="cta-nf-play sm" data-exp-drift="${esc(t.id)}">▶ Drift</button>` +
                `<button class="cta-nf-list sm" data-exp-mosaic="${esc(t.id)}" title="Open in 2×2 Wall">⊞</button>` +
                `<button class="cta-nf-list sm" data-share-tour="${esc(t.id)}" title="Share Drift Link" aria-label="Share Drift">↗</button>` +
              `</div>` +
            `</div>` +
          `</article>`
        );
      }).join("");
      sections.push(
        `<section class="media-shelf">` +
          `<div class="shelf-head">` +
            `<div class="shelf-title-wrap"><h2 class="shelf-title">Curated Expeditions</h2></div>` +
          `</div>` +
          `<div class="rail-wrap">` +
            `<button class="rail-paddle prev" data-rail-scroll="-1" type="button" tabindex="-1" aria-label="Scroll left"><span class="rail-paddle-cap"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg></span></button>` +
            `<div class="media-rail rail-exp" id="home-exp-rail">${expCards}</div>` +
            `<button class="rail-paddle next" data-rail-scroll="1" type="button" tabindex="-1" aria-label="Scroll right"><span class="rail-paddle-cap"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg></span></button>` +
          `</div>` +
        `</section>`
      );
    }

    // 5. Sunlit & Nighttime Live Rows
    const sunlit = [];
    const afterDark = [];
    for (const s of state.streams) {
      if (s.cadence !== "24/7") continue;
      const tel = window.ObservatoryMap.getStreamTelemetry(s, now);
      if (tel.phase === "day" || tel.phase === "golden") sunlit.push(s);
      else afterDark.push(s);
    }
    if (state.prefs.homeShowSunlit && sunlit.length) {
      sections.push(buildShelfHtml({
        title: "Sunlit Around the World",
        items: sunlit,
        now,
        seeAllTab: "day",
        driftKey: "day",
        driftCount: getShelfDriftPayload("day")?.queue?.length || sunlit.length,
      }));
    }
    if (state.prefs.homeShowNight && afterDark.length) {
      sections.push(buildShelfHtml({
        title: "After Dark & Stargazing",
        items: afterDark,
        now,
        seeAllTab: "night",
        driftKey: "night",
        driftCount: getShelfDriftPayload("night")?.queue?.length || afterDark.length,
      }));
    }

    // 6. Every Category Group as its own Netflix swipeable row
    for (const g of state.groups) {
      const grpItems = state.streams
        .filter((s) => s.group === g.name)
        .sort((a, b) => (b.cadence === "24/7" ? 1 : 0) - (a.cadence === "24/7" ? 1 : 0));
      if (!grpItems.length) continue;
      sections.push(buildShelfHtml({
        title: g.name,
        items: grpItems,
        now,
        seeAllTab: g.name,
        driftKey: g.name,
      }));
    }

    container.innerHTML = sections.join("");
    state.homeRowsCache = null;
    requestAnimationFrame(syncAllRailButtons);
  }

  function updateNavHighlight() {
    document.body.classList.toggle("on-home", !!state.onHome);
    const homeBtn = $("btn-home");
    if (homeBtn) homeBtn.classList.toggle("active", !!state.onHome);
    document.querySelectorAll(".mode-btn").forEach((b) => {
      b.classList.toggle("active", !state.onHome && b.dataset.mode === state.mode);
    });
    if ($("btn-enter-label")) {
      $("btn-enter-label").textContent = state.current ? "Resume Live" : "Watch Live";
    }
  }

  function closePlacardDrawer() {
    $("placard-drawer")?.classList.add("hidden");
    $("btn-toggle-info")?.classList.remove("is-open");
    $("btn-toggle-info")?.setAttribute("aria-expanded", "false");
  }

  function closeDocPipIfOpen() {
    if (!state.docPipWin || state.docPipWin.closed) return;
    const layer = embedLayerEl();
    const vf = $("video-frame");
    document.getElementById("pip-placeholder")?.remove();
    if (layer && vf && !vf.contains(layer)) vf.appendChild(layer);
    try { state.docPipWin.close(); } catch {}
    state.docPipWin = null;
  }

  function exitDriftToWindow(opts = {}) {
    const wasDrift = state.mode === "drift" || !!state.driftTour || state.driftQueue.length > 0;
    if (wasDrift && opts.saveProgress !== false && state.driftQueue.length) {
      recordDriftProgress();
    }
    stopDrift();
    if (state.mode === "drift") state.mode = "window";
    if (opts.updateNav !== false) updateNavHighlight();
    return wasDrift;
  }

  function pausePlaybackForBrowse() {
    state.tuneSeq++;
    clearTimeout(state.ytAutoplayTimer);
    state.ytSeq++;
    if (state.driftQueueOpen) closeDriftQueue();
    if (state.mode === "drift" || state.driftTour || state.driftQueue.length) {
      exitDriftToWindow({ updateNav: false });
    }
    closePlacardDrawer();
    hideMosaicReadyPrompt();
    if (window.XRayUI?.isOpen?.()) window.XRayUI.close();
    window.XRayUI?.stopHlsAudio?.();
    closeDocPipIfOpen();
    clearTimeout(state.hudTimer);
    clearTimeout(state.peekTimer);
    document.body.classList.remove("hud-hidden", "placard-peek");
    if (state.mode === "mosaic") {
      stopMosaicWall();
      $("mosaic-stage").classList.add("hidden");
      document.body.classList.remove("mode-mosaic");
      state.mode = "window";
    } else {
      const vid = activeVideoEl();
      if (vid && !vid.paused) vid.pause();
      if (state.ytPlayer && state.ytReady) {
        try { state.ytPlayer.pauseVideo(); } catch {}
        state.ytPaused = true;
      }
    }
    hideLoader();
    $("stage-error").classList.add("hidden");
    $("unmute-pill").classList.add("hidden");
    if (state.zen) toggleZen(false);
  }

  function captureWatchOrigin(source, extra = {}) {
    if (source === "map") {
      state.watchOrigin = {
        screen: "map",
        fromHome: !!state.atlasOpenedFromHome,
        mapRegion: state.mapRegion,
        mapSelection: { ...state.mapSelection, addMenuOpen: false },
        selectedGroup: state.selectedGroup,
        solarFilter: state.solarFilter,
        only24x7: state.only24x7,
        search: state.search,
      };
    } else if (source === "portals") {
      state.watchOrigin = {
        screen: "portals",
        fromHome: !!state.atlasOpenedFromHome,
        scrollTop: $("view-portals") ? $("view-portals").scrollTop : 0,
        streamId: extra.streamId || null,
        selectedGroup: state.selectedGroup,
        solarFilter: state.solarFilter,
        only24x7: state.only24x7,
        search: state.search,
      };
    } else if (source === "expeditions") {
      state.watchOrigin = {
        screen: "expeditions",
        fromHome: !!state.atlasOpenedFromHome,
        scrollTop: $("view-expeditions") ? $("view-expeditions").scrollTop : 0,
        tourId: extra.tourId || null,
      };
    } else {
      state.watchOrigin = {
        screen: "home",
        scrollTop: $("welcome-portal") ? $("welcome-portal").scrollTop : 0,
        homeTab: state.homeTab,
        homeGridView: state.homeGridView,
        homeSearch: state.homeSearch,
      };
    }
  }

  function returnFromWatch() {
    const origin = state.watchOrigin;
    state.watchOrigin = null;
    if (!origin || origin.screen === "home") {
      openHome({ restoreScrollTop: origin ? origin.scrollTop : 0 });
      focusHomeLaunchOrHero();
      return;
    }
    pausePlaybackForBrowse();
    state.onHome = !!origin.fromHome;
    updateNavHighlight();
    if (state.onHome) {
      $("welcome-portal").classList.remove("hidden");
    }
    if (origin.screen === "map") {
      state.mapRegion = origin.mapRegion || "globe";
      state.selectedGroup = origin.selectedGroup || "ALL";
      state.solarFilter = origin.solarFilter || "all";
      state.only24x7 = !!origin.only24x7;
      state.search = origin.search || "";
      $("atlas-search-input").value = state.search;
      $("atlas-search-clear").classList.toggle("hidden", !state.search);
      state.mapSelection = { ...(origin.mapSelection || { clusterKey: null, streamId: null }), addMenuOpen: false };
      openAtlas("map", { preserveOrigin: true, preserveSelection: true, skipDefaultFocus: true });
      if (isRemoteMode()) {
        requestAnimationFrame(() => {
          const target = document.querySelector("#view-map #mip-watch")
            || document.querySelector("#view-map [data-mip-pick]")
            || (state.mapSelection.clusterKey && document.querySelector(`#view-map .map-pin[data-cluster="${CSS.escape(state.mapSelection.clusterKey)}"]`))
            || document.querySelector(".atlas-tab.active");
          if (target) setTvFocus(target, { scroll: false });
        });
      }
      return;
    }
    if (origin.screen === "portals") {
      state.selectedGroup = origin.selectedGroup || "ALL";
      state.solarFilter = origin.solarFilter || "all";
      state.only24x7 = !!origin.only24x7;
      state.search = origin.search || "";
      $("atlas-search-input").value = state.search;
      $("atlas-search-clear").classList.toggle("hidden", !state.search);
      openAtlas("portals", { preserveOrigin: true, skipDefaultFocus: true });
      requestAnimationFrame(() => {
        const vp = $("view-portals");
        if (vp && typeof origin.scrollTop === "number") vp.scrollTop = origin.scrollTop;
        if (isRemoteMode()) {
          const card = origin.streamId && document.querySelector(`#portal-grid .portal-card[data-id="${CSS.escape(origin.streamId)}"]`);
          const target = card || document.querySelector("#portal-grid .portal-card") || document.querySelector(".atlas-tab.active");
          if (target) setTvFocus(target, { scroll: true });
        }
      });
      return;
    }
    if (origin.screen === "expeditions") {
      openAtlas("expeditions", { preserveOrigin: true, skipDefaultFocus: true });
      requestAnimationFrame(() => {
        const ve = $("view-expeditions");
        if (ve && typeof origin.scrollTop === "number") ve.scrollTop = origin.scrollTop;
        if (isRemoteMode()) {
          const btn = origin.tourId && document.querySelector(`#expedition-grid [data-exp-drift="${CSS.escape(origin.tourId)}"]`);
          const target = btn || document.querySelector("#expedition-grid [data-exp-drift]") || document.querySelector(".atlas-tab.active");
          if (target) setTvFocus(target, { scroll: true });
        }
      });
    }
  }

  function openHome(opts = {}) {
    state.watchOrigin = null;
    state.onHome = true;
    closeAtlas({ fromHome: true });
    closePopovers();
    pausePlaybackForBrowse();

    rebuildHeroPicks();
    renderHomeHero(0);
    renderWelcomeRealms();
    renderHomeShelves();
    state.homeRowsCache = null;
    const wp = $("welcome-portal");
    wp.classList.remove("hidden");
    wp.scrollTop = typeof opts.restoreScrollTop === "number" ? opts.restoreScrollTop : 0;
    updateNavHighlight();
  }

  function resumeCurrentStream() {
    state.slots.a.el.muted = !!state.userMuted;
    state.slots.b.el.muted = !!state.userMuted;
    state.slots.a.el.volume = state.userVol;
    state.slots.b.el.volume = state.userVol;
    const lastId = loadJSON(STORAGE.LAST, null);
    const target = state.current || (lastId && state.byId.get(lastId)) || pickCuratedFeatured()[0] || state.streams[0];
    if (!target) return;

    if (state.mode === "mosaic") {
      stopMosaicWall();
      $("mosaic-stage").classList.add("hidden");
      document.body.classList.remove("mode-mosaic");
      state.mode = "window";
    } else if (state.mode === "drift" || state.driftTour || state.driftQueue.length) {
      exitDriftToWindow({ updateNav: false });
    }
    state.onHome = false;
    $("welcome-portal").classList.add("hidden");

    const slot = state.slots[state.activeSlot];
    const embedHidden = embedLayerEl()?.classList.contains("hidden") !== false;
    if (
      state.current &&
      state.current.id === target.id &&
      !embedHidden &&
      target.kind === "youtube" &&
      state.ytPlayer &&
      state.ytReady
    ) {
      try { state.ytPlayer.playVideo(); } catch {}
      state.ytPaused = false;
      updateAudioUI();
      updatePlayUI();
      updateNavHighlight();
      showHud(true);
      return;
    }
    if (
      state.current &&
      state.current.id === target.id &&
      embedHidden &&
      slot &&
      slot.streamId === target.id &&
      (slot.hls || (slot.el && slot.el.src)) &&
      slot.el.readyState >= 1
    ) {
      slot.el.muted = !!state.userMuted;
      slot.el.volume = state.userVol;
      playWithAutoplayFallback(slot.el, () => {
        updateAudioUI();
        updatePlayUI();
      });
      updateAudioUI();
      updatePlayUI();
      updateNavHighlight();
      showHud(true);
      if (document.body.classList.contains("remote-nav") && $("btn-play")) {
        $("btn-play").classList.add("tv-focused");
        state.tvFocusEl = $("btn-play");
        try { $("btn-play").focus({ preventScroll: true }); } catch {}
      }
      return;
    }

    tuneStream(target);
  }

  // ---------------------------------------------------------------------------
  // Stream Playback Engine (Native HLS + Crossfade + Embed Fallback)
  // ---------------------------------------------------------------------------
  function playWithAutoplayFallback(el, onDone) {
    if (!el) { if (onDone) onDone(); return; }
    el.play().then(() => {
      if (onDone) onDone();
    }).catch((err) => {
      // Only mute when the browser genuinely blocks unmuted autoplay (ignore AbortError on fast switches)
      if (err && err.name === "NotAllowedError" && !state.userMuted && state.userVol > 0) {
        el.muted = true;
        el.play().then(() => {
          if (onDone) onDone();
        }).catch(() => {
          if (onDone) onDone();
        });
        return;
      }
      if (onDone) onDone();
    });
  }

  function destroySlot(slotKey, opts = {}) {
    const slot = state.slots[slotKey];
    if (slot.hls) {
      try { slot.hls.destroy(); } catch {}
      slot.hls = null;
    }
    slot.streamId = null;
    if (slot.el && !opts.keepElement && !isVideoInPip(slot.el)) {
      slot.el.pause();
      slot.el.removeAttribute("src");
      slot.el.load();
    }
  }

  let _ytApiPromise = null;
  function ensureYtApi() {
    if (window.YT && typeof window.YT.Player === "function") return Promise.resolve(true);
    if (_ytApiPromise) return _ytApiPromise;
    _ytApiPromise = new Promise((resolve) => {
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        resolve(ok);
      };
      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        if (typeof prevReady === "function") {
          try { prevReady(); } catch {}
        }
        done(true);
      };
      if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
        const s = document.createElement("script");
        s.src = "https://www.youtube.com/iframe_api";
        s.async = true;
        s.onerror = () => done(false);
        document.head.appendChild(s);
      }
      setTimeout(() => done(!!(window.YT && typeof window.YT.Player === "function")), 8000);
    });
    return _ytApiPromise;
  }

  function isYtActive() {
    const layer = embedLayerEl();
    return !!layer && !layer.classList.contains("hidden") && !!state.current && state.current.kind === "youtube";
  }

  function isCurrentPaused() {
    if (isYtActive()) return !!state.ytPaused;
    const vid = activeVideoEl();
    return vid ? vid.paused : false;
  }

  function applyYtAudio() {
    if (!state.ytPlayer || !state.ytReady) return;
    try {
      const volPct = Math.round(Math.max(0, Math.min(1, state.userVol)) * 100);
      state.ytPlayer.setVolume(volPct);
      if (state.userMuted || volPct === 0) {
        state.ytPlayer.mute();
        state.ytMuted = true;
      } else {
        state.ytPlayer.unMute();
        state.ytMuted = false;
        state.ytAutoplayBlocked = false;
      }
    } catch {}
  }

  function scheduleYtAutoplayGuard(seq) {
    clearTimeout(state.ytAutoplayTimer);
    // Give slow live YouTube streams plenty of time before assuming autoplay was blocked
    state.ytAutoplayTimer = setTimeout(() => {
      if (seq !== state.ytSeq || !state.ytPlayer || !state.ytReady) return;
      try {
        const ps = state.ytPlayer.getPlayerState();
        if ((ps === -1 || ps === 5) && !state.userMuted && state.userVol > 0) {
          state.ytPlayer.mute();
          state.ytMuted = true;
          state.ytAutoplayBlocked = true;
          state.ytPlayer.playVideo();
          updateAudioUI();
        }
      } catch {}
    }, 5000);
  }

  function sendMosaicYtCmd(iframe, func, args = []) {
    if (!iframe || !iframe.contentWindow) return;
    try {
      iframe.contentWindow.postMessage(JSON.stringify({ event: "command", func, args }), "*");
    } catch {}
  }

  function clearEmbed(opts = {}) {
    clearTimeout(state.ytAutoplayTimer);
    state.ytSeq++;
    if (state.ytPlayer) {
      try { state.ytPlayer.destroy(); } catch {}
      state.ytPlayer = null;
    }
    state.ytReady = false;
    state.ytVideoId = null;
    state.ytPaused = false;
    state.ytMuted = false;
    state.ytAutoplayBlocked = false;
    const layer = embedLayerEl();
    if (layer) {
      layer.innerHTML = "";
      layer.classList.add("hidden");
    }
    if (!opts.keepPip && state.docPipWin && !state.docPipWin.closed) {
      const vf = $("video-frame");
      document.getElementById("pip-placeholder")?.remove();
      if (layer && vf && !vf.contains(layer)) vf.appendChild(layer);
      try { state.docPipWin.close(); } catch {}
      state.docPipWin = null;
    }
  }

  function canUseEmbed(stream) {
    return (stream.kind === "youtube" && !!stream.video_id) ||
      (stream.kind === "twitch" && !!stream.url);
  }

  function openYouTubeChromeless(stream, opts = {}) {
    const layer = embedLayerEl();
    const vid = stream.video_id;
    const seq = ++state.ytSeq;
    clearTimeout(state.ytAutoplayTimer);
    state.ytPaused = false;
    state.ytAutoplayBlocked = false;
    state.ytMuted = !!state.userMuted || state.userVol === 0;
    layer.classList.remove("hidden");
    showLoader(`Opening ${stream.name}…`);

    if (opts.quiet && !anyPopoverOpen() && !state.atlasOpen) {
      peekPlacard(5500);
    } else {
      showHud(true);
    }

    // Reuse existing YT.Player across Drift / Next / Prev skips (zero flash, preserves autoplay!)
    if (state.ytPlayer && state.ytReady && layer.querySelector("iframe")) {
      state.ytVideoId = vid;
      try {
        applyYtAudio();
        state.ytPlayer.loadVideoById({ videoId: vid });
        state.ytPlayer.playVideo();
      } catch {}
      hideLoader();
      updatePlayUI();
      updateAudioUI();
      scheduleYtAutoplayGuard(seq);
      return;
    }

    // Fresh chromeless YouTube IFrame API player with transparent click shield
    if (state.ytPlayer) {
      try { state.ytPlayer.destroy(); } catch {}
      state.ytPlayer = null;
      state.ytReady = false;
    }
    layer.innerHTML = `<div id="yt-player-host" class="yt-player-host"></div><div class="embed-shield" aria-hidden="true"></div>`;

    ensureYtApi().then((ok) => {
      if (seq !== state.ytSeq) return;
      if (!ok || !(window.YT && window.YT.Player)) {
        // Ad-blocker / offline API fallback — still keep controls=0 and click shield
        const muted = state.userMuted ? 1 : 0;
        const src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(vid)}?autoplay=1&mute=${muted}&controls=0&disablekb=1&fs=0&iv_load_policy=3&modestbranding=1&rel=0&playsinline=1&enablejsapi=1`;
        layer.innerHTML = `<iframe src="${esc(src)}" allow="autoplay; fullscreen; encrypted-media; picture-in-picture"></iframe><div class="embed-shield" aria-hidden="true"></div>`;
        hideLoader();
        updatePlayUI();
        updateAudioUI();
        return;
      }

      const playerVars = {
        autoplay: 1,
        mute: state.userMuted || state.userVol === 0 ? 1 : 0,
        controls: 0,
        disablekb: 1,
        fs: 0,
        iv_load_policy: 3,
        modestbranding: 1,
        rel: 0,
        playsinline: 1,
        enablejsapi: 1,
      };
      if (/^https?:$/.test(location.protocol)) {
        playerVars.origin = location.origin;
      }

      state.ytVideoId = vid;
      state.ytPlayer = new window.YT.Player("yt-player-host", {
        host: "https://www.youtube-nocookie.com",
        videoId: vid,
        width: "100%",
        height: "100%",
        playerVars,
        events: {
          onReady: () => {
            if (seq !== state.ytSeq) return;
            state.ytReady = true;
            applyYtAudio();
            try { state.ytPlayer.playVideo(); } catch {}
            hideLoader();
            updatePlayUI();
            updateAudioUI();
            scheduleYtAutoplayGuard(seq);
          },
          onAutoplayBlocked: () => {
            if (seq !== state.ytSeq || !state.ytPlayer || state.userMuted || state.userVol <= 0) return;
            clearTimeout(state.ytAutoplayTimer);
            try {
              state.ytPlayer.mute();
              state.ytMuted = true;
              state.ytAutoplayBlocked = true;
              state.ytPlayer.playVideo();
            } catch {}
            updateAudioUI();
          },
          onStateChange: (ev) => {
            if (seq !== state.ytSeq) return;
            const st = ev.data;
            if (st === 1 || st === 2 || st === 3 || st === 0) {
              clearTimeout(state.ytAutoplayTimer);
            }
            if (st === 1) {
              state.ytPaused = false;
              state.driftConsecutiveErrors = 0;
              clearStreamOffline(stream.id);
              hideLoader();
              try {
                const isMutedNow = !!state.ytPlayer.isMuted();
                state.ytMuted = isMutedNow;
                if (isMutedNow && !state.userMuted && state.userVol > 0) state.ytAutoplayBlocked = true;
                else state.ytAutoplayBlocked = false;
              } catch {}
              updatePlayUI();
              updateAudioUI();
              updateDriftUI();
            } else if (st === 2) {
              state.ytPaused = true;
              updatePlayUI();
              updateDriftUI();
            } else if (st === 0) {
              if (state.mode === "drift" && !state.onHome) advanceDrift(1, true);
            }
          },
          onError: (ev) => {
            if (seq !== state.ytSeq || state.onHome || state.mode === "mosaic") return;
            clearTimeout(state.ytAutoplayTimer);
            markStreamOffline(stream.id, `YouTube error ${ev?.data ?? "?"}`);
            hideLoader();
            if (state.mode === "drift" && !state.onHome && state.prefs.driftSkipOffline) {
              state.driftConsecutiveErrors = (state.driftConsecutiveErrors || 0) + 1;
              if (state.driftQueue.length > 1 && state.driftConsecutiveErrors < state.driftQueue.length) {
                showToast(`Skipping unavailable feed: ${stream.name}`);
                advanceDrift(1);
                return;
              }
              showToast("All stops in this drift appear offline", 3200);
            }
            showError(stream, `YouTube playback unavailable (error ${ev?.data ?? "?"}).`);
          },
        },
      });
    });
  }

  function openEmbedStream(stream, opts = {}) {
    exitPipIfActive("PiP closed — this stop uses an embedded player");
    destroySlot("a");
    destroySlot("b");
    $("stage-error").classList.add("hidden");
    if (stream.kind === "youtube" && stream.video_id) {
      openYouTubeChromeless(stream, opts);
      return;
    }
    clearEmbed({ keepPip: stream.kind === "twitch" });
    hideLoader();
    const layer = embedLayerEl();
    let src = "";
    if (stream.kind === "twitch" && stream.url) {
      const ch = stream.url.replace(/\/+$/, "").split("/").pop();
      if (!location.hostname) { showError(stream, "Twitch embeds require HTTPS hosting (GitHub Pages)."); return; }
      src = `https://player.twitch.tv/?channel=${encodeURIComponent(ch)}&parent=${encodeURIComponent(location.hostname)}&autoplay=true`;
    }
    if (!src) {
      showError(stream, "Embed unavailable for this stream.");
      return;
    }
    layer.innerHTML = `<iframe src="${esc(src)}" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
    layer.classList.remove("hidden");
    if (opts.quiet && !anyPopoverOpen() && !state.atlasOpen) {
      peekPlacard(5500);
    } else {
      showHud(true);
    }
  }

  function shouldPreferDirectEmbed(stream) {
    if (!state.hasBackend) return stream.kind !== "hls";
    if (!state.capabilities.ytdlp && stream.kind === "youtube") return true;
    return false;
  }

  function attachHlsToVideo(videoEl, url, opts = {}) {
    const busted = url + (url.includes("?") ? "&" : "?") + "_t=" + Date.now();
    if (window.Hls && window.Hls.isSupported()) {
      const hls = new window.Hls({
        enableWorker: true,
        lowLatencyMode: false,
        liveSyncDurationCount: 2,
        liveMaxLatencyDurationCount: 6,
        maxBufferLength: opts.maxBuffer || 16,
        manifestLoadingTimeOut: 26000,
        manifestLoadingMaxRetry: 1,
        levelLoadingTimeOut: 20000,
        fragLoadingTimeOut: 20000,
        fragLoadingMaxRetry: 3,
      });
      hls.loadSource(busted);
      hls.attachMedia(videoEl);
      hls.on(window.Hls.Events.MANIFEST_PARSED, () => {
        if (opts.onReady) opts.onReady();
      });
      let recoveries = 0;
      hls.on(window.Hls.Events.ERROR, (_ev, data) => {
        if (!data.fatal) return;
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR) {
          if (data.response && data.response.code >= 400) {
            if (opts.onError) opts.onError(`HTTP ${data.response.code}`);
            return;
          }
          hls.startLoad();
        } else if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && recoveries < 2) {
          recoveries++;
          hls.recoverMediaError();
        } else {
          if (opts.onError) opts.onError(data.details || "Stream error");
        }
      });
      return hls;
    }

    if (videoEl.canPlayType("application/vnd.apple.mpegurl")) {
      videoEl.src = busted;
      videoEl.addEventListener("loadedmetadata", () => opts.onReady && opts.onReady(), { once: true });
      videoEl.addEventListener("error", () => opts.onError && opts.onError("Playback failed"), { once: true });
      return null;
    }

    if (opts.onError) opts.onError("HLS not supported in this browser");
    return null;
  }

  async function tuneStream(stream, opts = {}) {
    if (!stream) return;
    if (state.mode === "mosaic") {
      setMode("window", { skipDefaultTune: true });
    } else if (!opts.fromDrift && (state.mode === "drift" || state.driftTour || state.driftQueue.length)) {
      exitDriftToWindow({ updateNav: false });
    }

    const seq = ++state.tuneSeq;
    state.current = stream;
    state.onHome = false;
    saveJSON(STORAGE.LAST, stream.id);
    if (!opts.skipRecent) recordRecent(stream.id);
    setRealmAccent(stream.group);

    $("welcome-portal").classList.add("hidden");
    $("stage-error").classList.add("hidden");
    if (stream.kind !== "youtube") clearEmbed();
    updatePlacard(stream);
    window.XRayUI?.onStreamChanged(stream);
    updateNavHighlight();
    if (opts.quiet && !anyPopoverOpen() && !state.atlasOpen) {
      peekPlacard(5500);
    } else {
      showHud(true);
      if (document.activeElement && $("welcome-portal").contains(document.activeElement)) {
        try { document.activeElement.blur(); } catch {}
      }
      if (document.body.classList.contains("remote-nav") && !opts.keepFocus && $("btn-play")) {
        if (state.tvFocusEl) state.tvFocusEl.classList.remove("tv-focused");
        state.tvFocusEl = $("btn-play");
        $("btn-play").classList.add("tv-focused");
        try { $("btn-play").focus({ preventScroll: true }); } catch {}
      }
    }

    if (shouldPreferDirectEmbed(stream)) {
      openEmbedStream(stream, opts);
      return;
    }

    if (!opts.quiet) {
      showLoader(`Opening ${stream.name}…`);
    } else {
      hideLoader();
      if (state.mode === "drift") {
        $("drift-next").textContent = `Connecting: ${stream.name}…`;
      }
    }

    // Reuse the active PiP <video> element in-place so Drift/Next/Prev updates stay inside PiP
    const pipKey = getPipSlotKey();
    const targetKey = pipKey || standbySlotKey();
    const prevKey = pipKey || state.activeSlot;
    if (pipKey) {
      destroySlot(pipKey === "a" ? "b" : "a");
      state.activeSlot = pipKey;
      state.slots[pipKey].el.classList.remove("fading-out");
      state.slots[pipKey].el.classList.add("active");
      destroySlot(pipKey, { keepElement: true });
    } else {
      destroySlot(targetKey);
    }

    const targetSlot = state.slots[targetKey];
    const prevSlot = state.slots[prevKey];
    targetSlot.streamId = stream.id;

    // Audio enabled by default; temporary autoplay mute fallback never overrides userMuted
    targetSlot.el.muted = !!state.userMuted;
    targetSlot.el.volume = state.userVol;

    const baseUrl = stream.url;
    const playUrl = opts.force ? `${baseUrl}${baseUrl.includes("?") ? "&" : "?"}force=1` : baseUrl;

    let completed = false;
    targetSlot.hls = attachHlsToVideo(targetSlot.el, playUrl, {
      onReady: () => {
        if (seq !== state.tuneSeq || completed) return;
        completed = true;
        playWithAutoplayFallback(targetSlot.el, () => {
          finishCrossfade(targetKey, prevKey, seq, stream, !!opts.quiet);
        });
      },
      onError: (msg) => {
        if (seq !== state.tuneSeq || completed) return;
        completed = true;
        markStreamOffline(stream.id, msg);
        destroySlot(targetKey, { keepElement: !!pipKey });
        if (state.mode === "drift" && !state.onHome && state.prefs.driftSkipOffline) {
          state.driftConsecutiveErrors = (state.driftConsecutiveErrors || 0) + 1;
          if (state.driftQueue.length > 1 && state.driftConsecutiveErrors < state.driftQueue.length) {
            showToast(`Skipping offline feed: ${stream.name}`);
            advanceDrift(1);
            return;
          }
          showToast("All stops in this drift appear offline", 3200);
        }
        showError(stream, msg);
      },
    });
  }

  function finishCrossfade(newKey, oldKey, seq, stream, quiet = false) {
    if (seq !== state.tuneSeq) return;
    state.driftConsecutiveErrors = 0;
    clearStreamOffline(stream.id);
    hideLoader();
    const newEl = state.slots[newKey].el;
    const oldEl = state.slots[oldKey].el;

    newEl.classList.remove("fading-out");
    newEl.classList.add("active");
    if (oldEl && oldEl !== newEl) {
      oldEl.classList.remove("active");
      oldEl.classList.add("fading-out");
    }
    state.activeSlot = newKey;

    updateAudioUI();
    updatePlayUI();
    if (quiet && !anyPopoverOpen() && !state.atlasOpen) {
      peekPlacard(5500);
    } else if (!state.onHome && !state.atlasOpen && !anyPopoverOpen() && !document.body.classList.contains("hud-hidden")) {
      showHud(true);
    }

    setTimeout(() => {
      if (seq === state.tuneSeq && state.activeSlot === newKey && oldKey !== newKey) {
        destroySlot(oldKey);
        oldEl.classList.remove("fading-out");
      }
    }, 1200);
  }

  function showLoader(text) {
    $("loader-label").textContent = text || "Opening live window…";
    $("stage-loader").classList.remove("hidden");
  }
  function hideLoader() { $("stage-loader").classList.add("hidden"); }

  const isTvUA = /SmartTV|AFT|FireTV|HbbTV/i.test(navigator.userAgent);
  const REMOTE_SEL = [
    "button",
    "a[href]",
    "input",
    ".media-card",
    ".portal-card",
    ".map-pin",
  ].join(",");

  function isRemoteMode() {
    return document.body.classList.contains("remote-nav");
  }

  function enableRemoteMode() {
    if (!document.body.classList.contains("remote-nav")) {
      document.body.classList.add("remote-nav");
    }
  }

  function clearTvFocus() {
    if (state.tvFocusEl) {
      state.tvFocusEl.classList.remove("tv-focused");
      state.tvFocusEl = null;
    }
    document.querySelectorAll(".tv-focused").forEach((el) => el.classList.remove("tv-focused"));
    const lbl = $("dock-focus-label");
    if (lbl) lbl.classList.add("hidden");
  }

  function isElemFocusable(el) {
    if (!el || !el.isConnected || el.disabled) return false;
    if (el.closest(".hidden")) return false;
    if (el.closest(".hero-slide:not(.is-active)")) return false;
    if (el.matches(".rail-paddle, .hero-arrow, .hero-dot")) return false;
    if (el.matches(".media-card .p-mini-btn, .portal-card .p-mini-btn, .p-card-mob-actions button")) return false;
    if (isTvUA && el.matches("#btn-pip, #btn-pop-pip, [data-fs-toggle]")) return false;
    if (el.closest("#welcome-portal") && !state.onHome) return false;
    if (state.onHome && el.closest("#dock, #placard, #top-actions, #unmute-pill") && !state.atlasOpen && !anyPopoverOpen()) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 4 && r.height >= 4;
  }

  function getRemoteScope() {
    if (!$("stage-error").classList.contains("hidden")) return { name: "error", root: $("stage-error") };
    if (!$("pwa-ios-sheet").classList.contains("hidden")) return { name: "sheet", root: $("pwa-ios-sheet") };
    if (!$("mosaic-ready-prompt").classList.contains("hidden")) return { name: "mosaic-ready", root: $("mosaic-ready-prompt") };
    if (!$("pop-audio").classList.contains("hidden")) return { name: "pop-audio", root: $("pop-audio") };
    if (!$("settings-modal").classList.contains("hidden")) return { name: "settings", root: $("settings-modal") };
    if (!$("drift-picker").classList.contains("hidden")) return { name: "drift-picker", root: $("drift-picker") };
    if (!$("mosaic-builder").classList.contains("hidden")) return { name: "mosaic-builder", root: $("mosaic-builder") };
    if (state.driftQueueOpen && !$("drift-queue-panel")?.classList.contains("hidden")) return { name: "drift-queue", root: $("drift-queue-panel") };
    if (state.atlasOpen) {
      return { name: "atlas", root: $("atlas") };
    }
    if (window.XRayUI?.isOpen()) return { name: "xray", root: $("xray-panel") };
    if (state.onHome) return { name: "home", root: $("welcome-portal") };
    if (state.mode === "mosaic") return { name: "mosaic", root: $("mosaic-stage") };
    return { name: "live", root: $("observatory") };
  }

  function getScopeCandidates(root) {
    if (!root) return [];
    const seen = new Set();
    const out = [];
    root.querySelectorAll(REMOTE_SEL).forEach((el) => {
      if (seen.has(el)) return;
      seen.add(el);
      if (isElemFocusable(el)) out.push(el);
    });
    return out;
  }

  function isTextInput(el) {
    return !!el && el.tagName === "INPUT" && ["text", "search", "url", "email", "tel", "password"].includes((el.type || "text").toLowerCase());
  }

  function rowKeyForEl(el) {
    if (!el) return null;
    const rail = el.closest(".media-rail");
    if (rail) {
      if (rail.id) return `rail:${rail.id}`;
      const shelf = rail.closest(".media-shelf");
      const title = shelf?.querySelector(".shelf-title")?.textContent?.trim();
      return title ? `shelf:${title}` : null;
    }
    if (el.closest(".welcome-realms")) return "home:realms";
    if (el.closest(".hero-actions")) return "home:hero";
    if (el.closest("#home-topbar")) return "home:topbar";
    return null;
  }

  function rememberRowFocus(el) {
    const key = rowKeyForEl(el);
    if (!key) return;
    const idVal = el.dataset.recentKey || el.dataset.id || el.dataset.homeTab || el.dataset.shelfDrift || el.dataset.expDrift || el.dataset.expMosaic || el.id || "";
    const row = el.closest(".media-rail, .welcome-realms, .hero-actions, #home-topbar");
    const items = row ? getScopeCandidates(row) : [];
    const idx = items.indexOf(el);
    state.rowFocusMemory.set(key, { id: idVal, idx: Math.max(0, idx) });
  }

  function updateDockFocusLabel(el) {
    const lbl = $("dock-focus-label");
    if (!lbl) return;
    if (!el || !el.closest("#dock") || !isRemoteMode()) {
      lbl.classList.add("hidden");
      return;
    }
    const friendlyMap = {
      "btn-prev": "Previous Stream",
      "btn-play": isCurrentPaused() ? "Play" : "Pause",
      "btn-next": "Next Stream",
      "btn-random": "Surprise Jump",
      "btn-dock-queue": "Drift Playlist",
      "btn-audio-pop": "Audio & Soundscapes",
      "btn-visual-pop": "Settings",
      "btn-zen": "Hide Controls",
      "btn-home": "Home",
      "mode-window": "Live Window",
      "mode-mosaic": "Mosaic Wall",
      "mode-drift": "Drift Tour",
      "btn-atlas": "Explore Atlas",
    };
    const text = friendlyMap[el.id] || el.getAttribute("aria-label") || el.title || "";
    if (!text) {
      lbl.classList.add("hidden");
      return;
    }
    lbl.textContent = text;
    lbl.classList.remove("hidden");
  }

  function clearMosaicSelection() {
    clearTimeout(state.mosaicSelectTimer);
    state.mosaicSelectedIdx = -1;
    document.body.classList.remove("mosaic-selecting");
    document.querySelectorAll(".mosaic-tile.mosaic-selected").forEach((t) => t.classList.remove("mosaic-selected"));
  }

  function selectMosaicTile(idx) {
    const tiles = [...document.querySelectorAll("#mosaic-grid .mosaic-tile")];
    if (!tiles.length) return;
    const clamped = ((idx % tiles.length) + tiles.length) % tiles.length;
    state.mosaicSelectedIdx = clamped;
    document.body.classList.add("mosaic-selecting");
    tiles.forEach((t, i) => t.classList.toggle("mosaic-selected", i === clamped));
    clearTimeout(state.mosaicSelectTimer);
    state.mosaicSelectTimer = setTimeout(() => {
      clearMosaicSelection();
    }, 7000);
  }

  function moveMosaicTileSelection(dir) {
    const tiles = [...document.querySelectorAll("#mosaic-grid .mosaic-tile")];
    if (!tiles.length) return;
    if (state.mosaicSelectedIdx < 0 || state.mosaicSelectedIdx >= tiles.length) {
      const startIdx = Math.min(tiles.length - 1, Math.max(0, state.mosaicFocusAudio || 0));
      selectMosaicTile(startIdx);
      return;
    }
    const cur = state.mosaicSelectedIdx;
    const layout = state.prefs.mosaicLayout;
    let next = cur;
    if (layout === "focus" && tiles.length >= 4) {
      // 0 = large left tile; 1, 2, 3 = stacked right column
      if (dir === "ArrowRight") next = cur === 0 ? 1 : cur;
      else if (dir === "ArrowLeft") next = cur > 0 ? 0 : cur;
      else if (dir === "ArrowDown") next = cur === 0 ? 0 : Math.min(3, cur + 1);
      else if (dir === "ArrowUp") next = cur === 0 ? 0 : Math.max(1, cur - 1);
    } else {
      // 2x2 grid: 0 1 / 2 3
      if (dir === "ArrowRight") next = cur % 2 === 0 ? cur + 1 : cur;
      else if (dir === "ArrowLeft") next = cur % 2 === 1 ? cur - 1 : cur;
      else if (dir === "ArrowDown") next = cur < 2 ? cur + 2 : cur;
      else if (dir === "ArrowUp") next = cur >= 2 ? cur - 2 : cur;
    }
    if (next < tiles.length) selectMosaicTile(next);
  }

  function scrollToFocused(el, instant) {
    const behav = (instant || isTvUA || isRemoteMode()) ? "auto" : "smooth";
    const rail = el.closest(".media-rail, .welcome-realms, .biome-ribbon, .solar-filters, .map-region-bar");
    if (rail) {
      const rr = rail.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      const padLeft = rail.matches(".media-rail") ? 24 : 16;
      const padRight = rail.matches(".media-rail") ? 56 : 24;
      let targetLeft = rail.scrollLeft;
      if (er.left < rr.left + padLeft) {
        targetLeft = Math.max(0, rail.scrollLeft + (er.left - rr.left) - padLeft);
      } else if (er.right > rr.right - padRight) {
        targetLeft = rail.scrollLeft + (er.right - rr.right) + padRight;
      }
      if (targetLeft !== rail.scrollLeft) {
        if (behav === "auto") rail.scrollLeft = targetLeft;
        else rail.scrollTo({ left: targetLeft, behavior: "smooth" });
      }
    }
    if (state.onHome && !state.atlasOpen && !anyPopoverOpen()) {
      const wp = $("welcome-portal");
      if (!wp) return;
      if (el.closest(".hero-stage-wrap, #home-topbar")) {
        if (wp.scrollTop !== 0) {
          if (behav === "auto") wp.scrollTop = 0;
          else wp.scrollTo({ top: 0, behavior: "smooth" });
        }
        return;
      }
      const inGrid = !!el.closest(".home-filtered-grid");
      const inGridHead = !inGrid && !!el.closest(".media-shelf.is-grid-view .shelf-head");
      const targetBox = inGrid
        ? el
        : (inGridHead ? el.closest(".shelf-head") : (el.closest(".media-shelf") || el));
      const tr = targetBox.getBoundingClientRect();
      const wpr = wp.getBoundingClientRect();
      const tb = $("home-topbar");
      const topSafe = (tb ? Math.ceil(tb.getBoundingClientRect().height) : 64) + 18;
      const botSafe = 32;
      const availH = wpr.height - topSafe - botSafe;
      let targetTop = wp.scrollTop;
      if (tr.top < wpr.top + topSafe) {
        targetTop = Math.max(0, wp.scrollTop + (tr.top - wpr.top) - topSafe);
      } else if (tr.height <= availH && tr.bottom > wpr.bottom - botSafe) {
        targetTop = wp.scrollTop + (tr.bottom - wpr.bottom) + botSafe;
      } else if (tr.height > availH) {
        // Tall element fallback: keep focused item itself visible
        const er = el.getBoundingClientRect();
        if (er.top < wpr.top + topSafe) targetTop = Math.max(0, wp.scrollTop + (er.top - wpr.top) - topSafe);
        else if (er.bottom > wpr.bottom - botSafe) targetTop = wp.scrollTop + (er.bottom - wpr.bottom) + botSafe;
      }
      if (targetTop !== wp.scrollTop) {
        if (behav === "auto") wp.scrollTop = targetTop;
        else wp.scrollTo({ top: targetTop, behavior: "smooth" });
      }
      return;
    }
    const scroller = el.closest("#xray-body, #view-portals, #view-expeditions, #drift-picker-list, #mb-pick-grid, #mb-slots-view, .settings-body, .mp-list, .map-popover, .atlas-body, .popover");
    if (scroller && !el.matches(".map-pin")) {
      const sr = scroller.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      const padTop = scroller.matches("#view-portals, #view-expeditions") ? 20 : 12;
      const padBot = scroller.matches("#view-portals, #view-expeditions") ? 28 : 16;
      let targetTop = scroller.scrollTop;
      if (er.top < sr.top + padTop) {
        targetTop = Math.max(0, scroller.scrollTop + (er.top - sr.top) - padTop);
      } else if (er.bottom > sr.bottom - padBot) {
        targetTop = scroller.scrollTop + (er.bottom - sr.bottom) + padBot;
      }
      if (targetTop !== scroller.scrollTop) {
        if (behav === "auto") scroller.scrollTop = targetTop;
        else scroller.scrollTo({ top: targetTop, behavior: "smooth" });
      }
      return;
    }
    if (!rail && !el.matches(".map-pin") && !el.closest("#dock, #placard, #top-actions, #mosaic-topbar, .popover, #stage-error")) {
      try { el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: behav }); } catch {}
    }
  }

  function setTvFocus(el, opts = {}) {
    if (!el || !el.isConnected) return null;
    enableRemoteMode();
    if (state.tvFocusEl && state.tvFocusEl !== el) {
      state.tvFocusEl.classList.remove("tv-focused");
    }
    state.tvFocusEl = el;
    el.classList.add("tv-focused");
    rememberRowFocus(el);
    updateDockFocusLabel(el);

    if (!el.matches(".map-pin") && window.ObservatoryMap) {
      window.ObservatoryMap.hideCallout($("view-map"));
    } else if (el.matches(".map-pin") && window.ObservatoryMap) {
      const mapView = $("view-map");
      const cl = mapView && mapView.__mapClusters && mapView.__mapClusters.get(el.dataset.cluster);
      if (cl) {
        const panel = mapView.querySelector("#map-popover");
        const panelOpen = !!(panel && !panel.classList.contains("hidden"));
        if (panelOpen) {
          window.ObservatoryMap.hideCallout(mapView);
          if (state.mapSelection.clusterKey !== cl.key) {
            state.mapSelection = {
              clusterKey: cl.key,
              streamId: cl.streams.length === 1 ? cl.streams[0].id : null,
              addMenuOpen: false,
            };
            window.ObservatoryMap.updatePinSelection(mapView, cl.key);
            panel.innerHTML = buildMapInfoPanelHtml(cl, new Date());
            if (typeof window.__natflixBindMapPanel === "function") window.__natflixBindMapPanel(panel, cl);
          }
        } else {
          window.ObservatoryMap.positionCallout(mapView, el, cl, new Date());
        }
      }
    }

    if (isTextInput(el)) {
      if (document.activeElement && document.activeElement !== el && typeof document.activeElement.blur === "function") {
        document.activeElement.blur();
      }
    } else if (typeof el.focus === "function") {
      try { el.focus({ preventScroll: true }); } catch {}
    }

    if (opts.scroll !== false) {
      scrollToFocused(el, !!opts.instant);
    }
    return el;
  }

  function defaultFocusForScope(scope) {
    if (scope.name === "error") return $("btn-retry-force");
    if (scope.name === "sheet") return $("btn-close-ios-sheet");
    if (scope.name === "mosaic-ready") return $("btn-mrp-start");
    if (scope.name === "map-popover") return getScopeCandidates(scope.root)[0] || null;
    if (scope.name === "home") {
      const heroPlay = document.querySelector(".hero-slide.is-active [data-hero-play]");
      if (heroPlay && isElemFocusable(heroPlay)) return heroPlay;
    }
    if (scope.name === "live") {
      if (state.mode === "drift" && isElemFocusable($("btn-drift-skip"))) return $("btn-drift-skip");
      if (isElemFocusable($("btn-play"))) return $("btn-play");
    }
    if (scope.name === "mosaic") {
      const firstTileBtn = document.querySelector('.mosaic-tile [data-act="audio"]');
      if (firstTileBtn && isElemFocusable(firstTileBtn)) return firstTileBtn;
      if (isElemFocusable($("btn-mosaic-home"))) return $("btn-mosaic-home");
    }
    if (scope.name === "atlas") {
      const actTab = document.querySelector(".atlas-tab.active");
      if (actTab && isElemFocusable(actTab)) return actTab;
    }
    return getScopeCandidates(scope.root)[0] || null;
  }

  function currentRemoteEl(scope) {
    const el = state.tvFocusEl;
    if (el && scope.root.contains(el) && isElemFocusable(el)) return el;
    const ae = document.activeElement;
    if (ae && ae !== document.body && scope.root.contains(ae) && isElemFocusable(ae)) return ae;
    return null;
  }

  function rectCenter(el) {
    const r = el.getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: r.width, h: r.height, cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  }

  function sameHorizContainer(el) {
    return el.closest(".media-rail, .welcome-realms, .biome-ribbon, .hero-actions, .seg-row, .soundscape-grid, .atlas-tabs, .solar-filters, .map-region-bar");
  }

  function getLiveRows() {
    const rows = [];
    const topItems = [
      $("btn-toggle-info"),
      $("btn-xray"),
      $("btn-home-top"),
      $("btn-share"),
      $("btn-fav"),
      $("btn-add-mosaic"),
    ].filter((el) => el && isElemFocusable(el));
    if (topItems.length) rows.push({ key: "live:top", items: topItems });
    const driftItems = [
      $("btn-drift-hold"),
      $("btn-drift-shuffle"),
      $("btn-drift-share"),
      $("btn-drift-queue"),
      $("btn-drift-skip"),
      $("btn-drift-stop"),
    ].filter((el) => el && isElemFocusable(el));
    if (driftItems.length) rows.push({ key: "live:drift", items: driftItems });
    const unmute = $("unmute-pill");
    if (unmute && isElemFocusable(unmute)) rows.push({ key: "live:mid", items: [unmute] });
    const dockItems = getScopeCandidates($("dock"));
    if (dockItems.length) rows.push({ key: "live:dock", items: dockItems });
    return rows;
  }

  function getHomeRows() {
    const rows = [];
    const topbar = $("home-topbar");
    if (topbar) {
      const items = getScopeCandidates(topbar);
      if (items.length) rows.push({ key: "home:topbar", items });
    }
    const heroActions = document.querySelector(".hero-slide.is-active .hero-actions");
    if (heroActions) {
      const items = getScopeCandidates(heroActions);
      if (items.length) rows.push({ key: "home:hero", items });
    }
    const realms = $("welcome-realms");
    if (realms) {
      const items = getScopeCandidates(realms);
      if (items.length) rows.push({ key: "home:realms", items });
    }
    document.querySelectorAll("#home-shelves .media-shelf").forEach((shelf) => {
      if (shelf.classList.contains("is-grid-view")) {
        const headBtns = [shelf.querySelector(".shelf-drift-btn"), shelf.querySelector(".shelf-back-btn")]
          .filter((el) => el && isElemFocusable(el));
        if (headBtns.length) rows.push({ key: "grid:back", items: headBtns });
        const grid = shelf.querySelector(".home-filtered-grid");
        if (grid) {
          const gItems = getScopeCandidates(grid);
          if (gItems.length) {
            const buckets = [];
            for (const el of gItems) {
              const top = el.getBoundingClientRect().top;
              const match = buckets.find((b) => Math.abs(b.top - top) < 40);
              if (match) match.items.push(el);
              else buckets.push({ top, items: [el] });
            }
            buckets.forEach((b, i) => {
              b.items.sort((a, c) => a.getBoundingClientRect().left - c.getBoundingClientRect().left);
              rows.push({ key: `grid:row:${i}`, items: b.items });
            });
          }
        }
        return;
      }
      const rail = shelf.querySelector(".media-rail");
      if (!rail) return;
      const title = shelf.querySelector(".shelf-title")?.textContent?.trim() || "";
      const keyBase = rail.id || title;
      const headActions = [shelf.querySelector(".shelf-see-all"), shelf.querySelector(".shelf-drift-btn")]
        .filter((el) => el && isElemFocusable(el));
      if (headActions.length) {
        rows.push({ key: `head:${keyBase}`, items: headActions });
      }
      const rItems = getScopeCandidates(rail);
      if (rItems.length) {
        rows.push({ key: rail.id ? `rail:${rail.id}` : `shelf:${title}`, items: rItems });
      }
    });
    return rows;
  }

  function pickRememberedInRow(row, fromCx) {
    const mem = state.rowFocusMemory.get(row.key);
    if (mem) {
      if (mem.id) {
        const byId = row.items.find((el) => (el.dataset.recentKey || el.dataset.id || el.dataset.homeTab || el.dataset.shelfDrift || el.dataset.expDrift || el.dataset.expMosaic || el.id || "") === mem.id);
        if (byId) return byId;
      }
      if (mem.idx >= 0 && mem.idx < row.items.length) return row.items[mem.idx];
    }
    const vw = window.innerWidth || 1280;
    const visible = row.items.filter((el) => {
      const r = rectCenter(el);
      return r.right > 0 && r.left < vw;
    });
    const pool = visible.length ? visible : row.items;
    let best = pool[0];
    let bestDist = Infinity;
    for (const el of pool) {
      const d = Math.abs(rectCenter(el).cx - fromCx);
      if (d < bestDist) { bestDist = d; best = el; }
    }
    return best;
  }

  function moveRemoteFocus(dir, scope, opts = {}) {
    const cur = currentRemoteEl(scope);
    if (!cur) {
      const def = defaultFocusForScope(scope);
      if (def) setTvFocus(def, opts);
      return true;
    }

    if (cur.tagName === "INPUT" && cur.type === "range" && (dir === "ArrowLeft" || dir === "ArrowRight")) {
      const step = parseFloat(cur.step) || 0.05;
      const min = parseFloat(cur.min) || 0;
      const max = parseFloat(cur.max) || 1;
      const val = parseFloat(cur.value) || 0;
      const next = Math.min(max, Math.max(min, val + (dir === "ArrowRight" ? step : -step)));
      cur.value = String(next);
      cur.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }

    // Explicit deterministic row traversal for Home & Live/Drift fullscreen player
    if (scope.name === "home" || scope.name === "live") {
      const rows = scope.name === "home" ? getHomeRows() : getLiveRows();
      const rIdx = rows.findIndex((row) => row.items.includes(cur));
      if (rIdx >= 0) {
        const row = rows[rIdx];
        const cIdx = row.items.indexOf(cur);
        if (dir === "ArrowRight") {
          if (cIdx + 1 < row.items.length) {
            setTvFocus(row.items[cIdx + 1], opts);
          } else if (row.key === "home:hero" && state.heroPicks.length > 1) {
            scrollHeroTo(state.heroIdx + 1, !opts.instant);
            const nextBtn = document.querySelector(".hero-slide.is-active [data-hero-play]");
            if (nextBtn) setTvFocus(nextBtn, opts);
          } else if (row.key === "live:dock") {
            setTvFocus(row.items[0], opts);
          }
          return true;
        }
        if (dir === "ArrowLeft") {
          if (cIdx > 0) {
            setTvFocus(row.items[cIdx - 1], opts);
          } else if (row.key === "home:hero" && state.heroPicks.length > 1) {
            scrollHeroTo(state.heroIdx - 1, !opts.instant);
            const nextBtn = document.querySelector(".hero-slide.is-active [data-hero-play]");
            if (nextBtn) setTvFocus(nextBtn, opts);
          } else if (row.key === "live:dock") {
            setTvFocus(row.items[row.items.length - 1], opts);
          }
          return true;
        }
        if (dir === "ArrowDown" && rIdx + 1 < rows.length) {
          const target = scope.name === "home"
            ? pickRememberedInRow(rows[rIdx + 1], rectCenter(cur).cx)
            : rows[rIdx + 1].items.reduce((best, el) =>
                Math.abs(rectCenter(el).cx - rectCenter(cur).cx) < Math.abs(rectCenter(best).cx - rectCenter(cur).cx) ? el : best
              , rows[rIdx + 1].items[0]);
          if (target) setTvFocus(target, opts);
          return true;
        }
        if (dir === "ArrowUp" && rIdx > 0) {
          const target = scope.name === "home"
            ? pickRememberedInRow(rows[rIdx - 1], rectCenter(cur).cx)
            : rows[rIdx - 1].items.reduce((best, el) =>
                Math.abs(rectCenter(el).cx - rectCenter(cur).cx) < Math.abs(rectCenter(best).cx - rectCenter(cur).cx) ? el : best
              , rows[rIdx - 1].items[0]);
          if (target) setTvFocus(target, opts);
          return true;
        }
        return true;
      }
    }

    const candidates = getScopeCandidates(scope.root).filter((el) => el !== cur);
    if (!candidates.length) return true;
    const cr = rectCenter(cur);
    const horizontal = dir === "ArrowLeft" || dir === "ArrowRight";

    if (horizontal) {
      // Allow jumping cleanly from inside the map info panel right back onto the map dots (without closing the panel!)
      if (scope.name === "atlas" && dir === "ArrowLeft" && cur.closest("#map-popover")) {
        const panelCands = getScopeCandidates($("map-popover"));
        const crL = cr.cx;
        const leftNeighbor = panelCands.find((el) => el !== cur && Math.abs(rectCenter(el).cy - cr.cy) < Math.max(cr.h, 36) * 0.65 && rectCenter(el).cx < crL - 4);
        if (!leftNeighbor) {
          const pin = (state.mapSelection.clusterKey && document.querySelector(`#view-map .map-pin[data-cluster="${CSS.escape(state.mapSelection.clusterKey)}"]`))
            || document.querySelector("#view-map .map-pin");
          if (pin) { setTvFocus(pin, { scroll: false }); return true; }
        }
      }
      const rail = sameHorizContainer(cur);
      const railCands = rail ? candidates.filter((el) => rail.contains(el)) : [];
      const pickHorizontal = (pool) => {
        const band = Math.max(cr.h, 36) * 0.65;
        let best = null;
        let bestScore = Infinity;
        for (const el of pool) {
          const r = rectCenter(el);
          const dy = Math.abs(r.cy - cr.cy);
          if (dy > band) continue;
          const dx = dir === "ArrowRight" ? r.cx - cr.cx : cr.cx - r.cx;
          if (dx <= 4) continue;
          const score = dx + dy * 2.5;
          if (score < bestScore) { bestScore = score; best = el; }
        }
        return best;
      };

      let target = railCands.length ? pickHorizontal(railCands) : null;
      if (!target && !rail) {
        target = pickHorizontal(candidates);
      } else if (!target && rail && !rail.matches(".media-rail, .welcome-realms, .biome-ribbon")) {
        target = pickHorizontal(candidates);
      }
      if (target) setTvFocus(target, opts);
      return true;
    }

    const vw = window.innerWidth || 1280;
    const SCROLL_SEL = "#xray-body, #view-portals, #view-expeditions, #drift-picker-list, #mb-pick-grid, #mb-slots-view, .settings-body, .mp-list, .map-popover, .atlas-body, .popover";
    const curScroller = cur.closest(SCROLL_SEL);
    const isClippedHiddenByScroller = (el) => {
      const sc = el.closest(SCROLL_SEL);
      if (!sc || sc === curScroller) return false;
      // Jumping from outside a scroll area into it: skip elements scrolled behind its top/bottom edge
      const sr = sc.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      return er.bottom <= sr.top + 8 || er.top >= sr.bottom - 8;
    };
    const pickVertical = (pool) => {
      const directional = [];
      for (const el of pool) {
        if (isClippedHiddenByScroller(el)) continue;
        const r = rectCenter(el);
        const dy = dir === "ArrowDown" ? r.cy - cr.cy : cr.cy - r.cy;
        if (dy <= Math.max(14, cr.h * 0.3)) continue;
        // Never allow pressing Down to jump to an element whose top is above cur, or Up to one below cur
        if (dir === "ArrowDown" && r.top < cr.top + Math.min(10, cr.h * 0.2)) continue;
        if (dir === "ArrowUp" && r.bottom > cr.bottom - Math.min(10, cr.h * 0.2)) continue;
        const overlapSkip = dir === "ArrowDown" ? r.top < cr.bottom - 14 : r.bottom > cr.top + 14;
        if (overlapSkip && Math.abs(r.cy - cr.cy) < Math.max(r.h, cr.h) * 0.7) continue;
        directional.push({ el, r, dy });
      }
      if (!directional.length) return null;
      const minDy = Math.min(...directional.map((d) => d.dy));
      const rowTol = Math.max(54, cr.h * 0.7);
      const nearRow = directional.filter((d) => d.dy <= minDy + rowTol);
      const onScreen = nearRow.filter((d) => d.r.right > 0 && d.r.left < vw);
      const finalPool = onScreen.length ? onScreen : nearRow;
      finalPool.sort((a, b) => {
        const da = Math.abs(a.r.cx - cr.cx) + a.dy * 0.35;
        const db = Math.abs(b.r.cx - cr.cx) + b.dy * 0.35;
        return da - db;
      });
      return finalPool[0].el;
    };

    const samePool = curScroller ? candidates.filter((el) => curScroller.contains(el)) : [];
    const target = (samePool.length ? pickVertical(samePool) : null) || pickVertical(candidates);
    if (target) setTvFocus(target, opts);
    return true;
  }

  function activateRemoteEl(el) {
    if (!el) return;
    if (state.onHome && el.closest("#welcome-portal")) {
      state.lastHomeTrigger = el;
    }

    if (isTextInput(el)) {
      if (document.activeElement === el) el.blur();
      else el.focus();
      return;
    }
    if (el.tagName === "INPUT" && el.type === "checkbox") {
      el.checked = !el.checked;
      el.dispatchEvent(new Event("change", { bubbles: true }));
      return;
    }
    if (el.tagName === "INPUT" && el.type === "range") {
      return;
    }
    if (el.matches(".map-pin")) {
      const cKey = el.dataset.cluster;
      el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      setTimeout(() => {
        const mp = document.querySelector("#view-map .map-popover:not(.hidden)");
        const first = mp && (mp.querySelector("#mip-watch") || getScopeCandidates(mp)[0]);
        if (first) setTvFocus(first, { scroll: false });
        else if (cKey) {
          const pin = document.querySelector(`#view-map .map-pin[data-cluster="${CSS.escape(cKey)}"]`);
          if (pin) setTvFocus(pin, { scroll: false });
        }
      }, 40);
      return;
    }
    el.click();
  }

  function focusHomeLaunchOrHero() {
    if (!isRemoteMode()) return;
    const prev = state.lastHomeTrigger;
    if (prev && prev.isConnected && isElemFocusable(prev)) {
      setTvFocus(prev);
      return;
    }
    const heroPlay = document.querySelector(".hero-slide.is-active [data-hero-play]");
    if (heroPlay && isElemFocusable(heroPlay)) setTvFocus(heroPlay);
  }

  function handleBackAction() {
    const sheet = $("pwa-ios-sheet");
    if (sheet && !sheet.classList.contains("hidden")) {
      sheet.classList.add("hidden");
      return true;
    }
    if (document.activeElement && isTextInput(document.activeElement)) {
      document.activeElement.blur();
      return true;
    }
    if (!$("mosaic-builder").classList.contains("hidden") && !$("mb-pick-view").classList.contains("hidden") && state.mosaicDraft.directTileIdx < 0) {
      $("mb-pick-view").classList.add("hidden");
      $("mb-slots-view").classList.remove("hidden");
      state.mosaicDraft.pickingSlot = -1;
      $("mb-title").textContent = "Build 4-Cam Mosaic";
      $("mb-sub").textContent = "Your current stream is in Slot 1 — choose or customize the others";
      renderMosaicBuilder();
      if (isRemoteMode()) {
        const firstSlot = document.querySelector("#mb-grid .mb-slot");
        if (firstSlot) setTvFocus(firstSlot, { scroll: false });
      }
      return true;
    }
    if (anyPopoverOpen()) {
      closePopovers({ restoreFocus: true });
      return true;
    }
    if (window.XRayUI?.handleBack()) {
      return true;
    }
    if (state.atlasOpen && state.atlasTab === "map") {
      const mp = document.querySelector("#view-map .map-popover:not(.hidden)");
      if (mp) {
        if (state.mapSelection.addMenuOpen) {
          state.mapSelection.addMenuOpen = false;
          renderWorldMap();
          if (isRemoteMode()) {
            const tog = document.querySelector("#view-map #mip-add-toggle");
            if (tog) setTvFocus(tog, { scroll: false });
          }
          return true;
        }
        const backBtn = mp.querySelector("#mip-back-cluster");
        if (backBtn) {
          state.mapSelection.streamId = null;
          state.mapSelection.addMenuOpen = false;
          renderWorldMap();
          if (isRemoteMode()) {
            const first = document.querySelector("#view-map .map-popover [data-mip-pick]");
            if (first) setTvFocus(first, { scroll: false });
          }
          return true;
        }
        const prevKey = state.mapSelection.clusterKey;
        state.mapSelection = { clusterKey: null, streamId: null, addMenuOpen: false };
        renderWorldMap();
        if (isRemoteMode()) {
          const pin = (prevKey && document.querySelector(`#view-map .map-pin[data-cluster="${CSS.escape(prevKey)}"]`))
            || document.querySelector("#view-map .map-pin");
          if (pin) setTvFocus(pin, { scroll: false });
        }
        return true;
      }
    }
    if (state.driftQueueOpen) {
      closeDriftQueue({ restoreFocus: true });
      return true;
    }
    if (state.atlasOpen) {
      closeAtlas();
      return true;
    }
    if (!$("mosaic-ready-prompt").classList.contains("hidden")) {
      hideMosaicReadyPrompt();
      return true;
    }
    if (!$("placard-drawer").classList.contains("hidden")) {
      $("placard-drawer").classList.add("hidden");
      $("btn-toggle-info")?.classList.remove("is-open");
      $("btn-toggle-info")?.setAttribute("aria-expanded", "false");
      return true;
    }
    if (state.zen) {
      toggleZen(false);
      if (isRemoteMode()) {
        const def = defaultFocusForScope(getRemoteScope());
        if (def) setTvFocus(def, { scroll: false });
      }
      return true;
    }
    if (!state.onHome) {
      if (document.body.classList.contains("hud-hidden")) {
        showHud(true);
        if (isRemoteMode()) {
          const def = defaultFocusForScope(getRemoteScope());
          if (def) setTvFocus(def, { scroll: false });
        }
        return true;
      }
      returnFromWatch();
      return true;
    }
    if (state.homeTab !== "featured" || state.homeGridView || state.homeSearch) {
      state.homeTab = "featured";
      state.homeGridView = false;
      state.homeSearch = "";
      $("home-search-input").value = "";
      $("home-search-clear").classList.add("hidden");
      renderWelcomeRealms();
      renderHomeShelves();
      const heroPlay = document.querySelector(".hero-slide.is-active [data-hero-play]");
      if (isRemoteMode() && heroPlay) setTvFocus(heroPlay);
      return true;
    }
    const wp = $("welcome-portal");
    const heroPlay = document.querySelector(".hero-slide.is-active [data-hero-play]");
    if (wp && wp.scrollTop > 100) {
      wp.scrollTo({ top: 0, behavior: "smooth" });
      if (isRemoteMode() && heroPlay) setTvFocus(heroPlay, { scroll: false });
      return true;
    }
    if (isRemoteMode() && heroPlay && state.tvFocusEl && state.tvFocusEl !== heroPlay) {
      setTvFocus(heroPlay);
      return true;
    }
    return false;
  }

  window.__natflixAutoFocusHome = () => {
    if (isTvUA && state.onHome && !state.atlasOpen) {
      const heroPlay = document.querySelector(".hero-slide.is-active [data-hero-play]");
      if (heroPlay && isElemFocusable(heroPlay)) {
        setTvFocus(heroPlay, { scroll: false });
      }
    }
  };
  window.__natflixHandleBack = handleBackAction;
  window.__natflixDpadBridge = true;

  function showError(stream, msg) {
    hideLoader();
    $("error-title").textContent = `${stream.name}`;
    $("error-msg").textContent = msg || "This live stream could not be opened right now.";
    const srcLink = $("btn-open-source");
    if (srcLink) {
      const extUrl = stream.kind === "youtube" && stream.video_id
        ? `https://www.youtube.com/watch?v=${encodeURIComponent(stream.video_id)}`
        : (stream.url || "");
      srcLink.href = extUrl || "#";
      srcLink.textContent = stream.kind === "youtube" ? "Open on YouTube ↗" : stream.kind === "twitch" ? "Open on Twitch ↗" : "Open Stream URL ↗";
      srcLink.classList.toggle("hidden", !extUrl);
    }
    $("stage-error").classList.remove("hidden");
    if (isRemoteMode() || isTvUA) {
      document.body.classList.add("remote-nav");
      const btn = $("btn-retry-force");
      if (btn) {
        if (state.tvFocusEl) state.tvFocusEl.classList.remove("tv-focused");
        state.tvFocusEl = btn;
        btn.classList.add("tv-focused");
        try { btn.focus({ preventScroll: true }); } catch {}
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Telemetry Placard & HUD Visibility
  // ---------------------------------------------------------------------------
  function updatePlacard(stream) {
    if (!stream) return;
    const tel = window.ObservatoryMap.getStreamTelemetry(stream);
    const col = realmColor(stream.group);

    $("placard-realm-dot").style.background = col;
    $("placard-realm-dot").style.boxShadow = `0 0 8px ${col}`;
    $("placard-group").textContent = stream.group;
    $("placard-cadence").textContent = stream.cadence || "24/7";

    const solarIcon = tel.icon === "moon" ? "☽" : tel.icon === "orbit" ? "◎" : tel.icon === "twilight" ? "◐" : "☀";
    $("placard-solar").textContent = `${solarIcon} ${tel.label}`;
    $("placard-res").classList.add("hidden");

    $("placard-title").textContent = stream.name;
    $("placard-loc").textContent = stream.location || stream.group;
    $("placard-time").textContent = tel.localTime;
    const ed = stream.editorial;
    $("placard-desc").textContent = ed && ed.commentary
      ? `${ed.title}: ${ed.commentary}`
      : (stream.description || "");

    const extras = [ed && ed.subtitle, stream.source_label, stream.schedule].filter(Boolean).join(" • ");
    $("placard-extra").textContent = extras;

    const isFav = state.favorites.has(stream.id);
    $("btn-fav").classList.toggle("fav-on", isFav);
    syncFlagButton();
    syncDocPipMeta();
  }

  function hideHud() {
    clearTimeout(state.hudTimer);
    clearTimeout(state.peekTimer);
    clearMosaicSelection();
    document.body.classList.remove("placard-peek");
    document.body.classList.add("hud-hidden");
    const lbl = $("dock-focus-label");
    if (lbl) lbl.classList.add("hidden");
  }

  function peekPlacard(ms = 6500) {
    if (!state.prefs.peekOnSkip) return;
    if (state.zen || state.onHome || state.atlasOpen || anyPopoverOpen() || state.mode === "mosaic") return;
    clearTimeout(state.hudTimer);
    clearTimeout(state.peekTimer);
    document.body.classList.add("hud-hidden", "placard-peek");
    state.peekTimer = setTimeout(() => {
      document.body.classList.remove("placard-peek");
    }, ms);
  }

  function showHud(autoHide = true) {
    if (state.zen) return;
    clearTimeout(state.peekTimer);
    clearMosaicSelection();
    document.body.classList.remove("hud-hidden", "placard-peek");
    clearTimeout(state.hudTimer);
    const vid = activeVideoEl();
    const embedActive = embedLayerEl()?.classList.contains("hidden") === false;
    const isPlayingWindow = !!(state.current && (embedActive || (vid && !vid.paused)));
    const isActiveMosaic = state.mode === "mosaic";
    const prefSec = typeof state.prefs.hudTimeoutSec === "number" ? state.prefs.hudTimeoutSec : 7;
    if (autoHide && prefSec > 0 && !state.atlasOpen && !state.onHome && !state.driftQueueOpen && !window.XRayUI?.isOpen() && (isActiveMosaic || isPlayingWindow)) {
      const delay = prefSec * 1000;
      state.hudTimer = setTimeout(() => {
        if (!state.atlasOpen && !anyPopoverOpen() && !state.onHome && !state.driftQueueOpen && !window.XRayUI?.isOpen()) {
          hideHud();
        }
      }, delay);
    }
  }

  function anyPopoverOpen() {
    return (
      !$("pop-audio").classList.contains("hidden") ||
      !$("settings-modal").classList.contains("hidden") ||
      !$("drift-picker").classList.contains("hidden") ||
      !$("mosaic-builder").classList.contains("hidden") ||
      ($("shortcuts-modal") && !$("shortcuts-modal").classList.contains("hidden")) ||
      ($("flag-modal") && !$("flag-modal").classList.contains("hidden"))
    );
  }

  function closePopovers(opts = {}) {
    const restoreEl = state.lastPopoverTrigger;
    $("pop-audio").classList.add("hidden");
    $("settings-modal").classList.add("hidden");
    $("drift-picker").classList.add("hidden");
    $("mosaic-builder").classList.add("hidden");
    if ($("shortcuts-modal")) $("shortcuts-modal").classList.add("hidden");
    if ($("flag-modal")) $("flag-modal").classList.add("hidden");
    if ($("pop-backdrop")) $("pop-backdrop").classList.add("hidden");
    state.lastPopoverTrigger = null;
    if (opts.restoreFocus && restoreEl && isRemoteMode() && isElemFocusable(restoreEl)) {
      setTvFocus(restoreEl, { scroll: false });
    }
  }

  function togglePopover(popId, customTrigger = null) {
    const pop = $(popId);
    const wasOpen = !pop.classList.contains("hidden");
    const triggerEl = customTrigger || (
      popId === "pop-audio" ? $("btn-audio-pop") :
      popId === "settings-modal" ? (state.onHome ? $("btn-home-settings") : $("btn-visual-pop")) :
      null
    );
    closePopovers();
    if (!wasOpen) {
      state.lastPopoverTrigger = triggerEl;
      if (popId === "settings-modal") {
        updateSettingsStats();
        switchSettingsTab(state.activeSettingsTab || "display");
      }
      pop.classList.remove("hidden");
      if ($("pop-backdrop")) $("pop-backdrop").classList.remove("hidden");
      if (isRemoteMode()) {
        const first = popId === "settings-modal"
          ? document.querySelector(`.settings-tab.active`)
          : getScopeCandidates(pop)[0];
        if (first) setTvFocus(first, { scroll: false });
      }
    } else if (isRemoteMode() && triggerEl) {
      setTvFocus(triggerEl, { scroll: false });
    }
  }

  function switchSettingsTab(tab) {
    state.activeSettingsTab = tab;
    document.querySelectorAll(".settings-tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.stab === tab);
    });
    document.querySelectorAll(".settings-pane").forEach((p) => {
      p.classList.toggle("hidden", p.dataset.spane !== tab);
    });
    if (tab === "library") window.LocalLibraryUI?.render();
  }

  function updateSettingsStats() {
    const el = $("settings-stats");
    if (!el) return;
    el.innerHTML =
      `<strong>NatureFlix (Nat-Flix)</strong>` +
      `<span>${state.streams.length} live streams • ${state.tours.length} drift tours • ${state.favorites.size} saved • ${getValidRecents().length} recent items</span>` +
      `<span>Edition: Public Static (GitHub Pages) • Audio: ${state.userMuted ? "Muted" : Math.round(state.userVol * 100) + "%"}</span>`;
  }

  function isAppFullscreen() {
    return !!(
      document.fullscreenElement ||
      document.webkitFullscreenElement ||
      document.mozFullScreenElement ||
      document.msFullscreenElement
    );
  }

  function syncFullscreenUI() {
    const fs = isAppFullscreen();
    document.body.classList.toggle("is-fullscreen", fs);
    if ($("btn-pop-fs")) $("btn-pop-fs").textContent = fs ? "Exit Fullscreen" : "Fullscreen App";
  }

  function toggleAppFullscreen() {
        if (isAppFullscreen()) {
      const exitFn =
        document.exitFullscreen ||
        document.webkitExitFullscreen ||
        document.mozCancelFullScreen ||
        document.msExitFullscreen;
      if (exitFn) exitFn.call(document).catch(() => {});
      return;
    }
    const docEl = document.documentElement;
    const reqFn =
      docEl.requestFullscreen ||
      docEl.webkitRequestFullscreen ||
      docEl.mozRequestFullScreen ||
      docEl.msRequestFullscreen;
    if (reqFn) {
      try {
        const res = reqFn.call(docEl, { navigationUI: "hide" });
        if (res && res.catch) {
          res.catch(() => {
            try { reqFn.call(docEl); } catch {
              showToast("Fullscreen unavailable — tap Share → Add to Home Screen", 2600);
            }
          });
        }
      } catch {
        try {
          reqFn.call(docEl);
        } catch {
          showToast("For full-screen app mode on iPhone Safari, tap Share → Add to Home Screen", 2800);
        }
      }
    } else {
      showToast("For full-screen app mode on iPhone Safari, tap Share → Add to Home Screen", 2800);
    }
  }

  function toggleZen(force) {
    state.zen = typeof force === "boolean" ? force : !state.zen;
    document.body.classList.toggle("zen-mode", state.zen);
    $("btn-zen").classList.toggle("active", state.zen);
    closePopovers();
    if (state.zen) {
      clearTimeout(state.hudTimer);
      clearTimeout(state.peekTimer);
      document.body.classList.remove("placard-peek");
      document.body.classList.add("hud-hidden");
      showToast(isRemoteMode() ? "Controls hidden — press Up/Down/OK to restore" : "Zen Mode — press Z or double-tap to restore controls", 2400);
    } else {
      showHud(true);
    }
  }

  function updatePlayUI() {
    const paused = isCurrentPaused();
    $("ic-play").classList.toggle("hidden", !paused);
    $("ic-pause").classList.toggle("hidden", paused);
    syncDocPipMeta();
  }

  function updateAudioUI() {
    if (isYtActive()) {
      const muted = !!state.ytMuted || state.userMuted || state.userVol === 0;
      $("ic-vol-on").classList.toggle("hidden", muted);
      $("ic-vol-off").classList.toggle("hidden", !muted);
      $("stream-vol").value = muted ? "0" : String(state.userVol);
      $("btn-mute").textContent = muted ? "Unmute" : "Mute";
      const showUnmute = !state.onHome && !!state.current && state.ytAutoplayBlocked && !state.userMuted && state.userVol > 0 && state.mode !== "mosaic";
      $("unmute-pill").classList.toggle("hidden", !showUnmute);
      syncDocPipMeta();
      return;
    }
    const vid = activeVideoEl();
    if (!vid) return;
    const muted = vid.muted || vid.volume === 0;
    $("ic-vol-on").classList.toggle("hidden", muted);
    $("ic-vol-off").classList.toggle("hidden", !muted);
    $("stream-vol").value = muted ? "0" : String(vid.volume);
    $("btn-mute").textContent = muted ? "Unmute" : "Mute";
    const showUnmute = !state.onHome && !!state.current && muted && !state.userMuted && state.userVol > 0 && !vid.paused && state.mode !== "mosaic" && embedLayerEl()?.classList.contains("hidden") !== false;
    $("unmute-pill").classList.toggle("hidden", !showUnmute);
  }

  // ---------------------------------------------------------------------------
  // Ambient Video Halo Sampler
  // ---------------------------------------------------------------------------
  function initAmbilightLoop() {
    const canvas = $("ambient-canvas");
    canvas.width = 32;
    canvas.height = 18;
    const ctx = canvas.getContext("2d", { alpha: false });

    setInterval(() => {
      if (!state.prefs.ambilight || state.mode === "mosaic" || embedLayerEl()?.classList.contains("hidden") === false) {
        canvas.classList.remove("ready");
        return;
      }
      const vid = activeVideoEl();
      if (!vid || vid.readyState < 2 || vid.paused) return;
      try {
        ctx.globalAlpha = 0.18;
        ctx.drawImage(vid, 0, 0, 32, 18);
        canvas.classList.add("ready");
      } catch {
        canvas.classList.remove("ready");
      }
    }, 260);
  }

  // ---------------------------------------------------------------------------
  // Display Modes: Window / Drift Expedition / 2x2 Mosaic Wall
  // ---------------------------------------------------------------------------
  function setMode(mode, opts = {}) {
    state.mode = mode;
    state.onHome = false;
    $("welcome-portal").classList.add("hidden");
    document.body.classList.toggle("mode-mosaic", mode === "mosaic");
    updateNavHighlight();

    if (mode === "mosaic") {
      state.tuneSeq++;
      clearTimeout(state.ytAutoplayTimer);
      state.ytSeq++;
      hideMosaicReadyPrompt();
      closePlacardDrawer();
      if (window.XRayUI?.isOpen?.()) window.XRayUI.close();
      window.XRayUI?.stopHlsAudio?.();
      exitDriftToWindow({ updateNav: false });
      destroySlot("a");
      destroySlot("b");
      clearEmbed();
      hideLoader();
      if (state.zen) toggleZen(false);
      $("stage-error").classList.add("hidden");
      $("mosaic-stage").classList.remove("hidden");
      $("unmute-pill").classList.add("hidden");
      startMosaicWall();
      showHud(true);
      if (document.body.classList.contains("remote-nav")) {
        const firstTileBtn = document.querySelector('.mosaic-tile [data-act="audio"]') || $("btn-mosaic-home");
        if (firstTileBtn) {
          if (state.tvFocusEl) state.tvFocusEl.classList.remove("tv-focused");
          state.tvFocusEl = firstTileBtn;
          firstTileBtn.classList.add("tv-focused");
          try { firstTileBtn.focus({ preventScroll: true }); } catch {}
        }
      }
      return;
    }

    stopMosaicWall();
    $("mosaic-stage").classList.add("hidden");

    if (mode === "drift") {
      if (!state.driftTour || !state.driftQueue.length) {
        const defaultTour = state.tours.find((t) => t.id === "tour.world") || state.tours[0];
        if (defaultTour) {
          startExpedition(defaultTour);
        } else {
          startCustomDrift(state.streams.filter((s) => s.cadence === "24/7"), "Global Drift");
        }
      } else {
        if (isYtActive() && state.ytPlayer && state.ytReady && state.ytPaused) {
          try { state.ytPlayer.playVideo(); state.ytPaused = false; } catch {}
        } else {
          const vid = activeVideoEl();
          if (vid && vid.paused) vid.play().catch(() => {});
        }
        updatePlayUI();
        updateDriftUI();
      }
      return;
    }

    // Window mode
    exitDriftToWindow({ updateNav: false });
    updateNavHighlight();
    if (!opts.skipDefaultTune) {
      if (state.current) {
        if (isYtActive() && state.ytPlayer && state.ytReady) {
          if (state.ytPaused) {
            try { state.ytPlayer.playVideo(); state.ytPaused = false; } catch {}
            updatePlayUI();
          }
          showHud(true);
          return;
        }
        const slot = state.slots[state.activeSlot];
        if (slot && slot.streamId === state.current.id && slot.el && slot.el.paused && (slot.hls || slot.el.src)) {
          slot.el.play().catch(() => {});
          showHud(true);
        } else if (!slot || slot.streamId !== state.current.id) {
          tuneStream(state.current);
        }
      } else {
        const lastId = loadJSON(STORAGE.LAST, null);
        const target = (lastId && state.byId.get(lastId)) || pickCuratedFeatured()[0] || state.streams[0];
        if (target) tuneStream(target);
      }
    }
  }

  // Smart Drift Lookup & Picker
  function findToursContaining(streamId) {
    if (!streamId) return [];
    return state.tours
      .filter((t) => Array.isArray(t.stream_ids) && t.stream_ids.includes(streamId))
      .sort((a, b) => {
        // Prefer specific themed tours over catch-all World Tour
        const aw = a.id === "tour.world" ? 1 : 0;
        const bw = b.id === "tour.world" ? 1 : 0;
        if (aw !== bw) return aw - bw;
        return (a.stream_ids?.length || 999) - (b.stream_ids?.length || 999);
      });
  }

  function handleDriftTrigger(fromHome = false) {
    if (!fromHome && !state.onHome && state.current && state.mode !== "drift") {
      const matches = findToursContaining(state.current.id);
      if (matches.length >= 1) {
        const tour = matches[0];
        const queue = (tour.stream_ids || []).map((id) => state.byId.get(id)).filter(Boolean);
        const startIdx = Math.max(0, queue.findIndex((s) => s.id === state.current.id));
        startCustomDrift(queue, tour.name, tour, { startIdx, keepPlayingCurrent: true });
        showToast(`Drifting in ${tour.name} (${startIdx + 1}/${queue.length})`, 2600);
        return;
      }
      openDriftPicker(state.current, $("mode-drift"));
      return;
    }
    setMode("drift");
  }

  function openDriftPicker(anchorStream = null, triggerEl = null) {
    closePopovers();
    state.lastPopoverTrigger = triggerEl || $("mode-drift");
    const sub = $("drift-picker-sub");
    const list = $("drift-picker-list");
    const cur = anchorStream || (!state.onHome ? state.current : null);
    if (sub) {
      sub.textContent = cur
        ? `"${cur.name}" isn't in a curated drift yet — pick one to start:`
        : "Select a drift tour to begin auto-pilot drifting:";
    }
    const items = [];
    if (cur) {
      const realmQueue = [cur, ...sortForDrift(state.streams.filter((s) => s.group === cur.group && s.id !== cur.id))];
      const count = realmQueue.length;
      items.push(
        `<button class="dp-item dp-realm" data-dp-realm="${esc(cur.group)}" type="button" style="--dp-col:${realmColor(cur.group)}">` +
          `<div class="dp-meta">` +
            `<strong>${esc(cur.group)} Drift</strong>` +
            `<span>Start right on "${esc(cur.name)}" • ${count} live cam${count === 1 ? "" : "s"}</span>` +
          `</div>` +
          `<span class="dp-go">Start ›</span>` +
        `</button>`
      );
    }
    const savedDrifts = getAllSavedDrifts();
    if (savedDrifts.length) {
      items.push(`<div class="dp-section-label">Saved Custom Drifts</div>`);
      for (const cd of savedDrifts) {
        items.push(
          `<div class="dp-item-row">` +
            `<button class="dp-item" data-dp-custom="${esc(cd.id)}" type="button" style="--dp-col:#34d399">` +
              `<div class="dp-meta">` +
                `<strong>${esc(cd.name)}</strong>` +
                `<span>${cd.stream_ids.length} stops • Custom</span>` +
              `</div>` +
              `<span class="dp-go">Start ›</span>` +
            `</button>` +
            `<button class="dp-del-btn" data-dp-del-custom="${esc(cd.id)}" type="button" title="Delete custom drift" aria-label="Delete ${esc(cd.name)}">&times;</button>` +
          `</div>`
        );
      }
    }
    for (const t of state.tours) {
      const sample = (t.stream_ids || []).map((id) => state.byId.get(id)).filter(Boolean);
      const col = sample[0] ? realmColor(sample[0].group) : "#38bdf8";
      const preview = sample.slice(0, 2).map((c) => c.name).join(" · ");
      items.push(
        `<button class="dp-item" data-dp-tour="${esc(t.id)}" type="button" style="--dp-col:${col}">` +
          `<div class="dp-meta">` +
            `<strong>${esc(t.name)}</strong>` +
            `<span>${sample.length} stops${preview ? " • " + esc(preview) : ""}</span>` +
          `</div>` +
          `<span class="dp-go">Start ›</span>` +
        `</button>`
      );
    }
    const categoryEntries = [];
    if (state.favorites.size > 0) {
      categoryEntries.push({ key: "saved", label: "Saved Channels Drift", count: state.streams.filter((s) => state.favorites.has(s.id)).length, col: "#fbbf24" });
    }
    const now = new Date();
    const dayCnt = state.streams.filter((s) => {
      const p = window.ObservatoryMap.getStreamTelemetry(s, now).phase;
      return p === "day" || p === "golden";
    }).length;
    if (dayCnt > 0) categoryEntries.push({ key: "day", label: "Sunlit Right Now Drift", count: dayCnt, col: "#f59e0b" });
    const nightCnt = state.streams.filter((s) => {
      const p = window.ObservatoryMap.getStreamTelemetry(s, now).phase;
      return p === "night" || p === "twilight";
    }).length;
    if (nightCnt > 0) categoryEntries.push({ key: "night", label: "After Dark Drift", count: nightCnt, col: "#818cf8" });
    for (const g of state.groups) {
      if (cur && cur.group === g.name) continue;
      if (!g.count) continue;
      categoryEntries.push({ key: g.name, label: `${g.name} Drift`, count: g.count, col: realmColor(g.name) });
    }
    if (categoryEntries.length) {
      items.push(`<div class="dp-section-label">Drift by Category</div>`);
      for (const c of categoryEntries) {
        items.push(
          `<button class="dp-item" data-dp-filter="${esc(c.key)}" type="button" style="--dp-col:${c.col}">` +
            `<div class="dp-meta">` +
              `<strong>${esc(c.label)}</strong>` +
              `<span>${c.count} live cam${c.count === 1 ? "" : "s"}</span>` +
            `</div>` +
            `<span class="dp-go">Drift ›</span>` +
          `</button>`
        );
      }
    }
    list.innerHTML = items.join("");
    $("drift-picker").classList.remove("hidden");
    if ($("pop-backdrop")) $("pop-backdrop").classList.remove("hidden");
    if (isRemoteMode()) {
      const first = list.querySelector("button");
      if (first) setTvFocus(first, { scroll: false });
    }
  }

  // Smart Mosaic Trigger, Builder & Inline Stream Picker
  function buildSeedMosaicDraft(anchorStream) {
    const ids = [];
    if (anchorStream && state.byId.has(anchorStream.id)) ids.push(anchorStream.id);
    for (const id of state.mosaicIds) {
      if (ids.length >= 4) break;
      if (state.byId.has(id) && !ids.includes(id)) ids.push(id);
    }
    if (anchorStream) {
      for (const s of state.streams) {
        if (ids.length >= 4) break;
        if (s.group === anchorStream.group && s.cadence === "24/7" && !ids.includes(s.id)) ids.push(s.id);
      }
    }
    for (const s of pickCuratedFeatured(8)) {
      if (ids.length >= 4) break;
      if (!ids.includes(s.id)) ids.push(s.id);
    }
    while (ids.length < 4 && state.streams.length) {
      const cand = state.streams[ids.length % state.streams.length];
      if (!ids.includes(cand.id)) ids.push(cand.id);
      else break;
    }
    return ids.slice(0, 4);
  }

  function handleMosaicTrigger(fromHome = false) {
    if (!fromHome && !state.onHome && state.current && state.mode !== "mosaic") {
      openMosaicBuilder(state.current, $("mode-mosaic"));
      return;
    }
    setMode("mosaic");
  }

  function openMosaicBuilder(anchorStream = null, triggerEl = null) {
    closePopovers();
    state.lastPopoverTrigger = triggerEl || $("mode-mosaic");
    const cur = anchorStream || (!state.onHome && state.mode !== "mosaic" ? state.current : null);
    state.mosaicDraft = {
      ids: buildSeedMosaicDraft(cur),
      layout: state.prefs.mosaicLayout || "grid",
      name: cur ? `${cur.name.split(/[:—(]/)[0].trim()} Wall` : (state.mosaicName || "4-Cam Mosaic"),
      pickingSlot: -1,
      filterGroup: cur ? cur.group : "ALL",
      search: "",
      directTileIdx: -1,
      hasAnchor: !!cur,
    };
    $("mb-title").textContent = "Build 4-Cam Mosaic";
    $("mb-sub").textContent = cur
      ? `"${cur.name}" is in Slot 1 — customize Slots 2–4 or hit Launch`
      : "Choose 4 live cameras for your Mosaic Wall";
    $("mb-pick-view").classList.add("hidden");
    $("mb-slots-view").classList.remove("hidden");
    renderMosaicBuilder();
    $("mosaic-builder").classList.remove("hidden");
    if ($("pop-backdrop")) $("pop-backdrop").classList.remove("hidden");
    if (isRemoteMode()) {
      const launch = $("btn-mb-launch");
      if (launch) setTvFocus(launch, { scroll: false });
    }
  }

  function openMosaicTilePicker(slotIdx, triggerEl = null) {
    closePopovers();
    state.lastPopoverTrigger = triggerEl || $("btn-mosaic-pick");
    const ids = state.mosaicIds.slice(0, 4);
    const curStream = state.byId.get(ids[slotIdx]);
    state.mosaicDraft = {
      ids,
      layout: state.prefs.mosaicLayout || "grid",
      name: state.mosaicName || "Custom Mosaic",
      pickingSlot: slotIdx,
      filterGroup: "ALL",
      search: "",
      directTileIdx: slotIdx,
      hasAnchor: false,
    };
    $("mb-title").textContent = `Choose Stream for Slot ${slotIdx + 1}`;
    $("mb-sub").textContent = curStream ? `Replacing "${curStream.name}"` : "Select a live camera";
    $("mb-search-input").value = "";
    $("mb-slots-view").classList.add("hidden");
    $("mb-pick-view").classList.remove("hidden");
    renderMosaicPickRealms();
    renderMosaicPickGrid();
    $("mosaic-builder").classList.remove("hidden");
    if ($("pop-backdrop")) $("pop-backdrop").classList.remove("hidden");
    if (isRemoteMode()) {
      const first = $("mb-pick-grid").querySelector("button") || $("btn-mb-back");
      if (first) setTvFocus(first, { scroll: false });
    }
  }

  function renderMosaicBuilder() {
    const grid = $("mb-grid");
    if (!grid) return;
    grid.innerHTML = state.mosaicDraft.ids.slice(0, 4).map((id, idx) => {
      const s = state.byId.get(id);
      const col = s ? realmColor(s.group) : "#38bdf8";
      const thumb = s?.logo
        ? `<img src="${esc(s.logo)}" alt="" loading="eager" decoding="async" onload="this.classList.add('loaded')" onerror="this.remove()" />`
        : `<span>${esc(s?.group || "Empty")}</span>`;
      const tag = idx === 0 && state.mosaicDraft.hasAnchor ? "CURRENT" : `SLOT ${idx + 1}`;
      return (
        `<button class="mb-slot ${idx === 0 && state.mosaicDraft.hasAnchor ? "is-anchor" : ""}" data-mb-slot="${idx}" type="button" style="--slot-col:${col}">` +
          `<div class="mb-slot-thumb">${thumb}<span class="mb-slot-tag">${tag}</span></div>` +
          `<div class="mb-slot-info">` +
            `<strong>${esc(s?.name || "Choose camera…")}</strong>` +
            `<span>${esc(s?.group || "")} • Tap to change</span>` +
          `</div>` +
        `</button>`
      );
    }).join("");
    document.querySelectorAll("#mb-layout-seg .seg-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.mbl === state.mosaicDraft.layout);
    });
  }

  function fillMosaicDraftPreset(preset) {
    const slot0 = state.mosaicDraft.ids[0];
    const anchor = state.byId.get(slot0);
    let pool = [];
    let label = state.mosaicDraft.name;
    if (preset === "realm" && anchor) {
      pool = state.streams.filter((s) => s.group === anchor.group && s.id !== slot0 && s.cadence === "24/7").map((s) => s.id);
      label = `${anchor.group} Wall`;
    } else if (preset === "earth") {
      pool = ["space.sen.iss4k", "volc.usgs.kilauea_v1", "wild.africam.tembe", "ocean.coral_city"];
      label = "Earth Matrix Wall";
    } else if (preset === "ocean") {
      pool = state.streams.filter((s) => s.group === "Ocean & Aquariums" && s.cadence === "24/7").map((s) => s.id);
      label = "Oceans Wall";
    } else if (preset === "volcano") {
      pool = state.streams.filter((s) => s.group === "Volcanoes & Geology" && s.cadence === "24/7").map((s) => s.id);
      label = "Volcanoes Wall";
    } else if (preset === "sta") {
      pool = state.streams.filter((s) => s.group.startsWith("St. Augustine")).map((s) => s.id);
      label = "St. Augustine Wall";
    } else if (preset === "shuffle") {
      const cands = state.streams.filter((s) => s.cadence === "24/7" && s.id !== slot0);
      pool = [...cands].sort(() => Math.random() - 0.5).slice(0, 6).map((s) => s.id);
      label = "Custom Mosaic";
    }
    const next = slot0 && state.mosaicDraft.hasAnchor ? [slot0] : [];
    for (const id of pool) {
      if (next.length >= 4) break;
      if (state.byId.has(id) && !next.includes(id)) next.push(id);
    }
    for (const s of pickCuratedFeatured(8)) {
      if (next.length >= 4) break;
      if (!next.includes(s.id)) next.push(s.id);
    }
    state.mosaicDraft.ids = next.slice(0, 4);
    state.mosaicDraft.name = label;
    renderMosaicBuilder();
  }

  function renderMosaicPickRealms() {
    const el = $("mb-pick-realms");
    if (!el) return;
    const chips = [
      { id: "ALL", label: "All Realms" },
      ...state.groups.map((g) => ({ id: g.name, label: g.name })),
    ];
    el.innerHTML = chips.map((c) => (
      `<button class="pill-mini ${state.mosaicDraft.filterGroup === c.id ? "active" : ""}" data-mb-group="${esc(c.id)}" type="button">${esc(c.label)}</button>`
    )).join("");
  }

  function renderMosaicPickGrid() {
    const grid = $("mb-pick-grid");
    if (!grid) return;
    const q = (state.mosaicDraft.search || "").trim().toLowerCase();
    const grp = state.mosaicDraft.filterGroup;
    const used = new Set(state.mosaicDraft.ids.filter((_, i) => i !== state.mosaicDraft.pickingSlot));
    const list = state.streams.filter((s) => {
      if (grp !== "ALL" && s.group !== grp) return false;
      if (q && !`${s.name} ${s.group} ${s.location}`.toLowerCase().includes(q)) return false;
      return true;
    }).slice(0, q || grp !== "ALL" ? 120 : 60);

    if (!list.length) {
      grid.innerHTML = `<div style="padding:24px;color:var(--text-dim)">No cameras match that filter.</div>`;
      return;
    }
    grid.innerHTML = list.map((s) => {
      const thumb = s.logo
        ? `<img src="${esc(s.logo)}" alt="" loading="lazy" decoding="async" onload="this.classList.add('loaded')" onerror="this.remove()" />`
        : "";
      const isUsed = used.has(s.id);
      return (
        `<button class="mb-pick-item ${isUsed ? "is-used" : ""}" data-mb-pick="${esc(s.id)}" type="button">` +
          `<div class="mb-pick-thumb">${thumb}${isUsed ? `<span class="mb-used-tag">In Wall</span>` : ""}</div>` +
          `<div class="mb-pick-meta"><strong>${esc(s.name)}</strong><span>${esc(s.group)}</span></div>` +
        `</button>`
      );
    }).join("");
  }

  // Drift Expedition Engine
  function startExpedition(tour, opts = {}) {
    const queue = (tour.stream_ids || []).map((id) => state.byId.get(id)).filter(Boolean);
    if (!queue.length) return;
    let startIdx = typeof opts.startIdx === "number" ? opts.startIdx : 0;
    if (opts.startStreamId) {
      const found = queue.findIndex((s) => s.id === opts.startStreamId);
      if (found >= 0) startIdx = found;
    }
    startIdx = Math.max(0, Math.min(queue.length - 1, startIdx));
    startCustomDrift(queue, tour.name, tour, { ...opts, startIdx });
  }

  function startCustomDrift(queue, label, tourObj = null, opts = {}) {
    if (!queue.length) return;
    const wasOnHome = !!state.onHome;
    const startIdx = Math.max(0, Math.min(queue.length - 1, opts.startIdx || 0));
    state.mode = "drift";
    state.onHome = false;
    $("welcome-portal").classList.add("hidden");
    $("stage-error").classList.add("hidden");
    hideMosaicReadyPrompt();
    document.body.classList.remove("mode-mosaic");
    stopMosaicWall();
    $("mosaic-stage").classList.add("hidden");
    updateNavHighlight();

    state.driftTour = tourObj || { id: "custom", name: label };
    state.driftOriginalQueue = [...queue];
    state.driftShuffled = !!opts.shuffled;
    const targetInitial = queue[startIdx];
    state.driftQueue = state.driftShuffled
      ? shuffleKeepingFirst(queue, targetInitial?.id)
      : [...queue];
    state.driftIdx = state.driftShuffled ? 0 : startIdx;
    state.driftElapsed = 0;
    state.driftConsecutiveErrors = 0;
    state.driftHeld = false;
    state.driftQueueQuery = "";
    state.driftQueueEditing = false;
    syncDriftQueueEditUI();
    if ($("dq-search")) $("dq-search").value = "";
    recordDriftProgress();
    $("drift-pill").classList.remove("hidden");
    const target = state.driftQueue[state.driftIdx];
    const alreadyPlaying = !wasOnHome && !!opts.keepPlayingCurrent && !!state.current && state.current.id === target.id && !isCurrentPaused();
    if (!alreadyPlaying) {
      tuneStream(target, { skipRecent: true, fromDrift: true });
    } else {
      showHud(true);
    }
    updateDriftUI();
    syncDriftShuffleButtons();
    syncDriftHoldButton();
    if (isRemoteMode() && !alreadyPlaying) {
      const msg = startIdx > 0
        ? `Resumed at stop ${startIdx + 1}/${queue.length} • Up/Down skip`
        : "Drift started • Up/Down skip • Back shows/hides controls";
      showToast(msg, 2600);
    }
  }

  const OFFLINE_TTL_MS = 20 * 60 * 1000;

  function markStreamOffline(id, msg = "") {
    if (!id) return;
    state.offlineIds.set(id, { ts: Date.now(), msg: String(msg || "") });
  }

  function clearStreamOffline(id) {
    if (id) state.offlineIds.delete(id);
  }

  function isStreamRecentlyOffline(id) {
    const entry = state.offlineIds.get(id);
    if (!entry) return false;
    if (Date.now() - entry.ts > OFFLINE_TTL_MS) {
      state.offlineIds.delete(id);
      return false;
    }
    return true;
  }

  function isStreamCurrentlyNight(stream) {
    if (!stream) return false;
    if (stream.geo?.orbit) return false;
    if (stream.group === "Ocean & Aquariums" || stream.group === "Space & Earth") return false;
    try {
      return window.ObservatoryMap.getStreamTelemetry(stream, new Date()).icon === "moon";
    } catch {
      return false;
    }
  }

  function syncDriftHoldButton() {
    const on = !!(state.mode === "drift" && state.driftHeld);
    const el = $("btn-drift-hold");
    if (el) {
      el.classList.toggle("is-active", on);
      el.setAttribute("aria-pressed", on ? "true" : "false");
      const sp = el.querySelector("span");
      if (sp) sp.textContent = on ? "Held" : "Hold";
    }
  }

  function toggleDriftHold() {
    if (state.mode !== "drift" || !state.driftQueue.length) return false;
    state.driftHeld = !state.driftHeld;
    syncDriftHoldButton();
    updateDriftUI();
    showToast(state.driftHeld ? "Drift timer held — staying on this view" : "Drift timer resumed", 2200);
    return true;
  }

  function setSleepTimer(minutes) {
    const mins = Math.max(0, Number(minutes) || 0);
    state.sleepMinutes = mins;
    state.sleepEndsAt = mins > 0 ? Date.now() + mins * 60 * 1000 : 0;
    if (soundscapes && mins === 0) soundscapes.setVolume(state.prefs.soundscapeVol);
    updateSleepUI();
    if (mins > 0) showToast(`Sleep timer set for ${mins >= 60 ? `${mins / 60}h` : `${mins}m`}`, 2200);
    else showToast("Sleep timer canceled", 1800);
  }

  function formatSleepRemaining(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
  }

  function updateSleepUI() {
    const badge = $("btn-sleep-badge");
    const statusLine = $("sleep-status");
    const active = state.sleepEndsAt > Date.now();
    document.querySelectorAll("#seg-sleep .seg-btn").forEach((el) => {
      el.classList.toggle("active", Number(el.dataset.sleep) === (active ? state.sleepMinutes : 0));
    });
    if (!active) {
      if (badge) badge.classList.add("hidden");
      if (statusLine) statusLine.classList.add("hidden");
      return;
    }
    const remMs = state.sleepEndsAt - Date.now();
    const txt = formatSleepRemaining(remMs);
    if (badge) {
      badge.textContent = `☽ ${txt}`;
      badge.classList.remove("hidden");
    }
    if (statusLine) {
      statusLine.textContent = `Pausing playback in ${txt}`;
      statusLine.classList.remove("hidden");
    }
  }

  function triggerSleepExpiry() {
    state.sleepEndsAt = 0;
    state.sleepMinutes = 0;
    soundscapes.setMode("off");
    soundscapes.setVolume(state.prefs.soundscapeVol);
    state.prefs.soundscape = "off";
    renderSoundscapeControls();
    pausePlaybackForBrowse();
    updateSleepUI();
    showToast("Sleep timer paused playback", 4000);
  }

  function getAllSavedDrifts() {
    const out = [];
    for (const d of state.customDrifts || []) {
      const ids = Array.isArray(d?.stream_ids) ? d.stream_ids.filter((id) => state.byId.has(id)) : [];
      if (d?.id && d?.name && ids.length) {
        out.push({ id: String(d.id), name: String(d.name), stream_ids: ids });
      }
    }
    return out;
  }

  function saveCurrentDriftAsCustom() {
    if (!state.driftQueue.length) return;
    const defName = `${state.driftTour?.name || "Custom Drift"} (Saved)`;
    const input = window.prompt("Name for this saved drift:", defName);
    if (!input) return;
    const name = input.trim().slice(0, 60);
    if (!name) return;
    const entry = {
      id: `custom.${Date.now().toString(36)}`,
      name,
      stream_ids: state.driftQueue.map((s) => s.id),
    };
    state.customDrifts = [entry, ...state.customDrifts.filter((x) => x.name !== name)].slice(0, 20);
    saveJSON(STORAGE.CUSTOM_DRIFTS, state.customDrifts);
    renderExpeditions();
    showToast(`Saved "${name}" (${entry.stream_ids.length} stops)`, 2600);
  }

  function deleteCustomDrift(id) {
    state.customDrifts = state.customDrifts.filter((x) => x.id !== id);
    saveJSON(STORAGE.CUSTOM_DRIFTS, state.customDrifts);
    renderExpeditions();
    if (!$("drift-picker").classList.contains("hidden")) openDriftPicker(null, state.lastPopoverTrigger);
    showToast("Saved drift deleted");
  }

  function moveDriftQueueTo(fromIdx, toIdx) {
    if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= state.driftQueue.length || toIdx >= state.driftQueue.length) return;
    const curId = state.driftQueue[state.driftIdx]?.id;
    const [item] = state.driftQueue.splice(fromIdx, 1);
    state.driftQueue.splice(toIdx, 0, item);
    if (curId) {
      const ni = state.driftQueue.findIndex((s) => s.id === curId);
      if (ni >= 0) state.driftIdx = ni;
    }
    if (!state.driftShuffled) state.driftOriginalQueue = [...state.driftQueue];
    recordDriftProgress();
    updateDriftUI();
    renderDriftQueueList();
  }

  function syncDriftQueueEditUI() {
    const on = !!state.driftQueueEditing;
    $("drift-queue-panel")?.classList.toggle("is-editing", on);
    const btn = $("btn-dq-edit");
    if (btn) {
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.textContent = on ? "Done" : "Edit";
    }
  }

  function toggleDriftQueueEdit() {
    state.driftQueueEditing = !state.driftQueueEditing;
    syncDriftQueueEditUI();
    renderDriftQueueList();
  }

  function moveDriftQueueItem(idx, delta) {
    const to = idx + delta;
    if (idx < 0 || idx >= state.driftQueue.length || to < 0 || to >= state.driftQueue.length) return;
    const curId = state.driftQueue[state.driftIdx]?.id;
    const [item] = state.driftQueue.splice(idx, 1);
    state.driftQueue.splice(to, 0, item);
    if (curId) {
      const ni = state.driftQueue.findIndex((s) => s.id === curId);
      if (ni >= 0) state.driftIdx = ni;
    }
    if (!state.driftShuffled) state.driftOriginalQueue = [...state.driftQueue];
    recordDriftProgress();
    updateDriftUI();
    renderDriftQueueList();
  }

  function removeDriftQueueItem(idx) {
    if (idx < 0 || idx >= state.driftQueue.length) return;
    if (state.driftQueue.length <= 1) {
      setMode("window", { skipDefaultTune: true });
      showToast("Removed last stop — switched to Live mode");
      return;
    }
    const removed = state.driftQueue[idx];
    state.driftQueue.splice(idx, 1);
    state.driftOriginalQueue = state.driftOriginalQueue.filter((s) => s.id !== removed.id);
    if (idx < state.driftIdx) {
      state.driftIdx--;
    } else if (idx === state.driftIdx) {
      state.driftIdx = state.driftIdx % state.driftQueue.length;
      state.driftElapsed = 0;
      state.driftHeld = false;
      tuneStream(state.driftQueue[state.driftIdx], { quiet: false, skipRecent: true, fromDrift: true });
    }
    recordDriftProgress();
    updateDriftUI();
    renderDriftQueueList();
  }

  function exportBackupJson() {
    const payload = {
      app: "natureflix",
      version: 1,
      exportedAt: new Date().toISOString(),
      favorites: [...state.favorites],
      prefs: state.prefs,
      mosaicIds: state.mosaicIds,
      customDrifts: getAllSavedDrifts(),
      localLib: state.localLib,
      flaggedStreams: state.flaggedStreams,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `natureflix-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("Backup downloaded");
  }

  async function importBackupJson(file) {
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (!data || typeof data !== "object") throw new Error("Invalid backup file");
      let favCount = 0;
      if (Array.isArray(data.favorites)) {
        state.favorites = new Set(data.favorites.filter((id) => typeof id === "string" && state.byId.has(id)));
        saveJSON(STORAGE.FAVS, [...state.favorites]);
        favCount = state.favorites.size;
      }
      if (data.prefs && typeof data.prefs === "object") {
        const clean = { ...DEFAULT_PREFS };
        for (const k of Object.keys(DEFAULT_PREFS)) {
          if (typeof data.prefs[k] === typeof DEFAULT_PREFS[k]) clean[k] = data.prefs[k];
        }
        state.prefs = clean;
      }
      if (Array.isArray(data.mosaicIds)) {
        const mids = data.mosaicIds.filter((id) => typeof id === "string" && state.byId.has(id)).slice(0, 4);
        if (mids.length) {
          while (mids.length < 4) mids.push(mids[0]);
          state.mosaicIds = mids;
          saveJSON(STORAGE.MOSAIC, state.mosaicIds);
        }
      }
      let driftCount = 0;
      if (Array.isArray(data.customDrifts)) {
        state.customDrifts = data.customDrifts
          .filter((d) => d && typeof d.name === "string" && Array.isArray(d.stream_ids))
          .map((d) => ({
            id: String(d.id || `custom.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 6)}`),
            name: d.name.trim().slice(0, 60),
            stream_ids: d.stream_ids.filter((id) => typeof id === "string" && state.byId.has(id)),
          }))
          .filter((d) => d.name && d.stream_ids.length)
          .slice(0, 20);
        saveJSON(STORAGE.CUSTOM_DRIFTS, state.customDrifts);
        driftCount = state.customDrifts.length;
      }
      if (data.localLib && window.LocalLibraryUI) {
        state.localLib = window.LocalLibraryUI._helpers.normalizeLocalLib(data.localLib);
        saveJSON(STORAGE.LOCAL_LIB, state.localLib);
      }
      if (data.flaggedStreams && typeof data.flaggedStreams === "object" && !Array.isArray(data.flaggedStreams)) {
        state.flaggedStreams = data.flaggedStreams;
        saveJSON(STORAGE.STREAM_FLAGS, state.flaggedStreams);
      }
      applyLocalCatalog({ skipRender: true });
      applyVisualPrefs();
      renderWelcomeRealms();
      renderHomeShelves();
      renderExpeditions();
      renderPortalsGrid();
      updateSettingsStats();
      showToast(`Imported ${favCount} saved cams & ${driftCount} custom drifts`, 3200);
    } catch {
      showToast("Could not import backup — check JSON file format", 3200);
    }
  }

  function toggleMuteShortcut() {
    state.userMuted = !state.userMuted;
    saveJSON(STORAGE.MUTED, state.userMuted);
    if (isYtActive()) applyYtAudio();
    const vid = activeVideoEl();
    if (vid) vid.muted = state.userMuted;
    updateAudioUI();
    showToast(state.userMuted ? "Audio muted" : "Audio unmuted", 1600);
  }

  function adjustStreamVolume(delta) {
    const next = Math.max(0, Math.min(1, Math.round((state.userVol + delta) * 10) / 10));
    state.userVol = next;
    state.userMuted = next === 0;
    saveJSON(STORAGE.VOL, next);
    saveJSON(STORAGE.MUTED, state.userMuted);
    if (isYtActive()) applyYtAudio();
    const vid = activeVideoEl();
    if (vid) {
      vid.volume = next;
      vid.muted = state.userMuted;
    }
    updateAudioUI();
    showToast(`Volume ${Math.round(next * 100)}%`, 1200);
  }

  function shuffleKeepingFirst(queue, currentId) {
    const arr = [...queue];
    let first = null;
    if (currentId) {
      const idx = arr.findIndex((s) => s.id === currentId);
      if (idx >= 0) first = arr.splice(idx, 1)[0];
    }
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return first ? [first, ...arr] : arr;
  }

  function syncDriftShuffleButtons() {
    const on = !!(state.mode === "drift" && state.driftShuffled);
    for (const id of ["btn-drift-shuffle", "btn-dq-shuffle"]) {
      const el = $(id);
      if (!el) continue;
      el.classList.toggle("is-active", on);
      el.setAttribute("aria-pressed", on ? "true" : "false");
    }
  }

  function toggleDriftShuffle() {
    if (state.mode !== "drift" || state.driftQueue.length < 2) {
      showToast("Start a Drift with 2+ stops to shuffle");
      return false;
    }
    const cur = state.driftQueue[state.driftIdx] || state.current;
    if (!state.driftShuffled) {
      if (!state.driftOriginalQueue.length) state.driftOriginalQueue = [...state.driftQueue];
      state.driftQueue = shuffleKeepingFirst(state.driftQueue, cur?.id);
      state.driftIdx = 0;
      state.driftShuffled = true;
      showToast("Shuffle ON — current stop kept first", 2200);
    } else {
      const restored = state.driftOriginalQueue.length ? [...state.driftOriginalQueue] : [...state.driftQueue];
      const nextIdx = cur ? restored.findIndex((s) => s.id === cur.id) : 0;
      state.driftQueue = restored;
      state.driftIdx = nextIdx >= 0 ? nextIdx : 0;
      state.driftShuffled = false;
      showToast("Shuffle OFF — original order restored", 2200);
    }
    recordDriftProgress();
    syncDriftShuffleButtons();
    updateDriftUI();
    renderDriftQueueList();
    return true;
  }

  function syncDriftQueueButtons() {
    const inDrift = state.mode === "drift" && state.driftQueue.length > 0;
    const dockBtn = $("btn-dock-queue");
    const pillBtn = $("btn-drift-queue");
    if (dockBtn) {
      dockBtn.classList.toggle("hidden", !inDrift);
      dockBtn.classList.toggle("is-open", !!(inDrift && state.driftQueueOpen));
      dockBtn.setAttribute("aria-expanded", inDrift && state.driftQueueOpen ? "true" : "false");
    }
    if (pillBtn) {
      pillBtn.classList.toggle("is-open", !!(inDrift && state.driftQueueOpen));
      pillBtn.setAttribute("aria-expanded", inDrift && state.driftQueueOpen ? "true" : "false");
    }
  }

  function renderDriftQueueList() {
    const listEl = $("drift-queue-list");
    if (!listEl) return;
    if (!state.driftTour || !state.driftQueue.length) {
      listEl.innerHTML = `<div class="dq-empty">Start a Drift expedition to view its playlist.</div>`;
      return;
    }
    $("dq-title").textContent = state.driftTour.name || "Drift Playlist";
    const flags = [state.driftShuffled ? "Shuffled" : "", state.prefs.driftSkipNight ? "Skip Night" : ""].filter(Boolean).join(" • ");
    $("dq-sub").textContent = `Stop ${state.driftIdx + 1} of ${state.driftQueue.length}${flags ? ` • ${flags}` : ""}`;
    if ($("btn-dq-skip-night")) $("btn-dq-skip-night").classList.toggle("is-active", !!state.prefs.driftSkipNight);
    const q = (state.driftQueueQuery || "").trim().toLowerCase();
    const now = new Date();
    const rows = state.driftQueue
      .map((s, idx) => ({ s, idx }))
      .filter(({ s }) => !q || `${s.name} ${s.location || ""} ${s.group || ""}`.toLowerCase().includes(q));
    if (!rows.length) {
      listEl.innerHTML = `<div class="dq-empty">No stops match "${esc(q)}".</div>`;
      return;
    }
    listEl.innerHTML = rows.map(({ s, idx }) => {
      const active = idx === state.driftIdx;
      const tel = window.ObservatoryMap.getStreamTelemetry(s, now);
      const icon = tel.icon === "moon" ? "☽" : tel.icon === "orbit" ? "◎" : tel.icon === "twilight" ? "◐" : "☀";
      const num = String(idx + 1).padStart(2, "0");
      const thumb = s.logo
        ? `<img src="${esc(s.logo)}" alt="" loading="lazy" decoding="async" onerror="this.remove()" />`
        : `<span>${esc(s.group || "")}</span>`;
      const offTag = isStreamRecentlyOffline(s.id) ? ` <span class="dq-offline-tag">OFFLINE?</span>` : "";
      const flg = state.flaggedStreams[s.id];
      const flgTag = flg ? ` <span class="p-flag-badge">${esc(getFlagBadgeLabel(flg))}</span>` : "";
      const gripSvg = `<svg width="12" height="14" viewBox="0 0 12 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="3.5" r="1.3"/><circle cx="8.5" cy="3.5" r="1.3"/><circle cx="3.5" cy="8" r="1.3"/><circle cx="8.5" cy="8" r="1.3"/><circle cx="3.5" cy="12.5" r="1.3"/><circle cx="8.5" cy="12.5" r="1.3"/></svg>`;
      const dragEnabled = !!(state.driftQueueEditing && !q);
      return (
        `<div class="dq-item-wrap" data-dq-row="${idx}"${dragEnabled ? ` draggable="true"` : ""}>` +
          `<span class="dq-drag-handle" title="Drag to reorder" aria-hidden="true">${gripSvg}</span>` +
          `<button class="dq-item${active ? " is-current" : ""}" data-dq-idx="${idx}" type="button">` +
            `<span class="dq-num">${num}</span>` +
            `<span class="dq-thumb">${thumb}</span>` +
            `<span class="dq-meta">` +
              `<strong class="dq-name">${esc(s.name)}${flgTag}${offTag}</strong>` +
              `<small class="dq-loc">${icon} ${esc(tel.localTime)} • ${esc(s.location || s.group)}</small>` +
            `</span>` +
            (active ? `<span class="dq-now">NOW</span>` : "") +
          `</button>` +
          `<div class="dq-item-ops">` +
            `<button class="dq-op" data-dq-move="${idx}" data-dq-delta="-1" type="button" title="Move up" ${q || idx === 0 ? "disabled" : ""}>↑</button>` +
            `<button class="dq-op" data-dq-move="${idx}" data-dq-delta="1" type="button" title="Move down" ${q || idx === state.driftQueue.length - 1 ? "disabled" : ""}>↓</button>` +
            `<button class="dq-op del" data-dq-del="${idx}" type="button" title="Remove from queue">&times;</button>` +
          `</div>` +
        `</div>`
      );
    }).join("");
    listEl.querySelectorAll("[data-dq-idx]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (state.driftQueueEditing) return;
        jumpToDriftSlot(Number(btn.dataset.dqIdx));
      });
    });
    listEl.querySelectorAll("[data-dq-move]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        moveDriftQueueItem(Number(btn.dataset.dqMove), Number(btn.dataset.dqDelta));
      });
    });
    listEl.querySelectorAll("[data-dq-del]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        removeDriftQueueItem(Number(btn.dataset.dqDel));
      });
    });
    if (state.driftQueueEditing && !q) {
      let dragFrom = -1;
      const clearMarks = () => listEl.querySelectorAll(".dq-item-wrap").forEach((el) => el.classList.remove("is-dragging", "drop-above", "drop-below"));
      listEl.querySelectorAll(".dq-item-wrap").forEach((row) => {
        row.addEventListener("dragstart", (e) => {
          dragFrom = Number(row.dataset.dqRow);
          row.classList.add("is-dragging");
          try { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", String(dragFrom)); } catch {}
        });
        row.addEventListener("dragend", () => { dragFrom = -1; clearMarks(); });
        row.addEventListener("dragover", (e) => {
          if (dragFrom < 0) return;
          e.preventDefault();
          const rect = row.getBoundingClientRect();
          const before = e.clientY < rect.top + rect.height / 2;
          listEl.querySelectorAll(".drop-above, .drop-below").forEach((el) => el.classList.remove("drop-above", "drop-below"));
          row.classList.add(before ? "drop-above" : "drop-below");
        });
        row.addEventListener("drop", (e) => {
          if (dragFrom < 0) return;
          e.preventDefault();
          const targetIdx = Number(row.dataset.dqRow);
          const rect = row.getBoundingClientRect();
          const before = e.clientY < rect.top + rect.height / 2;
          clearMarks();
          let dest = before ? targetIdx : targetIdx + 1;
          if (dragFrom < dest) dest -= 1;
          moveDriftQueueTo(dragFrom, dest);
          dragFrom = -1;
        });
      });
    }
  }

  function jumpToDriftSlot(idx) {
    if (!state.driftQueue.length || idx < 0 || idx >= state.driftQueue.length) return;
    state.driftIdx = idx;
    state.driftElapsed = 0;
    state.driftHeld = false;
    syncDriftHoldButton();
    recordDriftProgress();
    tuneStream(state.driftQueue[idx], { quiet: false, skipRecent: true, fromDrift: true });
    updateDriftUI();
    renderDriftQueueList();
    if (isRemoteMode() || window.innerWidth < 760) {
      closeDriftQueue();
    } else {
      const cur = document.querySelector("#drift-queue-list .dq-item.is-current");
      cur?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }

  function openDriftQueue() {
    if (state.mode !== "drift" || !state.driftQueue.length) {
      showToast("Start a Drift first to open its playlist");
      return false;
    }
    if (window.innerWidth < 900 && window.XRayUI?.isOpen()) {
      window.XRayUI.close();
    }
    if (state.zen) toggleZen(false);
    clearTimeout(state.hudTimer);
    document.body.classList.remove("hud-hidden", "placard-peek");
    state.driftQueueOpen = true;
    const panel = $("drift-queue-panel");
    const backdrop = $("drift-queue-backdrop");
    if (backdrop) backdrop.classList.remove("hidden");
    if (panel) {
      panel.classList.remove("hidden");
      requestAnimationFrame(() => panel.classList.add("is-open"));
    }
    document.body.classList.add("drift-queue-open");
    renderDriftQueueList();
    syncDriftQueueButtons();
    syncDriftShuffleButtons();
    requestAnimationFrame(() => {
      const cur = document.querySelector("#drift-queue-list .dq-item.is-current");
      if (cur) {
        cur.scrollIntoView({ block: "center", behavior: "auto" });
        if (isRemoteMode()) setTvFocus(cur, { scroll: false });
      }
    });
    return true;
  }

  function closeDriftQueue(opts = {}) {
    if (!state.driftQueueOpen) return false;
    state.driftQueueOpen = false;
    state.driftQueueEditing = false;
    syncDriftQueueEditUI();
    const panel = $("drift-queue-panel");
    const backdrop = $("drift-queue-backdrop");
    if (backdrop) backdrop.classList.add("hidden");
    if (panel) {
      panel.classList.remove("is-open");
      setTimeout(() => {
        if (!state.driftQueueOpen) panel.classList.add("hidden");
      }, 240);
    }
    document.body.classList.remove("drift-queue-open");
    syncDriftQueueButtons();
    if (!state.onHome && !state.atlasOpen) showHud(true);
    if (opts.restoreFocus && isRemoteMode()) {
      const target = isElemFocusable($("btn-drift-queue")) ? $("btn-drift-queue") : $("btn-dock-queue");
      if (target && isElemFocusable(target)) setTvFocus(target, { scroll: false });
    }
    return true;
  }

  function toggleDriftQueue() {
    if (state.driftQueueOpen) closeDriftQueue();
    else openDriftQueue();
  }

  function stopDrift() {
    state.driftTour = null;
    state.driftQueue = [];
    state.driftOriginalQueue = [];
    state.driftShuffled = false;
    state.driftHeld = false;
    state.driftQueueQuery = "";
    state.driftQueueEditing = false;
    syncDriftQueueEditUI();
    state.driftIdx = 0;
    state.driftElapsed = 0;
    state.driftConsecutiveErrors = 0;
    closeDriftQueue();
    $("drift-pill").classList.add("hidden");
    syncDriftQueueButtons();
    syncDriftShuffleButtons();
    syncDriftHoldButton();
  }

  function advanceDrift(delta = 1, quiet = false, opts = {}) {
    if (!state.driftQueue.length) return;
    const len = state.driftQueue.length;
    const step = delta >= 0 ? 1 : -1;
    let chosen = (state.driftIdx + delta + len) % len;
    if (len > 1 && (state.prefs.driftSkipNight || state.prefs.driftSkipOffline || state.prefs.skipFlaggedInDrift)) {
      let skippedNight = 0;
      let found = -1;
      for (let i = 1; i <= len; i++) {
        const candIdx = (state.driftIdx + i * step + len) % len;
        const cand = state.driftQueue[candIdx];
        if (state.prefs.skipFlaggedInDrift && state.flaggedStreams[cand.id]) continue;
        if (state.prefs.driftSkipOffline && isStreamRecentlyOffline(cand.id)) continue;
        if (state.prefs.driftSkipNight && isStreamCurrentlyNight(cand)) { skippedNight++; continue; }
        found = candIdx;
        break;
      }
      if (found >= 0) {
        chosen = found;
      } else if (state.prefs.driftSkipNight && skippedNight > 0) {
        showToast("All stops are currently at night — continuing normally", 2400);
      }
    }
    state.driftIdx = chosen;
    state.driftElapsed = 0;
    state.driftHeld = false;
    syncDriftHoldButton();
    recordDriftProgress();
    tuneStream(state.driftQueue[state.driftIdx], { quiet, skipRecent: true, fromDrift: true });
    updateDriftUI();
    if (!quiet && opts.focusSkip !== false && isRemoteMode() && !state.onHome && !state.atlasOpen && !document.body.classList.contains("hud-hidden")) {
      const skipBtn = $("btn-drift-skip");
      if (skipBtn && isElemFocusable(skipBtn)) {
        setTvFocus(skipBtn, { scroll: false });
      }
    }
  }

  function updateDriftUI() {
    if (state.mode !== "drift" || !state.driftQueue.length || !state.driftTour) return;
    const total = state.prefs.dwellSec;
    const rem = Math.max(0, total - state.driftElapsed);
    const pct = Math.min(1, state.driftElapsed / total);
    const circ = 94.25;
    $("drift-arc").style.strokeDashoffset = (circ * (1 - pct)).toFixed(2);

    const nextS = state.driftQueue[(state.driftIdx + 1) % state.driftQueue.length];
    const m = Math.floor(rem / 60);
    const sec = rem % 60;
    $("drift-name").textContent = `${state.driftTour.name} (${state.driftIdx + 1}/${state.driftQueue.length})`;
    const paused = isCurrentPaused();
    const prefix = state.driftHeld ? "Held • Next: " : paused ? "Paused • Next: " : "Next: ";
    $("drift-next").textContent = `${prefix}${nextS.name}${state.driftHeld ? "" : ` in ${m}:${String(sec).padStart(2, "0")}`}`;
    syncDriftQueueButtons();
    syncDriftHoldButton();
    if (state.driftQueueOpen) {
      const items = document.querySelectorAll("#drift-queue-list .dq-item");
      if (items.length !== state.driftQueue.length) {
        renderDriftQueueList();
      } else {
        $("dq-sub").textContent = `Stop ${state.driftIdx + 1} of ${state.driftQueue.length}`;
        items.forEach((el, i) => {
          const isCur = i === state.driftIdx;
          el.classList.toggle("is-current", isCur);
          const tag = el.querySelector(".dq-now");
          if (isCur && !tag) {
            const sp = document.createElement("span");
            sp.className = "dq-now";
            sp.textContent = "NOW";
            el.appendChild(sp);
          } else if (!isCur && tag) {
            tag.remove();
          }
        });
      }
    }
  }

  function recordCurrentMosaic(nameOverride) {
    const ids = state.mosaicIds.slice(0, 4).filter((id) => state.byId.has(id));
    if (!ids.length) return;
    if (nameOverride) state.mosaicName = nameOverride;
    const label = state.mosaicName || "4-Cam Mosaic";
    recordRecentEntry({
      type: "mosaic",
      id: `mosaic:${[...ids].sort().join("|")}`,
      name: label,
      streamIds: ids,
      layout: state.prefs.mosaicLayout,
    });
  }

  // 2x2 Mosaic Wall Engine
  function startMosaicWall() {
    stopMosaicWall();
    recordCurrentMosaic();
    const grid = $("mosaic-grid");
    grid.className = `mosaic-grid layout-${state.prefs.mosaicLayout}`;
    $("btn-mosaic-grid").classList.toggle("active", state.prefs.mosaicLayout === "grid");
    $("btn-mosaic-focus").classList.toggle("active", state.prefs.mosaicLayout === "focus");

    grid.innerHTML = "";
    state.mosaicPlayers = state.mosaicIds.slice(0, 4).map((sid, idx) => {
      const stream = state.byId.get(sid) || state.streams[idx];
      const tile = document.createElement("div");
      tile.className = `mosaic-tile ${idx === state.mosaicFocusAudio ? "audio-focus" : ""}`;
      const tel = window.ObservatoryMap.getStreamTelemetry(stream);

      tile.innerHTML =
        `<video playsinline webkit-playsinline autoplay crossorigin="anonymous"></video>` +
        `<div class="tile-status">Connecting…</div>` +
        `<div class="mosaic-tile-hud">` +
          `<div class="tile-meta">` +
            `<div class="tile-name">${esc(stream.name)}</div>` +
            `<div class="tile-loc">${esc(stream.location || stream.group)} • ${esc(tel.localTime)}</div>` +
          `</div>` +
          `<div class="tile-actions">` +
            `<button class="tile-btn ${idx === state.mosaicFocusAudio ? "active" : ""}" data-act="audio" title="Focus Audio" aria-label="Focus Audio">` +
              `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>` +
            `</button>` +
            `<button class="tile-btn" data-act="pick" title="Replace Slot ${idx + 1} (${MOSAIC_SLOT_LABELS[idx]})" aria-label="Replace Slot ${idx + 1} (${MOSAIC_SLOT_LABELS[idx]})">` +
              `<svg class="mosaic-slot-ic" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="transform:rotate(${mosaicSlotAngle(idx)}deg)"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><line x1="17.5" y1="14" x2="17.5" y2="21"/><line x1="14" y1="17.5" x2="21" y2="17.5"/></svg>` +
            `</button>` +
            `<button class="tile-btn" data-act="swap" title="Random Stream" aria-label="Random Stream">` +
              `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/></svg>` +
            `</button>` +
            `<button class="tile-btn" data-act="expand" title="Expand to Window" aria-label="Expand">` +
              `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg>` +
            `</button>` +
          `</div>` +
        `</div>`;

      grid.appendChild(tile);

      const vid = tile.querySelector("video");
      const statusEl = tile.querySelector(".tile-status");
      vid.volume = state.userVol;
      vid.muted = !!state.userMuted || idx !== state.mosaicFocusAudio;

      const startTileStream = (targetStream) => {
        if (rec.hls) { try { rec.hls.destroy(); } catch {} rec.hls = null; }
        const oldIframe = tile.querySelector("iframe");
        if (oldIframe) oldIframe.remove();
        const oldShield = tile.querySelector(".embed-shield");
        if (oldShield) oldShield.remove();
        vid.classList.remove("hidden");

        rec.stream = targetStream;
        tile.querySelector(".tile-name").textContent = targetStream.name;
        const t2 = window.ObservatoryMap.getStreamTelemetry(targetStream);
        tile.querySelector(".tile-loc").textContent = `${targetStream.location || targetStream.group} • ${t2.localTime}`;

        if (shouldPreferDirectEmbed(targetStream) && canUseEmbed(targetStream)) {
          vid.classList.add("hidden");
          statusEl.classList.add("hidden");
          const ifr = document.createElement("iframe");
          ifr.style.cssText = "width:100%;height:100%;border:0;";
          ifr.allow = "autoplay; fullscreen; encrypted-media; picture-in-picture";
          const tileMuted = state.userMuted || idx !== state.mosaicFocusAudio;
          if (targetStream.kind === "youtube" && targetStream.video_id) {
            const originParam = /^https?:$/.test(location.protocol) ? `&origin=${encodeURIComponent(location.origin)}` : "";
            ifr.src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(targetStream.video_id)}?autoplay=1&mute=${tileMuted ? 1 : 0}&controls=0&disablekb=1&fs=0&iv_load_policy=3&modestbranding=1&rel=0&playsinline=1&enablejsapi=1${originParam}`;
            tile.insertBefore(ifr, statusEl);
            const shield = document.createElement("div");
            shield.className = "embed-shield";
            shield.setAttribute("aria-hidden", "true");
            tile.insertBefore(shield, statusEl);
          } else {
            const ch = targetStream.url.replace(/\/+$/, "").split("/").pop();
            ifr.src = `https://player.twitch.tv/?channel=${encodeURIComponent(ch)}&parent=${encodeURIComponent(location.hostname || "localhost")}&autoplay=true&muted=${tileMuted}`;
            tile.insertBefore(ifr, statusEl);
          }
          return;
        }

        statusEl.textContent = "Connecting…";
        statusEl.classList.remove("hidden");
        const url = targetStream.url;
        if (!url) {
          statusEl.textContent = "Needs backend HLS";
          return;
        }

        rec.hls = attachHlsToVideo(vid, url, {
          maxBuffer: 10,
          onReady: () => {
            vid.play().catch(() => {});
            statusEl.textContent = "LIVE";
            setTimeout(() => statusEl.classList.add("hidden"), 1500);
          },
          onError: () => {
            statusEl.textContent = "Offline • Click ↻";
            statusEl.classList.remove("hidden");
          },
        });
      };

      const rec = { idx, tile, vid, hls: null, stream, startTileStream };
      tile.addEventListener("click", (e) => {
        if (document.body.classList.contains("hud-hidden") && !e.target.closest("[data-act]")) {
          showHud(true);
          return;
        }
        const btn = e.target.closest("[data-act]");
        if (!btn) {
          clearTimeout(state.hudTimer);
          document.body.classList.add("hud-hidden");
          return;
        }
        showHud(true);
        const act = btn.dataset.act;
        if (act === "audio") {
          state.mosaicFocusAudio = idx;
          state.mosaicPlayers.forEach((p, i) => {
            const muteTile = !!state.userMuted || i !== idx;
            p.vid.volume = state.userVol;
            p.vid.muted = muteTile;
            const ifr = p.tile.querySelector("iframe");
            if (ifr && p.stream?.kind === "youtube") {
              sendMosaicYtCmd(ifr, "setVolume", [Math.round(state.userVol * 100)]);
              sendMosaicYtCmd(ifr, muteTile ? "mute" : "unMute");
            }
            p.tile.classList.toggle("audio-focus", i === idx);
            p.tile.querySelector('[data-act="audio"]').classList.toggle("active", i === idx);
          });
        } else if (act === "pick") {
          openMosaicTilePicker(idx, btn);
        } else if (act === "expand") {
          const s = rec.stream;
          setMode("window", { skipDefaultTune: true });
          tuneStream(s);
        } else if (act === "swap") {
          const pool = state.streams.filter((s) => s.cadence === "24/7" && !state.mosaicIds.includes(s.id));
          const pick = pool[Math.floor(Math.random() * pool.length)] || state.streams[0];
          state.mosaicIds[idx] = pick.id;
          saveJSON(STORAGE.MOSAIC, state.mosaicIds);
          state.mosaicName = "Custom Mosaic";
          recordCurrentMosaic();
          startTileStream(pick);
        }
      });
      tile.addEventListener("dblclick", (e) => {
        if (e.target.closest("[data-act]")) return;
        const s = rec.stream;
        setMode("window", { skipDefaultTune: true });
        tuneStream(s);
      });

      startTileStream(stream);
      return rec;
    });
  }

  function stopMosaicWall() {
    for (const p of state.mosaicPlayers) {
      if (p.hls) { try { p.hls.destroy(); } catch {} }
      if (p.vid) { p.vid.pause(); p.vid.removeAttribute("src"); p.vid.load(); }
    }
    state.mosaicPlayers = [];
    $("mosaic-grid").innerHTML = "";
  }

  function applyMosaicPreset(preset) {
    let ids = [];
    let label = "4-Cam Mosaic";
    if (preset === "earth") {
      ids = ["space.sen.iss4k", "volc.usgs.kilauea_v1", "wild.africam.tembe", "ocean.coral_city"];
      label = "Earth Matrix Wall";
    } else if (preset === "ocean") {
      ids = state.streams.filter((s) => s.group === "Ocean & Aquariums" && s.cadence === "24/7").slice(0, 4).map((s) => s.id);
      label = "Oceans Wall";
    } else if (preset === "volcano") {
      ids = state.streams.filter((s) => s.group === "Volcanoes & Geology" && s.cadence === "24/7").slice(0, 4).map((s) => s.id);
      label = "Volcanoes Wall";
    } else if (preset === "sta") {
      ids = state.streams.filter((s) => s.group.startsWith("St. Augustine")).slice(0, 4).map((s) => s.id);
      label = "St. Augustine Wall";
    }
    state.mosaicName = label;
    const valid = ids.filter((id) => state.byId.has(id));
    while (valid.length < 4 && state.streams.length) {
      const cand = state.streams[valid.length];
      if (!valid.includes(cand.id)) valid.push(cand.id);
    }
    state.mosaicIds = valid.slice(0, 4);
    saveJSON(STORAGE.MOSAIC, state.mosaicIds);
    startMosaicWall();
  }

  const MOSAIC_SLOT_ANGLES = [180, 270, 90, 0]; // TL, TR, BL, BR (SVG default + is bottom-right)
  const MOSAIC_SLOT_LABELS = ["Top-Left", "Top-Right", "Bottom-Left", "Bottom-Right"];

  function mosaicSlotAngle(slot = state.mosaicNextSlot % 4) {
    return MOSAIC_SLOT_ANGLES[((slot % 4) + 4) % 4];
  }

  function mosaicSlotTooltip(slot = state.mosaicNextSlot % 4) {
    const idx = ((slot % 4) + 4) % 4;
    return `Pin to Mosaic Wall Slot ${idx + 1} (${MOSAIC_SLOT_LABELS[idx]})`;
  }

  function syncMosaicSlotIcons() {
    const slot = ((state.mosaicNextSlot % 4) + 4) % 4;
    const deg = mosaicSlotAngle(slot);
    const tip = mosaicSlotTooltip(slot);
    const topBtn = $("btn-add-mosaic");
    if (topBtn) {
      topBtn.title = tip;
      topBtn.setAttribute("aria-label", tip);
      const ic = topBtn.querySelector("svg");
      if (ic) {
        ic.classList.add("mosaic-slot-ic");
        ic.style.transform = `rotate(${deg}deg)`;
      }
    }
    document.querySelectorAll("[data-hero-mosaic]").forEach((btn) => {
      btn.title = tip;
      btn.setAttribute("aria-label", tip);
      const ic = btn.querySelector("svg");
      if (ic) {
        ic.classList.add("mosaic-slot-ic");
        ic.style.transform = `rotate(${deg}deg)`;
      }
    });
  }

  let mosaicReadyTimer = null;

  function hideMosaicReadyPrompt() {
    clearTimeout(mosaicReadyTimer);
    mosaicReadyTimer = null;
    const el = $("mosaic-ready-prompt");
    if (el) el.classList.add("hidden");
  }

  function showMosaicReadyPrompt(lastStream) {
    const el = $("mosaic-ready-prompt");
    if (!el) return;
    const t = $("toast");
    if (t) {
      clearTimeout(t._t);
      t.classList.add("hidden");
    }
    const sub = $("mrp-sub");
    if (sub) {
      sub.textContent = lastStream
        ? `Slot 4 set to "${lastStream.name}". Launch now?`
        : "All 4 slots filled. Launch your Mosaic Wall now?";
    }
    el.classList.remove("hidden");
    clearTimeout(mosaicReadyTimer);
    mosaicReadyTimer = setTimeout(hideMosaicReadyPrompt, 12000);
    if (isRemoteMode()) {
      const startBtn = $("btn-mrp-start");
      if (startBtn) setTvFocus(startBtn, { scroll: false });
    }
  }

  function pinToMosaic(stream, opts = {}) {
    if (!stream) return;
    const slot = state.mosaicNextSlot % 4;
    state.mosaicNextSlot = (state.mosaicNextSlot + 1) % 4;
    state.mosaicIds[slot] = stream.id;
    saveJSON(STORAGE.MOSAIC, state.mosaicIds);
    syncMosaicSlotIcons();
    if (slot === 3 && !opts.skipPrompt && state.mode !== "mosaic") {
      showMosaicReadyPrompt(stream);
    } else {
      showToast(`Pinned "${stream.name}" to Wall Slot ${slot + 1} (${MOSAIC_SLOT_LABELS[slot]})`);
    }
  }

  // ---------------------------------------------------------------------------
  // Atlas Overlay (Portals Gallery + Interactive Map + Expeditions)
  // ---------------------------------------------------------------------------
  function openAtlas(tab, opts = {}) {
    if (state.driftQueueOpen) closeDriftQueue();
    if (!opts.preserveOrigin) {
      state.atlasOpenedFromHome = !!state.onHome;
      state.lastAtlasTrigger = state.tvFocusEl || document.activeElement;
    }
    if (!opts.preserveSelection) {
      state.mapSelection = { clusterKey: null, streamId: null, addMenuOpen: false };
    }
    state.atlasOpen = true;
    closePopovers();
    $("atlas").classList.remove("hidden");
    if (!state.onHome) showHud(false);
    if (tab) switchAtlasTab(tab);
    else renderAtlasActiveTab();
    requestAnimationFrame(syncAllRailButtons);
    if (!opts.skipDefaultFocus && isRemoteMode()) {
      const target = document.querySelector(".atlas-tab.active") || getScopeCandidates($("atlas"))[0];
      if (target) setTvFocus(target, { scroll: false });
    }
  }

  function closeAtlas(opts = {}) {
    const restoreEl = state.lastAtlasTrigger;
    state.atlasOpen = false;
    state.lastAtlasTrigger = null;
    if (window.ObservatoryMap) window.ObservatoryMap.hideCallout($("view-map"));
    if (!opts.keepSelection) {
      state.mapSelection = { clusterKey: null, streamId: null, addMenuOpen: false };
    }
    $("atlas").classList.add("hidden");
    if (!opts.fromHome && !opts.keepSelection && !state.onHome) showHud(true);
    if (!opts.fromHome && !opts.keepSelection && isRemoteMode() && restoreEl && isElemFocusable(restoreEl)) {
      setTvFocus(restoreEl, { scroll: false });
    }
  }

  function switchAtlasTab(tab) {
    state.atlasTab = tab;
    document.querySelectorAll(".atlas-tab").forEach((b) => {
      b.classList.toggle("active", b.dataset.tab === tab);
    });
    $("atlas-filters").classList.toggle("hidden", tab !== "portals");
    $("view-portals").classList.toggle("hidden", tab !== "portals");
    $("view-map").classList.toggle("hidden", tab !== "map");
    $("view-expeditions").classList.toggle("hidden", tab !== "expeditions");
    renderAtlasActiveTab();
  }

  function filteredStreams() {
    const q = state.search.trim().toLowerCase();
    const now = new Date();
    const base = state.streams.filter((s) => {
      if (state.selectedGroup !== "ALL" && s.group !== state.selectedGroup) return false;
      if (state.only24x7 && s.cadence !== "24/7") return false;
      if (state.solarFilter === "fav" && !state.favorites.has(s.id)) return false;
      if (state.solarFilter === "flagged" && !state.flaggedStreams[s.id]) return false;
      if (state.solarFilter === "day" || state.solarFilter === "night") {
        const tel = window.ObservatoryMap.getStreamTelemetry(s, now);
        if (state.solarFilter === "day" && tel.phase !== "day" && tel.phase !== "golden") return false;
        if (state.solarFilter === "night" && tel.phase !== "night" && tel.phase !== "twilight") return false;
      }
      if (q) {
        const hay = `${s.name} ${s.group} ${s.location} ${s.description} ${s.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (state.selectedGroup === "ALL" && !q) {
      // Interleave streams across groups in curated order so All Realms feels rich immediately
      const buckets = new Map();
      for (const g of state.groups) buckets.set(g.name, []);
      for (const s of base) {
        if (!buckets.has(s.group)) buckets.set(s.group, []);
        buckets.get(s.group).push(s);
      }
      const out = [];
      let added = true;
      while (added) {
        added = false;
        for (const arr of buckets.values()) {
          if (arr.length) {
            out.push(arr.shift());
            added = true;
          }
        }
      }
      return out;
    }
    return base;
  }

  function renderAtlasActiveTab() {
    if (state.atlasTab === "portals") renderPortalsGrid();
    else if (state.atlasTab === "map") renderWorldMap();
    else if (state.atlasTab === "expeditions") renderExpeditions();
  }

  function renderBiomeRibbon() {
    const el = $("biome-ribbon");
    const chips = [
      { id: "ALL", label: "All Realms", count: state.streams.length, col: "#38bdf8" },
      ...state.groups.map((g) => ({
        id: g.name,
        label: g.name,
        count: g.count,
        col: realmColor(g.name),
      })),
    ];
    el.innerHTML = chips.map((c) => (
      `<button class="biome-chip ${state.selectedGroup === c.id ? "active" : ""}" data-group="${esc(c.id)}" style="--chip-col:${c.col}">` +
        `<i></i><span>${esc(c.label)}</span><span class="cnt">${c.count}</span>` +
      `</button>`
    )).join("");
    requestAnimationFrame(syncAllRailButtons);
  }

  function syncAtlasFooterDrift() {
    const footDrift = $("btn-atlas-footer-drift");
    if (!footDrift) return;
    if (state.atlasTab === "portals") {
      const list = filteredStreams();
      if (list.length && (state.selectedGroup !== "ALL" || state.solarFilter !== "all" || state.only24x7 || state.search.trim())) {
        footDrift.textContent = `↻ Drift ${list.length}`;
        return;
      }
    } else if (state.atlasTab === "map") {
      const mapList = filteredStreams();
      const base = mapList.length ? mapList : state.streams;
      const regionStreams = window.ObservatoryMap.getStreamsInRegion(base, state.mapRegion);
      const isFiltered = state.mapRegion !== "globe" || state.selectedGroup !== "ALL" || state.solarFilter !== "all" || state.only24x7 || state.search.trim();
      if (regionStreams.length && isFiltered) {
        footDrift.textContent = `↻ Drift ${regionStreams.length}`;
        return;
      }
    }
    footDrift.textContent = "↻ World Drift";
  }

  function renderPortalsGrid() {
    const list = filteredStreams();
    const cntEl = $("filter-result-count");
    if (cntEl) cntEl.textContent = `${list.length} window${list.length === 1 ? "" : "s"}`;
    const driftBtn = $("btn-atlas-drift");
    if (driftBtn) {
      driftBtn.classList.toggle("hidden", list.length === 0);
      driftBtn.textContent = `▶ Drift ${list.length}`;
      const meta = describeAtlasDrift();
      driftBtn.title = `Start ${meta.label} (${list.length} camera${list.length === 1 ? "" : "s"})`;
    }
    syncAtlasFooterDrift();
    const grid = $("portal-grid");
    if (!list.length) {
      grid.innerHTML = `<div style="padding:40px;color:var(--text-dim)">No live windows match your filters.</div>`;
      return;
    }
    const now = new Date();
    grid.innerHTML = list.map((s) => {
      const col = realmColor(s.group);
      const isFav = state.favorites.has(s.id);
      const isLive = state.current && state.current.id === s.id;
      const tel = window.ObservatoryMap.getStreamTelemetry(s, now);
      const icon = tel.icon === "moon" ? "☽" : tel.icon === "orbit" ? "◎" : tel.icon === "twilight" ? "◐" : "☀";
      const media = s.logo
        ? `<img src="${esc(s.logo)}" alt="" loading="lazy" onload="this.classList.add('loaded')" onerror="this.style.display='none';this.nextElementSibling.classList.remove('hidden')" />` +
          `<div class="portal-fallback-art hidden">${esc(s.group)}</div>`
        : `<div class="portal-fallback-art">${esc(s.group)}</div>`;

      return (
        `<article class="portal-card ${isLive ? "is-live" : ""}" data-id="${esc(s.id)}" style="--card-col:${col}" tabindex="0">` +
          `<div class="portal-media">` +
            media +
            `<div class="portal-scrim"></div>` +
            `<div class="portal-top">` +
              `<span class="p-badge">${icon} ${esc(tel.localTime)}</span>` +
              `<div class="p-actions">` +
                (state.flaggedStreams[s.id] ? `<span class="p-flag-badge">${esc(getFlagBadgeLabel(state.flaggedStreams[s.id]))}</span>` : "") +
                (isStreamRecentlyOffline(s.id) ? `<span class="p-offline-badge">OFFLINE?</span>` : "") +
                `<span class="p-badge">${esc(s.cadence || "24/7")}</span>` +
                `<button class="p-mini-btn" data-pin="${esc(s.id)}" title="Pin to 2×2 Mosaic Wall">+</button>` +
                `<button class="p-mini-btn ${isFav ? "fav-on" : ""}" data-fav="${esc(s.id)}" title="Bookmark">★</button>` +
              `</div>` +
            `</div>` +
          `</div>` +
          `<div class="portal-info">` +
            `<div class="portal-realm">${esc(s.group)}</div>` +
            `<div class="portal-name">${esc(s.name)}</div>` +
            `<div class="portal-loc">${esc(s.location || s.source_label)}</div>` +
          `</div>` +
          `<div class="p-card-mob-actions">` +
            `<button class="p-mini-btn ${isFav ? "fav-on" : ""}" data-fav="${esc(s.id)}" aria-label="Bookmark">★</button>` +
            `<button class="p-mini-btn" data-pin="${esc(s.id)}" aria-label="Pin to Wall">+</button>` +
          `</div>` +
        `</article>`
      );
    }).join("");
  }

  function buildMapInfoPanelHtml(cluster, now) {
    if (!cluster) return "";
    const selStream = state.mapSelection.streamId
      ? cluster.streams.find((s) => s.id === state.mapSelection.streamId)
      : (cluster.streams.length === 1 ? cluster.streams[0] : null);

    // Single-stream rich detail view
    if (selStream) {
      const tel = window.ObservatoryMap.getStreamTelemetry(selStream, now);
      const isFav = state.favorites.has(selStream.id);
      const coords = window.ObservatoryMap.formatCoords(selStream.geo);
      const matchTours = state.tours.filter((t) => (t.stream_ids || []).includes(selStream.id));
      const col = realmColor(selStream.group);
      const canGoBack = cluster.streams.length > 1;
      const menuOpen = !!state.mapSelection.addMenuOpen;
      const driftLabel = matchTours.length ? `Start "${matchTours[0].name}"` : "Add / Start a Drift…";
      return (
        `<div class="mip-head">` +
          (canGoBack
            ? `<button class="mip-back-btn" id="mip-back-cluster" type="button">‹ All ${cluster.streams.length} at site</button>`
            : `<span class="mip-kicker">${esc(selStream.group)}</span>`) +
          `<button class="clear-x" id="mp-close" type="button" aria-label="Close panel">&times;</button>` +
        `</div>` +
        `<div class="mip-hero" style="--mip-col:${col}">` +
          (selStream.logo
            ? `<img src="${esc(selStream.logo)}" alt="" loading="lazy" onerror="this.remove()" />`
            : `<div class="mip-hero-ph">${esc(selStream.group)}</div>`) +
          `<div class="mip-hero-scrim"></div>` +
          `<div class="mip-hero-badges">` +
            `<span class="mip-badge phase-${tel.phase}">${esc(tel.label)}</span>` +
            `<span class="mip-badge time">${esc(tel.localTime)}</span>` +
          `</div>` +
        `</div>` +
        `<div class="mip-body">` +
          `<h3 class="mip-title">${esc(selStream.name)}</h3>` +
          `<div class="mip-sub">${esc(selStream.location || selStream.group)}</div>` +
          `<div class="mip-actions">` +
            `<button class="cta-primary mip-watch-btn" id="mip-watch" type="button">Watch Now</button>` +
            `<button class="cta-glass mip-add-btn ${menuOpen ? "active" : ""}" id="mip-add-toggle" type="button" aria-expanded="${menuOpen ? "true" : "false"}">Add to… ${menuOpen ? "▴" : "▾"}</button>` +
          `</div>` +
          `<div class="mip-add-menu ${menuOpen ? "" : "hidden"}" id="mip-add-menu">` +
            `<button class="mip-menu-item ${isFav ? "is-on" : ""}" data-mip-act="fav" type="button">` +
              `<span>${isFav ? "★ Saved in My List" : "☆ Add to My List"}</span>` +
              `<small>${isFav ? "Remove" : "Favorites"}</small>` +
            `</button>` +
            `<button class="mip-menu-item" data-mip-act="pin" type="button">` +
              `<span>+ Add to Next Mosaic Slot</span>` +
              `<small>Slot ${(state.mosaicNextSlot % 4) + 1} of 4</small>` +
            `</button>` +
            `<button class="mip-menu-item" data-mip-act="mosaic-build" type="button">` +
              `<span>⊞ Build 4-Cam Mosaic…</span>` +
              `<small>Lock in Slot 1</small>` +
            `</button>` +
            `<button class="mip-menu-item" data-mip-act="drift" type="button">` +
              `<span>↻ ${esc(driftLabel)}</span>` +
              `<small>${matchTours.length ? "Join tour" : "Pick drift"}</small>` +
            `</button>` +
            `<button class="mip-menu-item" data-mip-act="share" type="button">` +
              `<span>↗ Copy Share Link</span>` +
              `<small>Direct cam URL</small>` +
            `</button>` +
          `</div>` +
          `<div class="mip-meta-grid">` +
            `<div><span class="mip-meta-k">Category</span><strong>${esc(selStream.group)}</strong></div>` +
            `<div><span class="mip-meta-k">Schedule</span><strong>${esc(selStream.cadence || "24/7")}</strong></div>` +
            (coords ? `<div class="span-2"><span class="mip-meta-k">Coordinates</span><strong>${esc(coords)}</strong></div>` : "") +
          `</div>` +
          (selStream.description ? `<p class="mip-desc">${esc(selStream.description)}</p>` : "") +
        `</div>`
      );
    }

    // Multi-stream cluster list view
    const primary = cluster.streams[0];
    const tel = window.ObservatoryMap.getStreamTelemetry(primary, now);
    const coords = window.ObservatoryMap.formatCoords(primary.geo);
    const title = cluster.orbit
      ? `Orbit & Global (${cluster.streams.length})`
      : `${primary.location || primary.group}`;
    return (
      `<div class="mip-head">` +
        `<div>` +
          `<div class="mip-cluster-title">${esc(title)}</div>` +
          `<div class="mip-cluster-sub">${cluster.streams.length} live streams • ${esc(tel.localTime)}${coords ? ` • ${esc(coords)}` : ""}</div>` +
        `</div>` +
        `<button class="clear-x" id="mp-close" type="button" aria-label="Close panel">&times;</button>` +
      `</div>` +
      `<div class="mip-cluster-actions">` +
        `<button class="cta-primary sm" id="mip-cluster-drift" type="button">Drift ${cluster.streams.length}</button>` +
        `<button class="cta-glass sm" id="mip-cluster-mosaic" type="button">Mosaic Top ${Math.min(4, cluster.streams.length)}</button>` +
      `</div>` +
      `<div class="mp-list">` +
        cluster.streams.map((s) => {
          const st = window.ObservatoryMap.getStreamTelemetry(s, now);
          const col = realmColor(s.group);
          return (
            `<div class="mp-item" data-id="${esc(s.id)}">` +
              `<button class="mp-item-main" data-mip-pick="${esc(s.id)}" type="button">` +
                `<div class="mp-thumb" style="--mip-col:${col}">` +
                  (s.logo ? `<img src="${esc(s.logo)}" alt="" loading="lazy" onerror="this.remove()" />` : ``) +
                  `<i class="mp-phase-dot phase-${st.phase}"></i>` +
                `</div>` +
                `<div class="mp-item-copy">` +
                  `<div class="mp-item-title">${esc(s.name)}</div>` +
                  `<div class="mp-item-sub">${esc(s.group)} • ${esc(st.localTime)}</div>` +
                `</div>` +
              `</button>` +
              `<button class="mip-quick-watch" data-watch="${esc(s.id)}" type="button" title="Watch Now">▶</button>` +
            `</div>`
          );
        }).join("") +
      `</div>`
    );
  }

  function renderWorldMap() {
    const mapStreams = filteredStreams();
    const list = mapStreams.length ? mapStreams : state.streams;
    syncAtlasFooterDrift();
    const clusters = window.ObservatoryMap.clusterStreams(list);
    const activeCluster = state.mapSelection.clusterKey
      ? clusters.find((c) => c.key === state.mapSelection.clusterKey) || null
      : null;
    if (state.mapSelection.clusterKey && !activeCluster) {
      state.mapSelection = { clusterKey: null, streamId: null, addMenuOpen: false };
    }
    const now = new Date();
    const infoPanelHtml = activeCluster ? buildMapInfoPanelHtml(activeCluster, now) : "";

    const curSelCluster = state.mapSelection.clusterKey;
    const bindMapInfoPanel = (panel, activeCluster) => {
      if (!panel) return;
      const closeBtn = panel.querySelector("#mp-close");
      if (closeBtn) {
        closeBtn.onclick = () => {
          const prevKey = state.mapSelection.clusterKey;
          state.mapSelection = { clusterKey: null, streamId: null, addMenuOpen: false };
          renderWorldMap();
          if (isRemoteMode() && prevKey) {
            const pin = document.querySelector(`#view-map .map-pin[data-cluster="${CSS.escape(prevKey)}"]`);
            if (pin) setTvFocus(pin, { scroll: false });
          }
        };
      }
      const backBtn = panel.querySelector("#mip-back-cluster");
      if (backBtn) {
        backBtn.onclick = () => {
          state.mapSelection.streamId = null;
          state.mapSelection.addMenuOpen = false;
          panel.innerHTML = buildMapInfoPanelHtml(activeCluster, new Date());
          bindMapInfoPanel(panel, activeCluster);
          if (isRemoteMode()) {
            const first = panel.querySelector("[data-mip-pick]");
            if (first) setTvFocus(first, { scroll: false });
          }
        };
      }
      const curStream = activeCluster && (
        (state.mapSelection.streamId && state.byId.get(state.mapSelection.streamId))
        || (activeCluster.streams.length === 1 ? activeCluster.streams[0] : null)
      );
      const watchBtn = panel.querySelector("#mip-watch");
      if (watchBtn && curStream) {
        watchBtn.onclick = () => {
          captureWatchOrigin("map");
          closeAtlas({ keepSelection: true });
          tuneStream(curStream);
        };
      }
      const addToggle = panel.querySelector("#mip-add-toggle");
      if (addToggle) {
        addToggle.onclick = () => {
          state.mapSelection.addMenuOpen = !state.mapSelection.addMenuOpen;
          panel.innerHTML = buildMapInfoPanelHtml(activeCluster, new Date());
          bindMapInfoPanel(panel, activeCluster);
          if (isRemoteMode()) {
            const focusEl = state.mapSelection.addMenuOpen
              ? panel.querySelector(".mip-menu-item")
              : panel.querySelector("#mip-add-toggle");
            if (focusEl) setTvFocus(focusEl, { scroll: false });
          }
        };
      }
      panel.querySelectorAll("[data-mip-act]").forEach((btn) => {
        btn.onclick = () => {
          if (!curStream) return;
          const act = btn.dataset.mipAct;
          if (act === "fav") {
            toggleFavorite(curStream.id);
            showToast(state.favorites.has(curStream.id) ? `Added "${curStream.name}" to My List` : `Removed "${curStream.name}" from My List`);
            panel.innerHTML = buildMapInfoPanelHtml(activeCluster, new Date());
            bindMapInfoPanel(panel, activeCluster);
            if (isRemoteMode()) {
              const again = panel.querySelector('[data-mip-act="fav"]');
              if (again) setTvFocus(again, { scroll: false });
            }
          } else if (act === "pin") {
            pinToMosaic(curStream);
            panel.innerHTML = buildMapInfoPanelHtml(activeCluster, new Date());
            bindMapInfoPanel(panel, activeCluster);
            if (isRemoteMode()) {
              const again = panel.querySelector('[data-mip-act="pin"]');
              if (again) setTvFocus(again, { scroll: false });
            }
          } else if (act === "mosaic-build") {
            captureWatchOrigin("map");
            closeAtlas({ keepSelection: true });
            openMosaicBuilder(curStream);
          } else if (act === "drift") {
            const matchTour = state.tours.find((t) => (t.stream_ids || []).includes(curStream.id));
            captureWatchOrigin("map");
            closeAtlas({ keepSelection: true });
            if (matchTour) startExpedition(matchTour, { startStreamId: curStream.id });
            else openDriftPicker(curStream);
          } else if (act === "share") {
            shareStream(curStream);
          }
        };
      });
      const clDrift = panel.querySelector("#mip-cluster-drift");
      if (clDrift && activeCluster) {
        clDrift.onclick = () => {
          const label = activeCluster.orbit ? "Orbit & Global Drift" : `${activeCluster.streams[0].location || activeCluster.streams[0].group} Drift`;
          captureWatchOrigin("map");
          closeAtlas({ keepSelection: true });
          startCustomDrift(activeCluster.streams, label, null, { startIdx: 0 });
        };
      }
      const clMosaic = panel.querySelector("#mip-cluster-mosaic");
      if (clMosaic && activeCluster) {
        clMosaic.onclick = () => {
          const picked = activeCluster.streams.slice(0, 4).map((s) => s.id);
          while (picked.length < 4) picked.push(picked[0]);
          state.mosaicIds = picked;
          state.mosaicName = activeCluster.orbit ? "Orbit & Global Wall" : `${activeCluster.streams[0].location || activeCluster.streams[0].group} Wall`;
          saveJSON(STORAGE.MOSAIC, state.mosaicIds);
          captureWatchOrigin("map");
          closeAtlas({ keepSelection: true });
          setMode("mosaic");
        };
      }
      panel.querySelectorAll("[data-mip-pick]").forEach((btn) => {
        btn.onclick = () => {
          state.mapSelection.streamId = btn.dataset.mipPick;
          state.mapSelection.addMenuOpen = false;
          panel.innerHTML = buildMapInfoPanelHtml(activeCluster, new Date());
          bindMapInfoPanel(panel, activeCluster);
          if (isRemoteMode()) {
            const wb = panel.querySelector("#mip-watch");
            if (wb) setTvFocus(wb, { scroll: false });
          }
        };
      });
      panel.querySelectorAll("[data-watch]").forEach((btn) => {
        btn.onclick = () => {
          const s = state.byId.get(btn.dataset.watch);
          if (s) {
            captureWatchOrigin("map");
            closeAtlas({ keepSelection: true });
            tuneStream(s);
          }
        };
      });
    };
    window.__natflixBindMapPanel = bindMapInfoPanel;

    window.ObservatoryMap.renderInto($("view-map"), list, {
      activeId: state.current ? state.current.id : null,
      selectedClusterKey: curSelCluster,
      realmColorFn: realmColor,
      region: state.mapRegion,
      infoPanelOpen: !!activeCluster,
      infoPanelHtml,
      onChangeRegion: (reg) => {
        state.mapRegion = reg;
        renderWorldMap();
      },
      onDriftRegion: (regionStreams, activeReg) => {
        if (!regionStreams || !regionStreams.length) return;
        const base = describeAtlasDrift();
        const label = activeReg && activeReg.id !== "globe"
          ? `${activeReg.label} • ${base.label}`
          : base.label;
        const slug = `${activeReg?.id || "globe"}:${base.tourId}`;
        captureWatchOrigin("map");
        closeAtlas({ keepSelection: true });
        startDriftFromQueue(regionStreams, label, `map:${slug}`);
      },
      onClearSelection: () => {
        state.mapSelection = { clusterKey: null, streamId: null, addMenuOpen: false };
        renderWorldMap();
      },
      onPreviewCluster: (cluster) => {
        // When Info Panel is already open, live-update it in place while keeping D-pad focus on the map pins!
        if (!state.mapSelection.clusterKey) return;
        const panel = $("view-map").querySelector("#map-popover");
        if (!panel || panel.classList.contains("hidden")) return;
        if (state.mapSelection.clusterKey === cluster.key) return;
        state.mapSelection = {
          clusterKey: cluster.key,
          streamId: cluster.streams.length === 1 ? cluster.streams[0].id : null,
          addMenuOpen: false,
        };
        window.ObservatoryMap.updatePinSelection($("view-map"), cluster.key);
        panel.innerHTML = buildMapInfoPanelHtml(cluster, new Date());
        bindMapInfoPanel(panel, cluster);
      },
      onSelectCluster: (cluster) => {
        const panelAlreadyOpen = !!state.mapSelection.clusterKey && !$("view-map").querySelector("#map-popover")?.classList.contains("hidden");
        state.mapSelection = {
          clusterKey: cluster.key,
          streamId: cluster.streams.length === 1 ? cluster.streams[0].id : null,
          addMenuOpen: false,
        };
        if (panelAlreadyOpen) {
          const panel = $("view-map").querySelector("#map-popover");
          window.ObservatoryMap.updatePinSelection($("view-map"), cluster.key);
          panel.innerHTML = buildMapInfoPanelHtml(cluster, new Date());
          bindMapInfoPanel(panel, cluster);
        } else {
          renderWorldMap();
        }
        if (isRemoteMode()) {
          const target = document.querySelector("#view-map #mip-watch")
            || document.querySelector("#view-map [data-mip-pick]")
            || document.querySelector("#view-map #mp-close");
          if (target) setTvFocus(target, { scroll: false });
        }
      },
      onBindPanel: (panel) => bindMapInfoPanel(panel, activeCluster),
    });
  }

  function renderExpeditions() {
    syncAtlasFooterDrift();
    const grid = $("expedition-grid");
    const customCards = getAllSavedDrifts().map((cd) => {
      const sampleCams = cd.stream_ids.map((id) => state.byId.get(id)).filter(Boolean).slice(0, 3);
      const tilesHtml = sampleCams.map((cam) => {
        const col = realmColor(cam.group);
        return (
          `<div class="exp-tile" style="--exp-col:${col}">` +
            `<span class="exp-tile-label">${esc(cam.name)}</span>` +
            (cam.logo ? `<img src="${esc(cam.logo)}" alt="" loading="lazy" onload="this.classList.add('loaded')" onerror="this.remove()" />` : "") +
          `</div>`
        );
      }).join("");
      return (
        `<article class="exp-card">` +
          `<div class="exp-collage">${tilesHtml}</div>` +
          `<div class="exp-body">` +
            `<div class="exp-tag">SAVED CUSTOM DRIFT • ${cd.stream_ids.length} LIVE CAMERAS</div>` +
            `<h3>${esc(cd.name)}</h3>` +
            `<p>Your saved drift playlist.</p>` +
            `<div class="exp-actions">` +
              `<button class="cta-primary" data-exp-custom="${esc(cd.id)}">Begin Drift</button>` +
              `<button class="cta-glass" data-exp-edit-custom="${esc(cd.id)}" type="button">Edit</button>` +
              `<button class="exp-del-btn" data-exp-del-custom="${esc(cd.id)}" type="button" title="Delete saved drift">Delete</button>` +
            `</div>` +
          `</div>` +
        `</article>`
      );
    }).join("");
    grid.innerHTML = customCards + state.tours.map((t) => {
      const sampleCams = (t.stream_ids || [])
        .map((id) => state.byId.get(id))
        .filter(Boolean)
        .slice(0, 3);
      const tilesHtml = sampleCams.map((cam) => {
        const col = realmColor(cam.group);
        return (
          `<div class="exp-tile" style="--exp-col:${col}">` +
            `<span class="exp-tile-label">${esc(cam.name)}</span>` +
            (cam.logo ? `<img src="${esc(cam.logo)}" alt="" loading="lazy" onload="this.classList.add('loaded')" onerror="this.remove()" />` : "") +
          `</div>`
        );
      }).join("");
      return (
        `<article class="exp-card">` +
          `<div class="exp-collage">${tilesHtml}</div>` +
          `<div class="exp-body">` +
            `<div class="exp-tag">${esc(t.category)} • ${(t.stream_ids || []).length} LIVE CAMERAS</div>` +
            `<h3>${esc(t.name)}</h3>` +
            `<p>${esc(t.description)}</p>` +
            `<div class="exp-actions">` +
              `<button class="cta-primary" data-exp-drift="${esc(t.id)}">Begin Drift</button>` +
              `<button class="cta-glass" data-exp-mosaic="${esc(t.id)}">Open 4-Cam Wall</button>` +
              `<button class="cta-glass" data-share-tour="${esc(t.id)}" type="button">Share Link</button>` +
              `<button class="cta-glass" data-exp-edit="${esc(t.id)}" type="button">Edit</button>` +
            `</div>` +
          `</div>` +
        `</article>`
      );
    }).join("");
  }

  // ---------------------------------------------------------------------------
  // Visual & Soundscape Preferences
  // ---------------------------------------------------------------------------
  function applyVisualPrefs() {
    const b = document.body;
    b.classList.remove("fit-contain", "fit-cover", "fit-gallery", "tone-natural", "tone-cinema", "tone-nightboost");
    b.classList.add(`fit-${state.prefs.fit}`, `tone-${state.prefs.tone}`);
    b.classList.toggle("ambilight-on", !!state.prefs.ambilight);
    b.classList.toggle("home-compact", state.prefs.homeDensity === "compact");
    b.classList.toggle("hide-card-badges", !state.prefs.showCardBadges);

    if (state.prefs.uiModeOverride === "tv") {
      b.classList.add("is-tv-app", "remote-nav");
    } else if (state.prefs.uiModeOverride === "standard") {
      b.classList.remove("is-tv-app");
    } else {
      b.classList.toggle("is-tv-app", isTvUA);
    }

    if ($("hero-stage-wrap")) $("hero-stage-wrap").classList.toggle("hidden", !state.prefs.homeShowHero);
    if ($("welcome-realms")) $("welcome-realms").classList.toggle("hidden", !state.prefs.homeShowRealms);

    if ($("chk-ambilight")) $("chk-ambilight").checked = !!state.prefs.ambilight;
    if ($("chk-hero-rotate")) $("chk-hero-rotate").checked = !!state.prefs.heroAutoRotate;
    if ($("chk-card-badges")) $("chk-card-badges").checked = !!state.prefs.showCardBadges;
    if ($("chk-start-unmuted")) $("chk-start-unmuted").checked = !state.userMuted;
    if ($("chk-drift-skip")) $("chk-drift-skip").checked = !!state.prefs.driftSkipOffline;
    if ($("chk-drift-skip-night")) $("chk-drift-skip-night").checked = !!state.prefs.driftSkipNight;
    if ($("btn-dq-skip-night")) $("btn-dq-skip-night").classList.toggle("is-active", !!state.prefs.driftSkipNight);
    if ($("chk-peek-skip")) $("chk-peek-skip").checked = !!state.prefs.peekOnSkip;
    if ($("chk-xray-beta")) $("chk-xray-beta").checked = !!state.prefs.xrayBetaEnabled;
    if ($("chk-xray-autoload")) $("chk-xray-autoload").checked = state.prefs.xrayAutoLoad !== false;
    window.XRayUI?.syncPrefs();

    document.querySelectorAll("#seg-fit .seg-btn").forEach((el) => el.classList.toggle("active", el.dataset.fit === state.prefs.fit));
    document.querySelectorAll("#seg-tone .seg-btn").forEach((el) => el.classList.toggle("active", el.dataset.tone === state.prefs.tone));
    document.querySelectorAll("#seg-dwell .seg-btn").forEach((el) => el.classList.toggle("active", Number(el.dataset.sec) === state.prefs.dwellSec));
    document.querySelectorAll("#seg-mosaic-default .seg-btn").forEach((el) => el.classList.toggle("active", el.dataset.mlayout === state.prefs.mosaicLayout));
    document.querySelectorAll("#seg-launch .seg-btn").forEach((el) => el.classList.toggle("active", el.dataset.launch === state.prefs.defaultLaunch));
    document.querySelectorAll("#seg-density .seg-btn").forEach((el) => el.classList.toggle("active", el.dataset.density === state.prefs.homeDensity));
    document.querySelectorAll("#seg-hud-timeout .seg-btn").forEach((el) => el.classList.toggle("active", Number(el.dataset.hsec) === state.prefs.hudTimeoutSec));
    document.querySelectorAll("#seg-uimode .seg-btn").forEach((el) => el.classList.toggle("active", el.dataset.uimode === state.prefs.uiModeOverride));
    document.querySelectorAll("[data-home-vis]").forEach((cb) => {
      cb.checked = !!state.prefs[cb.dataset.homeVis];
    });
    saveJSON(STORAGE.PREFS, state.prefs);
  }

  function renderSoundscapeControls() {
    const grid = $("soundscape-grid");
    grid.innerHTML = window.SoundscapeEngine.MODES.map((m) => (
      `<button class="sc-btn ${state.prefs.soundscape === m.id ? "active" : ""}" data-sc="${m.id}" title="${esc(m.desc)}">${esc(m.label)}</button>`
    )).join("");
    $("soundscape-vol").value = String(state.prefs.soundscapeVol);
    $("soundscape-vol-lbl").textContent = `${Math.round(state.prefs.soundscapeVol * 100)}%`;
  }

  // ---------------------------------------------------------------------------
  // Navigation Helpers
  // ---------------------------------------------------------------------------
  function stepStream(delta, opts = {}) {
    if (state.mode === "drift" && state.driftQueue.length && !state.onHome && !state.atlasOpen) {
      advanceDrift(delta, !!opts.quiet);
      return;
    }
    const list = filteredStreams();
    const pool = list.length ? list : state.streams;
    if (!pool.length) return;
    const idx = state.current ? pool.findIndex((s) => s.id === state.current.id) : -1;
    const nextIdx = idx === -1 ? 0 : (idx + delta + pool.length) % pool.length;
    tuneStream(pool[nextIdx], { quiet: !!opts.quiet });
  }

  function jumpRandom() {
    const base = state.streams.filter((s) => s.cadence === "24/7" && (!state.current || s.id !== state.current.id));
    const liveOnly = base.filter((s) => !isStreamRecentlyOffline(s.id) && (!state.prefs.skipFlaggedInDrift || !state.flaggedStreams[s.id]));
    const unflaggedOnly = base.filter((s) => !state.prefs.skipFlaggedInDrift || !state.flaggedStreams[s.id]);
    const list = liveOnly.length ? liveOnly : (unflaggedOnly.length ? unflaggedOnly : (base.length ? base : state.streams));
    if (!list.length) return;
    const pick = list[Math.floor(Math.random() * list.length)];
    showToast(`Portal Jump → ${pick.name}`);
    tuneStream(pick);
  }

  function toggleFavorite(id) {
    if (!id) return;
    if (state.favorites.has(id)) state.favorites.delete(id);
    else state.favorites.add(id);
    saveJSON(STORAGE.FAVS, [...state.favorites]);
    const isFav = state.favorites.has(id);
    if (state.current && state.current.id === id) {
      $("btn-fav").classList.toggle("fav-on", isFav);
    }
    document.querySelectorAll(`[data-hero-fav="${CSS.escape(id)}"]`).forEach((b) => {
      b.classList.toggle("fav-on", isFav);
      const lbl = b.querySelector("span");
      if (lbl) lbl.textContent = isFav ? "In My List" : "My List";
      const svg = b.querySelector("svg");
      if (svg) svg.innerHTML = isFav
        ? '<polyline points="20 6 9 17 4 12"/>'
        : '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>';
    });
    document.querySelectorAll(`.media-card [data-fav="${CSS.escape(id)}"]`).forEach((b) => {
      b.classList.toggle("fav-on", isFav);
      b.textContent = isFav ? "✓" : "+";
      b.title = isFav ? "Remove from My List" : "Add to My List";
    });
    renderWelcomeRealms();
    if (state.onHome && state.homeTab === "saved") {
      renderHomeShelves();
    }
    if (state.atlasOpen && state.atlasTab === "portals") renderPortalsGrid();
  }

  // ---------------------------------------------------------------------------
  // Event Wiring
  // ---------------------------------------------------------------------------
  function bindEvents() {
    state.slots.a.el = $("video-a");
    state.slots.b.el = $("video-b");

    ["a", "b"].forEach((k) => {
      const el = state.slots[k].el;
      el.addEventListener("playing", () => {
        if (state.activeSlot === k) {
          hideLoader();
          updatePlayUI();
          updateDriftUI();
          if (!state.onHome && !state.atlasOpen && !anyPopoverOpen() &&
              !document.body.classList.contains("hud-hidden") &&
              !document.body.classList.contains("placard-peek")) {
            showHud(true);
          }
        }
      });
      el.addEventListener("pause", () => { if (state.activeSlot === k) { updatePlayUI(); updateDriftUI(); } });
      el.addEventListener("volumechange", () => { if (state.activeSlot === k) updateAudioUI(); });
    });

    // Welcome & Media Home Screen actions
    $("welcome-stats").textContent = String(state.streams.length || 317);
    $("btn-enter-live").addEventListener("click", resumeCurrentStream);
    $("btn-enter-drift").addEventListener("click", () => {
      state.slots.a.el.muted = false;
      state.slots.b.el.muted = false;
      setMode("drift");
    });
    $("btn-enter-mosaic").addEventListener("click", () => setMode("mosaic"));
    $("btn-enter-atlas").addEventListener("click", () => openAtlas("portals"));

    // Header transitions from transparent over Hero -> solid cinema obsidian on scroll
    $("welcome-portal").addEventListener("scroll", () => {
      const tb = $("home-topbar");
      if (tb) tb.classList.toggle("scrolled", $("welcome-portal").scrollTop > 28);
    }, { passive: true });

    const heroWrap = $("hero-stage-wrap");
    if (heroWrap) {
      heroWrap.addEventListener("mouseenter", () => { state.heroPaused = true; });
      heroWrap.addEventListener("mouseleave", () => { state.heroPaused = false; });
      heroWrap.addEventListener("touchstart", () => { state.heroPaused = true; }, { passive: true });
      heroWrap.addEventListener("touchend", () => { state.heroPaused = false; }, { passive: true });
    }
    if ($("btn-hero-prev")) $("btn-hero-prev").addEventListener("click", () => scrollHeroTo(state.heroIdx - 1, true));
    if ($("btn-hero-next")) $("btn-hero-next").addEventListener("click", () => scrollHeroTo(state.heroIdx + 1, true));

    $("home-hero-rail").addEventListener("scroll", () => {
      const rail = $("home-hero-rail");
      if (!rail.clientWidth) return;
      const idx = Math.round(rail.scrollLeft / rail.clientWidth);
      if (idx !== state.heroIdx && idx >= 0 && idx < state.heroPicks.length) {
        state.heroTick = 0;
        syncHeroActiveState(idx);
      }
    }, { passive: true });

    $("home-hero-rail").addEventListener("click", (e) => {
      const playBtn = e.target.closest("[data-hero-play]");
      if (playBtn) {
        const s = state.byId.get(playBtn.dataset.heroPlay);
        if (!s) return resumeCurrentStream();
        state.slots.a.el.muted = false;
        state.slots.b.el.muted = false;
        if (state.current && s.id === state.current.id) resumeCurrentStream();
        else tuneStream(s);
        return;
      }
      const mosBtn = e.target.closest("[data-hero-mosaic]");
      if (mosBtn) {
        const s = state.byId.get(mosBtn.dataset.heroMosaic);
        if (s) {
          pinToMosaic(s, { skipPrompt: true });
          state.mosaicName = "Custom Mosaic";
          setMode("mosaic");
        }
        return;
      }
      const favBtn = e.target.closest("[data-hero-fav]");
      if (favBtn) {
        toggleFavorite(favBtn.dataset.heroFav);
        return;
      }
      const shareBtn = e.target.closest("[data-hero-share]");
      if (shareBtn) {
        const s = state.byId.get(shareBtn.dataset.heroShare);
        if (s) shareStream(s);
      }
    });

    $("hero-dots").addEventListener("click", (e) => {
      const dot = e.target.closest("[data-hero-dot]");
      if (!dot) return;
      state.heroTick = 0;
      scrollHeroTo(Number(dot.dataset.heroDot), true);
    });

    $("welcome-realms").addEventListener("click", (e) => {
      const pill = e.target.closest("[data-home-tab]");
      if (!pill) return;
      state.homeTab = pill.dataset.homeTab;
      state.homeGridView = false;
      state.homeRowsCache = null;
      renderWelcomeRealms();
      renderHomeShelves();
    });
    window.addEventListener("resize", () => { state.homeRowsCache = null; }, { passive: true });

    const onHomeSearch = (val) => {
      state.homeSearch = val;
      $("home-search-clear").classList.toggle("hidden", !val);
      renderHomeShelves();
    };
    $("home-search-input").addEventListener("input", (e) => onHomeSearch(e.target.value));
    $("home-search-clear").addEventListener("click", () => {
      $("home-search-input").value = "";
      onHomeSearch("");
    });

    $("home-shelves").addEventListener("click", (e) => {
      const favBtn = e.target.closest("[data-fav]");
      if (favBtn) { e.stopPropagation(); toggleFavorite(favBtn.dataset.fav); return; }
      const seeAll = e.target.closest("[data-see-all-tab]");
      if (seeAll) {
        state.homeTab = seeAll.dataset.seeAllTab;
        state.homeGridView = true;
        renderWelcomeRealms();
        renderHomeShelves();
        $("welcome-portal").scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      const gridBtn = e.target.closest("[data-home-grid]");
      if (gridBtn) {
        state.homeGridView = true;
        renderHomeShelves();
        return;
      }
      const clearBtn = e.target.closest("[data-home-clear]");
      if (clearBtn) {
        state.homeTab = "featured";
        state.homeGridView = false;
        state.homeSearch = "";
        $("home-search-input").value = "";
        $("home-search-clear").classList.add("hidden");
        renderWelcomeRealms();
        renderHomeShelves();
        return;
      }
      const shelfDrift = e.target.closest("[data-shelf-drift]");
      if (shelfDrift) {
        const payload = getShelfDriftPayload(shelfDrift.dataset.shelfDrift);
        if (payload) startDriftFromQueue(payload.queue, payload.label, payload.tourId, { preserveOrder: !!payload.preserveOrder });
        return;
      }
      const gridDriftBtn = e.target.closest("[data-home-grid-drift]");
      if (gridDriftBtn) {
        const payload = getHomeGridDriftPayload();
        if (payload) startDriftFromQueue(payload.queue, payload.label, payload.tourId);
        return;
      }
      const expDrift = e.target.closest("[data-exp-drift]");
      if (expDrift) {
        const t = state.tours.find((x) => x.id === expDrift.dataset.expDrift);
        if (t) startExpedition(t);
        return;
      }
      const expMos = e.target.closest("[data-exp-mosaic]");
      if (expMos) {
        const t = state.tours.find((x) => x.id === expMos.dataset.expMosaic);
        if (t && t.stream_ids.length) {
          state.mosaicIds = t.stream_ids.slice(0, 4);
          while (state.mosaicIds.length < 4) state.mosaicIds.push(t.stream_ids[0]);
          state.mosaicName = `${t.name} Wall`;
          saveJSON(STORAGE.MOSAIC, state.mosaicIds);
          setMode("mosaic");
        }
        return;
      }
      const arrowBtn = e.target.closest("[data-rail-scroll]");
      if (arrowBtn) {
        const rail = arrowBtn.closest(".media-shelf")?.querySelector(".media-rail");
        if (rail) {
          const step = Math.max(260, rail.clientWidth * 0.92);
          rail.scrollBy({ left: Number(arrowBtn.dataset.railScroll) * step, behavior: "smooth" });
        }
        return;
      }
      const card = e.target.closest(".media-card");
      if (!card) return;
      if (card.dataset.recentKey) {
        const entry = getValidRecents().find((r) => r.id === card.dataset.recentKey);
        if (entry && entry.type === "drift") {
          const resumeOpts = { startStreamId: entry.currentStreamId || null, startIdx: typeof entry.stopIdx === "number" ? entry.stopIdx : 0 };
          const tour = entry.tourId ? state.tours.find((t) => t.id === entry.tourId) : null;
          if (tour) startExpedition(tour, resumeOpts);
          else {
            const cams = (entry.streamIds || []).map((id) => state.byId.get(id)).filter(Boolean);
            if (cams.length) startCustomDrift(cams, entry.name, null, resumeOpts);
          }
          return;
        }
        if (entry && entry.type === "mosaic") {
          const valid = (entry.streamIds || []).filter((id) => state.byId.has(id));
          if (valid.length) {
            state.mosaicIds = valid.slice(0, 4);
            while (state.mosaicIds.length < 4) state.mosaicIds.push(valid[0]);
            if (entry.layout === "grid" || entry.layout === "focus") {
              state.prefs.mosaicLayout = entry.layout;
              saveJSON(STORAGE.PREFS, state.prefs);
            }
            state.mosaicName = entry.name || "4-Cam Mosaic";
            saveJSON(STORAGE.MOSAIC, state.mosaicIds);
            setMode("mosaic");
          }
          return;
        }
      }
      const s = state.byId.get(card.dataset.id);
      if (s) {
        state.slots.a.el.muted = false;
        state.slots.b.el.muted = false;
        tuneStream(s);
      }
    });

    [$("btn-home"), $("btn-home-top"), $("btn-home-err"), $("btn-mosaic-home"), $("btn-atlas-home"), $("btn-atlas-footer-home"), $("btn-pop-home")]
      .filter(Boolean)
      .forEach((btn) => btn.addEventListener("click", openHome));

    if ($("btn-atlas-footer-window")) {
      $("btn-atlas-footer-window").addEventListener("click", () => {
        closeAtlas();
        if (state.mode === "mosaic") setMode("window", { skipDefaultTune: true });
        resumeCurrentStream();
      });
    }
    if ($("btn-atlas-footer-mosaic")) {
      $("btn-atlas-footer-mosaic").addEventListener("click", () => { closeAtlas(); setMode("mosaic"); });
    }
    if ($("btn-atlas-footer-drift")) {
      $("btn-atlas-footer-drift").addEventListener("click", () => {
        if (state.atlasTab === "portals") {
          const list = filteredStreams();
          if (list.length) {
            const meta = describeAtlasDrift();
            captureWatchOrigin("portals");
            closeAtlas({ keepSelection: true });
            startDriftFromQueue(list, meta.label, meta.tourId);
            return;
          }
        } else if (state.atlasTab === "map") {
          const mapList = filteredStreams();
          const regionStreams = window.ObservatoryMap.getStreamsInRegion(mapList.length ? mapList : state.streams, state.mapRegion);
          if (regionStreams.length) {
            const reg = (window.ObservatoryMap.MAP_REGIONS || []).find((r) => r.id === state.mapRegion);
            const base = describeAtlasDrift();
            const label = reg && reg.id !== "globe" ? `${reg.label} • ${base.label}` : base.label;
            captureWatchOrigin("map");
            closeAtlas({ keepSelection: true });
            startDriftFromQueue(regionStreams, label, `map:${state.mapRegion}:${base.tourId}`);
            return;
          }
        }
        closeAtlas();
        setMode("drift");
      });
    }
    if ($("btn-atlas-drift")) {
      $("btn-atlas-drift").addEventListener("click", () => {
        const list = filteredStreams();
        if (!list.length) return;
        const meta = describeAtlasDrift();
        captureWatchOrigin("portals");
        closeAtlas({ keepSelection: true });
        startDriftFromQueue(list, meta.label, meta.tourId);
      });
    }

    // Stage interactions & swipe
    const obs = $("observatory");
    obs.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      if (Date.now() - state.lastTouchTs < 900) return;
      showHud(true);
    });
    obs.addEventListener("touchstart", (e) => {
      state.lastTouchTs = Date.now();
      state.wasSwipe = false;
      state.touchOnStage = !!e.target.closest("#window-stage");
      if (e.target.closest(".dock, .placard, .top-actions, .popover, .mosaic-topbar")) {
        showHud(true);
      }
      if (e.touches.length === 1) {
        state.touchX = e.touches[0].clientX;
        state.touchY = e.touches[0].clientY;
      }
    }, { passive: true });
    obs.addEventListener("touchend", (e) => {
      state.lastTouchTs = Date.now();
      if (!state.touchOnStage || state.atlasOpen || state.onHome || !state.current || state.mode === "mosaic" || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - state.touchX;
      const dy = e.changedTouches[0].clientY - state.touchY;
      if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.35) {
        state.wasSwipe = true;
        if (navigator.vibrate) try { navigator.vibrate(8); } catch {}
        stepStream(dx < 0 ? 1 : -1);
      } else if (dy < -85 && Math.abs(dy) > Math.abs(dx) * 1.5) {
        state.wasSwipe = true;
        if (navigator.vibrate) try { navigator.vibrate(6); } catch {}
        openAtlas("portals");
      }
    }, { passive: true });

    $("window-stage").addEventListener("click", (e) => {
      if (state.wasSwipe) { state.wasSwipe = false; return; }
      if (anyPopoverOpen()) { closePopovers(); return; }
      if (state.zen) { toggleZen(false); return; }
      if (document.body.classList.contains("hud-hidden")) showHud(true);
      else if (state.current) {
        clearTimeout(state.hudTimer);
        document.body.classList.add("hud-hidden");
      }
    });
    $("window-stage").addEventListener("dblclick", () => {
      if (state.current) $("btn-fs").click();
    });

    // Dock & Placard controls
    $("btn-prev").addEventListener("click", () => stepStream(-1));
    $("btn-next").addEventListener("click", () => stepStream(1));
    $("btn-random").addEventListener("click", jumpRandom);
    $("btn-play").addEventListener("click", () => {
      if (isYtActive()) {
        if (!state.ytPlayer || !state.ytReady) return;
        try {
          if (state.ytPaused) {
            state.ytPlayer.playVideo();
            state.ytPaused = false;
          } else {
            state.ytPlayer.pauseVideo();
            state.ytPaused = true;
          }
          updatePlayUI();
          updateDriftUI();
        } catch {}
        return;
      }
      const vid = activeVideoEl();
      if (!vid) return;
      if (vid.paused) vid.play().catch(() => {});
      else vid.pause();
    });
    $("btn-atlas").addEventListener("click", () => openAtlas());
    $("btn-fav").addEventListener("click", () => state.current && toggleFavorite(state.current.id));
    $("btn-add-mosaic").addEventListener("click", () => state.current && pinToMosaic(state.current));
    if ($("btn-mrp-start")) {
      $("btn-mrp-start").addEventListener("click", () => {
        hideMosaicReadyPrompt();
        closePopovers();
        if (state.atlasOpen) closeAtlas();
        state.mosaicName = "Custom Mosaic";
        setMode("mosaic");
      });
    }
    if ($("btn-mrp-dismiss")) {
      $("btn-mrp-dismiss").addEventListener("click", hideMosaicReadyPrompt);
    }
    $("btn-flag-stream")?.addEventListener("click", () => state.current && openFlagModal(state.current.id));
    $("btn-drawer-flag-cam")?.addEventListener("click", () => {
      if (!state.current) return;
      closePlacardDrawer();
      openFlagModal(state.current.id);
    });
    $("flag-modal")?.addEventListener("click", (e) => {
      const rBtn = e.target.closest("[data-flag-reason]");
      if (rBtn && state.flagTargetId) {
        saveStreamFlag(
          state.flagTargetId,
          rBtn.dataset.flagReason,
          $("flag-note-input")?.value || "",
          !!$("chk-flag-hide")?.checked
        );
        closePopovers();
      }
    });
    $("btn-flag-clear")?.addEventListener("click", () => {
      if (state.flagTargetId) clearStreamFlag(state.flagTargetId);
      closePopovers();
    });
    $("btn-flag-review")?.addEventListener("click", () => {
      closePopovers();
      window.LocalLibraryUI?.openFlagged();
    });
    document.addEventListener("click", (e) => {
      const fBtn = e.target.closest("[data-filter-scroll]");
      if (!fBtn) return;
      const wrap = fBtn.closest(".filter-rail-wrap");
      const scroller = wrap?.querySelector(".welcome-realms, .biome-ribbon, .solar-filters");
      if (scroller) {
        const step = Math.max(180, scroller.clientWidth * 0.72);
        scroller.scrollBy({ left: Number(fBtn.dataset.filterScroll) * step, behavior: "smooth" });
      }
    });
    document.addEventListener("scroll", (e) => {
      const t = e.target;
      if (t && t.matches && t.matches(".media-rail, .welcome-realms, .biome-ribbon, .solar-filters")) {
        syncRailWrap(t.closest(".rail-wrap, .filter-rail-wrap"));
      }
    }, true);
    window.addEventListener("resize", () => requestAnimationFrame(syncAllRailButtons));
    $("btn-drawer-edit-cam")?.addEventListener("click", () => {
      if (!state.current) return;
      closePlacardDrawer();
      window.LocalLibraryUI?.openEditStream(state.current.id);
    });
    $("btn-drawer-hide-cam")?.addEventListener("click", () => {
      if (!state.current) return;
      const cur = state.current;
      if (cur._isCustom) {
        if (!window.confirm(`Delete custom stream "${cur.name}"?`)) return;
        state.localLib.addedStreams = state.localLib.addedStreams.filter((s) => s.id !== cur.id);
      } else {
        if (!state.localLib.hiddenStreamIds.includes(cur.id)) state.localLib.hiddenStreamIds.push(cur.id);
      }
      closePlacardDrawer();
      saveLocalLibAndRebuild();
      showToast(cur._isCustom ? `Deleted "${cur.name}"` : `Hidden "${cur.name}" — restore anytime in Settings → My Library`, 3200);
    });
    $("btn-toggle-info").addEventListener("click", () => {
      const open = !$("placard-drawer").classList.toggle("hidden");
      $("btn-toggle-info").classList.toggle("is-open", open);
      $("btn-toggle-info").setAttribute("aria-expanded", open ? "true" : "false");
    });
    $("btn-drift-skip").addEventListener("click", () => advanceDrift(1, false, { focusSkip: true }));
    $("btn-drift-stop").addEventListener("click", () => setMode("window", { skipDefaultTune: true }));
    $("btn-drift-share")?.addEventListener("click", shareCurrentDrift);
    $("btn-dq-share")?.addEventListener("click", shareCurrentDrift);
    $("btn-share")?.addEventListener("click", () => state.current && shareStream(state.current));
    $("btn-mosaic-share")?.addEventListener("click", shareCurrentMosaic);
    document.addEventListener("click", (e) => {
      const tourShare = e.target.closest("[data-share-tour]");
      if (tourShare) {
        e.stopPropagation();
        const t = state.tours.find((x) => x.id === tourShare.dataset.shareTour);
        if (t) shareTour(t);
      }
    });
    $("drift-queue-backdrop")?.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeDriftQueue();
    });
    $("btn-drift-hold")?.addEventListener("click", toggleDriftHold);
    $("btn-drift-shuffle")?.addEventListener("click", toggleDriftShuffle);
    $("btn-dq-shuffle")?.addEventListener("click", toggleDriftShuffle);
    $("btn-dq-save")?.addEventListener("click", saveCurrentDriftAsCustom);
    $("btn-dq-edit")?.addEventListener("click", toggleDriftQueueEdit);
    $("btn-dq-skip-night")?.addEventListener("click", () => {
      state.prefs.driftSkipNight = !state.prefs.driftSkipNight;
      applyVisualPrefs();
      renderDriftQueueList();
      showToast(state.prefs.driftSkipNight ? "Skipping outdoor night cams in Drift" : "Night cams included in Drift", 2200);
    });
    $("dq-search")?.addEventListener("input", (e) => {
      state.driftQueueQuery = e.target.value || "";
      renderDriftQueueList();
    });
    $("btn-sleep-badge")?.addEventListener("click", () => setSleepTimer(0));
    $("btn-pop-shortcuts")?.addEventListener("click", () => togglePopover("shortcuts-modal"));
    $("btn-export-backup")?.addEventListener("click", exportBackupJson);
    $("btn-import-backup")?.addEventListener("click", () => $("import-backup-file")?.click());
    $("import-backup-file")?.addEventListener("change", (e) => {
      const f = e.target.files?.[0];
      if (f) importBackupJson(f);
      e.target.value = "";
    });
    $("btn-clear-offline")?.addEventListener("click", () => {
      const n = state.offlineIds.size;
      state.offlineIds.clear();
      renderPortalsGrid();
      if (state.driftQueueOpen) renderDriftQueueList();
      showToast(n ? `Cleared ${n} offline flag${n === 1 ? "" : "s"}` : "No offline flags set");
    });
    $("seg-sleep")?.addEventListener("click", (e) => {
      const b = e.target.closest("[data-sleep]");
      if (b) setSleepTimer(Number(b.dataset.sleep));
    });
    $("chk-drift-skip-night")?.addEventListener("change", (e) => {
      state.prefs.driftSkipNight = e.target.checked;
      applyVisualPrefs();
      if (state.driftQueueOpen) renderDriftQueueList();
    });
    $("btn-drift-queue")?.addEventListener("click", toggleDriftQueue);
    $("btn-dock-queue")?.addEventListener("click", toggleDriftQueue);
    $("btn-dq-close")?.addEventListener("click", () => closeDriftQueue({ restoreFocus: true }));

    $("unmute-pill").addEventListener("click", (e) => {
      const vid = activeVideoEl();
      if (e.target.closest("[data-dismiss-unmute]")) {
        e.stopPropagation();
        state.userMuted = true;
        saveJSON(STORAGE.MUTED, true);
        if (vid) vid.muted = true;
        if (isYtActive()) applyYtAudio();
        updateAudioUI();
        showToast("Audio kept muted");
        return;
      }
      state.userMuted = false;
      state.userVol = Math.max(0.5, state.userVol || 1);
      saveJSON(STORAGE.VOL, state.userVol);
      saveJSON(STORAGE.MUTED, false);
      if (isYtActive()) {
        applyYtAudio();
        updateAudioUI();
        return;
      }
      if (vid) {
        vid.muted = false;
        vid.volume = state.userVol;
        updateAudioUI();
      }
    });

    // Retry unmuted playback on the next intentional live-view gesture if autoplay temporarily muted it
    document.addEventListener("click", (e) => {
      if (state.onHome || state.mode === "mosaic" || state.userMuted || state.userVol <= 0) return;
      if (e.target.closest?.("#btn-mute, #unmute-pill, #stream-vol, #pop-audio, #settings-modal, #shortcuts-modal, #flag-modal, #drift-queue-panel, #placard-drawer, #xray-panel")) return;
      if (isYtActive() && state.ytMuted && state.ytAutoplayBlocked) {
        applyYtAudio();
        updateAudioUI();
        return;
      }
      const vid = activeVideoEl();
      if (!isYtActive() && vid && vid.muted && embedLayerEl()?.classList.contains("hidden") !== false) {
        vid.muted = false;
        vid.volume = state.userVol || 1;
        updateAudioUI();
      }
    });

    document.querySelectorAll(".mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const m = btn.dataset.mode;
        if (m === "drift") handleDriftTrigger(false);
        else if (m === "mosaic") handleMosaicTrigger(false);
        else setMode(m);
      });
    });

    // Top-level Popovers, Settings Modal & Backdrops (Work identically in Fullscreen and Normal Mode)
    $("btn-audio-pop").addEventListener("click", (e) => {
      e.stopPropagation();
      togglePopover("pop-audio");
    });
    $("btn-visual-pop").addEventListener("click", (e) => {
      e.stopPropagation();
      togglePopover("settings-modal", $("btn-visual-pop"));
    });
    if ($("btn-home-settings")) {
      $("btn-home-settings").addEventListener("click", (e) => {
        e.stopPropagation();
        togglePopover("settings-modal", $("btn-home-settings"));
      });
    }
    $("pop-backdrop").addEventListener("click", closePopovers);
    document.addEventListener("click", (e) => {
      if (!e.target || !e.target.isConnected) return;
      if (
        anyPopoverOpen() &&
        !e.target.closest(".popover, .settings-modal, .picker-modal") &&
        !e.target.closest("#btn-audio-pop, #btn-visual-pop, #btn-home-settings, #btn-mosaic-pick, #mode-drift, #mode-mosaic, #btn-flag-stream, #btn-drawer-flag-cam, #btn-pop-shortcuts, #btn-flag-review, [data-act='pick']")
      ) {
        closePopovers();
      }
    });

    $("btn-mute").addEventListener("click", () => {
      if (isYtActive()) {
        state.userMuted = !state.userMuted;
        saveJSON(STORAGE.MUTED, state.userMuted);
        applyYtAudio();
        updateAudioUI();
        return;
      }
      const vid = activeVideoEl();
      if (vid) {
        vid.muted = !vid.muted;
        state.userMuted = vid.muted;
        saveJSON(STORAGE.MUTED, state.userMuted);
        updateAudioUI();
      }
    });
    $("stream-vol").addEventListener("input", (e) => {
      const v = parseFloat(e.target.value);
      state.userVol = v;
      state.userMuted = v === 0;
      saveJSON(STORAGE.VOL, state.userVol);
      saveJSON(STORAGE.MUTED, state.userMuted);
      if (isYtActive()) {
        applyYtAudio();
        updateAudioUI();
        return;
      }
      const vid = activeVideoEl();
      if (vid) {
        vid.volume = v;
        vid.muted = v === 0;
        updateAudioUI();
      }
    });

    $("soundscape-grid").addEventListener("click", (e) => {
      const btn = e.target.closest(".sc-btn");
      if (!btn) return;
      state.prefs.soundscape = btn.dataset.sc;
      soundscapes.setVolume(state.prefs.soundscapeVol);
      soundscapes.setMode(btn.dataset.sc);
      renderSoundscapeControls();
      saveJSON(STORAGE.PREFS, state.prefs);
    });
    $("soundscape-vol").addEventListener("input", (e) => {
      const v = parseFloat(e.target.value);
      state.prefs.soundscapeVol = v;
      soundscapes.setVolume(v);
      $("soundscape-vol-lbl").textContent = `${Math.round(v * 100)}%`;
      saveJSON(STORAGE.PREFS, state.prefs);
    });

    // Settings Modal Tabs & New Preferences
    document.querySelectorAll(".settings-tab").forEach((tab) => {
      tab.addEventListener("click", () => switchSettingsTab(tab.dataset.stab));
    });
    $("seg-fit").addEventListener("click", (e) => {
      const b = e.target.closest(".seg-btn");
      if (b) { state.prefs.fit = b.dataset.fit; applyVisualPrefs(); }
    });
    $("seg-tone").addEventListener("click", (e) => {
      const b = e.target.closest(".seg-btn");
      if (b) { state.prefs.tone = b.dataset.tone; applyVisualPrefs(); }
    });
    $("seg-dwell").addEventListener("click", (e) => {
      const b = e.target.closest(".seg-btn");
      if (b) { state.prefs.dwellSec = Number(b.dataset.sec); applyVisualPrefs(); updateDriftUI(); }
    });
    $("seg-mosaic-default").addEventListener("click", (e) => {
      const b = e.target.closest(".seg-btn");
      if (b) {
        state.prefs.mosaicLayout = b.dataset.mlayout;
        applyVisualPrefs();
        if (state.mode === "mosaic") {
          $("mosaic-grid").className = `mosaic-grid layout-${state.prefs.mosaicLayout}`;
          $("btn-mosaic-grid").classList.toggle("active", state.prefs.mosaicLayout === "grid");
          $("btn-mosaic-focus").classList.toggle("active", state.prefs.mosaicLayout === "focus");
        }
      }
    });
    $("seg-launch").addEventListener("click", (e) => {
      const b = e.target.closest(".seg-btn");
      if (b) { state.prefs.defaultLaunch = b.dataset.launch; applyVisualPrefs(); }
    });
    $("seg-density").addEventListener("click", (e) => {
      const b = e.target.closest(".seg-btn");
      if (b) { state.prefs.homeDensity = b.dataset.density; applyVisualPrefs(); state.homeRowsCache = null; }
    });
    $("seg-hud-timeout").addEventListener("click", (e) => {
      const b = e.target.closest(".seg-btn");
      if (b) { state.prefs.hudTimeoutSec = Number(b.dataset.hsec); applyVisualPrefs(); if (!state.onHome) showHud(true); }
    });
    $("seg-uimode").addEventListener("click", (e) => {
      const b = e.target.closest(".seg-btn");
      if (b) { state.prefs.uiModeOverride = b.dataset.uimode; applyVisualPrefs(); state.homeRowsCache = null; }
    });
    $("chk-ambilight").addEventListener("change", (e) => {
      state.prefs.ambilight = e.target.checked;
      applyVisualPrefs();
    });
    $("chk-hero-rotate").addEventListener("change", (e) => {
      state.prefs.heroAutoRotate = e.target.checked;
      state.heroTick = 0;
      applyVisualPrefs();
    });
    $("chk-card-badges").addEventListener("change", (e) => {
      state.prefs.showCardBadges = e.target.checked;
      applyVisualPrefs();
    });
    $("chk-start-unmuted").addEventListener("change", (e) => {
      state.userMuted = !e.target.checked;
      saveJSON(STORAGE.MUTED, state.userMuted);
      const vid = activeVideoEl();
      if (vid && state.mode !== "mosaic") {
        vid.muted = state.userMuted;
        updateAudioUI();
      }
      updateSettingsStats();
    });
    $("chk-drift-skip").addEventListener("change", (e) => {
      state.prefs.driftSkipOffline = e.target.checked;
      applyVisualPrefs();
    });
    $("chk-peek-skip").addEventListener("change", (e) => {
      state.prefs.peekOnSkip = e.target.checked;
      applyVisualPrefs();
    });
    if ($("chk-xray-beta")) {
      $("chk-xray-beta").addEventListener("change", (e) => {
        state.prefs.xrayBetaEnabled = e.target.checked;
        applyVisualPrefs();
        showToast(e.target.checked ? "Scene X-Ray (Beta) enabled — tap X-Ray while watching" : "Scene X-Ray (Beta) turned off");
      });
    }
    if ($("chk-xray-autoload")) {
      $("chk-xray-autoload").addEventListener("change", (e) => {
        state.prefs.xrayAutoLoad = e.target.checked;
        applyVisualPrefs();
      });
    }
    document.querySelectorAll("[data-home-vis]").forEach((cb) => {
      cb.addEventListener("change", () => {
        state.prefs[cb.dataset.homeVis] = cb.checked;
        applyVisualPrefs();
        renderHomeShelves();
      });
    });
    $("btn-reset-home").addEventListener("click", () => {
      Object.assign(state.prefs, {
        defaultLaunch: "home",
        homeDensity: "comfortable",
        heroAutoRotate: true,
        showCardBadges: true,
        homeShowHero: true,
        homeShowRealms: true,
        homeShowContinue: true,
        homeShowSaved: true,
        homeShowTop10: true,
        homeShowExpeditions: true,
        homeShowSunlit: true,
        homeShowNight: true,
      });
      applyVisualPrefs();
      renderHomeShelves();
      showToast("Home layout reset to defaults");
    });

    // Data & About actions
    $("btn-clear-recents").addEventListener("click", () => {
      state.recents = [];
      saveJSON(STORAGE.RECENT, []);
      renderWelcomeRealms();
      renderHomeShelves();
      updateSettingsStats();
      showToast("Keep Watching history cleared");
    });
    $("btn-reset-settings").addEventListener("click", () => {
      state.prefs = { ...DEFAULT_PREFS };
      state.userMuted = false;
      state.userVol = 1;
      saveJSON(STORAGE.MUTED, false);
      saveJSON(STORAGE.VOL, 1);
      applyVisualPrefs();
      renderHomeShelves();
      updateSettingsStats();
      showToast("All settings reset to defaults");
    });
    $("btn-clear-cache").addEventListener("click", async () => {
      try {
        if ("caches" in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        if ("serviceWorker" in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations();
          await Promise.all(regs.map((r) => r.unregister()));
        }
      } catch {}
      location.reload();
    });

    // Drift Picker events
    $("drift-picker-list").addEventListener("click", (e) => {
      const realmBtn = e.target.closest("[data-dp-realm]");
      if (realmBtn) {
        const grp = realmBtn.dataset.dpRealm;
        const cur = state.current;
        const rest = sortForDrift(state.streams.filter((s) => s.group === grp && (!cur || s.id !== cur.id)));
        const q = cur && cur.group === grp ? [cur, ...rest] : rest;
        closePopovers();
        startCustomDrift(q, `${grp} Drift`, { id: `realm:${grp}`, name: `${grp} Drift` }, { keepPlayingCurrent: !!(cur && cur.group === grp) });
        return;
      }
      const delCustom = e.target.closest("[data-dp-del-custom]");
      if (delCustom) {
        e.stopPropagation();
        deleteCustomDrift(delCustom.dataset.dpDelCustom);
        return;
      }
      const customBtn = e.target.closest("[data-dp-custom]");
      if (customBtn) {
        const cd = getAllSavedDrifts().find((x) => x.id === customBtn.dataset.dpCustom);
        closePopovers();
        if (cd) startExpedition({ id: cd.id, name: cd.name, stream_ids: cd.stream_ids });
        return;
      }
      const tourBtn = e.target.closest("[data-dp-tour]");
      if (tourBtn) {
        const t = state.tours.find((x) => x.id === tourBtn.dataset.dpTour);
        closePopovers();
        if (t) startExpedition(t);
        return;
      }
      const filterBtn = e.target.closest("[data-dp-filter]");
      if (filterBtn) {
        const payload = getShelfDriftPayload(filterBtn.dataset.dpFilter);
        closePopovers();
        if (payload) startDriftFromQueue(payload.queue, payload.label, payload.tourId, { preserveOrder: !!payload.preserveOrder });
      }
    });

    // Mosaic Builder & Inline Stream Picker events
    $("mb-presets").addEventListener("click", (e) => {
      const b = e.target.closest("[data-mb-preset]");
      if (b) fillMosaicDraftPreset(b.dataset.mbPreset);
    });
    $("mb-layout-seg").addEventListener("click", (e) => {
      const b = e.target.closest(".seg-btn");
      if (b) {
        state.mosaicDraft.layout = b.dataset.mbl;
        document.querySelectorAll("#mb-layout-seg .seg-btn").forEach((x) => x.classList.toggle("active", x === b));
      }
    });
    $("mb-grid").addEventListener("click", (e) => {
      const slotBtn = e.target.closest("[data-mb-slot]");
      if (!slotBtn) return;
      const slotIdx = Number(slotBtn.dataset.mbSlot);
      state.mosaicDraft.pickingSlot = slotIdx;
      state.mosaicDraft.filterGroup = "ALL";
      state.mosaicDraft.search = "";
      $("mb-search-input").value = "";
      $("mb-title").textContent = `Choose Stream for Slot ${slotIdx + 1}`;
      $("mb-sub").textContent = "Pick any live camera for this wall tile";
      $("mb-slots-view").classList.add("hidden");
      $("mb-pick-view").classList.remove("hidden");
      renderMosaicPickRealms();
      renderMosaicPickGrid();
      if (isRemoteMode()) {
        const first = $("mb-pick-grid").querySelector("button") || $("btn-mb-back");
        if (first) setTvFocus(first, { scroll: false });
      }
    });
    $("btn-mb-back").addEventListener("click", () => {
      if (state.mosaicDraft.directTileIdx >= 0) {
        closePopovers({ restoreFocus: true });
        return;
      }
      state.mosaicDraft.pickingSlot = -1;
      $("mb-title").textContent = "Build 4-Cam Mosaic";
      $("mb-sub").textContent = state.mosaicDraft.hasAnchor
        ? "Slot 1 holds your current stream — customize Slots 2–4 or hit Launch"
        : "Choose 4 live cameras for your Mosaic Wall";
      $("mb-pick-view").classList.add("hidden");
      $("mb-slots-view").classList.remove("hidden");
      renderMosaicBuilder();
      if (isRemoteMode()) {
        const launch = $("btn-mb-launch");
        if (launch) setTvFocus(launch, { scroll: false });
      }
    });
    $("mb-search-input").addEventListener("input", (e) => {
      state.mosaicDraft.search = e.target.value;
      renderMosaicPickGrid();
    });
    $("mb-pick-realms").addEventListener("click", (e) => {
      const b = e.target.closest("[data-mb-group]");
      if (!b) return;
      state.mosaicDraft.filterGroup = b.dataset.mbGroup;
      renderMosaicPickRealms();
      renderMosaicPickGrid();
    });
    $("mb-pick-grid").addEventListener("click", (e) => {
      const item = e.target.closest("[data-mb-pick]");
      if (!item) return;
      const sid = item.dataset.mbPick;
      const stream = state.byId.get(sid);
      if (!stream) return;
      const slotIdx = state.mosaicDraft.pickingSlot;
      if (state.mosaicDraft.directTileIdx >= 0 && state.mode === "mosaic") {
        state.mosaicIds[slotIdx] = sid;
        saveJSON(STORAGE.MOSAIC, state.mosaicIds);
        state.mosaicName = "Custom Mosaic";
        recordCurrentMosaic();
        const player = state.mosaicPlayers[slotIdx];
        if (player) player.startTileStream(stream);
        closePopovers({ restoreFocus: true });
        showToast(`Slot ${slotIdx + 1} → ${stream.name}`);
        return;
      }
      state.mosaicDraft.ids[slotIdx] = sid;
      state.mosaicDraft.pickingSlot = -1;
      $("mb-title").textContent = "Build 4-Cam Mosaic";
      $("mb-sub").textContent = "Ready — tweak another slot or launch your wall";
      $("mb-pick-view").classList.add("hidden");
      $("mb-slots-view").classList.remove("hidden");
      renderMosaicBuilder();
      if (isRemoteMode()) {
        const launch = $("btn-mb-launch");
        if (launch) setTvFocus(launch, { scroll: false });
      }
    });
    $("btn-mb-launch").addEventListener("click", () => {
      const ids = state.mosaicDraft.ids.slice(0, 4).filter((id) => state.byId.has(id));
      while (ids.length < 4 && state.streams.length) {
        const cand = state.streams[ids.length % state.streams.length];
        if (!ids.includes(cand.id)) ids.push(cand.id);
        else break;
      }
      state.mosaicIds = ids.slice(0, 4);
      state.mosaicName = state.mosaicDraft.name || "Custom Mosaic";
      state.prefs.mosaicLayout = state.mosaicDraft.layout || "grid";
      saveJSON(STORAGE.MOSAIC, state.mosaicIds);
      saveJSON(STORAGE.PREFS, state.prefs);
      closePopovers();
      setMode("mosaic");
    });

    document.querySelectorAll("[data-close-pop]").forEach((btn) => {
      btn.addEventListener("click", (e) => { e.stopPropagation(); closePopovers({ restoreFocus: true }); });
    });
    if ($("btn-pop-mosaic-pick")) $("btn-pop-mosaic-pick").addEventListener("click", () => openMosaicBuilder(!state.onHome && state.mode !== "mosaic" ? state.current : null));
    if ($("btn-pop-drift-pick")) $("btn-pop-drift-pick").addEventListener("click", () => openDriftPicker(!state.onHome ? state.current : null));
    if ($("btn-pop-zen")) $("btn-pop-zen").addEventListener("click", () => { closePopovers(); toggleZen(); });
    const togglePictureInPicture = async () => {
      try {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
          return;
        }
        let vid = null;
        if (state.mode === "mosaic") {
          const p = state.mosaicPlayers[state.mosaicFocusAudio] || state.mosaicPlayers[0];
          if (p?.tile?.querySelector("iframe")) {
            showToast("Use the embedded player's controls for Picture-in-Picture", 2800);
            return;
          }
          vid = p?.vid || null;
        } else {
          const embedVisible = embedLayerEl()?.classList.contains("hidden") === false || (state.docPipWin && !state.docPipWin.closed);
          if (embedVisible) {
            const opened = await openDocumentPipForEmbed();
            if (!opened) {
              showToast("YouTube PiP requires Chrome/Edge desktop — or use Open on YouTube ↗", 3400);
            }
            return;
          }
          if (!state.current) {
            showToast("Start a stream first to use Picture-in-Picture");
            return;
          }
          const active = activeVideoEl();
          const standby = state.slots[standbySlotKey()]?.el;
          vid = active && active.readyState >= 1 ? active : (standby && standby.readyState >= 1 ? standby : active);
        }

        if (!vid) {
          showToast("Start a stream first to use Picture-in-Picture");
          return;
        }
        if (vid.readyState < 1) {
          showToast("Stream is still loading — try Picture-in-Picture in a moment");
          return;
        }

        const canStdPip = typeof vid.requestPictureInPicture === "function"
          && document.pictureInPictureEnabled !== false
          && !vid.disablePictureInPicture;
        const canWebkitPip = typeof vid.webkitSupportsPresentationMode === "function"
          && vid.webkitSupportsPresentationMode("picture-in-picture");

        if (canStdPip) {
          await vid.requestPictureInPicture();
        } else if (canWebkitPip) {
          vid.webkitSetPresentationMode(vid.webkitPresentationMode === "picture-in-picture" ? "inline" : "picture-in-picture");
        } else {
          showToast("Picture-in-Picture is not supported on this browser");
        }
      } catch (err) {
        const name = err && err.name;
        if (name === "InvalidStateError") {
          showToast("Stream is still loading — try Picture-in-Picture in a moment");
        } else if (name === "NotAllowedError") {
          showToast("Picture-in-Picture was blocked by this browser or device");
        } else if (name === "NotSupportedError") {
          showToast("Picture-in-Picture is not supported for this stream");
        } else {
          showToast(`Picture-in-Picture unavailable${name ? ` (${name})` : ""}`);
        }
      }
    };

    if ($("btn-pop-pip")) $("btn-pop-pip").addEventListener("click", () => { closePopovers(); togglePictureInPicture(); });
    if ($("btn-pop-map")) $("btn-pop-map").addEventListener("click", () => { closePopovers(); openAtlas("map"); });
    if ($("btn-pop-exp")) $("btn-pop-exp").addEventListener("click", () => { closePopovers(); openAtlas("expeditions"); });
    if ($("btn-mosaic-pick")) $("btn-mosaic-pick").addEventListener("click", () => openMosaicBuilder(null, $("btn-mosaic-pick")));

    $("btn-zen").addEventListener("click", () => toggleZen());
    $("btn-pip").addEventListener("click", togglePictureInPicture);
    document.querySelectorAll("[data-fs-toggle]").forEach((btn) => {
      btn.addEventListener("click", toggleAppFullscreen);
    });
    ["fullscreenchange", "webkitfullscreenchange", "mozfullscreenchange"].forEach((ev) => {
      document.addEventListener(ev, syncFullscreenUI);
    });
    syncFullscreenUI();

    // Error recovery
    $("btn-retry-force").addEventListener("click", () => state.current && tuneStream(state.current, { force: true }));
    $("btn-jump-next").addEventListener("click", jumpRandom);
    $("btn-open-atlas-err").addEventListener("click", () => openAtlas("portals"));

    // Mosaic controls
    $("btn-mosaic-grid").addEventListener("click", () => {
      state.prefs.mosaicLayout = "grid";
      saveJSON(STORAGE.PREFS, state.prefs);
      $("mosaic-grid").className = "mosaic-grid layout-grid";
      $("btn-mosaic-grid").classList.add("active");
      $("btn-mosaic-focus").classList.remove("active");
      recordCurrentMosaic();
    });
    $("btn-mosaic-focus").addEventListener("click", () => {
      state.prefs.mosaicLayout = "focus";
      saveJSON(STORAGE.PREFS, state.prefs);
      $("mosaic-grid").className = "mosaic-grid layout-focus";
      $("btn-mosaic-focus").classList.add("active");
      $("btn-mosaic-grid").classList.remove("active");
      recordCurrentMosaic();
    });
    document.querySelectorAll("[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => applyMosaicPreset(btn.dataset.preset));
    });
    $("btn-exit-mosaic").addEventListener("click", () => {
      const first = state.byId.get(state.mosaicIds[state.mosaicFocusAudio]) || state.current;
      setMode("window", { skipDefaultTune: true });
      if (first) tuneStream(first);
    });

    // Atlas Overlay events
    $("btn-atlas-close").addEventListener("click", closeAtlas);
    document.querySelectorAll(".atlas-tab").forEach((b) => {
      b.addEventListener("click", () => switchAtlasTab(b.dataset.tab));
    });
    $("biome-ribbon").addEventListener("click", (e) => {
      const chip = e.target.closest(".biome-chip");
      if (!chip) return;
      state.selectedGroup = chip.dataset.group;
      renderBiomeRibbon();
      renderPortalsGrid();
    });
    document.querySelectorAll(".solar-pill").forEach((p) => {
      p.addEventListener("click", () => {
        state.solarFilter = p.dataset.solar;
        document.querySelectorAll(".solar-pill").forEach((x) => x.classList.toggle("active", x === p));
        renderPortalsGrid();
      });
    });
    $("chk-24x7").addEventListener("change", (e) => {
      state.only24x7 = e.target.checked;
      renderPortalsGrid();
    });

    const onSearch = (val) => {
      state.search = val;
      $("atlas-search-clear").classList.toggle("hidden", !val);
      renderAtlasActiveTab();
    };
    $("atlas-search-input").addEventListener("input", (e) => onSearch(e.target.value));
    $("atlas-search-clear").addEventListener("click", () => {
      $("atlas-search-input").value = "";
      onSearch("");
    });

    $("portal-grid").addEventListener("click", (e) => {
      const favBtn = e.target.closest("[data-fav]");
      if (favBtn) { e.stopPropagation(); toggleFavorite(favBtn.dataset.fav); return; }
      const pinBtn = e.target.closest("[data-pin]");
      if (pinBtn) { e.stopPropagation(); pinToMosaic(state.byId.get(pinBtn.dataset.pin)); return; }
      const card = e.target.closest(".portal-card");
      if (!card) return;
      const s = state.byId.get(card.dataset.id);
      if (s) {
        captureWatchOrigin("portals", { streamId: s.id });
        closeAtlas({ keepSelection: true });
        tuneStream(s);
      }
    });

    $("expedition-grid").addEventListener("click", (e) => {
      const editCustom = e.target.closest("[data-exp-edit-custom]");
      if (editCustom) {
        window.LocalLibraryUI?.openEditDrift(editCustom.dataset.expEditCustom, true);
        return;
      }
      const editTour = e.target.closest("[data-exp-edit]");
      if (editTour) {
        window.LocalLibraryUI?.openEditDrift(editTour.dataset.expEdit, false);
        return;
      }
      const delCustom = e.target.closest("[data-exp-del-custom]");
      if (delCustom) {
        deleteCustomDrift(delCustom.dataset.expDelCustom);
        return;
      }
      const customBtn = e.target.closest("[data-exp-custom]");
      if (customBtn) {
        const cd = getAllSavedDrifts().find((x) => x.id === customBtn.dataset.expCustom);
        if (cd) {
          captureWatchOrigin("expeditions", { tourId: cd.id });
          closeAtlas({ keepSelection: true });
          startExpedition({ id: cd.id, name: cd.name, stream_ids: cd.stream_ids });
        }
        return;
      }
      const dBtn = e.target.closest("[data-exp-drift]");
      if (dBtn) {
        const t = state.tours.find((x) => x.id === dBtn.dataset.expDrift);
        if (t) {
          captureWatchOrigin("expeditions", { tourId: t.id });
          closeAtlas({ keepSelection: true });
          startExpedition(t);
        }
        return;
      }
      const mBtn = e.target.closest("[data-exp-mosaic]");
      if (mBtn) {
        const t = state.tours.find((x) => x.id === mBtn.dataset.expMosaic);
        if (t && t.stream_ids.length) {
          state.mosaicIds = t.stream_ids.slice(0, 4);
          while (state.mosaicIds.length < 4) state.mosaicIds.push(t.stream_ids[0]);
          state.mosaicName = `${t.name} Wall`;
          saveJSON(STORAGE.MOSAIC, state.mosaicIds);
          captureWatchOrigin("expeditions", { tourId: t.id });
          closeAtlas({ keepSelection: true });
          setMode("mosaic");
        }
      }
    });

    // Enable TV remote mode & focus handling immediately on Fire TV / Android TV
    if (isTvUA) {
      document.body.classList.add("remote-nav", "is-tv-app");
    }

    // Hide TV focus outlines when switching back to mouse/touch (except explicit TV UA)
    document.addEventListener("pointerdown", (e) => {
      if (!isTvUA && (e.pointerType === "touch" || e.pointerType === "mouse")) {
        document.body.classList.remove("remote-nav");
        clearTvFocus();
      }
    }, { passive: true });

    // Keyboard & Fire TV Stick Remote navigation
    document.addEventListener("keydown", (e) => {
      const inInput = ["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName) &&
        !["range", "checkbox"].includes((document.activeElement?.type || "").toLowerCase());
      if (inInput) {
        if (e.key === "Escape") {
          e.preventDefault();
          document.activeElement.blur();
        } else if (e.key === "Enter") {
          e.preventDefault();
          document.activeElement.blur();
        } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const inp = document.activeElement;
          inp.blur();
          enableRemoteMode();
          state.tvFocusEl = inp;
          moveRemoteFocus(e.key, getRemoteScope(), { instant: !!e.repeat });
        }
        return;
      }

      if (e.key === "Escape" || e.key === "Backspace") {
        if (handleBackAction()) e.preventDefault();
        return;
      }

      if (e.key === "MediaPlay") {
        e.preventDefault();
        const vid = activeVideoEl();
        if (vid) vid.play().catch(() => {});
        showHud(true);
        return;
      }
      if (e.key === "MediaPause") {
        e.preventDefault();
        const vid = activeVideoEl();
        if (vid) vid.pause();
        showHud(true);
        return;
      }
      if (e.key === "MediaTrackNext") { e.preventDefault(); if (!state.onHome && !state.atlasOpen) stepStream(1); return; }
      if (e.key === "MediaTrackPrevious") { e.preventDefault(); if (!state.onHome && !state.atlasOpen) stepStream(-1); return; }

      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter"].includes(e.key)) {
        e.preventDefault();
        enableRemoteMode();

        // Mark rapid/held D-pad keys so CSS transitions drop to zero latency
        const nowMs = Date.now();
        const isFast = !!e.repeat || (nowMs - state.lastKeyTs < 170);
        state.lastKeyTs = nowMs;
        if (isFast) {
          document.body.classList.add("remote-fast");
          clearTimeout(state.remoteFastTimer);
          state.remoteFastTimer = setTimeout(() => document.body.classList.remove("remote-fast"), 180);
        }

        if (isYtActive() && !state.userMuted && state.ytMuted && !state.onHome && state.mode !== "mosaic") {
          applyYtAudio();
          updateAudioUI();
        }
        const curVid = activeVideoEl();
        if (!isYtActive() && !state.userMuted && curVid && curVid.muted && !state.onHome && state.mode !== "mosaic") {
          curVid.muted = false;
          curVid.volume = state.userVol || 1;
          updateAudioUI();
        }
        const scope = getRemoteScope();

        if (scope.name === "live" && state.zen) {
          toggleZen(false);
          setTvFocus($("btn-play"), { scroll: false });
          return;
        }

        // Mosaic Wall clean screen: D-pad selects among the 4 screens; OK opens that screen's options!
        if (scope.name === "mosaic" && document.body.classList.contains("hud-hidden")) {
          if (e.key === "Enter") {
            const targetIdx = state.mosaicSelectedIdx >= 0 ? state.mosaicSelectedIdx : (state.mosaicFocusAudio || 0);
            const tiles = document.querySelectorAll("#mosaic-grid .mosaic-tile");
            const actionBtn = tiles[targetIdx]?.querySelector('[data-act="audio"]') || $("btn-mosaic-home");
            showHud(true);
            if (actionBtn) setTvFocus(actionBtn, { scroll: false });
          } else {
            moveMosaicTileSelection(e.key);
          }
          return;
        }

        if (scope.name === "live" && document.body.classList.contains("hud-hidden")) {
          if (e.key === "ArrowUp") {
            stepStream(1, { quiet: true });
            return;
          }
          if (e.key === "ArrowDown") {
            stepStream(-1, { quiet: true });
            return;
          }
          if (e.key === "ArrowLeft" && state.mode === "drift" && state.driftQueue.length) {
            openDriftQueue();
            return;
          }
          showHud(true);
          const def = defaultFocusForScope(scope);
          if (def) setTvFocus(def, { scroll: false });
          return;
        }
        if (scope.name === "drift-queue" && e.key === "ArrowRight") {
          closeDriftQueue({ restoreFocus: true });
          return;
        }

        if (scope.name === "live" || scope.name === "mosaic") {
          showHud(true);
        }

        if (e.key === "Enter") {
          const cur = currentRemoteEl(scope) || defaultFocusForScope(scope);
          if (cur) {
            if (!state.tvFocusEl || state.tvFocusEl !== cur) setTvFocus(cur, { scroll: false });
            activateRemoteEl(cur);
          }
          return;
        }

        moveRemoteFocus(e.key, scope, { instant: isFast });
        return;
      }

      if (e.key === "z" || e.key === "Z") { e.preventDefault(); toggleZen(); return; }
      if (e.key === "h" || e.key === "H") {
        e.preventDefault();
        if (state.onHome && state.current) resumeCurrentStream();
        else openHome();
        return;
      }
      if (e.key === "e" || e.key === "E") { e.preventDefault(); state.atlasOpen ? closeAtlas() : openAtlas("portals"); return; }
      if (e.key === "/") { e.preventDefault(); openAtlas("portals"); $("atlas-search-input").focus(); return; }
      if (e.key === "r" || e.key === "R") { e.preventDefault(); jumpRandom(); return; }
      if (e.key === "d" || e.key === "D") { e.preventDefault(); if (state.mode === "drift") setMode("window", { skipDefaultTune: true }); else handleDriftTrigger(state.onHome); return; }
      if (e.key === "m" || e.key === "M") { e.preventDefault(); if (state.mode === "mosaic") setMode("window"); else handleMosaicTrigger(state.onHome); return; }
      if (e.key === "a" || e.key === "A") { e.preventDefault(); showHud(true); $("btn-audio-pop").click(); return; }
      if (e.key === "v" || e.key === "V") { e.preventDefault(); if (!state.onHome) showHud(true); togglePopover("settings-modal"); return; }
      if (e.key === "f" || e.key === "F") { e.preventDefault(); toggleAppFullscreen(); return; }
      if (e.key === "b" || e.key === "B") { e.preventDefault(); state.current && toggleFavorite(state.current.id); return; }
      if (e.key === "g" || e.key === "G") { e.preventDefault(); if (state.current && !state.onHome) openFlagModal(state.current.id); return; }
      if (e.key === "i" || e.key === "I") {
        e.preventDefault();
        const open = !$("placard-drawer").classList.toggle("hidden");
        $("btn-toggle-info")?.classList.toggle("is-open", open);
        $("btn-toggle-info")?.setAttribute("aria-expanded", open ? "true" : "false");
        showHud(true);
        return;
      }
      if ((e.key === "s" || e.key === "S") && state.mode === "drift" && !state.onHome && !state.atlasOpen) {
        e.preventDefault();
        toggleDriftShuffle();
        return;
      }
      if ((e.key === "l" || e.key === "L") && state.mode === "drift" && !state.onHome && !state.atlasOpen) {
        e.preventDefault();
        toggleDriftHold();
        return;
      }
      if (e.key === "u" || e.key === "U") {
        e.preventDefault();
        toggleMuteShortcut();
        return;
      }
      if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        adjustStreamVolume(0.1);
        return;
      }
      if (e.key === "-" || e.key === "_") {
        e.preventDefault();
        adjustStreamVolume(-0.1);
        return;
      }
      if (e.key === "?") {
        e.preventDefault();
        togglePopover("shortcuts-modal");
        return;
      }
      if ((e.key === "q" || e.key === "Q") && state.mode === "drift" && !state.onHome && !state.atlasOpen) {
        e.preventDefault();
        toggleDriftQueue();
        return;
      }
      if ((e.key === "x" || e.key === "X") && state.prefs.xrayBetaEnabled && !state.onHome && !state.atlasOpen) {
        e.preventDefault();
        window.XRayUI?.toggle();
        return;
      }
      if (e.key === " " && !state.atlasOpen) { e.preventDefault(); $("btn-play").click(); showHud(true); return; }
      if (e.key === "]") { e.preventDefault(); if (!state.onHome && !state.atlasOpen) stepStream(1); return; }
      if (e.key === "[") { e.preventDefault(); if (!state.onHome && !state.atlasOpen) stepStream(-1); return; }
    });
  }

  // 1-second heartbeat for Drift countdown, Hero Spotlight cycle & Local Camera Clock updates
  setInterval(() => {
    if (state.current) {
      const tel = window.ObservatoryMap.getStreamTelemetry(state.current);
      $("placard-time").textContent = tel.localTime;
    }
    if (state.prefs.heroAutoRotate && state.onHome && !state.atlasOpen && !state.heroPaused && !state.homeSearch && !state.homeGridView && state.heroPicks.length > 1 && $("welcome-portal").scrollTop < 120 && !document.body.classList.contains("remote-fast")) {
      state.heroTick++;
      if (state.heroTick >= 8) {
        state.heroTick = 0;
        scrollHeroTo(state.heroIdx + 1, true);
      }
    }
    if (state.sleepEndsAt > 0) {
      const remMs = state.sleepEndsAt - Date.now();
      if (remMs <= 0) {
        triggerSleepExpiry();
      } else {
        if (remMs < 10000 && state.prefs.soundscape !== "off") {
          soundscapes.setVolume(state.prefs.soundscapeVol * Math.max(0, remMs / 10000));
        }
        updateSleepUI();
      }
    }
    if (state.mode === "drift" && state.driftQueue.length && !state.onHome && !state.atlasOpen) {
      if (!state.driftHeld && !isCurrentPaused()) {
        state.driftElapsed++;
        if (state.driftElapsed >= state.prefs.dwellSec) {
          advanceDrift(1, true);
        } else {
          updateDriftUI();
        }
      }
    }
  }, 1000);


  bindEvents();
  if (window.LocalLibraryUI) {
    window.LocalLibraryUI.init({
      getLocalLib: () => state.localLib,
      getBaseStreams: () => state.baseStreams,
      getBaseTours: () => state.baseTours,
      getStreams: () => state.streams,
      getTours: () => state.tours,
      getHiddenStreams: () => state.hiddenStreams,
      getHiddenTours: () => state.hiddenTours,
      getCustomDrifts: () => state.customDrifts,
      getLibraryStats: () => state.libStats,
      getById: (id) => state.byId.get(id),
      isFavorite: (id) => state.favorites.has(id),
      getFavoritesCount: () => state.favorites.size,
      setFavorite: (id, on) => {
        if (on) state.favorites.add(id);
        else state.favorites.delete(id);
        saveJSON(STORAGE.FAVS, [...state.favorites]);
      },
      toggleFavorite: (id) => toggleFavorite(id),
      saveLocalLibAndRebuild,
      saveCustomDrift: (entry) => {
        const idx = state.customDrifts.findIndex((x) => x.id === entry.id);
        if (idx >= 0) state.customDrifts[idx] = entry;
        else state.customDrifts.unshift(entry);
        state.customDrifts = state.customDrifts.slice(0, 20);
        saveJSON(STORAGE.CUSTOM_DRIFTS, state.customDrifts);
        applyLocalCatalog();
      },
      deleteCustomDrift: (id) => deleteCustomDrift(id),
      clearCustomDrifts: () => {
        state.customDrifts = [];
        saveJSON(STORAGE.CUSTOM_DRIFTS, []);
        applyLocalCatalog();
      },
      resetLocalLibOnly: () => {
        state.localLib = window.LocalLibraryUI._helpers.EMPTY_LIB();
        saveLocalLibAndRebuild();
      },
      getFlaggedStream: (id) => state.flaggedStreams[id] || null,
      getAllFlagged: () => getAllFlaggedList(),
      getSkipFlagged: () => state.prefs.skipFlaggedInDrift !== false,
      setSkipFlagged: (on) => {
        state.prefs.skipFlaggedInDrift = !!on;
        applyVisualPrefs();
      },
      watchStreamById: (id) => {
        const s = state.byId.get(id);
        if (s) { closePopovers(); closeAtlas(); tuneStream(s); }
      },
      clearStreamFlag: (id) => clearStreamFlag(id),
      hideAllFlagged: () => {
        for (const id of Object.keys(state.flaggedStreams)) {
          const s = state.byId.get(id);
          if (!s) continue;
          if (s._isCustom) state.localLib.addedStreams = state.localLib.addedStreams.filter((x) => x.id !== id);
          else if (!state.localLib.hiddenStreamIds.includes(id)) state.localLib.hiddenStreamIds.push(id);
        }
        saveLocalLibAndRebuild();
        showToast("All flagged streams hidden (restore anytime in Hidden)");
      },
      clearAllFlags: () => {
        state.flaggedStreams = {};
        saveJSON(STORAGE.STREAM_FLAGS, {});
        syncFlagButton();
        renderPortalsGrid();
        showToast("All stream flags cleared");
      },
      factoryResetAll: () => {
        state.localLib = window.LocalLibraryUI._helpers.EMPTY_LIB();
        state.customDrifts = [];
        state.flaggedStreams = {};
        state.favorites = new Set();
        state.recents = [];
        state.prefs = { ...DEFAULT_PREFS };
        state.userMuted = false;
        state.userVol = 1;
        state.mosaicIds = [];
        saveJSON(STORAGE.LOCAL_LIB, state.localLib);
        saveJSON(STORAGE.CUSTOM_DRIFTS, []);
        saveJSON(STORAGE.STREAM_FLAGS, {});
        saveJSON(STORAGE.FAVS, []);
        saveJSON(STORAGE.RECENT, []);
        saveJSON(STORAGE.MOSAIC, []);
        saveJSON(STORAGE.MUTED, false);
        saveJSON(STORAGE.VOL, 1);
        applyLocalCatalog();
        applyVisualPrefs();
      },
      openSettingsTab: (tab) => {
        if ($("settings-modal").classList.contains("hidden")) togglePopover("settings-modal");
        switchSettingsTab(tab);
      },
      showToast: (msg, ms) => showToast(msg, ms || 2400),
    });
  }
  if (window.XRayUI) {
    window.XRayUI.init({
      isEnabled: () => !!state.prefs.xrayBetaEnabled,
      shouldAutoLoad: () => state.prefs.xrayAutoLoad !== false,
      getCurrentStream: () => state.current,
      getActiveVideoEl: () => activeVideoEl(),
      isHlsActive: () => !state.onHome && state.mode !== "mosaic" && embedLayerEl()?.classList.contains("hidden") !== false && state.current?.kind === "hls",
      showToast: (msg, ms) => showToast(msg, ms || 2400),
      disableBeta: () => {
        state.prefs.xrayBetaEnabled = false;
        applyVisualPrefs();
        showToast("Scene X-Ray (Beta) turned off");
      },
      onOpen: () => {
        clearTimeout(state.hudTimer);
        if (isRemoteMode()) {
          requestAnimationFrame(() => {
            const first = document.querySelector("#xray-panel .xr-scan-btn, #xray-panel .xr-tab.active");
            if (first) setTvFocus(first, { scroll: false });
          });
        }
      },
      onClose: (opts) => {
        if (!state.onHome && !state.atlasOpen) showHud(true);
        if (opts && opts.restoreFocus && isRemoteMode() && $("btn-xray") && !$("btn-xray").classList.contains("hidden")) {
          setTvFocus($("btn-xray"), { scroll: false });
        }
      },
    });
  }
  syncMosaicSlotIcons();
  initAmbilightLoop();
  setTimeout(() => ensureYtApi(), 800);
  loadCatalog();
})();
