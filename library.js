/* Local Library Studio — Browser-Stored Streams, Edits, Custom Drifts & Safe Resets */
window.LocalLibraryUI = (() => {
  "use strict";

  const EMPTY_LIB = () => ({
    addedStreams: [],
    streamEdits: {},
    hiddenStreamIds: [],
    tourEdits: {},
    hiddenTourIds: [],
  });

  const ui = {
    hooks: null,
    subTab: "cam-form", // cam-form | cams | drifts | flagged | reset
    editingStreamId: null,
    editingStreamIsCustom: false,
    camQuery: "",
    camFilter: "all", // all | custom | edited | fav | hidden
    driftQuery: "",
    editingDrift: null, // { id, isCustom, isNew, name, category, description, stream_ids: [] }
    driftPickQuery: "",
    camDraft: null,
  };

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => (
      { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
    ));
  }

  function safeUrl(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (/^https?:\/\//i.test(s)) return s;
    return "";
  }

  function parseStreamUrl(raw) {
    const s = String(raw || "").trim();
    if (!s) return null;

    // Bare 11-char YouTube ID
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) {
      return {
        kind: "youtube",
        video_id: s,
        url: `https://www.youtube.com/watch?v=${s}`,
        logo: `https://i.ytimg.com/vi/${s}/hqdefault.jpg`,
      };
    }

    // YouTube URLs
    const ytMatch = s.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|live\/|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i);
    if (ytMatch) {
      const id = ytMatch[1];
      return {
        kind: "youtube",
        video_id: id,
        url: `https://www.youtube.com/watch?v=${id}`,
        logo: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      };
    }

    // Direct HLS stream (.m3u8)
    if (/^https?:\/\/.+\.m3u8(\?.*)?$/i.test(s)) {
      return {
        kind: "hls",
        video_id: "",
        url: s,
        logo: "",
      };
    }

    // Twitch URL
    const twMatch = s.match(/twitch\.tv\/([A-Za-z0-9_]{2,32})/i);
    if (twMatch) {
      const ch = twMatch[1];
      return {
        kind: "twitch",
        video_id: "",
        url: `https://www.twitch.tv/${ch}`,
        suggestedName: ch,
        logo: "",
      };
    }

    // Fallback generic HTTP(S) HLS URL
    if (/^https?:\/\//i.test(s)) {
      return {
        kind: "hls",
        video_id: "",
        url: s,
        logo: "",
      };
    }

    return null;
  }

  function normalizeLocalLib(raw) {
    const out = EMPTY_LIB();
    if (!raw || typeof raw !== "object") return out;
    if (Array.isArray(raw.addedStreams)) {
      out.addedStreams = raw.addedStreams
        .filter((s) => s && typeof s.id === "string" && typeof s.name === "string" && typeof s.url === "string")
        .map((s) => {
          const parsed = parseStreamUrl(s.video_id || s.url) || { kind: s.kind || "hls", url: "", video_id: s.video_id || "", logo: "" };
          const cleanUrl = safeUrl(s.url) || safeUrl(parsed.url);
          const lat = Number(s.geo?.lat);
          const lon = Number(s.geo?.lon);
          return {
            id: s.id.trim(),
            name: s.name.trim().slice(0, 90),
            group: String(s.group || "Custom Cameras").trim().slice(0, 48) || "Custom Cameras",
            location: String(s.location || "").trim().slice(0, 80),
            description: String(s.description || "").trim().slice(0, 400),
            cadence: s.cadence === "Daylight" || s.cadence === "Event" ? s.cadence : "24/7",
            kind: s.kind || parsed.kind,
            url: cleanUrl,
            video_id: String(s.video_id || parsed.video_id || "").trim(),
            logo: safeUrl(s.logo) || safeUrl(parsed.logo) || "",
            source_label: String(s.source_label || "Custom").trim().slice(0, 48),
            geo: {
              lat: Number.isFinite(lat) ? lat : 20,
              lon: Number.isFinite(lon) ? lon : 0,
              orbit: !!s.geo?.orbit,
            },
          };
        })
        .filter((s) => s.id && s.name && s.url);
    }
    if (raw.streamEdits && typeof raw.streamEdits === "object") {
      for (const [id, ed] of Object.entries(raw.streamEdits)) {
        if (!id || !ed || typeof ed !== "object") continue;
        const clean = {};
        for (const k of ["name", "group", "location", "description", "cadence", "url", "video_id", "logo", "kind"]) {
          if (typeof ed[k] === "string") clean[k] = ed[k].trim();
        }
        if (ed.geo && typeof ed.geo === "object") {
          const lat = Number(ed.geo.lat);
          const lon = Number(ed.geo.lon);
          if (Number.isFinite(lat) && Number.isFinite(lon)) {
            clean.geo = { lat, lon, orbit: !!ed.geo.orbit };
          }
        }
        if (Object.keys(clean).length) out.streamEdits[id] = clean;
      }
    }
    if (Array.isArray(raw.hiddenStreamIds)) {
      out.hiddenStreamIds = [...new Set(raw.hiddenStreamIds.filter((x) => typeof x === "string" && x))];
    }
    if (raw.tourEdits && typeof raw.tourEdits === "object") {
      for (const [id, ed] of Object.entries(raw.tourEdits)) {
        if (!id || !ed || typeof ed !== "object") continue;
        const clean = {};
        if (typeof ed.name === "string" && ed.name.trim()) clean.name = ed.name.trim().slice(0, 80);
        if (typeof ed.category === "string" && ed.category.trim()) clean.category = ed.category.trim().slice(0, 48);
        if (typeof ed.description === "string") clean.description = ed.description.trim().slice(0, 320);
        if (Array.isArray(ed.stream_ids)) {
          clean.stream_ids = ed.stream_ids.filter((x) => typeof x === "string" && x);
        }
        if (Object.keys(clean).length) out.tourEdits[id] = clean;
      }
    }
    if (Array.isArray(raw.hiddenTourIds)) {
      out.hiddenTourIds = [...new Set(raw.hiddenTourIds.filter((x) => typeof x === "string" && x))];
    }
    return out;
  }

  function mergeCatalog({ baseStreams = [], baseTours = [], localLib, customDrifts = [] }) {
    const lib = normalizeLocalLib(localLib);
    const hiddenS = new Set(lib.hiddenStreamIds);
    const hiddenT = new Set(lib.hiddenTourIds);

    const streams = [];
    const hiddenStreams = [];
    for (const bs of baseStreams) {
      const ed = lib.streamEdits[bs.id];
      const merged = ed ? {
        ...bs,
        ...ed,
        geo: ed.geo ? { ...ed.geo } : (bs.geo ? { ...bs.geo } : undefined),
        _edited: true,
        _urlEdited: !!((ed.url && ed.url !== bs.url) || (ed.video_id && ed.video_id !== bs.video_id)),
      } : { ...bs };
      if (hiddenS.has(bs.id)) {
        hiddenStreams.push(merged);
      } else {
        streams.push(merged);
      }
    }

    for (const cs of lib.addedStreams) {
      streams.push({
        ...cs,
        play_url: cs.url,
        _isCustom: true,
      });
    }

    const byId = new Map(streams.map((s) => [s.id, s]));

    const tours = [];
    const hiddenTours = [];
    for (const bt of baseTours) {
      const ed = lib.tourEdits[bt.id];
      const rawIds = ed?.stream_ids ? ed.stream_ids : (bt.stream_ids || []);
      const validIds = rawIds.filter((id) => byId.has(id));
      const merged = {
        ...bt,
        ...(ed ? {
          ...(ed.name ? { name: ed.name } : {}),
          ...(ed.category ? { category: ed.category } : {}),
          ...(ed.description !== undefined ? { description: ed.description } : {}),
        } : {}),
        stream_ids: validIds,
        _edited: !!ed,
      };
      if (hiddenT.has(bt.id)) {
        hiddenTours.push(merged);
      } else if (merged.stream_ids.length || ed) {
        tours.push(merged);
      }
    }

    // Recompute groups preserving original ordering + appending custom groups
    const groupCounts = new Map();
    for (const s of streams) {
      groupCounts.set(s.group, (groupCounts.get(s.group) || 0) + 1);
    }
    const groups = [...groupCounts.entries()].map(([name, count]) => ({ name, count }));

    return {
      streams,
      byId,
      tours,
      groups,
      hiddenStreams,
      hiddenTours,
      stats: {
        addedStreams: lib.addedStreams.length,
        editedStreams: Object.keys(lib.streamEdits).length,
        hiddenStreams: hiddenStreams.length,
        editedTours: Object.keys(lib.tourEdits).length,
        hiddenTours: hiddenTours.length,
        customDrifts: Array.isArray(customDrifts) ? customDrifts.length : 0,
      },
    };
  }

  function rootEl() {
    return document.getElementById("library-studio-root");
  }

  function getLib() {
    return ui.hooks.getLocalLib();
  }

  function getAllBaseAndCustomGroups() {
    const names = new Set();
    for (const s of ui.hooks.getBaseStreams()) if (s.group) names.add(s.group);
    for (const s of ui.hooks.getStreams()) if (s.group) names.add(s.group);
    names.add("Custom Cameras");
    return [...names];
  }

  function makeBlankCamDraft() {
    const grps = getAllBaseAndCustomGroups();
    return {
      rawUrl: "",
      name: "",
      group: grps[0] || "Custom Cameras",
      newGroup: "",
      location: "",
      cadence: "24/7",
      lat: "",
      lon: "",
      logo: "",
      description: "",
      addFav: true,
    };
  }

  function startEditStream(streamId) {
    const lib = getLib();
    const custom = lib.addedStreams.find((s) => s.id === streamId);
    const cur = custom || ui.hooks.getById(streamId) || ui.hooks.getBaseStreams().find((s) => s.id === streamId);
    if (!cur) return;
    ui.editingStreamId = streamId;
    ui.editingStreamIsCustom = !!custom;
    ui.subTab = "cam-form";
    ui.camDraft = {
      rawUrl: cur.video_id && cur.kind === "youtube" ? `https://www.youtube.com/watch?v=${cur.video_id}` : (cur.url || ""),
      name: cur.name || "",
      group: cur.group || "Custom Cameras",
      newGroup: "",
      location: cur.location || "",
      cadence: cur.cadence || "24/7",
      lat: cur.geo && Number.isFinite(Number(cur.geo.lat)) ? String(cur.geo.lat) : "",
      lon: cur.geo && Number.isFinite(Number(cur.geo.lon)) ? String(cur.geo.lon) : "",
      logo: cur.logo || "",
      description: cur.description || "",
      addFav: ui.hooks.isFavorite(streamId),
    };
    render();
  }

  function startEditDrift(tourId, isCustom = false) {
    if (tourId === null) {
      ui.editingDrift = {
        id: null,
        isCustom: true,
        isNew: true,
        name: "",
        category: "Custom",
        description: "",
        stream_ids: [],
      };
    } else if (isCustom) {
      const cd = ui.hooks.getCustomDrifts().find((d) => d.id === tourId);
      if (!cd) return;
      ui.editingDrift = {
        id: cd.id,
        isCustom: true,
        isNew: false,
        name: cd.name || "",
        category: "Custom",
        description: "",
        stream_ids: [...(cd.stream_ids || [])].filter((id) => ui.hooks.getById(id)),
      };
    } else {
      const t = ui.hooks.getTours().find((x) => x.id === tourId) || ui.hooks.getBaseTours().find((x) => x.id === tourId);
      if (!t) return;
      ui.editingDrift = {
        id: t.id,
        isCustom: false,
        isNew: false,
        name: t.name || "",
        category: t.category || "Expedition",
        description: t.description || "",
        stream_ids: [...(t.stream_ids || [])].filter((id) => ui.hooks.getById(id)),
      };
    }
    ui.driftPickQuery = "";
    ui.subTab = "drifts";
    render();
  }

  function syncDraftFromDom(root) {
    if (!ui.camDraft || !root) return;
    const g = (id) => root.querySelector(`#${id}`);
    if (g("lib-cam-url")) ui.camDraft.rawUrl = g("lib-cam-url").value;
    if (g("lib-cam-name")) ui.camDraft.name = g("lib-cam-name").value;
    if (g("lib-cam-group")) ui.camDraft.group = g("lib-cam-group").value;
    if (g("lib-cam-newgroup")) ui.camDraft.newGroup = g("lib-cam-newgroup").value;
    if (g("lib-cam-loc")) ui.camDraft.location = g("lib-cam-loc").value;
    if (g("lib-cam-cadence")) ui.camDraft.cadence = g("lib-cam-cadence").value;
    if (g("lib-cam-lat")) ui.camDraft.lat = g("lib-cam-lat").value;
    if (g("lib-cam-lon")) ui.camDraft.lon = g("lib-cam-lon").value;
    if (g("lib-cam-logo")) ui.camDraft.logo = g("lib-cam-logo").value;
    if (g("lib-cam-desc")) ui.camDraft.description = g("lib-cam-desc").value;
    if (g("lib-cam-fav")) ui.camDraft.addFav = !!g("lib-cam-fav").checked;
  }

  async function autoFillFromUrl(root) {
    syncDraftFromDom(root);
    const parsed = parseStreamUrl(ui.camDraft.rawUrl);
    if (!parsed) {
      ui.hooks.showToast("Paste a YouTube URL/ID, Twitch URL, or .m3u8 HLS link first", 2600);
      return;
    }
    if (parsed.logo && !ui.camDraft.logo) ui.camDraft.logo = parsed.logo;
    if (parsed.suggestedName && !ui.camDraft.name) ui.camDraft.name = parsed.suggestedName;
    if (parsed.kind === "youtube") {
      try {
        const r = await fetch(`https://www.youtube.com/oembed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${parsed.video_id}`)}&format=json`);
        if (r.ok) {
          const d = await r.json();
          if (d.title) ui.camDraft.name = String(d.title).slice(0, 90);
          if (d.thumbnail_url && !ui.camDraft.logo) ui.camDraft.logo = d.thumbnail_url;
          if (d.author_name && !ui.camDraft.location) ui.camDraft.location = String(d.author_name).slice(0, 80);
          ui.hooks.showToast("Auto-filled title & thumbnail from YouTube");
        } else {
          ui.hooks.showToast("Video ID detected — thumbnail filled");
        }
      } catch {
        ui.hooks.showToast("Video ID detected — thumbnail filled");
      }
    } else if (parsed.kind === "twitch") {
      ui.hooks.showToast(`Detected Twitch channel: ${parsed.suggestedName}`);
    } else {
      ui.hooks.showToast("Detected direct HLS stream URL");
    }
    render();
  }

  function saveCamForm(root) {
    syncDraftFromDom(root);
    const d = ui.camDraft;
    const parsed = parseStreamUrl(d.rawUrl);
    if (!parsed) {
      ui.hooks.showToast("Enter a valid YouTube link/ID, Twitch link, or HLS .m3u8 URL", 2800);
      return;
    }
    const name = d.name.trim() || parsed.suggestedName || (parsed.kind === "youtube" ? `YouTube ${parsed.video_id}` : "Custom Live Stream");
    const group = d.group === "__NEW__" ? (d.newGroup.trim().slice(0, 48) || "Custom Cameras") : (d.group || "Custom Cameras");
    const lat = d.lat.trim() !== "" ? Number(d.lat) : NaN;
    const lon = d.lon.trim() !== "" ? Number(d.lon) : NaN;
    const geo = Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon, orbit: false } : undefined;
    const logo = safeUrl(d.logo) || parsed.logo || "";
    const lib = getLib();

    let savedId;
    if (ui.editingStreamId && !ui.editingStreamIsCustom) {
      savedId = ui.editingStreamId;
      lib.streamEdits[savedId] = {
        name: name.slice(0, 90),
        group,
        location: d.location.trim().slice(0, 80),
        description: d.description.trim().slice(0, 400),
        cadence: d.cadence,
        kind: parsed.kind,
        url: parsed.url,
        video_id: parsed.video_id || "",
        logo,
        ...(geo ? { geo } : {}),
      };
      ui.hooks.showToast(`Updated "${name}" locally`);
    } else if (ui.editingStreamId && ui.editingStreamIsCustom) {
      savedId = ui.editingStreamId;
      const idx = lib.addedStreams.findIndex((s) => s.id === savedId);
      const entry = {
        id: savedId,
        name: name.slice(0, 90),
        group,
        location: d.location.trim().slice(0, 80),
        description: d.description.trim().slice(0, 400),
        cadence: d.cadence,
        kind: parsed.kind,
        url: parsed.url,
        video_id: parsed.video_id || "",
        logo,
        source_label: "Custom",
        geo: geo || { lat: 20, lon: 0, orbit: false },
      };
      if (idx >= 0) lib.addedStreams[idx] = entry;
      else lib.addedStreams.push(entry);
      ui.hooks.showToast(`Updated custom cam "${name}"`);
    } else {
      savedId = `custom.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 5)}`;
      lib.addedStreams.push({
        id: savedId,
        name: name.slice(0, 90),
        group,
        location: d.location.trim().slice(0, 80),
        description: d.description.trim().slice(0, 400),
        cadence: d.cadence,
        kind: parsed.kind,
        url: parsed.url,
        video_id: parsed.video_id || "",
        logo,
        source_label: "Custom",
        geo: geo || { lat: 20, lon: 0, orbit: false },
      });
      ui.hooks.showToast(`Added "${name}" to your library`);
    }

    if (d.addFav && !ui.hooks.isFavorite(savedId)) ui.hooks.setFavorite(savedId, true);
    else if (!d.addFav && ui.editingStreamId && ui.hooks.isFavorite(savedId)) ui.hooks.setFavorite(savedId, false);

    ui.editingStreamId = null;
    ui.editingStreamIsCustom = false;
    ui.camDraft = makeBlankCamDraft();
    ui.hooks.saveLocalLibAndRebuild();
    render();
  }

  function renderCamFormPane() {
    if (!ui.camDraft) ui.camDraft = makeBlankCamDraft();
    const d = ui.camDraft;
    const grps = getAllBaseAndCustomGroups();
    if (d.group && d.group !== "__NEW__" && !grps.includes(d.group)) grps.push(d.group);
    const title = ui.editingStreamId
      ? (ui.editingStreamIsCustom ? "Edit Custom Stream" : "Edit Stream (Local Override)")
      : "Add New Stream";
    return (
      `<div class="lib-section">` +
        `<div class="lib-sec-head"><h4>${esc(title)}</h4>` +
        (ui.editingStreamId ? `<button class="lib-mini-btn" id="lib-cam-cancel" type="button">Cancel Edit</button>` : "") +
        `</div>` +
        `<div class="lib-row-url">` +
          `<input class="lib-input" id="lib-cam-url" type="text" placeholder="Paste YouTube URL / ID, Twitch URL, or .m3u8 link" value="${esc(d.rawUrl)}" />` +
          `<button class="lib-mini-btn accent" id="lib-cam-autofill" type="button">Auto-Fill</button>` +
        `</div>` +
        `<div class="lib-grid-2">` +
          `<label class="lib-field"><span>Name</span><input class="lib-input" id="lib-cam-name" type="text" placeholder="Stream title" value="${esc(d.name)}" /></label>` +
          `<label class="lib-field"><span>Group</span><select class="lib-input" id="lib-cam-group">` +
            grps.map((g) => `<option value="${esc(g)}"${d.group === g ? " selected" : ""}>${esc(g)}</option>`).join("") +
            `<option value="__NEW__"${d.group === "__NEW__" ? " selected" : ""}>+ New Group…</option>` +
          `</select></label>` +
        `</div>` +
        `<input class="lib-input${d.group === "__NEW__" ? "" : " hidden"}" id="lib-cam-newgroup" type="text" placeholder="New group name" value="${esc(d.newGroup)}" />` +
        `<div class="lib-grid-2">` +
          `<label class="lib-field"><span>Location (optional)</span><input class="lib-input" id="lib-cam-loc" type="text" placeholder="City, Country" value="${esc(d.location)}" /></label>` +
          `<label class="lib-field"><span>Schedule</span><select class="lib-input" id="lib-cam-cadence">` +
            ["24/7", "Daylight", "Event"].map((c) => `<option value="${c}"${d.cadence === c ? " selected" : ""}>${c}</option>`).join("") +
          `</select></label>` +
        `</div>` +
        `<div class="lib-grid-2">` +
          `<label class="lib-field"><span>Latitude (optional)</span><input class="lib-input" id="lib-cam-lat" type="text" placeholder="e.g. 29.90" value="${esc(d.lat)}" /></label>` +
          `<label class="lib-field"><span>Longitude (optional)</span><input class="lib-input" id="lib-cam-lon" type="text" placeholder="e.g. -81.31" value="${esc(d.lon)}" /></label>` +
        `</div>` +
        `<label class="lib-field"><span>Thumbnail URL (auto-filled for YouTube)</span><input class="lib-input" id="lib-cam-logo" type="text" placeholder="https://…" value="${esc(d.logo)}" /></label>` +
        `<label class="lib-field"><span>Description (optional)</span><input class="lib-input" id="lib-cam-desc" type="text" placeholder="Short description" value="${esc(d.description)}" /></label>` +
        `<label class="set-toggle sm"><span>Save to My List / Favorites</span><input type="checkbox" id="lib-cam-fav"${d.addFav ? " checked" : ""} /></label>` +
        `<div class="lib-actions">` +
          `<button class="lib-primary-btn" id="lib-cam-save" type="button">${ui.editingStreamId ? "Save Changes" : "Add Stream"}</button>` +
          (ui.editingStreamId && !ui.editingStreamIsCustom && getLib().streamEdits[ui.editingStreamId]
            ? `<button class="lib-danger-btn" id="lib-cam-reset-one" type="button">Reset to Default</button>`
            : "") +
        `</div>` +
      `</div>`
    );
  }

  function renderCamsPane() {
    const lib = getLib();
    const q = ui.camQuery.trim().toLowerCase();
    const hiddenSet = new Set(lib.hiddenStreamIds);
    const activeStreams = ui.hooks.getStreams();
    const hiddenStreams = ui.hooks.getHiddenStreams();
    const all = [
      ...activeStreams.map((s) => ({ s, hidden: false })),
      ...hiddenStreams.map((s) => ({ s, hidden: true })),
    ];
    const filtered = all.filter(({ s, hidden }) => {
      if (ui.camFilter === "custom" && !s._isCustom) return false;
      if (ui.camFilter === "edited" && !s._edited) return false;
      if (ui.camFilter === "fav" && !ui.hooks.isFavorite(s.id)) return false;
      if (ui.camFilter === "hidden" && !hidden) return false;
      if (ui.camFilter !== "hidden" && hidden) return false;
      if (q && !`${s.name} ${s.group || ""} ${s.location || ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const shown = filtered.slice(0, 60);
    const chips = [
      ["all", `Active (${activeStreams.length})`],
      ["custom", `Custom (${lib.addedStreams.length})`],
      ["edited", `Edited (${Object.keys(lib.streamEdits).length})`],
      ["fav", `Favorites (${ui.hooks.getFavoritesCount()})`],
      ["hidden", `Hidden (${hiddenStreams.length})`],
    ];
    return (
      `<div class="lib-section">` +
        `<input class="lib-input" id="lib-cams-search" type="search" placeholder="Search streams to favorite, edit, hide, or restore…" value="${esc(ui.camQuery)}" />` +
        `<div class="lib-chips">` +
          chips.map(([k, l]) => `<button class="lib-chip${ui.camFilter === k ? " active" : ""}" data-lib-cfilter="${k}" type="button">${esc(l)}</button>`).join("") +
        `</div>` +
        `<div class="lib-list">` +
          (shown.length ? shown.map(({ s, hidden }) => {
            const isFav = ui.hooks.isFavorite(s.id);
            const flag = ui.hooks.getFlaggedStream?.(s.id);
            const badges = [
              s._isCustom ? `<i class="lib-tag ok">Custom</i>` : "",
              s._edited ? `<i class="lib-tag">Edited</i>` : "",
              flag ? `<i class="lib-tag warn">${esc(flag.reason === "highlight" ? "Reel" : flag.reason === "placeholder" ? "Offline Screen" : "Broken")}</i>` : "",
              hidden ? `<i class="lib-tag warn">Hidden</i>` : "",
            ].join("");
            return (
              `<div class="lib-row">` +
                `<div class="lib-row-meta">` +
                  `<strong>${esc(s.name)} ${badges}</strong>` +
                  `<small>${esc(s.group || "")}${s.location ? ` • ${esc(s.location)}` : ""}</small>` +
                `</div>` +
                `<div class="lib-row-ops">` +
                  (!hidden ? `<button class="lib-op${isFav ? " fav-on" : ""}" data-lib-fav="${esc(s.id)}" type="button" title="Toggle Favorite">★</button>` : "") +
                  (!hidden ? `<button class="lib-op" data-lib-edit-cam="${esc(s.id)}" type="button">Edit</button>` : "") +
                  (s._edited && !s._isCustom ? `<button class="lib-op" data-lib-reset-cam="${esc(s.id)}" type="button">Reset</button>` : "") +
                  (s._isCustom
                    ? `<button class="lib-op del" data-lib-del-cam="${esc(s.id)}" type="button">Del</button>`
                    : (hiddenSet.has(s.id)
                        ? `<button class="lib-op ok" data-lib-restore-cam="${esc(s.id)}" type="button">Restore</button>`
                        : `<button class="lib-op del" data-lib-hide-cam="${esc(s.id)}" type="button">Hide</button>`)) +
                `</div>` +
              `</div>`
            );
          }).join("") : `<div class="lib-empty">No streams match this filter.</div>`) +
          (filtered.length > shown.length ? `<div class="lib-empty">Showing first ${shown.length} of ${filtered.length} — refine search to find more.</div>` : "") +
        `</div>` +
      `</div>`
    );
  }

  function renderDriftEditorPane() {
    const ed = ui.editingDrift;
    const pq = ui.driftPickQuery.trim().toLowerCase();
    const stopSet = new Set(ed.stream_ids);
    const matches = ui.hooks.getStreams()
      .filter((s) => !stopSet.has(s.id) && (!pq || `${s.name} ${s.group || ""} ${s.location || ""}`.toLowerCase().includes(pq)))
      .slice(0, 24);
    return (
      `<div class="lib-section">` +
        `<div class="lib-sec-head"><h4>${ed.isNew ? "New Custom Drift" : (ed.isCustom ? "Edit Custom Drift" : "Edit Built-In Drift")}</h4><button class="lib-mini-btn" id="lib-dr-cancel" type="button">← Back</button></div>` +
        `<label class="lib-field"><span>Drift Name</span><input class="lib-input" id="lib-dr-name" type="text" placeholder="e.g. Morning Coffee Wildlife" value="${esc(ed.name)}" /></label>` +
        (!ed.isCustom ? `<label class="lib-field"><span>Description</span><input class="lib-input" id="lib-dr-desc" type="text" value="${esc(ed.description)}" /></label>` : "") +
        `<div class="lib-sub-label">Stops in Queue (${ed.stream_ids.length})</div>` +
        `<div class="lib-list compact">` +
          (ed.stream_ids.length ? ed.stream_ids.map((id, idx) => {
            const s = ui.hooks.getById(id);
            return (
              `<div class="lib-row">` +
                `<div class="lib-row-meta"><strong>${idx + 1}. ${esc(s?.name || id)}</strong><small>${esc(s?.group || "")}</small></div>` +
                `<div class="lib-row-ops">` +
                  `<button class="lib-op" data-lib-dr-move="${idx}" data-lib-dr-delta="-1" type="button"${idx === 0 ? " disabled" : ""}>↑</button>` +
                  `<button class="lib-op" data-lib-dr-move="${idx}" data-lib-dr-delta="1" type="button"${idx === ed.stream_ids.length - 1 ? " disabled" : ""}>↓</button>` +
                  `<button class="lib-op del" data-lib-dr-rem="${idx}" type="button">&times;</button>` +
                `</div>` +
              `</div>`
            );
          }).join("") : `<div class="lib-empty">No stops yet — add streams below.</div>`) +
        `</div>` +
        `<div class="lib-sub-label">Add Streams</div>` +
        `<input class="lib-input" id="lib-dr-pick-search" type="search" placeholder="Search streams to add…" value="${esc(ui.driftPickQuery)}" />` +
        `<div class="lib-list compact">` +
          matches.map((s) => (
            `<div class="lib-row">` +
              `<div class="lib-row-meta"><strong>${esc(s.name)}</strong><small>${esc(s.group || "")}</small></div>` +
              `<button class="lib-op ok" data-lib-dr-add="${esc(s.id)}" type="button">+ Add</button>` +
            `</div>`
          )).join("") +
        `</div>` +
        `<div class="lib-actions">` +
          `<button class="lib-primary-btn" id="lib-dr-save" type="button">Save Drift</button>` +
          (!ed.isNew && !ed.isCustom && getLib().tourEdits[ed.id]
            ? `<button class="lib-danger-btn" id="lib-dr-reset-one" type="button">Reset to Default</button>`
            : "") +
        `</div>` +
      `</div>`
    );
  }

  function renderDriftsPane() {
    if (ui.editingDrift) return renderDriftEditorPane();
    const lib = getLib();
    const customDrifts = ui.hooks.getCustomDrifts();
    const tours = ui.hooks.getTours();
    const hiddenTours = ui.hooks.getHiddenTours();
    return (
      `<div class="lib-section">` +
        `<div class="lib-sec-head"><h4>Custom &amp; Built-In Drifts</h4><button class="lib-mini-btn accent" id="lib-dr-new" type="button">+ New Drift</button></div>` +
        `<div class="lib-list">` +
          customDrifts.map((cd) => (
            `<div class="lib-row">` +
              `<div class="lib-row-meta"><strong>${esc(cd.name)} <i class="lib-tag ok">Custom</i></strong><small>${(cd.stream_ids || []).length} stops</small></div>` +
              `<div class="lib-row-ops">` +
                `<button class="lib-op" data-lib-edit-cdr="${esc(cd.id)}" type="button">Edit</button>` +
                `<button class="lib-op del" data-lib-del-cdr="${esc(cd.id)}" type="button">Del</button>` +
              `</div>` +
            `</div>`
          )).join("") +
          tours.map((t) => (
            `<div class="lib-row">` +
              `<div class="lib-row-meta"><strong>${esc(t.name)}${t._edited ? ` <i class="lib-tag">Edited</i>` : ""}</strong><small>${(t.stream_ids || []).length} stops • ${esc(t.category || "Expedition")}</small></div>` +
              `<div class="lib-row-ops">` +
                `<button class="lib-op" data-lib-edit-tour="${esc(t.id)}" type="button">Edit</button>` +
                (t._edited ? `<button class="lib-op" data-lib-reset-tour="${esc(t.id)}" type="button">Reset</button>` : "") +
                `<button class="lib-op del" data-lib-hide-tour="${esc(t.id)}" type="button">Hide</button>` +
              `</div>` +
            `</div>`
          )).join("") +
          hiddenTours.map((t) => (
            `<div class="lib-row">` +
              `<div class="lib-row-meta"><strong>${esc(t.name)} <i class="lib-tag warn">Hidden</i></strong><small>${(t.stream_ids || []).length} stops</small></div>` +
              `<div class="lib-row-ops">` +
                `<button class="lib-op ok" data-lib-restore-tour="${esc(t.id)}" type="button">Restore</button>` +
              `</div>` +
            `</div>`
          )).join("") +
        `</div>` +
      `</div>`
    );
  }

  function renderFlaggedPane() {
    const flags = ui.hooks.getAllFlagged?.() || [];
    const skipOn = !!ui.hooks.getSkipFlagged?.();
    const reasonLabel = (r) => r === "highlight" ? "Highlight Reel" : r === "placeholder" ? "Placeholder / Offline" : "Broken / Dead";
    return (
      `<div class="lib-section">` +
        `<div class="lib-sec-head"><h4>Flagged Streams (${flags.length})</h4>` +
          `<div class="lib-row-ops">` +
            (flags.length ? `<button class="lib-mini-btn" id="lib-fl-copy" type="button">Copy List</button>` : "") +
          `</div>` +
        `</div>` +
        `<label class="set-toggle sm"><span>Skip flagged streams in Drift &amp; Random</span><input type="checkbox" id="lib-fl-skip"${skipOn ? " checked" : ""} /></label>` +
        (flags.length
          ? `<div class="lib-list">` +
            flags.map((f) => {
              const s = ui.hooks.getById(f.id);
              const dateStr = f.ts ? new Date(f.ts).toLocaleDateString() : "";
              return (
                `<div class="lib-row lib-flag-row">` +
                  `<div class="lib-row-meta">` +
                    `<strong>${esc(s?.name || f.name || f.id)} <i class="lib-tag warn">${esc(reasonLabel(f.reason))}</i></strong>` +
                    `<small>${esc([s?.group, dateStr, f.note].filter(Boolean).join(" • "))}</small>` +
                  `</div>` +
                  `<div class="lib-row-ops">` +
                    (s ? `<button class="lib-op ok" data-lib-fl-watch="${esc(f.id)}" type="button">Watch</button>` : "") +
                    `<button class="lib-op" data-lib-fl-clear="${esc(f.id)}" type="button" title="Mark back live">Clear</button>` +
                    (s ? `<button class="lib-op" data-lib-edit-cam="${esc(f.id)}" type="button">Edit</button>` : "") +
                    (s ? (s._isCustom
                      ? `<button class="lib-op del" data-lib-del-cam="${esc(f.id)}" type="button">Del</button>`
                      : `<button class="lib-op del" data-lib-hide-cam="${esc(f.id)}" type="button">Hide</button>`) : "") +
                  `</div>` +
                `</div>`
              );
            }).join("") +
            `</div>` +
            `<div class="lib-actions">` +
              `<button class="lib-mini-btn" id="lib-fl-hide-all" type="button">Hide All Flagged</button>` +
              `<button class="lib-danger-btn" id="lib-fl-clear-all" type="button">Clear All Flags</button>` +
            `</div>`
          : `<div class="lib-empty">No streams flagged yet. While watching any stream showing a highlight reel, placeholder card, or dead feed, tap the <strong>Flag</strong> button in the top bar (or press <strong>G</strong>) to track it here.</div>`) +
      `</div>`
    );
  }

  function renderResetPane() {
    const st = ui.hooks.getLibraryStats();
    return (
      `<div class="lib-section">` +
        `<div class="set-stats">` +
          `<strong>Local Customizations Summary</strong>` +
          `<span>${st.addedStreams} custom cam${st.addedStreams === 1 ? "" : "s"} • ${st.editedStreams} edited • ${st.hiddenStreams} hidden</span>` +
          `<span>${st.customDrifts} custom drift${st.customDrifts === 1 ? "" : "s"} • ${st.editedTours} edited tour${st.editedTours === 1 ? "" : "s"} • ${st.hiddenTours} hidden • ${ui.hooks.getFavoritesCount()} favorites</span>` +
        `</div>` +
        `<div class="pop-action-grid settings-tools-grid">` +
          `<button class="pill-mini" id="lib-rst-hidden" type="button">Restore All Hidden</button>` +
          `<button class="pill-mini" id="lib-rst-cam-edits" type="button">Reset Cam Edits</button>` +
          `<button class="pill-mini" id="lib-rst-tour-edits" type="button">Reset Drift Edits</button>` +
          `<button class="pill-mini" id="lib-rst-custom-cams" type="button">Clear Custom Cams</button>` +
          `<button class="pill-mini" id="lib-rst-custom-drifts" type="button">Clear Custom Drifts</button>` +
          `<button class="pill-mini" id="lib-rst-library" type="button">Reset Library to Default</button>` +
        `</div>` +
        `<button class="lib-danger-btn full" id="lib-rst-factory" type="button">Factory Reset Everything (Library, Favorites, Recents &amp; Settings)</button>` +
        `<div class="lib-note">All edits stay strictly in this browser. The built-in catalog is never overwritten, so restoring defaults is always safe and instant.</div>` +
      `</div>`
    );
  }

  function render() {
    const root = rootEl();
    if (!root || !ui.hooks) return;
    const flagCount = (ui.hooks.getAllFlagged?.() || []).length;
    const tabs = [
      ["cam-form", ui.editingStreamId ? "Edit Cam" : "+ Add"],
      ["cams", "Cams"],
      ["drifts", "Drifts"],
      ["flagged", flagCount ? `Flagged (${flagCount})` : "Flagged"],
      ["reset", "Reset"],
    ];
    const body = ui.subTab === "cams"
      ? renderCamsPane()
      : ui.subTab === "drifts"
        ? renderDriftsPane()
        : ui.subTab === "flagged"
          ? renderFlaggedPane()
          : ui.subTab === "reset"
            ? renderResetPane()
            : renderCamFormPane();

    root.innerHTML =
      `<div class="lib-subtabs" role="tablist">` +
        tabs.map(([k, l]) => `<button class="lib-subtab${ui.subTab === k ? " active" : ""}" data-lib-sub="${k}" type="button">${esc(l)}</button>`).join("") +
      `</div>` +
      body;

    bind(root);
  }

  function bind(root) {
    root.querySelectorAll("[data-lib-sub]").forEach((b) => {
      b.addEventListener("click", () => {
        if (ui.subTab === "cam-form") syncDraftFromDom(root);
        ui.subTab = b.dataset.libSub;
        if (ui.subTab !== "drifts") ui.editingDrift = null;
        render();
      });
    });

    // Cam form bindings
    root.querySelector("#lib-cam-group")?.addEventListener("change", (e) => {
      syncDraftFromDom(root);
      root.querySelector("#lib-cam-newgroup")?.classList.toggle("hidden", e.target.value !== "__NEW__");
    });
    root.querySelector("#lib-cam-autofill")?.addEventListener("click", () => autoFillFromUrl(root));
    root.querySelector("#lib-cam-save")?.addEventListener("click", () => saveCamForm(root));
    root.querySelector("#lib-cam-cancel")?.addEventListener("click", () => {
      ui.editingStreamId = null;
      ui.editingStreamIsCustom = false;
      ui.camDraft = makeBlankCamDraft();
      render();
    });
    root.querySelector("#lib-cam-reset-one")?.addEventListener("click", () => {
      if (!ui.editingStreamId) return;
      delete getLib().streamEdits[ui.editingStreamId];
      ui.editingStreamId = null;
      ui.editingStreamIsCustom = false;
      ui.camDraft = makeBlankCamDraft();
      ui.hooks.saveLocalLibAndRebuild();
      ui.hooks.showToast("Stream reset to built-in default");
      render();
    });

    // Cams list bindings
    root.querySelector("#lib-cams-search")?.addEventListener("input", (e) => {
      ui.camQuery = e.target.value || "";
      const pos = e.target.selectionStart;
      render();
      const inp = root.querySelector("#lib-cams-search");
      if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch {} }
    });
    root.querySelectorAll("[data-lib-cfilter]").forEach((b) => {
      b.addEventListener("click", () => { ui.camFilter = b.dataset.libCfilter; render(); });
    });
    root.querySelectorAll("[data-lib-fav]").forEach((b) => {
      b.addEventListener("click", () => { ui.hooks.toggleFavorite(b.dataset.libFav); render(); });
    });
    root.querySelectorAll("[data-lib-edit-cam]").forEach((b) => {
      b.addEventListener("click", () => startEditStream(b.dataset.libEditCam));
    });
    root.querySelectorAll("[data-lib-reset-cam]").forEach((b) => {
      b.addEventListener("click", () => {
        delete getLib().streamEdits[b.dataset.libResetCam];
        ui.hooks.saveLocalLibAndRebuild();
        ui.hooks.showToast("Stream reset to default");
        render();
      });
    });
    root.querySelectorAll("[data-lib-hide-cam]").forEach((b) => {
      b.addEventListener("click", () => {
        const lib = getLib();
        if (!lib.hiddenStreamIds.includes(b.dataset.libHideCam)) lib.hiddenStreamIds.push(b.dataset.libHideCam);
        ui.hooks.saveLocalLibAndRebuild();
        ui.hooks.showToast("Stream hidden (restore anytime in Hidden or Reset)");
        render();
      });
    });
    root.querySelectorAll("[data-lib-restore-cam]").forEach((b) => {
      b.addEventListener("click", () => {
        const lib = getLib();
        lib.hiddenStreamIds = lib.hiddenStreamIds.filter((id) => id !== b.dataset.libRestoreCam);
        ui.hooks.saveLocalLibAndRebuild();
        ui.hooks.showToast("Stream restored");
        render();
      });
    });
    root.querySelectorAll("[data-lib-del-cam]").forEach((b) => {
      b.addEventListener("click", () => {
        if (!window.confirm("Delete this custom stream permanently?")) return;
        const lib = getLib();
        lib.addedStreams = lib.addedStreams.filter((s) => s.id !== b.dataset.libDelCam);
        ui.hooks.saveLocalLibAndRebuild();
        ui.hooks.showToast("Custom stream deleted");
        render();
      });
    });

    // Drifts bindings
    root.querySelector("#lib-dr-new")?.addEventListener("click", () => startEditDrift(null, true));
    root.querySelectorAll("[data-lib-edit-cdr]").forEach((b) => b.addEventListener("click", () => startEditDrift(b.dataset.libEditCdr, true)));
    root.querySelectorAll("[data-lib-del-cdr]").forEach((b) => b.addEventListener("click", () => {
      if (!window.confirm("Delete this saved custom drift?")) return;
      ui.hooks.deleteCustomDrift(b.dataset.libDelCdr);
      render();
    }));
    root.querySelectorAll("[data-lib-edit-tour]").forEach((b) => b.addEventListener("click", () => startEditDrift(b.dataset.libEditTour, false)));
    root.querySelectorAll("[data-lib-reset-tour]").forEach((b) => b.addEventListener("click", () => {
      delete getLib().tourEdits[b.dataset.libResetTour];
      ui.hooks.saveLocalLibAndRebuild();
      ui.hooks.showToast("Drift reset to default");
      render();
    }));
    root.querySelectorAll("[data-lib-hide-tour]").forEach((b) => b.addEventListener("click", () => {
      const lib = getLib();
      if (!lib.hiddenTourIds.includes(b.dataset.libHideTour)) lib.hiddenTourIds.push(b.dataset.libHideTour);
      ui.hooks.saveLocalLibAndRebuild();
      ui.hooks.showToast("Drift hidden (restore anytime)");
      render();
    }));
    root.querySelectorAll("[data-lib-restore-tour]").forEach((b) => b.addEventListener("click", () => {
      const lib = getLib();
      lib.hiddenTourIds = lib.hiddenTourIds.filter((id) => id !== b.dataset.libRestoreTour);
      ui.hooks.saveLocalLibAndRebuild();
      ui.hooks.showToast("Drift restored");
      render();
    }));

    // Drift editor bindings
    if (ui.editingDrift) {
      const ed = ui.editingDrift;
      root.querySelector("#lib-dr-cancel")?.addEventListener("click", () => { ui.editingDrift = null; render(); });
      root.querySelector("#lib-dr-name")?.addEventListener("input", (e) => { ed.name = e.target.value; });
      root.querySelector("#lib-dr-desc")?.addEventListener("input", (e) => { ed.description = e.target.value; });
      root.querySelector("#lib-dr-pick-search")?.addEventListener("input", (e) => {
        ui.driftPickQuery = e.target.value || "";
        const pos = e.target.selectionStart;
        render();
        const inp = root.querySelector("#lib-dr-pick-search");
        if (inp) { inp.focus(); try { inp.setSelectionRange(pos, pos); } catch {} }
      });
      root.querySelectorAll("[data-lib-dr-move]").forEach((b) => b.addEventListener("click", () => {
        const i = Number(b.dataset.libDrMove);
        const to = i + Number(b.dataset.libDrDelta);
        if (to < 0 || to >= ed.stream_ids.length) return;
        const [item] = ed.stream_ids.splice(i, 1);
        ed.stream_ids.splice(to, 0, item);
        render();
      }));
      root.querySelectorAll("[data-lib-dr-rem]").forEach((b) => b.addEventListener("click", () => {
        ed.stream_ids.splice(Number(b.dataset.libDrRem), 1);
        render();
      }));
      root.querySelectorAll("[data-lib-dr-add]").forEach((b) => b.addEventListener("click", () => {
        const id = b.dataset.libDrAdd;
        if (!ed.stream_ids.includes(id)) ed.stream_ids.push(id);
        render();
      }));
      root.querySelector("#lib-dr-reset-one")?.addEventListener("click", () => {
        delete getLib().tourEdits[ed.id];
        ui.editingDrift = null;
        ui.hooks.saveLocalLibAndRebuild();
        ui.hooks.showToast("Drift reset to built-in default");
        render();
      });
      root.querySelector("#lib-dr-save")?.addEventListener("click", () => {
        const name = (ed.name || "").trim().slice(0, 80);
        if (!name) { ui.hooks.showToast("Give this drift a name first"); return; }
        if (!ed.stream_ids.length) { ui.hooks.showToast("Add at least 1 stream to this drift"); return; }
        if (ed.isCustom) {
          ui.hooks.saveCustomDrift({ id: ed.isNew ? `custom.${Date.now().toString(36)}` : ed.id, name, stream_ids: [...ed.stream_ids] });
          ui.hooks.showToast(ed.isNew ? `Created drift "${name}"` : `Updated drift "${name}"`);
        } else {
          getLib().tourEdits[ed.id] = {
            name,
            description: (ed.description || "").trim().slice(0, 320),
            stream_ids: [...ed.stream_ids],
          };
          ui.hooks.saveLocalLibAndRebuild();
          ui.hooks.showToast(`Updated "${name}" locally`);
        }
        ui.editingDrift = null;
        render();
      });
    }

    // Flagged pane bindings
    root.querySelector("#lib-fl-skip")?.addEventListener("change", (e) => {
      ui.hooks.setSkipFlagged?.(!!e.target.checked);
    });
    root.querySelectorAll("[data-lib-fl-watch]").forEach((b) => b.addEventListener("click", () => {
      ui.hooks.watchStreamById?.(b.dataset.libFlWatch);
    }));
    root.querySelectorAll("[data-lib-fl-clear]").forEach((b) => b.addEventListener("click", () => {
      ui.hooks.clearStreamFlag?.(b.dataset.libFlClear);
      render();
    }));
    root.querySelector("#lib-fl-copy")?.addEventListener("click", async () => {
      const list = ui.hooks.getAllFlagged?.() || [];
      const lines = list.map((f) => `- ${f.name || f.id} (${f.id}) [${f.reason}]${f.note ? `: ${f.note}` : ""}`).join("\n");
      try {
        await navigator.clipboard.writeText(lines);
        ui.hooks.showToast(`Copied ${list.length} flagged stream(s)`);
      } catch {
        window.prompt("Copy flagged streams list:", lines);
      }
    });
    root.querySelector("#lib-fl-hide-all")?.addEventListener("click", () => confirmRun("Hide all flagged built-in streams and delete flagged custom ones? (Restore anytime in Hidden)", () => {
      ui.hooks.hideAllFlagged?.();
    }));
    root.querySelector("#lib-fl-clear-all")?.addEventListener("click", () => confirmRun("Clear all stream flags?", () => {
      ui.hooks.clearAllFlags?.();
    }));

    // Reset pane bindings
    const confirmRun = (msg, fn) => {
      if (window.confirm(msg)) { fn(); render(); }
    };
    root.querySelector("#lib-rst-hidden")?.addEventListener("click", () => {
      const lib = getLib();
      lib.hiddenStreamIds = [];
      lib.hiddenTourIds = [];
      ui.hooks.saveLocalLibAndRebuild();
      ui.hooks.showToast("All hidden cams & drifts restored");
      render();
    });
    root.querySelector("#lib-rst-cam-edits")?.addEventListener("click", () => confirmRun("Reset all edits made to built-in streams?", () => {
      getLib().streamEdits = {};
      ui.hooks.saveLocalLibAndRebuild();
      ui.hooks.showToast("Stream edits reset to default");
    }));
    root.querySelector("#lib-rst-tour-edits")?.addEventListener("click", () => confirmRun("Reset all edits made to built-in drifts?", () => {
      getLib().tourEdits = {};
      ui.hooks.saveLocalLibAndRebuild();
      ui.hooks.showToast("Drift edits reset to default");
    }));
    root.querySelector("#lib-rst-custom-cams")?.addEventListener("click", () => confirmRun("Delete all custom added streams?", () => {
      getLib().addedStreams = [];
      ui.hooks.saveLocalLibAndRebuild();
      ui.hooks.showToast("Custom streams cleared");
    }));
    root.querySelector("#lib-rst-custom-drifts")?.addEventListener("click", () => confirmRun("Delete all saved custom drifts?", () => {
      ui.hooks.clearCustomDrifts();
      ui.hooks.showToast("Saved custom drifts cleared");
    }));
    root.querySelector("#lib-rst-library")?.addEventListener("click", () => confirmRun("Reset all custom streams, edits, and hidden items back to the default catalog? (Favorites & settings kept)", () => {
      ui.hooks.resetLocalLibOnly();
      ui.editingStreamId = null;
      ui.editingDrift = null;
      ui.camDraft = makeBlankCamDraft();
      ui.hooks.showToast("Library reset to default catalog");
    }));
    root.querySelector("#lib-rst-factory")?.addEventListener("click", () => confirmRun("Factory reset EVERYTHING (custom streams, edits, custom drifts, favorites, recents, mosaic wall & settings)?", () => {
      ui.hooks.factoryResetAll();
      ui.editingStreamId = null;
      ui.editingDrift = null;
      ui.camDraft = makeBlankCamDraft();
      ui.hooks.showToast("Everything reset to factory defaults");
    }));
  }

  return {
    init(hooks) {
      ui.hooks = hooks;
      const root = rootEl();
      if (root && !root._libStopBound) {
        root._libStopBound = true;
        root.addEventListener("click", (e) => e.stopPropagation());
      }
    },
    render,
    openAddStream() {
      ui.editingStreamId = null;
      ui.editingStreamIsCustom = false;
      ui.camDraft = makeBlankCamDraft();
      ui.subTab = "cam-form";
      ui.hooks.openSettingsTab("library");
      render();
    },
    openEditStream(id) {
      startEditStream(id);
      ui.hooks.openSettingsTab("library");
    },
    openEditDrift(id, isCustom = false) {
      startEditDrift(id, isCustom);
      ui.hooks.openSettingsTab("library");
    },
    openFlagged() {
      ui.subTab = "flagged";
      ui.hooks.openSettingsTab("library");
      render();
    },
    _helpers: { EMPTY_LIB, parseStreamUrl, normalizeLocalLib, mergeCatalog },
  };
})();
