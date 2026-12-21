(function () {
  "use strict";

  if (window.__ksDescOverlayInstalled) return;
  window.__ksDescOverlayInstalled = true;

  var PHRASES_KEY = "ks_desc_phrases_v1";
  var PRINT_PRESETS_KEY = "ks_driver_print_presets_v1";
  var PINNED_TAGS_KEY = "ks_desc_pinned_tags_v1";
  var DELETED_PHRASES_KEY = "ks_desc_deleted_phrases_v1";
  var MAX_SUGGESTIONS_IDLE = 14;
  var MAX_SUGGESTIONS_SEARCH = 25;
  var MAX_SUGGESTIONS_EDIT = 40;

  var DEFAULT_PINNED_QUICK_TAGS = [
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
  var pinnedRowEl = null;
  var headerActionsEl = null;
  var listEl = null;
  var addToggleBtn = null;
  var saveCurrentBtn = null;
  var editToggleBtn = null;
  var resetBtn = null;
  var overlayFormCtrl = null;
  var isOverlayEditMode = false;
  var isOverlayResetConfirm = false;
  var isDismissedForFocus = false;
  var selectedIndex = 0;
  var visibleMatchCount = 0;
  var currentQueryState = null;
  var currentMatches = [];
  var hideTimerId = null;
  var dataChangeListeners = [];

  function subscribeDataChange(fn) {
    if (typeof fn !== "function") return function () {};
    dataChangeListeners.push(fn);
    return function () {
      var idx = dataChangeListeners.indexOf(fn);
      if (idx !== -1) dataChangeListeners.splice(idx, 1);
    };
  }

  function notifyDataChanged() {
    var snapshot = dataChangeListeners.slice();
    for (var i = 0; i < snapshot.length; i++) {
      try {
        snapshot[i]();
      } catch {
        // ignore listener errors
      }
    }
  }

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

  function buildPinnedTag(rawText) {
    var label = String(rawText || "")
      .replace(KHMER_DIACRITIC_OR_ZW_RE, "")
      .trim();
    if (!label) return null;
    return {
      label: label,
      insertText: /:$/.test(label) ? label + " " : label
    };
  }

  function cloneDefaultPinnedTags() {
    var out = [];
    for (var i = 0; i < DEFAULT_PINNED_QUICK_TAGS.length; i++) {
      out.push({
        label: DEFAULT_PINNED_QUICK_TAGS[i].label,
        insertText: DEFAULT_PINNED_QUICK_TAGS[i].insertText
      });
    }
    return out;
  }

  function loadPinnedTags() {
    try {
      var raw = window.localStorage.getItem(PINNED_TAGS_KEY);
      if (raw !== null) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          var out = [];
          var seen = {};
          for (var i = 0; i < parsed.length; i++) {
            var item = parsed[i];
            var tag =
              typeof item === "string"
                ? buildPinnedTag(item)
                : item && typeof item.label === "string"
                  ? buildPinnedTag(item.label)
                  : null;
            if (!tag) continue;
            if (item && typeof item.insertText === "string" && item.insertText.trim()) {
              tag.insertText = item.insertText;
            }
            var key = normalizeKhmerSearch(tag.label);
            if (!key || seen[key]) continue;
            seen[key] = true;
            out.push(tag);
          }
          return out;
        }
      }
    } catch {
      // ignore storage errors
    }
    return cloneDefaultPinnedTags();
  }

  function savePinnedTags(tags) {
    try {
      window.localStorage.setItem(PINNED_TAGS_KEY, JSON.stringify(tags));
    } catch {
      // ignore
    }
    notifyDataChanged();
  }

  function addPinnedTag(rawText) {
    var tag = buildPinnedTag(rawText);
    if (!tag) return false;
    var key = normalizeKhmerSearch(tag.label);
    var tags = loadPinnedTags();
    var updated = false;
    for (var i = 0; i < tags.length; i++) {
      if (normalizeKhmerSearch(tags[i].label) === key) {
        tags[i] = tag;
        updated = true;
        break;
      }
    }
    if (!updated) {
      tags.push(tag);
    }
    savePinnedTags(tags);
    return true;
  }

  function updatePinnedTag(oldLabel, newRawText) {
    var nextTag = buildPinnedTag(newRawText);
    if (!nextTag) return false;
    var oldKey = normalizeKhmerSearch(oldLabel);
    var nextKey = normalizeKhmerSearch(nextTag.label);
    var tags = loadPinnedTags();
    var oldIdx = -1;
    for (var i = 0; i < tags.length; i++) {
      if (normalizeKhmerSearch(tags[i].label) === oldKey) {
        oldIdx = i;
        break;
      }
    }
    if (oldIdx === -1) {
      return addPinnedTag(newRawText);
    }
    if (nextKey !== oldKey) {
      var filtered = [];
      for (var j = 0; j < tags.length; j++) {
        if (j === oldIdx || normalizeKhmerSearch(tags[j].label) !== nextKey) {
          filtered.push(tags[j]);
        }
      }
      tags = filtered;
      oldIdx = -1;
      for (var k = 0; k < tags.length; k++) {
        if (normalizeKhmerSearch(tags[k].label) === oldKey) {
          oldIdx = k;
          break;
        }
      }
    }
    if (oldIdx !== -1) {
      tags[oldIdx] = nextTag;
    } else {
      tags.push(nextTag);
    }
    savePinnedTags(tags);
    return true;
  }

  function removePinnedTag(label) {
    var targetKey = normalizeKhmerSearch(label);
    var tags = loadPinnedTags().filter(function (tag) {
      return normalizeKhmerSearch(tag.label) !== targetKey;
    });
    savePinnedTags(tags);
  }

  function loadDeletedPhraseMap() {
    var map = {};
    try {
      var raw = window.localStorage.getItem(DELETED_PHRASES_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (var i = 0; i < parsed.length; i++) {
            var k = normalizeKhmerSearch(parsed[i]);
            if (k) map[k] = true;
          }
        }
      }
    } catch {
      // ignore
    }
    return map;
  }

  function saveDeletedPhraseMap(map) {
    var keys = Object.keys(map || {});
    try {
      if (keys.length === 0) {
        window.localStorage.removeItem(DELETED_PHRASES_KEY);
      } else {
        window.localStorage.setItem(DELETED_PHRASES_KEY, JSON.stringify(keys));
      }
    } catch {
      // ignore
    }
  }

  function removeFromPrintPresets(targetKey) {
    if (!targetKey) return;
    try {
      var rawPresets = window.localStorage.getItem(PRINT_PRESETS_KEY);
      if (!rawPresets) return;
      var presets = JSON.parse(rawPresets);
      if (!Array.isArray(presets)) return;
      var filtered = presets.filter(function (p) {
        return normalizeKhmerSearch(p) !== targetKey;
      });
      if (filtered.length !== presets.length) {
        window.localStorage.setItem(PRINT_PRESETS_KEY, JSON.stringify(filtered));
      }
    } catch {
      // ignore
    }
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
    var deletedMap = loadDeletedPhraseMap();

    function pushEntry(phrase, keywords, useCount, isCustom, routes, keywordsEdited) {
      var cleanPhrase = String(phrase || "")
        .replace(KHMER_DIACRITIC_OR_ZW_RE, "")
        .trim();
      if (!cleanPhrase) return;
      var key = normalizeKhmerSearch(cleanPhrase);
      if (deletedMap[key] || seen[key]) return;
      seen[key] = true;

      var defEntry = defMap[key];
      var mergedKeywords = String(keywords || "").trim();
      var hasEditedKw = keywordsEdited === true;
      if (!hasEditedKw && defEntry && defEntry.keywords) {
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
        routes: resolvedRoutes,
        keywordsEdited: hasEditedKw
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
              pushEntry(item, "", 5, true, ["custom"], false);
            } else if (item && item.phrase) {
              pushEntry(
                item.phrase,
                item.keywords || "",
                item.useCount || 0,
                item.isCustom !== false,
                item.routes,
                item.keywordsEdited === true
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
            pushEntry(presets[p], "", 6, true, ["custom"], false);
          }
        }
      }
    } catch {
      // ignore
    }

    for (var d = 0; d < DEFAULT_PHRASES.length; d++) {
      var def = DEFAULT_PHRASES[d];
      pushEntry(def.phrase, def.keywords, def.useCount, false, def.routes, false);
    }

    return list;
  }

  function savePhrases(list, silent) {
    try {
      window.localStorage.setItem(PHRASES_KEY, JSON.stringify(list));
    } catch {
      // ignore
    }
    if (!silent) {
      notifyDataChanged();
    }
  }

  function addOrUpdatePhrase(phrase, keywords, incrementUse, explicitKeywordsEdit) {
    var cleanPhrase = String(phrase || "")
      .replace(KHMER_DIACRITIC_OR_ZW_RE, "")
      .trim();
    if (!cleanPhrase) return;
    var targetKey = normalizeKhmerSearch(cleanPhrase);
    var cleanKw = String(keywords || "").trim();

    var deletedMap = loadDeletedPhraseMap();
    if (deletedMap[targetKey]) {
      delete deletedMap[targetKey];
      saveDeletedPhraseMap(deletedMap);
    }

    var list = loadPhrases();
    var found = false;
    for (var i = 0; i < list.length; i++) {
      if (normalizeKhmerSearch(list[i].phrase) === targetKey) {
        if (explicitKeywordsEdit) {
          list[i].keywords = cleanKw;
          list[i].keywordsEdited = true;
        } else if (cleanKw) {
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
        routes: ["custom"],
        keywordsEdited: Boolean(explicitKeywordsEdit)
      });
    }
    savePhrases(list);
  }

  function updatePhrase(oldPhrase, newPhrase, newKeywords) {
    var cleanPhrase = String(newPhrase || "")
      .replace(KHMER_DIACRITIC_OR_ZW_RE, "")
      .trim();
    if (!cleanPhrase) return false;
    var cleanKw = String(newKeywords || "").trim();
    var oldKey = normalizeKhmerSearch(oldPhrase);
    var newKey = normalizeKhmerSearch(cleanPhrase);
    var defMap = buildDefaultIndexMap();

    var deletedMap = loadDeletedPhraseMap();
    if (deletedMap[newKey]) {
      delete deletedMap[newKey];
    }

    var list = loadPhrases();
    var oldIdx = -1;
    for (var i = 0; i < list.length; i++) {
      if (normalizeKhmerSearch(list[i].phrase) === oldKey) {
        oldIdx = i;
        break;
      }
    }

    var preservedUseCount = oldIdx !== -1 && typeof list[oldIdx].useCount === "number" ? list[oldIdx].useCount : 11;
    var preservedRoutes =
      oldIdx !== -1 && Array.isArray(list[oldIdx].routes) && list[oldIdx].routes.length > 0
        ? list[oldIdx].routes
        : ["custom"];

    if (oldKey === newKey && oldIdx !== -1) {
      list[oldIdx].phrase = cleanPhrase;
      list[oldIdx].keywords = cleanKw;
      list[oldIdx].keywordsEdited = true;
      saveDeletedPhraseMap(deletedMap);
      savePhrases(list);
      return true;
    }

    var nextList = [];
    for (var j = 0; j < list.length; j++) {
      var itemKey = normalizeKhmerSearch(list[j].phrase);
      if (itemKey === oldKey) continue;
      if (itemKey === newKey) {
        if (typeof list[j].useCount === "number" && list[j].useCount > preservedUseCount) {
          preservedUseCount = list[j].useCount;
        }
        continue;
      }
      nextList.push(list[j]);
    }

    var updatedEntry = {
      phrase: cleanPhrase,
      keywords: cleanKw,
      useCount: preservedUseCount,
      isCustom: defMap[newKey] ? false : true,
      routes: defMap[newKey] && Array.isArray(defMap[newKey].routes) ? defMap[newKey].routes : preservedRoutes,
      keywordsEdited: true
    };

    var insertIdx = oldIdx >= 0 ? Math.min(oldIdx, nextList.length) : 0;
    nextList.splice(insertIdx, 0, updatedEntry);

    removeFromPrintPresets(oldKey);
    if (defMap[oldKey]) {
      deletedMap[oldKey] = true;
    }
    saveDeletedPhraseMap(deletedMap);
    savePhrases(nextList);
    return true;
  }

  function removePhrase(phrase) {
    var targetKey = normalizeKhmerSearch(phrase);
    var defMap = buildDefaultIndexMap();
    var list = loadPhrases().filter(function (item) {
      return normalizeKhmerSearch(item.phrase) !== targetKey;
    });
    removeFromPrintPresets(targetKey);
    if (defMap[targetKey]) {
      var deletedMap = loadDeletedPhraseMap();
      deletedMap[targetKey] = true;
      saveDeletedPhraseMap(deletedMap);
    }
    savePhrases(list);
  }

  function resetAllDefaults() {
    var defMap = buildDefaultIndexMap();
    try {
      window.localStorage.removeItem(PINNED_TAGS_KEY);
      window.localStorage.removeItem(DELETED_PHRASES_KEY);
      var raw = window.localStorage.getItem(PHRASES_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (var i = 0; i < parsed.length; i++) {
            var item = parsed[i];
            if (item && typeof item === "object" && item.phrase) {
              var key = normalizeKhmerSearch(item.phrase);
              var defEntry = defMap[key];
              if (defEntry) {
                item.keywords = defEntry.keywords || "";
                item.keywordsEdited = false;
                item.isCustom = false;
                item.routes = defEntry.routes;
              }
            }
          }
          window.localStorage.setItem(PHRASES_KEY, JSON.stringify(parsed));
        }
      }
    } catch {
      // ignore
    }
    notifyDataChanged();
  }

  function isDescriptionTextarea(el) {
    if (!el || el.tagName !== "TEXTAREA") return false;
    if (el.disabled || el.readOnly) return false;
    if (el.getAttribute("data-ks-desc-inline") === "true") return false;
    if (el.closest("#ks-dp-overlay") || el.closest("#ks-desc-overlay") || el.closest(".ks-dp-suggest-panel")) return false;
    if (el.getAttribute("data-ks-desc-autocomplete") === "true") return true;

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

  function findMatchingPhrases(queryInfo, maxIdleOverride) {
    var all = loadPhrases();
    var nq = queryInfo.normQuery;
    var idleLimit =
      typeof maxIdleOverride === "number" && maxIdleOverride > 0
        ? maxIdleOverride
        : MAX_SUGGESTIONS_IDLE;

    if (!nq) {
      return all
        .slice()
        .sort(function (a, b) {
          return (b.useCount || 0) - (a.useCount || 0);
        })
        .slice(0, idleLimit)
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

  function createWordFormController(config) {
    var getTextarea = config.getTextarea;
    var onDataMutated = config.onDataMutated || function () {};
    var onStateChange = config.onStateChange || function () {};

    var openFlag = false;
    var section = "phrase";
    var editingTarget = null;

    var formEl = document.createElement("div");
    formEl.className = "ks-desc-add-form";
    formEl.style.display = "none";

    var formBar = document.createElement("div");
    formBar.className = "ks-desc-form-bar";

    var sectionSwitchWrap = document.createElement("div");
    sectionSwitchWrap.style.display = "flex";
    sectionSwitchWrap.style.gap = "5px";
    sectionSwitchWrap.style.alignItems = "center";

    var topTabBtn = document.createElement("button");
    topTabBtn.type = "button";
    topTabBtn.className = "ks-desc-form-tab";
    topTabBtn.textContent = "Top Tag (Blue)";

    var phraseTabBtn = document.createElement("button");
    phraseTabBtn.type = "button";
    phraseTabBtn.className = "ks-desc-form-tab";
    phraseTabBtn.textContent = "Bottom Phrase (Gray)";

    sectionSwitchWrap.appendChild(topTabBtn);
    sectionSwitchWrap.appendChild(phraseTabBtn);

    var modeLabel = document.createElement("span");
    modeLabel.className = "ks-desc-form-mode-label";
    modeLabel.style.display = "none";

    formBar.appendChild(sectionSwitchWrap);
    formBar.appendChild(modeLabel);

    var inputsRow = document.createElement("div");
    inputsRow.className = "ks-desc-form-inputs";

    var textInput = document.createElement("input");
    textInput.type = "text";
    textInput.className = "ks-desc-input";

    var keywordsInput = document.createElement("input");
    keywordsInput.type = "text";
    keywordsInput.className = "ks-desc-input ks-desc-input-kw";
    keywordsInput.placeholder = "Keywords (optional, e.g. ជ្រូក ស្ទឹង)";

    var saveBtn = document.createElement("button");
    saveBtn.type = "button";
    saveBtn.className = "ks-desc-btn ks-desc-btn-primary";
    saveBtn.textContent = "Save";

    var cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "ks-desc-btn";
    cancelBtn.textContent = "Cancel";

    inputsRow.appendChild(textInput);
    inputsRow.appendChild(keywordsInput);
    inputsRow.appendChild(saveBtn);
    inputsRow.appendChild(cancelBtn);

    formEl.appendChild(formBar);
    formEl.appendChild(inputsRow);

    function syncFormUi() {
      var isPinned = section === "pinned";
      if (editingTarget) {
        sectionSwitchWrap.style.display = "none";
        modeLabel.style.display = "inline";
        modeLabel.textContent = isPinned ? "Editing Top Tag" : "Editing Bottom Phrase";
        saveBtn.textContent = "Update";
      } else {
        sectionSwitchWrap.style.display = "flex";
        modeLabel.style.display = "none";
        topTabBtn.className =
          "ks-desc-form-tab" + (isPinned ? " ks-desc-form-tab-active" : "");
        phraseTabBtn.className =
          "ks-desc-form-tab" + (!isPinned ? " ks-desc-form-tab-active" : "");
        saveBtn.textContent = "Save";
      }

      if (isPinned) {
        textInput.placeholder = "Quick tag (e.g. មកដល់, Onederz, Code:)";
        keywordsInput.style.display = "none";
      } else {
        textInput.placeholder = "Full Khmer phrase (e.g. ចាំច្រមុះជ្រូកស្ទឹងមានជ័យ)";
        keywordsInput.style.display = "";
      }
    }

    function openAdd(targetSection, initialText, focusKeywords) {
      openFlag = true;
      editingTarget = null;
      section = targetSection === "pinned" ? "pinned" : "phrase";
      textInput.value = initialText || "";
      keywordsInput.value = "";
      syncFormUi();
      formEl.style.display = "flex";
      onStateChange();
      if (focusKeywords && section === "phrase") {
        keywordsInput.focus();
      } else {
        textInput.focus();
      }
    }

    function openEdit(targetSection, originalText, initialKeywords) {
      openFlag = true;
      section = targetSection === "pinned" ? "pinned" : "phrase";
      editingTarget = {
        section: section,
        originalText: originalText
      };
      textInput.value = originalText || "";
      keywordsInput.value = initialKeywords || "";
      syncFormUi();
      formEl.style.display = "flex";
      onStateChange();
      textInput.focus();
      try {
        textInput.select();
      } catch {
        // ignore selection errors
      }
    }

    function close(refocusTextarea, silent) {
      var wasActive = openFlag || editingTarget !== null;
      openFlag = false;
      editingTarget = null;
      textInput.value = "";
      keywordsInput.value = "";
      formEl.style.display = "none";
      if (!silent && wasActive) {
        onStateChange();
      }
      if (refocusTextarea) {
        var ta = getTextarea();
        if (ta) ta.focus();
      }
    }

    function submit() {
      var val = textInput.value.trim();
      if (!val) {
        textInput.focus();
        return;
      }
      if (editingTarget) {
        if (editingTarget.section === "pinned") {
          updatePinnedTag(editingTarget.originalText, val);
        } else {
          updatePhrase(editingTarget.originalText, val, keywordsInput.value.trim());
        }
      } else if (section === "pinned") {
        addPinnedTag(val);
      } else {
        addOrUpdatePhrase(val, keywordsInput.value.trim(), true, true);
      }
      openFlag = false;
      editingTarget = null;
      textInput.value = "";
      keywordsInput.value = "";
      formEl.style.display = "none";
      onDataMutated();
      onStateChange();
      var ta = getTextarea();
      if (ta) ta.focus();
    }

    topTabBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      if (editingTarget) return;
      section = "pinned";
      syncFormUi();
      onStateChange();
      textInput.focus();
    });

    phraseTabBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      if (editingTarget) return;
      section = "phrase";
      syncFormUi();
      onStateChange();
      textInput.focus();
    });

    saveBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
    });

    saveBtn.addEventListener("click", function () {
      submit();
    });

    cancelBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      close(true);
    });

    formEl.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        submit();
      } else if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close(true);
      }
    });

    return {
      element: formEl,
      isOpen: function () {
        return openFlag;
      },
      getEditingTarget: function () {
        return editingTarget;
      },
      openAdd: openAdd,
      openEdit: openEdit,
      close: close,
      clearIfEditing: function (targetSection, text) {
        if (
          editingTarget &&
          editingTarget.section === targetSection &&
          normalizeKhmerSearch(editingTarget.originalText) === normalizeKhmerSearch(text)
        ) {
          close(false);
        }
      }
    };
  }

  function renderPinnedRowInto(container, tags, options) {
    if (!container) return;
    var opts = options || {};
    var isEditMode = Boolean(opts.isEditMode);
    var editingTarget = opts.editingTarget || null;
    var onSelect = opts.onSelect || function () {};
    var onEdit = opts.onEdit || function () {};
    var onDelete = opts.onDelete || function () {};
    var onAddClick = opts.onAddClick || function () {};

    container.innerHTML = "";

    if (tags.length === 0) {
      var emptyTagMsg = document.createElement("span");
      emptyTagMsg.className = "ks-desc-empty";
      emptyTagMsg.textContent = "No quick tags.";
      container.appendChild(emptyTagMsg);
    }

    for (var p = 0; p < tags.length; p++) {
      (function (tag) {
        var isBeingEdited =
          editingTarget &&
          editingTarget.section === "pinned" &&
          normalizeKhmerSearch(editingTarget.originalText) === normalizeKhmerSearch(tag.label);

        var chip = document.createElement("div");
        chip.className = "ks-desc-pinned-chip" + (isBeingEdited ? " ks-desc-chip-editing" : "");

        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ks-desc-pinned-chip-btn";
        btn.textContent = tag.label;
        btn.addEventListener("mousedown", function (e) {
          e.preventDefault();
          if (isEditMode) {
            onEdit(tag);
          } else {
            onSelect(tag);
          }
        });
        chip.appendChild(btn);

        if (isEditMode) {
          var editBtn = document.createElement("button");
          editBtn.type = "button";
          editBtn.className = "ks-desc-chip-edit ks-desc-pinned-edit";
          editBtn.textContent = "✎";
          editBtn.title = "Edit quick tag";
          editBtn.addEventListener("mousedown", function (e) {
            e.preventDefault();
            e.stopPropagation();
            onEdit(tag);
          });
          chip.appendChild(editBtn);

          var delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "ks-desc-chip-del ks-desc-pinned-del";
          delBtn.textContent = "×";
          delBtn.title = "Delete quick tag";
          delBtn.addEventListener("mousedown", function (e) {
            e.preventDefault();
            e.stopPropagation();
            onDelete(tag);
          });
          chip.appendChild(delBtn);
        }

        container.appendChild(chip);
      })(tags[p]);
    }

    var addTagBtn = document.createElement("button");
    addTagBtn.type = "button";
    addTagBtn.className = "ks-desc-pinned-add";
    addTagBtn.textContent = isEditMode || tags.length === 0 ? "+ Tag" : "+";
    addTagBtn.title = "Add quick tag to top section";
    addTagBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      onAddClick();
    });
    container.appendChild(addTagBtn);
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

    addToggleBtn = document.createElement("button");
    addToggleBtn.type = "button";
    addToggleBtn.className = "ks-desc-btn";
    addToggleBtn.textContent = "+ Add Word";

    editToggleBtn = document.createElement("button");
    editToggleBtn.type = "button";
    editToggleBtn.className = "ks-desc-btn";
    editToggleBtn.textContent = "Edit";
    editToggleBtn.title = "Edit or delete words in both top and bottom sections";

    resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "ks-desc-btn";
    resetBtn.textContent = "Reset";
    resetBtn.title = "Restore default tags and phrases";
    resetBtn.style.display = "none";

    var closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "ks-desc-close";
    closeBtn.textContent = "×";
    closeBtn.title = "Hide overlay (Esc)";

    headerActionsEl.appendChild(saveCurrentBtn);
    headerActionsEl.appendChild(addToggleBtn);
    headerActionsEl.appendChild(editToggleBtn);
    headerActionsEl.appendChild(resetBtn);
    headerActionsEl.appendChild(closeBtn);

    overlayFormCtrl = createWordFormController({
      getTextarea: function () {
        return activeTextarea;
      },
      onDataMutated: function () {
        updateOverlayContent();
      },
      onStateChange: function () {
        if (!overlayEl || overlayEl.style.display === "none" || !activeTextarea || isDismissedForFocus) {
          return;
        }
        renderOverlayPinnedRow();
        renderChips();
        positionOverlay();
      }
    });

    function clearResetConfirm() {
      isOverlayResetConfirm = false;
      resetBtn.textContent = "Reset";
      resetBtn.className = "ks-desc-btn";
    }

    function syncEditControls() {
      overlayEl.classList.toggle("ks-desc-editing", isOverlayEditMode);
      editToggleBtn.textContent = isOverlayEditMode ? "Done" : "Edit";
      editToggleBtn.className =
        "ks-desc-btn" + (isOverlayEditMode ? " ks-desc-btn-active" : "");
      resetBtn.style.display = isOverlayEditMode ? "" : "none";
      if (!isOverlayEditMode) {
        clearResetConfirm();
      }
    }

    saveCurrentBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      clearResetConfirm();
      if (!activeTextarea) return;
      var currentVal = (activeTextarea.value || "").trim();
      if (!currentVal) return;
      overlayFormCtrl.openAdd("phrase", currentVal, true);
    });

    addToggleBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      clearResetConfirm();
      if (overlayFormCtrl.isOpen()) {
        overlayFormCtrl.close(true);
      } else {
        var initialText =
          currentQueryState && currentQueryState.hasKhmer ? currentQueryState.rawQuery : "";
        overlayFormCtrl.openAdd("phrase", initialText, false);
      }
    });

    editToggleBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      isOverlayEditMode = !isOverlayEditMode;
      syncEditControls();
      if (!isOverlayEditMode && overlayFormCtrl.getEditingTarget()) {
        overlayFormCtrl.close(false);
      }
      updateOverlayContent();
      positionOverlay();
    });

    resetBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      if (!isOverlayResetConfirm) {
        isOverlayResetConfirm = true;
        resetBtn.textContent = "Confirm?";
        resetBtn.className = "ks-desc-btn ks-desc-btn-danger";
        return;
      }
      clearResetConfirm();
      overlayFormCtrl.close(false);
      resetAllDefaults();
    });

    closeBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      isDismissedForFocus = true;
      hideOverlay();
    });

    pinnedRowEl = document.createElement("div");
    pinnedRowEl.className = "ks-desc-pinned-row";

    listEl = document.createElement("div");
    listEl.className = "ks-desc-chips";

    var row2 = document.createElement("div");
    row2.className = "ks-desc-row2";
    row2.appendChild(listEl);
    row2.appendChild(headerActionsEl);

    overlayEl.appendChild(pinnedRowEl);
    overlayEl.appendChild(row2);
    overlayEl.appendChild(overlayFormCtrl.element);

    document.body.appendChild(overlayEl);

    subscribeDataChange(function () {
      if (overlayEl && overlayEl.style.display !== "none" && activeTextarea) {
        updateOverlayContent();
        positionOverlay();
      }
    });

    return overlayEl;
  }

  function renderOverlayPinnedRow() {
    if (!pinnedRowEl) return;
    renderPinnedRowInto(pinnedRowEl, loadPinnedTags(), {
      isEditMode: isOverlayEditMode,
      editingTarget: overlayFormCtrl ? overlayFormCtrl.getEditingTarget() : null,
      onSelect: function (tag) {
        insertFixedTag(tag.insertText);
      },
      onEdit: function (tag) {
        if (overlayFormCtrl) {
          overlayFormCtrl.openEdit("pinned", tag.label, "");
        }
      },
      onDelete: function (tag) {
        if (overlayFormCtrl) {
          overlayFormCtrl.clearIfEditing("pinned", tag.label);
        }
        removePinnedTag(tag.label);
      },
      onAddClick: function () {
        if (overlayFormCtrl) {
          overlayFormCtrl.openAdd("pinned", "", false);
        }
      }
    });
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
    if (isOverlayEditMode) {
      var chips = listEl.querySelectorAll(".ks-desc-chip");
      for (var i = 0; i < chips.length; i++) {
        chips[i].style.display = "";
      }
      visibleMatchCount = currentMatches.length;
      return;
    }
    visibleMatchCount = trimChipsToMaxRows(listEl, 1);
    if (selectedIndex >= visibleMatchCount) {
      selectedIndex = 0;
    }
  }

  function renderSuggestionChipsInto(container, matches, queryState, activeIndex, options) {
    if (!container) return;
    var opts = options || {};
    var isEditMode = Boolean(opts.isEditMode);
    var editingTarget = opts.editingTarget || null;
    var onSelect = opts.onSelect || function () {};
    var onEdit = opts.onEdit || function () {};
    var onDelete = opts.onDelete || function () {};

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
        var isBeingEdited =
          editingTarget &&
          editingTarget.section === "phrase" &&
          normalizeKhmerSearch(editingTarget.originalText) === normalizeKhmerSearch(entry.item.phrase);

        var chip = document.createElement("div");
        chip.className =
          "ks-desc-chip" +
          (entry.matchedQuery && idx === activeIndex ? " ks-desc-chip-active" : "") +
          (isBeingEdited ? " ks-desc-chip-editing" : "");

        var insertBtn = document.createElement("button");
        insertBtn.type = "button";
        insertBtn.className = "ks-desc-chip-btn";
        insertBtn.textContent = entry.item.phrase;
        if (entry.item.keywords) {
          insertBtn.title = "Keywords: " + entry.item.keywords;
        }
        insertBtn.addEventListener("mousedown", function (e) {
          e.preventDefault();
          if (isEditMode) {
            onEdit(entry);
          } else {
            onSelect(entry);
          }
        });

        chip.appendChild(insertBtn);

        if (isEditMode) {
          var editBtn = document.createElement("button");
          editBtn.type = "button";
          editBtn.className = "ks-desc-chip-edit";
          editBtn.textContent = "✎";
          editBtn.title = "Edit phrase";
          editBtn.addEventListener("mousedown", function (e) {
            e.preventDefault();
            e.stopPropagation();
            onEdit(entry);
          });
          chip.appendChild(editBtn);

          var delBtn = document.createElement("button");
          delBtn.type = "button";
          delBtn.className = "ks-desc-chip-del";
          delBtn.textContent = "×";
          delBtn.title = "Delete phrase";
          delBtn.addEventListener("mousedown", function (e) {
            e.preventDefault();
            e.stopPropagation();
            onDelete(entry);
          });
          chip.appendChild(delBtn);
        } else if (entry.item.isCustom) {
          var quickDelBtn = document.createElement("button");
          quickDelBtn.type = "button";
          quickDelBtn.className = "ks-desc-chip-del";
          quickDelBtn.textContent = "×";
          quickDelBtn.title = "Remove saved phrase";
          quickDelBtn.addEventListener("mousedown", function (e) {
            e.preventDefault();
            e.stopPropagation();
            onDelete(entry);
          });
          chip.appendChild(quickDelBtn);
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

    renderSuggestionChipsInto(listEl, currentMatches, currentQueryState, selectedIndex, {
      isEditMode: isOverlayEditMode,
      editingTarget: overlayFormCtrl ? overlayFormCtrl.getEditingTarget() : null,
      onSelect: function (entry) {
        applySuggestion(entry);
      },
      onEdit: function (entry) {
        if (overlayFormCtrl) {
          overlayFormCtrl.openEdit("phrase", entry.item.phrase, entry.item.keywords || "");
        }
      },
      onDelete: function (entry) {
        if (overlayFormCtrl) {
          overlayFormCtrl.clearIfEditing("phrase", entry.item.phrase);
        }
        removePhrase(entry.item.phrase);
      }
    });
  }

  function updateOverlayContent() {
    if (!activeTextarea || !document.body.contains(activeTextarea)) {
      hideOverlay();
      return;
    }
    ensureOverlayElements();

    currentQueryState = extractQueryAtCaret(activeTextarea);
    currentMatches = findMatchingPhrases(
      currentQueryState,
      isOverlayEditMode ? MAX_SUGGESTIONS_EDIT : MAX_SUGGESTIONS_IDLE
    );

    var hasBoxText = (activeTextarea.value || "").trim().length > 0;
    saveCurrentBtn.disabled = !hasBoxText;

    renderOverlayPinnedRow();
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
    var maxCap = isOverlayEditMode ? 440 : 320;
    if (spaceBelow >= Math.min(overlayHeight, 120) || spaceBelow >= spaceAbove) {
      overlayEl.style.bottom = "auto";
      overlayEl.style.top = Math.max(8, rect.bottom + 6) + "px";
      overlayEl.style.maxHeight = Math.max(120, Math.min(spaceBelow, maxCap)) + "px";
    } else {
      overlayEl.style.top = "auto";
      overlayEl.style.bottom = Math.max(8, window.innerHeight - rect.top + 6) + "px";
      overlayEl.style.maxHeight = Math.max(120, Math.min(spaceAbove, maxCap)) + "px";
    }
  }

  function hideOverlay() {
    if (hideTimerId) {
      window.clearTimeout(hideTimerId);
      hideTimerId = null;
    }
    isOverlayEditMode = false;
    isOverlayResetConfirm = false;
    if (overlayFormCtrl) {
      overlayFormCtrl.close(false, true);
    }
    if (editToggleBtn) {
      editToggleBtn.textContent = "Edit";
      editToggleBtn.className = "ks-desc-btn";
    }
    if (resetBtn) {
      resetBtn.style.display = "none";
      resetBtn.textContent = "Reset";
      resetBtn.className = "ks-desc-btn";
    }
    if (overlayEl) {
      overlayEl.classList.remove("ks-desc-editing");
      overlayEl.style.display = "none";
    }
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
    "mousedown",
    function (e) {
      if (!overlayEl || overlayEl.style.display === "none") return;
      var target = e.target;
      if (target && (overlayEl.contains(target) || (target.closest && target.closest("#ks-desc-overlay")))) {
        return;
      }
      if (activeTextarea && (target === activeTextarea || activeTextarea.contains(target))) {
        return;
      }
      if (isDescriptionTextarea(target)) {
        return;
      }
      activeTextarea = null;
      hideOverlay();
    },
    true
  );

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
        activeTextarea = null;
        hideOverlay();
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
        activeTextarea = null;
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
      if (isDescriptionTextarea(e.target)) {
        isDismissedForFocus = false;
        showForTextarea(e.target);
        return;
      }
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
    var panelEditMode = false;
    var panelResetConfirm = false;

    var panelEl = document.createElement("div");
    panelEl.className = "ks-dp-suggest-panel";
    panelEl.setAttribute("role", "listbox");

    var panelPinnedRow = document.createElement("div");
    panelPinnedRow.className = "ks-desc-pinned-row";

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

    var panelEditToggleBtn = document.createElement("button");
    panelEditToggleBtn.type = "button";
    panelEditToggleBtn.className = "ks-desc-btn";
    panelEditToggleBtn.textContent = "Edit";
    panelEditToggleBtn.title = "Edit or delete words in both top and bottom sections";

    var panelResetBtn = document.createElement("button");
    panelResetBtn.type = "button";
    panelResetBtn.className = "ks-desc-btn";
    panelResetBtn.textContent = "Reset";
    panelResetBtn.title = "Restore default tags and phrases";
    panelResetBtn.style.display = "none";

    panelHeaderActions.appendChild(panelSaveBoxBtn);
    panelHeaderActions.appendChild(panelAddToggleBtn);
    panelHeaderActions.appendChild(panelEditToggleBtn);
    panelHeaderActions.appendChild(panelResetBtn);

    var panelFormCtrl = createWordFormController({
      getTextarea: function () {
        return textarea;
      },
      onDataMutated: function () {
        refresh();
      },
      onStateChange: function () {
        renderPanelPinnedRow();
        renderAndTrimPanelChips();
      }
    });

    var panelRow2 = document.createElement("div");
    panelRow2.className = "ks-desc-row2";
    panelRow2.appendChild(panelListEl);
    panelRow2.appendChild(panelHeaderActions);

    panelEl.appendChild(panelPinnedRow);
    panelEl.appendChild(panelRow2);
    panelEl.appendChild(panelFormCtrl.element);

    function clearPanelResetConfirm() {
      panelResetConfirm = false;
      panelResetBtn.textContent = "Reset";
      panelResetBtn.className = "ks-desc-btn";
    }

    function syncPanelEditControls() {
      panelEl.classList.toggle("ks-desc-editing", panelEditMode);
      panelEditToggleBtn.textContent = panelEditMode ? "Done" : "Edit";
      panelEditToggleBtn.className =
        "ks-desc-btn" + (panelEditMode ? " ks-desc-btn-active" : "");
      panelResetBtn.style.display = panelEditMode ? "" : "none";
      if (!panelEditMode) {
        clearPanelResetConfirm();
      }
    }

    function applyInlineSuggestion(entry) {
      applySuggestionToTextarea(textarea, entry, panelQueryState);
      panelSelectedIndex = 0;
      onValueChange();
      refresh();
    }

    function renderPanelPinnedRow() {
      renderPinnedRowInto(panelPinnedRow, loadPinnedTags(), {
        isEditMode: panelEditMode,
        editingTarget: panelFormCtrl.getEditingTarget(),
        onSelect: function (tag) {
          insertPinnedTagIntoTextarea(textarea, tag.insertText);
          onValueChange();
          refresh();
        },
        onEdit: function (tag) {
          panelFormCtrl.openEdit("pinned", tag.label, "");
        },
        onDelete: function (tag) {
          panelFormCtrl.clearIfEditing("pinned", tag.label);
          removePinnedTag(tag.label);
        },
        onAddClick: function () {
          panelFormCtrl.openAdd("pinned", "", false);
        }
      });
    }

    function renderAndTrimPanelChips() {
      if (panelMatches.length === 0) {
        panelVisibleCount = 0;
      } else if (panelSelectedIndex >= panelMatches.length) {
        panelSelectedIndex = 0;
      }

      renderSuggestionChipsInto(panelListEl, panelMatches, panelQueryState, panelSelectedIndex, {
        isEditMode: panelEditMode,
        editingTarget: panelFormCtrl.getEditingTarget(),
        onSelect: function (entry) {
          applyInlineSuggestion(entry);
        },
        onEdit: function (entry) {
          panelFormCtrl.openEdit("phrase", entry.item.phrase, entry.item.keywords || "");
        },
        onDelete: function (entry) {
          panelFormCtrl.clearIfEditing("phrase", entry.item.phrase);
          removePhrase(entry.item.phrase);
        }
      });

      if (panelEditMode) {
        var chips = panelListEl.querySelectorAll(".ks-desc-chip");
        for (var c = 0; c < chips.length; c++) {
          chips[c].style.display = "";
        }
        panelVisibleCount = panelMatches.length;
        return;
      }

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
      panelMatches = findMatchingPhrases(
        panelQueryState,
        panelEditMode ? MAX_SUGGESTIONS_EDIT : MAX_SUGGESTIONS_IDLE
      );
      panelSaveBoxBtn.disabled = (textarea.value || "").trim().length === 0;
      renderPanelPinnedRow();
      renderAndTrimPanelChips();
    }

    panelSaveBoxBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      clearPanelResetConfirm();
      var currentVal = (textarea.value || "").trim();
      if (!currentVal) return;
      panelFormCtrl.openAdd("phrase", currentVal, true);
    });

    panelAddToggleBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      clearPanelResetConfirm();
      if (panelFormCtrl.isOpen()) {
        panelFormCtrl.close(true);
      } else {
        var initialText =
          panelQueryState && panelQueryState.hasKhmer ? panelQueryState.rawQuery : "";
        panelFormCtrl.openAdd("phrase", initialText, false);
      }
    });

    panelEditToggleBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      panelEditMode = !panelEditMode;
      syncPanelEditControls();
      if (!panelEditMode && panelFormCtrl.getEditingTarget()) {
        panelFormCtrl.close(false);
      }
      refresh();
    });

    panelResetBtn.addEventListener("mousedown", function (e) {
      e.preventDefault();
      if (!panelResetConfirm) {
        panelResetConfirm = true;
        panelResetBtn.textContent = "Confirm?";
        panelResetBtn.className = "ks-desc-btn ks-desc-btn-danger";
        return;
      }
      clearPanelResetConfirm();
      panelFormCtrl.close(false);
      resetAllDefaults();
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
      if (panelEditMode) return;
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
    var unsubscribeData = subscribeDataChange(refresh);

    function destroy() {
      textarea.removeEventListener("input", onTextareaInput);
      textarea.removeEventListener("click", onTextareaClick);
      textarea.removeEventListener("keyup", onTextareaKeyup);
      textarea.removeEventListener("keydown", onTextareaKeydown);
      window.removeEventListener("resize", onWindowResize);
      unsubscribeData();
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
  try {
    window.dispatchEvent(new CustomEvent("ks-khmer-suggest-ready"));
  } catch {
    // ignore event dispatch errors
  }
})();
