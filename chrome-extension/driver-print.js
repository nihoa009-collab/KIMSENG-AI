(function () {
  "use strict";

  if (window.__ksDriverPrintInstalled) return;
  window.__ksDriverPrintInstalled = true;

  var PRESETS_KEY = "ks_driver_print_presets_v1";
  var FONT_SIZE_KEY = "ks_driver_print_font_size_v2";
  var PRINT_INTENT_KEY = "ks_driver_print_intent_v1";
  var DBLCLICK_WINDOW_MS = 300;
  var PRINT_INTENT_TTL_MS = 10000;
  var DEFAULT_PRESETS = [
    "ចាំច្រមុះជ្រូកស្ទឹងមានជ័យ",
    "ចាំតេឡាហួសស្ពានដែក",
    "ចាំមុខផ្សារ",
    "ខលទៅគាត់មុនផង"
  ];

  var PLACEHOLDER_RE = /^(?:[-_\s]+|n\/a|none|null|undefined)$/i;
  var KHMER_CHAR_RE = /[\u1780-\u17FF]/;
  var KHMER_LOCATION_WORD_RE =
    /(?:ចាំ|មុខ|ហួស|ក្បែរ|ក្រោម|ជិត|ស្ពាន|ផ្លូវ|ផ្សារ|ស្តុប|សាខា|រង្វង់មូល|តេឡា|កាល់តិច|សាលា|វត្ត|ពេទ្យ|ធនាគារ|បុរី|អង់តែន|កំពង់ផែ|ភូមិ|ឃុំ|ស្រុក|ខណ្ឌ|សង្កាត់|តា)/;
  var KHMER_OR_PICKUP_MARKER_RE =
    /(?:ចាំ|មុខ|ហួស|ក្បែរ|ក្រោម|ជិត|សាខា|ទម្លាក់|ចុះ|ឡើង|សុំ[ឲអ]្យតៃកុង|\bpick\s*up\b)/i;
  var GENERIC_CITY_ONLY_RE =
    /^(?:phnom\s*penh|pnh|pp|kampot|kompot|kp|siem\s*reap|sr|kep|mondulkiri|mk|kampong\s*cham|kampong\s*thom)$/i;
  var KHMER_DRIVER_CALL_RE = /សុំ[ឲអ]្យតៃកុង[^\n\r\][]+/g;

  var lastPrintToken = "";
  var nativePrint = window.print.bind(window);
  var pendingPrintIntent = null;
  var pendingClick = null;
  var bypassingClickEl = null;
  var toastTimerId = null;

  function armPrintIntent(mode) {
    var payload = {
      mode: mode === "custom" ? "custom" : "original",
      expiresAt: Date.now() + PRINT_INTENT_TTL_MS
    };
    pendingPrintIntent = payload;
    try {
      window.localStorage.setItem(PRINT_INTENT_KEY, JSON.stringify(payload));
    } catch {
      // ignore
    }
  }

  function consumePrintIntent() {
    var now = Date.now();
    var resolved = null;
    if (pendingPrintIntent && pendingPrintIntent.expiresAt > now) {
      resolved = pendingPrintIntent.mode;
    }
    pendingPrintIntent = null;

    try {
      var raw = window.localStorage.getItem(PRINT_INTENT_KEY);
      window.localStorage.removeItem(PRINT_INTENT_KEY);
      if (!resolved && raw) {
        var parsed = JSON.parse(raw);
        if (parsed && Number(parsed.expiresAt) > now) {
          resolved = parsed.mode === "custom" ? "custom" : "original";
        }
      }
    } catch {
      // ignore
    }

    return resolved || "original";
  }

  function hideDriverPrintToast() {
    if (toastTimerId) {
      window.clearTimeout(toastTimerId);
      toastTimerId = null;
    }
    var existing = document.getElementById("ks-dp-toast");
    if (existing) existing.remove();
  }

  function showDriverPrintToast(message) {
    if (!document.body) return;
    hideDriverPrintToast();
    var toast = document.createElement("div");
    toast.id = "ks-dp-toast";
    toast.textContent = message;
    document.body.appendChild(toast);
    toastTimerId = window.setTimeout(hideDriverPrintToast, 2500);
  }

  function findBookMeBusPrintTrigger(target) {
    var node = target;
    if (!node) return null;
    if (node.nodeType !== 1) {
      node = node.parentElement;
    }
    if (!node || typeof node.closest !== "function") return null;
    if (node.closest("#ks-dp-overlay")) return null;

    var el = node.closest(
      'a, button, input[type="button"], input[type="submit"], [role="button"], .btn, [onclick]'
    );
    if (!el || el.closest("#ks-dp-overlay")) return null;
    if (el.disabled || el.getAttribute("aria-disabled") === "true") return null;

    var attrBlob = [
      el.getAttribute("href") || "",
      el.getAttribute("data-url") || "",
      el.getAttribute("data-href") || "",
      el.getAttribute("data-target") || "",
      el.getAttribute("onclick") || ""
    ].join(" ");
    if (/reservation_printings|print[_-]?ticket|window\.print|\bprint\b/i.test(attrBlob)) {
      return el;
    }

    var idAndClass =
      (el.id || "") + " " + (typeof el.className === "string" ? el.className : "");
    if (/(?:^|[-_\s])print(?:[-_\s]|$)|printer/i.test(idAndClass)) {
      return el;
    }

    var ariaOrTitle =
      (el.getAttribute("title") || "") + " " + (el.getAttribute("aria-label") || "");
    if (/\bprint\b|ព្រីន|បោះពុម្ព/i.test(ariaOrTitle)) {
      return el;
    }

    if (
      el.querySelector(
        'i[class*="print"], span[class*="print"], svg[class*="print"], [data-icon*="print"]'
      )
    ) {
      return el;
    }

    var rawText =
      el.tagName === "INPUT"
        ? el.value || ""
        : el.textContent || "";
    var normalizedText = rawText.replace(/\s+/g, " ").trim();
    if (
      normalizedText.length > 0 &&
      normalizedText.length <= 40 &&
      (/\b(?:re)?print(?:\s+(?:ticket|receipt))?\b/i.test(normalizedText) ||
        /ព្រីន|បោះពុម្ព/.test(normalizedText))
    ) {
      return el;
    }

    return null;
  }

  function dispatchOriginalClick(el) {
    bypassingClickEl = el;
    try {
      el.click();
    } finally {
      bypassingClickEl = null;
    }
  }

  document.addEventListener(
    "click",
    function (e) {
      if (!e.isTrusted || bypassingClickEl || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      var trigger = findBookMeBusPrintTrigger(e.target);
      if (!trigger) return;

      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      if (pendingClick && pendingClick.el === trigger) {
        window.clearTimeout(pendingClick.timerId);
        pendingClick = null;
        armPrintIntent("custom");
        showDriverPrintToast("Opening 80mm Driver Print...");
        dispatchOriginalClick(trigger);
        return;
      }

      if (pendingClick) {
        window.clearTimeout(pendingClick.timerId);
        pendingClick = null;
      }

      var timerId = window.setTimeout(function () {
        pendingClick = null;
        armPrintIntent("original");
        dispatchOriginalClick(trigger);
      }, DBLCLICK_WINDOW_MS);

      pendingClick = {
        el: trigger,
        timerId: timerId
      };
    },
    true
  );

  document.addEventListener(
    "dblclick",
    function (e) {
      if (!e.isTrusted) return;
      if (findBookMeBusPrintTrigger(e.target)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    },
    true
  );

  function captureTokenFromUrl(url) {
    if (!url || typeof url !== "string") return;
    var m = url.match(/\/reservation_printings\/([A-Za-z0-9_-]+)/i);
    if (m && m[1]) {
      lastPrintToken = m[1];
    }
  }

  // Track BookMeBus AJAX requests to /reservation_printings/:token
  var origXhrOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url) {
    try {
      captureTokenFromUrl(typeof url === "string" ? url : String(url || ""));
    } catch {
      // ignore
    }
    return origXhrOpen.apply(this, arguments);
  };

  if (typeof window.fetch === "function") {
    var origFetch = window.fetch.bind(window);
    window.fetch = function (input) {
      try {
        var reqUrl = typeof input === "string" ? input : input && input.url ? input.url : "";
        captureTokenFromUrl(reqUrl);
      } catch {
        // ignore
      }
      return origFetch.apply(window, arguments);
    };
  }

  function cleanPlaceholder(raw) {
    var trimmed = String(raw || "").replace(/\s+/g, " ").trim();
    if (!trimmed || PLACEHOLDER_RE.test(trimmed)) return "";
    return trimmed;
  }

  function formatDriverPhone(raw) {
    var trimmed = String(raw || "").trim();
    if (!trimmed) return "";
    var hadPlus = trimmed.charAt(0) === "+";
    var digits = trimmed.replace(/\D+/g, "");
    if (!digits) return "";

    var local = "";
    if (digits.indexOf("8550") === 0 && digits.length >= 12) {
      local = digits.slice(3);
    } else if (digits.indexOf("855") === 0 && digits.length >= 11 && digits.length <= 13) {
      local = "0" + digits.slice(3);
    } else if (digits.charAt(0) === "0" && digits.length >= 9 && digits.length <= 10) {
      local = digits;
    }

    if (local) {
      if (local.length === 9 || local.length === 10) {
        return local.slice(0, 3) + " " + local.slice(3, 6) + " " + local.slice(6);
      }
      return local;
    }

    return hadPlus ? "+" + digits : digits;
  }

  function extractPhonesFromText(text) {
    if (!text) return [];
    var pattern =
      /(?<![A-Za-z0-9៛$/.])(?:(?:\+?855[\s.-]?0?)|0)(?:[136789]\d(?:[\s.-]?\d){6,7})(?![\d/rR៛])/g;
    var matches = text.match(pattern) || [];
    var seen = {};
    var results = [];
    for (var i = 0; i < matches.length; i++) {
      var formatted = formatDriverPhone(matches[i]);
      if (!formatted) continue;
      var key = formatted.replace(/\s+/g, "");
      if (!seen[key]) {
        seen[key] = true;
        results.push(formatted);
      }
    }
    return results;
  }

  function stripDescriptionNoise(rawText) {
    if (!rawText) return "";
    var text = String(rawText).replace(/\r\n/g, "\n");

    text = text.replace(
      /(?<![A-Za-z0-9៛$/.])(?:(?:\+?855[\s.-]?0?)|0)(?:[136789]\d(?:[\s.-]?\d){6,7})(?![\d/rR៛])/g,
      " "
    );
    text = text.replace(/\[\s*(?:ABA|ACL|ACLEDA|WING|KHQR|BANK)[^\]]*\]/gi, " ");
    text = text.replace(/\bABA\b[^\n\u1780-\u17FF]*/gi, " ");
    text = text.replace(/\bpaid\s+by\s+[^\n(\u1780-\u17FF]+/gi, " ");
    text = text.replace(/\(\s*check\s*\)/gi, " ");
    text = text.replace(/[៛$]\s*[\d,.]+/g, " ");
    text = text.replace(/\b\d{4,7}\s*r\b/gi, " ");
    text = text.replace(/\bPAID\s*(?:\d{1,2}\/\d{1,2})?\b/gi, " ");
    text = text.replace(/\b(?:SUNWAY|SIMA)\s*(?:Ticket\s*ID\s*:?\s*)?KS\d+\b/gi, " ");
    text = text.replace(/\bONEDERZ\s*(?:PP|KAMPOT)?\b/gi, " ");
    text = text.replace(/\bCODE\s*\d+\b/gi, " ");
    text = text.replace(
      /\b(?:pp|pnh|kp|sr|mk)\s*-\s*(?:pp|pnh|kp|sr|mk)\s+\d{1,2}\/\d{1,2}\s+\d{1,2}:\d{2}\s*(?:am|pm)\s*\([^)]*\)/gi,
      " "
    );
    text = text.replace(/(?:ខលរួច|ខលមិនលើក|ខលមិនចូល|មកដល់)/g, " ");

    return text
      .split("\n")
      .map(function (line) {
        return line
          .replace(/^[\s\-–—:,.;/]+|[\s\-–—:,.;/]+$/g, "")
          .replace(/\s+/g, " ")
          .trim();
      })
      .filter(Boolean)
      .join("\n");
  }

  function finalizeSegment(raw) {
    return String(raw || "")
      .replace(/^[\s\-–—:,.;/()]+|[\s\-–—:,.;/()]+$/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function extractDriverPrintInfo(input) {
    var primary = cleanPlaceholder(input.primaryPhone);
    var secondary = cleanPlaceholder(input.secondaryPhone);
    var pickupAddress = cleanPlaceholder(input.pickupAddress);
    var pickupNote = cleanPlaceholder(input.pickupNote);

    var rawDescription = String(input.description || "")
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map(function (l) {
        return l.trim();
      })
      .filter(function (l) {
        return l && !PLACEHOLDER_RE.test(l);
      })
      .join("\n");

    var candidates = [];
    if (primary) candidates.push(formatDriverPhone(primary));
    if (secondary) candidates.push(formatDriverPhone(secondary));
    var textPhones = extractPhonesFromText(rawDescription + "\n" + pickupNote);
    for (var i = 0; i < textPhones.length; i++) {
      candidates.push(textPhones[i]);
    }

    var phones = [];
    var seenPhones = {};
    for (var j = 0; j < candidates.length; j++) {
      var p = candidates[j];
      if (!p) continue;
      var k = p.replace(/\s+/g, "");
      if (!seenPhones[k]) {
        seenPhones[k] = true;
        phones.push(p);
      }
    }

    var cleanedDescription = stripDescriptionNoise(rawDescription);
    var detectedLocation = "";

    if (cleanedDescription) {
      var parenMatches = [];
      var pRe = /\(([^()]+)\)/g;
      var m;
      while ((m = pRe.exec(cleanedDescription)) !== null) {
        var seg = finalizeSegment(m[1]);
        if (seg && KHMER_LOCATION_WORD_RE.test(seg)) {
          parenMatches.push(seg);
        }
      }
      if (parenMatches.length > 0) {
        var calls = (cleanedDescription.match(KHMER_DRIVER_CALL_RE) || [])
          .map(finalizeSegment)
          .filter(function (s) {
            return (
              s &&
              !parenMatches.some(function (pm) {
                return pm.indexOf(s) !== -1;
              })
            );
          });
        detectedLocation = parenMatches.concat(calls).join("\n");
      }
    }

    if (!detectedLocation && cleanedDescription) {
      var markerLines = cleanedDescription
        .split("\n")
        .map(finalizeSegment)
        .filter(function (l) {
          return l && KHMER_OR_PICKUP_MARKER_RE.test(l);
        });
      if (markerLines.length > 0) {
        detectedLocation = markerLines.join("\n");
      }
    }

    if (!detectedLocation) {
      var specificAddr =
        pickupAddress && !GENERIC_CITY_ONLY_RE.test(pickupAddress) ? pickupAddress : "";
      var pickupParts = [specificAddr, pickupNote].filter(Boolean);
      if (pickupParts.length > 0) {
        detectedLocation = pickupParts.join(" — ");
      }
    }

    if (!detectedLocation && cleanedDescription) {
      var meaningful = cleanedDescription
        .split("\n")
        .map(finalizeSegment)
        .filter(function (l) {
          if (!l) return false;
          if (KHMER_CHAR_RE.test(l)) return true;
          return l.replace(/[^A-Za-z0-9]/g, "").length >= 3;
        });
      if (meaningful.length > 0) {
        detectedLocation = meaningful.join("\n");
      }
    }

    return {
      phoneDisplay: phones.join(" / "),
      detectedLocation: detectedLocation,
      rawDescription: rawDescription,
      pickupAddress: pickupAddress,
      pickupNote: pickupNote
    };
  }

  function readFieldsFromDoc(doc) {
    var fields = {};
    var labels = doc.querySelectorAll(".info-label");
    for (var i = 0; i < labels.length; i++) {
      var labelEl = labels[i];
      var key = (labelEl.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
      var valueEl = labelEl.parentElement ? labelEl.parentElement.querySelector(".info-value") : null;
      if (!key || !valueEl || key in fields) continue;
      var val = (valueEl.innerText || valueEl.textContent || "").trim();
      fields[key] = val;
    }
    return fields;
  }

  function extractContactFromPrintView(printView) {
    var cells = printView.querySelectorAll("td");
    for (var i = 0; i < cells.length; i++) {
      var txt = (cells[i].textContent || "").replace(/\s+/g, " ").trim();
      if (/^Contacting\s*number:/i.test(txt) && cells[i + 1]) {
        return (cells[i + 1].textContent || "").replace(/\s+/g, " ").trim();
      }
    }
    return "";
  }

  function resolveActiveToken() {
    if (lastPrintToken) return lastPrintToken;
    if (window.gon && window.gon.reservation_token) {
      return String(window.gon.reservation_token);
    }
    var m = window.location.pathname.match(/\/reservations\/([A-Za-z0-9_-]+)/i);
    return m && m[1] ? m[1] : "";
  }

  var COMPACT_PAGE_STYLE_ID = "ks-dp-compact-page-style";

  function removeInjectedRows(root) {
    if (!root) return;
    var existing = root.querySelectorAll("tr.ks-driver-print-row");
    for (var i = 0; i < existing.length; i++) {
      existing[i].remove();
    }
  }

  function hideElementForDriverPrint(el, className) {
    if (!el || el.nodeType !== 1) return;
    el.classList.add(className);
    if (!el.hasAttribute("data-ks-orig-style")) {
      el.setAttribute("data-ks-orig-style", el.getAttribute("style") || "");
    }
    el.style.setProperty("display", "none", "important");
  }

  function clearRootModifications(root) {
    if (!root) return;
    removeInjectedRows(root);
    root.classList.remove("ks-driver-compact");
    var hiddenEls = root.querySelectorAll(".ks-driver-hidden-qr, .ks-driver-hidden-spacer");
    for (var i = 0; i < hiddenEls.length; i++) {
      var el = hiddenEls[i];
      el.classList.remove("ks-driver-hidden-qr", "ks-driver-hidden-spacer");
      if (el.hasAttribute("data-ks-orig-style")) {
        var origStyle = el.getAttribute("data-ks-orig-style");
        el.removeAttribute("data-ks-orig-style");
        if (origStyle) {
          el.setAttribute("style", origStyle);
        } else {
          el.removeAttribute("style");
        }
      }
    }
  }

  function disableCompactPrintPageStyle() {
    if (document.documentElement) {
      document.documentElement.classList.remove("ks-driver-compact-print");
    }
    if (document.body) {
      document.body.classList.remove("ks-driver-compact-print");
    }
    var styleEl = document.getElementById(COMPACT_PAGE_STYLE_ID);
    if (styleEl) {
      styleEl.remove();
    }
  }

  function enableCompactPrintPageStyle() {
    disableCompactPrintPageStyle();
    if (document.documentElement) {
      document.documentElement.classList.add("ks-driver-compact-print");
    }
    if (document.body) {
      document.body.classList.add("ks-driver-compact-print");
    }
    var styleEl = document.createElement("style");
    styleEl.id = COMPACT_PAGE_STYLE_ID;
    styleEl.textContent =
      "@media print { @page { margin: 0mm 1.5mm 2mm 1.5mm !important; } }";
    (document.head || document.documentElement).appendChild(styleEl);
  }

  function restoreOriginalReceipt(root) {
    clearRootModifications(root);
    disableCompactPrintPageStyle();
  }

  function findTopLogoImg(root) {
    if (!root) return null;
    var imgs = root.querySelectorAll("img");
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      if (img.closest && img.closest(".ks-driver-box")) continue;
      var row = img.closest ? img.closest("tr") : null;
      var rowText = row ? row.textContent || "" : "";
      if (/Thank\s*you|សូមអរគុណ/i.test(rowText)) continue;
      var src = img.getAttribute("src") || "";
      var alt = img.getAttribute("alt") || "";
      var cls = typeof img.className === "string" ? img.className : "";
      if (/reservation_qr_codes|qr[_-]?code/i.test(src + " " + alt + " " + cls)) {
        continue;
      }
      return img;
    }
    return null;
  }

  function hideQrCodeInRoot(root) {
    if (!root) return;
    var topLogoImg = findTopLogoImg(root);

    function hideQrNode(el) {
      if (!el || el === root) return;
      if (topLogoImg && (el === topLogoImg || (el.contains && el.contains(topLogoImg)))) {
        return;
      }

      var row = typeof el.closest === "function" ? el.closest("tr") : null;
      if (row && (!topLogoImg || !row.contains(topLogoImg))) {
        var rowText = (row.textContent || "").replace(/\s+/g, " ").trim();
        if (
          !/Thank\s*you|សូមអរគុណ|Reservation|Direction|Departure|Seat|Amount|Note|Kim\s*Seng/i.test(
            rowText
          )
        ) {
          hideElementForDriverPrint(row, "ks-driver-hidden-qr");
          return;
        }
      }

      hideElementForDriverPrint(el, "ks-driver-hidden-qr");
      var outerHidden = el;
      var wrapper = el.parentElement;
      while (
        wrapper &&
        wrapper !== root &&
        (wrapper.tagName === "DIV" ||
          wrapper.tagName === "P" ||
          wrapper.tagName === "SPAN" ||
          wrapper.tagName === "A" ||
          wrapper.tagName === "CENTER")
      ) {
        if (topLogoImg && wrapper.contains(topLogoImg)) break;
        var wrapperText = (wrapper.textContent || "").replace(/[\s\u00a0]+/g, "");
        if (wrapperText !== "") break;
        hideElementForDriverPrint(wrapper, "ks-driver-hidden-qr");
        outerHidden = wrapper;
        wrapper = wrapper.parentElement;
      }

      var prev = outerHidden.previousElementSibling;
      while (prev && prev.tagName === "BR") {
        hideElementForDriverPrint(prev, "ks-driver-hidden-qr");
        prev = prev.previousElementSibling;
      }
      var next = outerHidden.nextElementSibling;
      while (next && next.tagName === "BR") {
        hideElementForDriverPrint(next, "ks-driver-hidden-qr");
        next = next.nextElementSibling;
      }
    }

    // Pass 1: Keep only topLogoImg; hide every other <img>, <canvas>, and <svg> in the receipt
    var graphics = root.querySelectorAll("img, canvas, svg");
    for (var i = 0; i < graphics.length; i++) {
      var g = graphics[i];
      if (g.closest && g.closest(".ks-driver-box")) continue;
      if (topLogoImg && (g === topLogoImg || topLogoImg.contains(g))) continue;
      hideQrNode(g);
    }

    // Pass 2: Hide nested HTML table-based QR codes (e.g. Rails rqrcode <table> grids)
    var tables = root.querySelectorAll("table");
    for (var t = 0; t < tables.length; t++) {
      var tbl = tables[t];
      if (tbl.querySelector("table")) continue;
      if (topLogoImg && tbl.contains(topLogoImg)) continue;
      var tblRowCount = tbl.querySelectorAll("tr").length;
      var tblText = (tbl.textContent || "").replace(/[\s\u00a0]+/g, "");
      if (tblRowCount >= 15 && tblText.length === 0) {
        hideQrNode(tbl);
      }
    }
  }

  function compactTopSpacingInRoot(root) {
    if (!root) return;
    root.classList.add("ks-driver-compact");

    var logoImg = findTopLogoImg(root);
    if (!logoImg) return;

    var logoRow = typeof logoImg.closest === "function" ? logoImg.closest("tr") : null;
    if (logoRow) {
      var prev = logoRow.previousElementSibling;
      while (prev) {
        var prevHasImg = Boolean(prev.querySelector("img"));
        var prevText = (prev.textContent || "").replace(/[\s\u00a0]+/g, "");
        if (!prev.classList.contains("ks-driver-print-row") && !prevHasImg && !prevText) {
          hideElementForDriverPrint(prev, "ks-driver-hidden-spacer");
        }
        prev = prev.previousElementSibling;
      }
    }

    if (logoImg.parentElement) {
      var child = logoImg.previousElementSibling;
      while (child) {
        if (child.tagName === "BR") {
          hideElementForDriverPrint(child, "ks-driver-hidden-spacer");
        } else {
          break;
        }
        child = child.previousElementSibling;
      }
    }
  }

  function findThankYouRow(root) {
    var rows = root.querySelectorAll("tr");
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i];
      if (
        row.classList.contains("ks-driver-print-row") ||
        row.classList.contains("ks-driver-hidden-qr")
      ) {
        continue;
      }
      var text = row.textContent || "";
      var html = row.innerHTML || "";
      if (
        /Thank\s*you|សូមអរគុណ/i.test(text) ||
        /reservation_qr_codes|qr_code/i.test(html)
      ) {
        return row;
      }
    }
    return null;
  }

  function buildDriverRowElement(doc, phoneText, locationText, fontSizePx) {
    var cleanPhone = String(phoneText || "").trim();
    var cleanLocation = String(locationText || "").trim();
    if (!cleanPhone && !cleanLocation) return null;

    var size = Math.min(28, Math.max(14, Number(fontSizePx) || 16));
    var tr = doc.createElement("tr");
    tr.className = "ks-driver-print-row";

    var td = doc.createElement("td");
    td.setAttribute("colspan", "5");
    td.className = "ks-driver-cell";

    var box = doc.createElement("div");
    box.className = "ks-driver-box";

    if (cleanPhone) {
      var phoneDiv = doc.createElement("div");
      phoneDiv.className = "ks-driver-phone";
      phoneDiv.textContent = cleanPhone;
      phoneDiv.style.setProperty("font-size", size + "px", "important");
      box.appendChild(phoneDiv);
    }

    if (cleanLocation) {
      var locDiv = doc.createElement("div");
      locDiv.className = "ks-driver-location";
      locDiv.textContent = cleanLocation;
      locDiv.style.setProperty("font-size", size + "px", "important");
      if (cleanPhone) {
        locDiv.style.setProperty("margin-top", "4px", "important");
        locDiv.style.setProperty("padding-top", "4px", "important");
        locDiv.style.setProperty("border-top", "1px dashed #000", "important");
      }
      box.appendChild(locDiv);
    }

    td.appendChild(box);
    tr.appendChild(td);
    return tr;
  }

  function injectDriverBoxIntoRoot(root, phoneText, locationText, fontSizePx) {
    clearRootModifications(root);
    hideQrCodeInRoot(root);
    compactTopSpacingInRoot(root);

    var rowEl = buildDriverRowElement(root.ownerDocument, phoneText, locationText, fontSizePx);
    if (!rowEl) return;

    var anchorRow = findThankYouRow(root);
    if (anchorRow && anchorRow.parentNode) {
      anchorRow.parentNode.insertBefore(rowEl, anchorRow);
      return;
    }

    var mainTable = root.querySelector("main table") || root.querySelector("table");
    if (mainTable) {
      var tbody = mainTable.querySelector("tbody") || mainTable;
      tbody.appendChild(rowEl);
    }
  }

  function readPresets() {
    try {
      var raw = window.localStorage.getItem(PRESETS_KEY);
      if (!raw) return DEFAULT_PRESETS.slice();
      var parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(String).filter(Boolean);
      }
    } catch {
      // ignore
    }
    return DEFAULT_PRESETS.slice();
  }

  function writePresets(list) {
    try {
      window.localStorage.setItem(PRESETS_KEY, JSON.stringify(list));
    } catch {
      // ignore
    }
  }

  function readFontSize() {
    try {
      var v = Number(window.localStorage.getItem(FONT_SIZE_KEY));
      if (v === 16 || v === 20 || v === 24) return v;
    } catch {
      // ignore
    }
    return 16;
  }

  async function loadReservationDetails(token, printView) {
    var fields = {};
    if (document.querySelector("#reservationDetailSection")) {
      fields = readFieldsFromDoc(document);
    }

    if (!fields["description"] && token) {
      try {
        var res = await fetch("/en/admin/reservations/" + encodeURIComponent(token) + "?cur_code=usd", {
          credentials: "same-origin"
        });
        if (res.ok) {
          var html = await res.text();
          var parsedDoc = new DOMParser().parseFromString(html, "text/html");
          fields = readFieldsFromDoc(parsedDoc);
        }
      } catch {
        // Fallback cleanly to printView contact phone
      }
    }

    var primaryPhone = fields["phone number"] || extractContactFromPrintView(printView);
    return extractDriverPrintInfo({
      primaryPhone: primaryPhone,
      secondaryPhone: fields["secondary number"] || "",
      description: fields["description"] || "",
      pickupAddress: fields["pickup address"] || "",
      pickupNote: fields["additional requests"] || ""
    });
  }

  function openDriverPrintModal(printView, extraction) {
    var oldOverlay = document.getElementById("ks-dp-overlay");
    if (oldOverlay) oldOverlay.remove();

    var phoneVal = extraction.phoneDisplay;
    var locVal = extraction.detectedLocation;
    var fontSize = readFontSize();
    var presets = readPresets();

    var overlay = document.createElement("div");
    overlay.id = "ks-dp-overlay";

    var modal = document.createElement("div");
    modal.id = "ks-dp-modal";

    var header = document.createElement("div");
    header.className = "ks-dp-header";
    var title = document.createElement("h3");
    title.className = "ks-dp-title";
    title.textContent = "80mm Driver Print — Big Phone & Khmer Wait Location";
    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "ks-dp-close";
    closeBtn.textContent = "✕ Close";
    header.appendChild(title);
    header.appendChild(closeBtn);

    var body = document.createElement("div");
    body.className = "ks-dp-body";

    var leftCol = document.createElement("div");
    var rightCol = document.createElement("div");
    rightCol.className = "ks-dp-preview-wrap";

    var previewTitle = document.createElement("div");
    previewTitle.className = "ks-dp-ref-title";
    previewTitle.textContent = "Live 80mm Preview (Above Thank you!)";
    var previewCard = document.createElement("div");
    previewCard.className = "ks-dp-preview-card";
    previewCard.innerHTML = printView.innerHTML;
    rightCol.appendChild(previewTitle);
    rightCol.appendChild(previewCard);

    // Phone field
    var phoneField = document.createElement("div");
    phoneField.className = "ks-dp-field";
    var phoneLabel = document.createElement("label");
    phoneLabel.className = "ks-dp-label";
    phoneLabel.textContent = "Driver Phone Number(s) — Big Bold";
    var phoneInput = document.createElement("input");
    phoneInput.type = "text";
    phoneInput.className = "ks-dp-input";
    phoneInput.value = phoneVal;
    phoneField.appendChild(phoneLabel);
    phoneField.appendChild(phoneInput);

    // Location field + font size
    var locField = document.createElement("div");
    locField.className = "ks-dp-field";
    var locLabelRow = document.createElement("div");
    locLabelRow.className = "ks-dp-label-row";
    var locLabel = document.createElement("span");
    locLabel.className = "ks-dp-label";
    locLabel.style.marginBottom = "0";
    locLabel.textContent = "Khmer Wait Location / Driver Note (Above Thank you!)";

    var sizeWrap = document.createElement("div");
    sizeWrap.style.display = "flex";
    sizeWrap.style.gap = "4px";
    var sizeBtns = [];
    [16, 20, 24].forEach(function (sz) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "ks-dp-btn-sm" + (fontSize === sz ? " active" : "");
      b.textContent = sz + "px";
      b.addEventListener("click", function () {
        fontSize = sz;
        try {
          window.localStorage.setItem(FONT_SIZE_KEY, String(sz));
        } catch {
          // ignore
        }
        sizeBtns.forEach(function (btn, idx) {
          btn.className = "ks-dp-btn-sm" + ([16, 20, 24][idx] === sz ? " active" : "");
        });
        refreshPreview();
      });
      sizeBtns.push(b);
      sizeWrap.appendChild(b);
    });
    locLabelRow.appendChild(locLabel);
    locLabelRow.appendChild(sizeWrap);

    var locTextarea = document.createElement("textarea");
    locTextarea.rows = 3;
    locTextarea.className = "ks-dp-textarea";
    locTextarea.placeholder = "Auto-detected Khmer wait location, or paste/edit manually...";
    locTextarea.value = locVal;

    var helperBtns = document.createElement("div");
    helperBtns.className = "ks-dp-btn-row";

    var btnAuto = document.createElement("button");
    btnAuto.type = "button";
    btnAuto.className = "ks-dp-btn-sm";
    btnAuto.textContent = "Auto-Detect";
    btnAuto.addEventListener("click", function () {
      locTextarea.value = extraction.detectedLocation;
      refreshPreview();
    });

    var btnFull = document.createElement("button");
    btnFull.type = "button";
    btnFull.className = "ks-dp-btn-sm";
    btnFull.textContent = "Use Full Description";
    btnFull.disabled = !extraction.rawDescription;
    btnFull.addEventListener("click", function () {
      locTextarea.value = extraction.rawDescription;
      refreshPreview();
    });

    var btnClear = document.createElement("button");
    btnClear.type = "button";
    btnClear.className = "ks-dp-btn-sm";
    btnClear.textContent = "Clear";
    btnClear.addEventListener("click", function () {
      locTextarea.value = "";
      refreshPreview();
    });

    var btnSaveChip = document.createElement("button");
    btnSaveChip.type = "button";
    btnSaveChip.className = "ks-dp-btn-sm";
    btnSaveChip.textContent = "+ Save Quick Chip";
    btnSaveChip.addEventListener("click", function () {
      var val = locTextarea.value.trim();
      if (!val || presets.indexOf(val) !== -1) return;
      presets = [val].concat(presets).slice(0, 20);
      writePresets(presets);
      renderChips();
    });

    helperBtns.appendChild(btnAuto);
    helperBtns.appendChild(btnFull);
    helperBtns.appendChild(btnClear);
    helperBtns.appendChild(btnSaveChip);

    locField.appendChild(locLabelRow);
    locField.appendChild(locTextarea);
    locField.appendChild(helperBtns);

    // Quick chips
    var chipsField = document.createElement("div");
    chipsField.className = "ks-dp-field";
    var chipsTitle = document.createElement("div");
    chipsTitle.className = "ks-dp-ref-title";
    chipsTitle.textContent = "Quick Wait Locations (Click to add)";
    var chipsWrap = document.createElement("div");
    chipsWrap.className = "ks-dp-chips";
    chipsField.appendChild(chipsTitle);
    chipsField.appendChild(chipsWrap);

    function renderChips() {
      chipsWrap.innerHTML = "";
      presets.forEach(function (preset) {
        var chip = document.createElement("span");
        chip.className = "ks-dp-chip";
        var addBtn = document.createElement("button");
        addBtn.type = "button";
        addBtn.className = "ks-dp-chip-btn";
        addBtn.textContent = preset;
        addBtn.addEventListener("click", function () {
          var cur = locTextarea.value.trim();
          if (!cur) locTextarea.value = preset;
          else if (cur.indexOf(preset) === -1) locTextarea.value = cur + "\n" + preset;
          refreshPreview();
        });
        var delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "ks-dp-chip-del";
        delBtn.textContent = "×";
        delBtn.addEventListener("click", function () {
          presets = presets.filter(function (p) {
            return p !== preset;
          });
          writePresets(presets);
          renderChips();
        });
        chip.appendChild(addBtn);
        chip.appendChild(delBtn);
        chipsWrap.appendChild(chip);
      });
    }
    renderChips();

    // Original description reference
    var refBox = document.createElement("div");
    refBox.className = "ks-dp-ref-box";
    var refTitle = document.createElement("div");
    refTitle.className = "ks-dp-ref-title";
    refTitle.textContent = "Original Description & Pickup (Selectable for manual copy)";
    var refText = document.createElement("p");
    refText.className = "ks-dp-ref-text";
    refText.textContent = extraction.rawDescription || "— (No description)";
    refBox.appendChild(refTitle);
    refBox.appendChild(refText);
    if (extraction.pickupAddress || extraction.pickupNote) {
      var pickupP = document.createElement("p");
      pickupP.className = "ks-dp-ref-text";
      pickupP.style.marginTop = "6px";
      pickupP.textContent =
        "Pickup: " +
        [extraction.pickupAddress, extraction.pickupNote].filter(Boolean).join(" — ");
      refBox.appendChild(pickupP);
    }

    // Action buttons
    var actions = document.createElement("div");
    actions.className = "ks-dp-actions";
    var printBtn = document.createElement("button");
    printBtn.type = "button";
    printBtn.className = "ks-dp-primary";
    printBtn.textContent = "Print 80mm Ticket";

    var origBtn = document.createElement("button");
    origBtn.type = "button";
    origBtn.className = "ks-dp-secondary";
    origBtn.textContent = "Print Original (No Box)";

    actions.appendChild(printBtn);
    actions.appendChild(origBtn);

    leftCol.appendChild(phoneField);
    leftCol.appendChild(locField);
    leftCol.appendChild(chipsField);
    leftCol.appendChild(refBox);
    leftCol.appendChild(actions);

    body.appendChild(leftCol);
    body.appendChild(rightCol);
    modal.appendChild(header);
    modal.appendChild(body);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);

    function refreshPreview() {
      injectDriverBoxIntoRoot(previewCard, phoneInput.value, locTextarea.value, fontSize);
    }

    function cleanup() {
      document.removeEventListener("keydown", onKeyDown);
      overlay.remove();
    }

    function printWithDriverBox() {
      injectDriverBoxIntoRoot(printView, phoneInput.value, locTextarea.value, fontSize);
      enableCompactPrintPageStyle();
      window.addEventListener(
        "afterprint",
        function () {
          disableCompactPrintPageStyle();
        },
        { once: true }
      );
      cleanup();
      window.setTimeout(function () {
        nativePrint();
      }, 40);
    }

    function printOriginal() {
      restoreOriginalReceipt(printView);
      cleanup();
      window.setTimeout(function () {
        nativePrint();
      }, 40);
    }

    function onKeyDown(e) {
      if (e.key === "Escape") {
        cleanup();
      } else if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        printWithDriverBox();
      }
    }

    phoneInput.addEventListener("input", refreshPreview);
    locTextarea.addEventListener("input", refreshPreview);
    closeBtn.addEventListener("click", cleanup);
    printBtn.addEventListener("click", printWithDriverBox);
    origBtn.addEventListener("click", printOriginal);
    document.addEventListener("keydown", onKeyDown);

    refreshPreview();
  }

  window.print = function () {
    hideDriverPrintToast();
    var intentMode = consumePrintIntent();

    var printView = document.querySelector(".print-view");
    var targetRoot =
      printView && (printView.innerHTML || "").trim().length > 0
        ? printView
        : document.querySelector("main.content");

    var html = targetRoot ? targetRoot.innerHTML || "" : "";
    var isPassengerReceipt =
      /Reservation\s*No\.?:/i.test(html) ||
      (/Thank\s*you|សូមអរគុណ/i.test(html) && /Seat/i.test(html));

    if (!targetRoot || !isPassengerReceipt || intentMode !== "custom") {
      if (targetRoot) {
        restoreOriginalReceipt(targetRoot);
      } else {
        disableCompactPrintPageStyle();
      }
      return nativePrint();
    }

    var token = resolveActiveToken();
    loadReservationDetails(token, targetRoot)
      .then(function (extraction) {
        openDriverPrintModal(targetRoot, extraction);
      })
      .catch(function () {
        nativePrint();
      });
  };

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

  function initBookMeBusAutoOpenTrip() {
    if (!/\/sell_tickets/i.test(window.location.pathname || "")) return;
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

    function tryOpenTargetTrip() {
      if (done) return;
      var cards = document.querySelectorAll(".row.con-box");
      if (!cards || cards.length === 0) return;

      for (var i = 0; i < cards.length; i++) {
        var card = cards[i];
        var timeEl = card.querySelector(".font-20.text-black.text-bold");
        var rawTime = timeEl ? timeEl.textContent || "" : "";
        if (!rawTime) {
          var tm = (card.textContent || "").match(/\b\d{1,2}:\d{2}\s*(?:AM|PM)\b/i);
          rawTime = tm ? tm[0] : "";
        }
        if (normalizeKsTime(rawTime) !== targetTime) continue;

        done = true;
        stopWatching();
        clearHashTime();

        try {
          card.scrollIntoView({ behavior: "smooth", block: "center" });
        } catch {
          // ignore
        }

        var btn = card.querySelector("button.btn-book");
        if (!btn) {
          var candidates = card.querySelectorAll("button, a");
          for (var j = 0; j < candidates.length; j++) {
            if (/view\s*trip/i.test(candidates[j].textContent || "")) {
              btn = candidates[j];
              break;
            }
          }
        }

        if (btn && !btn.disabled) {
          btn.click();
          showDriverPrintToast("Opened " + targetTime + " seats");
        } else {
          showDriverPrintToast("Scrolled to " + targetTime);
        }
        return;
      }
    }

    tryOpenTargetTrip();
    if (!done) {
      if (typeof MutationObserver === "function") {
        observer = new MutationObserver(tryOpenTargetTrip);
        observer.observe(document.documentElement || document.body, {
          childList: true,
          subtree: true
        });
      }
      pollId = window.setInterval(tryOpenTargetTrip, 250);
      timeoutId = window.setTimeout(stopWatching, 15000);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initBookMeBusAutoOpenTrip);
  } else {
    initBookMeBusAutoOpenTrip();
  }
  window.addEventListener("hashchange", initBookMeBusAutoOpenTrip);
})();
