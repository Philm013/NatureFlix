/* NatureFlix — Opt-In In-Browser BirdNET+ V3.0 + Geomodel V4.0 Engine
 * Streams public ONNX models from birdnet-team/BirdBox-Live on demand and
 * caches them locally in the browser Cache API. Zero binaries in repo.
 */
window.BirdNetWeb = (() => {
  "use strict";

  const ORT_VERSION = "1.21.0";
  const ORT_CDN_BASE = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VERSION}/dist/`;
  const ORT_SCRIPT_URL = `${ORT_CDN_BASE}ort.wasm.min.js`;

  const CACHE_NAME = "natflix-birdnet-models-v1";
  const MODELS = {
    audio: {
      url: "https://birdnet-team.github.io/BirdBox-Live/models/v3/BirdNET+_V3.0_Global_10K_FP16_BNL.onnx",
      bytes: 68058418,
      name: "BirdNET+ V3.0 Audio",
      mime: "application/octet-stream",
    },
    labels: {
      url: "https://birdnet-team.github.io/BirdBox-Live/models/v3/labels.json",
      bytes: 494592,
      name: "Species Labels",
      mime: "application/json",
    },
    geo: {
      url: "https://birdnet-team.github.io/BirdBox-Live/models/geo/BirdNET+_Geomodel_V4.0_Global_17K_INT8.onnx",
      bytes: 9891358,
      name: "Geomodel V4.0",
      mime: "application/octet-stream",
    },
    geoIndex: {
      url: "https://birdnet-team.github.io/BirdBox-Live/models/geo/index.json",
      bytes: 73626,
      name: "Geo Index",
      mime: "application/json",
    },
  };
  const TOTAL_BYTES = MODELS.audio.bytes + MODELS.labels.bytes + MODELS.geo.bytes + MODELS.geoIndex.bytes;

  const TARGET_SR = 32000;
  const WINDOW_SAMPLES = 96000; // 3.0s @ 32 kHz
  const HOP_MS = 2200;

  // BirdBox-Live adaptive geo filter constants
  const ABUNDANCE_INCLUSION = 0.03;
  const SHARE_ABUNDANT = 0.08;
  const FLOOR_ABUNDANT = 0.20;
  const DEFAULT_NEUTRAL_OCC = 0.70;
  const IMMUNITY = 0.99;
  const SHAPE = 1.1;
  const NEUTRAL_CAP = 0.90;
  const EPS = 1e-9;

  const mediaElSourceMap = new WeakMap();

  const runtime = {
    ortPromise: null,
    loadPromise: null,
    audioSession: null,
    geoSession: null,
    labels: null, // { classes: [], species: [[sci, common, classIdx], ...] }
    geoIndex: null, // Int32Array / Array mapping 17612 -> v3 label idx
    geoCacheKey: "",
    geoScores: null, // Float32Array(labelCount)
    neutralOcc: DEFAULT_NEUTRAL_OCC,
    listening: false,
    inferBusy: false,
    sourceKind: "hls",
    ctx: null,
    processor: null,
    silentGain: null,
    activeSourceNode: null,
    ownedStream: null,
    ring: new Float32Array(WINDOW_SAMPLES),
    ringWrite: 0,
    ringFilled: 0,
    lastRunAt: 0,
    lastLevelAt: 0,
    lastResult: null,
    callbacks: null,
    threshold: 0.30,
    location: { lat: null, lon: null, skipGeo: false },
  };

  function clamp(x, lo, hi) {
    return x < lo ? lo : x > hi ? hi : x;
  }

  function logit(p) {
    const c = clamp(p, EPS, 1 - EPS);
    return Math.log(c / (1 - c));
  }

  function sigmoid(z) {
    if (z >= 0) {
      const e = Math.exp(-z);
      return 1 / (1 + e);
    }
    const e = Math.exp(z);
    return e / (1 + e);
  }

  function geoWeek(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    return d.getMonth() * 4 + Math.min(3, Math.floor((d.getDate() - 1) / 7)) + 1;
  }

  function neutralOccurrence(geoProbs) {
    const vals = [];
    for (let i = 0; i < geoProbs.length; i++) {
      const v = geoProbs[i];
      if (Number.isFinite(v) && v >= ABUNDANCE_INCLUSION) vals.push(v);
    }
    if (!vals.length) return DEFAULT_NEUTRAL_OCC;
    vals.sort((a, b) => b - a);
    const pick = vals[Math.floor(vals.length * SHARE_ABUNDANT)] ?? vals[vals.length - 1];
    return Math.max(FLOOR_ABUNDANT, pick);
  }

  function adaptiveGeoFilter(conf, geoProb, neutralOcc, threshold, isSound = false) {
    if (isSound) return { keep: conf >= Math.max(0.45, threshold), adjusted: conf };
    if (conf >= IMMUNITY) return { keep: true, adjusted: conf };
    if (!Number.isFinite(geoProb)) return { keep: conf >= threshold, adjusted: conf };
    const n = Math.min(neutralOcc || DEFAULT_NEUTRAL_OCC, NEUTRAL_CAP);
    const lConf = logit(conf);
    const lThr = logit(threshold);
    const lImm = logit(IMMUNITY);
    const weight = Math.pow(Math.max(0, (lImm - lConf) / (lImm - lThr)), SHAPE);
    const adjustedLogit = lConf + weight * (logit(geoProb) - logit(n));
    return {
      keep: adjustedLogit >= lThr,
      adjusted: sigmoid(adjustedLogit),
    };
  }

  function resampleLinear(input, srcRate, dstRate = TARGET_SR) {
    if (!input || !input.length) return new Float32Array(0);
    if (!srcRate || srcRate === dstRate) return input;
    const ratio = srcRate / dstRate;
    const outLen = Math.max(1, Math.floor(input.length / ratio));
    const out = new Float32Array(outLen);
    const maxIdx = input.length - 1;
    for (let i = 0; i < outLen; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const s0 = input[idx];
      const s1 = idx < maxIdx ? input[idx + 1] : s0;
      out[i] = s0 + (s1 - s0) * frac;
    }
    return out;
  }

  async function getCacheStatus() {
    if (typeof caches === "undefined") {
      return { supported: false, cached: false, audioCached: false, geoCached: false, totalBytes: TOTAL_BYTES };
    }
    try {
      const cache = await caches.open(CACHE_NAME);
      const [a, l, g, gi] = await Promise.all([
        cache.match(MODELS.audio.url),
        cache.match(MODELS.labels.url),
        cache.match(MODELS.geo.url),
        cache.match(MODELS.geoIndex.url),
      ]);
      const audioCached = !!(a && l);
      const geoCached = !!(g && gi);
      return {
        supported: true,
        cached: audioCached && geoCached,
        audioCached,
        geoCached,
        loaded: !!(runtime.audioSession && runtime.labels),
        totalBytes: TOTAL_BYTES,
      };
    } catch {
      return { supported: false, cached: false, audioCached: false, geoCached: false, totalBytes: TOTAL_BYTES };
    }
  }

  async function clearModelCache() {
    stopListening();
    try { runtime.audioSession?.release?.(); } catch {}
    try { runtime.geoSession?.release?.(); } catch {}
    runtime.audioSession = null;
    runtime.geoSession = null;
    runtime.labels = null;
    runtime.geoIndex = null;
    runtime.geoCacheKey = "";
    runtime.geoScores = null;
    runtime.loadPromise = null;
    if (typeof caches !== "undefined") {
      await caches.delete(CACHE_NAME);
    }
    return true;
  }

  function loadOrtScript() {
    if (window.ort && typeof window.ort.InferenceSession === "function") {
      window.ort.env.wasm.numThreads = 1;
      window.ort.env.wasm.wasmPaths = ORT_CDN_BASE;
      return Promise.resolve(window.ort);
    }
    if (runtime.ortPromise) return runtime.ortPromise;
    runtime.ortPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = ORT_SCRIPT_URL;
      s.async = true;
      s.crossOrigin = "anonymous";
      s.onload = () => {
        if (!window.ort || typeof window.ort.InferenceSession !== "function") {
          runtime.ortPromise = null;
          reject(new Error("ONNX Runtime Web failed to initialize."));
          return;
        }
        window.ort.env.wasm.numThreads = 1;
        window.ort.env.wasm.wasmPaths = ORT_CDN_BASE;
        resolve(window.ort);
      };
      s.onerror = () => {
        runtime.ortPromise = null;
        reject(new Error("Could not load ONNX Runtime Web from CDN."));
      };
      document.head.appendChild(s);
    });
    return runtime.ortPromise;
  }

  async function fetchCachedBytes(spec, baseLoaded, onProgress) {
    const cache = typeof caches !== "undefined" ? await caches.open(CACHE_NAME) : null;
    if (cache) {
      const hit = await cache.match(spec.url);
      if (hit) {
        const buf = new Uint8Array(await hit.arrayBuffer());
        onProgress?.({
          phase: "loading",
          file: spec.name,
          loadedBytes: baseLoaded + spec.bytes,
          totalBytes: TOTAL_BYTES,
          cached: true,
        });
        return buf;
      }
    }

    const res = await fetch(spec.url, { mode: "cors" });
    if (!res.ok) throw new Error(`Failed to fetch ${spec.name} (HTTP ${res.status})`);
    const headerLen = Number(res.headers.get("content-length") || 0);
    const fileTotal = headerLen > 0 ? headerLen : spec.bytes;

    let buf;
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      const chunks = [];
      let fileLoaded = 0;
      let lastEmit = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        fileLoaded += value.byteLength;
        const now = performance.now();
        if (now - lastEmit > 80 || fileLoaded >= fileTotal) {
          lastEmit = now;
          onProgress?.({
            phase: "downloading",
            file: spec.name,
            loadedBytes: Math.min(TOTAL_BYTES, baseLoaded + fileLoaded),
            totalBytes: TOTAL_BYTES,
            fileLoaded,
            fileTotal,
            cached: false,
          });
        }
      }
      buf = new Uint8Array(fileLoaded);
      let off = 0;
      for (const c of chunks) {
        buf.set(c, off);
        off += c.byteLength;
      }
    } else {
      buf = new Uint8Array(await res.arrayBuffer());
    }

    if (cache && buf.byteLength > 0) {
      try {
        await cache.put(spec.url, new Response(buf, { headers: { "Content-Type": spec.mime } }));
      } catch {}
    }
    return buf;
  }

  async function loadModels(onProgress) {
    if (runtime.audioSession && runtime.labels) {
      onProgress?.({ phase: "ready", file: "Ready", loadedBytes: TOTAL_BYTES, totalBytes: TOTAL_BYTES, cached: true });
      return true;
    }
    if (runtime.loadPromise) return runtime.loadPromise;

    runtime.loadPromise = (async () => {
      onProgress?.({ phase: "runtime", file: "ONNX Runtime Web", loadedBytes: 0, totalBytes: TOTAL_BYTES, cached: false });
      const ort = await loadOrtScript();

      let acc = 0;
      const labelsBytes = await fetchCachedBytes(MODELS.labels, acc, onProgress);
      acc += MODELS.labels.bytes;
      const geoIndexBytes = await fetchCachedBytes(MODELS.geoIndex, acc, onProgress);
      acc += MODELS.geoIndex.bytes;
      const geoBytes = await fetchCachedBytes(MODELS.geo, acc, onProgress);
      acc += MODELS.geo.bytes;
      const audioBytes = await fetchCachedBytes(MODELS.audio, acc, onProgress);

      const dec = new TextDecoder();
      runtime.labels = JSON.parse(dec.decode(labelsBytes));
      runtime.geoIndex = JSON.parse(dec.decode(geoIndexBytes));

      onProgress?.({ phase: "compiling", file: "Initializing BirdNET+ V3.0…", loadedBytes: TOTAL_BYTES, totalBytes: TOTAL_BYTES, cached: false });
      runtime.audioSession = await ort.InferenceSession.create(audioBytes, {
        executionProviders: ["wasm"],
      });
      try {
        runtime.geoSession = await ort.InferenceSession.create(geoBytes, {
          executionProviders: ["wasm"],
          extra: { session: { disable_quant_qdq: "1" } },
        });
      } catch {
        runtime.geoSession = null; // Non-fatal: still run BirdNET+ V3.0 without geo filter
      }

      onProgress?.({ phase: "ready", file: "Ready", loadedBytes: TOTAL_BYTES, totalBytes: TOTAL_BYTES, cached: true });
      return true;
    })().catch((err) => {
      runtime.loadPromise = null;
      throw err;
    });

    return runtime.loadPromise;
  }

  async function ensureGeoScores() {
    if (!runtime.geoSession || !runtime.geoIndex || !runtime.labels) return null;
    const { lat, lon, skipGeo } = runtime.location;
    if (skipGeo || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const wk = geoWeek(new Date());
    const key = `${lat.toFixed(1)},${lon.toFixed(1)},${wk}`;
    if (runtime.geoCacheKey === key && runtime.geoScores) return runtime.geoScores;

    try {
      const ort = window.ort;
      const input = new ort.Tensor("float32", new Float32Array([lat, lon, wk]), [1, 3]);
      const out = await runtime.geoSession.run({ input });
      const probs = (out.probabilities || Object.values(out)[0]).data;
      const count = runtime.labels.species.length;
      const mapped = new Float32Array(count);
      mapped.fill(NaN);
      for (let i = 0; i < runtime.geoIndex.length && i < probs.length; i++) {
        const li = runtime.geoIndex[i];
        if (li >= 0 && li < count) {
          const prev = mapped[li];
          mapped[li] = Number.isFinite(prev) ? Math.max(prev, probs[i]) : probs[i];
        }
      }
      runtime.geoScores = mapped;
      runtime.neutralOcc = neutralOccurrence(mapped);
      runtime.geoCacheKey = key;
      return mapped;
    } catch {
      return null;
    }
  }

  function setLocation(lat, lon, opts = {}) {
    runtime.location = {
      lat: Number.isFinite(Number(lat)) ? Number(lat) : null,
      lon: Number.isFinite(Number(lon)) ? Number(lon) : null,
      skipGeo: !!opts.skipGeo,
    };
  }

  function pushRingSamples(samples) {
    const ring = runtime.ring;
    const n = samples.length;
    if (!n) return;
    if (n >= WINDOW_SAMPLES) {
      ring.set(samples.subarray(n - WINDOW_SAMPLES), 0);
      runtime.ringWrite = 0;
      runtime.ringFilled = WINDOW_SAMPLES;
      return;
    }
    const end = runtime.ringWrite + n;
    if (end <= WINDOW_SAMPLES) {
      ring.set(samples, runtime.ringWrite);
      runtime.ringWrite = end % WINDOW_SAMPLES;
    } else {
      const first = WINDOW_SAMPLES - runtime.ringWrite;
      ring.set(samples.subarray(0, first), runtime.ringWrite);
      ring.set(samples.subarray(first), 0);
      runtime.ringWrite = n - first;
    }
    runtime.ringFilled = Math.min(WINDOW_SAMPLES, runtime.ringFilled + n);
  }

  function readWindowSnapshot() {
    const out = new Float32Array(WINDOW_SAMPLES);
    const w = runtime.ringWrite;
    if (w === 0) {
      out.set(runtime.ring);
    } else {
      out.set(runtime.ring.subarray(w), 0);
      out.set(runtime.ring.subarray(0, w), WINDOW_SAMPLES - w);
    }
    return out;
  }

  async function runWindowInference() {
    if (!runtime.listening || runtime.inferBusy || runtime.ringFilled < WINDOW_SAMPLES) return;
    if (!runtime.audioSession || !runtime.labels) return;
    runtime.inferBusy = true;
    const t0 = performance.now();
    try {
      const audioBuf = readWindowSnapshot();
      const geoScores = await ensureGeoScores();
      const ort = window.ort;
      const input = new ort.Tensor("float32", audioBuf, [1, WINDOW_SAMPLES]);
      const out = await runtime.audioSession.run({ input });
      const preds = (out.predictions || Object.values(out)[0]).data;
      const species = runtime.labels.species;
      const classes = runtime.labels.classes || [];
      const thr = runtime.threshold;

      const hits = [];
      for (let i = 0; i < species.length && i < preds.length; i++) {
        const conf = preds[i];
        if (conf < 0.08) continue;
        const entry = species[i];
        const sci = entry[0] || "";
        const common = entry[1] || sci;
        const className = classes[entry[2]] || "Aves";
        const isSound = className === "Sound";
        const gp = geoScores ? geoScores[i] : NaN;
        const filt = geoScores
          ? adaptiveGeoFilter(conf, gp, runtime.neutralOcc, thr, isSound)
          : { keep: conf >= (isSound ? Math.max(0.45, thr) : thr), adjusted: conf };
        if (!filt.keep) continue;
        hits.push({
          label: common,
          scientific_name: isSound ? "" : sci,
          className,
          iconic_taxon: isSound ? "" : className,
          confidence: conf,
          adjusted: filt.adjusted,
          geoScore: Number.isFinite(gp) ? gp : null,
          isSound,
          tool: "BirdNET+ V3.0",
        });
      }
      hits.sort((a, b) => (a.isSound !== b.isSound ? (a.isSound ? 1 : -1) : b.adjusted - a.adjusted));
      const wildlife = hits.filter((h) => !h.isSound).slice(0, 8);
      const top = wildlife.length ? wildlife : hits.slice(0, 4);
      const elapsedMs = Math.round(performance.now() - t0);
      const res = {
        detections: top,
        elapsedMs,
        geoActive: !!geoScores,
        ts: Math.floor(Date.now() / 1000),
      };
      runtime.lastResult = res;
      runtime.callbacks?.onDetections?.(res);
    } catch (e) {
      runtime.callbacks?.onError?.(e.message || "BirdNET+ inference error.");
    } finally {
      runtime.inferBusy = false;
      runtime.lastRunAt = performance.now();
    }
  }

  function stopListening() {
    runtime.listening = false;
    try { runtime.processor?.disconnect(); } catch {}
    try { runtime.silentGain?.disconnect(); } catch {}
    try {
      if (runtime.activeSourceNode && runtime.sourceKind !== "hls") {
        runtime.activeSourceNode.disconnect();
      } else if (runtime.activeSourceNode && runtime.processor) {
        runtime.activeSourceNode.disconnect(runtime.processor);
      }
    } catch {}
    if (runtime.ownedStream) {
      for (const tr of runtime.ownedStream.getTracks()) {
        try { tr.stop(); } catch {}
      }
      runtime.ownedStream = null;
    }
    if (runtime.ctx && runtime.sourceKind !== "hls") {
      try { runtime.ctx.close(); } catch {}
      runtime.ctx = null;
    }
    runtime.processor = null;
    runtime.silentGain = null;
    runtime.activeSourceNode = null;
    runtime.ring.fill(0);
    runtime.ringWrite = 0;
    runtime.ringFilled = 0;
    runtime.callbacks?.onStatus?.({ state: "idle", label: "Stopped" });
  }

  async function startListening(opts = {}) {
    stopListening();
    const {
      source = "hls",
      videoEl = null,
      lat = null,
      lon = null,
      skipGeo = false,
      threshold = 0.30,
      onStatus,
      onProgress,
      onDetections,
      onLevel,
      onError,
    } = opts;

    runtime.callbacks = { onStatus, onProgress, onDetections, onLevel, onError };
    runtime.threshold = clamp(Number(threshold) || 0.30, 0.10, 0.90);
    runtime.sourceKind = source;
    setLocation(lat, lon, { skipGeo });

    try {
      onStatus?.({ state: "loading", label: "Preparing BirdNET+ V3.0…" });
      await loadModels(onProgress);

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) throw new Error("Web Audio API is unavailable in this browser.");

      let ctx;
      let srcNode;

      if (source === "hls") {
        if (!videoEl) throw new Error("No active HLS video element found.");
        let cached = mediaElSourceMap.get(videoEl);
        if (!cached) {
          ctx = new AudioCtx();
          srcNode = ctx.createMediaElementSource(videoEl);
          srcNode.connect(ctx.destination); // Keep live stream audible!
          cached = { ctx, source: srcNode };
          mediaElSourceMap.set(videoEl, cached);
        } else {
          ctx = cached.ctx;
          srcNode = cached.source;
        }
      } else if (source === "tab") {
        if (!navigator.mediaDevices?.getDisplayMedia) {
          throw new Error("Tab Audio Share is not supported in this browser (try Chrome or Edge desktop).");
        }
        onStatus?.({ state: "prompt", label: "Allow sharing this tab & keep 'Share tab audio' checked…" });
        const stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
          // Chrome hides the current tab by default (selfBrowserSurface: "exclude")
          preferCurrentTab: true,
          selfBrowserSurface: "include",
        });
        stream.getVideoTracks().forEach((t) => { try { t.stop(); } catch {} });
        const audioTracks = stream.getAudioTracks();
        if (!audioTracks.length) {
          stream.getTracks().forEach((t) => { try { t.stop(); } catch {} });
          throw new Error("No audio track shared — check 'Share tab audio' in the picker.");
        }
        audioTracks[0].addEventListener("ended", () => {
          if (runtime.listening && runtime.sourceKind === "tab") stopListening();
        });
        runtime.ownedStream = stream;
        ctx = new AudioCtx();
        srcNode = ctx.createMediaStreamSource(stream);
      } else if (source === "mic") {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Microphone access is not available in this browser.");
        }
        onStatus?.({ state: "prompt", label: "Requesting microphone access…" });
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
        });
        runtime.ownedStream = stream;
        ctx = new AudioCtx();
        srcNode = ctx.createMediaStreamSource(stream);
      } else {
        throw new Error(`Unsupported audio source: ${source}`);
      }

      if (ctx.state === "suspended") {
        await ctx.resume();
      }

      const processor = ctx.createScriptProcessor(4096, 1, 1);
      const silentGain = ctx.createGain();
      silentGain.gain.value = 0;

      runtime.ctx = ctx;
      runtime.activeSourceNode = srcNode;
      runtime.processor = processor;
      runtime.silentGain = silentGain;
      runtime.ring.fill(0);
      runtime.ringWrite = 0;
      runtime.ringFilled = 0;
      runtime.lastRunAt = performance.now();
      runtime.listening = true;

      srcNode.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(ctx.destination);

      processor.onaudioprocess = (ev) => {
        if (!runtime.listening) return;
        const ch = ev.inputBuffer.getChannelData(0);
        let sumSq = 0;
        for (let i = 0; i < ch.length; i++) sumSq += ch[i] * ch[i];
        const rms = Math.sqrt(sumSq / Math.max(1, ch.length));
        const rmsDb = rms > 1e-5 ? Math.round(20 * Math.log10(rms)) : -90;
        const pct = Math.max(2, Math.min(100, Math.round(((rmsDb + 70) / 70) * 100)));

        const resampled = resampleLinear(ch, ctx.sampleRate, TARGET_SR);
        pushRingSamples(resampled);

        const now = performance.now();
        if (now - runtime.lastLevelAt > 160) {
          runtime.lastLevelAt = now;
          const fillPct = Math.round((runtime.ringFilled / WINDOW_SAMPLES) * 100);
          runtime.callbacks?.onLevel?.({ rmsDb, pct, fillPct });
        }
        if (runtime.ringFilled >= WINDOW_SAMPLES && !runtime.inferBusy && now - runtime.lastRunAt >= HOP_MS) {
          runtime.lastRunAt = now;
          runWindowInference();
        }
      };

      const labelMap = {
        hls: "Listening to HLS audio…",
        tab: "Listening to shared tab audio…",
        mic: "Listening to microphone…",
      };
      onStatus?.({ state: "listening", label: labelMap[source] || "Listening…", source });
      return true;
    } catch (e) {
      stopListening();
      const msg = e?.name === "NotAllowedError"
        ? (source === "tab" ? "Tab share canceled — choose a tab and check 'Share tab audio'." : "Microphone permission denied.")
        : (e?.message || "Could not start BirdNET+ listening.");
      onError?.(msg);
      throw new Error(msg);
    }
  }

  return {
    TOTAL_BYTES,
    getCacheStatus,
    loadModels,
    clearModelCache,
    setLocation,
    startListening,
    stopListening,
    isListening: () => runtime.listening,
    getSourceKind: () => runtime.sourceKind,
    getLastResult: () => runtime.lastResult,
    _math: { geoWeek, resampleLinear, logit, sigmoid, neutralOccurrence, adaptiveGeoFilter },
  };
})();
