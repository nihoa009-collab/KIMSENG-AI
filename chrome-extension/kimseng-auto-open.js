(function () {
  "use strict";

  if (window.__ksAutoOpenInstalled) return;
  window.__ksAutoOpenInstalled = true;

  var toastTimerId = null;

  function normalizeKsTime(raw) {
    var cleaned = String(raw || "")
      .trim()
      .replace(/\s+/g, " ")
      .toUpperCase();
    var amPm = cleaned.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)$/i);
    if (amPm) {
      return amPm[1].padStart(2, "0") + ":" + amPm[2] + " " + amPm[3].toUpperCase();
    }
    var h24 = cleaned.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
    if (h24) {
      var hr = parseInt(h24[1], 10);
      var min = h24[2];
      if (!isNaN(hr) && hr >= 0 && hr <= 23) {
        var suffix = hr >= 12 ? "PM" : "AM";
        var h12 = hr % 12 || 12;
        return String(h12).padStart(2, "0") + ":" + min + " " + suffix;
      }
    }
    return cleaned;
  }

  function parseKsTimeFromHash() {
    var hash = window.location.hash || "";
    var m = hash.match(/[#&]ks_time=([^&]+)/i);
    if (!m || !m[1]) return "";
    try {
      return normalizeKsTime(decodeURIComponent(m[1]));
    } catch {
      return normalizeKsTime(m[1]);
    }
  }

  function showToast(message) {
    if (!document.body) return;
    if (toastTimerId) {
      window.clearTimeout(toastTimerId);
      toastTimerId = null;
    }
    var existing = document.getElementById("ks-auto-open-toast");
    if (existing) existing.remove();

    var toast = document.createElement("div");
    toast.id = "ks-auto-open-toast";
    toast.textContent = message;
    toast.style.position = "fixed";
    toast.style.right = "16px";
    toast.style.bottom = "16px";
    toast.style.zIndex = "2147483647";
    toast.style.background = "#0f172a";
    toast.style.color = "#ffffff";
    toast.style.border = "1px solid #334155";
    toast.style.borderRadius = "999px";
    toast.style.padding = "8px 14px";
    toast.style.fontFamily =
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif';
    toast.style.fontSize = "12px";
    toast.style.fontWeight = "600";
    toast.style.boxShadow = "0 10px 25px rgba(15, 23, 42, 0.28)";
    toast.style.pointerEvents = "none";

    document.body.appendChild(toast);
    toastTimerId = window.setTimeout(function () {
      var el = document.getElementById("ks-auto-open-toast");
      if (el) el.remove();
    }, 3000);
  }

  function initKimsengAutoOpen() {
    if (!/\/ticket-and-schedule\/ticket/i.test(window.location.pathname || "")) return;
    var targetTime = parseKsTimeFromHash();
    if (!targetTime) return;

    var done = false;
    var observer = null;
    var pollId = null;
    var timeoutId = null;

    function stopWatching() {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (pollId) {
        window.clearInterval(pollId);
        pollId = null;
      }
      if (timeoutId) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
    }

    function clearHashTime() {
      try {
        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.search
        );
      } catch {
        // ignore
      }
    }

    function tryOpenTargetSchedule() {
      if (done) return;
      var cards = document.querySelectorAll(".ant-card");
      if (!cards || cards.length === 0) return;

      var openMatch = null;
      var firstMatch = null;

      for (var i = 0; i < cards.length; i++) {
        var card = cards[i];
        var h1 = card.querySelector("h1");
        if (!h1) continue;
        if (normalizeKsTime(h1.textContent || "") !== targetTime) continue;

        var buttons = card.querySelectorAll("button");
        var selectBtn = null;
        for (var j = 0; j < buttons.length; j++) {
          if (/select\s*seat/i.test(buttons[j].textContent || "")) {
            selectBtn = buttons[j];
            break;
          }
        }

        if (!firstMatch) {
          firstMatch = { card: card, btn: selectBtn };
        }
        if (selectBtn && !selectBtn.disabled) {
          openMatch = { card: card, btn: selectBtn };
          break;
        }
      }

      var chosen = openMatch || firstMatch;
      if (!chosen) return;

      done = true;
      stopWatching();
      clearHashTime();

      try {
        chosen.card.scrollIntoView({ behavior: "smooth", block: "center" });
        chosen.card.style.outline = "2px solid #2563eb";
        window.setTimeout(function () {
          chosen.card.style.outline = "";
        }, 3500);
      } catch {
        // ignore
      }

      if (chosen.btn && !chosen.btn.disabled) {
        chosen.btn.click();
        showToast("Opened " + targetTime + " seats");
      } else {
        showToast("Scrolled to " + targetTime + " (sold out / departed)");
      }
    }

    tryOpenTargetSchedule();
    if (!done) {
      if (typeof MutationObserver === "function") {
        observer = new MutationObserver(tryOpenTargetSchedule);
        observer.observe(document.documentElement || document.body, {
          childList: true,
          subtree: true
        });
      }
      pollId = window.setInterval(tryOpenTargetSchedule, 250);
      timeoutId = window.setTimeout(stopWatching, 15000);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initKimsengAutoOpen);
  } else {
    initKimsengAutoOpen();
  }
  window.addEventListener("hashchange", initKimsengAutoOpen);
})();
