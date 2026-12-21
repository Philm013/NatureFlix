/* NatureFlix (Nat-Flix) PWA registration, install prompt & update UX */
(() => {
  "use strict";

  const APP_NAME = "NatureFlix";
  const DISMISS_KEY = "natflix_pwa_dismiss_v1";

  const installBtn = document.getElementById("btn-install-app");
  const banner = document.getElementById("pwa-banner");
  const iosSheet = document.getElementById("pwa-ios-sheet");
  const iosCloseBtn = document.getElementById("btn-close-ios-sheet");

  let deferredPrompt = null;
  let waitingWorker = null;
  let isReloading = false;
  let lastVisibleCheck = Date.now();
  let bannerTimer = null;

  function isStandalone() {
    return (
      window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: minimal-ui)").matches ||
      window.navigator.standalone === true
    );
  }

  function isIosSafari() {
    const ua = window.navigator.userAgent || "";
    const ios =
      /iPad|iPhone|iPod/.test(ua) ||
      (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
    const webkit = /WebKit/i.test(ua);
    const excluded = /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
    return ios && webkit && !excluded;
  }

  function setDismissed() {
    try {
      localStorage.setItem(DISMISS_KEY, "1");
    } catch {}
  }

  function clearBanner() {
    if (bannerTimer) {
      clearTimeout(bannerTimer);
      bannerTimer = null;
    }
    if (banner) {
      banner.classList.add("hidden");
      banner.replaceChildren();
    }
  }

  function showToast(text, { actionLabel, onAction, dismissLabel, onDismiss, timeoutMs = 4500 } = {}) {
    if (!banner) return;
    clearBanner();

    const msg = document.createElement("span");
    msg.className = "pwa-banner-text";
    msg.textContent = text;
    banner.appendChild(msg);

    const hasActions = !!(actionLabel && typeof onAction === "function") || !!dismissLabel;
    if (hasActions) banner.classList.add("has-actions");
    else banner.classList.remove("has-actions");

    if (actionLabel && typeof onAction === "function") {
      const act = document.createElement("button");
      act.type = "button";
      act.className = "pwa-banner-btn primary";
      act.textContent = actionLabel;
      act.addEventListener("click", () => {
        clearBanner();
        onAction();
      });
      banner.appendChild(act);
    }

    if (dismissLabel) {
      const dis = document.createElement("button");
      dis.type = "button";
      dis.className = "pwa-banner-btn";
      dis.textContent = dismissLabel;
      dis.addEventListener("click", () => {
        clearBanner();
        if (typeof onDismiss === "function") onDismiss();
      });
      banner.appendChild(dis);
    }

    banner.classList.remove("hidden");
    if (timeoutMs > 0) {
      bannerTimer = setTimeout(clearBanner, timeoutMs);
    }
  }

  function syncInstallUI() {
    const installed = isStandalone();
    const canInstall = !installed && (deferredPrompt !== null || isIosSafari());
    if (installBtn) {
      installBtn.classList.toggle("hidden", !canInstall);
    }
  }

  async function triggerInstall() {
    if (isStandalone()) return;
    if (deferredPrompt) {
      const promptEvent = deferredPrompt;
      deferredPrompt = null;
      syncInstallUI();
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice && choice.outcome === "accepted") {
          setDismissed();
          showToast(`Installing ${APP_NAME}…`);
        }
      } catch {}
      return;
    }
    if (isIosSafari() && iosSheet) {
      iosSheet.classList.remove("hidden");
    }
  }

  if (installBtn) installBtn.addEventListener("click", triggerInstall);
  if (iosCloseBtn && iosSheet) {
    iosCloseBtn.addEventListener("click", () => iosSheet.classList.add("hidden"));
    iosSheet.addEventListener("click", (e) => {
      if (e.target === iosSheet) iosSheet.classList.add("hidden");
    });
  }

  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e;
    syncInstallUI();
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    setDismissed();
    syncInstallUI();
    showToast(`${APP_NAME} installed as an app`);
  });

  window.addEventListener("offline", () => {
    showToast("Offline — using cached shell", { dismissLabel: "Dismiss", timeoutMs: 0 });
  });

  window.addEventListener("online", () => {
    showToast("Back online", { timeoutMs: 2800 });
  });

  const displayMQ = window.matchMedia("(display-mode: standalone)");
  if (displayMQ.addEventListener) displayMQ.addEventListener("change", syncInstallUI);
  else if (displayMQ.addListener) displayMQ.addListener(syncInstallUI);

  function promptUpdate(worker) {
    waitingWorker = worker;
    showToast("App update available", {
      actionLabel: "Reload",
      onAction: () => {
        if (waitingWorker) {
          waitingWorker.postMessage({ type: "SKIP_WAITING" });
        }
      },
      dismissLabel: "Later",
      timeoutMs: 0,
    });
  }

  function registerServiceWorker() {
    if (!("serviceWorker" in navigator) || !window.isSecureContext) return;

    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || isReloading) return;
      isReloading = true;
      window.location.reload();
    });

    navigator.serviceWorker
      .register("./sw.js", { scope: "./", updateViaCache: "none" })
      .then((reg) => {
        if (reg.waiting && navigator.serviceWorker.controller) {
          promptUpdate(reg.waiting);
        }

        reg.addEventListener("updatefound", () => {
          const installing = reg.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              promptUpdate(installing);
            }
          });
        });

        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState !== "visible") return;
          const now = Date.now();
          if (now - lastVisibleCheck > 30 * 60 * 1000) {
            lastVisibleCheck = now;
            reg.update().catch(() => {});
          }
        });
      })
      .catch((err) => {
        console.warn("[pwa] Service worker registration failed:", err);
      });
  }

  syncInstallUI();

  if (document.readyState === "complete") {
    registerServiceWorker();
  } else {
    window.addEventListener("load", registerServiceWorker, { once: true });
  }
})();
