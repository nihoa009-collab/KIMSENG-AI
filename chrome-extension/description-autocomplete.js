(function () {
  "use strict";

  if (window.__ksDescOverlayInstalled) return;
  window.__ksDescOverlayInstalled = true;

  var PHRASES_KEY = "ks_desc_phrases_v1";
  var PRINT_PRESETS_KEY = "ks_driver_print_presets_v1";
  var MAX_SUGGESTIONS_IDLE = 14;
  var MAX_SUGGESTIONS_SEARCH = 25;

  var PINNED_QUICK_TAGS = [
    { label: "មកដល់", insertText: "មកដល់" },
    { label: "តេរួច", insertText: "តេរួច" },
    { label: "យកលុយ", insertText: "យកលុយ" },
    { label: "Pickup", insertText: "Pickup" },
    { label: "Code:", insertText: "Code: " },
    { label: "Onederz", insertText: "Onederz" },
    { label: "តេអត់ចូល", insertText: "តេអត់ចូល" },
    { label: "លេខជាប់រវល់", insertText: "លេខជាប់រវល់" },
    { label: "តេចុចបិទ", insertText: "តេចុចបិទ" },
    { label: "ទៅមុន", insertText: "ទៅមុន" },
    { label: "យឺតម៉ោង", insertText: "យឺតម៉ោង" },
    { label: "កក់ខុសទិសដៅ", insertText: "កក់ខុសទិសដៅ" },
    { label: "កក់ខុសម៉ោង", insertText: "កក់ខុសម៉ោង" },
    { label: "យក", insertText: "យក" }
  ];

  var DEFAULT_PHRASES = [
    // === ទិសដៅ [ សៀមរាប » ភ្នំពេញ ] (SR » PP) ===
    { phrase: "ចាំរង្វង់មូលបាយ៉ង់", keywords: "បាយ៉ង់ រង្វង់មូល", routes: ["sr_pp", "pp_mk"], useCount: 10 },
    { phrase: "ចាំរង្វង់មូលនាងមច្ឆា", keywords: "នាងមច្ឆា មច្ឆា រង្វង់មូល", routes: ["sr_pp", "pp_mk"], useCount: 10 },
    { phrase: "ចាំផ្សារព្រែកលាប", keywords: "ព្រែកលាប ផ្សារ", routes: ["sr_pp", "pp_mk"], useCount: 9 },
    { phrase: "ចាំបាក់ខែង", keywords: "បាក់ខែង", routes: ["sr_pp", "pp_mk"], useCount: 9 },
    { phrase: "ចាំព្រែកអញ្ចាញ", keywords: "ព្រែកអញ្ចាញ អញ្ចាញ", routes: ["sr_pp", "pp_mk"], useCount: 9 },
    { phrase: "ចាំស្ពានព្រែកតាមាក់", keywords: "ព្រែកតាមាក់ តាមាក់ ស្ពាន", routes: ["sr_pp", "pp_mk"], useCount: 9 },
    { phrase: "ចាំរកាកោង", keywords: "រកាកោង", routes: ["sr_pp"], useCount: 7 },
    { phrase: "ចាំថ្នល់កែង", keywords: "ថ្នល់កែង", routes: ["sr_pp"], useCount: 7 },
    { phrase: "ចាំស្រុកបាធាយ", keywords: "បាធាយ ស្រុកបាធាយ", routes: ["sr_pp"], useCount: 7 },
    { phrase: "ចាំផ្សារផ្ការ", keywords: "ផ្ការ ផ្កា ផ្សារ", routes: ["sr_pp"], useCount: 7 },
    { phrase: "ចាំស្គន់", keywords: "ស្គន់", routes: ["sr_pp"], useCount: 7 },
    { phrase: "ចាំស្រុកបារាយណ៍", keywords: "បារាយណ៍ ស្រុកបារាយណ៍", routes: ["sr_pp"], useCount: 7 },
    { phrase: "ចាំផ្សារត្រពាំងឈូក", keywords: "ត្រពាំងឈូក ឈូក ផ្សារ", routes: ["sr_pp"], useCount: 7 },
    { phrase: "ចាំកំពង់ថ្ម !", keywords: "កំពង់ថ្ម", routes: ["sr_pp"], useCount: 7 },
    { phrase: "ចាំសន្ទុក", keywords: "សន្ទុក", routes: ["sr_pp"], useCount: 7 },
    { phrase: "ចាំស្ទឹងសែន ! ( KPT)", keywords: "ស្ទឹងសែន kpt កំពង់ធំ", routes: ["sr_pp"], useCount: 7 },
    { phrase: "ចាំកំពង់ស្វាយ", keywords: "កំពង់ស្វាយ", routes: ["sr_pp"], useCount: 7 },
    { phrase: "ចាំស្ទោង", keywords: "ស្ទោង", routes: ["sr_pp", "pp_mk"], useCount: 8 },
    { phrase: "ចាំកំពង់ក្តី", keywords: "កំពង់ក្តី", routes: ["sr_pp"], useCount: 7 },
    { phrase: "ចាំដំដែក", keywords: "ដំដែក តំដែក", routes: ["sr_pp"], useCount: 7 },
    { phrase: "ចាំផ្លូវចូលប្រលានថ្មី", keywords: "ប្រលាន ព្រលាន ប្រលានថ្មី ផ្លូវចូល", routes: ["sr_pp"], useCount: 7 },
    { phrase: "ចាំផ្សារអង្រ្គង", keywords: "អង្រ្គង អង្គ្រង ផ្សារ", routes: ["sr_pp"], useCount: 7 },
    { phrase: "ចាំប្រាសាទបាគង", keywords: "ប្រាសាទបាគង បាគង", routes: ["sr_pp"], useCount: 7 },
    { phrase: "ចាំផ្សារស្វាយធំ", keywords: "ស្វាយធំ ផ្សារ", routes: ["sr_pp"], useCount: 7 },
    { phrase: "ចាំចុងកៅស៊ូ - វត្តបូ", keywords: "ចុងកៅស៊ូ កៅស៊ូ វត្តបូ", routes: ["sr_pp"], useCount: 7 },

    // === ទិសដៅ [ ភ្នំពេញ » មណ្ឌលគីរី ] (PP » MK) ===
    { phrase: "ចាំ7NG", keywords: "7ng ៧អិនជី", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំវិហារសួគ៌", keywords: "វិហារសួគ៌", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំផ្សារកំពង់ពពិល", keywords: "កំពង់ពពិល ពពិល ផ្សារ", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំវត្ត ( ខ្សុំ )", keywords: "វត្ត ខ្សុំ", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំផ្សារស្វាយពល", keywords: "ស្វាយពល ផ្សារ", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំពារាំង", keywords: "ពារាំង", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំផ្សារព្រៃព្នៅ", keywords: "ព្រៃព្នៅ ផ្សារ", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំស្វាយអន្ទរ", keywords: "ស្វាយអន្ទរ អន្ទរ", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំជាខ្លាំង", keywords: "ជាខ្លាំង", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំស្វាយអាត់", keywords: "ស្វាយអាត់", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំព្រៃ", keywords: "ព្រៃ", routes: ["pp_mk"], useCount: 6 },
    { phrase: "ចាំកំចាយមារ", keywords: "កំចាយមារ", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំផ្សារក្របៅ", keywords: "ក្របៅ ផ្សារ", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំអន្លង់ជ្រៃ", keywords: "អន្លង់ជ្រៃ ជ្រៃ", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំផ្ទះហេងសំរិន", keywords: "ហេងសំរិន ផ្ទះហេងសំរិន", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំពញ្ញាក្រែក", keywords: "ពញ្ញាក្រែក ក្រែក", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំស្អំ", keywords: "ស្អំ", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំមេមត់", keywords: "មេមត់", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំក្បាលក្រោម", keywords: "ក្បាលក្រោម", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំស្នួល", keywords: "ស្នួល", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំ១១៥ / 9999", keywords: "115 9999 ១១៥", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំអូរ អាម", keywords: "អូរអាម អូរ អាម", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំកែវសីម៉ា", keywords: "កែវសីម៉ា សីម៉ា", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំស្នាក់ការ ៦៤ (តម្លៃពេញ)", keywords: "ស្នាក់ការ 64 ៦៤ តម្លៃពេញ", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំអូររាំង", keywords: "អូររាំង", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំពូតាំង", keywords: "ពូតាំង", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំផ្លូវបំបែកដាក់ដាំ", keywords: "ដាក់ដាំ បំបែកដាក់ដាំ", routes: ["pp_mk"], useCount: 7 },
    { phrase: "ចាំសណ្ឋាគារអៀនសកុណា", keywords: "អៀនសកុណា សណ្ឋាគារ", routes: ["pp_mk"], useCount: 7 },

    // === ទិសដៅ [ កំពត » ភ្នំពេញ ] (KP » PP) ===
    { phrase: "ចាំផ្សាររាត្រី", keywords: "ផ្សាររាត្រី រាត្រី", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំហាងជាស្រីអូន", keywords: "ជាស្រីអូន ស្រីអូន ហាង", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំមន្ទីរសាធារណការ", keywords: "សាធារណការ មន្ទីរ", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំស៊ីយស៊ីគី", keywords: "ស៊ីយស៊ីគី ស៊ីគី", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំស្តុបផ្សារ", keywords: "ស្តុបផ្សារ ស្តុប", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំលានស្រូវ", keywords: "លានស្រូវ", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំប្រាសាក់ / ស្ថាបនា", keywords: "ប្រាសាក់ ស្ថាបនា prasac", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំដីស្វែរ / ប្រៃសនីយ៍", keywords: "ដីស្វែរ ប្រៃសនីយ៍ ប្រៃសណីយ៍", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំមហានគរ", keywords: "មហានគរ", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំម៉ាយដារិន", keywords: "ម៉ាយដារិន ដារិន", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំផ្លូវចូលវ៉ា", keywords: "ផ្លូវចូលវ៉ា វ៉ា", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំស្ពានព្រះពន្លា", keywords: "ព្រះពន្លា ស្ពាន", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំគ្លីនិករ៉ាក់", keywords: "គ្លីនិករ៉ាក់ រ៉ាក់ rhac", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំវាំងក្រុង", keywords: "វាំងក្រុង", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំវត្តព្រៃតុំ", keywords: "ព្រៃតុំ វត្ត", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំវត្តទឹកវិល", keywords: "ទឹកវិល វត្ត", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំវត្តភ្នំស", keywords: "ភ្នំស វត្ត", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំវត្តអង្គ", keywords: "វត្តអង្គ អង្គ", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំវត្តពោធិ៍", keywords: "វត្តពោធិ៍ ពោធិ៍", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំជៀកឡាន", keywords: "ជៀកឡាន", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំវត្តតានី", keywords: "តានី វត្ត", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំត្រសេកកោង", keywords: "ត្រសេកកោង", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំផ្សារវ៉ែញ្ញាណ", keywords: "វ៉ែញ្ញាណ វេញ្ញាណ ផ្សារ", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំវត្តកំពូលមាស", keywords: "កំពូលមាស វត្ត", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំចក្រីទីង", keywords: "ចក្រីទីង", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំព្រៃផ្ទង", keywords: "ព្រៃផ្ទង", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំវត្តសុខមនោរម្យ", keywords: "សុខមនោរម្យ វត្ត", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំយាយម៉ៅ", keywords: "យាយម៉ៅ", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំបំបែក៤១", keywords: "បំបែក 41 ៤១", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំឈ្លាំង", keywords: "ឈ្លាំង", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំផ្សារកោះចន្លោះ", keywords: "កោះចន្លោះ ផ្សារ", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំផ្សារដងទង់ថ្មី", keywords: "ដងទង់ថ្មី ដងទង់ ផ្សារ", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំឈូក", keywords: "ឈូក", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំវត្តនរាយណ៍", keywords: "នរាយណ៍ វត្ត", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំផ្សារដើមគរ", keywords: "ដើមគរ ផ្សារ", routes: ["kp_pp"], useCount: 8 },
    { phrase: "ចាំផ្សារត្រាំកក់", keywords: "ត្រាំកក់ ផ្សារ", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំអង្គរនាប / ឬស្សីស្រុក", keywords: "អង្គរនាប ឬស្សីស្រុក ឫស្សីស្រុក", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំបែកគូស", keywords: "បែកគូស", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំអង្គតាសោម", keywords: "អង្គតាសោម តាសោម", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំដំណាក់សែក", keywords: "ដំណាក់សែក", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំស្វាគុ", keywords: "ស្វាគុ", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំបង្គីសី", keywords: "បង្គីសី", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំត្រាំខារ", keywords: "ត្រាំខារ ត្រាំខ្នារ", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំព្រៃទទឹង", keywords: "ព្រៃទទឹង", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំកំពង់ទូល", keywords: "កំពង់ទូល", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំផ្សារកន្ទួត", keywords: "កន្ទួត ផ្សារ", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំរង្វង់មូលកូរស្រូវ", keywords: "កូរស្រូវ កួរស្រូវ រង្វង់មូល", routes: ["kp_pp"], useCount: 8 },
    { phrase: "ចាំផ្សារព្រែកជ្រៃ", keywords: "ព្រែកជ្រៃ ផ្សារ", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំខណ្ឌដង្កោ", keywords: "ខណ្ឌដង្កោ ដង្កោ", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំស្តុបព្រៃសរ", keywords: "ព្រៃសរ ព្រៃស ស្តុប", routes: ["kp_pp"], useCount: 7 },
    { phrase: "ចាំបុរីពិភពថ្មីកំការដូង", keywords: "ពិភពថ្មី កំការដូង ចំការដូង បុរី", routes: ["kp_pp"], useCount: 8 },
    { phrase: "ចាំស្ពានដែកកំការដូង", keywords: "ស្ពានដែក កំការដូង ចំការដូង", routes: ["kp_pp"], useCount: 8 },
    { phrase: "ចាំច្រមុះជ្រូកស្ទឹងមានជ័យ", keywords: "ច្រមុះជ្រូក ស្ទឹងមានជ័យ ស្ទឹង ជ្រូក smc", routes: ["kp_pp"], useCount: 10 },
    { phrase: "ចាំវត្តស្ទឹងមានជ័យ", keywords: "វត្តស្ទឹងមានជ័យ ស្ទឹងមានជ័យ វត្ត", routes: ["kp_pp"], useCount: 8 },
    { phrase: "ចាំSokimex ក្បាលមាន់ចែ", keywords: "sokimex ក្បាលមាន់ចែ មាន់ចែ", routes: ["kp_pp"], useCount: 8 },

    // === Common Driver Notes (Notes) ===
    { phrase: "ខលទៅគាត់មុនផង", keywords: "ខល តេ មុន call", routes: ["notes"], useCount: 9 },
    { phrase: "សុំឲ្យតៃកុងខលទៅគាត់មុនផង", keywords: "សុំ អោយ ឲ្យ តៃកុង ខល តេ មុន", routes: ["notes"], useCount: 8 },
    { phrase: "ចាំតេឡាហួសស្ពានដែក", keywords: "តេឡា ហួស ស្ពានដែក tela", routes: ["notes"], useCount: 8 },
    { phrase: "ទម្លាក់តាមផ្លូវ", keywords: "ទម្លាក់ ផ្លូវ drop", routes: ["notes"], useCount: 6 },
    { phrase: "មកដល់ខលផង", keywords: "មកដល់ ខល តេ", routes: ["notes"], useCount: 6 },
    { phrase: "ខលរួច", keywords: "ខល រួច", routes: ["notes"], useCount: 5 }
  ];

  var KHMER_CHAR_RE = /[\u1780-\u17FF]/;
  var KHMER_DIACRITIC_OR_ZW_RE = /[\u200B-\u200D\uFEFF]/g;
  var PURE_DIGITS_RE = /^\+?\d[\d\s.-]*$/;

  var activeTextarea = null;
  var overlayEl = null;
  var headerActionsEl = null;
  var listEl = null;
  var addToggleBtn = null;
  var saveCurrentBtn = null;
  var addFormEl = null;
  var addPhraseInput = null;
  var addKeywordsInput = null;
  var isAddOpen = false;
  var isDismissedForFocus = false;
  var selectedIndex = 0;
  var visibleMatchCount = 0;
  var currentQueryState = null;
  var currentMatches = [];
  var hideTimerId = null;

  function normalizeKhmerSearch(text) {
    return String(text || "")
      .replace(KHMER_DIACRITIC_OR_ZW_RE, "")
      .replace(/ឲ្យ/g, "អោយ")
      .replace(/ឬ/g, "រឺ")
      .replace(/ឫ/g, "រឺ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function buildDefaultIndexMap() {
    var map = {};
    for (var i = 0; i < DEFAULT_PHRASES.length; i++) {
      var d = DEFAULT_PHRASES[i];
      map[normalizeKhmerSearch(d.phrase)] = d;
    }
    return map;
  }

  function loadPhrases() {
    var list = [];
    var seen = {};
    var defMap = buildDefaultIndexMap();

    function pushEntry(phrase, keywords, useCount, isCustom, routes) {
      var cleanPhrase = String(phrase || "")
        .replace(KHMER_DIACRITIC_OR_ZW_RE, "")
        .trim();
      if (!cleanPhrase) return;
      var key = normalizeKhmerSearch(cleanPhrase);
      if (seen[key]) return;
      seen[key] = true;

      var defEntry = defMap[key];
      var mergedKeywords = String(keywords || "").trim();
      if (defEntry && defEntry.keywords) {
        if (!mergedKeywords) {
          mergedKeywords = defEntry.keywords;
        } else if (
          normalizeKhmerSearch(mergedKeywords).indexOf(normalizeKhmerSearch(defEntry.keywords)) === -1
        ) {
          mergedKeywords = (mergedKeywords + " " + defEntry.keywords).trim();
        }
      }

      var resolvedRoutes =
        Array.isArray(routes) && routes.length > 0
          ? routes
          : defEntry && Array.isArray(defEntry.routes)
            ? defEntry.routes
            : ["custom"];

      list.push({
        phrase: cleanPhrase,
        keywords: mergedKeywords,
        useCount: typeof useCount === "number" && Number.isFinite(useCount) ? useCount : 0,
        isCustom: defEntry ? false : Boolean(isCustom),
        routes: resolvedRoutes
      });
    }

    try {
      var raw = window.localStorage.getItem(PHRASES_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (var i = 0; i < parsed.length; i++) {
            var item = parsed[i];
            if (typeof item === "string") {
              pushEntry(item, "", 5, true, ["custom"]);
            } else if (item && item.phrase) {
              pushEntry(
                item.phrase,
                item.keywords || "",
                item.useCount || 0,
                item.isCustom !== false,
                item.routes
              );
            }
          }
        }
      }
    } catch {
      // ignore storage errors
    }

    // Merge user's saved Driver Print presets so custom spots show up in both places
    try {
      var rawPresets = window.localStorage.getItem(PRINT_PRESETS_KEY);
      if (rawPresets) {
        var presets = JSON.parse(rawPresets);
        if (Array.isArray(presets)) {
          for (var p = 0; p < presets.length; p++) {
            pushEntry(presets[p], "", 6, true, ["custom"]);
          }
        }
      }
    } catch {
      // ignore
    }

    for (var d = 0; d < DEFAULT_PHRASES.length; d++) {
      var def = DEFAULT_PHRASES[d];
      pushEntry(def.phrase, def.keywords, def.useCount, false, def.routes);
    }

    return list;
  }

  function savePhrases(list) {
    try {
      window.localStorage.setItem(PHRASES_KEY, JSON.stringify(list));
    } catch {
      // ignore
    }
  }

  function addOrUpdatePhrase(phrase, keywords, incrementUse) {
    var cleanPhrase = String(phrase || "")
      .replace(KHMER_DIACRITIC_OR_ZW_RE, "")
      .trim();
    if (!cleanPhrase) return;
    var targetKey = normalizeKhmerSearch(cleanPhrase);
    var cleanKw = String(keywords || "").trim();

    var list = loadPhrases();
    var found = false;
    for (var i = 0; i < list.length; i++) {
      if (normalizeKhmerSearch(list[i].phrase) === targetKey) {
        if (cleanKw) {
          var existingKw = list[i].keywords ? list[i].keywords + " " : "";
          if (normalizeKhmerSearch(existingKw).indexOf(normalizeKhmerSearch(cleanKw)) === -1) {
            list[i].keywords = (existingKw + cleanKw).trim();
          }
        }
        if (incrementUse) {
          list[i].useCount = (list[i].useCount || 0) + 1;
        }
        found = true;
        break;
      }
    }
    if (!found) {
      list.unshift({
        phrase: cleanPhrase,
        keywords: cleanKw,
        useCount: incrementUse ? 12 : 11,
        isCustom: true,
        routes: ["custom"]
      });
    }
    savePhrases(list);
  }

  function removePhrase(phrase) {
    var targetKey = normalizeKhmerSearch(phrase);
    var list = loadPhrases().filter(function (item) {
      return normalizeKhmerSearch(item.phrase) !== targetKey;
    });
    savePhrases(list);
  }

  function isDescriptionTextarea(el) {
    if (!el || el.tagName !== "TEXTAREA") return false;
    if (el.disabled || el.readOnly) return false;
    if (el.closest("#ks-dp-overlay") || el.closest("#ks-desc-overlay")) return false;

    var nameAttr = (el.getAttribute("name") || "").toLowerCase();
    var idAttr = (el.id || "").toLowerCase();
    var placeholder = (el.getAttribute("placeholder") || "").toLowerCase();

    if (nameAttr.indexOf("description") !== -1 || idAttr.indexOf("description") !== -1) {
      return true;
    }
    if (
      placeholder.indexOf("booker name") !== -1 ||
      placeholder.indexOf("caller name") !== -1 ||
      placeholder.indexOf("description") !== -1
    ) {
      return true;
    }

    if (el.labels && el.labels.length > 0) {
      for (var i = 0; i < el.labels.length; i++) {
        if (/description/i.test(el.labels[i].textContent || "")) return true;
      }
    }

    var container = el.parentElement;
    for (var depth = 0; depth < 3 && container; depth++) {
      var labelEl = container.querySelector("label");
      if (labelEl && /^\s*description\b/i.test(labelEl.textContent || "")) {
        return true;
      }
      container = container.parentElement;
    }

    return false;
  }

  function extractQueryAtCaret(textarea) {
    var value = textarea.value || "";
    var caret = typeof textarea.selectionStart === "number" ? textarea.selectionStart : value.length;
    var end = typeof textarea.selectionEnd === "number" ? textarea.selectionEnd : caret;
    var beforeCaret = value.slice(0, caret);
    var lastNl = beforeCaret.lastIndexOf("\n");
    var lineBefore = beforeCaret.slice(lastNl + 1);

    if (!lineBefore || /\s$/.test(lineBefore)) {
      return {
        rawQuery: "",
        normQuery: "",
        replaceStart: caret,
        replaceEnd: end,
        hasKhmer: false
      };
    }

    // 1. Check trailing Khmer run (allow spaces between Khmer words only when followed by Khmer)
    var khmerRunMatch = lineBefore.match(
      /([\u1780-\u17FF][\u1780-\u17FF\u200B-\u200D ]*[\u1780-\u17FF]|[\u1780-\u17FF])$/
    );
    if (khmerRunMatch && khmerRunMatch[1]) {
      var qKhmer = khmerRunMatch[1];
      return {
        rawQuery: qKhmer,
        normQuery: normalizeKhmerSearch(qKhmer),
        replaceStart: caret - qKhmer.length,
        replaceEnd: end,
        hasKhmer: true
      };
    }

    // 2. Otherwise check last word token (supports mixed Khmer+digits or keywords like 7ng, 115, 41, sokimex, kpt)
    var tokenMatch = lineBefore.match(/([^\s()[\]{},;:/\\\-+|]+)$/);
    if (tokenMatch && tokenMatch[1]) {
      var qToken = tokenMatch[1];
      return {
        rawQuery: qToken,
        normQuery: normalizeKhmerSearch(qToken),
        replaceStart: caret - qToken.length,
        replaceEnd: end,
        hasKhmer: KHMER_CHAR_RE.test(qToken)
      };
    }

    return {
      rawQuery: "",
      normQuery: "",
      replaceStart: caret,
      replaceEnd: end,
      hasKhmer: false
    };
  }

  function scorePhrases(pool, nq) {
    var tokens = nq.split(" ").filter(Boolean);
    var scored = [];

    for (var i = 0; i < pool.length; i++) {
      var item = pool[i];
      var np = normalizeKhmerSearch(item.phrase);
      var npNoSpace = np.replace(/\s+/g, "");
      var npNoPrefix = np.replace(/^ចាំ\s*/, "");
      var nk = normalizeKhmerSearch(item.keywords);
      var kwList = nk ? nk.split(" ").filter(Boolean) : [];
      var score = 0;

      if (np === nq || npNoPrefix === nq) {
        score += 300;
      } else if (kwList.indexOf(nq) !== -1) {
        score += 240;
      } else if (np.indexOf(nq) === 0 || npNoPrefix.indexOf(nq) === 0) {
        score += 180;
      } else if (np.indexOf(nq) !== -1 || npNoSpace.indexOf(nq.replace(/\s+/g, "")) !== -1) {
        score += 120;
      } else if (nk.indexOf(nq) !== -1) {
        score += 95;
      } else if (tokens.length > 1) {
        var combined = np + " " + nk;
        var allTokensMatch = true;
        for (var t = 0; t < tokens.length; t++) {
          if (combined.indexOf(tokens[t]) === -1) {
            allTokensMatch = false;
            break;
          }
        }
        if (allTokensMatch) {
          score += 75;
        }
      }

      if (score > 0) {
        score += Math.min((item.useCount || 0) * 2, 30);
        scored.push({
          item: item,
          matchedQuery: true,
          score: score
        });
      }
    }

    scored.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.item.phrase.length - b.item.phrase.length;
    });

    return scored;
  }

  function findMatchingPhrases(queryInfo) {
    var all = loadPhrases();
    var nq = queryInfo.normQuery;

    if (!nq) {
      return all
        .slice()
        .sort(function (a, b) {
          return (b.useCount || 0) - (a.useCount || 0);
        })
        .slice(0, MAX_SUGGESTIONS_IDLE)
        .map(function (item) {
          return {
            item: item,
            matchedQuery: false,
            score: item.useCount || 0
          };
        });
    }

    var scored = scorePhrases(all, nq);

    if (scored.length > 0) {
      return scored.slice(0, MAX_SUGGESTIONS_SEARCH);
    }

    // If user typed a phone number or random name with 0 keyword hits, fall back to top familiar phrases
    // without marking them as a query replacement so inserting won't overwrite their phone/name.
    if (!queryInfo.hasKhmer && PURE_DIGITS_RE.test(queryInfo.rawQuery)) {
      return all
        .slice()
        .sort(function (a, b) {
          return (b.useCount || 0) - (a.useCount || 0);
        })
        .slice(0, 8)
        .map(function (item) {
          return {
            item: item,
            matchedQuery: false,
            score: item.useCount || 0
          };
        });
    }

    return [];
  }

  function setNativeTextareaValue(textarea, nextValue, nextCaretPos) {
    var setter = null;
    try {
      var desc = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value");
      setter = desc && desc.set ? desc.set : null;
    } catch {
      setter = null;
    }

    if (setter) {
      setter.call(textarea, nextValue);
    } else {
      textarea.value = nextValue;
    }

    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    textarea.dispatchEvent(new Event("change", { bubbles: true }));

    try {
      textarea.focus();
      textarea.setSelectionRange(nextCaretPos, nextCaretPos);
    } catch {
      // ignore selection errors
    }
  }

  function insertPinnedTagIntoTextarea(textarea, tagText) {
    if (!textarea) return;
    var value = textarea.value || "";
    var insertStart =
      typeof textarea.selectionStart === "number"
        ? textarea.selectionStart
        : value.length;
    var insertEnd =
      typeof textarea.selectionEnd === "number"
        ? textarea.selectionEnd
        : insertStart;

    var beforeChar = insertStart > 0 ? value.charAt(insertStart - 1) : "";
    var prefix = beforeChar && !/[\s(\n]/.test(beforeChar) ? " " : "";
    var afterText = value.slice(insertEnd);
    var endsWithSpace = /\s$/.test(tagText);
    var suffix = !endsWithSpace && afterText && !/^[\s)\n]/.test(afterText) ? " " : "";

    var inserted = prefix + tagText + suffix;
    var nextValue = value.slice(0, insertStart) + inserted + afterText;
    var nextCaret = insertStart + inserted.length;

    setNativeTextareaValue(textarea, nextValue, nextCaret);
  }

  function applySuggestionToTextarea(textarea, entry, queryInfo) {
    if (!textarea) return;
    var value = textarea.value || "";
    var activeQuery = queryInfo || extractQueryAtCaret(textarea);
    var phrase = entry.item.phrase;

    var insertStart;
    var insertEnd;
    var prefix = "";

    if (entry.matchedQuery && activeQuery.rawQuery) {
      insertStart = activeQuery.replaceStart;
      insertEnd = activeQuery.replaceEnd;
      var charBefore = insertStart > 0 ? value.charAt(insertStart - 1) : "";
      if (charBefore && !/[\s(\n]/.test(charBefore) && !KHMER_CHAR_RE.test(charBefore)) {
        prefix = " ";
      }
    } else {
      insertStart =
        typeof textarea.selectionStart === "number"
          ? textarea.selectionStart
          : value.length;
      insertEnd =
        typeof textarea.selectionEnd === "number"
          ? textarea.selectionEnd
          : insertStart;
      var beforeChar = insertStart > 0 ? value.charAt(insertStart - 1) : "";
      if (beforeChar && !/[\s(\n]/.test(beforeChar)) {
        prefix = " ";
      }
    }

    var afterText = value.slice(insertEnd);
    var suffix = afterText && !/^[\s)\n]/.test(afterText) ? " " : "";
    var inserted = prefix + phrase + suffix;
    var nextValue = value.slice(0, insertStart) + inserted + afterText;
    var nextCaret = insertStart + inserted.length;

    addOrUpdatePhrase(phrase, "", true);
    setNativeTextareaValue(textarea, nextValue, nextCaret);
  }

  function insertFixedTag(tagText) {
    if (!activeTextarea) return;
    insertPinnedTagIntoTextarea(activeTextarea, tagText);
    isDismissedForFocus = false;
    updateOverlayContent();
    positionOverlay();
  }

  function applySuggestion(entry) {
    if (!activeTextarea) return;
    applySuggestionToTextarea(activeTextarea, entry, currentQueryState);
    isDismissedForFocus = false;
    selectedIndex = 0;
    updateOverlayContent();
    positionOverlay();
  }

  function ensureOverlayElements() {
    if (overlayEl) return overlayEl;

    overlayEl = document.createElement("div");
    overlayEl.id = "ks-desc-overlay";
    overlayEl.setAttribute("role", "listbox");
    overlayEl.style.display = "none";

    headerActionsEl = document.createElement("div");
    headerActionsEl.className = "ks-desc-header-actions";

    saveCurrentBtn = document.createElement("button");
    saveCurrentBtn.type = "button";
    saveCurrentBtn.className = "ks-desc-btn";
    saveCurrentBtn.textContent = "+ Save Box";
    saveCurrentBtn.title = "Save the current Khmer text in Description as a familiar phrase";
    saveCurrentBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      if (!activeTextarea) return;
      var currentVal = (activeTextarea.value || "").trim();
      if (!currentVal) return;
      isAddOpen = true;
      addFormEl.style.display = "flex";
      addPhraseInput.value = currentVal;
      addKeywordsInput.value = "";
      addKeywordsInput.focus();
      positionOverlay();
    });

    addToggleBtn = document.createElement("button");
    addToggleBtn.type = "button";
    addToggleBtn.className = "ks-desc-btn";
    addToggleBtn.textContent = "+ Add Word";
    addToggleBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      isAddOpen = !isAddOpen;
      addFormEl.style.display = isAddOpen ? "flex" : "none";
      if (isAddOpen) {
        if (currentQueryState && currentQueryState.hasKhmer && !addPhraseInput.value) {
          addPhraseInput.value = currentQueryState.rawQuery;
        }
        addPhraseInput.focus();
      } else if (activeTextarea) {
        activeTextarea.focus();
      }
      positionOverlay();
    });

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "ks-desc-close";
    closeBtn.textContent = "×";
    closeBtn.title = "Hide overlay (Esc)";
    closeBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      isDismissedForFocus = true;
      hideOverlay();
    });

    headerActionsEl.appendChild(saveCurrentBtn);
    headerActionsEl.appendChild(addToggleBtn);
    headerActionsEl.appendChild(closeBtn);

    addFormEl = document.createElement("div");
    addFormEl.className = "ks-desc-add-form";
    addFormEl.style.display = "none";

    addPhraseInput = document.createElement("input");
    addPhraseInput.type = "text";
    addPhraseInput.className = "ks-desc-input";
    addPhraseInput.placeholder = "Full Khmer phrase (e.g. ចាំច្រមុះជ្រូកស្ទឹងមានជ័យ)";

    addKeywordsInput = document.createElement("input");
    addKeywordsInput.type = "text";
    addKeywordsInput.className = "ks-desc-input ks-desc-input-kw";
    addKeywordsInput.placeholder = "Keywords (optional, e.g. ជ្រូក ស្ទឹង)";

    var savePhraseBtn = document.createElement("button");
    savePhraseBtn.type = "button";
    savePhraseBtn.className = "ks-desc-btn ks-desc-btn-primary";
    savePhraseBtn.textContent = "Save";
    savePhraseBtn.addEventListener("click", function () {
      var phraseVal = addPhraseInput.value.trim();
      if (!phraseVal) return;
      addOrUpdatePhrase(phraseVal, addKeywordsInput.value.trim(), true);
      addPhraseInput.value = "";
      addKeywordsInput.value = "";
      isAddOpen = false;
      addFormEl.style.display = "none";
      updateOverlayContent();
      positionOverlay();
      if (activeTextarea) activeTextarea.focus();
    });

    addFormEl.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        savePhraseBtn.click();
      } else if (e.key === "Escape") {
        e.preventDefault();
        isAddOpen = false;
        addFormEl.style.display = "none";
        positionOverlay();
        if (activeTextarea) activeTextarea.focus();
      }
    });

    addFormEl.appendChild(addPhraseInput);
    addFormEl.appendChild(addKeywordsInput);
    addFormEl.appendChild(savePhraseBtn);

    listEl = document.createElement("div");
    listEl.className = "ks-desc-chips";

    var pinnedRow = createPinnedRowElement(function (tag) {
      insertFixedTag(tag.insertText);
    });

    var row2 = document.createElement("div");
    row2.className = "ks-desc-row2";
    row2.appendChild(listEl);
    row2.appendChild(headerActionsEl);

    overlayEl.appendChild(pinnedRow);
    overlayEl.appendChild(row2);
    overlayEl.appendChild(addFormEl);

    document.body.appendChild(overlayEl);
    return overlayEl;
  }

  function createPinnedRowElement(onTagSelect) {
    var pinnedRow = document.createElement("div");
    pinnedRow.className = "ks-desc-pinned-row";
    for (var p = 0; p < PINNED_QUICK_TAGS.length; p++) {
      (function (tag) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ks-desc-pinned-chip";
        btn.textContent = tag.label;
        btn.addEventListener("mousedown", function (e) {
          e.preventDefault();
          onTagSelect(tag);
        });
        pinnedRow.appendChild(btn);
      })(PINNED_QUICK_TAGS[p]);
    }
    return pinnedRow;
  }

  function trimChipsToMaxRows(container, maxRows) {
    if (!container) return 0;
    var chips = container.querySelectorAll(".ks-desc-chip");
    if (chips.length === 0) return 0;

    for (var r = 0; r < chips.length; r++) {
      chips[r].style.display = "";
    }

    var rowTops = [chips[0].offsetTop];
    var visible = 0;

    for (var i = 0; i < chips.length; i++) {
      var top = chips[i].offsetTop;
      var lastRowTop = rowTops[rowTops.length - 1];
      if (top - lastRowTop > 8) {
        rowTops.push(top);
      }
      if (rowTops.length > maxRows) {
        chips[i].style.display = "none";
      } else {
        visible += 1;
      }
    }

    return visible;
  }

  function trimChipsToSingleRow() {
    if (!listEl) return;
    visibleMatchCount = trimChipsToMaxRows(listEl, 1);
    if (selectedIndex >= visibleMatchCount) {
      selectedIndex = 0;
    }
  }

  function renderSuggestionChipsInto(container, matches, queryState, activeIndex, onSelect, onDelete) {
    if (!container) return;
    container.innerHTML = "";

    if (matches.length === 0) {
      var emptyMsg = document.createElement("div");
      emptyMsg.className = "ks-desc-empty";
      emptyMsg.textContent =
        queryState && queryState.rawQuery
          ? 'No saved phrase matches "' + queryState.rawQuery + '". Click "+ Add Word" to save it.'
          : "No saved waiting words yet.";
      container.appendChild(emptyMsg);
      return;
    }

    for (var i = 0; i < matches.length; i++) {
      (function (entry, idx) {
        var chip = document.createElement("div");
        chip.className =
          "ks-desc-chip" +
          (entry.matchedQuery && idx === activeIndex ? " ks-desc-chip-active" : "");

        var insertBtn = document.createElement("button");
        insertBtn.type = "button";
        insertBtn.className = "ks-desc-chip-btn";
        insertBtn.textContent = entry.item.phrase;
        if (entry.item.keywords) {
          insertBtn.title = "Keywords: " + entry.item.keywords;
        }
        insertBtn.addEventListener("mousedown", function (e) {
          e.preventDefault();
          onSelect(entry);
        });

        chip.appendChild(insertBtn);

        if (entry.item.isCustom) {
          var delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "ks-desc-chip-del";
          delBtn.textContent = "×";
          delBtn.title = "Remove saved phrase";
          delBtn.addEventListener("mousedown", function (e) {
            e.preventDefault();
            e.stopPropagation();
            onDelete(entry);
          });
          chip.appendChild(delBtn);
        }

        container.appendChild(chip);
      })(matches[i], i);
    }
  }

  function renderChips() {
    if (!listEl) return;
    if (currentMatches.length === 0) {
      visibleMatchCount = 0;
    } else if (selectedIndex >= currentMatches.length) {
      selectedIndex = 0;
    }

    renderSuggestionChipsInto(
      listEl,
      currentMatches,
      currentQueryState,
      selectedIndex,
      function (entry) {
        applySuggestion(entry);
      },
      function (entry) {
        removePhrase(entry.item.phrase);
        updateOverlayContent();
        positionOverlay();
      }
    );
  }

  function updateOverlayContent() {
    if (!activeTextarea || !document.body.contains(activeTextarea)) {
      hideOverlay();
      return;
    }
    ensureOverlayElements();

    currentQueryState = extractQueryAtCaret(activeTextarea);
    currentMatches = findMatchingPhrases(currentQueryState);

    var hasBoxText = (activeTextarea.value || "").trim().length > 0;
    saveCurrentBtn.disabled = !hasBoxText;

    renderChips();
  }

  function positionOverlay() {
    if (!overlayEl || !activeTextarea || isDismissedForFocus) return;
    if (!document.body.contains(activeTextarea)) {
      hideOverlay();
      return;
    }

    var rect = activeTextarea.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      hideOverlay();
      return;
    }

    overlayEl.style.display = "flex";
    var width = Math.min(Math.max(rect.width, 400), window.innerWidth - 16);
    var left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));

    overlayEl.style.width = width + "px";
    overlayEl.style.left = left + "px";

    trimChipsToSingleRow();

    var overlayHeight = overlayEl.offsetHeight || 96;
    var spaceBelow = window.innerHeight - rect.bottom - 8;
    var spaceAbove = rect.top - 8;
    if (spaceBelow >= Math.min(overlayHeight, 120) || spaceBelow >= spaceAbove) {
      overlayEl.style.bottom = "auto";
      overlayEl.style.top = Math.max(8, rect.bottom + 6) + "px";
      overlayEl.style.maxHeight = Math.max(120, Math.min(spaceBelow, 320)) + "px";
    } else {
      overlayEl.style.top = "auto";
      overlayEl.style.bottom = Math.max(8, window.innerHeight - rect.top + 6) + "px";
      overlayEl.style.maxHeight = Math.max(120, Math.min(spaceAbove, 320)) + "px";
    }
  }

  function hideOverlay() {
    if (overlayEl) {
      overlayEl.style.display = "none";
    }
    isAddOpen = false;
    if (addFormEl) addFormEl.style.display = "none";
  }

  function showForTextarea(textarea) {
    if (hideTimerId) {
      window.clearTimeout(hideTimerId);
      hideTimerId = null;
    }
    if (activeTextarea !== textarea) {
      isDismissedForFocus = false;
      selectedIndex = 0;
    }
    activeTextarea = textarea;
    if (isDismissedForFocus) return;
    updateOverlayContent();
    positionOverlay();
  }

  document.addEventListener(
    "focusin",
    function (e) {
      var target = e.target;
      if (overlayEl && overlayEl.contains(target)) {
        if (hideTimerId) {
          window.clearTimeout(hideTimerId);
          hideTimerId = null;
        }
        return;
      }
      if (isDescriptionTextarea(target)) {
        showForTextarea(target);
      } else {
        hideOverlay();
        activeTextarea = null;
      }
    },
    true
  );

  document.addEventListener(
    "focusout",
    function () {
      if (hideTimerId) window.clearTimeout(hideTimerId);
      hideTimerId = window.setTimeout(function () {
        var active = document.activeElement;
        if (overlayEl && active && overlayEl.contains(active)) return;
        if (activeTextarea && active === activeTextarea) return;
        hideOverlay();
      }, 120);
    },
    true
  );

  document.addEventListener(
    "input",
    function (e) {
      if (!activeTextarea || e.target !== activeTextarea) return;
      isDismissedForFocus = false;
      selectedIndex = 0;
      updateOverlayContent();
      positionOverlay();
    },
    true
  );

  document.addEventListener(
    "click",
    function (e) {
      if (!activeTextarea || e.target !== activeTextarea) return;
      updateOverlayContent();
      positionOverlay();
    },
    true
  );

  document.addEventListener(
    "keyup",
    function (e) {
      if (!activeTextarea || e.target !== activeTextarea) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") {
        updateOverlayContent();
      }
    },
    true
  );

  document.addEventListener(
    "keydown",
    function (e) {
      if (!activeTextarea || e.target !== activeTextarea) return;
      if (!overlayEl || overlayEl.style.display === "none") return;

      if (e.key === "Escape") {
        e.preventDefault();
        isDismissedForFocus = true;
        hideOverlay();
        return;
      }

      var hasDirectMatch =
        currentQueryState &&
        Boolean(currentQueryState.rawQuery) &&
        currentMatches.some(function (m) {
          return m.matchedQuery;
        });

      if (e.key === "Tab" && !e.shiftKey && hasDirectMatch && currentMatches[selectedIndex]) {
        e.preventDefault();
        e.stopPropagation();
        applySuggestion(currentMatches[selectedIndex]);
        return;
      }

      if (
        (e.altKey || activeTextarea.value.indexOf("\n") === -1) &&
        (e.key === "ArrowDown" || e.key === "ArrowUp") &&
        hasDirectMatch &&
        visibleMatchCount > 0
      ) {
        e.preventDefault();
        var cycleCount = Math.min(visibleMatchCount, currentMatches.length);
        if (e.key === "ArrowDown") {
          selectedIndex = (selectedIndex + 1) % cycleCount;
        } else {
          selectedIndex = (selectedIndex - 1 + cycleCount) % cycleCount;
        }
        renderChips();
        trimChipsToSingleRow();
      }
    },
    true
  );

  window.addEventListener(
    "scroll",
    function () {
      if (activeTextarea && overlayEl && overlayEl.style.display !== "none") {
        positionOverlay();
      }
    },
    true
  );

  window.addEventListener("resize", function () {
    if (activeTextarea && overlayEl && overlayEl.style.display !== "none") {
      positionOverlay();
    }
  });

  function mountInlinePanel(textarea, options) {
    var opts = options || {};
    var maxRows = typeof opts.maxRows === "number" && opts.maxRows > 0 ? opts.maxRows : 2;
    var onValueChange = typeof opts.onValueChange === "function" ? opts.onValueChange : function () {};

    var panelMatches = [];
    var panelQueryState = extractQueryAtCaret(textarea);
    var panelSelectedIndex = 0;
    var panelVisibleCount = 0;
    var panelAddOpen = false;

    var panelEl = document.createElement("div");
    panelEl.className = "ks-dp-suggest-panel";
    panelEl.setAttribute("role", "listbox");

    var panelPinnedRow = createPinnedRowElement(function (tag) {
      insertPinnedTagIntoTextarea(textarea, tag.insertText);
      onValueChange();
      refresh();
    });

    var panelListEl = document.createElement("div");
    panelListEl.className = "ks-desc-chips";

    var panelHeaderActions = document.createElement("div");
    panelHeaderActions.className = "ks-desc-header-actions";

    var panelSaveBoxBtn = document.createElement("button");
    panelSaveBoxBtn.type = "button";
    panelSaveBoxBtn.className = "ks-desc-btn";
    panelSaveBoxBtn.textContent = "+ Save Box";
    panelSaveBoxBtn.title = "Save the current Khmer wait location text as a familiar phrase";

    var panelAddToggleBtn = document.createElement("button");
    panelAddToggleBtn.type = "button";
    panelAddToggleBtn.className = "ks-desc-btn";
    panelAddToggleBtn.textContent = "+ Add Word";

    panelHeaderActions.appendChild(panelSaveBoxBtn);
    panelHeaderActions.appendChild(panelAddToggleBtn);

    var panelAddFormEl = document.createElement("div");
    panelAddFormEl.className = "ks-desc-add-form";
    panelAddFormEl.style.display = "none";

    var panelPhraseInput = document.createElement("input");
    panelPhraseInput.type = "text";
    panelPhraseInput.className = "ks-desc-input";
    panelPhraseInput.placeholder = "Full Khmer phrase (e.g. ចាំច្រមុះជ្រូកស្ទឹងមានជ័យ)";

    var panelKeywordsInput = document.createElement("input");
    panelKeywordsInput.type = "text";
    panelKeywordsInput.className = "ks-desc-input ks-desc-input-kw";
    panelKeywordsInput.placeholder = "Keywords (optional, e.g. ជ្រូក ស្ទឹង)";

    var panelSavePhraseBtn = document.createElement("button");
    panelSavePhraseBtn.type = "button";
    panelSavePhraseBtn.className = "ks-desc-btn ks-desc-btn-primary";
    panelSavePhraseBtn.textContent = "Save";

    panelAddFormEl.appendChild(panelPhraseInput);
    panelAddFormEl.appendChild(panelKeywordsInput);
    panelAddFormEl.appendChild(panelSavePhraseBtn);

    var panelRow2 = document.createElement("div");
    panelRow2.className = "ks-desc-row2";
    panelRow2.appendChild(panelListEl);
    panelRow2.appendChild(panelHeaderActions);

    panelEl.appendChild(panelPinnedRow);
    panelEl.appendChild(panelRow2);
    panelEl.appendChild(panelAddFormEl);

    function applyInlineSuggestion(entry) {
      applySuggestionToTextarea(textarea, entry, panelQueryState);
      panelSelectedIndex = 0;
      onValueChange();
      refresh();
    }

    function renderAndTrimPanelChips() {
      if (panelMatches.length === 0) {
        panelVisibleCount = 0;
      } else if (panelSelectedIndex >= panelMatches.length) {
        panelSelectedIndex = 0;
      }

      renderSuggestionChipsInto(
        panelListEl,
        panelMatches,
        panelQueryState,
        panelSelectedIndex,
        function (entry) {
          applyInlineSuggestion(entry);
        },
        function (entry) {
          removePhrase(entry.item.phrase);
          refresh();
        }
      );

      if (panelMatches.length > 0 && document.body.contains(panelEl) && panelEl.offsetWidth > 0) {
        panelVisibleCount = trimChipsToMaxRows(panelListEl, maxRows);
        if (panelVisibleCount > 0 && panelSelectedIndex >= panelVisibleCount) {
          panelSelectedIndex = 0;
        }
      } else {
        panelVisibleCount = panelMatches.length;
      }
    }

    function refresh() {
      panelQueryState = extractQueryAtCaret(textarea);
      panelMatches = findMatchingPhrases(panelQueryState);
      panelSaveBoxBtn.disabled = (textarea.value || "").trim().length === 0;
      renderAndTrimPanelChips();
    }

    panelSaveBoxBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      var currentVal = (textarea.value || "").trim();
      if (!currentVal) return;
      panelAddOpen = true;
      panelAddFormEl.style.display = "flex";
      panelPhraseInput.value = currentVal;
      panelKeywordsInput.value = "";
      panelKeywordsInput.focus();
    });

    panelAddToggleBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      panelAddOpen = !panelAddOpen;
      panelAddFormEl.style.display = panelAddOpen ? "flex" : "none";
      if (panelAddOpen) {
        if (panelQueryState && panelQueryState.hasKhmer && !panelPhraseInput.value) {
          panelPhraseInput.value = panelQueryState.rawQuery;
        }
        panelPhraseInput.focus();
      } else {
        textarea.focus();
      }
    });

    panelSavePhraseBtn.addEventListener("click", function () {
      var phraseVal = panelPhraseInput.value.trim();
      if (!phraseVal) return;
      addOrUpdatePhrase(phraseVal, panelKeywordsInput.value.trim(), true);
      panelPhraseInput.value = "";
      panelKeywordsInput.value = "";
      panelAddOpen = false;
      panelAddFormEl.style.display = "none";
      refresh();
      textarea.focus();
    });

    panelAddFormEl.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        panelSavePhraseBtn.click();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        panelAddOpen = false;
        panelAddFormEl.style.display = "none";
        textarea.focus();
      }
    });

    function onTextareaInput() {
      panelSelectedIndex = 0;
      refresh();
    }

    function onTextareaClick() {
      refresh();
    }

    function onTextareaKeyup(e) {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight" || e.key === "Home" || e.key === "End") {
        refresh();
      }
    }

    function onTextareaKeydown(e) {
      var hasDirectMatch =
        panelQueryState &&
        Boolean(panelQueryState.rawQuery) &&
        panelMatches.some(function (m) {
          return m.matchedQuery;
        });

      if (e.key === "Tab" && !e.shiftKey && hasDirectMatch && panelMatches[panelSelectedIndex]) {
        e.preventDefault();
        e.stopPropagation();
        applyInlineSuggestion(panelMatches[panelSelectedIndex]);
        return;
      }

      if (
        (e.altKey || textarea.value.indexOf("\n") === -1) &&
        (e.key === "ArrowDown" || e.key === "ArrowUp") &&
        hasDirectMatch &&
        panelVisibleCount > 0
      ) {
        e.preventDefault();
        var cycleCount = Math.min(panelVisibleCount, panelMatches.length);
        if (e.key === "ArrowDown") {
          panelSelectedIndex = (panelSelectedIndex + 1) % cycleCount;
        } else {
          panelSelectedIndex = (panelSelectedIndex - 1 + cycleCount) % cycleCount;
        }
        renderAndTrimPanelChips();
      }
    }

    function onWindowResize() {
      if (!document.body.contains(panelEl) || panelEl.offsetWidth === 0) return;
      panelVisibleCount = trimChipsToMaxRows(panelListEl, maxRows);
      if (panelVisibleCount > 0 && panelSelectedIndex >= panelVisibleCount) {
        panelSelectedIndex = 0;
        renderAndTrimPanelChips();
      }
    }

    textarea.addEventListener("input", onTextareaInput);
    textarea.addEventListener("click", onTextareaClick);
    textarea.addEventListener("keyup", onTextareaKeyup);
    textarea.addEventListener("keydown", onTextareaKeydown);
    window.addEventListener("resize", onWindowResize);

    function destroy() {
      textarea.removeEventListener("input", onTextareaInput);
      textarea.removeEventListener("click", onTextareaClick);
      textarea.removeEventListener("keyup", onTextareaKeyup);
      textarea.removeEventListener("keydown", onTextareaKeydown);
      window.removeEventListener("resize", onWindowResize);
    }

    refresh();

    return {
      element: panelEl,
      refresh: refresh,
      destroy: destroy
    };
  }

  window.__ksKhmerSuggest = {
    mountInlinePanel: mountInlinePanel
  };
})();
