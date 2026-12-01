(function(){
/**
 * patches/prism-picker/model-catalog.js - Obsidian Prism Periodic Model Catalog, Classification, Pagination & Benchmark Registry (90-slot table, aux presets, 2026Q4 benchmarks). Hardcoded, no fetch — clean as-is.
 *
 * VENDORED VERBATIM, UNMODIFIED, from RMvdesi/obsidian-prism
 * vendor/periodic-picker/model-catalog.js @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored 2026-12-01 (slice B). Original file header + license intact
 * below; only this fork provenance header was added above the original
 * content. See NOTICE-PRISM.md for attribution and the fork-side
 * adaptations (host-bridge rebind, touch_model_menu coordination).
 */
/**
 * Obsidian Prism — Periodic Model Catalog, Classification, Pagination & Benchmark Registry
 *
 * Standalone zero-DOM-dependency catalog engine providing:
 *   - 90-slot main periodic table + 28 f-block IUPAC elements (`ELEMENTS_90`, `SLOT_BY_Z`, `ELEMENT_BY_NAME`)
 *   - Google element model parser & aggregator (`parseElementModelLabel`, `matchGoogleElementModels`)
 *   - Non-element aux model classifier & paginator (`classifyNonElementOption`, `matchHostAuxModels`,
 *     `AUX_PAGE_SIZE`, `getAuxPageCount`, `getAuxPageSlice`, `findAuxPageForId`)
 *   - Honest 2026Q4 public benchmark lookup (`BENCHMARK_2026Q4_DB`, `resolveBenchmarkMetrics`)
 *     that NEVER borrows Carbon or GPT-OSS scores for unknown/unbenchmarked models
 *   - Strict EN/ZH bilingual display helpers with zero hardcoded Chinese when `zh=false`
 *
 * Contract:
 *   globalThis.__agPeriodicModelCatalog = { ... }
 *   module.exports = api
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module && typeof module.exports === 'object') {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.__agPeriodicModelCatalog = api;
  }
  if (typeof globalThis === 'object' && globalThis) {
    globalThis.__agPeriodicModelCatalog = api;
  }
  if (typeof window === 'object' && window) {
    window.__agPeriodicModelCatalog = api;
  }
})(
  typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this,
  function () {
    'use strict';

    var AUX_PAGE_SIZE = 6;
    var DEFAULT_MAX_CONTEXT_TOKENS = 524288; /* Antigravity 512K standard context capacity */

    var EFFORT_ORDER = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
    var EFFORT_NORM_MAP = {
      off: 0.12,
      minimal: 0.2,
      low: 0.25,
      medium: 0.5,
      high: 0.78,
      xhigh: 1.0,
      max: 1.0,
    };
    var EFFORT_LABELS = {
      off: 'Off',
      minimal: 'Minimal',
      low: 'Low',
      medium: 'Medium',
      high: 'High',
      xhigh: 'Extra',
      max: 'Max',
    };
    var EFFORT_LABELS_ZH = {
      off: '关闭',
      minimal: '极低',
      low: '低思考',
      medium: '中思考',
      high: '高思考',
      xhigh: '超高',
      max: '极高',
    };

    var MODEL_TRIGGER_TEXT_RE =
      /(?:gemini|hydrogen|carbon|neon|argon|flash|claude|sonnet|opus|haiku|gpt|openai|o1|o3|o4|codex|orchestrator|编排|调度器)/i;

    var EXCLUDED_FAMILY_RE =
      /\b(?:orchestrator|claude|anthropic|sonnet|opus|haiku|gpt|openai|codex|deepseek|llama|mistral|qwen)\b|\bo[134](?:-[a-z0-9]+)?\b|编排|调度器/i;

    var ZH_EFFORT_PAREN_RE =
      /\s*[（(]\s*(超高|极高|超深|高思考|中思考|低思考|极低|最低|深度思考|思考中?|中等|高|中|低|自动|关闭)\s*[)）]\s*$/;

    var EN_EFFORT_PAREN_RE =
      /\s*\(\s*(off|minimal|low|medium|med|high|xhigh|extra|max|auto)(?:\s+thinking)?\s*\)\s*$/i;

    /* Compact 90-slot main periodic table (18 cols x 7 rows):
       [z, symbol, name, zh, mass, row, col, group, numLabel?] */
    var RAW_SLOTS_90 = [
      [1, 'H', 'Hydrogen', '氢', '1.008', 1, 1, 'nonmetal'],
      [2, 'He', 'Helium', '氦', '4.0026', 1, 18, 'noble'],

      [3, 'Li', 'Lithium', '锂', '6.94', 2, 1, 'alkali'],
      [4, 'Be', 'Beryllium', '铍', '9.0122', 2, 2, 'alkaline'],
      [5, 'B', 'Boron', '硼', '10.81', 2, 13, 'metalloid'],
      [6, 'C', 'Carbon', '碳', '12.011', 2, 14, 'nonmetal'],
      [7, 'N', 'Nitrogen', '氮', '14.007', 2, 15, 'nonmetal'],
      [8, 'O', 'Oxygen', '氧', '15.999', 2, 16, 'nonmetal'],
      [9, 'F', 'Fluorine', '氟', '18.998', 2, 17, 'halogen'],
      [10, 'Ne', 'Neon', '氖', '20.180', 2, 18, 'noble'],

      [11, 'Na', 'Sodium', '钠', '22.990', 3, 1, 'alkali'],
      [12, 'Mg', 'Magnesium', '镁', '24.305', 3, 2, 'alkaline'],
      [13, 'Al', 'Aluminium', '铝', '26.982', 3, 13, 'post-transition'],
      [14, 'Si', 'Silicon', '硅', '28.085', 3, 14, 'metalloid'],
      [15, 'P', 'Phosphorus', '磷', '30.974', 3, 15, 'nonmetal'],
      [16, 'S', 'Sulfur', '硫', '32.06', 3, 16, 'nonmetal'],
      [17, 'Cl', 'Chlorine', '氯', '35.45', 3, 17, 'halogen'],
      [18, 'Ar', 'Argon', '氩', '39.948', 3, 18, 'noble'],

      [19, 'K', 'Potassium', '钾', '39.098', 4, 1, 'alkali'],
      [20, 'Ca', 'Calcium', '钙', '40.078', 4, 2, 'alkaline'],
      [21, 'Sc', 'Scandium', '钪', '44.956', 4, 3, 'transition'],
      [22, 'Ti', 'Titanium', '钛', '47.867', 4, 4, 'transition'],
      [23, 'V', 'Vanadium', '钒', '50.942', 4, 5, 'transition'],
      [24, 'Cr', 'Chromium', '铬', '51.996', 4, 6, 'transition'],
      [25, 'Mn', 'Manganese', '锰', '54.938', 4, 7, 'transition'],
      [26, 'Fe', 'Iron', '铁', '55.845', 4, 8, 'transition'],
      [27, 'Co', 'Cobalt', '钴', '58.933', 4, 9, 'transition'],
      [28, 'Ni', 'Nickel', '镍', '58.693', 4, 10, 'transition'],
      [29, 'Cu', 'Copper', '铜', '63.546', 4, 11, 'transition'],
      [30, 'Zn', 'Zinc', '锌', '65.38', 4, 12, 'transition'],
      [31, 'Ga', 'Gallium', '镓', '69.723', 4, 13, 'post-transition'],
      [32, 'Ge', 'Germanium', '锗', '72.630', 4, 14, 'metalloid'],
      [33, 'As', 'Arsenic', '砷', '74.922', 4, 15, 'metalloid'],
      [34, 'Se', 'Selenium', '硒', '78.971', 4, 16, 'nonmetal'],
      [35, 'Br', 'Bromine', '溴', '79.904', 4, 17, 'halogen'],
      [36, 'Kr', 'Krypton', '氪', '83.798', 4, 18, 'noble'],

      [37, 'Rb', 'Rubidium', '铷', '85.468', 5, 1, 'alkali'],
      [38, 'Sr', 'Strontium', '锶', '87.62', 5, 2, 'alkaline'],
      [39, 'Y', 'Yttrium', '钇', '88.906', 5, 3, 'transition'],
      [40, 'Zr', 'Zirconium', '锆', '91.224', 5, 4, 'transition'],
      [41, 'Nb', 'Niobium', '铌', '92.906', 5, 5, 'transition'],
      [42, 'Mo', 'Molybdenum', '钼', '95.95', 5, 6, 'transition'],
      [43, 'Tc', 'Technetium', '锝', '98', 5, 7, 'transition'],
      [44, 'Ru', 'Ruthenium', '钌', '101.07', 5, 8, 'transition'],
      [45, 'Rh', 'Rhodium', '铑', '102.91', 5, 9, 'transition'],
      [46, 'Pd', 'Palladium', '钯', '106.42', 5, 10, 'transition'],
      [47, 'Ag', 'Silver', '银', '107.87', 5, 11, 'transition'],
      [48, 'Cd', 'Cadmium', '镉', '112.41', 5, 12, 'transition'],
      [49, 'In', 'Indium', '铟', '114.82', 5, 13, 'post-transition'],
      [50, 'Sn', 'Tin', '锡', '118.71', 5, 14, 'post-transition'],
      [51, 'Sb', 'Antimony', '锑', '121.76', 5, 15, 'metalloid'],
      [52, 'Te', 'Tellurium', '碲', '127.60', 5, 16, 'metalloid'],
      [53, 'I', 'Iodine', '碘', '126.90', 5, 17, 'halogen'],
      [54, 'Xe', 'Xenon', '氙', '131.29', 5, 18, 'noble'],

      [55, 'Cs', 'Caesium', '铯', '132.91', 6, 1, 'alkali'],
      [56, 'Ba', 'Barium', '钡', '137.33', 6, 2, 'alkaline'],
      [57, 'La', 'Lanthanum', '镧', '138.91', 6, 3, 'lanthanoid', '57-71'],
      [72, 'Hf', 'Hafnium', '铪', '178.49', 6, 4, 'transition'],
      [73, 'Ta', 'Tantalum', '钽', '180.95', 6, 5, 'transition'],
      [74, 'W', 'Tungsten', '钨', '183.84', 6, 6, 'transition'],
      [75, 'Re', 'Rhenium', '铼', '186.21', 6, 7, 'transition'],
      [76, 'Os', 'Osmium', '锇', '190.23', 6, 8, 'transition'],
      [77, 'Ir', 'Iridium', '铱', '192.22', 6, 9, 'transition'],
      [78, 'Pt', 'Platinum', '铂', '195.08', 6, 10, 'transition'],
      [79, 'Au', 'Gold', '金', '196.97', 6, 11, 'transition'],
      [80, 'Hg', 'Mercury', '汞', '200.59', 6, 12, 'transition'],
      [81, 'Tl', 'Thallium', '铊', '204.38', 6, 13, 'post-transition'],
      [82, 'Pb', 'Lead', '铅', '207.2', 6, 14, 'post-transition'],
      [83, 'Bi', 'Bismuth', '铋', '208.98', 6, 15, 'post-transition'],
      [84, 'Po', 'Polonium', '钋', '209', 6, 16, 'metalloid'],
      [85, 'At', 'Astatine', '砹', '210', 6, 17, 'halogen'],
      [86, 'Rn', 'Radon', '氡', '222', 6, 18, 'noble'],

      [87, 'Fr', 'Francium', '钫', '223', 7, 1, 'alkali'],
      [88, 'Ra', 'Radium', '镭', '226', 7, 2, 'alkaline'],
      [89, 'Ac', 'Actinium', '锕', '227', 7, 3, 'actinoid', '89-103'],
      [104, 'Rf', 'Rutherfordium', '𬬻', '267', 7, 4, 'transition'],
      [105, 'Db', 'Dubnium', '𬭊', '268', 7, 5, 'transition'],
      [106, 'Sg', 'Seaborgium', '𬭳', '269', 7, 6, 'transition'],
      [107, 'Bh', 'Bohrium', '𬭛', '270', 7, 7, 'transition'],
      [108, 'Hs', 'Hassium', '𬭶', '277', 7, 8, 'transition'],
      [109, 'Mt', 'Meitnerium', '鿏', '278', 7, 9, 'transition'],
      [110, 'Ds', 'Darmstadtium', '𫟼', '281', 7, 10, 'transition'],
      [111, 'Rg', 'Roentgenium', '𬬭', '282', 7, 11, 'transition'],
      [112, 'Cn', 'Copernicium', '鎶', '285', 7, 12, 'transition'],
      [113, 'Nh', 'Nihonium', '鉨', '286', 7, 13, 'post-transition'],
      [114, 'Fl', 'Flerovium', '𫓧', '289', 7, 14, 'post-transition'],
      [115, 'Mc', 'Moscovium', '镆', '290', 7, 15, 'post-transition'],
      [116, 'Lv', 'Livermorium', '𫟷', '293', 7, 16, 'post-transition'],
      [117, 'Ts', 'Tennessine', '鿬', '294', 7, 17, 'halogen'],
      [118, 'Og', 'Oganesson', '鿫', '294', 7, 18, 'noble'],
    ];

    /* Remaining f-block elements (58..71 -> slot 57, 90..103 -> slot 89) so all 118 IUPAC elements match */
    var RAW_FBLOCK_28 = [
      [58, 'Ce', 'Cerium', '铈', '140.12', 57, 'lanthanoid'],
      [59, 'Pr', 'Praseodymium', '镨', '140.91', 57, 'lanthanoid'],
      [60, 'Nd', 'Neodymium', '钕', '144.24', 57, 'lanthanoid'],
      [61, 'Pm', 'Promethium', '钷', '145', 57, 'lanthanoid'],
      [62, 'Sm', 'Samarium', '钐', '150.36', 57, 'lanthanoid'],
      [63, 'Eu', 'Europium', '铕', '151.96', 57, 'lanthanoid'],
      [64, 'Gd', 'Gadolinium', '钆', '157.25', 57, 'lanthanoid'],
      [65, 'Tb', 'Terbium', '铽', '158.93', 57, 'lanthanoid'],
      [66, 'Dy', 'Dysprosium', '镝', '162.50', 57, 'lanthanoid'],
      [67, 'Ho', 'Holmium', '钬', '164.93', 57, 'lanthanoid'],
      [68, 'Er', 'Erbium', '铒', '167.26', 57, 'lanthanoid'],
      [69, 'Tm', 'Thulium', '铥', '168.93', 57, 'lanthanoid'],
      [70, 'Yb', 'Ytterbium', '镱', '173.05', 57, 'lanthanoid'],
      [71, 'Lu', 'Lutetium', '镥', '174.97', 57, 'lanthanoid'],

      [90, 'Th', 'Thorium', '钍', '232.04', 89, 'actinoid'],
      [91, 'Pa', 'Protactinium', '镤', '231.04', 89, 'actinoid'],
      [92, 'U', 'Uranium', '铀', '238.03', 89, 'actinoid'],
      [93, 'Np', 'Neptunium', '镎', '237', 89, 'actinoid'],
      [94, 'Pu', 'Plutonium', '钚', '244', 89, 'actinoid'],
      [95, 'Am', 'Americium', '镅', '243', 89, 'actinoid'],
      [96, 'Cm', 'Curium', '锔', '247', 89, 'actinoid'],
      [97, 'Bk', 'Berkelium', '锫', '247', 89, 'actinoid'],
      [98, 'Cf', 'Californium', '锎', '251', 89, 'actinoid'],
      [99, 'Es', 'Einsteinium', '锿', '252', 89, 'actinoid'],
      [100, 'Fm', 'Fermium', '镄', '257', 89, 'actinoid'],
      [101, 'Md', 'Mendelevium', '钔', '258', 89, 'actinoid'],
      [102, 'No', 'Nobelium', '锘', '259', 89, 'actinoid'],
      [103, 'Lr', 'Lawrencium', '铹', '266', 89, 'actinoid'],
    ];

    var ELEMENT_BY_NAME = new Map();
    var SLOT_BY_Z = new Map();

    var ELEMENTS_90 = Object.freeze(
      RAW_SLOTS_90.map(function (r) {
        var item = Object.freeze({
          z: r[0],
          slotZ: r[0],
          symbol: r[1],
          name: r[2],
          zh: r[3],
          mass: r[4],
          row: r[5],
          col: r[6],
          group: r[7],
          numLabel: r[8] || String(r[0]),
        });
        SLOT_BY_Z.set(item.z, item);
        ELEMENT_BY_NAME.set(item.name.toLowerCase(), item);
        return item;
      })
    );

    for (var fi = 0; fi < RAW_FBLOCK_28.length; fi += 1) {
      var fr = RAW_FBLOCK_28[fi];
      var parentSlot = SLOT_BY_Z.get(fr[5]);
      var fItem = Object.freeze({
        z: fr[0],
        slotZ: fr[5],
        symbol: fr[1],
        name: fr[2],
        zh: fr[3],
        mass: fr[4],
        row: parentSlot ? parentSlot.row : 6,
        col: parentSlot ? parentSlot.col : 3,
        group: fr[6],
        numLabel: String(fr[0]),
      });
      ELEMENT_BY_NAME.set(fItem.name.toLowerCase(), fItem);
    }

    /* US/UK IUPAC spelling aliases */
    ELEMENT_BY_NAME.set('aluminum', SLOT_BY_Z.get(13));
    ELEMENT_BY_NAME.set('cesium', SLOT_BY_Z.get(55));
    ELEMENT_BY_NAME.set('sulphur', SLOT_BY_Z.get(16));

    var GROUP_META = {
      nonmetal: { en: 'Reactive Nonmetal', zh: '活泼非金属' },
      noble: { en: 'Noble Gas', zh: '稀有气体' },
      alkali: { en: 'Alkali Metal', zh: '碱金属' },
      alkaline: { en: 'Alkaline Earth Metal', zh: '碱土金属' },
      metalloid: { en: 'Metalloid', zh: '类金属' },
      halogen: { en: 'Halogen', zh: '卤素' },
      'post-transition': { en: 'Post-Transition Metal', zh: '后过渡金属' },
      transition: { en: 'Transition Metal', zh: '过渡金属' },
      lanthanoid: { en: 'Lanthanoid Series', zh: '镧系稀土' },
      actinoid: { en: 'Actinoid Series', zh: '锕系元素' },
    };

    var ELEMENT_LORE = {
      1: {
        en: 'Group 1 · Reactive Nonmetal · Agile High-Throughput Reasoning',
        zh: '第 1 族 · 活泼非金属 · 轻量疾速高吞吐推理核',
      },
      6: {
        en: 'Group 14 · Tetravalent Carbon Core · Flagship Deep Synthesis',
        zh: '第 14 族 · 四价碳基核心 · 旗舰深度推理与工程主力',
      },
      10: {
        en: 'Group 18 · Noble Gas · Luminous Low-Latency Multimodal',
        zh: '第 18 族 · 稀有气体 · 灵动多模态与敏捷响应核',
      },
      18: {
        en: 'Group 18 · Noble Gas · Balanced Precision & Visual Craft',
        zh: '第 18 族 · 稀有气体 · 视觉审美与均衡分析核',
      },
    };

    /* V14.1 Theme-Native Frosted Hairline Micro-Badge Palette Resolver */
    var MINI_BADGE_SOUL_HEX = {
      1: { dark: '#56C8FA', light: '#0284C7' },
      6: { dark: '#669DF6', light: '#2563EB' },
      10: { dark: '#F4845F', light: '#D95D24' },
      18: { dark: '#9B7DF7', light: '#6D28D9' },
      orchestrator: { dark: '#E2B354', light: '#A16207' },
      flash: { dark: '#38BDF8', light: '#0284C7' },
      claude: { dark: '#DF8458', light: '#B45309' },
      gpt: { dark: '#4FD1C5', light: '#0F766E' },
      fallback: { dark: '#8EA4C8', light: '#475569' },
    };

    var MINI_BADGE_THEME_SUBSTRATES = {
      'obsidian-dark': {
        surfaceRgb: [255, 255, 255],
        surfaceBaseAlpha: 0.038,
        tintSurfaceAlpha: 0.092,
        borderRgb: [218, 228, 255],
        borderAlpha: 0.19,
        fgRgb: [204, 212, 226],
        fgTintMix: 0.36,
        borderTintMix: 0.28,
      },
      'warm-dark': {
        surfaceRgb: [245, 236, 222],
        surfaceBaseAlpha: 0.046,
        tintSurfaceAlpha: 0.096,
        borderRgb: [232, 206, 174],
        borderAlpha: 0.22,
        fgRgb: [218, 208, 194],
        fgTintMix: 0.38,
        borderTintMix: 0.30,
      },
      'crystal-light': {
        surfaceRgb: [15, 23, 42],
        surfaceBaseAlpha: 0.056,
        tintSurfaceAlpha: 0.096,
        borderRgb: [15, 23, 42],
        borderAlpha: 0.22,
        fgRgb: [26, 36, 52],
        fgTintMix: 0.24,
        borderTintMix: 0.26,
      },
      'alabaster-light': {
        surfaceRgb: [42, 32, 20],
        surfaceBaseAlpha: 0.062,
        tintSurfaceAlpha: 0.096,
        borderRgb: [42, 32, 20],
        borderAlpha: 0.23,
        fgRgb: [36, 30, 24],
        fgTintMix: 0.22,
        borderTintMix: 0.24,
      },
    };

    /* V14 Google DeepMind Official Spectrum HUD Gem Tokens */
    var CORE_FOUR_ELEMENTS = [
      { slotZ: 1, symbol: 'H' },
      { slotZ: 6, symbol: 'C' },
      { slotZ: 10, symbol: 'Ne' },
      { slotZ: 18, symbol: 'Ar' },
    ];

    var HUD_GEM_STYLES = {
      1: {
        dot: 'linear-gradient(135deg, #38BDF8 0%, #7DD3FC 55%, #BAE6FD 100%)',
        glow: 'rgba(56, 189, 248, 0.36)',
        ring: 'rgba(56, 189, 248, 0.24)',
        haloDark: 'rgba(56, 189, 248, 0.032)',
        haloLight: 'rgba(2, 132, 199, 0.024)',
      },
      6: {
        dot: 'linear-gradient(135deg, #2563EB 0%, #3B82F6 50%, #67E8F9 100%)',
        glow: 'rgba(59, 130, 246, 0.38)',
        ring: 'rgba(96, 165, 250, 0.26)',
        haloDark: 'rgba(59, 130, 246, 0.034)',
        haloLight: 'rgba(29, 78, 216, 0.024)',
      },
      10: {
        dot: 'linear-gradient(135deg, #FF5A3D 0%, #FF6B4A 52%, #FFB347 100%)',
        glow: 'rgba(255, 107, 74, 0.38)',
        ring: 'rgba(255, 138, 92, 0.25)',
        haloDark: 'rgba(255, 107, 74, 0.032)',
        haloLight: 'rgba(234, 88, 12, 0.024)',
      },
      18: {
        dot: 'linear-gradient(135deg, #3B66F5 0%, #7C5CFF 55%, #A78BFA 100%)',
        glow: 'rgba(124, 92, 255, 0.38)',
        ring: 'rgba(139, 92, 246, 0.26)',
        haloDark: 'rgba(124, 92, 255, 0.034)',
        haloLight: 'rgba(109, 40, 217, 0.024)',
      },
      fallback: {
        dot: 'linear-gradient(180deg, #60A5FA 0%, #3B82F6 100%)',
        glow: 'rgba(59, 130, 246, 0.34)',
        ring: 'rgba(96, 165, 250, 0.22)',
        haloDark: 'rgba(59, 130, 246, 0.048)',
        haloLight: 'rgba(37, 99, 235, 0.036)',
      },
      monoDark: {
        dot: 'linear-gradient(180deg, #F1F5F9 0%, #CBD5E1 100%)',
        glow: 'rgba(226, 232, 240, 0.36)',
        ring: 'rgba(226, 232, 240, 0.22)',
        haloDark: 'rgba(208, 216, 230, 0.058)',
        haloLight: 'rgba(100, 116, 139, 0.045)',
      },
      monoLight: {
        dot: 'linear-gradient(180deg, #334155 0%, #0F172A 100%)',
        glow: 'rgba(51, 65, 85, 0.26)',
        ring: 'rgba(51, 65, 85, 0.18)',
        haloDark: 'rgba(208, 216, 230, 0.058)',
        haloLight: 'rgba(71, 85, 105, 0.045)',
      },
    };

    function parseHexRgb255(hex, fallbackRgb) {
      var s = String(hex || '').trim();
      if (s.charAt(0) === '#') s = s.slice(1);
      if (s.length === 3) {
        s = s.charAt(0) + s.charAt(0) + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2);
      }
      if (s.length !== 6) return fallbackRgb || [136, 150, 172];
      var num = parseInt(s, 16);
      if (isNaN(num)) return fallbackRgb || [136, 150, 172];
      return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
    }

    function lerpRgb255(a, b, t) {
      var k = t < 0 ? 0 : t > 1 ? 1 : t;
      return [
        Math.round(a[0] + (b[0] - a[0]) * k),
        Math.round(a[1] + (b[1] - a[1]) * k),
        Math.round(a[2] + (b[2] - a[2]) * k),
      ];
    }

    function rgba255Css(rgb, alpha) {
      var a = Math.round((alpha < 0 ? 0 : alpha > 1 ? 1 : alpha) * 1000) / 1000;
      return 'rgba(' + rgb[0] + ', ' + rgb[1] + ', ' + rgb[2] + ', ' + a + ')';
    }

    function rgb255ToHex(rgb) {
      var to2 = function (v) {
        var h = Math.max(0, Math.min(255, Math.round(v))).toString(16);
        return h.length === 1 ? '0' + h : h;
      };
      return ('#' + to2(rgb[0]) + to2(rgb[1]) + to2(rgb[2])).toUpperCase();
    }

    function resolveThemeNativeMiniBadgeColors(tintKey, profile) {
      var prof = profile || { id: 'obsidian-dark', isLight: false, isMono: false, accent: 'follow', primaryHex: '#669DF6' };
      var kitId = MINI_BADGE_THEME_SUBSTRATES[prof.id] ? prof.id : prof.isLight ? 'crystal-light' : 'obsidian-dark';
      var sub = MINI_BADGE_THEME_SUBSTRATES[kitId];

      if (prof.isMono || prof.accent === 'mono') {
        var monoFg = prof.isLight
          ? kitId === 'alabaster-light'
            ? '#3B352E'
            : '#334155'
          : kitId === 'warm-dark'
          ? '#CFC8BE'
          : '#C8CDD6';
        return {
          bg: rgba255Css(sub.surfaceRgb, sub.surfaceBaseAlpha + 0.012),
          fg: monoFg,
          border: rgba255Css(sub.borderRgb, sub.borderAlpha),
        };
      }

      var soulEntry = MINI_BADGE_SOUL_HEX[tintKey] || MINI_BADGE_SOUL_HEX.fallback;
      var soulHex = prof.isLight ? soulEntry.light : soulEntry.dark;
      var soulRgb = parseHexRgb255(soulHex, sub.fgRgb);

      var harmonyRgb = soulRgb;
      var acc = String(prof.accent || 'follow');
      if (acc === 'cobalt' || acc === 'iris' || acc === 'amber') {
        var hostAccRgb = parseHexRgb255(prof.primaryHex, soulRgb);
        harmonyRgb = lerpRgb255(hostAccRgb, soulRgb, 0.25);
      } else if (kitId === 'warm-dark' && tintKey === 'orchestrator') {
        harmonyRgb = [228, 182, 98];
      }

      var bgRgb = lerpRgb255(sub.surfaceRgb, harmonyRgb, 0.62);
      var borderRgb = lerpRgb255(sub.borderRgb, harmonyRgb, sub.borderTintMix);
      var fgRgb = lerpRgb255(sub.fgRgb, harmonyRgb, sub.fgTintMix);

      return {
        bg: rgba255Css(bgRgb, sub.tintSurfaceAlpha),
        fg: rgb255ToHex(fgRgb),
        border: rgba255Css(borderRgb, sub.borderAlpha + 0.04),
      };
    }

    /* V12 2026Q4 Authoritative Public Raw Benchmark Registry */
    var BENCHMARK_SOURCE_CITATION =
      'Artificial Analysis v5.0 · Terminal-Bench · SWE-bench (2026Q4)';
    var BENCHMARK_SOURCE_CITATION_SHORT = 'AA v5 · TermBench · SWE-bench (2026Q4)';

    var RADAR_AXES = [
      { key: 'aa', zh: 'AA v5', en: 'AA v5', vertexZh: '推理', vertexEn: 'AA' },
      { key: 'term', zh: 'TermBench', en: 'TermBench', vertexZh: '终端', vertexEn: 'Term' },
      { key: 'sci', zh: 'HLE-D', en: 'HLE-D', vertexZh: '科学', vertexEn: 'Sci' },
      { key: 'swe', zh: 'SWE-Pro', en: 'SWE-Pro', vertexZh: '工程', vertexEn: 'SWE' },
      { key: 'tps', zh: '吞吐极速', en: 'Velocity', vertexZh: '极速', vertexEn: 'Speed' },
    ];

    var BENCHMARK_CEILINGS = {
      aa: 100,
      term: 100,
      'HLE-D': 100,
      'GPQA-D': 100,
      'MMLU-Pro': 100,
      'SWE-Pro': 100,
      AutoBench: 100,
      DeepSWE: 100,
      'SWE-Ver': 100,
      'SWE-Verified': 100,
      tps: 400,
    };

    var BENCHMARK_2026Q4_DB = {
      10: {
        sciName: 'HLE-D',
        sweName: 'AutoBench',
        tps: 110,
        tiers: {
          low: { aa: 47, term: 32.8, sci: 54.2, swe: 64.0 },
          medium: { aa: 55, term: 51.4, sci: 62.8, swe: 72.5 },
          high: { aa: 60, term: 61.9, sci: 68.4, swe: 77.8 },
          xhigh: { aa: 61, term: 63.6, sci: 71.3, swe: 79.3 },
        },
        defaultTier: 'high',
      },
      6: {
        sciName: 'HLE-D',
        sweName: 'SWE-Pro',
        tps: 68,
        tiers: {
          low: { aa: 50, term: 46.5, sci: 55.0, swe: 74.0 },
          medium: { aa: 56, term: 58.4, sci: 63.5, swe: 80.6 },
          high: { aa: 60, term: 65.2, sci: 69.1, swe: 84.5 },
        },
        defaultTier: 'high',
      },
      18: {
        sciName: 'HLE-D',
        sweName: 'AutoBench',
        tps: 82,
        tiers: {
          low: { aa: 42, term: 44.0, sci: 45.0, swe: 62.0 },
          medium: { aa: 47, term: 57.1, sci: 52.4, swe: 69.5 },
          high: { aa: 50, term: 55.1, sci: 56.7, swe: 72.4 },
        },
        defaultTier: 'high',
      },
      1: {
        sciName: 'HLE-D',
        sweName: 'AutoBench',
        tps: 168,
        tiers: {
          low: { aa: 38, term: 18.5, sci: 32.2, swe: 60.5 },
          medium: { aa: 46, term: 41.2, sci: 46.5, swe: 68.4 },
          high: { aa: 51, term: 54.0, sci: 54.6, swe: 74.2 },
          xhigh: { aa: 54, term: 53.5, sci: 58.8, swe: 76.1 },
        },
        defaultTier: 'high',
      },
      'claude-opus': {
        sciName: 'GPQA-D',
        sweName: 'SWE-Pro',
        tps: 54,
        tiers: {
          low: { aa: 51, term: 54.2, sci: 86.4, swe: 79.5 },
          medium: { aa: 57, term: 61.5, sci: 91.2, swe: 85.8 },
          high: { aa: 60, term: 66.4, sci: 93.9, swe: 89.9 },
        },
        defaultTier: 'high',
      },
      'claude-sonnet': {
        sciName: 'GPQA-D',
        sweName: 'SWE-Pro',
        tps: 88,
        tiers: {
          low: { aa: 46, term: 53.0, sci: 85.0, swe: 71.2 },
          medium: { aa: 52, term: 61.8, sci: 90.8, swe: 77.4 },
          high: { aa: 56, term: 70.6, sci: 94.1, swe: 81.3 },
        },
        defaultTier: 'high',
      },
      flash: {
        sciName: 'GPQA-D',
        sweName: 'DeepSWE',
        tps: 215,
        tiers: {
          low: { aa: 25, term: 14.2, sci: 84.0, swe: 64.2 },
          medium: { aa: 28, term: 17.5, sci: 91.5, swe: 70.1 },
          high: { aa: 31, term: 19.7, sci: 95.3, swe: 73.7 },
        },
        defaultTier: 'high',
      },
      'gpt-oss': {
        sciName: 'MMLU-Pro',
        sweName: 'SWE-Verified',
        tps: 135,
        tiers: {
          low: { aa: 44, term: 31.4, sci: 79.2, swe: 33.6 },
          medium: { aa: 44, term: 31.4, sci: 79.2, swe: 33.6 },
          high: { aa: 44, term: 31.4, sci: 79.2, swe: 33.6 },
        },
        defaultTier: 'high',
      },
    };

    var ELEMENT_SPEC_PROFILES = {
      1: {
        badge: '01 · H · AGILE',
        accentHex: '#38BDF8',
        secondaryHex: '#7DD3FC',
        accentHexLight: '#0284C7',
        secondaryHexLight: '#0EA5E9',
        glowRgba: 'rgba(56, 189, 248, 0.28)',
        roleTag: 'HIGH-THROUGHPUT',
        switchSpecZh: 'Sky-Ice Crystal',
        switchSpecEn: 'Sky-Ice Crystal',
        taglineZh: '第 1 族活泼非金属 · 轻量疾速高吞吐并发推理核',
        taglineEn: 'Group 1 Reactive Nonmetal · Agile High-Throughput Reasoning Core',
        scenesZh: ['高频检索', '512K 并发', '极速响应'],
        scenesEn: ['Fast Search', '512K Shard', 'Low Latency'],
      },
      6: {
        badge: '06 · C · PRO',
        accentHex: '#3B82F6',
        secondaryHex: '#67E8F9',
        accentHexLight: '#1D4ED8',
        secondaryHexLight: '#0284C7',
        glowRgba: 'rgba(59, 130, 246, 0.30)',
        roleTag: 'COBALT · PRO',
        switchSpecZh: 'Cobalt Diamond Prism',
        switchSpecEn: 'Cobalt Diamond Prism',
        taglineZh: '第 14 族四价碳基核心 · 旗舰深度合成与复杂工程主力',
        taglineEn: 'Group 14 Tetravalent Carbon · Flagship Deep Synthesis & Architecture',
        scenesZh: ['深度推理', '512K 架构', '代码主力'],
        scenesEn: ['Reasoning', '512K Arch', 'Code Pro'],
      },
      10: {
        badge: '10 · Ne · FLOW',
        accentHex: '#FF6B4A',
        secondaryHex: '#FFB347',
        accentHexLight: '#EA580C',
        secondaryHexLight: '#D97706',
        glowRgba: 'rgba(255, 107, 74, 0.30)',
        roleTag: 'CORAL · FLOW',
        switchSpecZh: 'Coral-Gold Glass',
        switchSpecEn: 'Coral-Gold Glass',
        taglineZh: '第 18 族稀有气体 · 低延迟流式多模态与创意前端核',
        taglineEn: 'Group 18 Noble Gas · Luminous Low-Latency Multimodal & UI Craft',
        scenesZh: ['流式编码', '多模态', '创意前沿'],
        scenesEn: ['Live Coding', 'Multimodal', 'UI Craft'],
      },
      18: {
        badge: '18 · Ar · PRO',
        accentHex: '#7C5CFF',
        secondaryHex: '#4F7CFF',
        accentHexLight: '#6D28D9',
        secondaryHexLight: '#4338CA',
        glowRgba: 'rgba(124, 92, 255, 0.30)',
        roleTag: 'INDIGO · QA',
        switchSpecZh: 'Indigo-Violet Prism',
        switchSpecEn: 'Indigo-Violet Prism',
        taglineZh: '第 18 族稀有气体 · 高审美多模态视觉质检与精密分析核',
        taglineEn: 'Group 18 Noble Gas · High-Aesthetic Visual QA & Balanced Precision',
        scenesZh: ['视觉验证', '512K 审校', '精密分析'],
        scenesEn: ['Visual QA', '512K Audit', 'Precision'],
      },
      fallback: {
        badge: 'ELEMENT · SERIES',
        accentHex: '#60A5FA',
        secondaryHex: '#38BDF8',
        accentHexLight: '#2563EB',
        secondaryHexLight: '#0284C7',
        glowRgba: 'rgba(96, 165, 250, 0.24)',
        roleTag: 'ELEMENT CORE',
        switchSpecZh: 'Crystal Prism',
        switchSpecEn: 'Crystal Prism',
        taglineZh: 'Google 化学元素直连序列 · 原生全模态长窗口推理核',
        taglineEn: 'Google Chemical Element Series · Native Long-Context Core',
        scenesZh: ['通用推理', '代码生成', '512K 长窗'],
        scenesEn: ['Reasoning', 'Code Gen', '512K Ctx'],
      },
    };

    var AUX_MODEL_PRESETS = [
      {
        id: 'orchestrator',
        oledAuxId: 'orchestrator',
        miniKey: 'orchestrator',
        shortLabel: 'Orch',
        subLabel: 'LATCH',
        badgeCode: 'ORCH',
        defaultTitle: 'Orchestrator',
        roleTag: 'DUAL-CORE',
        accentHex: '#8B5CF6',
        accentHexLight: '#6D28D9',
        secondaryHex: '#F5B942',
        secondaryHexLight: '#B45309',
        glowRgba: 'rgba(139, 92, 246, 0.32)',
        taglineZh: '星云紫蓝×暖金自锁编排开关 · 主核规划 + 1H 高速卸载',
        taglineEn: 'Dual-Core Latching Mode Switch · Planner Core + 1H Offload',
        scenesZh: ['双核规划', '512K 路由', '1H 卸载'],
        scenesEn: ['Dual-Core', '512K Route', '1H Offload'],
      },
      {
        id: 'flash',
        oledAuxId: 'flash',
        miniKey: 'flash',
        shortLabel: 'Flash',
        subLabel: '3.8',
        badgeCode: 'FLASH',
        defaultTitle: 'Gemini 3.8 Flash',
        roleTag: 'HYPER-SPEED',
        accentHex: '#00D4FF',
        accentHexLight: '#0284C7',
        secondaryHex: '#67E8F9',
        secondaryHexLight: '#0891B2',
        glowRgba: 'rgba(0, 212, 255, 0.30)',
        taglineZh: '电光青蓝亚秒级响应核 · 大规模代码检索与高频分诊主力',
        taglineEn: 'Sub-Second Hyper-Velocity Core · Rapid Codebase Exploration & Triage',
        scenesZh: ['极速检索', '日志初筛', '高频并发'],
        scenesEn: ['Fast Search', 'Log Triage', 'Parallel'],
      },
      {
        id: 'claude-opus',
        oledAuxId: 'claude',
        miniKey: 'claude',
        shortLabel: 'Opus',
        subLabel: '5.5',
        badgeCode: 'OPUS',
        defaultTitle: 'Claude Opus 5.5',
        roleTag: 'ARTISAN · DEEP',
        accentHex: '#E07A48',
        accentHexLight: '#C25929',
        secondaryHex: '#F4A261',
        secondaryHexLight: '#B45309',
        glowRgba: 'rgba(224, 122, 72, 0.30)',
        taglineZh: 'Anthropic 陶土暖珀晶体旗舰 · 深度审计、架构思辨与细腻写作核',
        taglineEn: 'Flagship Artisan Reasoning · Deep Code Audit & Nuanced Synthesis',
        scenesZh: ['深度审阅', '架构思辨', '精工写作'],
        scenesEn: ['Code Audit', 'Deep Debug', 'Craft'],
      },
      {
        id: 'claude-sonnet',
        oledAuxId: 'claude',
        miniKey: 'claude',
        shortLabel: 'Sonnet',
        subLabel: '5.5',
        badgeCode: 'SONNET',
        defaultTitle: 'Claude Sonnet 5.5',
        roleTag: 'AGILE · CODE',
        accentHex: '#D97742',
        accentHexLight: '#B45309',
        secondaryHex: '#F4B26A',
        secondaryHexLight: '#D97706',
        glowRgba: 'rgba(217, 119, 66, 0.28)',
        taglineZh: 'Anthropic 陶土暖珀敏捷编码核 · 高频组件构建与工具链协同主力',
        taglineEn: 'Balanced Agile Coding Core · Rapid UI Engineering & Tool Use',
        scenesZh: ['前端精工', '敏捷迭代', '工具协同'],
        scenesEn: ['UI Craft', 'Fast Build', 'Tool Use'],
      },
      {
        id: 'gpt-oss',
        oledAuxId: 'gpt',
        miniKey: 'gpt',
        shortLabel: 'GPT',
        subLabel: '120B',
        badgeCode: 'GPT',
        defaultTitle: 'GPT-OSS 120B',
        roleTag: 'MATRIX · LOGIC',
        accentHex: '#4FD1C5',
        accentHexLight: '#0F766E',
        secondaryHex: '#99F6E4',
        secondaryHexLight: '#0D9488',
        glowRgba: 'rgba(79, 209, 197, 0.28)',
        taglineZh: '极简银青冰薄荷逻辑矩阵推理核 · 后端逻辑交叉核验与开放权重推理',
        taglineEn: 'Silver-Mint Logic Matrix · Backend Cross-Verification & Math',
        scenesZh: ['算法推演', '后端盲审', '逻辑校验'],
        scenesEn: ['Algorithms', 'Audit', 'Logic Check'],
      },
      {
        id: 'blind',
        oledAuxId: 'standby',
        miniKey: 'fallback',
        shortLabel: '—',
        subLabel: 'LOCK',
        badgeCode: 'AUX',
        defaultTitle: 'Aux Macro Slot — Reserved',
        roleTag: 'RESERVED',
        accentHex: '#64748B',
        accentHexLight: '#475569',
        secondaryHex: '#475569',
        secondaryHexLight: '#334155',
        glowRgba: 'rgba(100, 116, 139, 0.22)',
        taglineZh: '定制 CNC 铝合金 2x3 副盘预留扩展键位 · 暗刻阳极盲键',
        taglineEn: 'Bespoke CNC 2x3 Aux Macro Pad Reserved Anodized Blind Keycap',
        scenesZh: ['扩展席位', '暗刻盲键', 'AUX-06'],
        scenesEn: ['Reserved', 'Blind Cap', 'AUX-06'],
      },
    ];

    function normalizeZhEffortWord(word) {
      if (word === '超高' || word === '极高' || word === '超深') return 'xhigh';
      if (word === '中' || word === '中等' || word === '中思考') return 'medium';
      if (word === '低' || word === '低思考' || word === '极低' || word === '最低') return 'low';
      if (word === '关闭') return 'off';
      if (word === '自动') return 'auto';
      return 'high';
    }

    function normalizeEnEffortWord(word) {
      var w = String(word || '').toLowerCase();
      if (w === 'extra') return 'xhigh';
      if (w === 'med') return 'medium';
      return w;
    }

    function stripEffortSuffixFromLabel(rawLabel) {
      var clean = String(rawLabel || '').replace(/^.*?\bcurrent:\s*/i, '').trim();
      var effort = '';
      var hasExplicit = false;
      var zhM = ZH_EFFORT_PAREN_RE.exec(clean);
      if (zhM) {
        effort = normalizeZhEffortWord(zhM[1]);
        clean = clean.slice(0, zhM.index).trim();
        hasExplicit = true;
      } else {
        var enM = EN_EFFORT_PAREN_RE.exec(clean);
        if (enM) {
          effort = normalizeEnEffortWord(enM[1]);
          clean = clean.slice(0, enM.index).trim();
          hasExplicit = true;
        } else {
          var bareEn = /\s+(extra\s+high|xhigh|extra|max|high|medium|med|low|minimal|off)\s*$/i.exec(clean);
          if (bareEn) {
            var rEff = bareEn[1].toLowerCase().replace(/\s+/g, '');
            effort = rEff === 'extrahigh' ? 'xhigh' : normalizeEnEffortWord(rEff);
            clean = clean.slice(0, bareEn.index).trim();
            hasExplicit = true;
          } else {
            var bareZh =
              /\s+(超高思考|极高思考|高思考|中等思考|中思考|低思考|极低思考|最低思考|超深|超高|极高|中等|极低|最低|自动|关闭|高|中|低)\s*$/.exec(
                clean
              );
            if (bareZh) {
              effort = normalizeZhEffortWord(bareZh[1].replace(/思考$/, ''));
              clean = clean.slice(0, bareZh.index).trim();
              hasExplicit = true;
            }
          }
        }
      }
      return {
        baseName: clean || String(rawLabel || '').trim(),
        effort: effort && EFFORT_LABELS[effort] ? effort : '',
        hasExplicitEffort: hasExplicit,
      };
    }

    /**
     * Parse a raw model label or host modelOption into a Google chemical element descriptor.
     * Strictly rejects Orchestrator, Flash, Claude, GPT/OpenAI/Codex, and custom models.
     */
    function parseElementModelLabel(input) {
      if (!input) return null;
      var rawLabel = '';
      var modelId = '';
      if (typeof input === 'string') {
        rawLabel = input.trim();
      } else if (typeof input === 'object') {
        if (input.isCustom) return null;
        rawLabel = typeof input.label === 'string' ? input.label.trim() : '';
        modelId = typeof input.modelId === 'string' ? input.modelId.trim() : '';
      }
      if (!rawLabel) return null;
      if (EXCLUDED_FAMILY_RE.test(rawLabel) || (modelId && EXCLUDED_FAMILY_RE.test(modelId))) {
        return null;
      }

      var baseName = rawLabel.replace(/^.*?\bcurrent:\s*/i, '').trim();
      var effort = '';
      var hasExplicitEffort = false;

      var zhMatch = ZH_EFFORT_PAREN_RE.exec(baseName);
      if (zhMatch) {
        effort = normalizeZhEffortWord(zhMatch[1]);
        baseName = baseName.slice(0, zhMatch.index).trim();
        hasExplicitEffort = true;
      } else {
        var enMatch = EN_EFFORT_PAREN_RE.exec(baseName);
        if (enMatch) {
          effort = normalizeEnEffortWord(enMatch[1]);
          baseName = baseName.slice(0, enMatch.index).trim();
          hasExplicitEffort = true;
        } else {
          var bareEnMatch = /\s+(extra\s+high|xhigh|extra|max|high|medium|med|low|minimal|off)\s*$/i.exec(baseName);
          if (bareEnMatch) {
            var rawEff = bareEnMatch[1].toLowerCase().replace(/\s+/g, '');
            effort = rawEff === 'extrahigh' ? 'xhigh' : normalizeEnEffortWord(rawEff);
            baseName = baseName.slice(0, bareEnMatch.index).trim();
            hasExplicitEffort = true;
          } else {
            var bareZhMatch =
              /\s+(超高思考|极高思考|高思考|中等思考|中思考|低思考|极低思考|最低思考|超深|超高|极高|中等|极低|最低|自动|关闭|高|中|低)\s*$/.exec(
                baseName
              );
            if (bareZhMatch) {
              effort = normalizeZhEffortWord(bareZhMatch[1].replace(/思考$/, ''));
              baseName = baseName.slice(0, bareZhMatch.index).trim();
              hasExplicitEffort = true;
            }
          }
        }
      }

      if (!baseName || EXCLUDED_FAMILY_RE.test(baseName)) return null;
      if (effort === 'auto') return null;

      var tokens = baseName
        .replace(/[^a-zA-Z0-9.]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
      if (!tokens.length) return null;

      var hasGooglePrefix = /\b(?:gemini|google)\b/i.test(baseName) || /\bgemini\b/i.test(modelId);
      if (!hasGooglePrefix) return null;

      var matchedElement = null;
      for (var i = tokens.length - 1; i >= 0; i -= 1) {
        var tok = tokens[i].toLowerCase();
        if (tok === 'gemini' || tok === 'google') continue;
        if (/^\d+(?:\.\d+)*$/.test(tok)) continue;
        var elHit = ELEMENT_BY_NAME.get(tok);
        if (elHit) {
          matchedElement = elHit;
          break;
        }
        return null;
      }

      if (!matchedElement) return null;
      var normEffort = effort && EFFORT_LABELS[effort] ? effort : 'medium';
      var slot = SLOT_BY_Z.get(matchedElement.slotZ) || matchedElement;

      return {
        z: matchedElement.z,
        slotZ: slot.z,
        symbol: slot.symbol,
        elementSymbol: matchedElement.symbol,
        name: slot.name,
        elementName: matchedElement.name,
        zh: slot.zh,
        mass: slot.mass,
        group: slot.group,
        baseName: baseName,
        effort: normEffort,
        effortLabel: hasExplicitEffort ? EFFORT_LABELS[normEffort] || normEffort : 'Default',
        hasExplicitEffort: hasExplicitEffort,
      };
    }

    /**
     * Match & aggregate Google chemical element models from host `modelOptions` (and optional `effortIndex`).
     * Returns a sorted Array of matched element entries, augmented with `.byZ` and `.bySymbol` Maps.
     */
    function matchGoogleElementModels(modelOptions, effortIndex) {
      var grouped = new Map();

      function ingestOption(opt, forcedEffort) {
        if (!opt) return;
        var optionObj = typeof opt === 'string' ? { label: opt, value: opt } : opt;
        if (typeof optionObj.label !== 'string') return;
        var parsed = parseElementModelLabel(optionObj);
        if (!parsed) return;

        var eff = forcedEffort ? normalizeEnEffortWord(forcedEffort) : parsed.effort;
        if (!EFFORT_LABELS[eff]) eff = parsed.effort || 'medium';

        var entry = grouped.get(parsed.slotZ);
        if (!entry) {
          var slot = SLOT_BY_Z.get(parsed.slotZ);
          entry = {
            z: parsed.z,
            slotZ: parsed.slotZ,
            symbol: slot ? slot.symbol : parsed.symbol,
            name: parsed.elementName || parsed.name,
            zh: slot ? slot.zh : parsed.zh,
            mass: slot ? slot.mass : parsed.mass,
            group: slot ? slot.group : parsed.group,
            baseName: parsed.baseName,
            _byEffort: new Map(),
          };
          grouped.set(parsed.slotZ, entry);
        }
        if (!entry._byEffort.has(eff)) {
          entry._byEffort.set(eff, {
            effort: eff,
            label: parsed.hasExplicitEffort || forcedEffort ? EFFORT_LABELS[eff] || eff : 'Default',
            option: optionObj,
            modelOption: optionObj,
          });
        }
      }

      if (Array.isArray(modelOptions)) {
        for (var i = 0; i < modelOptions.length; i += 1) {
          ingestOption(modelOptions[i], '');
        }
      }

      if (effortIndex instanceof Map) {
        effortIndex.forEach(function (innerMap) {
          if (!(innerMap instanceof Map)) return;
          innerMap.forEach(function (opt, effKey) {
            ingestOption(opt, String(effKey || ''));
          });
        });
      }

      var result = [];
      var byZ = new Map();
      var bySymbol = new Map();

      var sortedKeys = Array.from(grouped.keys()).sort(function (a, b) {
        return a - b;
      });

      for (var k = 0; k < sortedKeys.length; k += 1) {
        var slotZ = sortedKeys[k];
        var raw = grouped.get(slotZ);
        var levels = [];
        for (var ei = 0; ei < EFFORT_ORDER.length; ei += 1) {
          var ek = EFFORT_ORDER[ei];
          if (raw._byEffort.has(ek)) {
            levels.push(raw._byEffort.get(ek));
          }
        }
        var finalized = {
          z: raw.z,
          slotZ: raw.slotZ,
          symbol: raw.symbol,
          name: raw.name,
          elementName: raw.name,
          zh: raw.zh,
          mass: raw.mass,
          group: raw.group,
          baseName: raw.baseName,
          levels: levels,
          defaultOption: levels.length ? levels[levels.length - 1].option : null,
        };
        result.push(finalized);
        byZ.set(slotZ, finalized);
        bySymbol.set(finalized.symbol, finalized);
      }

      Object.defineProperty(result, 'byZ', { value: byZ, enumerable: false });
      Object.defineProperty(result, 'bySymbol', { value: bySymbol, enumerable: false });
      return result;
    }

    /**
     * Resolve 2026Q4 public benchmark metrics for a known model key.
     * Unknown / unbenchmarked models strictly return `{ isKnownBenchmark: false, scores: null }`
     * and NEVER fall back to Carbon (6) or GPT-OSS scores.
     */
    function resolveBenchmarkMetrics(benchKey, effortCode, zh, isAvailable) {
      var useZh = Boolean(zh);
      var normEff = String(effortCode || '').toLowerCase();

      if (isAvailable === false) {
        return {
          isKnownBenchmark: false,
          scores: null,
          ratios: null,
          rawValues: null,
          rows: [],
          compactText: useZh ? '未开放席位' : 'Locked Slot',
          effort: normEff,
          isAvailable: false,
        };
      }

      var hasRecord =
        benchKey !== undefined &&
        benchKey !== null &&
        Object.prototype.hasOwnProperty.call(BENCHMARK_2026Q4_DB, benchKey);
      var rec = hasRecord ? BENCHMARK_2026Q4_DB[benchKey] : null;
      if (!rec) {
        return {
          isKnownBenchmark: false,
          scores: null,
          ratios: null,
          rawValues: null,
          rows: [],
          compactText: useZh ? '暂无权威跑分数据' : 'No Benchmark Data',
          effort: normEff,
          isAvailable: true,
        };
      }

      if (normEff === 'max' || normEff === 'extra') normEff = 'xhigh';
      if (normEff === 'minimal' || normEff === 'off') normEff = 'low';
      var tier =
        rec.tiers[normEff] ||
        (normEff === 'xhigh' && rec.tiers.high) ||
        rec.tiers[rec.defaultTier] ||
        rec.tiers.high ||
        rec.tiers.medium;

      var sciCeil = BENCHMARK_CEILINGS[rec.sciName] || 100;
      var sweCeil = BENCHMARK_CEILINGS[rec.sweName] || 100;
      var r0 = Math.max(0.06, Math.min(1.0, tier.aa / BENCHMARK_CEILINGS.aa));
      var r1 = Math.max(0.06, Math.min(1.0, tier.term / BENCHMARK_CEILINGS.term));
      var r2 = Math.max(0.06, Math.min(1.0, tier.sci / sciCeil));
      var r3 = Math.max(0.06, Math.min(1.0, tier.swe / sweCeil));
      var r4 = Math.max(0.06, Math.min(1.0, rec.tps / BENCHMARK_CEILINGS.tps));

      var sweDisplayLbl = rec.sweName === 'SWE-Verified' ? 'SWE-Ver' : rec.sweName;
      var aaStr = String(tier.aa);
      var termStr = tier.term.toFixed(1) + '%';
      var sciStr = tier.sci.toFixed(1) + '%';
      var sweStr = tier.swe.toFixed(1) + '%';
      var tpsStr = rec.tps + ' tok/s';
      var scoresArr = [r0, r1, r2, r3, r4];

      return {
        isKnownBenchmark: true,
        scores: scoresArr,
        ratios: scoresArr.slice(),
        rawValues: [tier.aa, tier.term, tier.sci, tier.swe, rec.tps],
        rows: [
          { label: 'AA v5', valText: aaStr, fillPct: Math.round(r0 * 100), raw: tier.aa, unit: 'int' },
          { label: 'TermBench', valText: termStr, fillPct: Math.round(r1 * 100), raw: tier.term, unit: 'pct' },
          { label: rec.sciName, valText: sciStr, fillPct: Math.round(r2 * 100), raw: tier.sci, unit: 'pct' },
          { label: sweDisplayLbl, valText: sweStr, fillPct: Math.round(r3 * 100), raw: tier.swe, unit: 'pct' },
          { label: useZh ? '吞吐速率' : 'Velocity', valText: tpsStr, fillPct: Math.round(r4 * 100), raw: rec.tps, unit: 'tps' },
        ],
        compactText: 'AA ' + aaStr + ' · Term ' + termStr + ' · ' + tpsStr,
        effort: normEff || rec.defaultTier,
        isAvailable: true,
      };
    }

    function readNativeOptionDescription(optionObj) {
      if (!optionObj || typeof optionObj !== 'object') return '';
      var cand =
        typeof optionObj.description === 'string'
          ? optionObj.description
          : typeof optionObj.subtitle === 'string'
          ? optionObj.subtitle
          : typeof optionObj.detail === 'string'
          ? optionObj.detail
          : '';
      return cand.trim();
    }

    function buildNeutralAuxPreset(id, baseName, shortLabel, subLabel, badgeCode, nativeDesc, styleHint) {
      var title = baseName || shortLabel || 'Native Model';
      var desc = nativeDesc ? String(nativeDesc).trim() : '';
      var isClaudeFamily = styleHint === 'claude';
      return {
        id: id,
        oledAuxId: isClaudeFamily ? 'claude' : 'standby',
        miniKey: isClaudeFamily ? 'claude' : 'fallback',
        shortLabel: shortLabel || 'Aux',
        subLabel: subLabel || 'EXT',
        badgeCode: badgeCode || 'AUX',
        defaultTitle: title,
        roleTag: isClaudeFamily ? 'CLAUDE · NATIVE' : 'NATIVE · MODEL',
        accentHex: isClaudeFamily ? '#D97742' : '#8EA4C8',
        accentHexLight: isClaudeFamily ? '#B45309' : '#475569',
        secondaryHex: isClaudeFamily ? '#F4B26A' : '#A5B4FC',
        secondaryHexLight: isClaudeFamily ? '#D97706' : '#64748B',
        glowRgba: isClaudeFamily ? 'rgba(217, 119, 66, 0.24)' : 'rgba(142, 164, 200, 0.24)',
        taglineZh: desc || title + ' · 原生模型配置（暂无 2026Q4 基准跑分）',
        taglineEn: desc || title + ' · Native model configuration (no benchmark data)',
        scenesZh: ['原生模型', '推理档位', '扩展席位'],
        scenesEn: ['Native', 'Thinking', 'Ext Slot'],
      };
    }

    function extractShortToken(baseName) {
      var cleanShort = String(baseName || '')
        .replace(/[^A-Za-z0-9]+/g, ' ')
        .trim()
        .split(/\s+/)[0] || 'Aux';
      if (cleanShort.length > 6) cleanShort = cleanShort.slice(0, 6);
      return cleanShort;
    }

    function extractSubVersionToken(baseName) {
      var mSize = /\b(\d+[bBmM])\b/.exec(baseName);
      if (mSize) return mSize[1].toUpperCase();
      var mVer = /\b([vVrR]?\d+(?:\.\d+)?)\b/.exec(baseName);
      if (mVer) return mVer[1].toUpperCase();
      return 'EXT';
    }

    /**
     * Classify a non-element host model option without ever borrowing GPT-OSS preset/scores
     * for unknown or unbenchmarked models.
     */
    function classifyNonElementOption(optionObj, forcedEffortKey) {
      var opt = typeof optionObj === 'string' ? { label: optionObj, value: optionObj } : optionObj || {};
      var rawLabel = typeof opt.label === 'string' ? opt.label.trim() : '';
      var modelId = typeof opt.modelId === 'string' ? opt.modelId.trim() : '';
      var nativeDesc = readNativeOptionDescription(opt);
      var hay = (rawLabel + ' ' + modelId).toLowerCase();

      if (/orchestrator|编排|调度器/.test(hay)) {
        var isVariant = /\(/.test(rawLabel);
        return {
          groupKey: 'orchestrator',
          priority: 0,
          preset: AUX_MODEL_PRESETS[0],
          baseName: 'Orchestrator',
          nativeDescription: nativeDesc,
          variantEffort: '',
          variantLabel: '',
          preferAsDefault: !isVariant,
          isKnownBenchmark: false,
        };
      }

      var stripped = stripEffortSuffixFromLabel(rawLabel);
      var effResolved = forcedEffortKey ? normalizeEnEffortWord(forcedEffortKey) : stripped.effort;
      var hasExp = Boolean(forcedEffortKey || stripped.hasExplicitEffort);
      if (!EFFORT_LABELS[effResolved]) effResolved = '';

      if (/\bflash\b/.test(hay)) {
        var verFlash = /\b(\d+\.\d+)\b/.exec(stripped.baseName);
        var fEff = effResolved || 'high';
        return {
          groupKey: 'flash',
          priority: 1,
          preset: AUX_MODEL_PRESETS[1],
          baseName: stripped.baseName,
          nativeDescription: nativeDesc,
          subLabelOverride: verFlash ? verFlash[1] : 'FAST',
          variantEffort: fEff,
          variantLabel: hasExp ? EFFORT_LABELS[fEff] || fEff : 'Adaptive',
          preferAsDefault: !hasExp || fEff === 'high',
          isKnownBenchmark: true,
        };
      }

      if (/\bopus\b/.test(hay)) {
        var verOpus = /\b(\d+(?:\.\d+)?)\b/.exec(stripped.baseName);
        var oEff = effResolved || 'high';
        return {
          groupKey: 'claude-opus',
          priority: 2,
          preset: AUX_MODEL_PRESETS[2],
          baseName: stripped.baseName,
          nativeDescription: nativeDesc,
          subLabelOverride: verOpus ? verOpus[1] : 'DEEP',
          variantEffort: oEff,
          variantLabel: hasExp ? EFFORT_LABELS[oEff] || oEff : 'High',
          preferAsDefault: !hasExp || oEff === 'high',
          isKnownBenchmark: true,
        };
      }

      if (/\bsonnet\b/.test(hay)) {
        var verSonnet = /\b(\d+(?:\.\d+)?)\b/.exec(stripped.baseName);
        var sEff = effResolved || 'high';
        return {
          groupKey: 'claude-sonnet',
          priority: 3,
          preset: AUX_MODEL_PRESETS[3],
          baseName: stripped.baseName,
          nativeDescription: nativeDesc,
          shortLabelOverride: 'Sonnet',
          badgeCodeOverride: 'SONNET',
          subLabelOverride: verSonnet ? verSonnet[1] : 'CODE',
          variantEffort: sEff,
          variantLabel: hasExp ? EFFORT_LABELS[sEff] || sEff : 'Adaptive',
          preferAsDefault: !hasExp || sEff === 'high',
          isKnownBenchmark: true,
        };
      }

      if (/\b(?:haiku|claude|anthropic)\b/.test(hay)) {
        var isHaiku = /\bhaiku\b/.test(hay);
        var clShort = isHaiku ? 'Haiku' : 'Claude';
        var clBadge = isHaiku ? 'HAIKU' : 'CLAUDE';
        var clSub = extractSubVersionToken(stripped.baseName);
        var clEff = effResolved || 'high';
        var clGroup = isHaiku ? 'claude-haiku' : 'custom:' + stripped.baseName.toLowerCase();
        return {
          groupKey: clGroup,
          priority: isHaiku ? 3.5 : 3.7,
          preset: buildNeutralAuxPreset(clGroup, stripped.baseName, clShort, clSub, clBadge, nativeDesc, 'claude'),
          baseName: stripped.baseName,
          nativeDescription: nativeDesc,
          shortLabelOverride: clShort,
          badgeCodeOverride: clBadge,
          subLabelOverride: clSub,
          variantEffort: clEff,
          variantLabel: hasExp ? EFFORT_LABELS[clEff] || clEff : 'Default',
          preferAsDefault: !hasExp || clEff === 'high',
          isKnownBenchmark: false,
        };
      }

      if (/\bgpt[-_\s]?oss\b/.test(hay)) {
        var subGpt = /\b(\d+[bB])\b/.exec(stripped.baseName);
        var gEff = effResolved || 'medium';
        return {
          groupKey: 'gpt-oss',
          priority: 4,
          preset: AUX_MODEL_PRESETS[4],
          baseName: stripped.baseName,
          nativeDescription: nativeDesc,
          shortLabelOverride: 'GPT',
          badgeCodeOverride: 'GPT',
          subLabelOverride: subGpt ? subGpt[1].toUpperCase() : 'OSS',
          variantEffort: gEff,
          variantLabel: hasExp ? EFFORT_LABELS[gEff] || gEff : 'Adaptive',
          preferAsDefault: !hasExp || gEff === 'high' || gEff === 'medium',
          isKnownBenchmark: true,
        };
      }

      var cleanShort = extractShortToken(stripped.baseName);
      var cleanSub = extractSubVersionToken(stripped.baseName);
      var cleanBadge = cleanShort.toUpperCase();
      var customKey = 'custom:' + stripped.baseName.toLowerCase();
      var cEff = effResolved || 'high';
      return {
        groupKey: customKey,
        priority: 5,
        preset: buildNeutralAuxPreset(customKey, stripped.baseName, cleanShort, cleanSub, cleanBadge, nativeDesc, ''),
        baseName: stripped.baseName,
        nativeDescription: nativeDesc,
        shortLabelOverride: cleanShort,
        badgeCodeOverride: cleanBadge,
        subLabelOverride: cleanSub,
        variantEffort: cEff,
        variantLabel: hasExp ? EFFORT_LABELS[cEff] || cEff : 'Default',
        preferAsDefault: true,
        isKnownBenchmark: false,
      };
    }

    function buildBlindAuxSlot(slotIndex) {
      var bp = AUX_MODEL_PRESETS[5];
      return {
        slotIndex: slotIndex,
        auxIndex: slotIndex,
        id: 'blind-' + slotIndex,
        groupKey: 'blind-' + slotIndex,
        oledAuxId: 'standby',
        miniKey: 'fallback',
        shortLabel: bp.shortLabel,
        subLabel: bp.subLabel,
        badgeCode: bp.badgeCode,
        title: bp.defaultTitle,
        roleTag: bp.roleTag,
        accentHex: bp.accentHex,
        accentHexLight: bp.accentHexLight,
        secondaryHex: bp.secondaryHex,
        secondaryHexLight: bp.secondaryHexLight,
        glowRgba: bp.glowRgba,
        taglineZh: bp.taglineZh,
        taglineEn: bp.taglineEn,
        tagline: bp.taglineEn,
        scenesZh: bp.scenesZh,
        scenesEn: bp.scenesEn,
        scenes: bp.scenesEn.slice(),
        nativeDescription: '',
        isKnownBenchmark: false,
        scores: null,
        available: false,
        levels: [],
        defaultOption: null,
        allOptions: [],
      };
    }

    function unwrapAuxList(list) {
      if (Array.isArray(list)) return list;
      if (list && Array.isArray(list.allAuxModels)) return list.allAuxModels;
      return [];
    }

    function getAuxPageCount(list) {
      var arr = unwrapAuxList(list);
      if (!arr.length) return 0;
      return Math.ceil(arr.length / AUX_PAGE_SIZE);
    }

    function getAuxPageSlice(list, page) {
      var arr = unwrapAuxList(list);
      if (!arr.length) return [];
      var pageCount = Math.ceil(arr.length / AUX_PAGE_SIZE);
      var p = Number(page);
      if (!Number.isFinite(p) || p < 0) p = 0;
      p = Math.floor(p);
      if (p >= pageCount) p = pageCount - 1;
      var start = p * AUX_PAGE_SIZE;
      return arr.slice(start, start + AUX_PAGE_SIZE);
    }

    function findAuxPageForId(list, id) {
      var arr = unwrapAuxList(list);
      if (!arr.length || id === undefined || id === null || id === '') return -1;
      var target = String(id).trim().toLowerCase();
      for (var i = 0; i < arr.length; i += 1) {
        var item = arr[i];
        if (!item) continue;
        if (
          (item.id !== undefined && String(item.id).toLowerCase() === target) ||
          (item.groupKey !== undefined && String(item.groupKey).toLowerCase() === target) ||
          (item.title !== undefined && String(item.title).toLowerCase() === target) ||
          (item.defaultOption &&
            ((item.defaultOption.modelId && String(item.defaultOption.modelId).toLowerCase() === target) ||
              (item.defaultOption.value && String(item.defaultOption.value).toLowerCase() === target) ||
              (item.defaultOption.label && String(item.defaultOption.label).toLowerCase() === target)))
        ) {
          return Math.floor(i / AUX_PAGE_SIZE);
        }
      }
      return -1;
    }

    /**
     * Pad any page slice (< 6 items) to a full 6-slot 2x3 macro pad page with blind keycaps.
     */
    function padAuxPageSlots(pageSlice) {
      var out = Array.isArray(pageSlice) ? pageSlice.slice(0, AUX_PAGE_SIZE) : [];
      for (var i = out.length; i < AUX_PAGE_SIZE; i += 1) {
        out.push(buildBlindAuxSlot(i));
      }
      return out;
    }

    /**
     * Extract all non-element host models into a sorted array (zero 6-slot truncation).
     * Slot #0 is prioritized for Orchestrator latching toggle when present.
     * Augments the returned array with non-enumerable `.allAuxModels` (all real matched models)
     * and supports pagination via `AUX_PAGE_SIZE`, `getAuxPageCount`, `getAuxPageSlice`, `findAuxPageForId`.
     */
    function matchHostAuxModels(modelOptions, effortIndex, orchestratorPlanners, options) {
      var opts = options && typeof options === 'object' ? options : {};
      var useZh = Boolean(opts.zh);
      var hasHostMenu = Array.isArray(modelOptions) && modelOptions.length > 0;

      if (!hasHostMenu) {
        var demoOut = [];
        var demoReal = [];
        for (var di = 0; di < AUX_PAGE_SIZE; di += 1) {
          var dp = AUX_MODEL_PRESETS[di];
          var isDemoAvail = di < 5;
          var demoOpt = isDemoAvail
            ? { label: dp.defaultTitle, value: dp.id, modelId: dp.id }
            : null;
          var demoBench = resolveBenchmarkMetrics(dp.id, 'high', useZh, isDemoAvail);
          var demoSlot = {
            slotIndex: di,
            auxIndex: di,
            id: dp.id,
            groupKey: dp.id,
            oledAuxId: dp.oledAuxId,
            miniKey: dp.miniKey,
            shortLabel: dp.shortLabel,
            subLabel: dp.subLabel,
            badgeCode: dp.badgeCode,
            title: dp.defaultTitle,
            roleTag: dp.roleTag,
            accentHex: dp.accentHex,
            accentHexLight: dp.accentHexLight || dp.accentHex,
            secondaryHex: dp.secondaryHex,
            secondaryHexLight: dp.secondaryHexLight || dp.secondaryHex,
            glowRgba: dp.glowRgba,
            taglineZh: dp.taglineZh,
            taglineEn: dp.taglineEn,
            tagline: useZh ? dp.taglineZh : dp.taglineEn,
            scenesZh: dp.scenesZh,
            scenesEn: dp.scenesEn,
            scenes: (useZh ? dp.scenesZh : dp.scenesEn).slice(),
            nativeDescription: '',
            isKnownBenchmark: Boolean(demoBench.isKnownBenchmark),
            scores: demoBench.isKnownBenchmark && demoBench.scores ? demoBench.scores.slice() : null,
            available: isDemoAvail,
            levels:
              isDemoAvail && dp.id !== 'orchestrator'
                ? [{ effort: 'high', label: 'Adaptive', option: demoOpt, modelOption: demoOpt }]
                : [],
            defaultOption: demoOpt,
            allOptions: demoOpt ? [demoOpt] : [],
          };
          demoOut.push(demoSlot);
          if (isDemoAvail) demoReal.push(demoSlot);
        }
        Object.defineProperty(demoOut, 'allAuxModels', { value: demoReal, enumerable: false });
        return demoOut;
      }

      var groups = new Map();
      var orderCounter = 0;

      function ingestAuxOpt(rawOpt, forcedEffKey) {
        if (!rawOpt) return;
        var optObj =
          typeof rawOpt === 'string'
            ? { label: rawOpt, value: rawOpt }
            : rawOpt.nodeType === 1
            ? { label: String(rawOpt.textContent || '').trim(), _domNode: rawOpt }
            : rawOpt;
        if (!optObj || typeof optObj.label !== 'string' || !optObj.label.trim()) return;
        if (parseElementModelLabel(optObj)) return;

        var cls = classifyNonElementOption(optObj, forcedEffKey);
        var g = groups.get(cls.groupKey);
        if (!g) {
          g = {
            groupKey: cls.groupKey,
            priority: cls.priority,
            order: orderCounter++,
            preset: cls.preset,
            baseName: cls.baseName,
            nativeDescription: cls.nativeDescription || '',
            shortLabel: cls.shortLabelOverride || cls.preset.shortLabel,
            subLabel: cls.subLabelOverride || cls.preset.subLabel,
            badgeCode: cls.badgeCodeOverride || cls.preset.badgeCode,
            byEffort: new Map(),
            defaultOption: optObj,
            hasPreferredDefault: Boolean(cls.preferAsDefault),
            allOptions: [],
          };
          groups.set(cls.groupKey, g);
        } else if (!g.nativeDescription && cls.nativeDescription) {
          g.nativeDescription = cls.nativeDescription;
        }

        if (g.allOptions.indexOf(optObj) === -1) {
          g.allOptions.push(optObj);
        }
        if (!g.hasPreferredDefault && cls.preferAsDefault) {
          g.defaultOption = optObj;
          g.hasPreferredDefault = true;
        }
        if (cls.groupKey !== 'orchestrator') {
          var effCode = cls.variantEffort || 'high';
          if (!g.byEffort.has(effCode)) {
            g.byEffort.set(effCode, {
              effort: effCode,
              label: cls.variantLabel || 'Adaptive',
              option: optObj,
              modelOption: optObj,
            });
          }
        }
      }

      for (var i = 0; i < modelOptions.length; i += 1) {
        ingestAuxOpt(modelOptions[i], '');
      }
      if (effortIndex instanceof Map) {
        effortIndex.forEach(function (innerMap) {
          if (!(innerMap instanceof Map)) return;
          innerMap.forEach(function (opt, effKey) {
            ingestAuxOpt(opt, String(effKey || ''));
          });
        });
      }
      if (Array.isArray(orchestratorPlanners)) {
        for (var pi = 0; pi < orchestratorPlanners.length; pi += 1) {
          var pOpt = orchestratorPlanners[pi];
          if (pOpt && !parseElementModelLabel(pOpt) && groups.size > 0) {
            var pCls = classifyNonElementOption(pOpt, '');
            if (groups.has(pCls.groupKey)) {
              ingestAuxOpt(pOpt, '');
            }
          }
        }
      }

      var sortedGroups = Array.from(groups.values()).sort(function (a, b) {
        if (a.priority !== b.priority) return a.priority - b.priority;
        return a.order - b.order;
      });

      var totalSlots = Math.max(AUX_PAGE_SIZE, sortedGroups.length);
      var slots = [];
      var realAuxModels = [];

      for (var k = 0; k < totalSlots; k += 1) {
        if (k < sortedGroups.length) {
          var sg = sortedGroups[k];
          var pr = sg.preset;
          var orderedLevels = [];
          for (var ei = 0; ei < EFFORT_ORDER.length; ei += 1) {
            var ek = EFFORT_ORDER[ei];
            if (sg.byEffort.has(ek)) {
              orderedLevels.push(sg.byEffort.get(ek));
            }
          }
          sg.byEffort.forEach(function (lvObj, lvKey) {
            if (EFFORT_ORDER.indexOf(lvKey) === -1) {
              orderedLevels.push(lvObj);
            }
          });
          if (orderedLevels.length >= 2) {
            for (var li = 0; li < orderedLevels.length; li += 1) {
              if (EFFORT_LABELS[orderedLevels[li].effort]) {
                orderedLevels[li].label = EFFORT_LABELS[orderedLevels[li].effort];
              }
            }
          }

          var slotId = sg.groupKey;
          var initBench = resolveBenchmarkMetrics(slotId, 'high', useZh, true);
          var taglineZh = sg.nativeDescription || pr.taglineZh;
          var taglineEn = sg.nativeDescription || pr.taglineEn;
          var slotItem = {
            slotIndex: k,
            auxIndex: k,
            id: slotId,
            groupKey: sg.groupKey,
            oledAuxId: pr.oledAuxId,
            miniKey: pr.miniKey,
            shortLabel: sg.shortLabel,
            subLabel: sg.subLabel,
            badgeCode: sg.badgeCode,
            title: sg.baseName,
            roleTag: pr.roleTag,
            accentHex: pr.accentHex,
            accentHexLight: pr.accentHexLight || pr.accentHex,
            secondaryHex: pr.secondaryHex,
            secondaryHexLight: pr.secondaryHexLight || pr.secondaryHex,
            glowRgba: pr.glowRgba,
            taglineZh: taglineZh,
            taglineEn: taglineEn,
            tagline: useZh ? taglineZh : taglineEn,
            scenesZh: pr.scenesZh,
            scenesEn: pr.scenesEn,
            scenes: (useZh ? pr.scenesZh : pr.scenesEn).slice(),
            nativeDescription: sg.nativeDescription || '',
            isKnownBenchmark: Boolean(initBench.isKnownBenchmark),
            scores: initBench.isKnownBenchmark && initBench.scores ? initBench.scores.slice() : null,
            available: true,
            levels: orderedLevels,
            defaultOption: sg.defaultOption,
            allOptions: sg.allOptions,
          };
          slots.push(slotItem);
          realAuxModels.push(slotItem);
        } else {
          slots.push(buildBlindAuxSlot(k));
        }
      }

      Object.defineProperty(slots, 'allAuxModels', { value: realAuxModels, enumerable: false });
      return slots;
    }

    function getGroupLabel(group, zh) {
      var meta = GROUP_META[group] || GROUP_META.transition;
      return zh ? meta.zh : meta.en;
    }

    function getElementSpecProfile(z) {
      return ELEMENT_SPEC_PROFILES[z] || ELEMENT_SPEC_PROFILES.fallback;
    }

    function getElementLore(z, zh) {
      var slot = SLOT_BY_Z.get(Number(z));
      var lore = ELEMENT_LORE[Number(z)];
      if (lore) return zh ? lore.zh : lore.en;
      if (!slot) {
        return zh ? 'Google 化学元素直连序列' : 'Google Chemical Element Series';
      }
      var groupText = getGroupLabel(slot.group, zh);
      return zh
        ? '第 ' + slot.col + ' 族 · ' + groupText + ' · Google 元素直连模型'
        : 'Group ' + slot.col + ' · ' + groupText + ' · Google Element Series';
    }

    function getRadarAxes(zh) {
      return RADAR_AXES.map(function (ax) {
        return {
          key: ax.key,
          label: zh ? ax.zh : ax.en,
          vertexLabel: zh ? ax.vertexZh : ax.vertexEn,
        };
      });
    }

    function resolveElementDisplay(slotOrZ, zh) {
      var useZh = Boolean(zh);
      var slot =
        typeof slotOrZ === 'object' && slotOrZ
          ? slotOrZ
          : SLOT_BY_Z.get(Number(slotOrZ)) || ELEMENTS_90[5];
      var prof = getElementSpecProfile(slot.z);
      return {
        z: slot.z,
        symbol: slot.symbol,
        name: slot.name,
        displayName: useZh ? slot.name + ' (' + slot.zh + ')' : slot.name,
        groupLabel: getGroupLabel(slot.group, useZh),
        lore: getElementLore(slot.z, useZh),
        roleTag: prof.roleTag,
        switchSpec: useZh ? prof.switchSpecZh : prof.switchSpecEn,
        tagline: useZh ? prof.taglineZh : prof.taglineEn,
        scenes: (useZh ? prof.scenesZh : prof.scenesEn).slice(),
      };
    }

    function resolveAuxSlotDisplay(slot, zh) {
      var useZh = Boolean(zh);
      if (!slot || typeof slot !== 'object') {
        return {
          title: '',
          shortLabel: '',
          roleTag: '',
          tagline: '',
          scenes: [],
          nativeDescription: '',
        };
      }
      var nativeDesc = typeof slot.nativeDescription === 'string' ? slot.nativeDescription.trim() : '';
      return {
        id: slot.id || '',
        title: slot.title || '',
        shortLabel: slot.shortLabel || '',
        roleTag: slot.roleTag || '',
        tagline: nativeDesc || (useZh ? slot.taglineZh || slot.taglineEn || '' : slot.taglineEn || ''),
        scenes: (useZh ? slot.scenesZh || slot.scenesEn || [] : slot.scenesEn || []).slice(),
        nativeDescription: nativeDesc,
      };
    }

    function getLocalizedEffortLabel(effortCode, zh) {
      var code = String(effortCode || '').toLowerCase();
      if (zh && EFFORT_LABELS_ZH[code]) return EFFORT_LABELS_ZH[code];
      return EFFORT_LABELS[code] || effortCode || '';
    }

    return {
      AUX_PAGE_SIZE: AUX_PAGE_SIZE,
      DEFAULT_MAX_CONTEXT_TOKENS: DEFAULT_MAX_CONTEXT_TOKENS,
      EFFORT_ORDER: EFFORT_ORDER,
      EFFORT_NORM_MAP: EFFORT_NORM_MAP,
      EFFORT_LABELS: EFFORT_LABELS,
      EFFORT_LABELS_ZH: EFFORT_LABELS_ZH,
      MODEL_TRIGGER_TEXT_RE: MODEL_TRIGGER_TEXT_RE,
      EXCLUDED_FAMILY_RE: EXCLUDED_FAMILY_RE,
      ZH_EFFORT_PAREN_RE: ZH_EFFORT_PAREN_RE,
      EN_EFFORT_PAREN_RE: EN_EFFORT_PAREN_RE,
      ELEMENTS_90: ELEMENTS_90,
      SLOT_BY_Z: SLOT_BY_Z,
      ELEMENT_BY_NAME: ELEMENT_BY_NAME,
      GROUP_META: GROUP_META,
      ELEMENT_LORE: ELEMENT_LORE,
      ELEMENT_SPEC_PROFILES: ELEMENT_SPEC_PROFILES,
      MINI_BADGE_SOUL_HEX: MINI_BADGE_SOUL_HEX,
      MINI_BADGE_THEME_SUBSTRATES: MINI_BADGE_THEME_SUBSTRATES,
      CORE_FOUR_ELEMENTS: CORE_FOUR_ELEMENTS,
      HUD_GEM_STYLES: HUD_GEM_STYLES,
      BENCHMARK_SOURCE_CITATION: BENCHMARK_SOURCE_CITATION,
      BENCHMARK_SOURCE_CITATION_SHORT: BENCHMARK_SOURCE_CITATION_SHORT,
      RADAR_AXES: RADAR_AXES,
      BENCHMARK_CEILINGS: BENCHMARK_CEILINGS,
      BENCHMARK_2026Q4_DB: BENCHMARK_2026Q4_DB,
      AUX_MODEL_PRESETS: AUX_MODEL_PRESETS,
      parseHexRgb255: parseHexRgb255,
      lerpRgb255: lerpRgb255,
      rgba255Css: rgba255Css,
      rgb255ToHex: rgb255ToHex,
      resolveThemeNativeMiniBadgeColors: resolveThemeNativeMiniBadgeColors,
      normalizeZhEffortWord: normalizeZhEffortWord,
      normalizeEnEffortWord: normalizeEnEffortWord,
      stripEffortSuffixFromLabel: stripEffortSuffixFromLabel,
      parseElementModelLabel: parseElementModelLabel,
      matchGoogleElementModels: matchGoogleElementModels,
      resolveBenchmarkMetrics: resolveBenchmarkMetrics,
      classifyNonElementOption: classifyNonElementOption,
      matchHostAuxModels: matchHostAuxModels,
      getAuxPageCount: getAuxPageCount,
      getAuxPageSlice: getAuxPageSlice,
      findAuxPageForId: findAuxPageForId,
      padAuxPageSlots: padAuxPageSlots,
      getGroupLabel: getGroupLabel,
      getElementSpecProfile: getElementSpecProfile,
      getElementLore: getElementLore,
      getRadarAxes: getRadarAxes,
      resolveElementDisplay: resolveElementDisplay,
      resolveAuxSlotDisplay: resolveAuxSlotDisplay,
      getLocalizedEffortLabel: getLocalizedEffortLabel,
    };
  }
);

/**
 * patches/prism-picker/host-bridge.js - Obsidian Prism React Fiber / DOM Menu Bridge, Native Tooltip Suppressor, Honest 512K Telemetry & Shared Effort Memory. The Android blocker — rebound fork-side in adapter.js (see NOTICE-PRISM.md).
 *
 * VENDORED VERBATIM, UNMODIFIED, from RMvdesi/obsidian-prism
 * vendor/periodic-picker/host-bridge.js @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored 2026-12-01 (slice B). Original file header + license intact
 * below; only this fork provenance header was added above the original
 * content. See NOTICE-PRISM.md for attribution and the fork-side
 * adaptations (host-bridge rebind, touch_model_menu coordination).
 */
/**
 * Obsidian Prism — Periodic Picker Host Bridge
 * React Fiber / DOM Menu Bridge, Native Tooltip Suppressor, Honest 512K Telemetry & Shared Effort Memory.
 *
 * Contract:
 *   globalThis.__agPeriodicHostBridge (Browser) / module.exports (Node)
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module && typeof module.exports === 'object') {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.__agPeriodicHostBridge = api;
  }
  if (typeof globalThis === 'object' && globalThis) {
    globalThis.__agPeriodicHostBridge = api;
  }
  if (typeof window === 'object' && window) {
    window.__agPeriodicHostBridge = api;
  }
})(
  typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this,
  function () {
    'use strict';

    var ROOT_ID = 'ag-prism-periodic-picker-root';
    var DEFAULT_MAX_CONTEXT_TOKENS = 524288;
    var EFFORT_MEMORY_KEY = 'ag.prism.effortMemory.v1';
    var EFFORT_MEMORY_CAP = 64;
    var EFFORT_ORDER = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
    var EFFORT_VALID_MAP = Object.create(null);
    for (var ei = 0; ei < EFFORT_ORDER.length; ei += 1) {
      EFFORT_VALID_MAP[EFFORT_ORDER[ei]] = true;
    }

    var EFFORT_LABELS = {
      off: 'Off',
      minimal: 'Minimal',
      low: 'Low',
      medium: 'Medium',
      high: 'High',
      xhigh: 'Extra',
      max: 'Max',
    };

    var MODEL_TRIGGER_TEXT_RE =
      /(?:gemini|hydrogen|carbon|neon|argon|flash|claude|sonnet|opus|haiku|gpt|openai|o1|o3|o4|codex|orchestrator|编排|调度器)/i;

    var EXCLUDED_FAMILY_RE =
      /\b(?:orchestrator|claude|anthropic|sonnet|opus|haiku|gpt|openai|codex|deepseek|llama|mistral|qwen)\b|\bo[134](?:-[a-z0-9]+)?\b|编排|调度器/i;

    var ZH_EFFORT_PAREN_RE =
      /\s*[（(]\s*(超高|极高|超深|高思考|中思考|低思考|极低|最低|深度思考|思考中?|中等|高|中|低|自动|关闭)\s*[)）]\s*$/;

    var EN_EFFORT_PAREN_RE =
      /\s*\(\s*(off|minimal|low|medium|med|high|xhigh|extra(?:\s+high)?|max|auto)(?:\s+thinking)?\s*\)\s*$/i;

    var suppressedTooltipRecords = typeof WeakMap === 'function' ? new WeakMap() : null;
    var suppressedTooltipList = [];

    function resolveModelCatalogModule(rt) {
      var host = rt || (typeof globalThis !== 'undefined' ? globalThis : null);
      if (host && host.__agPeriodicModelCatalog && typeof host.__agPeriodicModelCatalog === 'object') {
        return host.__agPeriodicModelCatalog;
      }
      if (typeof globalThis === 'object' && globalThis && globalThis.__agPeriodicModelCatalog) {
        return globalThis.__agPeriodicModelCatalog;
      }
      if (typeof require === 'function') {
        try {
          var mod = require('./model-catalog.js');
          if (mod && typeof mod === 'object') return mod;
        } catch (e) {}
      }
      return null;
    }

    function normalizeEffortToken(raw) {
      var w = String(raw || '').trim().toLowerCase();
      if (w === 'extra' || w === 'extrahigh' || w === 'extra high') return 'xhigh';
      if (w === 'med') return 'medium';
      if (w === '超高' || w === '极高' || w === '超深') return 'xhigh';
      if (w === '中' || w === '中等' || w === '中思考') return 'medium';
      if (w === '低' || w === '低思考' || w === '极低' || w === '最低') return 'low';
      if (w === '关闭') return 'off';
      if (w === '高' || w === '高思考' || w === '深度思考' || w === '思考中' || w === '思考') return 'high';
      return EFFORT_VALID_MAP[w] ? w : '';
    }

    function stripEffortBaseName(rawLabel, rt) {
      var clean = String(rawLabel || '').replace(/^.*?\bcurrent:\s*/i, '').trim();
      var cat = resolveModelCatalogModule(rt);
      if (cat && typeof cat.stripEffortSuffixFromLabel === 'function') {
        var res = cat.stripEffortSuffixFromLabel(clean);
        if (res && typeof res.baseName === 'string' && res.baseName.trim()) {
          clean = res.baseName.trim();
        }
      }
      var zm = ZH_EFFORT_PAREN_RE.exec(clean);
      if (zm) {
        clean = clean.slice(0, zm.index).trim();
      } else {
        var em = EN_EFFORT_PAREN_RE.exec(clean);
        if (em) {
          clean = clean.slice(0, em.index).trim();
        } else {
          var bare = /\s+(extra\s+high|xhigh|extra|max|high|medium|med|low|minimal|off)\s*$/i.exec(clean);
          if (bare) clean = clean.slice(0, bare.index).trim();
        }
      }
      return clean || String(rawLabel || '').trim();
    }

    /* ── Shared Effort Memory (ag.prism.effortMemory.v1) ────────────────────── */

    function resolveStorage(rt) {
      try {
        if (rt && rt.localStorage && typeof rt.localStorage.getItem === 'function') {
          return rt.localStorage;
        }
      } catch (e) {}
      try {
        if (typeof globalThis === 'object' && globalThis && globalThis.localStorage) {
          return globalThis.localStorage;
        }
      } catch (e2) {}
      try {
        if (typeof localStorage !== 'undefined' && localStorage) return localStorage;
      } catch (e3) {}
      return null;
    }

    function isEffortMemoryEnabled(doc, opts) {
      if (opts && (opts.effortMemory === 'off' || opts.effortMemory === false || opts.rememberEffort === false)) {
        return false;
      }
      try {
        var de = doc && doc.documentElement;
        if (de && typeof de.getAttribute === 'function') {
          if (de.getAttribute('data-ag-cs-effort-memory') === 'off') return false;
        }
      } catch (e) {}
      return true;
    }

    function sanitizeEffortBucket(src) {
      var out = Object.create(null);
      if (!src || typeof src !== 'object') return out;
      var keys = Object.keys(src);
      var count = 0;
      for (var i = 0; i < keys.length && count < EFFORT_MEMORY_CAP; i += 1) {
        var k = String(keys[i] || '').trim();
        var v = normalizeEffortToken(src[keys[i]]);
        if (k && v) {
          out[k] = v;
          count += 1;
        }
      }
      return out;
    }

    function trimEffortBucket(obj) {
      var out = Object.create(null);
      var keys = Object.keys(obj || {});
      var start = Math.max(0, keys.length - EFFORT_MEMORY_CAP);
      for (var i = start; i < keys.length; i += 1) {
        var k = String(keys[i] || '').trim();
        var v = normalizeEffortToken(obj[keys[i]]);
        if (k && v) out[k] = v;
      }
      return out;
    }

    function readSharedEffortMemory(rt, doc, opts) {
      var enabled = isEffortMemoryEnabled(doc, opts);
      var empty = { v: 1, enabled: enabled, models: Object.create(null), orch: Object.create(null) };
      if (!enabled) return empty;
      var storage = resolveStorage(rt);
      if (!storage) return empty;
      try {
        var raw = storage.getItem(EFFORT_MEMORY_KEY);
        if (!raw) return empty;
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          empty.models = sanitizeEffortBucket(parsed.models);
          empty.orch = sanitizeEffortBucket(parsed.orch);
        }
      } catch (e) {}
      return empty;
    }

    function writeSharedEffortMemory(rt, doc, keyOrPatch, effort, isOrch, opts) {
      var effOpts =
        keyOrPatch && typeof keyOrPatch === 'object' && typeof effort === 'object' && effort !== null
          ? effort
          : opts;
      if (!isEffortMemoryEnabled(doc, effOpts)) return false;
      var storage = resolveStorage(rt);
      if (!storage || typeof storage.setItem !== 'function') return false;

      var cur = readSharedEffortMemory(rt, doc, effOpts);
      if (keyOrPatch && typeof keyOrPatch === 'object') {
        if (keyOrPatch.models && typeof keyOrPatch.models === 'object') {
          var mKeys = Object.keys(keyOrPatch.models);
          for (var mi = 0; mi < mKeys.length; mi += 1) {
            var mk = String(mKeys[mi] || '').trim();
            var mv = normalizeEffortToken(keyOrPatch.models[mKeys[mi]]);
            if (mk && mv) {
              delete cur.models[mk];
              cur.models[mk] = mv;
            }
          }
        }
        if (keyOrPatch.orch && typeof keyOrPatch.orch === 'object') {
          var oKeys = Object.keys(keyOrPatch.orch);
          for (var oi = 0; oi < oKeys.length; oi += 1) {
            var ok = String(oKeys[oi] || '').trim();
            var ov = normalizeEffortToken(keyOrPatch.orch[oKeys[oi]]);
            if (ok && ov) {
              delete cur.orch[ok];
              cur.orch[ok] = ov;
            }
          }
        }
      } else {
        var baseKey = stripEffortBaseName(keyOrPatch, rt);
        var normEff = normalizeEffortToken(effort);
        if (!baseKey || !normEff) return false;
        var bucket = isOrch ? cur.orch : cur.models;
        if (bucket[baseKey] === normEff) return true;
        delete bucket[baseKey];
        bucket[baseKey] = normEff;
      }

      try {
        storage.setItem(
          EFFORT_MEMORY_KEY,
          JSON.stringify({
            v: 1,
            models: trimEffortBucket(cur.models),
            orch: trimEffortBucket(cur.orch),
          })
        );
        return true;
      } catch (e) {
        return false;
      }
    }

    function getRememberedEffort(rt, doc, modelKey, isOrch, opts) {
      var mem = readSharedEffortMemory(rt, doc, opts);
      if (!mem.enabled) return '';
      var baseKey = stripEffortBaseName(modelKey, rt);
      if (!baseKey) return '';
      var bucket = isOrch ? mem.orch : mem.models;
      var rawHit = bucket[baseKey] || bucket[String(modelKey || '').trim()] || '';
      return rawHit ? normalizeEffortToken(rawHit) : '';
    }

    /* ── Native Tooltip Suppression (Hold & Open States) ────────────────────── */

    function isOwnTooltipNode(node) {
      if (!node || typeof node !== 'object') return false;
      if (node.classList && typeof node.classList.contains === 'function' && node.classList.contains('ag-pp-bench-tooltip')) {
        return true;
      }
      if (typeof node.closest === 'function') {
        return Boolean(node.closest('#' + ROOT_ID));
      }
      return false;
    }

    function setHoldTooltipSuppression(doc, holding) {
      if (!doc || !doc.documentElement) return;
      var de = doc.documentElement;
      try {
        if (holding) {
          if (typeof de.setAttribute === 'function' && de.getAttribute('data-ag-pp-holding') !== '1') {
            de.setAttribute('data-ag-pp-holding', '1');
          }
        } else if (typeof de.removeAttribute === 'function') {
          if (!de.hasAttribute || de.hasAttribute('data-ag-pp-holding')) {
            de.removeAttribute('data-ag-pp-holding');
          }
        }
      } catch (e) {}
    }

    function setOpenTooltipSuppression(doc, open) {
      if (!doc || !doc.documentElement) return;
      var de = doc.documentElement;
      try {
        if (open) {
          if (typeof de.setAttribute === 'function' && de.getAttribute('data-ag-pp-open') !== '1') {
            de.setAttribute('data-ag-pp-open', '1');
          }
        } else if (typeof de.removeAttribute === 'function') {
          if (!de.hasAttribute || de.hasAttribute('data-ag-pp-open')) {
            de.removeAttribute('data-ag-pp-open');
          }
        }
      } catch (e) {}
    }

    function dispatchNonBubblingPointerLeave(btn, doc) {
      if (!btn || typeof btn.dispatchEvent !== 'function') return;
      try {
        var win = (doc && doc.defaultView) || (typeof window !== 'undefined' ? window : null);
        var PE = (win && win.PointerEvent) || (typeof PointerEvent === 'function' ? PointerEvent : null);
        var EV = (win && win.Event) || (typeof Event === 'function' ? Event : null);
        var evObj = null;
        if (typeof PE === 'function') {
          evObj = new PE('pointerleave', { bubbles: false, cancelable: false });
        } else if (typeof EV === 'function') {
          evObj = new EV('pointerleave', { bubbles: false, cancelable: false });
        } else {
          evObj = { type: 'pointerleave', bubbles: false, cancelable: false };
        }
        btn.dispatchEvent(evObj);
      } catch (e) {
        try {
          btn.dispatchEvent({ type: 'pointerleave', bubbles: false, cancelable: false });
        } catch (e2) {}
      }
    }

    function hideTooltipElement(tt) {
      if (!tt || isOwnTooltipNode(tt)) return;
      try {
        if (suppressedTooltipRecords && !suppressedTooltipRecords.has(tt)) {
          suppressedTooltipRecords.set(tt, {
            opacity: tt.style ? tt.style.opacity : '',
            visibility: tt.style ? tt.style.visibility : '',
            pointerEvents: tt.style ? tt.style.pointerEvents : '',
          });
          suppressedTooltipList.push(tt);
        }
        if (typeof tt.setAttribute === 'function') {
          tt.setAttribute('data-ag-pp-suppressed-tt', '1');
        }
        if (tt.style) {
          if (typeof tt.style.setProperty === 'function') {
            tt.style.setProperty('opacity', '0', 'important');
            tt.style.setProperty('visibility', 'hidden', 'important');
            tt.style.setProperty('pointer-events', 'none', 'important');
          } else {
            tt.style.opacity = '0';
            tt.style.visibility = 'hidden';
            tt.style.pointerEvents = 'none';
          }
        }
      } catch (e) {}
    }

    function restoreHiddenTooltips() {
      while (suppressedTooltipList.length > 0) {
        var tt = suppressedTooltipList.pop();
        if (!tt) continue;
        var prev = suppressedTooltipRecords ? suppressedTooltipRecords.get(tt) : null;
        if (suppressedTooltipRecords) suppressedTooltipRecords.delete(tt);
        try {
          if (typeof tt.removeAttribute === 'function') {
            tt.removeAttribute('data-ag-pp-suppressed-tt');
          }
          if (tt.style && prev) {
            if (typeof tt.style.removeProperty === 'function') {
              if (prev.opacity) tt.style.opacity = prev.opacity;
              else tt.style.removeProperty('opacity');
              if (prev.visibility) tt.style.visibility = prev.visibility;
              else tt.style.removeProperty('visibility');
              if (prev.pointerEvents) tt.style.pointerEvents = prev.pointerEvents;
              else tt.style.removeProperty('pointer-events');
            } else {
              tt.style.opacity = prev.opacity || '';
              tt.style.visibility = prev.visibility || '';
              tt.style.pointerEvents = prev.pointerEvents || '';
            }
          }
        } catch (e) {}
      }
    }

    function suppressNativeTooltip(doc, triggerBtn, active) {
      var on = Boolean(active);
      setHoldTooltipSuppression(doc, on);
      if (!on) {
        restoreHiddenTooltips();
        return;
      }
      if (triggerBtn) {
        dispatchNonBubblingPointerLeave(triggerBtn, doc);
        try {
          var activeEl = doc && doc.activeElement;
          var hasFocus =
            activeEl === triggerBtn ||
            (activeEl && typeof triggerBtn.contains === 'function' && triggerBtn.contains(activeEl));
          if (hasFocus && typeof triggerBtn.blur === 'function') {
            triggerBtn.blur();
          }
        } catch (e) {}
      }
      if (doc && typeof doc.querySelectorAll === 'function') {
        try {
          var tooltips = doc.querySelectorAll('[role="tooltip"]');
          for (var i = 0; i < tooltips.length; i += 1) {
            hideTooltipElement(tooltips[i]);
          }
        } catch (e) {}
      }
    }

    /* ── Honest 512K Real-Time Context Telemetry (Zero Synthetic Data) ──────── */

    function formatCompactTokensK(tokens) {
      var n = Math.max(0, Number(tokens) || 0);
      if (n >= 524288 && Math.abs(n - 524288) < 1024) return '512K';
      if (n >= 1000) {
        var kVal = n / 1024;
        return (kVal >= 100 ? kVal.toFixed(0) : kVal.toFixed(1).replace(/\.0$/, '')) + 'K';
      }
      return String(Math.round(n));
    }

    function parseTokenStringNumber(str) {
      if (!str || typeof str !== 'string') return NaN;
      var trimmed = str.trim();
      if (!trimmed) return NaN;
      /* When text is formatted like "105K / 512K" or "— / 512K", parse only the numerator before "/" */
      var slashIdx = trimmed.indexOf('/');
      var target = slashIdx !== -1 ? trimmed.slice(0, slashIdx).trim() : trimmed;
      if (!target || /^[—\-]+$/.test(target)) return NaN;
      var m = /(\d+(?:\.\d+)?)\s*([kKmM])?\b/.exec(target.replace(/,/g, ''));
      if (!m) return NaN;
      var num = parseFloat(m[1]);
      if (!Number.isFinite(num)) return NaN;
      var unit = (m[2] || '').toLowerCase();
      if (unit === 'k') return Math.round(num * 1024);
      if (unit === 'm') return Math.round(num * 1024 * 1024);
      return Math.round(num);
    }

    function resolvePulseHostForTelemetry(doc, rt, opts) {
      var anchor = opts && opts.anchorBtn ? opts.anchorBtn : null;
      var tel = rt && rt.__agPrismTelemetry;
      try {
        if (anchor && tel && typeof tel.getBarForView === 'function') {
          var byView = tel.getBarForView(anchor);
          if (byView && byView.shadowRoot) return byView;
        }
      } catch (e0) {}
      try {
        if (anchor && typeof anchor.closest === 'function') {
          var pane = anchor.closest('[data-testid="conversation-view"], [data-testid="agent-input-box"]');
          if (pane && typeof pane.querySelector === 'function') {
            var localBar = pane.querySelector(
              '[data-ag-prism-pulse-bar], #ag-prism-pulse-bar, [data-ag-pulse-bar="true"], #ag-pulse-status-bar'
            );
            if (localBar && localBar.shadowRoot) return localBar;
          }
        }
      } catch (e1) {}
      try {
        if (tel && typeof tel.getActiveBar === 'function') {
          var actBar = tel.getActiveBar();
          if (actBar && actBar.shadowRoot) return actBar;
        }
      } catch (e2) {}
      try {
        if (!doc) return null;
        return (
          (typeof doc.getElementById === 'function' &&
            (doc.getElementById('ag-prism-pulse-bar') || doc.getElementById('ag-pulse-status-bar'))) ||
          (typeof doc.querySelector === 'function' &&
            doc.querySelector('[data-ag-prism-pulse-bar], #ag-prism-pulse-bar, #ag-pulse-status-bar')) ||
          null
        );
      } catch (e3) {
        return null;
      }
    }

    function extractTelemetrySnapshotObj(rt, doc, opts) {
      if (!rt || typeof rt !== 'object') return null;
      var anchor = opts && opts.anchorBtn ? opts.anchorBtn : null;
      if (rt.__agPrismTelemetry && typeof rt.__agPrismTelemetry.getSnapshotForBar === 'function') {
        try {
          var scopedBar = anchor && typeof rt.__agPrismTelemetry.getBarForView === 'function'
            ? rt.__agPrismTelemetry.getBarForView(anchor)
            : typeof rt.__agPrismTelemetry.getActiveBar === 'function'
            ? rt.__agPrismTelemetry.getActiveBar()
            : null;
          var scopedSnap = rt.__agPrismTelemetry.getSnapshotForBar(scopedBar || anchor);
          if (scopedSnap && typeof scopedSnap === 'object') {
            var sp = scopedSnap.speed || null;
            var cx = sp && sp.context ? sp.context : null;
            if (cx || sp) {
              return {
                usedTokens: cx && cx.usedTokens !== undefined ? cx.usedTokens : sp ? sp.totalTokens : undefined,
                maxTokens: cx && cx.maxTokens > 0 ? cx.maxTokens : undefined,
                usedFraction: cx && typeof cx.usedFraction === 'number' ? cx.usedFraction : undefined,
                kvCacheRate: sp && sp.cache && typeof sp.cache.hitRate === 'number' ? sp.cache.hitRate : sp ? sp.cacheHitRate : undefined,
                tps: sp && typeof sp.tps === 'number' ? sp.tps : undefined,
              };
            }
          }
        } catch (eSc) {}
      }
      var candidates = [rt.__agPrismTelemetry, rt.__agPrismUsage, rt.__agPrismMetrics];
      for (var i = 0; i < candidates.length; i += 1) {
        var c = candidates[i];
        if (!c || typeof c !== 'object') continue;
        if (typeof c.getState === 'function') {
          try {
            var st = c.getState();
            if (st && typeof st === 'object') return st;
          } catch (e) {}
        }
        if (c.snapshot && typeof c.snapshot === 'object') return c.snapshot;
        return c;
      }
      if (rt.__agCsPulseBridgeInst && typeof rt.__agCsPulseBridgeInst.getDebugState === 'function') {
        try {
          var dbg = rt.__agCsPulseBridgeInst.getDebugState();
          if (dbg && typeof dbg === 'object') return dbg;
        } catch (e2) {}
      }
      return null;
    }

    function queryTelemetryDomNode(doc, selectorList, rt, opts) {
      if (!doc) return null;
      try {
        var pulseHost = resolvePulseHostForTelemetry(doc, rt, opts);
        var sr = pulseHost && pulseHost.shadowRoot;
        if (sr) {
          for (var j = 0; j < selectorList.length; j += 1) {
            var srSel = selectorList[j];
            if (typeof sr.querySelector === 'function') {
              var srHit = sr.querySelector(srSel);
              if (srHit) return srHit;
            }
          }
        }
      } catch (e2) {}
      var scope = doc;
      try {
        var anchor = opts && opts.anchorBtn ? opts.anchorBtn : null;
        var pane = anchor && typeof anchor.closest === 'function' ? anchor.closest('[data-testid="conversation-view"]') : null;
        if (pane) scope = pane;
      } catch (eP) {}
      for (var i = 0; i < selectorList.length; i += 1) {
        var sel = selectorList[i];
        if (typeof scope.querySelector === 'function') {
          try {
            var hit = scope.querySelector(sel);
            if (hit) return hit;
          } catch (e) {}
        }
        if (scope !== doc && typeof doc.querySelector === 'function') {
          try {
            var docHit = doc.querySelector(sel);
            if (docHit) return docHit;
          } catch (eD) {}
        }
      }
      return null;
    }

    function buildOfflineTelemetryResult(reason) {
      return {
        available: false,
        reason: reason || 'offline',
        usedTokens: null,
        maxTokens: null,
        pct: null,
        kvCacheRate: null,
        pulsePoints: null,
        usedLabel: '—',
        maxLabel: '—',
        freeLabel: '—',
        ratio: null,
        percentText: '—',
        cacheText: '—',
        tpsText: '—',
        healthLevel: 'offline',
        pulse: null,
      };
    }

    /**
     * Read real-time 512K context telemetry strictly from window.__agPrismTelemetry or live DOM nodes.
     * Never synthesizes fake token counts, KV cache rates, or wave arrays when telemetry is disabled or offline.
     */
    function readHostContextTelemetry(doc, rt, opts) {
      var skipDomScan = Boolean(opts && opts.skipDomScan);
      try {
        var de = doc && doc.documentElement;
        if (de && typeof de.getAttribute === 'function' && de.getAttribute('data-ag-cs-telemetry') === 'off') {
          return buildOfflineTelemetryResult('disabled');
        }
      } catch (e) {}

      var maxTokens = NaN;
      var usedTokens = NaN;
      var pctDirect = NaN;
      var cacheRate = NaN;
      var tps = NaN;
      var pulsePoints = null;

      try {
        var src = extractTelemetrySnapshotObj(rt, doc, opts);
        if (src) {
          if (src.telemetryModule === 'off' || src.disabled === true || src.enabled === false) {
            return buildOfflineTelemetryResult('disabled');
          }
          var rawMax = src.maxTokens || src.contextLimit || src.windowSize;
          if (typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax > 0) {
            maxTokens = Math.round(rawMax);
          }
          var rawUsed =
            src.usedTokens !== undefined
              ? src.usedTokens
              : src.contextTokens !== undefined
              ? src.contextTokens
              : src.totalTokens !== undefined
              ? src.totalTokens
              : src.tokens;
          if (typeof rawUsed === 'number' && Number.isFinite(rawUsed) && rawUsed >= 0) {
            usedTokens = rawUsed;
          } else if (typeof rawUsed === 'string') {
            usedTokens = parseTokenStringNumber(rawUsed);
          }
          if (!Number.isFinite(usedTokens) && typeof src.usedFraction === 'number' && Number.isFinite(src.usedFraction) && src.usedFraction >= 0) {
            var capForFrac = Number.isFinite(maxTokens) ? maxTokens : DEFAULT_MAX_CONTEXT_TOKENS;
            usedTokens = Math.round(Math.max(0, Math.min(1, src.usedFraction)) * capForFrac);
            maxTokens = capForFrac;
          }
          var rawCache = src.kvCacheRate !== undefined ? src.kvCacheRate : src.cacheHitRate;
          if (typeof rawCache === 'number' && Number.isFinite(rawCache) && rawCache >= 0) {
            cacheRate = rawCache <= 1 ? rawCache * 100 : rawCache;
          }
          if (typeof src.tps === 'number' && Number.isFinite(src.tps) && src.tps >= 0) {
            tps = src.tps;
          }
          var rawHist = Array.isArray(src.pulsePoints)
            ? src.pulsePoints
            : Array.isArray(src.history)
            ? src.history
            : null;
          if (rawHist && rawHist.length >= 2) {
            var validPts = [];
            for (var hi = 0; hi < Math.min(12, rawHist.length); hi += 1) {
              var hv = Number(rawHist[hi]);
              if (Number.isFinite(hv)) {
                validPts.push(Math.max(0, Math.min(1, hv)));
              }
            }
            if (validPts.length >= 2) pulsePoints = validPts;
          }
        }
      } catch (e2) {}

      if (!Number.isFinite(usedTokens) && doc && !skipDomScan) {
        try {
          var tokNode = queryTelemetryDomNode(
            doc,
            ['[data-testid="context-tokens"]', '#context-tokens', '#ag-pulse-status-bar [data-testid*="token"]'],
            rt,
            opts
          );
          if (tokNode && typeof tokNode.textContent === 'string') {
            var parsedTok = parseTokenStringNumber(tokNode.textContent);
            if (Number.isFinite(parsedTok) && parsedTok >= 0) {
              usedTokens = parsedTok;
              if (!Number.isFinite(maxTokens)) {
                var slashPos = tokNode.textContent.indexOf('/');
                if (slashPos !== -1) {
                  var parsedDenom = parseTokenStringNumber(tokNode.textContent.slice(slashPos + 1));
                  if (Number.isFinite(parsedDenom) && parsedDenom > 0) {
                    maxTokens = parsedDenom;
                  }
                }
              }
            }
          }
          if (!Number.isFinite(usedTokens)) {
            var pctNode = queryTelemetryDomNode(doc, ['[data-testid="context-percent"]', '#context-percent'], rt, opts);
            if (pctNode && typeof pctNode.textContent === 'string') {
              var pm = /(\d+(?:\.\d+)?)\s*%/.exec(pctNode.textContent);
              if (pm) {
                pctDirect = Math.max(0, Math.min(100, parseFloat(pm[1])));
                if (!Number.isFinite(maxTokens)) maxTokens = DEFAULT_MAX_CONTEXT_TOKENS;
                usedTokens = Math.round((pctDirect / 100) * maxTokens);
              }
            }
          }
          if (!Number.isFinite(tps)) {
            var tpsNode = queryTelemetryDomNode(doc, ['[data-testid="tps"]', '#tps'], rt, opts);
            if (tpsNode && typeof tpsNode.textContent === 'string') {
              var tm = /(\d+(?:\.\d+)?)/.exec(tpsNode.textContent);
              if (tm) tps = parseFloat(tm[1]);
            }
          }
        } catch (e3) {}
      }

      if (!Number.isFinite(usedTokens) || usedTokens < 0) {
        var offRes = buildOfflineTelemetryResult('offline');
        if (skipDomScan) offRes.domScanDeferred = true;
        return offRes;
      }

      if (!Number.isFinite(maxTokens) || maxTokens <= 0) {
        maxTokens = DEFAULT_MAX_CONTEXT_TOKENS;
      }

      usedTokens = Math.max(0, Math.min(maxTokens, Math.round(usedTokens)));
      var ratio = maxTokens > 0 ? Math.max(0, Math.min(1, usedTokens / maxTokens)) : 0;
      var pct = Number.isFinite(pctDirect) ? Math.round(pctDirect * 10) / 10 : Math.round(ratio * 1000) / 10;
      var normCache = Number.isFinite(cacheRate) ? Math.round(Math.max(0, Math.min(100, cacheRate)) * 10) / 10 : null;
      var normTps = Number.isFinite(tps) ? Math.round(tps) : null;

      return {
        available: true,
        reason: 'live',
        usedTokens: usedTokens,
        maxTokens: maxTokens,
        pct: pct,
        kvCacheRate: normCache,
        pulsePoints: pulsePoints,
        usedLabel: formatCompactTokensK(usedTokens),
        maxLabel: formatCompactTokensK(maxTokens),
        freeLabel: formatCompactTokensK(Math.max(0, maxTokens - usedTokens)),
        ratio: ratio,
        percentText: pct.toFixed(1) + '%',
        cacheText: normCache !== null ? Math.round(normCache) + '%' : '—',
        tpsText: normTps !== null ? normTps + ' tok/s' : '—',
        healthLevel: ratio > 0.78 ? 'warn' : 'ok',
        pulse: pulsePoints,
      };
    }

    /* ── React Fiber & Host DOM Menu Context Readers ───────────────────────── */

    function getReactFiber(el) {
      if (!el || typeof el !== 'object') return null;
      var raw = null;
      var keys = Object.keys(el);
      for (var i = 0; i < keys.length; i += 1) {
        var k = keys[i];
        if (k.indexOf('__reactFiber$') === 0 || k.indexOf('__reactInternalInstance$') === 0) {
          raw = el[k];
          break;
        }
      }
      if (!raw) return null;
      if (raw.alternate) {
        var rootFiber = raw;
        var guard = 0;
        while (rootFiber.return && guard < 80) {
          rootFiber = rootFiber.return;
          guard += 1;
        }
        if (
          rootFiber &&
          rootFiber.stateNode &&
          rootFiber.stateNode.current &&
          rootFiber.stateNode.current !== rootFiber
        ) {
          return raw.alternate;
        }
      }
      return raw;
    }

    function readHostModelContextFromFiber(el) {
      var startFiber = getReactFiber(el);
      if (!startFiber) return null;
      var selectorCtx = null;
      var innerPopoverProps = null;
      var outerPopoverProps = null;
      var conversationId = undefined;
      var hasConversationSelector = false;
      var globalModelCtx = null;
      var cur = startFiber;

      for (var step = 0; cur && step < 500; step += 1, cur = cur.return) {
        var props = cur.memoizedProps;
        if (!props || typeof props !== 'object') continue;
        if (!selectorCtx && props.value && typeof props.value === 'object') {
          var val = props.value;
          if (val.effortIndex instanceof Map && Array.isArray(val.modelOptions)) {
            selectorCtx = val;
          }
        }
        if (
          typeof props.setIsOpen === 'function' &&
          typeof props.setSelectedModel === 'function' &&
          Array.isArray(props.modelOptions)
        ) {
          if (!innerPopoverProps) innerPopoverProps = props;
          outerPopoverProps = props;
        }
        if (!hasConversationSelector && 'conversationId' in props && 'placement' in props) {
          hasConversationSelector = true;
          conversationId = props.conversationId;
        }
        if (
          !globalModelCtx &&
          props.value &&
          typeof props.value === 'object' &&
          typeof props.value.setModelConfigByLabelForConversation === 'function'
        ) {
          globalModelCtx = props.value;
        }
        if (selectorCtx && outerPopoverProps && hasConversationSelector && globalModelCtx) {
          break;
        }
      }

      if (!selectorCtx && !innerPopoverProps && !outerPopoverProps && !globalModelCtx) return null;

      var modelOptions =
        (outerPopoverProps && outerPopoverProps.modelOptions) ||
        (innerPopoverProps && innerPopoverProps.modelOptions) ||
        (selectorCtx && selectorCtx.modelOptions) ||
        (globalModelCtx && globalModelCtx.visibleModelConfigs) ||
        [];

      var selectedModel =
        (outerPopoverProps && outerPopoverProps.selectedModel) ||
        (innerPopoverProps && innerPopoverProps.selectedModel) ||
        (selectorCtx && selectorCtx.selectedModel) ||
        (globalModelCtx &&
          (hasConversationSelector && typeof globalModelCtx.getModelConfigForConversation === 'function'
            ? globalModelCtx.getModelConfigForConversation(conversationId)
            : globalModelCtx.currentModelConfig)) ||
        null;

      var pickFn = function (obj, key) {
        return obj && typeof obj[key] === 'function' ? obj[key] : null;
      };

      var orchPlanners =
        selectorCtx && Array.isArray(selectorCtx.orchestratorPlanners) ? selectorCtx.orchestratorPlanners : null;
      var orchPlannerIndex =
        selectorCtx && selectorCtx.orchestratorPlannerIndex instanceof Map
          ? selectorCtx.orchestratorPlannerIndex
          : null;
      var orchDef = (selectorCtx && selectorCtx.orchestratorDefaultPlanner) || null;
      var orchPick =
        selectorCtx && selectorCtx.orchestratorPick && typeof selectorCtx.orchestratorPick === 'object'
          ? selectorCtx.orchestratorPick
          : null;

      return {
        effortIndex: selectorCtx && selectorCtx.effortIndex instanceof Map ? selectorCtx.effortIndex : null,
        modelOptions: modelOptions,
        selectedModel: selectedModel,
        orchestratorPlanners: orchPlanners,
        orchestratorPlannerIndex: orchPlannerIndex,
        orchestratorDefaultPlanner: orchDef,
        orchestratorPick: orchPick,
        conversationId: conversationId,
        setModelConfigByLabelForConversation: pickFn(globalModelCtx, 'setModelConfigByLabelForConversation'),
        setCurrentModelConfigByLabel: pickFn(globalModelCtx, 'setCurrentModelConfigByLabel'),
        unwrappedSetSelectedModel:
          pickFn(outerPopoverProps, 'setSelectedModel') ||
          pickFn(innerPopoverProps, 'setSelectedModel') ||
          pickFn(selectorCtx, 'setSelectedModel'),
        setIsOpen:
          pickFn(outerPopoverProps, 'setIsOpen') ||
          pickFn(innerPopoverProps, 'setIsOpen') ||
          pickFn(selectorCtx, 'setIsOpen'),
      };
    }

    function isInsideExcludedZoneForMenuScan(node) {
      if (!node || typeof node.closest !== 'function') return false;
      return Boolean(node.closest('#' + ROOT_ID + ', .ag-cs-settings-sec, #ag-cs-settings-modal'));
    }

    function isOwnedDecorationNode(node) {
      if (!node || typeof node !== 'object') return false;
      var cl = node.classList;
      if (cl && typeof cl.contains === 'function') {
        if (cl.contains('ag-cs-model-glyph') || cl.contains('ag-pp-mini-keycap')) return true;
      }
      if (typeof node.getAttribute === 'function') {
        if (node.getAttribute('data-ag-owned') === '1') return true;
      }
      return false;
    }

    function readCleanButtonLabel(btn, includeAria) {
      if (!btn) return '';
      var parts = [];
      function walk(node) {
        if (!node || isOwnedDecorationNode(node)) return;
        if (node.nodeType === 3) {
          parts.push(node.nodeValue || '');
          return;
        }
        if (node.childNodes && node.childNodes.length > 0) {
          for (var i = 0; i < node.childNodes.length; i += 1) {
            walk(node.childNodes[i]);
          }
          return;
        }
        if (node.children && node.children.length > 0) {
          var nonOwned = 0;
          for (var j = 0; j < node.children.length; j += 1) {
            var ch = node.children[j];
            if (isOwnedDecorationNode(ch)) continue;
            nonOwned += 1;
            walk(ch);
          }
          if (!nonOwned && typeof node._text === 'string' && node._text) {
            parts.push(node._text);
          }
          return;
        }
        if (typeof node._text === 'string') {
          parts.push(node._text);
        } else if (typeof node.textContent === 'string') {
          parts.push(node.textContent);
        }
      }
      walk(btn);
      if (includeAria && typeof btn.getAttribute === 'function') {
        var aria = btn.getAttribute('aria-label') || '';
        if (aria) parts.push(aria);
      }
      return parts.join(' ').replace(/\s+/g, ' ').trim();
    }

    function readHostModelContextFromDomMenu(el, docRef) {
      if (!docRef || typeof docRef.querySelectorAll !== 'function') return null;
      try {
        var nodes = docRef.querySelectorAll(
          '[data-testid="model-selector-panel"] [role="menuitem"], [data-testid="model-selector-panel"] [role="option"], [data-testid="model-selector-panel"] button, [role="menu"] [role="menuitem"], [role="listbox"] [role="option"]'
        );
        if (!nodes || nodes.length === 0) return null;
        var optsList = [];
        for (var i = 0; i < nodes.length; i += 1) {
          var itemNode = nodes[i];
          if (!itemNode || isInsideExcludedZoneForMenuScan(itemNode)) continue;
          var txt = typeof itemNode.textContent === 'string' ? itemNode.textContent.replace(/\s+/g, ' ').trim() : '';
          if (!txt) continue;
          var mid =
            (typeof itemNode.getAttribute === 'function' &&
              (itemNode.getAttribute('data-model-id') || itemNode.getAttribute('data-value'))) ||
            '';
          optsList.push({
            label: txt,
            modelId: mid,
            _domNode: itemNode,
          });
        }
        if (optsList.length === 0) return null;
        var currentText = el ? readCleanButtonLabel(el, false) : '';
        var selectedOpt = null;
        for (var j = 0; j < optsList.length; j += 1) {
          if (currentText && optsList[j].label === currentText) {
            selectedOpt = optsList[j];
            break;
          }
        }
        if (!selectedOpt && optsList.length > 0 && currentText) {
          selectedOpt = { label: currentText, modelId: '' };
        }
        return {
          modelOptions: optsList,
          selectedModel: selectedOpt,
          _isDomMenuCtx: true,
        };
      } catch (e) {
        return null;
      }
    }

    function readHostModelContext(el, rt, docRef) {
      var mock = rt && rt.__agPeriodicMockHost;
      if (mock && typeof mock === 'object') {
        if (typeof mock.getContext === 'function') {
          var dyn = mock.getContext(el);
          if (dyn) return dyn;
        }
        if (Array.isArray(mock.modelOptions)) {
          return mock;
        }
      }
      var fiberCtx = readHostModelContextFromFiber(el);
      if (fiberCtx) return fiberCtx;
      var effectiveDoc = docRef || (rt && rt.document) || null;
      return readHostModelContextFromDomMenu(el, effectiveDoc);
    }

    /* ── Trigger Button Discovery ──────────────────────────────────────────── */

    function elementMatches(el, selector) {
      if (!el) return false;
      if (typeof el.matches === 'function') return el.matches(selector);
      return false;
    }

    function isInsideExcludedZone(el) {
      if (!el || typeof el.closest !== 'function') return false;
      return Boolean(
        el.closest(
          '#' +
            ROOT_ID +
            ', [role="menu"], [role="listbox"], [data-radix-popper-content-wrapper], .ag-cs-settings-sec, #ag-cs-settings-modal'
        )
      );
    }

    function isLikelyComposerToolbar(btn) {
      if (!btn || typeof btn.closest !== 'function') return false;
      return Boolean(
        btn.closest(
          '[role="toolbar"], form, [data-testid*="composer"], [data-testid*="input"], .ag-cs-home-panel, footer'
        )
      );
    }

    function matchModelTriggerButton(target, rt, doc) {
      if (!target || typeof target.closest !== 'function') return null;
      var btn = target.closest('button, [role="button"]');
      if (!btn) return null;
      if (isInsideExcludedZone(btn)) return null;

      if (elementMatches(btn, '[data-testid="model-selector-trigger"], [data-ag-pp-trigger="1"]')) {
        return btn;
      }
      if (typeof btn.querySelector === 'function' && btn.querySelector('.ag-cs-model-glyph')) {
        return btn;
      }
      var hasPopup = typeof btn.hasAttribute === 'function' && btn.hasAttribute('aria-haspopup');
      if (hasPopup || isLikelyComposerToolbar(btn)) {
        var labelText = readCleanButtonLabel(btn, true);
        if (MODEL_TRIGGER_TEXT_RE.test(labelText) && readHostModelContext(btn, rt, doc)) {
          return btn;
        }
      }
      return null;
    }

    function isTriggerCandidateVisible(el) {
      if (!el || el.isConnected === false || el.hidden === true) return false;
      if (el.style && (el.style.display === 'none' || el.style.visibility === 'hidden')) return false;
      if (typeof el.closest === 'function' && el.closest('[hidden], .hidden')) return false;
      if (typeof el.checkVisibility === 'function') {
        try {
          if (!el.checkVisibility()) return false;
        } catch (e) {}
      }
      return true;
    }

    function isSubagentTriggerNode(el) {
      return Boolean(el && typeof el.closest === 'function' && el.closest('[data-testid="subagent-tab-conversation"]'));
    }

    function isTriggerExpanded(el) {
      if (!el || typeof el.getAttribute !== 'function') return false;
      return (
        el.getAttribute('aria-expanded') === 'true' ||
        el.getAttribute('data-state') === 'open' ||
        (typeof el.hasAttribute === 'function' &&
          el.hasAttribute('data-popup-open') &&
          el.getAttribute('data-popup-open') !== 'false')
      );
    }

    function findTriggerWithinScope(scope) {
      if (!scope) return null;
      var sel = '[data-testid="model-selector-trigger"], [data-ag-pp-trigger="1"]';
      if (
        elementMatches(scope, sel) &&
        !isInsideExcludedZone(scope) &&
        !isSubagentTriggerNode(scope) &&
        scope.isConnected !== false
      ) {
        return scope;
      }
      if (typeof scope.querySelectorAll === 'function') {
        var list = scope.querySelectorAll(sel);
        var fallback = null;
        for (var i = 0; i < list.length; i += 1) {
          var cand = list[i];
          if (!cand || isInsideExcludedZone(cand) || isSubagentTriggerNode(cand)) continue;
          if (isTriggerCandidateVisible(cand)) return cand;
          if (!fallback) fallback = cand;
        }
        if (fallback) return fallback;
        var glyphs = scope.querySelectorAll('.ag-cs-model-glyph');
        for (var j = 0; j < glyphs.length; j += 1) {
          var g = glyphs[j];
          var gBtn = g && typeof g.closest === 'function' ? g.closest('button, [role="button"]') : null;
          if (gBtn && !isInsideExcludedZone(gBtn) && !isSubagentTriggerNode(gBtn)) {
            if (isTriggerCandidateVisible(gBtn)) return gBtn;
            if (!fallback) fallback = gBtn;
          }
        }
        return fallback;
      }
      if (typeof scope.querySelector === 'function') {
        var single = scope.querySelector(sel);
        if (single && !isInsideExcludedZone(single) && !isSubagentTriggerNode(single)) return single;
      }
      return null;
    }

    function isHintConnected(doc, node) {
      if (!node || typeof node !== 'object' || node.isConnected === false) return false;
      if (node.parentNode) {
        var cur = node;
        var guard = 0;
        while (cur && guard < 64) {
          if (cur.isConnected === false) return false;
          if (doc && (cur === doc || cur === doc.body || cur === doc.documentElement)) return true;
          cur = cur.parentNode;
          guard += 1;
        }
        return false;
      }
      return true;
    }

    function findFallbackModelTrigger(doc, hintEl) {
      if (!doc || typeof doc.querySelector !== 'function') return null;
      var paneSel = '[data-testid="agent-input-box"], [data-testid="conversation-view"], .surface-composer-card, [data-tiling-pane]';
      if (isHintConnected(doc, hintEl)) {
        var fromHintDirect = findTriggerWithinScope(hintEl);
        if (fromHintDirect) return fromHintDirect;
        if (typeof hintEl.closest === 'function') {
          var hintPane = hintEl.closest(paneSel);
          if (hintPane) {
            var fromHintPane = findTriggerWithinScope(hintPane);
            if (fromHintPane) return fromHintPane;
          }
        }
      }
      var allTriggers = [];
      if (typeof doc.querySelectorAll === 'function') {
        try {
          var nodes = doc.querySelectorAll('[data-testid="model-selector-trigger"], [data-ag-pp-trigger="1"]');
          for (var i = 0; i < nodes.length; i += 1) {
            var n = nodes[i];
            if (!n || isInsideExcludedZone(n) || isSubagentTriggerNode(n)) continue;
            allTriggers.push(n);
            if (isTriggerExpanded(n) && isTriggerCandidateVisible(n)) return n;
          }
        } catch (eAll) {}
      }
      try {
        var act = doc.activeElement;
        if (act && act !== doc.body && act !== doc.documentElement && !isInsideExcludedZone(act)) {
          var actDirect = findTriggerWithinScope(act);
          if (actDirect) return actDirect;
          if (typeof act.closest === 'function') {
            var actPane = act.closest(paneSel);
            if (actPane) {
              var fromActPane = findTriggerWithinScope(actPane);
              if (fromActPane) return fromActPane;
            }
          }
        }
      } catch (eAct) {}
      var firstHidden = null;
      for (var k = 0; k < allTriggers.length; k += 1) {
        if (isTriggerCandidateVisible(allTriggers[k])) return allTriggers[k];
        if (!firstHidden) firstHidden = allTriggers[k];
      }
      if (firstHidden) return firstHidden;
      var explicit = doc.querySelector('[data-testid="model-selector-trigger"], [data-ag-pp-trigger="1"]');
      if (explicit && !isInsideExcludedZone(explicit)) return explicit;
      var glyph = doc.querySelector('.ag-cs-model-glyph');
      if (glyph && typeof glyph.closest === 'function') {
        var gBtn = glyph.closest('button, [role="button"]');
        if (gBtn && !isInsideExcludedZone(gBtn)) return gBtn;
      }
      return null;
    }

    function isModelTriggerLocked(triggerBtn, doc) {
      var btn = triggerBtn || findFallbackModelTrigger(doc);
      var hint = '';
      if (btn) {
        try {
          if (btn.disabled === true || (typeof btn.hasAttribute === 'function' && btn.hasAttribute('disabled'))) return true;
          if (typeof btn.getAttribute === 'function') {
            if (btn.getAttribute('aria-disabled') === 'true') return true;
            var dd = btn.getAttribute('data-disabled');
            if (dd !== null && dd !== undefined && dd !== 'false') return true;
            hint = (btn.getAttribute('aria-label') || '') + ' ' + (btn.getAttribute('title') || '');
            if (/cannot be changed while.*running|运行中.*无法切换/i.test(hint)) return true;
          }
          var cls = typeof btn.className === 'string' ? btn.className : '';
          if (cls && cls.indexOf('cursor-not-allowed') !== -1) return true;
          if (/\/btw\b|messages sent after this turn|下一轮/i.test(hint)) return false;
        } catch (eBtn) {}
      }
      var scope = null, hasExplicitPane = false;
      if (btn && typeof btn.closest === 'function') {
        scope = btn.closest('[data-testid="agent-input-box"]') || btn.closest('[data-testid="conversation-view"]');
        if (scope) hasExplicitPane = true;
      }
      if (!scope && !hasExplicitPane && doc && doc.activeElement && typeof doc.activeElement.closest === 'function') {
        var actBox = doc.activeElement.closest('[data-testid="agent-input-box"]') || doc.activeElement.closest('[data-testid="conversation-view"]');
        if (actBox && !isSubagentTriggerNode(actBox)) scope = actBox;
      }
      if (!scope && !hasExplicitPane && doc && typeof doc.querySelectorAll === 'function') {
        try {
          var boxes = doc.querySelectorAll('[data-testid="agent-input-box"]');
          for (var i = 0; i < boxes.length; i += 1) {
            if (boxes[i] && !isSubagentTriggerNode(boxes[i])) { scope = boxes[i]; break; }
          }
        } catch (eBox) {}
      }
      if (scope && typeof scope.querySelector === 'function') {
        try {
          var cancelBtn = scope.querySelector('[data-testid="input-cancel-button"]');
          if (cancelBtn && cancelBtn.hidden !== true && !(cancelBtn.style && cancelBtn.style.display === 'none')) return true;
        } catch (eCan) {}
      }
      return false;
    }

    function collectVisibleModelTriggerButtons(doc) {
      var found = [];
      if (!doc || typeof doc.querySelectorAll !== 'function') return found;
      var pushUnique = function (btn) {
        if (!btn || isInsideExcludedZone(btn)) return;
        if (found.indexOf(btn) === -1) found.push(btn);
      };
      try {
        var triggers = doc.querySelectorAll('[data-testid="model-selector-trigger"], [data-ag-pp-trigger="1"]');
        for (var i = 0; i < triggers.length; i += 1) {
          pushUnique(triggers[i]);
        }
        var glyphs = doc.querySelectorAll('.ag-cs-model-glyph');
        for (var j = 0; j < glyphs.length; j += 1) {
          var g = glyphs[j];
          if (g && typeof g.closest === 'function') {
            pushUnique(g.closest('button, [role="button"]'));
          }
        }
      } catch (e) {}
      return found;
    }

    /* ── Host Menu Dismiss & Commit ────────────────────────────────────────── */

    function dismissNativeHostMenu(ctx, doc) {
      if (ctx && typeof ctx.setIsOpen === 'function') {
        try {
          ctx.setIsOpen(false);
        } catch (e) {}
      }
      if (!doc || typeof doc.querySelectorAll !== 'function') return;
      try {
        var menus = doc.querySelectorAll(
          '[data-testid="model-selector-panel"], [data-radix-popper-content-wrapper] [role="menu"], [data-radix-popper-content-wrapper] [role="listbox"]'
        );
        for (var i = 0; i < menus.length; i += 1) {
          var menuEl = menus[i];
          if (menuEl && typeof menuEl.dispatchEvent === 'function' && typeof KeyboardEvent === 'function') {
            menuEl.dispatchEvent(
              new KeyboardEvent('keydown', {
                key: 'Escape',
                code: 'Escape',
                keyCode: 27,
                bubbles: true,
                cancelable: true,
              })
            );
          }
        }
      } catch (e) {}
    }

    function triggerDomMenuItemIfPresent(targetOption, doc) {
      if (!targetOption) return false;
      var domTarget = targetOption._domNode || targetOption.element || targetOption.el || null;
      if (!domTarget && doc && typeof doc.querySelectorAll === 'function' && targetOption.label) {
        try {
          var items = doc.querySelectorAll(
            '[data-testid="model-selector-panel"] [role="menuitem"], [data-testid="model-selector-panel"] [role="option"], [data-testid="model-selector-panel"] button, [role="menu"] [role="menuitem"], [role="listbox"] [role="option"]'
          );
          for (var i = 0; i < items.length; i += 1) {
            var candidate = items[i];
            if (!candidate || (candidate.classList && candidate.classList.contains('demo-native-item'))) continue;
            var t = typeof candidate.textContent === 'string' ? candidate.textContent.replace(/\s+/g, ' ').trim() : '';
            if (t === targetOption.label) {
              domTarget = candidate;
              break;
            }
          }
        } catch (e) {}
      }
      if (!domTarget) return false;
      try {
        if (typeof domTarget.click === 'function') {
          domTarget.click();
          return true;
        }
        if (typeof domTarget.dispatchEvent === 'function') {
          domTarget.dispatchEvent({
            type: 'click',
            button: 0,
            bubbles: true,
            cancelable: true,
            preventDefault: function () {},
            stopPropagation: function () {},
            stopImmediatePropagation: function () {},
          });
          return true;
        }
      } catch (e) {}
      return false;
    }

    function commitModelOption(ctx, targetOption, doc, onAfterCommit, anchorBtn) {
      if (!targetOption || !targetOption.label) return false;
      var applied = false;
      try {
        if (typeof targetOption.onClick === 'function') {
          targetOption.onClick(targetOption);
          applied = true;
        } else if (typeof targetOption.click === 'function' && !targetOption.nodeType) {
          targetOption.click();
          applied = true;
        }
        if (ctx && typeof ctx.onSelectModel === 'function') {
          ctx.onSelectModel(targetOption);
          ctx.selectedModel = targetOption;
          applied = true;
        }
        if (ctx && typeof ctx.setModelConfigByLabelForConversation === 'function') {
          ctx.setModelConfigByLabelForConversation(targetOption.label, ctx.conversationId, true);
          ctx.selectedModel = targetOption;
          triggerDomMenuItemIfPresent(targetOption, doc);
          if (typeof onAfterCommit === 'function') onAfterCommit(targetOption);
          return true;
        }
        if (ctx && typeof ctx.unwrappedSetSelectedModel === 'function') {
          var paneScope =
            anchorBtn && typeof anchorBtn.closest === 'function'
              ? anchorBtn.closest('[data-testid="agent-input-box"], [data-testid="conversation-view"]')
              : null;
          var editor =
            (paneScope && typeof paneScope.querySelector === 'function'
              ? paneScope.querySelector('[contenteditable="true"]')
              : null) ||
            (doc && typeof doc.querySelector === 'function' ? doc.querySelector('[contenteditable="true"]') : null);
          var prevActive = doc ? doc.activeElement : null;
          var blockEditorSteal = function (ev) {
            if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
            if (editor && typeof editor.blur === 'function') {
              try {
                editor.blur();
              } catch (e) {}
            }
          };
          if (editor && typeof editor.addEventListener === 'function') {
            editor.addEventListener('focus', blockEditorSteal, true);
          }
          try {
            ctx.unwrappedSetSelectedModel(targetOption);
            ctx.selectedModel = targetOption;
            if (editor && doc && doc.activeElement === editor && typeof editor.blur === 'function') {
              try {
                editor.blur();
              } catch (e) {}
              if (prevActive && prevActive !== editor && typeof prevActive.focus === 'function') {
                try {
                  prevActive.focus();
                } catch (e) {}
              }
            }
          } finally {
            if (editor && typeof editor.removeEventListener === 'function') {
              editor.removeEventListener('focus', blockEditorSteal, true);
            }
          }
          triggerDomMenuItemIfPresent(targetOption, doc);
          if (typeof onAfterCommit === 'function') onAfterCommit(targetOption);
          return true;
        }
        if (ctx && typeof ctx.setCurrentModelConfigByLabel === 'function') {
          ctx.setCurrentModelConfigByLabel(targetOption.label);
          ctx.selectedModel = targetOption;
          triggerDomMenuItemIfPresent(targetOption, doc);
          if (typeof onAfterCommit === 'function') onAfterCommit(targetOption);
          return true;
        }
        if (triggerDomMenuItemIfPresent(targetOption, doc)) {
          if (ctx) ctx.selectedModel = targetOption;
          applied = true;
        } else if (ctx && ctx._isDomMenuCtx) {
          ctx.selectedModel = targetOption;
          applied = true;
        }
      } catch (e) {}
      if (applied && typeof onAfterCommit === 'function') onAfterCommit(targetOption);
      return applied;
    }

    function commitOrchestratorPlannerPick(ctx, plannerOpt) {
      if (!ctx || !plannerOpt) return false;
      var pick = ctx.orchestratorPick;
      if (!pick || typeof pick !== 'object') return false;
      var applied = false;
      try {
        var valToSelect =
          plannerOpt.value !== undefined && plannerOpt.value !== null && plannerOpt.value !== ''
            ? plannerOpt.value
            : plannerOpt.modelId || plannerOpt.label;
        if (typeof pick.select === 'function') {
          pick.select(valToSelect, plannerOpt);
          applied = true;
        }
        pick.model = plannerOpt;
      } catch (e) {}
      return applied;
    }

    /* ── Orchestrator & Active State Synchronization ───────────────────────── */

    function formatOrchElementCompactBadge(slotZ, optSlot) {
      var zNum = Number(slotZ) || 6;
      var sym = optSlot && optSlot.symbol ? String(optSlot.symbol) : zNum === 1 ? 'H' : zNum === 10 ? 'Ne' : zNum === 18 ? 'Ar' : 'C';
      if (sym.length === 1) return '0·' + zNum + sym;
      return '0·' + sym;
    }

    function resolveAuxTwoLetterBadgeCode(groupIdOrText, fallbackTitle) {
      var probe = (String(groupIdOrText || '') + ' ' + String(fallbackTitle || '')).toLowerCase();
      if (/\bopus\b|claude-opus/.test(probe)) return 'OP';
      if (/\bsonnet\b|claude-sonnet/.test(probe)) return 'SN';
      if (/\bhaiku\b|claude-haiku/.test(probe)) return 'HK';
      if (/\b(?:claude|anthropic)\b/.test(probe)) return 'CL';
      if (/\bflash\b/.test(probe)) return 'FL';
      if (/\bcodex\b/.test(probe)) return 'CX';
      if (/\b(?:gpt|openai|gpt-oss)\b|\bo[134](?:-[a-z0-9]+)?\b/.test(probe)) return 'GP';
      var cleaned = String(fallbackTitle || groupIdOrText || 'AX').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      return cleaned.slice(0, 2) || 'AX';
    }

    function formatOrchAuxCompactBadge(auxIdOrText, fallbackTitle) {
      var probe = (String(auxIdOrText || '') + ' ' + String(fallbackTitle || '')).toLowerCase();
      if (/\bopus\b|claude-opus/.test(probe)) return '0·Op';
      if (/\bsonnet\b|claude-sonnet/.test(probe)) return '0·Sn';
      if (/\bhaiku\b|claude-haiku/.test(probe)) return '0·Hk';
      if (/\b(?:claude|anthropic)\b/.test(probe)) return '0·Cl';
      if (/\bflash\b/.test(probe)) return '0·Fl';
      if (/\bcodex\b/.test(probe)) return '0·Cx';
      if (/\b(?:gpt|openai|gpt-oss)\b|\bo[134](?:-[a-z0-9]+)?\b/.test(probe)) return '0·Gp';
      return '0·Ax';
    }

    function findHostOrchestratorOption(fullAuxSlots, activeHostCtx, plannerNameHint) {
      var orchSlot = fullAuxSlots && fullAuxSlots[0] && fullAuxSlots[0].id === 'orchestrator' ? fullAuxSlots[0] : null;
      if (orchSlot && Array.isArray(orchSlot.allOptions) && orchSlot.allOptions.length > 0) {
        if (plannerNameHint) {
          var hintLower = String(plannerNameHint).toLowerCase();
          for (var i = 0; i < orchSlot.allOptions.length; i += 1) {
            var cand = orchSlot.allOptions[i];
            if (cand && typeof cand.label === 'string' && cand.label.toLowerCase().indexOf(hintLower) !== -1) {
              return cand;
            }
          }
        }
        if (orchSlot.defaultOption) return orchSlot.defaultOption;
        return orchSlot.allOptions[0];
      }
      if (activeHostCtx && Array.isArray(activeHostCtx.modelOptions)) {
        for (var j = 0; j < activeHostCtx.modelOptions.length; j += 1) {
          var mo = activeHostCtx.modelOptions[j];
          if (mo && typeof mo.label === 'string' && /orchestrator|编排|调度器/i.test(mo.label)) {
            return mo;
          }
        }
      }
      return { label: 'Orchestrator', value: 'orchestrator', modelId: 'orchestrator' };
    }

    function resolvePlannerOptionForPick(orchRegistry, kind, zOrAuxId, effortCode, fallbackOpt) {
      if (orchRegistry) {
        var map =
          kind === 'element'
            ? orchRegistry.plannerByZ && orchRegistry.plannerByZ.get(zOrAuxId)
            : orchRegistry.plannerByAuxId && orchRegistry.plannerByAuxId.get(zOrAuxId);
        if (map instanceof Map && map.size > 0) {
          if (effortCode && map.has(effortCode)) return map.get(effortCode);
          if (map.has('high')) return map.get('high');
          var firstVal = map.values().next();
          if (firstVal && !firstVal.done) return firstVal.value;
        }
      }
      return fallbackOpt || null;
    }

    function findMatchingEffortLevel(levels, rawEffort) {
      var want = normalizeEffortToken(rawEffort);
      if (!want || !Array.isArray(levels)) return null;
      for (var i = 0; i < levels.length; i += 1) {
        var lv = levels[i];
        if (!lv) continue;
        if (lv.effort === want || normalizeEffortToken(lv.effort) === want) return lv;
      }
      return null;
    }

    function resolveLevelForElement(entry, preferredEffort, rememberedLocal, rememberedShared) {
      if (!entry || !entry.levels || !entry.levels.length) return null;
      var candidates = [preferredEffort, rememberedLocal, rememberedShared, 'high', 'medium'];
      for (var c = 0; c < candidates.length; c += 1) {
        var hit = findMatchingEffortLevel(entry.levels, candidates[c]);
        if (hit) return hit;
      }
      return entry.levels[entry.levels.length - 1];
    }

    function resolveLevelForAuxSlot(auxSlot, preferredEffort, rememberedLocal, rememberedShared) {
      if (!auxSlot || !auxSlot.levels || !auxSlot.levels.length) return null;
      var candidates = [preferredEffort, rememberedLocal, rememberedShared, 'high', 'medium'];
      for (var c = 0; c < candidates.length; c += 1) {
        var hit = findMatchingEffortLevel(auxSlot.levels, candidates[c]);
        if (hit) return hit;
      }
      for (var j = 0; j < auxSlot.levels.length; j += 1) {
        if (auxSlot.defaultOption && auxSlot.levels[j].option === auxSlot.defaultOption) {
          return auxSlot.levels[j];
        }
      }
      return auxSlot.levels[0];
    }

    function syncHostWithActiveState(params) {
      var p = params || {};
      var doc = p.doc || null;
      var rt = p.root || (typeof globalThis !== 'undefined' ? globalThis : null);
      var activeHostCtx = p.activeHostCtx || null;
      var orchLatched = Boolean(p.orchLatched);
      var selectedZ = p.selectedZ !== undefined ? p.selectedZ : null;
      var selectedAuxIndex = p.selectedAuxIndex !== undefined ? p.selectedAuxIndex : null;
      var availableByZ = p.availableByZ;
      var auxSlots = p.auxSlots || [];
      var fullAuxSlots = p.fullAuxSlots || auxSlots;
      var activeEffortByZ = p.activeEffortByZ;
      var activeEffortByAux = p.activeEffortByAux;
      var orchRegistry = p.orchRegistry || null;
      var slotByZ = p.slotByZ || null;
      var onAfterCommit = p.syncMiniKeycapBadges || p.onAfterCommit || null;
      var prevCommittedZ = p.activeCommittedElementZ !== undefined ? p.activeCommittedElementZ : null;
      var inferOrchBadge = p.inferOrchCompactBadgeFromHost;
      var anchorBtn = p.anchorBtn || null;

      var result = {
        committed: false,
        hasModified: false,
        activeCommittedElementZ: prevCommittedZ,
        activeCommittedAuxBadge: p.activeCommittedAuxBadge || null,
      };

      if (orchLatched) {
        if (selectedZ !== null && availableByZ && availableByZ.has(selectedZ)) {
          var elEntry = availableByZ.get(selectedZ);
          var elSlot = slotByZ && typeof slotByZ.get === 'function' ? slotByZ.get(selectedZ) : null;
          var memElEff = getRememberedEffort(rt, doc, elEntry.baseName || elEntry.name, true, p);
          var prefElEff = (activeEffortByZ && activeEffortByZ.get(selectedZ)) || '';
          var elChosen = resolveLevelForElement(elEntry, '', prefElEff, memElEff);
          if (elChosen && activeEffortByZ) activeEffortByZ.set(selectedZ, elChosen.effort);
          if (elChosen) writeSharedEffortMemory(rt, doc, elEntry.baseName || elEntry.name, elChosen.effort, true, p);
          var elPlannerOpt = resolvePlannerOptionForPick(
            orchRegistry,
            'element',
            selectedZ,
            elChosen ? elChosen.effort : 'high',
            elChosen ? elChosen.option : null
          );
          var orchOptEl = findHostOrchestratorOption(
            fullAuxSlots,
            activeHostCtx,
            elEntry.name || (elSlot && elSlot.name) || ''
          );
          result.activeCommittedElementZ = null;
          result.activeCommittedAuxBadge = {
            id: 'orchestrator',
            label: orchOptEl.label,
            shortLabel: formatOrchElementCompactBadge(selectedZ, elSlot),
            miniKey: 'orchestrator',
          };
          var didCommitOrchEl = commitModelOption(activeHostCtx, orchOptEl, doc, onAfterCommit, anchorBtn);
          var didPickEl = commitOrchestratorPlannerPick(activeHostCtx, elPlannerOpt);
          if (didCommitOrchEl || didPickEl) {
            result.committed = true;
            result.hasModified = true;
          }
          if (typeof onAfterCommit === 'function') onAfterCommit();
          return result;
        }
        if (selectedAuxIndex !== null && selectedAuxIndex > 0 && auxSlots[selectedAuxIndex]) {
          var aSlot = auxSlots[selectedAuxIndex];
          var memAuxEff = getRememberedEffort(rt, doc, aSlot.title || aSlot.shortLabel, true, p);
          var prefAuxEff = (activeEffortByAux && activeEffortByAux.get(selectedAuxIndex)) || '';
          var aChosen = resolveLevelForAuxSlot(aSlot, '', prefAuxEff, memAuxEff);
          if (aChosen && activeEffortByAux) activeEffortByAux.set(selectedAuxIndex, aChosen.effort);
          if (aChosen) writeSharedEffortMemory(rt, doc, aSlot.title || aSlot.shortLabel, aChosen.effort, true, p);
          var aFallbackOpt = (aChosen && aChosen.option) || aSlot.defaultOption;
          var aPlannerOpt = resolvePlannerOptionForPick(
            orchRegistry,
            'aux',
            aSlot.id,
            aChosen ? aChosen.effort : 'high',
            aFallbackOpt
          );
          var orchOptAux = findHostOrchestratorOption(fullAuxSlots, activeHostCtx, aSlot.shortLabel || aSlot.title || '');
          result.activeCommittedElementZ = null;
          result.activeCommittedAuxBadge = {
            id: 'orchestrator',
            label: orchOptAux.label,
            shortLabel: formatOrchAuxCompactBadge(aSlot.id, aSlot.shortLabel || aSlot.title),
            miniKey: 'orchestrator',
          };
          var didCommitOrchAux = commitModelOption(activeHostCtx, orchOptAux, doc, onAfterCommit, anchorBtn);
          var didPickAux = commitOrchestratorPlannerPick(activeHostCtx, aPlannerOpt);
          if (didCommitOrchAux || didPickAux) {
            result.committed = true;
            result.hasModified = true;
          }
          if (typeof onAfterCommit === 'function') onAfterCommit();
          return result;
        }
        return result;
      }

      if (selectedZ !== null && availableByZ && availableByZ.has(selectedZ)) {
        var stEntry = availableByZ.get(selectedZ);
        var memStEff = getRememberedEffort(rt, doc, stEntry.baseName || stEntry.name, false, p);
        var prefStEff = (activeEffortByZ && activeEffortByZ.get(selectedZ)) || '';
        var stChosen = resolveLevelForElement(stEntry, '', prefStEff, memStEff);
        result.activeCommittedAuxBadge = null;
        result.activeCommittedElementZ = selectedZ;
        if (stChosen) {
          if (activeEffortByZ) activeEffortByZ.set(selectedZ, stChosen.effort);
          writeSharedEffortMemory(rt, doc, stEntry.baseName || stEntry.name, stChosen.effort, false, p);
          if (commitModelOption(activeHostCtx, stChosen.option, doc, onAfterCommit, anchorBtn)) {
            result.committed = true;
            result.hasModified = true;
          } else if (typeof onAfterCommit === 'function') {
            onAfterCommit();
          }
        }
        return result;
      }

      if (selectedAuxIndex !== null && selectedAuxIndex >= 0 && auxSlots[selectedAuxIndex]) {
        var stAux = auxSlots[selectedAuxIndex];
        var memStAuxEff = getRememberedEffort(rt, doc, stAux.title || stAux.shortLabel, false, p);
        var prefStAuxEff = (activeEffortByAux && activeEffortByAux.get(selectedAuxIndex)) || '';
        var stAuxChosen = resolveLevelForAuxSlot(stAux, '', prefStAuxEff, memStAuxEff);
        var stOpt = (stAuxChosen && stAuxChosen.option) || stAux.defaultOption;
        if (stAuxChosen) {
          if (activeEffortByAux) activeEffortByAux.set(selectedAuxIndex, stAuxChosen.effort);
          if (stAux.id !== 'orchestrator') {
            writeSharedEffortMemory(rt, doc, stAux.title || stAux.shortLabel, stAuxChosen.effort, false, p);
          }
        }
        var prevElemZForOrch = prevCommittedZ;
        result.activeCommittedElementZ = null;
        if (stOpt) {
          var stShortBadge =
            stAux.id === 'orchestrator'
              ? prevElemZForOrch !== null
                ? formatOrchElementCompactBadge(
                    prevElemZForOrch,
                    slotByZ && typeof slotByZ.get === 'function' ? slotByZ.get(prevElemZForOrch) : null
                  )
                : typeof inferOrchBadge === 'function'
                ? inferOrchBadge(activeHostCtx, stOpt.label)
                : '0·6C'
              : resolveAuxTwoLetterBadgeCode(stAux.id, stAux.title || stOpt.label);
          result.activeCommittedAuxBadge = {
            id: stAux.id,
            label: stOpt.label,
            shortLabel: stShortBadge,
            miniKey: stAux.miniKey,
          };
          if (commitModelOption(activeHostCtx, stOpt, doc, onAfterCommit, anchorBtn)) {
            result.committed = true;
            result.hasModified = true;
          } else if (typeof onAfterCommit === 'function') {
            onAfterCommit();
          }
        }
      }
      return result;
    }

    return {
      ROOT_ID: ROOT_ID,
      DEFAULT_MAX_CONTEXT_TOKENS: DEFAULT_MAX_CONTEXT_TOKENS,
      EFFORT_MEMORY_KEY: EFFORT_MEMORY_KEY,
      EFFORT_ORDER: EFFORT_ORDER,
      EFFORT_LABELS: EFFORT_LABELS,
      MODEL_TRIGGER_TEXT_RE: MODEL_TRIGGER_TEXT_RE,
      EXCLUDED_FAMILY_RE: EXCLUDED_FAMILY_RE,
      getReactFiber: getReactFiber,
      readHostModelContextFromFiber: readHostModelContextFromFiber,
      readHostModelContextFromDomMenu: readHostModelContextFromDomMenu,
      readHostModelContext: readHostModelContext,
      commitModelOption: commitModelOption,
      commitOrchestratorPlannerPick: commitOrchestratorPlannerPick,
      triggerDomMenuItemIfPresent: triggerDomMenuItemIfPresent,
      syncHostWithActiveState: syncHostWithActiveState,
      findFallbackModelTrigger: findFallbackModelTrigger,
      isModelTriggerLocked: isModelTriggerLocked,
      collectVisibleModelTriggerButtons: collectVisibleModelTriggerButtons,
      matchModelTriggerButton: matchModelTriggerButton,
      readCleanButtonLabel: readCleanButtonLabel,
      dismissNativeHostMenu: dismissNativeHostMenu,
      readHostContextTelemetry: readHostContextTelemetry,
      formatCompactTokensK: formatCompactTokensK,
      parseTokenStringNumber: parseTokenStringNumber,
      suppressNativeTooltip: suppressNativeTooltip,
      setHoldTooltipSuppression: setHoldTooltipSuppression,
      setOpenTooltipSuppression: setOpenTooltipSuppression,
      isEffortMemoryEnabled: isEffortMemoryEnabled,
      normalizeEffortToken: normalizeEffortToken,
      readSharedEffortMemory: readSharedEffortMemory,
      writeSharedEffortMemory: writeSharedEffortMemory,
      getRememberedEffort: getRememberedEffort,
      isInsideExcludedZone: isInsideExcludedZone,
      isInsideExcludedZoneForMenuScan: isInsideExcludedZoneForMenuScan,
      isLikelyComposerToolbar: isLikelyComposerToolbar,
      isOwnedDecorationNode: isOwnedDecorationNode,
      formatOrchElementCompactBadge: formatOrchElementCompactBadge,
      formatOrchAuxCompactBadge: formatOrchAuxCompactBadge,
      resolveAuxTwoLetterBadgeCode: resolveAuxTwoLetterBadgeCode,
      findHostOrchestratorOption: findHostOrchestratorOption,
      resolvePlannerOptionForPick: resolvePlannerOptionForPick,
      resolveLevelForElement: resolveLevelForElement,
      resolveLevelForAuxSlot: resolveLevelForAuxSlot,
    };
  }
);

/**
 * patches/prism-picker/orch-live-badge.js - Obsidian Prism Live Telemetry Invoked Model Reader & Scoped Observer for the Orchestrator Badge.
 *
 * VENDORED VERBATIM, UNMODIFIED, from RMvdesi/obsidian-prism
 * vendor/periodic-picker/orch-live-badge.js @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored 2026-12-01 (slice B). Original file header + license intact
 * below; only this fork provenance header was added above the original
 * content. See NOTICE-PRISM.md for attribution and the fork-side
 * adaptations (host-bridge rebind, touch_model_menu coordination).
 */
/**
 * Obsidian Prism - Live Telemetry Invoked Model Reader & Scoped Observer for Orchestrator Badge
 *
 * Contract:
 *   globalThis.__agPeriodicOrchLiveBadge (Browser) / module.exports (Node)
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module && typeof module.exports === 'object') {
    module.exports = api;
  }
  if (root && typeof root === 'object') {
    root.__agPeriodicOrchLiveBadge = api;
  }
  if (typeof globalThis === 'object' && globalThis) {
    globalThis.__agPeriodicOrchLiveBadge = api;
  }
  if (typeof window === 'object' && window) {
    window.__agPeriodicOrchLiveBadge = api;
  }
})(
  typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this,
  function () {
    'use strict';

    var BAR_SELECTOR = '[data-ag-prism-pulse-bar], #ag-prism-pulse-bar, [data-ag-pulse-bar="true"], #ag-pulse-status-bar';
    var ORCH_LABEL_RE = /orchestrator|\u7f16\u6392|\u8c03\u5ea6\u5668/i;
    var ORCH_ONLY_RE = /^(?:orchestrator|\u7f16\u6392|\u8c03\u5ea6\u5668)$/i;

    function resolvePulseHostForTelemetry(doc, rt, opts) {
      var anchor = opts && opts.anchorBtn ? opts.anchorBtn : null;
      var tel = rt && rt.__agPrismTelemetry;
      try {
        if (anchor && tel && typeof tel.getBarForView === 'function') {
          var byView = tel.getBarForView(anchor);
          if (byView && byView.shadowRoot) return byView;
        }
      } catch (e0) {}
      try {
        if (anchor && typeof anchor.closest === 'function') {
          var inputPane = anchor.closest('[data-testid="agent-input-box"]');
          if (inputPane && typeof inputPane.querySelector === 'function') {
            var inputBar = inputPane.querySelector(BAR_SELECTOR);
            if (inputBar && inputBar.shadowRoot) return inputBar;
          }
          var convPane = anchor.closest('[data-testid="conversation-view"]');
          if (convPane && convPane !== inputPane && typeof convPane.querySelector === 'function') {
            var convBar = convPane.querySelector(BAR_SELECTOR);
            if (convBar && convBar.shadowRoot) return convBar;
          }
        }
      } catch (e1) {}
      try {
        if (tel && typeof tel.getActiveBar === 'function') {
          var actBar = tel.getActiveBar();
          if (actBar && actBar.shadowRoot) return actBar;
        }
      } catch (e2) {}
      try {
        if (!doc) return null;
        return (
          (typeof doc.getElementById === 'function' &&
            (doc.getElementById('ag-prism-pulse-bar') || doc.getElementById('ag-pulse-status-bar'))) ||
          (typeof doc.querySelector === 'function' && doc.querySelector(BAR_SELECTOR)) ||
          null
        );
      } catch (e3) {
        return null;
      }
    }

    function resolveLiveModelDomNode(doc, rt, opts) {
      var pulseHost = resolvePulseHostForTelemetry(doc, rt, opts);
      var sr = pulseHost && pulseHost.shadowRoot;
      if (!sr) return null;
      var node =
        (typeof sr.getElementById === 'function' && sr.getElementById('context-model')) ||
        (typeof sr.querySelector === 'function' && sr.querySelector('#context-model')) ||
        null;
      return node ? { pulseHost: pulseHost, node: node } : null;
    }

    function sanitizeLiveInvokedModelLabel(raw) {
      var s = String(raw || '').replace(/\s+/g, ' ').trim();
      if (!s || s === '\u2014' || s === '-') return '';
      if (/^antigravity\s+model$/i.test(s)) return '';
      if (ORCH_ONLY_RE.test(s)) return '';
      return s;
    }

    function readHostLiveInvokedModel(doc, rt, opts) {
      var tel = rt && rt.__agPrismTelemetry;
      var anchor = opts && opts.anchorBtn ? opts.anchorBtn : null;
      try {
        var hit = resolveLiveModelDomNode(doc, rt, opts);
        if (hit && hit.node) {
          var domModel = sanitizeLiveInvokedModelLabel(hit.node.textContent);
          if (domModel) {
            var isFallbackBar =
              typeof hit.pulseHost.getAttribute === 'function' &&
              hit.pulseHost.getAttribute('data-ag-prism-fallback') === '1';
            var skipLocalEst = false;
            if (isFallbackBar && tel && typeof tel.getSnapshotForBar === 'function') {
              try {
                var hostSnap = tel.getSnapshotForBar(hit.pulseHost);
                if (hostSnap && hostSnap.connection === 'local-estimate') skipLocalEst = true;
              } catch (eSnap0) {}
            }
            if (!skipLocalEst) return domModel;
          }
        }
      } catch (eDom) {}
      try {
        if (tel && typeof tel.getSnapshotForBar === 'function') {
          var scopedBar =
            anchor && typeof tel.getBarForView === 'function'
              ? tel.getBarForView(anchor)
              : typeof tel.getActiveBar === 'function'
              ? tel.getActiveBar()
              : null;
          var snap = tel.getSnapshotForBar(scopedBar || anchor);
          if (snap && typeof snap === 'object' && snap.connection !== 'local-estimate' && snap.speed) {
            var snapModel = sanitizeLiveInvokedModelLabel(
              (snap.speed.context && snap.speed.context.model) || snap.speed.model || ''
            );
            if (snapModel) return snapModel;
          }
        }
      } catch (eSnap1) {}
      return '';
    }

    function resolveLiveOrchBadge(btn, ctx) {
      if (!btn || !ctx || !ctx.catalog || !ctx.hostBridge) return null;
      var liveModel = readHostLiveInvokedModel(ctx.doc, ctx.root, { anchorBtn: btn });
      if (!liveModel) return null;
      var elP = ctx.catalog.parseElementModelLabel(liveModel);
      if (elP) {
        var slot = ctx.slotByZ && typeof ctx.slotByZ.get === 'function' ? ctx.slotByZ.get(elP.slotZ) : null;
        return {
          shortLabel: ctx.hostBridge.formatOrchElementCompactBadge(elP.slotZ, slot),
          miniKey: elP.slotZ === 1 ? 1 : 'orchestrator',
          liveModel: liveModel,
          slotZ: elP.slotZ,
        };
      }
      if (/\b(?:opus|sonnet|haiku|claude|flash|gpt|codex)\b/i.test(liveModel)) {
        return {
          shortLabel: ctx.hostBridge.formatOrchAuxCompactBadge(liveModel, liveModel),
          miniKey: 'orchestrator',
          liveModel: liveModel,
          slotZ: null,
        };
      }
      return null;
    }

    function isOrchTriggerButton(btn, hostBridge) {
      if (!btn || !hostBridge) return false;
      var lbl = hostBridge.readCleanButtonLabel(btn, false);
      if (ORCH_LABEL_RE.test(lbl)) return true;
      try {
        var badge = typeof btn.querySelector === 'function' ? btn.querySelector('.ag-pp-mini-keycap') : null;
        if (badge && typeof badge.getAttribute === 'function' && badge.getAttribute('data-aux-id') === 'orchestrator') {
          return true;
        }
      } catch (e) {}
      return false;
    }

    function createLiveModelObserverManager(ctx) {
      var observers = new Map();
      var attachTimer = 0;
      var attachAttempts = 0;

      function clearAttachTimer() {
        if (attachTimer && ctx.clearTimer) {
          ctx.clearTimer(attachTimer);
          attachTimer = 0;
        }
      }

      function disconnect() {
        clearAttachTimer();
        attachAttempts = 0;
        observers.forEach(function (obs) {
          try { obs.disconnect(); } catch (e) {}
        });
        observers.clear();
      }

      function ensure(buttons) {
        if (!ctx || !ctx.doc || !ctx.hostBridge) return;
        var activeNodes = new Set();
        var hasOrchBtn = false;
        var missingNode = false;
        var ObsCtor =
          (ctx.root && ctx.root.MutationObserver) ||
          (typeof MutationObserver === 'function' ? MutationObserver : null);
        for (var i = 0; i < buttons.length; i += 1) {
          var btn = buttons[i];
          if (!isOrchTriggerButton(btn, ctx.hostBridge)) continue;
          hasOrchBtn = true;
          var hit = resolveLiveModelDomNode(ctx.doc, ctx.root, { anchorBtn: btn });
          if (hit && hit.node) {
            // Hard guard: strictly observe ONLY the scoped #context-model node (never document/body/documentElement)
            if (hit.node === ctx.doc || hit.node === ctx.doc.body || hit.node === ctx.doc.documentElement) continue;
            activeNodes.add(hit.node);
            if (ObsCtor && !observers.has(hit.node)) {
              try {
                var mo = new ObsCtor(function () {
                  if (ctx.isActive && ctx.isActive()) ctx.scheduleBadgeSync(30);
                });
                mo.observe(hit.node, { childList: true, characterData: true, subtree: true });
                observers.set(hit.node, mo);
              } catch (eMo) {}
            }
          } else {
            missingNode = true;
          }
        }
        observers.forEach(function (obs, node) {
          if (!activeNodes.has(node) || (node && node.isConnected === false)) {
            try { obs.disconnect(); } catch (e) {}
            observers.delete(node);
          }
        });
        var rt = ctx.root;
        var hasTelemetryHost = Boolean(rt && (rt.agPulseHost || rt.__agPrismTelemetry || rt.__agCsPulseBridgeInst));
        if (!hasOrchBtn || !missingNode || !hasTelemetryHost) {
          clearAttachTimer();
          attachAttempts = 0;
          return;
        }
        if (!attachTimer && attachAttempts < 10 && ctx.setTimer) {
          attachTimer = ctx.setTimer(function () {
            attachTimer = 0;
            attachAttempts += 1;
            if (ctx.isActive && ctx.isActive()) ctx.scheduleBadgeSync(0);
          }, 600);
        }
      }

      return {
        ensure: ensure,
        disconnect: disconnect,
      };
    }

    return {
      resolvePulseHostForTelemetry: resolvePulseHostForTelemetry,
      resolveLiveModelDomNode: resolveLiveModelDomNode,
      sanitizeLiveInvokedModelLabel: sanitizeLiveInvokedModelLabel,
      readHostLiveInvokedModel: readHostLiveInvokedModel,
      resolveLiveOrchBadge: resolveLiveOrchBadge,
      createLiveModelObserverManager: createLiveModelObserverManager,
    };
  }
);

/**
 * patches/prism-picker/periodic-2d-style.js - Obsidian Prism Standard 2D Periodic Model Picker Styles & Precision Drawer Motion.
 *
 * VENDORED VERBATIM, UNMODIFIED, from RMvdesi/obsidian-prism
 * vendor/periodic-picker/periodic-2d-style.js @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored 2026-12-01 (slice B). Original file header + license intact
 * below; only this fork provenance header was added above the original
 * content. See NOTICE-PRISM.md for attribution and the fork-side
 * adaptations (host-bridge rebind, touch_model_menu coordination).
 */
// Obsidian Prism - Standard 2D Periodic Model Picker Styles & Precision Drawer Motion (v4)
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module && typeof module.exports === 'object') module.exports = api;
  if (root && typeof root === 'object') root.__agPeriodic2dStyle = api;
  if (typeof globalThis === 'object' && globalThis) globalThis.__agPeriodic2dStyle = api;
  if (typeof window === 'object' && window) window.__agPeriodic2dStyle = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var STYLE_ID = 'ag-prism-periodic-picker-css';
  var ROOT_ID = 'ag-prism-periodic-picker-root';
  var ROOT_MARKER_ATTR = 'data-ag-prism-periodic-picker';
  var SVG_NS = 'http://www.w3.org/2000/svg';
  var R = '#' + ROOT_ID, P = R + ' .ag-pp2d-', C = P + 'cell', A = C + '.is-avail';
  var N = R + '[data-compact="narrow"] .ag-pp2d-', X = R + '[data-compact="xs"] .ag-pp2d-';
  var S = R + '[data-short-viewport="1"] .ag-pp2d-';
  var M_EL = ':is(.ag-pp2d-shell,.ag-pp2d-veil,.ag-pp2d-spot,.ag-pp2d-well,.ag-pp2d-effort-cursor,.ag-pp2d-effort-btn,.ag-pp2d-cell,.ag-pp2d-num,.ag-pp2d-ripple,.ag-pp2d-aux-btn,.ag-pp2d-close-btn)';
  function noAnim(pre) { return pre + ' ' + M_EL + ',' + pre + ' .ag-pp2d-veil::before,' + pre + ' .ag-pp2d-cell::before,' + pre + ' .ag-pp2d-cell::after'; }

  function M(t, sel) { return R + '[data-motion="' + t + '"]' + (sel || ''); }
  function elDef(k, fg, pr, s1, s2, sb, gl, rgb) {
    var p = '--p2-el' + k;
    return p + '-fg:' + fg + ';' + p + '-prism:' + pr + ';' + p + '-sel:linear-gradient(158deg,' + s1 + ' 0%,' + s2 + ' 100%);' + p + '-sel-bd:' + sb + ';' + p + '-glow:' + gl + ';' + p + '-rgb:' + rgb + ';';
  }
  function elBind(z) {
    var k = '--p2-el' + z;
    return A + '[data-z="' + z + '"]{--p2-el-fg:var(' + k + '-fg);--p2-el-prism:var(' + k + '-prism);--p2-el-sel:var(' + k + '-sel);--p2-el-sel-bd:var(' + k + '-sel-bd);--p2-el-glow:var(' + k + '-glow);--p2-el-rgb:var(' + k + '-rgb);}';
  }
  function followBind(z) {
    return R + '[data-accent="follow"][data-active-z="' + z + '"]{--p2-cursor:var(--p2-el' + z + '-prism);--p2-active-rgb:var(--p2-el' + z + '-rgb);}';
  }

  var KIT_KEYS = [
    'float-bg', 'mist-bg', 'mist-bd', 'mist-inner', 'spot-rgb', 'hairline', 'float-shadow',
    'fg', 'sub', 'aux-idle', 'dim', 'blind-fg', 'blind-num', 'blind-hover-bg', 'blind-hover-ring', 'blind-hover-fg',
    'near1-bg', 'near1-fg', 'near1-num', 'near2-bg', 'near2-fg', 'near2-num',
    'rail-line', 'cursor', 'focus', 'aux-accent', 'lock-dash', 'lock-dot', 'lock-fg',
    'hover-wash', 'idle-bg', 'idle-hover', 'idle-bevel',
  ];
  function kitVars(vals) {
    var out = '';
    for (var i = 0; i < KIT_KEYS.length; i += 1) if (vals[i] !== undefined) out += '--p2-' + KIT_KEYS[i] + ':' + vals[i] + ';';
    return out;
  }

  var OBSIDIAN_KIT = kitVars([
    '#111319', 'linear-gradient(180deg,rgba(20,24,35,0.44) 0%,rgba(13,16,24,0.38) 58%,rgba(9,11,18,0.34) 100%)',
    'rgba(255,255,255,0.062)', 'inset 0 1px 0 rgba(255,255,255,0.036)', '186,214,255', 'rgba(210,224,255,0.072)', '0 12px 32px rgba(0,0,0,0.44)',
    '#F1F5FA', '#A3B0C6', '#96A3B8', '#95A2B8', '#485165', '#343C4D', 'rgba(210,224,255,0.074)', 'rgba(210,224,255,0.17)', '#E4ECF8',
    'rgba(196,218,255,0.018)', '#91A1BA', '#6E7F9A', 'transparent', '#66748C', '#4D586F',
    'rgba(210,224,255,0.13)', '#669DF6', '#60A5FA', '#E08A5B', 'rgba(154,166,184,0.32)', '#7E8A9E', '#6E7A8E',
    'rgba(255,255,255,0.058)', 'rgba(255,255,255,0.028)', 'rgba(255,255,255,0.066)', 'rgba(255,255,255,0.055)',
  ]);
  var WARM_KIT = kitVars([
    '#171513', 'linear-gradient(180deg,rgba(31,26,22,0.44) 0%,rgba(22,19,16,0.38) 58%,rgba(16,14,12,0.34) 100%)',
    'rgba(248,232,212,0.066)', 'inset 0 1px 0 rgba(255,244,228,0.040)', '246,222,196', 'rgba(240,220,196,0.078)', '0 12px 32px rgba(0,0,0,0.44)',
    '#F5F0E9', '#BDB0A1', '#A79B8D', '#A5998B', '#5A5148', '#433C35', 'rgba(245,230,210,0.072)', 'rgba(245,230,210,0.17)', '#EEE3D6',
    'rgba(245,228,205,0.018)', '#A89B8C', '#827567', 'transparent', '#786D62', '#5D544A',
    'rgba(240,220,196,0.14)', '#D97757', '#E59A6E', '#E08A5B', 'rgba(196,178,158,0.34)', '#9A8B7C', '#807467',
    'rgba(245,230,210,0.058)', 'rgba(245,230,210,0.030)', 'rgba(245,230,210,0.068)', 'rgba(255,244,228,0.058)',
  ]);
  var CRYSTAL_KIT = kitVars([
    '#F4F7FB', 'linear-gradient(180deg,rgba(255,255,255,0.74) 0%,rgba(244,248,254,0.60) 58%,rgba(236,242,251,0.52) 100%)',
    'rgba(15,23,42,0.082)', 'inset 0 1px 0 rgba(255,255,255,0.84)', '37,99,235', 'rgba(15,23,42,0.078)', '0 10px 28px rgba(15,23,42,0.10)',
    '#0F172A', '#445269', '#516078', '#55637A', '#8391A6', '#A3AFC2', 'rgba(15,23,42,0.058)', 'rgba(15,23,42,0.14)', '#1E293B',
    'rgba(37,99,235,0.018)', '#4E5D75', '#708097', 'transparent', '#707E95', '#919DB1',
    'rgba(15,23,42,0.12)', '#2563EB', '#2563EB', '#C25929', 'rgba(71,85,105,0.34)', '#64748B', '#68768C',
    'rgba(15,23,42,0.048)', 'rgba(255,255,255,0.64)', 'rgba(255,255,255,0.94)', 'rgba(255,255,255,0.72)',
  ]);
  var ALABASTER_KIT = kitVars([
    '#F6F4EE', 'linear-gradient(180deg,rgba(255,253,248,0.75) 0%,rgba(246,242,233,0.61) 58%,rgba(239,234,223,0.53) 100%)',
    'rgba(52,40,26,0.088)', 'inset 0 1px 0 rgba(255,254,250,0.86)', '180,104,52', 'rgba(52,40,26,0.082)', '0 10px 28px rgba(42,32,20,0.10)',
    '#1C1814', '#51483E', '#5D544A', '#61584D', '#8D8478', '#ADA497', 'rgba(42,32,20,0.060)', 'rgba(42,32,20,0.14)', '#2A241E',
    'rgba(180,104,52,0.018)', '#5D5246', '#807465', 'transparent', '#7E7468', '#9B9285',
    'rgba(52,40,26,0.13)', '#C25934', '#B45309', '#B54D28', 'rgba(98,88,74,0.34)', '#78716C', '#746C61',
    'rgba(42,32,20,0.050)', 'rgba(255,253,249,0.68)', 'rgba(255,255,255,0.95)', 'rgba(255,255,255,0.76)',
  ]);

  /* 100% Pure ASCII CSS, 0 :has(), Precision Drawer 0fr<->1fr + Native Top Prism Reflection Stage */
  var PICKER_2D_CSS = [
    R + '{position:relative;inset:auto;z-index:24;flex:0 0 auto;width:100%;box-sizing:border-box;display:grid;grid-template-rows:0fr;grid-template-columns:minmax(0,1fr);justify-items:center;padding:0 10px;overflow:hidden;isolation:isolate;contain:layout style;font-family:"Inter","SF Pro Display",-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Noto Sans SC",sans-serif;',
    OBSIDIAN_KIT,
    '--p2-active-rgb:79,139,255;--p2-spot-alpha:0.095;--p2-spot-mid:0.030;--p2-veil-alpha:0.13;--p2-sheen:rgba(255,255,255,0.34);--p2-cur-glow:0.32;',
    '--p2-el-ey:0.38;--p2-el-ex:0.12;--p2-el-hey:0.56;--p2-el-hex:0.24;--p2-sel-facet:rgba(255,255,255,0.52);--p2-sel-sheen:rgba(255,255,255,0.19);',
    elDef(1, '#A4E0FC', '#38BDF8', '#1CA7EC', '#0284C7', 'rgba(158,229,255,0.74)', 'rgba(56,189,248,0.30)', '56,189,248'),
    elDef(6, '#BDD6FE', '#4F8BFF', '#3B82F6', '#1D4ED8', 'rgba(173,209,255,0.74)', 'rgba(59,130,246,0.32)', '79,139,255'),
    elDef(10, '#FCD4C2', '#F0784C', '#EA6738', '#C2410C', 'rgba(255,202,175,0.74)', 'rgba(234,103,56,0.30)', '240,120,76'),
    elDef(18, '#DACAFE', '#9370F8', '#8B5CF6', '#6D28D9', 'rgba(220,204,255,0.74)', 'rgba(139,92,246,0.32)', '147,112,248'),
    elDef('f', '#CBD5E1', '#669DF6', '#3B82F6', '#2563EB', 'rgba(165,204,255,0.68)', 'rgba(59,130,246,0.28)', '102,157,246'),
    '--p2-orch-fg:#F2DFBA;--p2-orch-line:linear-gradient(90deg,#A78BFA 0%,#EAB308 100%);--p2-sel-ink:#FFFFFF;--p2-radius:10px;--p2-cell-r:4px;',
    '--p2-open-dur:190ms;--p2-close-dur:165ms;--p2-open-ease:cubic-bezier(0.22,1,0.36,1);--p2-close-ease:cubic-bezier(0.4,0,0.2,1);',
    '--p2-cur-dur:150ms;--p2-cur-ease:cubic-bezier(0.2,0,0,1);--p2-cell-dur:120ms;--p2-swap-dur:130ms;',
    'transition:grid-template-rows var(--p2-open-dur) var(--p2-open-ease),padding var(--p2-open-dur) var(--p2-open-ease);}',
    R + '[data-open="1"]{grid-template-rows:1fr;padding:5px 10px 6px;}',
    '@starting-style{' + R + '[data-open="1"]{grid-template-rows:0fr;padding:0 10px;}' + R + '[data-open="1"] .ag-pp2d-shell{opacity:0;transform:translateY(-9px) scale(0.993);}}',
    R + '[data-closing="1"]{grid-template-rows:0fr;padding:0 10px;pointer-events:none;transition-duration:var(--p2-close-dur);transition-timing-function:var(--p2-close-ease);}',
    P + 'drawer{min-height:0;width:100%;overflow:hidden;display:flex;justify-content:center;align-items:stretch;}',
    M('off') + '{--p2-open-dur:0ms;--p2-close-dur:0ms;--p2-cur-dur:0ms;--p2-cell-dur:0ms;--p2-swap-dur:0ms;transition:none !important;}',
    noAnim(M('off')) + '{transition:none !important;animation:none !important;}',
    M('off', ' .ag-pp2d-shell') + '{transform:none !important;}',
    M('off', ' :is(.ag-pp2d-spot,.ag-pp2d-veil,.ag-pp2d-ripple)') + '{display:none !important;}',
    M('subtle') + '{--p2-open-dur:130ms;--p2-close-dur:110ms;--p2-open-ease:ease-out;--p2-close-ease:ease-in;--p2-cur-dur:120ms;--p2-cur-ease:ease-out;--p2-cell-dur:100ms;}',
    M('subtle', ' .ag-pp2d-shell') + '{transform:none;}',
    M('subtle', ' :is(.ag-pp2d-spot,.ag-pp2d-veil)') + ',' + M('standard', ' :is(.ag-pp2d-spot,.ag-pp2d-veil)') + '{display:none;}',
    M('standard') + '{--p2-open-dur:190ms;--p2-close-dur:165ms;--p2-open-ease:cubic-bezier(0.22,1,0.36,1);--p2-close-ease:cubic-bezier(0.4,0,0.2,1);--p2-cur-dur:150ms;--p2-cur-ease:cubic-bezier(0.2,0,0,1);--p2-cell-dur:120ms;--p2-swap-dur:130ms;}',
    M('ultra') + '{--p2-open-dur:230ms;--p2-close-dur:200ms;--p2-open-ease:cubic-bezier(0.22,1,0.36,1);--p2-close-ease:cubic-bezier(0.4,0,0.2,1);--p2-cur-dur:180ms;--p2-cur-ease:cubic-bezier(0.22,1.24,0.36,1);--p2-cell-dur:130ms;--p2-swap-dur:140ms;}',
    R + '[data-in-flow="0"]{position:fixed;left:0;right:0;bottom:8px;top:auto;z-index:2147483640;padding:0 12px;}',
    R + '[data-in-flow="0"][data-open="1"]{padding:4px 12px 8px;}',
    R + '[data-in-flow="0"] .ag-pp2d-shell{background:var(--p2-float-bg);box-shadow:var(--p2-float-shadow),var(--p2-mist-inner);}',
    R + '[data-corners="sharp"]{--p2-radius:4px;--p2-cell-r:2px;}',
    R + '[data-corners="soft"]{--p2-radius:14px;--p2-cell-r:6px;}',
    R + '[data-kit="warm-dark"]{' + WARM_KIT + '}',
    R + '[data-theme="light"]{--p2-spot-alpha:0.062;--p2-spot-mid:0.020;--p2-veil-alpha:0.10;--p2-sheen:rgba(255,255,255,0.56);--p2-cur-glow:0.20;--p2-el-ey:0.36;--p2-el-ex:0.13;--p2-el-hey:0.54;--p2-el-hex:0.26;' +
      elDef(1, '#0369A1', '#0284C7', '#0EA5E9', '#0369A1', 'rgba(2,132,199,0.78)', 'rgba(2,132,199,0.22)', '2,132,199') +
      elDef(6, '#1D4ED8', '#2563EB', '#3B82F6', '#1D4ED8', 'rgba(29,78,216,0.78)', 'rgba(37,99,235,0.24)', '37,99,235') +
      elDef(10, '#B54715', '#D95D24', '#EA6738', '#C2410C', 'rgba(194,65,12,0.78)', 'rgba(217,93,36,0.22)', '217,93,36') +
      elDef(18, '#5B21B6', '#7C3AED', '#7C3AED', '#5B21B6', 'rgba(91,33,182,0.78)', 'rgba(109,40,217,0.24)', '124,58,237') +
      elDef('f', '#1E40AF', '#2563EB', '#3B82F6', '#1D4ED8', 'rgba(29,78,216,0.74)', 'rgba(37,99,235,0.20)', '37,99,235') +
      '--p2-orch-fg:#5B21B6;--p2-orch-line:linear-gradient(90deg,#7C3AED 0%,#D97706 100%);}',
    R + '[data-kit="crystal-light"]{' + CRYSTAL_KIT + '}',
    R + '[data-kit="alabaster-light"]{' + ALABASTER_KIT + elDef(10, '#B54715', '#C25934', '#DC6536', '#B44318', 'rgba(180,67,24,0.78)', 'rgba(194,89,41,0.22)', '194,89,41') + '--p2-orch-line:linear-gradient(90deg,#7C3AED 0%,#B45309 100%);}',
    [1, 6, 10, 18].map(followBind).join('\n'),
    R + '[data-accent="follow"][data-active-kind="aux"]{--p2-cursor:var(--p2-aux-accent);--p2-active-rgb:224,138,91;}',
    R + '[data-accent="follow"][data-theme="light"][data-active-kind="aux"]{--p2-active-rgb:194,89,41;}',
    R + '[data-accent="cobalt"]{--p2-cursor:#3B82F6;--p2-focus:#3B82F6;--p2-aux-accent:#3B82F6;--p2-active-rgb:59,130,246;}',
    R + '[data-accent="iris"]{--p2-cursor:#8B5CF6;--p2-focus:#8B5CF6;--p2-aux-accent:#8B5CF6;--p2-active-rgb:139,92,246;}',
    R + '[data-accent="amber"]{--p2-cursor:#D97706;--p2-focus:#F59E0B;--p2-aux-accent:#D97706;--p2-active-rgb:217,119,6;}',
    R + '[data-accent="mono"][data-theme="dark"]{--p2-cursor:#E2E8F0;--p2-cur-glow:0.18;--p2-focus:#CBD5E1;--p2-aux-accent:#E2E8F0;--p2-orch-fg:#F8FAFC;--p2-orch-line:#E2E8F0;--p2-sel-ink:#0F172A;--p2-sel-facet:rgba(255,255,255,0.72);--p2-sel-sheen:rgba(255,255,255,0.22);--p2-active-rgb:226,232,240;}',
    R + '[data-accent="mono"][data-theme="dark"] .ag-pp2d-cell.is-avail{--p2-el-fg:#D8E0EC;--p2-el-prism:#CBD5E1;--p2-el-sel:linear-gradient(158deg,#F1F5F9 0%,#CBD5E1 100%);--p2-el-sel-bd:#F8FAFC;--p2-el-glow:rgba(226,232,240,0.20);--p2-el-rgb:226,232,240;}',
    R + '[data-accent="mono"][data-theme="light"]{--p2-cursor:#1E293B;--p2-cur-glow:0.12;--p2-focus:#334155;--p2-aux-accent:#1E293B;--p2-orch-fg:#0F172A;--p2-orch-line:#334155;--p2-sel-ink:#F8FAFC;--p2-active-rgb:30,41,59;}',
    R + '[data-accent="mono"][data-theme="light"] .ag-pp2d-cell.is-avail{--p2-el-fg:#1E293B;--p2-el-prism:#334155;--p2-el-sel:linear-gradient(158deg,#334155 0%,#0F172A 100%);--p2-el-sel-bd:#0F172A;--p2-el-glow:rgba(15,23,42,0.16);--p2-el-rgb:30,41,59;}',
    P + 'shell{position:relative;width:min(100%,760px);min-height:226px;max-height:268px;margin:1px 1px 2px;box-sizing:border-box;display:flex;flex-direction:column;gap:7px;padding:10px 10px 6px;background:var(--p2-mist-bg);border:1px solid var(--p2-mist-bd);border-radius:var(--p2-radius);box-shadow:var(--p2-mist-inner);color:var(--p2-fg);overflow:visible;opacity:0;transform:translateY(-9px) scale(0.993);transform-origin:50% 0%;transition:opacity var(--p2-open-dur) var(--p2-open-ease),transform var(--p2-open-dur) var(--p2-open-ease);}',
    R + '[data-open="1"] .ag-pp2d-shell{opacity:1;transform:translateY(0) scale(1);}',
    R + '[data-closing="1"] .ag-pp2d-shell{opacity:0;transform:translateY(-8px) scale(0.994);transition-duration:var(--p2-close-dur);transition-timing-function:var(--p2-close-ease);}',
    P + 'veil{display:none;position:absolute;inset:0;border-radius:inherit;overflow:hidden;z-index:3;pointer-events:none;}',
    P + 'veil::before{content:"";position:absolute;inset:0;opacity:0;transform:translateX(-100%);background:linear-gradient(108deg,transparent 18%,rgba(var(--p2-active-rgb),var(--p2-veil-alpha)) 48%,rgba(255,255,255,0.06) 54%,transparent 82%);}',
    M('ultra', '[data-enter="1"] .ag-pp2d-veil') + '{display:block;}',
    M('ultra', '[data-enter="1"] .ag-pp2d-veil::before') + '{animation:agPp2dVeil 240ms cubic-bezier(0.18,0.85,0.32,1) both;}',
    P + 'spot{display:none;position:absolute;inset:0;border-radius:inherit;z-index:1;pointer-events:none;opacity:var(--p2-spot-op,0);transition:opacity 180ms ease;background:radial-gradient(156px circle at var(--p2-mx,50%) var(--p2-my,50%),rgba(var(--p2-spot-rgb),var(--p2-spot-alpha)) 0%,rgba(var(--p2-spot-rgb),var(--p2-spot-mid)) 46%,transparent 74%);}',
    M('ultra', '[data-spot="1"] .ag-pp2d-spot') + '{display:block;}',
    P + 'grid{position:relative;z-index:2;display:grid;grid-template-columns:repeat(18,minmax(0,1fr));grid-template-rows:repeat(7,minmax(22px,1fr));gap:2px;flex:1 1 auto;min-height:0;align-items:stretch;}',
    P + 'well{grid-column:3 / 13;grid-row:1 / 4;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;padding:3px 16px 4px;min-width:0;min-height:0;text-align:center;border:none;background:transparent;}',
    M('standard', ' .ag-pp2d-well.is-swap-a') + ',' + M('ultra', ' .ag-pp2d-well.is-swap-a') + '{animation:agPp2dSwapA var(--p2-swap-dur) cubic-bezier(0.2,0,0,1) both;}',
    M('standard', ' .ag-pp2d-well.is-swap-b') + ',' + M('ultra', ' .ag-pp2d-well.is-swap-b') + '{animation:agPp2dSwapB var(--p2-swap-dur) cubic-bezier(0.2,0,0,1) both;}',
    P + 'well-title{max-width:100%;font-size:13.5px;font-weight:650;line-height:1.24;letter-spacing:-0.015em;font-feature-settings:"chws" 1;color:var(--p2-fg);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    P + 'well-sub{max-width:100%;font-size:10.5px;font-weight:450;line-height:1.48;letter-spacing:0.005em;color:var(--p2-sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
    P + 'effort-row{display:flex;align-items:center;justify-content:center;gap:6px;margin-top:4px;min-height:22px;max-width:100%;}',
    P + 'effort-row[hidden],' + P + 'effort-bar[hidden],' + P + 'effort-note[hidden]{display:none;}',
    P + 'effort-bar{position:relative;display:inline-flex;align-items:center;gap:4px;padding:0 2px 3px;border:none;border-bottom:1px solid var(--p2-rail-line);background:transparent;max-width:100%;}',
    P + 'effort-cursor{position:absolute;left:0;bottom:-1px;height:2px;width:0;border-radius:1px;background:var(--p2-cursor);box-shadow:0 0 8px rgba(var(--p2-active-rgb),var(--p2-cur-glow));opacity:0;pointer-events:none;transform:translateX(0);transition:transform var(--p2-cur-dur) var(--p2-cur-ease),width var(--p2-cur-dur) var(--p2-cur-ease),opacity 110ms ease,background-color 140ms ease;}',
    P + 'effort-bar[data-cursor-ready="1"] .ag-pp2d-effort-cursor{opacity:1;}',
    P + 'effort-btn{position:relative;appearance:none;border:none;background:transparent;color:var(--p2-sub);font-family:inherit;font-size:10.5px;font-weight:500;line-height:1.25;padding:2px 10px 3px;border-radius:3px;cursor:pointer;white-space:nowrap;transition:color var(--p2-cell-dur) ease;}',
    P + 'effort-btn:hover{color:var(--p2-fg);}',
    P + 'effort-btn.is-active{color:var(--p2-fg);font-weight:650;}',
    P + 'effort-bar:not([data-cursor-ready="1"]) .ag-pp2d-effort-btn.is-active::after{content:"";position:absolute;left:6px;right:6px;bottom:-3px;height:2px;border-radius:1px;background:var(--p2-cursor);}',
    P + 'effort-note{font-size:10px;font-weight:450;line-height:1.5;color:var(--p2-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;}',
    C + '{position:relative;appearance:none;margin:0;padding:1px 2px;min-width:0;min-height:0;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;border-radius:var(--p2-cell-r);background:transparent;border:1px solid transparent;color:var(--p2-blind-fg);font-family:inherit;cursor:default;user-select:none;-webkit-user-select:none;transition:background-color var(--p2-cell-dur) ease,border-color var(--p2-cell-dur) ease,color var(--p2-cell-dur) ease,transform var(--p2-cell-dur) ease,box-shadow var(--p2-cell-dur) ease;}',
    C + '.is-blind:hover{background:var(--p2-blind-hover-bg);box-shadow:inset 0 0 0 1px var(--p2-blind-hover-ring);color:var(--p2-blind-hover-fg);}',
    C + '.is-blind:hover .ag-pp2d-num{color:var(--p2-sub);}',
    M('ultra', ' .ag-pp2d-cell.is-blind[data-near="1"]') + '{background:var(--p2-near1-bg);color:var(--p2-near1-fg);}',
    M('ultra', ' .ag-pp2d-cell.is-blind[data-near="1"] .ag-pp2d-num') + '{color:var(--p2-near1-num);}',
    M('ultra', ' .ag-pp2d-cell.is-blind[data-near="2"]') + '{background:var(--p2-near2-bg);color:var(--p2-near2-fg);}',
    M('ultra', ' .ag-pp2d-cell.is-blind[data-near="2"] .ag-pp2d-num') + '{color:var(--p2-near2-num);}',
    P + 'num{position:absolute;top:1.5px;left:2.5px;font-size:6px;font-weight:550;line-height:1;color:var(--p2-blind-num);font-variant-numeric:tabular-nums;pointer-events:none;letter-spacing:-0.03em;transition:color var(--p2-cell-dur) ease,opacity var(--p2-cell-dur) ease;}',
    P + 'sym{font-size:9px;font-weight:560;line-height:1;margin-top:3px;pointer-events:none;letter-spacing:-0.01em;}',
    A + '{--p2-el-fg:var(--p2-elf-fg);--p2-el-prism:var(--p2-elf-prism);--p2-el-sel:var(--p2-elf-sel);--p2-el-sel-bd:var(--p2-elf-sel-bd);--p2-el-glow:var(--p2-elf-glow);--p2-el-rgb:var(--p2-elf-rgb);cursor:pointer;overflow:hidden;background:var(--p2-idle-bg);border-style:solid;border-width:1px;border-top-color:rgba(var(--p2-el-rgb),var(--p2-el-ey));border-bottom-color:rgba(var(--p2-el-rgb),var(--p2-el-ey));border-left-color:rgba(var(--p2-el-rgb),var(--p2-el-ex));border-right-color:rgba(var(--p2-el-rgb),var(--p2-el-ex));box-shadow:inset 0 1px 0 var(--p2-idle-bevel);color:var(--p2-el-fg);}',
    [1, 6, 10, 18].map(elBind).join('\n'),
    M('ultra', '[data-enter="1"] .ag-pp2d-cell.is-avail') + '{animation:agPp2dCrystalIn 175ms cubic-bezier(0.22,1,0.36,1) var(--p2-stagger,0ms) both;}',
    A + '::before{content:"";position:absolute;left:20%;right:20%;bottom:1px;height:1.5px;border-radius:1px;background:var(--p2-el-prism);opacity:0.80;pointer-events:none;transition:opacity var(--p2-cell-dur) ease,left var(--p2-cell-dur) ease,right var(--p2-cell-dur) ease;}',
    A + '::after{content:"";position:absolute;inset:-4px -60%;pointer-events:none;opacity:0;transform:translateX(-110%) skewX(-24deg);background:linear-gradient(90deg,transparent,var(--p2-sheen) 50%,transparent);}',
    M('ultra', ' .ag-pp2d-cell.is-avail.is-sheen::after') + '{animation:agPp2dSheen 280ms cubic-bezier(0.2,0.8,0.3,1) both;}',
    M('standard', ' :is(.ag-pp2d-cell.is-avail,.ag-pp2d-aux-btn).is-press') + ',' + M('ultra', ' :is(.ag-pp2d-cell.is-avail,.ag-pp2d-aux-btn).is-press') + '{animation:agPp2dPress 220ms cubic-bezier(0.22,0.9,0.34,1) both;}',
    P + 'ripple{position:absolute;left:50%;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:999px;pointer-events:none;background:radial-gradient(circle,rgba(255,255,255,0.38) 0%,rgba(var(--p2-el-rgb,var(--p2-active-rgb)),0.44) 44%,transparent 72%);animation:agPp2dRipple 320ms cubic-bezier(0.16,0.82,0.28,1) forwards;}',
    A + ' .ag-pp2d-num{color:currentColor;opacity:0.70;}',
    A + ' .ag-pp2d-sym{font-size:10px;font-weight:660;margin-top:2px;}',
    A + ':hover{background:var(--p2-idle-hover);border-top-color:rgba(var(--p2-el-rgb),var(--p2-el-hey));border-bottom-color:rgba(var(--p2-el-rgb),var(--p2-el-hey));border-left-color:rgba(var(--p2-el-rgb),var(--p2-el-hex));border-right-color:rgba(var(--p2-el-rgb),var(--p2-el-hex));transform:translateY(-0.5px);}',
    M('subtle', ' .ag-pp2d-cell.is-avail:hover') + ',' + M('off', ' .ag-pp2d-cell.is-avail:hover') + '{transform:none;}',
    A + ':hover::before{opacity:1;left:12%;right:12%;}',
    A + '.is-selected{background:linear-gradient(180deg,var(--p2-sel-sheen) 0%,rgba(255,255,255,0.03) 34%,transparent 36%),var(--p2-el-sel);border-color:var(--p2-el-sel-bd);color:var(--p2-sel-ink);box-shadow:inset 0 1px 0 var(--p2-sel-facet),inset 0 2px 5px rgba(255,255,255,0.14),inset 0 -1px 0 rgba(0,0,0,0.18),0 3px 14px -2px var(--p2-el-glow);}',
    A + '.is-selected::before{left:22%;right:22%;bottom:1.5px;opacity:0.90;background:rgba(255,255,255,0.66);}',
    R + '[data-accent="mono"][data-theme="dark"] .ag-pp2d-cell.is-avail.is-selected::before{background:rgba(15,23,42,0.42);}',
    A + '.is-selected .ag-pp2d-num{opacity:0.90;}',
    C + '.is-orch-locked{background:transparent;border:1px dashed var(--p2-lock-dash);color:var(--p2-lock-fg);opacity:0.64;cursor:not-allowed;box-shadow:none;}',
    C + '.is-orch-locked::after{content:"";position:absolute;top:2.5px;right:2.5px;width:3.5px;height:3.5px;border-radius:999px;background:var(--p2-lock-dot);pointer-events:none;}',
    P + 'aux-rail{position:relative;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:8px;padding-top:5px;flex:0 0 auto;min-height:22px;}',
    P + 'aux-rail::before{content:"";position:absolute;top:0;left:4px;right:4px;height:1px;background:linear-gradient(90deg,transparent,var(--p2-hairline) 12%,var(--p2-hairline) 88%,transparent);pointer-events:none;}',
    P + 'aux-list{display:flex;align-items:center;gap:4px;min-width:0;flex:1 1 auto;overflow-x:auto;scrollbar-width:none;}',
    P + 'aux-list::-webkit-scrollbar{display:none;}',
    P + 'aux-btn{position:relative;overflow:hidden;appearance:none;flex:0 0 auto;height:20px;padding:0 7px;border-radius:3px;display:inline-flex;align-items:center;gap:4px;box-sizing:border-box;background:transparent;border:none;color:var(--p2-aux-idle);font-family:inherit;font-size:10px;font-weight:500;line-height:1.25;cursor:pointer;white-space:nowrap;transition:color var(--p2-cell-dur) ease,background-color var(--p2-cell-dur) ease;}',
    P + 'aux-btn:hover:not(.is-orch-locked){color:var(--p2-fg);background:var(--p2-hover-wash);}',
    P + 'aux-btn.is-selected{color:var(--p2-fg);font-weight:620;}',
    P + 'aux-btn.is-selected::before{content:"";position:absolute;left:6px;right:6px;bottom:0;height:1.5px;border-radius:1px;background:var(--p2-aux-accent);pointer-events:none;}',
    P + 'aux-btn.is-orch-latched{color:var(--p2-orch-fg);font-weight:620;}',
    P + 'aux-btn.is-orch-latched::before{content:"";position:absolute;left:6px;right:6px;bottom:0;height:1.5px;border-radius:1px;background:var(--p2-orch-line);pointer-events:none;}',
    P + 'aux-btn.is-orch-locked{background:transparent;border:none;border-radius:0;color:var(--p2-lock-fg);opacity:0.56;padding-right:12px;cursor:not-allowed;}',
    P + 'aux-btn.is-orch-locked::before{content:"";position:absolute;left:6px;right:10px;bottom:1px;height:0;border-bottom:1px dashed var(--p2-lock-dash);pointer-events:none;}',
    P + 'aux-btn.is-orch-locked::after{content:"";position:absolute;top:5px;right:4px;width:3px;height:3px;border-radius:999px;background:var(--p2-lock-dot);pointer-events:none;}',
    P + 'aux-meta{display:flex;align-items:center;flex:0 0 auto;}',
    P + 'close-btn{appearance:none;width:20px;height:20px;padding:0;border-radius:4px;border:1px solid transparent;background:transparent;color:var(--p2-sub);display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:background-color 110ms ease,color 110ms ease;}',
    P + 'close-btn:hover{background:var(--p2-hover-wash);color:var(--p2-fg);}',
    R + ' :is(.ag-pp2d-cell,.ag-pp2d-effort-btn,.ag-pp2d-aux-btn,.ag-pp2d-close-btn):focus-visible{outline:2px solid var(--p2-focus);outline-offset:1px;z-index:2;}',
    N + 'shell,' + X + 'shell{padding:8px 8px 5px;gap:5px;}',
    N + 'grid,' + X + 'grid{gap:1.5px;}',
    N + 'num,' + X + 'num{display:none;}',
    N + 'sym{margin-top:0;font-size:8.8px;}',
    N + 'well{padding:2px 8px 3px;}',
    R + '[data-compact="xs"]{padding:0 6px;}',
    R + '[data-compact="xs"][data-open="1"]{padding:4px 6px 5px;}',
    X + 'shell{min-height:206px;padding:7px 6px 5px;gap:5px;}',
    X + 'grid{gap:1px;grid-template-rows:repeat(7,minmax(20px,1fr));}',
    X + 'cell{padding:0;}',
    X + 'sym{margin-top:0;font-size:8px;letter-spacing:-0.02em;}',
    X + 'cell.is-avail .ag-pp2d-sym{margin-top:0;font-size:8.5px;}',
    X + 'well{padding:1px 4px 2px;gap:2px;}',
    X + 'well-title{font-size:12px;}',
    X + 'well-sub{font-size:9.5px;}',
    X + 'effort-row{margin-top:2px;min-height:19px;}',
    X + 'effort-bar{gap:2px;}',
    X + 'effort-btn{font-size:9.5px;padding:2px 6px 2px;}',
    X + 'aux-list{gap:2px;}',
    X + 'aux-btn{font-size:9.5px;padding:0 5px;}',
    S + 'shell{min-height:192px;max-height:224px;padding:6px 8px 4px;gap:4px;}',
    S + 'grid{grid-template-rows:repeat(7,minmax(18px,1fr));gap:1.5px;}',
    S + 'well-sub{display:none;}',
    '@keyframes agPp2dVeil{0%{opacity:0;transform:translateX(-85%);}35%{opacity:1;}100%{opacity:0;transform:translateX(105%);}}',
    '@keyframes agPp2dCrystalIn{0%{opacity:0.42;transform:translateY(3px) scale(0.96);}100%{opacity:1;transform:translateY(0) scale(1);}}',
    '@keyframes agPp2dPress{0%{transform:scale(1);}38%{transform:scale(0.93);}100%{transform:scale(1);}}',
    '@keyframes agPp2dRipple{0%{opacity:0.85;transform:scale(0.5);}100%{opacity:0;transform:scale(4.6);}}',
    '@keyframes agPp2dSheen{0%{opacity:0;transform:translateX(-110%) skewX(-24deg);}35%{opacity:0.95;}100%{opacity:0;transform:translateX(135%) skewX(-24deg);}}',
    '@keyframes agPp2dSwapA{0%{opacity:0.68;transform:translateY(2.5px);}100%{opacity:1;transform:translateY(0);}}',
    '@keyframes agPp2dSwapB{0%{opacity:0.68;transform:translateY(2.5px);}100%{opacity:1;transform:translateY(0);}}',
    '@media (max-height:360px){' + P + 'shell{min-height:192px;max-height:224px;padding:6px 8px 4px;gap:4px;}' + P + 'grid{grid-template-rows:repeat(7,minmax(18px,1fr));gap:1.5px;}' + P + 'well-sub{display:none;}}',
    '.ag-pp-hold-ring{position:fixed;pointer-events:none;z-index:2147483645;box-sizing:border-box;}',
    '.ag-pp-hold-ring svg{display:block;width:100%;height:100%;overflow:visible;}',
    '.ag-pp-mini-keycap{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:0.5px;height:16px;padding:0 5px;margin:0 3px 0 0;border-radius:4px;box-sizing:border-box;flex:0 0 auto;background:var(--mk-bg,rgba(255,255,255,0.045));color:var(--mk-fg,var(--secondary-foreground,#C8D0DF));border:1px solid var(--mk-border,rgba(218,228,255,0.19));box-shadow:none;font-family:var(--ag-cs-mono-stack,"JetBrains Mono","SF Mono",Consolas,ui-monospace,monospace);font-size:9.5px;font-weight:600;line-height:1;vertical-align:middle;pointer-events:auto;cursor:pointer;user-select:none;-webkit-user-select:none;font-variant-numeric:tabular-nums;letter-spacing:0.015em;}',
    '.ag-pp-mk-z{position:relative;font-size:9px;font-weight:600;line-height:1;letter-spacing:0.01em;}',
    '.ag-pp-mk-z:empty{display:none;}',
    '.ag-pp-mk-sym{position:relative;font-size:9.5px;font-weight:600;line-height:1;letter-spacing:0.015em;}',
    'html[data-ag-pp-holding="1"] [role="tooltip"],html[data-ag-pp-open="1"] [role="tooltip"]{opacity:0 !important;visibility:hidden !important;pointer-events:none !important;}',
    'html[data-ag-cs-motion="off"] ' + R + ',' + noAnim('html[data-ag-cs-motion="off"] ' + R) + '{transition:none !important;animation:none !important;}',
    '@media (prefers-reduced-motion:reduce){:root:not([data-ag-cs-ignore-rm="1"]) ' + R + ',' + noAnim(':root:not([data-ag-cs-ignore-rm="1"]) ' + R) + '{transition:none !important;animation:none !important;}}',
  ].join('\n');

  function buildPicker2dCss() { return PICKER_2D_CSS; }

  function safeRemove(n) {
    if (!n) return;
    if (typeof n.remove === 'function') n.remove();
    else if (n.parentNode && typeof n.parentNode.removeChild === 'function') n.parentNode.removeChild(n);
    else if (n.parentElement && typeof n.parentElement.removeChild === 'function') n.parentElement.removeChild(n);
  }
  function setStyleVar(el, prop, val) {
    if (!el || !el.style) return;
    if (val === null || val === undefined || val === '') {
      if (typeof el.style.removeProperty === 'function') el.style.removeProperty(prop); else delete el.style[prop];
      return;
    }
    if (typeof el.style.setProperty === 'function') el.style.setProperty(prop, String(val)); else el.style[prop] = String(val);
  }
  function mkEl(doc, tag, cls, txt) {
    var el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (txt !== undefined && txt !== null) el.textContent = String(txt);
    return el;
  }
  function mkSvg(doc, tag, attrs) {
    var el = typeof doc.createElementNS === 'function' ? doc.createElementNS(SVG_NS, tag) : doc.createElement(tag);
    if (attrs) { var ks = Object.keys(attrs); for (var i = 0; i < ks.length; i += 1) el.setAttribute(ks[i], String(attrs[ks[i]])); }
    return el;
  }
  function markPeriodicOwnedRoot(el) {
    if (!el || typeof el !== 'object') return el;
    if (typeof el.setAttribute === 'function') {
      el.setAttribute('data-ag-no-i18n', ''); el.setAttribute('data-ag-owned', '1'); el.setAttribute('translate', 'no');
      el.setAttribute('data-no-translate', '1'); el.setAttribute('data-ag-localization-skip', 'true');
      el.setAttribute('data-agy-no-translate', 'true'); el.setAttribute('data-antigravity-zh-skip', '1');
    }
    if (el.classList && typeof el.classList.add === 'function') { if (!el.classList.contains('notranslate')) el.classList.add('notranslate'); }
    else if (!/(?:^|\s)notranslate(?:\s|$)/.test(String(el.className || ''))) el.className = el.className ? el.className + ' notranslate' : 'notranslate';
    return el;
  }
  function ensureStyles(doc) {
    if (!doc) return null;
    var ex = typeof doc.getElementById === 'function' ? doc.getElementById(STYLE_ID) : null;
    if (ex) {
      if (ex.getAttribute && ex.getAttribute('data-p2d') !== '4') { ex.textContent = PICKER_2D_CSS; ex.setAttribute('data-p2d', '4'); }
      return ex;
    }
    var st = doc.createElement('style');
    st.id = STYLE_ID; st.setAttribute('id', STYLE_ID); st.setAttribute('data-p2d', '4'); st.textContent = PICKER_2D_CSS;
    var t = doc.head || doc.documentElement;
    if (t && typeof t.appendChild === 'function') t.appendChild(st);
    return st;
  }
  function cleanupUiResiduals(doc) {
    if (!doc) return;
    try {
      var de = doc.documentElement;
      if (de && typeof de.removeAttribute === 'function') { de.removeAttribute(ROOT_MARKER_ATTR); de.removeAttribute('data-ag-pp-open'); de.removeAttribute('data-ag-pp-holding'); }
    } catch (e) {}
    try {
      if (typeof doc.getElementById === 'function') { safeRemove(doc.getElementById(STYLE_ID)); safeRemove(doc.getElementById(ROOT_ID)); }
      if (typeof doc.querySelectorAll === 'function') {
        var list = doc.querySelectorAll('#' + STYLE_ID + ', #' + ROOT_ID + ', .ag-pp-hold-ring, .ag-pp-mini-keycap');
        for (var i = 0; i < list.length; i += 1) safeRemove(list[i]);
      }
    } catch (e2) {}
  }

  var cachedComputedThemeByDoc = typeof WeakMap === 'function' ? new WeakMap() : null;
  function invalidateComputedThemeCache(doc) { if (cachedComputedThemeByDoc && doc && typeof doc === 'object') cachedComputedThemeByDoc.delete(doc); }

  function detectLightDarkMode(doc, rt) {
    try {
      var de = doc && doc.documentElement;
      if (de && typeof de.getAttribute === 'function') {
        var ex = de.getAttribute('data-ag-cs-theme') || de.getAttribute('data-theme') || '';
        if (ex === 'light' || ex === 'dark') return ex;
      }
      if (de && de.classList && typeof de.classList.contains === 'function') {
        if (de.classList.contains('light') && !de.classList.contains('dark')) return 'light';
        if (de.classList.contains('dark')) return 'dark';
      }
      if (cachedComputedThemeByDoc && doc && typeof doc === 'object') {
        var hit = cachedComputedThemeByDoc.get(doc);
        if (hit === 'light' || hit === 'dark') return hit;
      }
      if (rt && typeof rt.getComputedStyle === 'function' && (doc.body || de)) {
        var bg = rt.getComputedStyle(doc.body || de).backgroundColor || '';
        var m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)/i.exec(bg);
        if (m && (m[4] === undefined || parseFloat(m[4]) > 0.1)) {
          var res = 0.299 * Number(m[1]) + 0.587 * Number(m[2]) + 0.114 * Number(m[3]) > 145 ? 'light' : 'dark';
          if (cachedComputedThemeByDoc) cachedComputedThemeByDoc.set(doc, res);
          return res;
        }
      }
      var fb = rt && typeof rt.matchMedia === 'function' && rt.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
      if (cachedComputedThemeByDoc && doc && typeof doc === 'object') cachedComputedThemeByDoc.set(doc, fb);
      return fb;
    } catch (e) { return 'dark'; }
  }

  function resolvePrismThemeProfile(doc, rt) {
    var de = doc && doc.documentElement;
    var ga = function (a) { try { return de && typeof de.getAttribute === 'function' ? de.getAttribute(a) || '' : ''; } catch (e) { return ''; } };
    var rawP = ga('data-ag-cs-palette').toLowerCase();
    var palette = rawP === 'warm' || rawP === 'claude' || rawP === 'host' || rawP === 'obsidian' ? rawP : 'obsidian';
    var theme = detectLightDarkMode(doc, rt), isLight = theme === 'light';
    var lightPreset = ga('data-ag-cs-light-preset').toLowerCase() === 'alabaster' ? 'alabaster' : 'crystal';
    var rawA = ga('data-ag-cs-accent').toLowerCase();
    var accent = rawA === 'cobalt' || rawA === 'iris' || rawA === 'amber' || rawA === 'mono' || rawA === 'follow' ? rawA : 'follow';
    var rawC = ga('data-ag-cs-corners').toLowerCase();
    var corners = rawC === 'sharp' || rawC === 'soft' ? rawC : 'balanced';
    var isWarm = palette === 'warm' || palette === 'claude';
    var kitId = isLight ? (isWarm || lightPreset === 'alabaster' ? 'alabaster-light' : 'crystal-light') : (isWarm ? 'warm-dark' : 'obsidian-dark');
    var primaryHex = accent === 'cobalt' ? (isLight ? '#2563EB' : '#669DF6') : accent === 'iris' ? (isLight ? '#7C3AED' : '#A58AF8') : accent === 'amber' ? (isLight ? '#D97706' : '#F2B84B') : accent === 'mono' ? (isLight ? '#334155' : '#D4D7E0') : kitId === 'warm-dark' ? '#D97757' : kitId === 'alabaster-light' ? '#B45309' : kitId === 'crystal-light' ? '#2563EB' : '#669DF6';
    return { id: kitId, theme: theme, isLight: isLight, palette: palette, lightPreset: lightPreset, accent: accent, isMono: accent === 'mono', corners: corners, primaryHex: primaryHex };
  }

  function resolveEffectiveMotion(doc, rt) {
    try {
      var de = doc && doc.documentElement;
      var ga = function (a) { return de && typeof de.getAttribute === 'function' ? String(de.getAttribute(a) || '').trim().toLowerCase() : ''; };
      var rawM = ga('data-ag-cs-motion'), perf = ga('data-ag-cs-perf-mode'), ignoreRm = ga('data-ag-cs-ignore-rm') === '1';
      var sysRm = Boolean(rt && typeof rt.matchMedia === 'function' && rt.matchMedia('(prefers-reduced-motion: reduce)').matches);
      if (rawM === 'off' || (sysRm && !ignoreRm)) return 'off';
      var tier = rawM === 'subtle' || rawM === 'standard' || rawM === 'ultra' ? rawM : 'standard';
      if ((perf === 'performance' || perf === 'eco') && (tier === 'standard' || tier === 'ultra')) return 'subtle';
      return tier;
    } catch (e) { return 'standard'; }
  }

  function isReducedMotion(doc, rt) { return resolveEffectiveMotion(doc, rt) === 'off'; }

  return {
    STYLE_ID: STYLE_ID, ROOT_ID: ROOT_ID, ROOT_MARKER_ATTR: ROOT_MARKER_ATTR, PICKER_2D_CSS: PICKER_2D_CSS,
    buildPicker2dCss: buildPicker2dCss, safeRemove: safeRemove, setStyleVar: setStyleVar, mkEl: mkEl, mkSvg: mkSvg,
    markPeriodicOwnedRoot: markPeriodicOwnedRoot, ensureStyles: ensureStyles, cleanupUiResiduals: cleanupUiResiduals,
    invalidateComputedThemeCache: invalidateComputedThemeCache, detectLightDarkMode: detectLightDarkMode,
    resolvePrismThemeProfile: resolvePrismThemeProfile, resolveEffectiveMotion: resolveEffectiveMotion,
    isReducedMotion: isReducedMotion,
  };
});

/**
 * patches/prism-picker/periodic-2d-view.js - Obsidian Prism Standard 2D Periodic Table View, Astrolabe FX & 9-Locale I18N.
 *
 * VENDORED VERBATIM, UNMODIFIED, from RMvdesi/obsidian-prism
 * vendor/periodic-picker/periodic-2d-view.js @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored 2026-12-01 (slice B). Original file header + license intact
 * below; only this fork provenance header was added above the original
 * content. See NOTICE-PRISM.md for attribution and the fork-side
 * adaptations (host-bridge rebind, touch_model_menu coordination).
 */
// Obsidian Prism - Standard 2D Periodic Table View, Astrolabe FX & 9-Locale I18N (v4)
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module && typeof module.exports === 'object') module.exports = api;
  if (root && typeof root === 'object') root.__agPeriodic2dView = api;
  if (typeof globalThis === 'object' && globalThis) globalThis.__agPeriodic2dView = api;
  if (typeof window === 'object' && window) window.__agPeriodic2dView = api;
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var EFF_K = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
  function mkEff(s) { return mkObj(EFF_K, s.split('|')); }
  var ZH_TW_EL_MAP = {};
  '氢氫,锂鋰,铍鈹,钠鈉,镁鎂,铝鋁,硅矽,钾鉀,钙鈣,钪鈧,钛鈦,钒釩,铬鉻,锰錳,铁鐵,钴鈷,镍鎳,铜銅,锌鋅,镓鎵,锗鍺,铷銣,锶鍶,钇釔,锆鋯,铌鈮,钼鉬,锝鎝,钌釕,铑銠,钯鈀,银銀,镉鎘,铟銦,锡錫,锑銻,碲碲,铯銫,钡鋇,镧鑭,铪鉿,钽鉭,钨鎢,铼錸,锇鋨,铱銥,铂鉑,铊鉈,铅鉛,铋鉍,钋釙,砹砈,钫鍅,镭鐳,锕錒,𬬻鑪,𬭊𨧀,𬭳𨭎,𬭛𨨏,𬭶𨭆,鿏䥑,𫟼鐽,𬬭錀,𫓧鈇,镆鏌,𫟷鉝,铈鈰,镨鐠,钕釹,钷鉕,钐釤,铕銪,钆釓,铽鋱,镝鏑,钬鈥,铒鉺,铥銩,镱鐿,镥鑥,钍釷,镤鏷,铀鈾,镎錼,钚鈽,镅鋂,锔鋦,锫鉳,锎鉲,锿鑀,镄鐨,钔鍆,锘鍩,铹鐒'.split(',').forEach(function (p) { var cs = Array.from(p); if (cs.length >= 2) ZH_TW_EL_MAP[cs[0]] = cs[1]; });
  function toZhTwElement(zhName) { return ZH_TW_EL_MAP[zhName] || zhName; }

  var GRP_K = ['nonmetal', 'noble', 'alkali', 'alkaline', 'metalloid', 'halogen', 'post-transition', 'transition', 'lanthanoid', 'actinoid'];
  var AUX_K = ['claude-opus', 'claude-sonnet', 'claude-haiku', 'flash', 'gpt-oss', 'codex'];
  function mkObj(ks, vs) { var o = {}; for (var i = 0; i < ks.length; i += 1) o[ks[i]] = vs[i]; return o; }
  function mkPack(a, eff, g, el, ax) {
    return {
      pickerAria: a[0], emptyTitle: a[1], closeAria: a[2], ctx512k: a[3], thinkAria: a[4],
      orchShort: '#0 ORCH', orchActive: a[5], orchTitle: a[6], orchLockedNote: a[7], orch1hNote: a[8],
      noTiersNote: a[9], grpPre: a[10], grpSuf: a[11], noModels: a[12], effLabels: eff,
      groups: mkObj(GRP_K, g), elSub: { 1: el[0], 6: el[1], 10: el[2], 18: el[3] }, auxSub: mkObj(AUX_K, ax),
    };
  }

  var I18N_PACKS = {
    'zh-CN': mkPack(
      ['标准元素周期表模型选择器', '元素周期表', '关闭模型选择器 (Esc)', '512K 上下文', '思考深度', '#0 ORCH · 激活', '双核编排模式（主规划核 + 1H 执行核）', '当前已开启 #0 编排器，仅规划核可用（点 #0 关闭）', '当前已开启 #0 编排器，1H 任后台执行核（点 #0 关闭）', '自适应推理 · 无多档思考切换', '第 ', ' 族', '当前宿主未返回可用模型'],
      mkEff('关闭|极低|低|中|高|超高|极高'),
      ['活泼非金属', '稀有气体', '碱金属', '碱土金属', '类金属', '卤素', '后过渡金属', '过渡金属', '镧系元素', '锕系元素'],
      ['轻量高速推理 · 高吞吐日常任务', '深度推理与复杂工程主力', '低延迟多模态与交互构建', '均衡推理与视觉校验'],
      ['深度代码审计、架构设计与写作', '日常编码与快速迭代', '轻量低延迟日常响应', '极速轻量响应', '通用推理与开放任务', '专注代码生成与重构']
    ),
    'zh-TW': mkPack(
      ['標準元素週期表模型選擇器', '元素週期表', '關閉模型選擇器 (Esc)', '512K 上下文', '思考深度', '#0 ORCH · 啟用', '雙核編排模式（主規劃核 + 1H 執行核）', '目前已開啟 #0 編排器，僅規劃核可用（點 #0 關閉）', '目前已開啟 #0 編排器，1H 任背景執行核（點 #0 關閉）', '自適應推理 · 無多檔思考切換', '第 ', ' 族', '目前宿主未回傳可用模型'],
      mkEff('關閉|極低|低|中|高|超高|極高'),
      ['活潑非金屬', '稀有氣體', '鹼金屬', '鹼土金屬', '類金屬', '鹵素', '後過渡金屬', '過渡金屬', '鑭系元素', '錒系元素'],
      ['輕量高速推理 · 高吞吐日常任務', '深度推理與複雜工程主力', '低延遲多模態與互動建置', '均衡推理與視覺校驗'],
      ['深度程式碼審計、架構設計與寫作', '日常編碼與快速迭代', '輕量低延遲日常回應', '極速輕量回應', '通用推理與開放任務', '專注程式碼生成與重構']
    ),
    en: mkPack(
      ['Periodic Table Model Picker', 'Periodic Table', 'Close model picker (Esc)', '512K context', 'Thinking Level', '#0 ORCH · ACTIVE', 'Dual-core planning & 1H background execution', '#0 Orchestrator active · Planners only (click #0 to turn off)', '#0 Orchestrator active · 1H runs background steps (click #0 to turn off)', 'Adaptive reasoning · No thinking tiers', 'Group ', '', 'No live models detected'],
      mkEff('Off|Min|Low|Medium|High|Extra|Max'),
      ['Reactive Nonmetal', 'Noble Gas', 'Alkali Metal', 'Alkaline Earth', 'Metalloid', 'Halogen', 'Post-Transition', 'Transition Metal', 'Lanthanoid', 'Actinoid'],
      ['Fast lightweight reasoning & high throughput', 'Deep reasoning & complex engineering', 'Low-latency multimodal & UI building', 'Balanced reasoning & visual verification'],
      ['Deep code audit, architecture & writing', 'Everyday coding & fast iteration', 'Lightweight low-latency assistant', 'Fast lightweight responses', 'General reasoning & open tasks', 'Focused code generation & refactoring']
    ),
    ja: mkPack(
      ['標準周期表モデルピッカー', '周期表', 'モデル選択を閉じる (Esc)', '512K コンテキスト', '推論レベル', '#0 ORCH · 有効', 'デュアルコア計画と 1H 実行モード', '#0 ORCH 有効中 · 計画コアのみ選択可（#0 で解除）', '#0 ORCH 有効中 · 1H は高速実行コア担当（#0 で解除）', 'アダプティブ推論 · 推論レベル切替なし', '第 ', ' 族', '利用可能なモデルが見つかりません'],
      mkEff('オフ|極低|低|中|高|超高|最大'),
      ['非金属元素', '希ガス', 'アルカリ金属', 'アルカリ土類', '半金属', 'ハロゲン', '貧金属', '遷移金属', 'ランタノイド', 'アクチノイド'],
      ['軽量・高スループット推論', '深層推論と複雑な開発タスク', '低遅延マルチモーダルと UI 制作', 'バランスの取れた推論と視覚検証'],
      ['深いコード監査・設計・執筆', '日常的なコーディングと高速反復', '軽量・低遅延アシスタント', '高速・軽量レスポンス', '汎用推論とオープンタスク', 'コード生成とリファクタリング特化']
    ),
    ko: mkPack(
      ['표준 주기율표 모델 선택기', '주기율표', '모델 선택기 닫기 (Esc)', '512K 컨텍스트', '사고 수준', '#0 ORCH · 활성', '듀얼 코어 계획 및 1H 실행 모드', '#0 오케스트레이터 활성 · 플래너만 선택 가능 (#0 클릭해 해제)', '#0 오케스트레이터 활성 · 1H는 실행기 담당 (#0 클릭해 해제)', '적응형 추론 · 사고 단계 조절 없음', '', '족', '사용 가능한 모델이 없습니다'],
      mkEff('끔|최소|낮음|보통|높음|초고|최대'),
      ['비금속', '비활성 기체', '알칼리 금속', '알칼리 토금속', '준금속', '할로젠', '전이후 금속', '전이 금속', '란타넘족', '악티늄족'],
      ['경량 고속 추론 및 높은 처리량', '심층 추론과 복잡한 엔지니어링', '저지연 멀티모달 및 UI 구현', '균형 잡힌 추론과 시각 검증'],
      ['심층 코드 감사, 아키텍처 설계 및 작문', '일상 코딩과 빠른 반복 작업', '경량 저지연 응답', '빠른 경량 응답', '범용 추론 및 개방형 작업', '코드 생성 및 리팩터링 특화']
    ),
    es: mkPack(
      ['Selector de modelos Tabla Periódica', 'Tabla Periódica', 'Cerrar selector de modelos (Esc)', 'contexto 512K', 'Nivel de pensamiento', '#0 ORCH · ACTIVO', 'Planificación dual y ejecución rápida en 1H', '#0 Orch activo · Solo planificadores (clic en #0 para desactivar)', '#0 Orch activo · 1H ejecuta en segundo plano (clic en #0 para desactivar)', 'Razonamiento adaptable · Sin niveles de pensamiento', 'Grupo ', '', 'No se detectaron modelos activos'],
      mkEff('Apag.|Mín.|Bajo|Medio|Alto|Extra|Máx.'),
      ['No metal', 'Gas noble', 'Metal alcalino', 'Alcalinotérreo', 'Metaloide', 'Halógeno', 'Post-transición', 'Metal de transición', 'Lantánido', 'Actínido'],
      ['Razonamiento rápido de alto rendimiento', 'Razonamiento profundo e ingeniería compleja', 'Multimodal de baja latencia e interfaces', 'Razonamiento equilibrado y control visual'],
      ['Auditoría de código, arquitectura y redacción', 'Código diario e iteración rápida', 'Asistente ligero de baja latencia', 'Respuestas rápidas y ligeras', 'Razonamiento general y tareas abiertas', 'Generación y refactorización de código']
    ),
    fr: mkPack(
      ['Sélecteur de modèles Tableau Périodique', 'Tableau Périodique', 'Fermer le sélecteur (Esc)', 'contexte 512K', 'Niveau de réflexion', '#0 ORCH · ACTIF', 'Planification double cœur et exécution 1H', '#0 Orch actif · Planificateurs seuls (cliquer #0 pour désactiver)', '#0 Orch actif · 1H exécute en arrière-plan (cliquer #0 pour désactiver)', 'Raisonnement adaptatif · Aucun palier de réflexion', 'Groupe ', '', 'Aucun modèle actif détecté'],
      mkEff('Arrêt|Min.|Bas|Moyen|Haut|Extra|Max'),
      ['Non-métal', 'Gaz noble', 'Métal alcalin', 'Alcalino-terreux', 'Métalloïde', 'Halogène', 'Post-transition', 'Métal de transition', 'Lanthanide', 'Actinide'],
      ['Raisonnement rapide à haut débit', 'Raisonnement profond et ingénierie complexe', 'Multimodal faible latence et interfaces', 'Raisonnement équilibré et vérification visuelle'],
      ['Audit de code, architecture et rédaction', 'Code quotidien et itération rapide', 'Assistant léger à faible latence', 'Réponses rapides et légères', 'Raisonnement général et tâches ouvertes', 'Génération et refactorisation de code']
    ),
    de: mkPack(
      ['Periodensystem-Modellauswahl', 'Periodensystem', 'Modellauswahl schließen (Esc)', '512K Kontext', 'Denktiefe', '#0 ORCH · AKTIV', 'Dual-Core-Planung und schnelle 1H-Ausführung', '#0 Orch aktiv · Nur Planer verfügbar (#0 zum Deaktivieren klicken)', '#0 Orch aktiv · 1H läuft als Hintergrund-Runner (#0 zum Deaktivieren)', 'Adaptives Schlussfolgern · Keine Denkstufen', 'Gruppe ', '', 'Keine aktiven Modelle erkannt'],
      mkEff('Aus|Min.|Niedrig|Mittel|Hoch|Extra|Max'),
      ['Nichtmetall', 'Edelgas', 'Alkalimetall', 'Erdalkalimetall', 'Halbmetall', 'Halogen', 'Nachübergangsmetall', 'Übergangsmetall', 'Lanthanoid', 'Actinoid'],
      ['Schnelles Schlussfolgern mit hohem Durchsatz', 'Tiefes Schlussfolgern und komplexe Entwicklung', 'Geringe Latenz, Multimodal und UI', 'Ausgewogenes Schlussfolgern und Sichtprüfung'],
      ['Tiefe Code-Prüfung, Architektur und Texte', 'Alltägliches Coding und schnelle Iteration', 'Leichter Assistent mit geringer Latenz', 'Schnelle leichte Antworten', 'Allgemeines Schlussfolgern und offene Aufgaben', 'Code-Generierung und Refactoring']
    ),
    tr: mkPack(
      ['Periyodik Tablo Model Seçici', 'Periyodik Tablo', 'Model seçiciyi kapat (Esc)', '512K bağlam', 'Düşünme Düzeyi', '#0 ORCH · AKTİF', 'Çift çekirdek planlama ve 1H hızlı yürütme', '#0 Orch etkin · Yalnızca planlayıcılar (kapatmak için #0 tıklayın)', '#0 Orch etkin · 1H arka plan yürütücüsüdür (kapatmak için #0)', 'Uyarlanabilir akıl yürütme · Düşünme kademesi yok', 'Grup ', '', 'Etkin model algılanmadı'],
      mkEff('Kapalı|Min|Düşük|Orta|Yüksek|Ekstra|Maks'),
      ['Ametal', 'Soygaz', 'Alkali Metal', 'Toprak Alkali', 'Yarı Metal', 'Halojen', 'Geçiş Sonrası', 'Geçiş Metali', 'Lantanit', 'Aktinit'],
      ['Hızlı hafif akıl yürütme ve yüksek verim', 'Derin akıl yürütme ve karmaşık mühendislik', 'Düşük gecikmeli çok modlu arayüz', 'Dengeli akıl yürütme ve görsel kontrol'],
      ['Derin kod denetimi, mimari ve yazım', 'Günlük kodlama ve hızlı yineleme', 'Hafif düşük gecikmeli asistan', 'Hızlı ve hafif yanıtlar', 'Genel akıl yürütme ve açık görevler', 'Kod üretimi ve yeniden düzenleme']
    ),
  };

  function normalizePeriodicLang(raw) {
    var s = String(raw || '').trim().toLowerCase().replace(/_/g, '-');
    if (!s || s === 'auto') return '';
    if (s === 'yue' || s.indexOf('yue-') === 0 || s === 'zh-yue' || s.indexOf('cantonese') !== -1) return 'zh-CN';
    if (/^zh-(tw|hant|hk|mo)/.test(s) || s === 'tw' || s === 'hant') return 'zh-TW';
    if (/^zh(?:$|-)/.test(s)) return 'zh-CN';
    if (/^(ja|jp)(?:$|-)/.test(s) || s === 'japanese') return 'ja';
    if (/^(ko|kr)(?:$|-)/.test(s) || s === 'korean') return 'ko';
    if (/^es(?:$|-)/.test(s) || s === 'spanish') return 'es';
    if (/^fr(?:$|-)/.test(s) || s === 'french') return 'fr';
    if (/^de(?:$|-)/.test(s) || s === 'german') return 'de';
    if (/^tr(?:$|-)/.test(s) || s === 'turkish') return 'tr';
    if (/^en(?:$|-)/.test(s) || s === 'english') return 'en';
    return '';
  }

  function resolveLocale(doc, rt) {
    try {
      var de = doc && doc.documentElement;
      var nA = normalizePeriodicLang((de && de.getAttribute && (de.getAttribute('data-ag-cs-lang') || de.getAttribute('lang'))) || '');
      if (nA) return nA;
      var nav = rt && 'navigator' in rt ? rt.navigator : typeof navigator !== 'undefined' ? navigator : null;
      var nN = normalizePeriodicLang((nav && nav.language) || '');
      if (nN) return nN;
    } catch (e) {}
    return 'en';
  }

  function getI18nPack(lang) { return I18N_PACKS[normalizePeriodicLang(lang) || 'en'] || I18N_PACKS.en; }
  function clearChildren(n) { if (!n) return; while (n.firstChild) n.removeChild(n.firstChild); }
  function sa(el, k, v) { var s = String(v); if (el.getAttribute(k) !== s) el.setAttribute(k, s); }
  function mkCloseSvg(doc, mkSvg) {
    var s = mkSvg(doc, 'svg', { width: '12', height: '12', viewBox: '0 0 12 12', fill: 'none', 'aria-hidden': 'true' });
    s.appendChild(mkSvg(doc, 'path', { d: 'M3 3L9 9M9 3L3 9', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round' }));
    return s;
  }
  function auxCode(slot, fn) { return typeof fn === 'function' ? fn(slot.id, slot.title || slot.shortLabel) : String(slot.badgeCode || 'AX').slice(0, 2).toUpperCase(); }
  function fmtAuxBtn(slot, orch, pk, fn) { return slot.id === 'orchestrator' ? (orch ? pk.orchActive : pk.orchShort) : auxCode(slot, fn) + ' · ' + (slot.shortLabel || slot.title || 'Aux'); }
  function fmtAuxTitle(slot, orch, pk, fn) { return slot.id === 'orchestrator' ? (orch ? pk.orchActive : pk.orchShort) + ' · Orchestrator' : auxCode(slot, fn) + ' · ' + (slot.title || slot.shortLabel || 'Aux'); }
  function auxSub(slot, pk) { return !slot ? '' : slot.nativeDescription || (pk.auxSub && pk.auxSub[slot.id]) || slot.title || slot.shortLabel || ''; }
  function fmtCtx(tel, pk) { return tel && tel.available && tel.usedLabel && tel.maxLabel ? tel.usedLabel + ' / ' + tel.maxLabel : pk.ctx512k; }

  function createPeriodic2dView(opts) {
    var doc = opts.doc, rt = opts.root || (doc && doc.defaultView) || null;
    var cat = opts.catalog, sty = opts.styleApi, cb = opts.callbacks || {};
    var mkEl = sty.mkEl, mkSvg = sty.mkSvg;
    var reqRaf = rt && typeof rt.requestAnimationFrame === 'function' ? rt.requestAnimationFrame.bind(rt) : null;
    var cRaf = rt && typeof rt.cancelAnimationFrame === 'function' ? rt.cancelAnimationFrame.bind(rt) : null;
    var setT = rt && typeof rt.setTimeout === 'function' ? rt.setTimeout.bind(rt) : setTimeout;
    var clrT = rt && typeof rt.clearTimeout === 'function' ? rt.clearTimeout.bind(rt) : clearTimeout;

    var rootEl = sty.markPeriodicOwnedRoot(mkEl(doc, 'div', 'ag-pp2d-root'));
    rootEl.id = sty.ROOT_ID; sa(rootEl, 'id', sty.ROOT_ID); sa(rootEl, 'role', 'region');
    sa(rootEl, 'aria-modal', 'false'); sa(rootEl, 'data-picker-variant', 'standard');
    sa(rootEl, 'data-open', '0'); sa(rootEl, 'data-motion', 'standard');

    var drawerEl = mkEl(doc, 'div', 'ag-pp2d-drawer');
    var shellEl = mkEl(doc, 'div', 'ag-pp2d-shell');
    sa(shellEl, 'data-ag-cs-prism-box', '1');
    sa(shellEl, 'data-ag-cs-prism-reflect', 'top');
    var veilEl = mkEl(doc, 'div', 'ag-pp2d-veil'); sa(veilEl, 'aria-hidden', 'true');
    var spotEl = mkEl(doc, 'div', 'ag-pp2d-spot'); sa(spotEl, 'aria-hidden', 'true');
    var gridEl = mkEl(doc, 'div', 'ag-pp2d-grid'); sa(gridEl, 'role', 'grid');

    var wellEl = mkEl(doc, 'div', 'ag-pp2d-well'); sa(wellEl, 'data-testid', 'ag-pp-well');
    var wTitle = mkEl(doc, 'div', 'ag-pp2d-well-title'); sa(wTitle, 'data-testid', 'ag-pp-well-title');
    var wSub = mkEl(doc, 'div', 'ag-pp2d-well-sub muted'); sa(wSub, 'data-testid', 'ag-pp-well-sub');
    var effRow = mkEl(doc, 'div', 'ag-pp2d-effort-row');
    var effBar = mkEl(doc, 'div', 'ag-pp2d-effort-bar'); sa(effBar, 'role', 'radiogroup'); sa(effBar, 'data-testid', 'ag-pp-effort-bar');
    var effCur = mkEl(doc, 'span', 'ag-pp2d-effort-cursor'); sa(effCur, 'aria-hidden', 'true');
    var effNote = mkEl(doc, 'div', 'ag-pp2d-effort-note muted'); sa(effNote, 'data-testid', 'ag-pp-effort-note'); effNote.hidden = true;
    effRow.appendChild(effBar); effRow.appendChild(effNote);
    wellEl.appendChild(wTitle); wellEl.appendChild(wSub); wellEl.appendChild(effRow);
    gridEl.appendChild(wellEl);

    var els90 = cat && Array.isArray(cat.ELEMENTS_90) ? cat.ELEMENTS_90 : [];
    var cellByZ = new Map(), cellByRC = new Map(), rcByZ = new Map(), nearCells = [];
    var curMotion = 'standard', fxTimers = new Set(), spotRaf = 0, spotHideTm = 0, shellRect = null, pendX = 0, pendY = 0;
    var swapFlip = false, auxBtnByIdx = new Map();

    function trackTimer(fn, ms) {
      var id = setT(function () { fxTimers.delete(id); fn(); }, ms);
      fxTimers.add(id); return id;
    }
    function setPrismReflect(active) {
      if (active) { sa(shellEl, 'data-ag-cs-prism-box', '1'); sa(shellEl, 'data-ag-cs-prism-reflect', 'top'); }
      else { shellEl.removeAttribute('data-ag-cs-prism-box'); }
    }
    function clearNear() {
      for (var i = 0; i < nearCells.length; i += 1) nearCells[i].removeAttribute('data-near');
      nearCells.length = 0;
    }
    function updateNear(z, isBlind) {
      clearNear();
      if (curMotion !== 'ultra' || !isBlind || z === null || z === undefined) return;
      var pos = rcByZ.get(z);
      if (!pos) return;
      for (var dr = -1; dr <= 1; dr += 1) {
        for (var dc = -1; dc <= 1; dc += 1) {
          if (!dr && !dc) continue;
          var hit = cellByRC.get((pos.row + dr) + ':' + (pos.col + dc));
          if (!hit || hit.cell.getAttribute('data-available') === '1' || hit.cell.getAttribute('data-orch-locked') === '1') continue;
          sa(hit.cell, 'data-near', Math.abs(dr) + Math.abs(dc) === 1 ? '1' : '2');
          nearCells.push(hit.cell);
        }
      }
    }
    function cancelSpotRaf() { if (spotRaf && cRaf) cRaf(spotRaf); spotRaf = 0; }
    function clearSpotHide() { if (spotHideTm) { clrT(spotHideTm); fxTimers.delete(spotHideTm); spotHideTm = 0; } }
    function hideSpot(immediate) {
      cancelSpotRaf(); clearSpotHide(); shellRect = null; sty.setStyleVar(spotEl, '--p2-spot-op', '0');
      if (immediate) rootEl.removeAttribute('data-spot');
      else if (rootEl.getAttribute('data-spot') === '1') spotHideTm = trackTimer(function () { spotHideTm = 0; rootEl.removeAttribute('data-spot'); }, 190);
    }
    function flushSpot() {
      spotRaf = 0;
      if (curMotion !== 'ultra' || !shellRect) { hideSpot(true); return; }
      clearSpotHide(); sa(rootEl, 'data-spot', '1');
      sty.setStyleVar(spotEl, '--p2-mx', Math.round(pendX - shellRect.left) + 'px');
      sty.setStyleVar(spotEl, '--p2-my', Math.round(pendY - shellRect.top) + 'px');
      sty.setStyleVar(spotEl, '--p2-spot-op', '1');
    }
    function queueSpot(ev) {
      if (curMotion !== 'ultra' || !ev) return;
      if (!shellRect && typeof shellEl.getBoundingClientRect === 'function') shellRect = shellEl.getBoundingClientRect();
      if (!shellRect || shellRect.width <= 0) return;
      pendX = Number(ev.clientX) || 0; pendY = Number(ev.clientY) || 0;
      if (!spotRaf) { if (reqRaf) spotRaf = reqRaf(flushSpot); else flushSpot(); }
    }

    for (var i = 0; i < els90.length; i += 1) {
      (function (sl) {
        var c = mkEl(doc, 'button', 'ag-pp2d-cell is-blind'); c.type = 'button';
        sa(c, 'data-z', sl.z); sa(c, 'data-symbol', sl.symbol); sa(c, 'data-group', sl.group);
        sa(c, 'data-available', '0'); sa(c, 'data-orch-locked', '0'); sa(c, 'aria-label', sl.z + ' ' + sl.symbol + ' ' + sl.name);
        sty.setStyleVar(c, 'grid-column', String(sl.col)); sty.setStyleVar(c, 'grid-row', String(sl.row));
        c.appendChild(mkEl(doc, 'span', 'ag-pp2d-num', sl.numLabel || String(sl.z)));
        c.appendChild(mkEl(doc, 'span', 'ag-pp2d-sym', sl.symbol));
        var onH = function () {
          updateNear(sl.z, c.getAttribute('data-available') !== '1' && c.getAttribute('data-orch-locked') !== '1');
          if (cb.onElementHover) cb.onElementHover(sl.z);
        };
        c.addEventListener('pointerenter', onH); c.addEventListener('focus', onH);
        c.addEventListener('click', function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); if (cb.onElementClick) cb.onElementClick(sl.z); });
        cellByZ.set(sl.z, c); cellByRC.set(sl.row + ':' + sl.col, { cell: c, z: sl.z }); rcByZ.set(sl.z, { row: sl.row, col: sl.col });
        gridEl.appendChild(c);
      })(els90[i]);
    }
    gridEl.addEventListener('pointerenter', function (ev) {
      if (curMotion !== 'ultra') return;
      if (typeof shellEl.getBoundingClientRect === 'function') shellRect = shellEl.getBoundingClientRect();
      queueSpot(ev);
    });
    gridEl.addEventListener('pointermove', queueSpot);
    gridEl.addEventListener('pointerleave', function () { hideSpot(); clearNear(); if (cb.onHoverClear) cb.onHoverClear(); });

    var auxRail = mkEl(doc, 'div', 'ag-pp2d-aux-rail'); sa(auxRail, 'data-testid', 'ag-pp-aux-rail');
    var auxList = mkEl(doc, 'div', 'ag-pp2d-aux-list'), auxMeta = mkEl(doc, 'div', 'ag-pp2d-aux-meta');
    var closeBtn = mkEl(doc, 'button', 'ag-pp2d-close-btn');
    closeBtn.type = 'button'; sa(closeBtn, 'data-testid', 'ag-pp-close-btn'); closeBtn.appendChild(mkCloseSvg(doc, mkSvg));
    closeBtn.addEventListener('click', function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); if (cb.onClose) cb.onClose(); });
    auxMeta.appendChild(closeBtn); auxRail.appendChild(auxList); auxRail.appendChild(auxMeta);
    auxList.addEventListener('pointerleave', function () { if (cb.onHoverClear) cb.onHoverClear(); });
    shellEl.appendChild(veilEl); shellEl.appendChild(spotEl); shellEl.appendChild(gridEl); shellEl.appendChild(auxRail);
    drawerEl.appendChild(shellEl); rootEl.appendChild(drawerEl);

    var lastCellsSig = '', lastAuxSig = '', lastEffSig = '', lastCurKey = '', cursorRaf = 0, effBtns = new Map(), actEffBtn = null;

    function cancelCursorRaf() { if (cursorRaf && cRaf) cRaf(cursorRaf); cursorRaf = 0; }

    function measureCursorNow() {
      cursorRaf = 0;
      if (!actEffBtn || effBar.hidden) { lastCurKey = ''; effBar.removeAttribute('data-cursor-ready'); return; }
      var w = Number(actEffBtn.offsetWidth) || 0, x = Number(actEffBtn.offsetLeft) || 0;
      if (w <= 0) { lastCurKey = ''; effBar.removeAttribute('data-cursor-ready'); return; }
      var ins = Math.min(6, Math.floor(w * 0.16));
      var tx = x + ins, cw = Math.max(8, w - ins * 2), cKey = tx + ':' + cw;
      if (cKey === lastCurKey && effBar.getAttribute('data-cursor-ready') === '1') return;
      lastCurKey = cKey;
      sty.setStyleVar(effCur, 'transform', 'translateX(' + tx + 'px)');
      sty.setStyleVar(effCur, 'width', cw + 'px');
      sa(effBar, 'data-cursor-ready', '1');
    }

    function posCursor(btn, syncNow) {
      actEffBtn = btn || null;
      if (!actEffBtn || effBar.hidden) { cancelCursorRaf(); lastCurKey = ''; effBar.removeAttribute('data-cursor-ready'); return; }
      if (syncNow || !reqRaf) { cancelCursorRaf(); measureCursorNow(); return; }
      if (!cursorRaf) cursorRaf = reqRaf(measureCursorNow);
    }

    function syncCells(st) {
      var av = st.availableByZ, fu = st.fullAvailableByZ, orch = Boolean(st.orchLatched);
      var selZ = st.selectedAuxIndex === null ? st.selectedZ : null;
      var sig = (orch ? '1' : '0') + '|' + (selZ === null ? '' : selZ) + '|';
      if (av && av.size) av.forEach(function (_v, z) { sig += z + ','; });
      sig += '|';
      if (orch && fu && fu.size) fu.forEach(function (_v, z) { sig += z + ','; });
      if (sig === lastCellsSig) return;
      lastCellsSig = sig;
      var avIdx = 0;
      cellByZ.forEach(function (c, z) {
        var isAv = Boolean(av && av.has(z)), isLk = Boolean(orch && fu && fu.has(z) && !isAv), isSel = isAv && selZ === z;
        var keepPr = c.classList && c.classList.contains('is-press'), keepSh = c.classList && c.classList.contains('is-sheen');
        var cls = 'ag-pp2d-cell ' + (isAv ? 'is-avail' : isLk ? 'is-orch-locked' : 'is-blind') + (isSel ? ' is-selected' : '') + (keepPr ? ' is-press' : '') + (keepSh ? ' is-sheen' : '');
        if (c.className !== cls) c.className = cls;
        sa(c, 'data-available', isAv ? '1' : '0'); sa(c, 'data-orch-locked', isLk ? '1' : '0');
        if (isAv) {
          sty.setStyleVar(c, '--p2-stagger', Math.min(72, avIdx * 24) + 'ms'); avIdx += 1;
          c.removeAttribute('aria-disabled'); sa(c, 'aria-pressed', isSel ? 'true' : 'false');
        } else {
          sty.setStyleVar(c, '--p2-stagger', ''); sa(c, 'aria-disabled', 'true'); c.removeAttribute('aria-pressed');
        }
      });
    }

    function syncAux(st, pk) {
      var list = Array.isArray(st.effectiveAuxAll) ? st.effectiveAuxAll : [];
      var orch = Boolean(st.orchLatched), selA = st.selectedAuxIndex;
      var vis = [], sig = [st.lang, orch ? '1' : '0', String(selA)];
      for (var i = 0; i < list.length; i += 1) {
        var s = list[i];
        if (!s || !s.id || String(s.id).indexOf('blind-') === 0 || (!s.available && !s.orchLocked)) continue;
        vis.push({ slot: s, idx: i }); sig.push(s.id + ':' + (s.available ? 1 : 0) + ':' + (s.orchLocked ? 1 : 0));
      }
      var next = sig.join('|');
      if (next === lastAuxSig) return;
      lastAuxSig = next; auxBtnByIdx.clear(); clearChildren(auxList);
      for (var k = 0; k < vis.length; k += 1) {
        (function (sl, idx) {
          var isO = sl.id === 'orchestrator', isLk = Boolean(!isO && sl.orchLocked), isS = Boolean(!isO && sl.available && selA === idx);
          var b = mkEl(doc, 'button', 'ag-pp2d-aux-btn', fmtAuxBtn(sl, orch, pk, st.resolveAuxCode)); b.type = 'button';
          sa(b, 'data-aux-id', sl.id); sa(b, 'data-aux-index', idx); sa(b, 'data-available', sl.available ? '1' : '0'); sa(b, 'data-orch-locked', isLk ? '1' : '0');
          if (isO) { sa(b, 'data-latched', orch ? '1' : '0'); sa(b, 'aria-pressed', orch ? 'true' : 'false'); if (orch) b.classList.add('is-orch-latched'); }
          else if (isLk) { b.classList.add('is-orch-locked'); sa(b, 'aria-disabled', 'true'); }
          else { if (isS) b.classList.add('is-selected'); sa(b, 'aria-pressed', isS ? 'true' : 'false'); }
          var onAh = function () { clearNear(); if (cb.onAuxHover) cb.onAuxHover(idx); };
          b.addEventListener('pointerenter', onAh); b.addEventListener('focus', onAh);
          b.addEventListener('click', function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); if (cb.onAuxClick) cb.onAuxClick(idx); });
          auxBtnByIdx.set(idx, b); auxList.appendChild(b);
        })(vis[k].slot, vis[k].idx);
      }
    }

    function syncEffort(levels, actEff, note, pk, key) {
      if (note) { effRow.hidden = false; effBar.hidden = true; effNote.hidden = false; effNote.textContent = note; posCursor(null); return; }
      if (!Array.isArray(levels) || levels.length < 2) {
        effBar.hidden = true; posCursor(null);
        if (Array.isArray(levels) && levels.length === 1) { effRow.hidden = false; effNote.hidden = false; effNote.textContent = pk.noTiersNote; }
        else { effNote.hidden = true; effNote.textContent = ''; effRow.hidden = true; }
        return;
      }
      var wasHidden = effBar.hidden;
      effRow.hidden = false; effNote.hidden = true; effBar.hidden = false; sa(effBar, 'aria-label', pk.thinkAria);
      var sig = key + ':' + levels.map(function (lv) { return lv.effort; }).join(',');
      var rebuilt = sig !== lastEffSig;
      if (rebuilt) {
        lastEffSig = sig; lastCurKey = ''; effBtns.clear(); clearChildren(effBar);
        for (var i = 0; i < levels.length; i += 1) {
          (function (lv) {
            var b = mkEl(doc, 'button', 'ag-pp2d-effort-btn', (pk.effLabels && pk.effLabels[lv.effort]) || lv.label || lv.effort);
            b.type = 'button'; sa(b, 'role', 'radio'); sa(b, 'data-ag-pp-effort', lv.effort);
            b.addEventListener('click', function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); if (cb.onEffortClick) cb.onEffortClick(lv.effort); });
            effBtns.set(lv.effort, b); effBar.appendChild(b);
          })(levels[i]);
        }
        effBar.appendChild(effCur);
      }
      var prevBtn = actEffBtn;
      actEffBtn = null;
      effBtns.forEach(function (b, code) {
        var isA = code === actEff;
        var cls = isA ? 'ag-pp2d-effort-btn is-active' : 'ag-pp2d-effort-btn';
        if (b.className !== cls) b.className = cls;
        sa(b, 'aria-checked', isA ? 'true' : 'false');
        if (isA) actEffBtn = b;
      });
      if (rebuilt || wasHidden || actEffBtn !== prevBtn || effBar.getAttribute('data-cursor-ready') !== '1') posCursor(actEffBtn);
    }

    function syncWell(st, pk) {
      var ctxSuf = fmtCtx(st.telemetry, pk), isZh = st.lang === 'zh-CN' || st.lang === 'zh-TW', orch = Boolean(st.orchLatched);
      var byZ = cat && cat.SLOT_BY_Z;
      if (st.hoveredZ !== null && (!st.availableByZ || !st.availableByZ.has(st.hoveredZ))) {
        var hs = byZ && byZ.get(st.hoveredZ);
        if (hs) {
          if (orch && st.fullAvailableByZ && st.fullAvailableByZ.has(st.hoveredZ)) {
            var le = st.fullAvailableByZ.get(st.hoveredZ);
            wTitle.textContent = hs.z + hs.symbol + ' · ' + ((le && le.baseName) || hs.name);
            wSub.textContent = ((pk.elSub && pk.elSub[hs.z]) || hs.name) + ' · ' + ctxSuf;
            syncEffort([], '', hs.z === 1 ? pk.orch1hNote : pk.orchLockedNote, pk, 'lock-' + hs.z);
          } else {
            var zhElName = st.lang === 'zh-TW' ? toZhTwElement(hs.zh) : hs.zh;
            wTitle.textContent = hs.numLabel + ' · ' + hs.symbol + ' · ' + (isZh && zhElName ? zhElName + ' / ' + hs.name : hs.name);
            wSub.textContent = hs.mass + ' u · ' + pk.grpPre + hs.col + pk.grpSuf + ' · ' + ((pk.groups && pk.groups[hs.group]) || hs.group);
            syncEffort([], '', '', pk, 'blind-' + hs.z);
          }
          return;
        }
      }
      if (st.hoveredAuxIndex !== null && st.effectiveAuxAll && st.effectiveAuxAll[st.hoveredAuxIndex]) {
        var ha = st.effectiveAuxAll[st.hoveredAuxIndex];
        wTitle.textContent = fmtAuxTitle(ha, orch, pk, st.resolveAuxCode);
        if (ha.id === 'orchestrator') { wSub.textContent = pk.orchTitle + ' · ' + ctxSuf; syncEffort([], '', '', pk, 'aux-orch'); return; }
        wSub.textContent = auxSub(ha, pk) + ' · ' + ctxSuf;
        if (ha.orchLocked) syncEffort([], '', pk.orchLockedNote, pk, 'aux-lock-' + ha.id);
        else syncEffort(ha.levels, st.getEffortForAux(st.hoveredAuxIndex, ha), '', pk, 'aux-' + ha.id);
        return;
      }
      var fZ = st.hoveredZ !== null && st.availableByZ && st.availableByZ.has(st.hoveredZ) ? st.hoveredZ : (st.selectedAuxIndex === null ? st.selectedZ : null);
      if (fZ !== null && st.availableByZ && st.availableByZ.has(fZ)) {
        var en = st.availableByZ.get(fZ);
        var pre = orch ? (st.formatOrchElBadge ? st.formatOrchElBadge(fZ) : '0·' + fZ + en.symbol) : fZ + en.symbol;
        wTitle.textContent = orch ? pre + ' · Orchestrator (' + en.name + ' + 1H)' : pre + ' · ' + en.baseName;
        wSub.textContent = (orch ? pk.orchTitle : (pk.elSub && pk.elSub[fZ]) || en.name) + ' · ' + ctxSuf;
        syncEffort(en.levels, st.getEffortForZ(fZ, en), '', pk, 'el-' + fZ);
        return;
      }
      if (st.selectedAuxIndex !== null && st.effectiveAuxAll && st.effectiveAuxAll[st.selectedAuxIndex]) {
        var saSlot = st.effectiveAuxAll[st.selectedAuxIndex];
        var ap = orch ? (st.formatOrchAuxBadge ? st.formatOrchAuxBadge(saSlot.id, saSlot.shortLabel || saSlot.title) : '0·' + saSlot.shortLabel) : '';
        wTitle.textContent = orch ? ap + ' · Orchestrator (' + saSlot.title + ' + 1H)' : fmtAuxTitle(saSlot, orch, pk, st.resolveAuxCode);
        wSub.textContent = (orch ? pk.orchTitle : auxSub(saSlot, pk)) + ' · ' + ctxSuf;
        syncEffort(saSlot.levels, st.getEffortForAux(st.selectedAuxIndex, saSlot), '', pk, 'sel-aux-' + saSlot.id);
        return;
      }
      wTitle.textContent = pk.emptyTitle; wSub.textContent = pk.noModels; syncEffort([], '', '', pk, 'none');
    }

    function triggerEnterFx() {
      if (curMotion !== 'ultra') return;
      sa(rootEl, 'data-enter', '1');
      trackTimer(function () { rootEl.removeAttribute('data-enter'); }, 260);
    }

    function triggerSelectFx(kind, targetId) {
      if (curMotion === 'off' || curMotion === 'subtle') return;
      swapFlip = !swapFlip; wellEl.classList.remove('is-swap-a'); wellEl.classList.remove('is-swap-b');
      var swCls = swapFlip ? 'is-swap-a' : 'is-swap-b'; wellEl.classList.add(swCls);
      trackTimer(function () { wellEl.classList.remove(swCls); }, 160);

      var targetEl = kind === 'cell' ? cellByZ.get(targetId) : kind === 'aux' ? auxBtnByIdx.get(targetId) : null;
      if (targetEl) {
        targetEl.classList.remove('is-press'); targetEl.classList.add('is-press');
        trackTimer(function () { targetEl.classList.remove('is-press'); }, 240);
        if (curMotion === 'ultra') {
          var rip = mkEl(doc, 'span', 'ag-pp2d-ripple'); sa(rip, 'aria-hidden', 'true');
          targetEl.appendChild(rip); trackTimer(function () { sty.safeRemove(rip); }, 330);
          if (kind === 'cell') {
            targetEl.classList.remove('is-sheen'); targetEl.classList.add('is-sheen');
            trackTimer(function () { targetEl.classList.remove('is-sheen'); }, 300);
          }
        }
      }
    }

    function stopFx() {
      hideSpot(true); clearNear(); cancelCursorRaf();
      fxTimers.forEach(function (id) { clrT(id); });
      fxTimers.clear(); rootEl.removeAttribute('data-enter'); rootEl.removeAttribute('data-spot');
    }

    function sync(st) {
      var pk = getI18nPack(st.lang), pf = st.profile || { id: 'obsidian-dark', theme: 'dark', accent: 'follow', corners: 'balanced', isMono: false };
      var nextM = st.motionTier || 'standard';
      if (nextM !== curMotion) { curMotion = nextM; if (curMotion !== 'ultra') { hideSpot(true); clearNear(); rootEl.removeAttribute('data-enter'); } }
      sa(rootEl, 'aria-label', pk.pickerAria); sa(rootEl, 'data-motion', curMotion);
      sa(rootEl, 'data-kit', pf.id); sa(rootEl, 'data-theme', pf.theme);
      sa(rootEl, 'data-accent', pf.accent || 'follow'); sa(rootEl, 'data-corners', pf.corners || 'balanced');
      sa(rootEl, 'data-mono', pf.isMono ? '1' : '0'); sa(rootEl, 'data-orch-latched', st.orchLatched ? '1' : '0');
      sa(rootEl, 'data-compact', st.compactTier || 'wide'); sa(rootEl, 'data-short-viewport', st.shortViewport ? '1' : '0');
      var actZ = st.hoveredZ !== null && st.availableByZ && st.availableByZ.has(st.hoveredZ) ? st.hoveredZ : (st.selectedAuxIndex === null && st.selectedZ !== null && st.availableByZ && st.availableByZ.has(st.selectedZ) ? st.selectedZ : null);
      var actAux = Boolean((st.hoveredAuxIndex !== null && st.effectiveAuxAll && st.effectiveAuxAll[st.hoveredAuxIndex] && st.effectiveAuxAll[st.hoveredAuxIndex].id !== 'orchestrator') || (st.hoveredZ === null && st.hoveredAuxIndex === null && st.selectedAuxIndex !== null));
      if (actZ !== null) sa(rootEl, 'data-active-z', actZ); else rootEl.removeAttribute('data-active-z');
      if (actAux) sa(rootEl, 'data-active-kind', 'aux'); else rootEl.removeAttribute('data-active-kind');
      sa(closeBtn, 'aria-label', pk.closeAria); closeBtn.title = pk.closeAria;
      syncCells(st); syncAux(st, pk); syncWell(st, pk);
    }

    return {
      rootEl: rootEl, drawerEl: drawerEl, shellEl: shellEl, gridEl: gridEl, wellEl: wellEl, spotEl: spotEl, cellByZ: cellByZ,
      sync: sync, setPrismReflect: setPrismReflect, triggerEnterFx: triggerEnterFx, triggerSelectFx: triggerSelectFx, stopFx: stopFx,
      refreshCursor: function (syncNow) { shellRect = null; lastCurKey = ''; posCursor(actEffBtn, Boolean(syncNow)); },
      destroy: function () { setPrismReflect(false); stopFx(); sty.safeRemove(rootEl); cellByZ.clear(); cellByRC.clear(); rcByZ.clear(); auxBtnByIdx.clear(); effBtns.clear(); actEffBtn = null; lastCellsSig = ''; lastAuxSig = ''; lastEffSig = ''; lastCurKey = ''; },
    };
  }

  function classifyDirectAuxBadge(rawLbl, mid, oFn) {
    var h = (String(rawLbl || '') + ' ' + String(mid || '')).toLowerCase();
    if (!h.trim()) return null;
    if (/orchestrator|编排|调度器/.test(h)) return { kind: 'aux', auxId: 'orchestrator', shortLabel: oFn ? oFn() : '0·6C', miniKey: 'orchestrator' };
    if (/\bopus\b/.test(h)) return { kind: 'aux', auxId: 'claude-opus', shortLabel: 'OP', miniKey: 'claude' };
    if (/\bsonnet\b/.test(h)) return { kind: 'aux', auxId: 'claude-sonnet', shortLabel: 'SN', miniKey: 'claude' };
    if (/\bhaiku\b/.test(h)) return { kind: 'aux', auxId: 'claude-haiku', shortLabel: 'HK', miniKey: 'claude' };
    if (/\b(?:claude|anthropic)\b/.test(h)) return { kind: 'aux', auxId: 'claude-sonnet', shortLabel: 'CL', miniKey: 'claude' };
    if (/\bflash\b/.test(h)) return { kind: 'aux', auxId: 'flash', shortLabel: 'FL', miniKey: 'flash' };
    if (/\bcodex\b/.test(h)) return { kind: 'aux', auxId: 'codex', shortLabel: 'CX', miniKey: 'gpt' };
    if (/\b(?:gpt|openai)\b|\bo[134](?:-[a-z0-9]+)?\b/.test(h)) return { kind: 'aux', auxId: 'gpt-oss', shortLabel: 'GP', miniKey: 'gpt' };
    return null;
  }

  function placeMiniBadge(btn, badge) {
    var g = typeof btn.querySelector === 'function' ? btn.querySelector('.ag-cs-model-glyph') : null;
    if (g && g.parentNode === btn && typeof btn.insertBefore === 'function') {
      if (badge.parentNode !== btn || g.nextSibling !== badge) { if (g.nextSibling) btn.insertBefore(badge, g.nextSibling); else btn.appendChild(badge); }
      return;
    }
    if (typeof btn.insertBefore === 'function' && btn.firstChild) { if (btn.firstChild !== badge) btn.insertBefore(badge, btn.firstChild); return; }
    if (badge.parentNode !== btn && typeof btn.appendChild === 'function') btn.appendChild(badge);
  }

  return {
    I18N_PACKS: I18N_PACKS, normalizePeriodicLang: normalizePeriodicLang, resolveLocale: resolveLocale,
    getI18nPack: getI18nPack, createPeriodic2dView: createPeriodic2dView,
    classifyDirectAuxBadge: classifyDirectAuxBadge, placeMiniBadge: placeMiniBadge,
  };
});

/**
 * patches/prism-picker/periodic-2d-sync.js - Obsidian Prism Standard 2D Periodic Picker DOM, Hold-Ring & Live-Badge Sync Helpers.
 *
 * VENDORED VERBATIM, UNMODIFIED, from RMvdesi/obsidian-prism
 * vendor/periodic-picker/periodic-2d-sync.js @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored 2026-12-01 (slice B). Original file header + license intact
 * below; only this fork provenance header was added above the original
 * content. See NOTICE-PRISM.md for attribution and the fork-side
 * adaptations (host-bridge rebind, touch_model_menu coordination).
 */
// Obsidian Prism - Standard 2D Periodic Picker DOM, Hold-Ring & Live-Badge Sync Helpers
// Adapted from RMvdesi/prism-periodic-console (GPL-3.0)
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module && typeof module.exports === 'object') module.exports = api;
  var hs = [root, typeof globalThis === 'object' ? globalThis : null, typeof window === 'object' ? window : null];
  for (var i = 0; i < hs.length; i += 1) {
    if (hs[i] && typeof hs[i] === 'object' && hs[i].__agPeriodic2dView && typeof hs[i].__agPeriodic2dView === 'object') {
      hs[i].__agPeriodic2dView.__sync = api;
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var MENU_SEL = '[data-testid="model-selector-panel"],[role="menu"],[data-radix-popper-content-wrapper],[data-radix-menu-content]';

  function isFn(v) { return typeof v === 'function'; }
  function normTarget(n) { return n && n.nodeType === 3 ? n.parentNode : n; }
  function stopEv(ev) {
    if (!ev) return;
    if (isFn(ev.preventDefault)) ev.preventDefault();
    if (isFn(ev.stopPropagation)) ev.stopPropagation();
    if (isFn(ev.stopImmediatePropagation)) ev.stopImmediatePropagation();
  }

  function isConn(docRef, n) {
    if (!n || typeof n !== 'object' || n.isConnected === false) return false;
    if (n.parentNode) {
      for (var c = n, g = 0; c && g < 64; c = c.parentNode, g += 1) {
        if (c.isConnected === false) return false;
        if (docRef && (c === docRef || c === docRef.body || c === docRef.documentElement)) return true;
      }
      return false;
    }
    return n.isConnected === true || Boolean(docRef && (n === docRef || n === docRef.body || n === docRef.documentElement));
  }

  function isIn(node, target) {
    if (!node || !target) return false;
    try { return node === target || (isFn(node.contains) && Boolean(node.contains(target))); } catch (e) { return false; }
  }

  function isEditable(ev, docRef, ownRoot) {
    var chk = function (n) {
      if (!n || typeof n !== 'object' || (ownRoot && isIn(ownRoot, n))) return false;
      var tag = typeof n.tagName === 'string' ? n.tagName.toUpperCase() : '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || n.isContentEditable === true) return true;
      if (isFn(n.getAttribute)) {
        var ce = n.getAttribute('contenteditable'), r = n.getAttribute('role');
        if (ce === '' || ce === 'true' || ce === 'plaintext-only' || r === 'textbox' || r === 'searchbox' || r === 'combobox') return true;
      }
      var anc = isFn(n.closest) && n.closest('input,textarea,select,[contenteditable="true"],[contenteditable=""],[role="textbox"]');
      return Boolean(anc && (!ownRoot || !isIn(ownRoot, anc)));
    };
    return chk(ev && ev.target) || Boolean(docRef && chk(docRef.activeElement));
  }

  function mkSynthEvent(doc, rt, kind, type, init) {
    var w = (doc && doc.defaultView) || rt || (typeof globalThis !== 'undefined' ? globalThis : null);
    var Ctor = (kind === 'pointer' && w && isFn(w.PointerEvent) && w.PointerEvent) || (w && isFn(w.MouseEvent) && w.MouseEvent) || (w && isFn(w.Event) && w.Event) || null;
    if (Ctor) { try { return new Ctor(type, init); } catch (e) {} }
    return Object.assign({
      type: type, bubbles: true, cancelable: true, composed: true, defaultPrevented: false, propagationStopped: false, immediatePropagationStopped: false,
      preventDefault: function () { this.defaultPrevented = true; },
      stopPropagation: function () { this.propagationStopped = true; },
      stopImmediatePropagation: function () { this.immediatePropagationStopped = true; this.propagationStopped = true; },
    }, init);
  }

  function isNativeMenuOpen(docRef, btn, ownRoot) {
    try {
      if (btn && isFn(btn.getAttribute)) {
        if (btn.getAttribute('aria-expanded') === 'true' || btn.getAttribute('data-state') === 'open') return true;
        var pop = btn.getAttribute('data-popup-open');
        if (pop !== null && pop !== 'false') return true;
      }
      if (docRef && isFn(docRef.querySelectorAll)) {
        var ms = docRef.querySelectorAll(MENU_SEL);
        for (var i = 0; i < ms.length; i += 1) {
          var m = ms[i];
          if (!m || (ownRoot && isIn(ownRoot, m))) continue;
          if (isFn(m.getAttribute) && (m.getAttribute('data-state') === 'closed' || m.getAttribute('aria-hidden') === 'true' || (m.hasAttribute && m.hasAttribute('hidden')))) continue;
          if (isFn(m.getBoundingClientRect)) {
            var r = m.getBoundingClientRect();
            if (r && r.width === 0 && r.height === 0 && !(m.textContent && String(m.textContent).trim())) continue;
          }
          return true;
        }
      }
    } catch (e) {}
    return false;
  }

  function resolveHost(doc, br, trig) {
    try {
      var eff = (trig && isConn(doc, trig) ? trig : null) || br.findFallbackModelTrigger(doc, trig);
      var conv = (eff && eff.closest && eff.closest('[data-testid="conversation-view"]')) || (doc && doc.querySelector && doc.querySelector('[data-testid="conversation-view"]'));
      if (conv && isFn(conv.appendChild)) return { host: conv, inFlow: true };
    } catch (e) {}
    return { host: doc ? doc.body : null, inFlow: false };
  }

  function resolveHoldRingStops(p) {
    if (p.accent === 'cobalt') return { track: p.isLight ? 'rgba(63,102,133,0.20)' : 'rgba(81,125,159,0.24)', stops: [['0%', '#3F6685'], ['100%', '#7DA4C4']] };
    if (p.accent === 'iris') return { track: p.isLight ? 'rgba(66,86,139,0.20)' : 'rgba(130,148,204,0.24)', stops: [['0%', '#42568B'], ['100%', '#8B9FD4']] };
    if (p.accent === 'amber') return { track: p.isLight ? 'rgba(180,108,42,0.22)' : 'rgba(214,162,84,0.24)', stops: [['0%', '#B46928'], ['100%', '#E0B06A']] };
    if (p.accent === 'mono') return { track: p.isLight ? 'rgba(35,38,44,0.18)' : 'rgba(212,215,224,0.20)', stops: p.isLight ? [['0%', '#23262C'], ['100%', '#525866']] : [['0%', '#F2F4F8'], ['100%', '#8E96A4']] };
    return { track: p.isLight ? 'rgba(51,65,85,0.18)' : 'rgba(226,232,240,0.22)', stops: [['0%', '#7DD3FC'], ['48%', '#3B82F6'], ['100%', '#8B5CF6']] };
  }

  function spawnHoldRing(doc, rt, sty, btn, reqRaf, holdOpenDelayMs, holdRingDelayMs) {
    if (!doc || !doc.body || !btn || !isFn(btn.getBoundingClientRect)) return null;
    var rect = btn.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    var spec = resolveHoldRingStops(sty.resolvePrismThemeProfile(doc, rt));
    var pad = 3, w = Math.round(rect.width + pad * 2), h = Math.round(rect.height + pad * 2), r = Math.min(Math.round(h / 2), 10);
    var wrap = sty.markPeriodicOwnedRoot(sty.mkEl(doc, 'div', 'ag-pp-hold-ring'));
    sty.setStyleVar(wrap, 'left', Math.round(rect.left - pad) + 'px'); sty.setStyleVar(wrap, 'top', Math.round(rect.top - pad) + 'px');
    sty.setStyleVar(wrap, 'width', w + 'px'); sty.setStyleVar(wrap, 'height', h + 'px');
    var perim = Math.max(40, Math.round(2 * (w + h)));
    var svg = sty.mkSvg(doc, 'svg', { viewBox: '0 0 ' + w + ' ' + h, fill: 'none' }), defs = sty.mkSvg(doc, 'defs');
    var grad = sty.mkSvg(doc, 'linearGradient', { id: 'ag-pp-ring-grad', x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
    for (var i = 0; i < spec.stops.length; i += 1) grad.appendChild(sty.mkSvg(doc, 'stop', { offset: spec.stops[i][0], 'stop-color': spec.stops[i][1] }));
    defs.appendChild(grad); svg.appendChild(defs);
    svg.appendChild(sty.mkSvg(doc, 'rect', { x: '1', y: '1', width: String(Math.max(2, w - 2)), height: String(Math.max(2, h - 2)), rx: String(r), ry: String(r), stroke: spec.track, 'stroke-width': '2' }));
    var prog = sty.mkSvg(doc, 'rect', { x: '1', y: '1', width: String(Math.max(2, w - 2)), height: String(Math.max(2, h - 2)), rx: String(r), ry: String(r), stroke: 'url(#ag-pp-ring-grad)', 'stroke-width': '2.2', 'stroke-linecap': 'round', 'stroke-dasharray': String(perim), 'stroke-dashoffset': String(perim) });
    svg.appendChild(prog); wrap.appendChild(svg); doc.body.appendChild(wrap);
    var remainMs = Math.max(80, (Number(holdOpenDelayMs) || 420) - (Number(holdRingDelayMs) || 110));
    var raf = reqRaf ? reqRaf(function () { sty.setStyleVar(prog, 'transition', 'stroke-dashoffset ' + remainMs + 'ms linear'); prog.setAttribute('stroke-dashoffset', '0'); }) : 0;
    return { el: wrap, raf: raf };
  }

  function inferOrchBadge(ctx, rawLbl, cat, br, slotByZ, comZ) {
    var cs = [];
    if (ctx && ctx.orchestratorPick && ctx.orchestratorPick.model) cs.push(ctx.orchestratorPick.model);
    var pm = rawLbl ? /\(([^)]+)\)/.exec(String(rawLbl)) : null;
    if (pm && pm[1]) { cs.push('Gemini 4 ' + pm[1].trim()); cs.push(pm[1].trim()); }
    if (ctx && ctx.orchestratorDefaultPlanner) cs.push(ctx.orchestratorDefaultPlanner);
    for (var i = 0; i < cs.length; i += 1) {
      var p = cat.parseElementModelLabel(cs[i]);
      if (p) return br.formatOrchElementCompactBadge(p.slotZ, slotByZ.get(p.slotZ));
      var rs = typeof cs[i] === 'string' ? cs[i] : String(cs[i].label || cs[i].modelId || '');
      if (/\b(?:opus|sonnet|haiku|claude|flash|gpt|codex)\b/i.test(rs)) return br.formatOrchAuxCompactBadge(rs, rs);
    }
    return comZ !== null ? br.formatOrchElementCompactBadge(comZ, slotByZ.get(comZ)) : '0\u00b76C';
  }

  function resolveBadge(btn, env) {
    if (!btn) return null;
    var rt = env.rt, doc = env.doc, cat = env.cat, br = env.br, vw = env.vw, olb = env.olb;
    var slotByZ = env.slotByZ, exclRe = env.exclRe;
    var ctx = br.readHostModelContext(btn, rt, doc), sel = ctx && ctx.selectedModel;
    var cln = br.readCleanButtonLabel(btn, false), cLbl = sel && typeof sel.label === 'string' ? sel.label.trim() : '';
    var getLive = function () {
      return olb && isFn(olb.resolveLiveOrchBadge)
        ? olb.resolveLiveOrchBadge(btn, { doc: doc, root: rt, catalog: cat, hostBridge: br, slotByZ: slotByZ })
        : null;
    };
    var comAux = env.getComAux ? env.getComAux() : null;
    if (comAux) {
      var mBtn = cln && cln === comAux.label;
      var mCtx = (!cln || cln === cLbl) && cLbl && cLbl === comAux.label;
      if (mBtn || mCtx) {
        var lv0 = comAux.id === 'orchestrator' ? getLive() : null;
        return {
          kind: 'aux', auxId: comAux.id,
          shortLabel: lv0 ? lv0.shortLabel : comAux.shortLabel,
          miniKey: lv0 ? lv0.miniKey : comAux.miniKey || 'fallback',
          liveModel: lv0 ? lv0.liveModel : '',
        };
      }
      if (!env.isOpen() && (cln || cLbl) && env.clearComAux) env.clearComAux();
    }
    var mkAux = function (raw, mid) {
      var ah = vw.classifyDirectAuxBadge(raw, mid, function () {
        return inferOrchBadge(ctx, raw, cat, br, slotByZ, env.getComZ ? env.getComZ() : null);
      });
      if (ah && ah.auxId === 'orchestrator') {
        var lv = getLive();
        if (lv) { ah.shortLabel = lv.shortLabel; ah.miniKey = lv.miniKey; ah.liveModel = lv.liveModel || ''; }
        else ah.liveModel = '';
      }
      return ah;
    };
    if (cln) {
      if (!exclRe.test(cln)) {
        var dir = cat.parseElementModelLabel(cln) || (sel && sel.modelId ? cat.parseElementModelLabel({ label: cln, modelId: sel.modelId }) : null);
        if (dir) return { kind: 'element', slotZ: dir.slotZ, symbol: dir.symbol };
      }
      var ah = mkAux(cln, sel && typeof sel.modelId === 'string' && (!cLbl || cLbl === cln) ? sel.modelId : '');
      return ah || null;
    }
    if (sel) {
      var fp = cat.parseElementModelLabel(sel);
      return fp ? { kind: 'element', slotZ: fp.slotZ, symbol: fp.symbol } : mkAux(sel.label, sel.modelId);
    }
    return null;
  }

  function syncMiniKeycapOnButton(btn, prof, env) {
    if (!btn || !env.doc) return;
    var doc = env.doc, sty = env.sty, vw = env.vw, cat = env.cat;
    var ex = btn.querySelector ? btn.querySelector('.ag-pp-mini-keycap') : null;
    var d = resolveBadge(btn, env);
    if (!d) { if (ex) sty.safeRemove(ex); return; }
    var isA = d.kind === 'aux', zT = isA ? '' : String(d.slotZ), sT = isA ? d.shortLabel : d.symbol;
    var lm = isA && d.liveModel ? String(d.liveModel) : '';
    var col = cat.resolveThemeNativeMiniBadgeColors(isA ? d.miniKey : d.slotZ, prof);
    var sig = (isA ? 'aux:' + d.auxId + ':' + sT + ':' + (d.miniKey || '') + ':' + lm : d.slotZ + ':' + d.symbol) + ':' + prof.id + ':' + prof.accent + ':' + (prof.isMono ? '1' : '0');
    var b = ex || sty.markPeriodicOwnedRoot(sty.mkEl(doc, 'span', 'ag-pp-mini-keycap'));
    if (!ex) {
      b.setAttribute('aria-hidden', 'true');
      b.appendChild(sty.mkEl(doc, 'span', 'ag-pp-mk-z', zT));
      b.appendChild(sty.mkEl(doc, 'span', 'ag-pp-mk-sym', sT));
    }
    vw.placeMiniBadge(btn, b);
    if (b.getAttribute('data-sig') !== sig) {
      b.setAttribute('data-sig', sig);
      var zn = b.querySelector ? b.querySelector('.ag-pp-mk-z') : b.firstChild;
      var sn = b.querySelector ? b.querySelector('.ag-pp-mk-sym') : b.children && b.children[1];
      if (zn) zn.textContent = zT;
      if (sn) sn.textContent = sT;
      if (isA) {
        b.removeAttribute('data-z');
        b.setAttribute('data-aux-id', d.auxId);
        if (lm) b.setAttribute('data-live-model', lm); else b.removeAttribute('data-live-model');
      } else {
        b.removeAttribute('data-aux-id');
        b.removeAttribute('data-live-model');
        b.setAttribute('data-z', String(d.slotZ));
      }
      b.setAttribute('data-symbol', sT);
      sty.setStyleVar(b, '--mk-bg', col.bg);
      sty.setStyleVar(b, '--mk-fg', col.fg);
      sty.setStyleVar(b, '--mk-border', col.border);
    }
  }

  function buildOrchestratorRegistry(ctx, cat) {
    var az = new Set(), aa = new Set(), pz = new Map(), pa = new Map(), lbs = (cat && cat.EFFORT_LABELS) || {};
    var rec = function (raw, fe) {
      if (!raw) return;
      var o = typeof raw === 'string' ? { label: raw, value: raw } : raw;
      if (!o || typeof o.label !== 'string' || !o.label.trim()) return;
      var pe = cat.parseElementModelLabel(o);
      if (pe) {
        az.add(pe.slotZ);
        var ec = fe ? cat.normalizeEnEffortWord(fe) : pe.effort || 'high';
        if (!lbs[ec]) ec = 'high';
        var zm = pz.get(pe.slotZ) || new Map(); pz.set(pe.slotZ, zm);
        if (!zm.has(ec)) zm.set(ec, o);
        return;
      }
      var c = cat.classifyNonElementOption(o, fe);
      if (c && c.groupKey && c.groupKey !== 'orchestrator') {
        aa.add(c.groupKey);
        var am = pa.get(c.groupKey) || new Map(); pa.set(c.groupKey, am);
        if (!am.has(c.variantEffort || 'high')) am.set(c.variantEffort || 'high', o);
      }
    };
    if (ctx && Array.isArray(ctx.orchestratorPlanners)) for (var i = 0; i < ctx.orchestratorPlanners.length; i += 1) rec(ctx.orchestratorPlanners[i], '');
    if (ctx && ctx.orchestratorPlannerIndex instanceof Map) ctx.orchestratorPlannerIndex.forEach(function (m) { if (m instanceof Map) m.forEach(function (o, k) { rec(o, String(k || '')); }); });
    if (!az.size && !aa.size) { az.add(6); az.add(10); az.add(18); aa.add('claude-opus'); }
    return { allowedZSet: az, allowedAuxIdSet: aa, plannerByZ: pz, plannerByAuxId: pa };
  }

  function mergeOrderedLevels(base, pMap, cat) {
    var ord = (cat && cat.EFFORT_ORDER) || ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
    var lbs = (cat && cat.EFFORT_LABELS) || {}, byE = new Map(), out = [];
    for (var i = 0; Array.isArray(base) && i < base.length; i += 1) if (base[i] && base[i].effort) byE.set(base[i].effort, Object.assign({}, base[i]));
    if (pMap instanceof Map) pMap.forEach(function (o, e) { if (!byE.has(e)) byE.set(e, { effort: e, label: lbs[e] || e, option: o, modelOption: o }); });
    for (var k = 0; k < ord.length; k += 1) if (byE.has(ord[k])) out.push(byE.get(ord[k]));
    byE.forEach(function (lv, k) { if (ord.indexOf(k) === -1) out.push(lv); });
    return out;
  }

  return {
    isFn: isFn, normTarget: normTarget, stopEv: stopEv, isConn: isConn, isIn: isIn,
    isEditable: isEditable, mkSynthEvent: mkSynthEvent, isNativeMenuOpen: isNativeMenuOpen,
    resolveHost: resolveHost, resolveHoldRingStops: resolveHoldRingStops, spawnHoldRing: spawnHoldRing,
    inferOrchBadge: inferOrchBadge, resolveBadge: resolveBadge, syncMiniKeycapOnButton: syncMiniKeycapOnButton,
    buildOrchestratorRegistry: buildOrchestratorRegistry, mergeOrderedLevels: mergeOrderedLevels,
  };
});

/**
 * patches/prism-picker/periodic-2d-picker.js - Obsidian Prism Standard 2D Periodic Model Picker Controller. Pure DOM: 0 WebGL2, 0 Canvas, 0 continuous rAF.
 *
 * VENDORED VERBATIM, UNMODIFIED, from RMvdesi/obsidian-prism
 * vendor/periodic-picker/periodic-2d-picker.js @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored 2026-12-01 (slice B). Original file header + license intact
 * below; only this fork provenance header was added above the original
 * content. See NOTICE-PRISM.md for attribution and the fork-side
 * adaptations (host-bridge rebind, touch_model_menu coordination).
 */
// Obsidian Prism - Standard 2D Periodic Model Picker Controller (v4)
// Adapted from RMvdesi/prism-periodic-console (GPL-3.0); pure DOM: 0 WebGL2, 0 Canvas, 0 continuous rAF
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module && typeof module.exports === 'object') module.exports = api;
  if (root && typeof root === 'object') { root.__agPeriodic2dPicker = api; root.__agPrismPeriodicPickerFactory = api; }
  if (typeof globalThis === 'object' && globalThis) { globalThis.__agPeriodic2dPicker = api; globalThis.__agPrismPeriodicPickerFactory = api; }
  if (typeof window === 'object' && window) { window.__agPeriodic2dPicker = api; window.__agPrismPeriodicPickerFactory = api; }
})(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  var HOLD_RING_MS = 110, HOLD_OPEN_MS = 420, HOLD_DRIFT_SQ = 144;
  var SUP_CLICK_MS = 650, SUP_TRAIL_MS = 260, SHORT_VP_H = 360, NARROW_W = 620, XS_W = 480, LOCK_GUARD_MS = 280;
  var THEME_ATTRS = ['data-ag-cs-palette', 'data-ag-cs-theme', 'data-theme', 'data-ag-cs-light-preset', 'data-ag-cs-accent', 'data-ag-cs-corners', 'data-ag-cs-motion', 'data-ag-cs-perf-mode', 'data-ag-cs-ignore-rm', 'data-ag-cs-lang', 'class'];

  function resolveSibling(rt, key, reqPath) {
    var hs = [rt, typeof globalThis === 'object' ? globalThis : null, typeof window === 'object' ? window : null];
    for (var i = 0; i < hs.length; i += 1) if (hs[i] && typeof hs[i][key] === 'object' && hs[i][key]) return hs[i][key];
    if (typeof require === 'function' && reqPath) { try { var m = require(reqPath); if (m && typeof m === 'object') return m; } catch (e) {} }
    return null;
  }

  var defCat = resolveSibling(null, '__agPeriodicModelCatalog', './model-catalog.js') || {};
  var defBr = resolveSibling(null, '__agPeriodicHostBridge', './host-bridge.js') || {};
  var defOrch = resolveSibling(null, '__agPeriodicOrchLiveBadge', './orch-live-badge.js');
  var defSty = resolveSibling(null, '__agPeriodic2dStyle', './periodic-2d-style.js') || {};
  var defView = resolveSibling(null, '__agPeriodic2dView', './periodic-2d-view.js') || {};
  var defSync = (defView && defView.__sync) || resolveSibling(null, '__agPeriodic2dSync', './periodic-2d-sync.js') || {};

  function mountPeriodicPicker(options) {
    var opts = options && typeof options === 'object' ? options : {};
    var rt = opts.root || (typeof window !== 'undefined' ? window : globalThis);
    var doc = opts.doc || (rt && rt.document) || (typeof document !== 'undefined' ? document : null);
    var cat = resolveSibling(rt, '__agPeriodicModelCatalog', './model-catalog.js') || defCat;
    var br = resolveSibling(rt, '__agPeriodicHostBridge', './host-bridge.js') || defBr;
    var olb = resolveSibling(rt, '__agPeriodicOrchLiveBadge', './orch-live-badge.js') || defOrch;
    var sty = resolveSibling(rt, '__agPeriodic2dStyle', './periodic-2d-style.js') || defSty;
    var vw = resolveSibling(rt, '__agPeriodic2dView', './periodic-2d-view.js') || defView;
    var sy = (vw && vw.__sync) || resolveSibling(rt, '__agPeriodic2dSync', './periodic-2d-sync.js') || defSync;
    var isFn = sy.isFn || function (v) { return typeof v === 'function'; };

    var SLOT_BY_Z = cat.SLOT_BY_Z || new Map(), EXCL_RE = cat.EXCLUDED_FAMILY_RE || br.EXCLUDED_FAMILY_RE;
    var setT = rt && isFn(rt.setTimeout) ? rt.setTimeout.bind(rt) : setTimeout;
    var clrT = rt && isFn(rt.clearTimeout) ? rt.clearTimeout.bind(rt) : clearTimeout;
    var setI = rt && isFn(rt.setInterval) ? rt.setInterval.bind(rt) : typeof setInterval === 'function' ? setInterval : null;
    var clrI = rt && isFn(rt.clearInterval) ? rt.clearInterval.bind(rt) : typeof clearInterval === 'function' ? clearInterval : null;
    var reqRaf = rt && isFn(rt.requestAnimationFrame) ? rt.requestAnimationFrame.bind(rt) : null;
    var cRaf = rt && isFn(rt.cancelAnimationFrame) ? rt.cancelAnimationFrame.bind(rt) : null;

    if (rt && rt.__agPrismPeriodicPicker && isFn(rt.__agPrismPeriodicPicker.destroy)) { try { rt.__agPrismPeriodicPicker.destroy(); } catch (e) {} }
    if (opts.mode === 'off') {
      if (sty.cleanupUiResiduals) sty.cleanupUiResiduals(doc);
      if (br.setHoldTooltipSuppression) br.setHoldTooltipSuppression(doc, false);
      if (br.setOpenTooltipSuppression) br.setOpenTooltipSuppression(doc, false);
      var offApi = {
        __prismPickerMode: 'standard',
        destroy: function () { if (sty.cleanupUiResiduals) sty.cleanupUiResiduals(doc); },
        getStatus: function () { return { status: 'off', mode: 'off', pickerVariant: 'standard', rendererMode: '2d-dom', open: false, orchLatched: false, motionTier: 'off' }; },
        setMode: function (m) { return m === 'on' ? mountPeriodicPicker({ root: rt, doc: doc, mode: 'on' }) : offApi; },
        open: function () { return false; }, close: function () {}, isOpen: function () { return false; }, syncBadges: function () {}, onHostTriggerChanged: function () {},
      };
      return offApi;
    }

    var curMode = 'on', dead = false, view = null, closingView = null, closeTm = 0, anchorBtn = null, hostCtx = null;
    var fullEls = [], fullByZ = new Map(), fullAux = [], effAux = [];
    var availEls = [], availByZ = new Map(), orchReg = null, orchOn = false;
    var selZ = null, selAux = null, hovZ = null, hovAux = null;
    var effByZ = new Map(), effByAux = new Map(), comZ = null, comAuxBadge = null, telemetry = null;
    var hold = null, ringOn = false, replaying = false, pendLpBtn = null;
    var supMs = 0, supBtn = null, trailMs = 0, trailBtn = null;
    var badgeTm = 0, lockTm = 0, resizeRaf = 0, pendOpenOff = null, pendVerifyTm = 0;
    var themeObs = null, liveModelMgr = null, rmMql = null, rmHandler = null;
    var cachedW = (rt && Number(rt.innerWidth)) || 1024, cachedH = (rt && Number(rt.innerHeight)) || 800;
    var dLs = [], rLs = [];

    function onD(t, fn, cap) { if (doc && doc.addEventListener) { doc.addEventListener(t, fn, Boolean(cap)); dLs.push([t, fn, Boolean(cap)]); } }
    function onR(t, fn, cap) { if (rt && rt.addEventListener) { rt.addEventListener(t, fn, Boolean(cap)); rLs.push([t, fn, Boolean(cap)]); } }
    function unbind() {
      for (var i = 0; i < dLs.length; i += 1) if (doc && doc.removeEventListener) doc.removeEventListener(dLs[i][0], dLs[i][1], dLs[i][2]);
      for (var j = 0; j < rLs.length; j += 1) if (rt && rt.removeEventListener) rt.removeEventListener(rLs[j][0], rLs[j][1], rLs[j][2]);
      dLs.length = 0; rLs.length = 0;
    }
    function isLock(b) { return isFn(br.isModelTriggerLocked) && Boolean(br.isModelTriggerLocked(b, doc)); }
    function syncHost() { try { if (rt && rt.__agPrism && isFn(rt.__agPrism.sync)) rt.__agPrism.sync(); } catch (e) {} }
    function syncRim() { try { if (rt && isFn(rt.__agPrismRimSync)) rt.__agPrismRimSync(); } catch (e) {} syncHost(); }
    function curMotionTier() { return isFn(sty.resolveEffectiveMotion) ? sty.resolveEffectiveMotion(doc, rt) : 'standard'; }
    function closeDelayMs(tier) { return tier === 'subtle' ? 120 : tier === 'ultra' ? 210 : 175; }
    function cancelResizeRaf() { if (resizeRaf && cRaf) cRaf(resizeRaf); resizeRaf = 0; }
    function flushClosing() {
      if (closeTm) { clrT(closeTm); closeTm = 0; }
      if (closingView) { closingView.destroy(); closingView = null; }
    }
    function readDims(hostNode) {
      var rw = (rt && Number(rt.innerWidth)) || 1024;
      var pw = (hostNode && Number(hostNode.clientWidth)) || rw;
      cachedW = Math.min(rw, pw > 0 ? pw : rw);
      cachedH = (rt && Number(rt.innerHeight)) || 800;
    }

    var badgeEnv = {
      rt: rt, doc: doc, cat: cat, br: br, vw: vw, sty: sty, olb: olb,
      slotByZ: SLOT_BY_Z, exclRe: EXCL_RE,
      getComZ: function () { return comZ; },
      getComAux: function () { return comAuxBadge; },
      clearComAux: function () { comAuxBadge = null; },
      isOpen: function () { return Boolean(view && !dead); },
    };

    function inferOrchBadge(ctx, rawLbl) { return sy.inferOrchBadge(ctx, rawLbl, cat, br, SLOT_BY_Z, comZ); }

    function recomputeAvail() {
      var reg = orchReg || sy.buildOrchestratorRegistry(hostCtx, cat);
      if (!orchOn) {
        availEls = fullEls.slice(); availByZ = new Map(fullByZ);
        effAux = fullAux.map(function (s) { return Object.assign({}, s, { available: Boolean(s.available), orchLocked: false, levels: (s.levels || []).slice() }); });
        return;
      }
      availEls = []; availByZ = new Map();
      for (var i = 0; i < fullEls.length; i += 1) {
        var e = fullEls[i];
        if (!reg.allowedZSet.has(e.slotZ)) continue;
        var cl = Object.assign({}, e, { levels: sy.mergeOrderedLevels(e.levels, reg.plannerByZ.get(e.slotZ), cat) });
        availEls.push(cl); availByZ.set(e.slotZ, cl);
      }
      effAux = fullAux.map(function (s) {
        if (s.id === 'orchestrator') return Object.assign({}, s, { available: Boolean(s.available), orchLocked: false, levels: [] });
        var ok = Boolean(s.available && reg.allowedAuxIdSet.has(s.id));
        return Object.assign({}, s, { available: ok, orchLocked: Boolean(s.available && !ok), levels: ok ? sy.mergeOrderedLevels(s.levels, reg.plannerByAuxId.get(s.id), cat) : (s.levels || []).slice() });
      });
    }

    function ensureOrchSel() {
      if (selZ !== null && availByZ.has(selZ)) return;
      if (selAux !== null && effAux[selAux] && effAux[selAux].id !== 'orchestrator' && effAux[selAux].available) return;
      selAux = null;
      if (availByZ.has(6)) { selZ = 6; return; }
      if (availEls.length) { selZ = availEls[0].slotZ; return; }
      selZ = null;
      for (var i = 0; i < effAux.length; i += 1) if (effAux[i] && effAux[i].id !== 'orchestrator' && effAux[i].available) { selAux = i; return; }
    }

    function scheduleBadgeSync(delayMs, refreshOpen) {
      if (dead || curMode === 'off') return;
      if (refreshOpen) {
        if (badgeTm) clrT(badgeTm);
        badgeTm = setT(function () {
          badgeTm = 0;
          if (!dead && curMode === 'on') { syncBadges(); if (view) { hydrate(anchorBtn); syncView(); } }
        }, Math.max(16, Number(delayMs) || 40));
        return;
      }
      if (badgeTm) return;
      badgeTm = setT(function () {
        badgeTm = 0;
        if (!dead && curMode === 'on') syncBadges();
      }, Math.max(16, Number(delayMs) || 40));
    }

    function syncBadges() {
      if (dead || curMode === 'off' || !doc) return;
      sty.ensureStyles(doc);
      var prof = sty.resolvePrismThemeProfile(doc, rt), btns = br.collectVisibleModelTriggerButtons(doc);
      if (anchorBtn && sy.isConn(doc, anchorBtn) && btns.indexOf(anchorBtn) === -1 && (!isFn(br.isInsideExcludedZone) || !br.isInsideExcludedZone(anchorBtn))) {
        btns.push(anchorBtn);
      }
      for (var i = 0; i < btns.length; i += 1) sy.syncMiniKeycapOnButton(btns[i], prof, badgeEnv);
      if (!liveModelMgr && olb && isFn(olb.createLiveModelObserverManager)) {
        liveModelMgr = olb.createLiveModelObserverManager({
          doc: doc, root: rt, hostBridge: br, isNodeConnectedToDoc: sy.isConn,
          setTimer: setT, clearTimer: clrT,
          isActive: function () { return !dead && curMode === 'on'; },
          scheduleBadgeSync: scheduleBadgeSync,
        });
      }
      if (liveModelMgr) liveModelMgr.ensure(btns);
    }

    function hydrate(btn) {
      hostCtx = br.readHostModelContext(btn, rt, doc);
      var mOpts = hostCtx && Array.isArray(hostCtx.modelOptions) ? hostCtx.modelOptions : [];
      var eIdx = hostCtx ? hostCtx.effortIndex : null;
      var hasOpts = mOpts.length > 0 || (eIdx instanceof Map && eIdx.size > 0);
      var lang = vw.resolveLocale(doc, rt);
      var mEl = hasOpts ? cat.matchGoogleElementModels(mOpts, eIdx) : [];
      fullEls = mEl.slice(); fullByZ = mEl.byZ || new Map();
      var mAux = hasOpts ? cat.matchHostAuxModels(mOpts, eIdx, hostCtx && hostCtx.orchestratorPlanners, { zh: lang === 'zh-CN' || lang === 'zh-TW' }) : [];
      fullAux = (Array.isArray(mAux.allAuxModels) ? mAux.allAuxModels : []).filter(function (s) { return s && s.available && s.id && String(s.id).indexOf('blind-') !== 0; });
      orchReg = sy.buildOrchestratorRegistry(hostCtx, cat);

      var hasOrch = fullAux.some(function (s) { return s.id === 'orchestrator' && s.available; });
      var selOpt = hostCtx && hostCtx.selectedModel, cln = btn ? br.readCleanButtonLabel(btn, false) : '';
      var probe = selOpt || (cln ? { label: cln } : null);
      orchOn = Boolean(hasOrch && probe && /orchestrator|编排|调度器/i.test(String(probe.label || '') + ' ' + String(probe.modelId || '')));
      recomputeAvail();

      selZ = null; selAux = null;
      var matchTarget = function (obj) {
        var p = cat.parseElementModelLabel(obj);
        if (p && availByZ.has(p.slotZ)) { selZ = p.slotZ; if (p.effort) effByZ.set(p.slotZ, p.effort); return; }
        var c = cat.classifyNonElementOption(obj, '');
        for (var i = 0; i < effAux.length; i += 1) {
          if (effAux[i].id !== 'orchestrator' && effAux[i].available && effAux[i].id === c.groupKey) {
            selAux = i; if (c.variantEffort) effByAux.set(i, c.variantEffort); return;
          }
        }
      };
      if (orchOn) { var pm = hostCtx && hostCtx.orchestratorPick && hostCtx.orchestratorPick.model; if (pm) matchTarget(pm); ensureOrchSel(); }
      else if (probe) matchTarget(probe);
      if (selZ === null && selAux === null) {
        if (availByZ.has(6)) selZ = 6;
        else if (availEls.length) selZ = availEls[0].slotZ;
        else { for (var k = 0; k < effAux.length; k += 1) if (effAux[k].id !== 'orchestrator' && effAux[k].available) { selAux = k; break; } }
      }
      telemetry = isFn(br.readHostContextTelemetry) ? br.readHostContextTelemetry(doc, rt, { anchorBtn: btn }) : null;
    }

    function commit() {
      var r = br.syncHostWithActiveState({
        doc: doc, root: rt, activeHostCtx: hostCtx, orchLatched: orchOn, selectedZ: selZ, selectedAuxIndex: selAux,
        availableByZ: availByZ, auxSlots: effAux, fullAuxSlots: fullAux, activeEffortByZ: effByZ, activeEffortByAux: effByAux,
        orchRegistry: orchReg, slotByZ: SLOT_BY_Z, activeCommittedElementZ: comZ, activeCommittedAuxBadge: comAuxBadge,
        inferOrchCompactBadgeFromHost: inferOrchBadge, anchorBtn: anchorBtn, onAfterCommit: syncBadges,
      });
      if (r) { comZ = r.activeCommittedElementZ; comAuxBadge = r.activeCommittedAuxBadge; }
      syncBadges(); syncHost();
    }

    function syncView() {
      if (!view || dead) return;
      view.sync({
        lang: vw.resolveLocale(doc, rt), profile: sty.resolvePrismThemeProfile(doc, rt), motionTier: curMotionTier(),
        availableByZ: availByZ, fullAvailableByZ: fullByZ, effectiveAuxAll: effAux,
        orchLatched: orchOn, selectedZ: selZ, selectedAuxIndex: selAux, hoveredZ: hovZ, hoveredAuxIndex: hovAux,
        telemetry: telemetry, compactTier: cachedW < XS_W ? 'xs' : cachedW < NARROW_W ? 'narrow' : 'wide', shortViewport: cachedH < SHORT_VP_H,
        getEffortForZ: function (z, e) { var lv = br.resolveLevelForElement(e, '', effByZ.get(z) || '', br.getRememberedEffort(rt, doc, e.baseName || e.name, orchOn)); return lv ? lv.effort : ''; },
        getEffortForAux: function (idx, s) { var lv = br.resolveLevelForAuxSlot(s, '', effByAux.get(idx) || '', br.getRememberedEffort(rt, doc, s.title || s.shortLabel, orchOn)); return lv ? lv.effort : ''; },
        resolveAuxCode: br.resolveAuxTwoLetterBadgeCode,
        formatOrchElBadge: function (z) { return br.formatOrchElementCompactBadge(z, SLOT_BY_Z.get(z)); },
        formatOrchAuxBadge: br.formatOrchAuxCompactBadge,
      });
    }

    function onElClick(z) {
      if (dead || !view || isLock(anchorBtn)) { if (isLock(anchorBtn)) close(); return; }
      if (!availByZ.has(z)) return;
      if (selZ === z && selAux === null) { close(); return; }
      selZ = z; selAux = null; hovZ = null; hovAux = null;
      commit(); syncView();
      if (view && view.triggerSelectFx) view.triggerSelectFx('cell', z);
    }

    function onAuxClick(idx) {
      if (dead || !view || isLock(anchorBtn)) { if (isLock(anchorBtn)) close(); return; }
      var s = effAux[idx];
      if (!s) return;
      if (s.id === 'orchestrator') {
        if (!s.available) return;
        orchOn = !orchOn; recomputeAvail();
        if (orchOn) ensureOrchSel();
        commit(); syncView();
        if (view && view.triggerSelectFx) view.triggerSelectFx('aux', idx);
        return;
      }
      if (!s.available || s.orchLocked) return;
      if (selAux === idx && selZ === null) { close(); return; }
      selAux = idx; selZ = null; hovZ = null; hovAux = null;
      commit(); syncView();
      if (view && view.triggerSelectFx) view.triggerSelectFx('aux', idx);
    }

    function onEffClick(code) {
      if (dead || !view || isLock(anchorBtn)) return;
      var norm = br.normalizeEffortToken(code);
      if (!norm) return;
      var tZ = hovZ !== null && availByZ.has(hovZ) ? hovZ : selZ;
      var tA = hovAux !== null && effAux[hovAux] && effAux[hovAux].available && effAux[hovAux].id !== 'orchestrator' ? hovAux : selAux;
      if (tZ !== null && availByZ.has(tZ) && hovAux === null) {
        selZ = tZ; selAux = null; effByZ.set(tZ, norm);
        var e = availByZ.get(tZ); br.writeSharedEffortMemory(rt, doc, e.baseName || e.name, norm, orchOn);
        commit(); syncView();
      } else if (tA !== null && effAux[tA] && effAux[tA].available && effAux[tA].id !== 'orchestrator') {
        selAux = tA; selZ = null; effByAux.set(tA, norm);
        var s = effAux[tA]; br.writeSharedEffortMemory(rt, doc, s.title || s.shortLabel, norm, orchOn);
        commit(); syncView();
      }
    }

    function stopLock() { if (lockTm && clrI) { clrI(lockTm); lockTm = 0; } }

    function open(btn) {
      if (dead || curMode === 'off' || !doc) return false;
      var trig = btn || br.findFallbackModelTrigger(doc);
      if (isLock(trig)) return false;
      anchorBtn = trig || null; sty.ensureStyles(doc); hydrate(anchorBtn); hovZ = null; hovAux = null;
      var reviving = Boolean(!view && closingView && sy.isConn(doc, closingView.rootEl));
      if (reviving) {
        if (closeTm) { clrT(closeTm); closeTm = 0; }
        view = closingView; closingView = null;
      } else {
        flushClosing();
        if (!view) {
          view = vw.createPeriodic2dView({
            doc: doc, root: rt, catalog: cat, styleApi: sty,
            callbacks: {
              onElementHover: function (z) { if (hovZ !== z || hovAux !== null) { hovZ = z; hovAux = null; syncView(); } },
              onAuxHover: function (i) { if (hovAux !== i || hovZ !== null) { hovAux = i; hovZ = null; syncView(); } },
              onHoverClear: function () { if (hovZ !== null || hovAux !== null) { hovZ = null; hovAux = null; syncView(); } },
              onElementClick: onElClick, onAuxClick: onAuxClick, onEffortClick: onEffClick, onClose: close,
            },
          });
        }
      }
      var m = sy.resolveHost(doc, br, anchorBtn);
      if (!m.host) return false;
      /* Read geometry first, then batch all DOM mutations offline before a single appendChild (0 getComputedStyle reflow) */
      readDims(m.host);
      var freshMount = view.rootEl.parentNode !== m.host;
      view.rootEl.setAttribute('data-in-flow', m.inFlow ? '1' : '0');
      view.rootEl.removeAttribute('data-closing');
      if (view.setPrismReflect) view.setPrismReflect(true);
      syncView();
      view.rootEl.setAttribute('data-open', '1');
      if (freshMount) m.host.appendChild(view.rootEl);
      if (!reviving && view.triggerEnterFx) view.triggerEnterFx();
      if (br.setOpenTooltipSuppression) br.setOpenTooltipSuppression(doc, true);
      if (br.dismissNativeHostMenu) br.dismissNativeHostMenu(hostCtx, doc);
      stopLock();
      if (setI) lockTm = setI(function () { if (dead || !view) stopLock(); else if (isLock(anchorBtn)) close(true); }, LOCK_GUARD_MS);
      syncRim(); return true;
    }

    function close(immediate) {
      stopLock(); cancelResizeRaf(); hovZ = null; hovAux = null;
      if (view) {
        var mTier = curMotionTier();
        if (view.setPrismReflect) view.setPrismReflect(false);
        if (immediate || dead || mTier === 'off') { flushClosing(); view.destroy(); view = null; }
        else {
          flushClosing(); closingView = view; view = null;
          if (closingView.stopFx) closingView.stopFx();
          closingView.rootEl.setAttribute('data-closing', '1'); closingView.rootEl.setAttribute('data-open', '0');
          closeTm = setT(flushClosing, closeDelayMs(mTier));
        }
      } else if (immediate) flushClosing();
      if (br.setOpenTooltipSuppression) br.setOpenTooltipSuppression(doc, false);
      if (br.suppressNativeTooltip) br.suppressNativeTooltip(doc, anchorBtn, false);
      syncRim();
    }

    function cancelHold(willOpen) {
      var p = hold, chk = ringOn || Boolean(p && p.ring);
      if (p) {
        if (p.rTm) clrT(p.rTm); if (p.oTm) clrT(p.oTm);
        if (p.ring && p.ring.raf && cRaf) cRaf(p.ring.raf);
        if (p.ring && p.ring.el) sty.safeRemove(p.ring.el);
        hold = null;
      }
      ringOn = false;
      if (chk && doc && doc.querySelectorAll) {
        var rs = doc.querySelectorAll('.ag-pp-hold-ring');
        for (var i = 0; i < rs.length; i += 1) sty.safeRemove(rs[i]);
      }
      if (p) {
        if (br.setHoldTooltipSuppression) br.setHoldTooltipSuppression(doc, false);
        if (!willOpen && !view && br.suppressNativeTooltip) br.suppressNativeTooltip(doc, p.btn, false);
      }
    }

    function armSup(b) { supMs = Date.now() + SUP_CLICK_MS; supBtn = b || null; }
    function armTrail(b) { trailBtn = b || null; trailMs = Date.now() + SUP_TRAIL_MS; }

    function replayNativeClick(btn, meta) {
      if (!btn || !isFn(btn.dispatchEvent) || dead || isLock(btn)) return false;
      var m = meta || {}, cx = Number(m.clientX) || 0, cy = Number(m.clientY) || 0;
      var pid = m.pointerId !== undefined ? m.pointerId : 1;
      var pt = typeof m.pointerType === 'string' && m.pointerType ? m.pointerType : 'mouse';
      supMs = 0; supBtn = null; trailMs = 0; trailBtn = null;

      var ok = false; replaying = true;
      try {
        var b = { bubbles: true, cancelable: true, composed: true, button: 0, clientX: cx, clientY: cy };
        var pB = Object.assign({ pointerId: pid, pointerType: pt, isPrimary: true }, b);
        var mB = Object.assign({ detail: 1 }, b);
        var seq = [
          ['pointer', 'pointerdown', Object.assign({ buttons: 1 }, pB)],
          ['mouse', 'mousedown', Object.assign({ buttons: 1 }, mB)],
          ['pointer', 'pointerup', Object.assign({ buttons: 0 }, pB)],
          ['mouse', 'mouseup', Object.assign({ buttons: 0 }, mB)],
          ['mouse', 'click', Object.assign({ buttons: 0 }, mB)],
        ];
        for (var i = 0; i < seq.length; i += 1) { try { btn.dispatchEvent(sy.mkSynthEvent(doc, rt, seq[i][0], seq[i][1], seq[i][2])); ok = true; } catch (e) {} }
      } finally { replaying = false; }

      armTrail(btn);
      if (!m.wasNativeMenuOpen && typeof Promise === 'function') {
        Promise.resolve().then(function () {
          if (dead || view || !sy.isConn(doc, btn) || sy.isNativeMenuOpen(doc, btn, null)) return;
          var fb = br.readHostModelContext(btn, rt, doc);
          if (fb && isFn(fb.setIsOpen)) { try { fb.setIsOpen(true); } catch (e) {} }
        });
      }
      return ok;
    }

    function isMod(ev) { return dead || curMode === 'off' || !ev || replaying || ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey; }

    function onDown(ev) {
      if (isMod(ev)) return;
      var tgt = sy.normTarget(ev.target);
      var hb = tgt && isFn(tgt.closest) ? tgt.closest('.ag-pp-mini-keycap') : null;
      if (hb && !br.isInsideExcludedZone(hb)) {
        var bt = hb.closest('button,[role="button"]') || br.matchModelTriggerButton(hb, rt, doc);
        if (isLock(bt)) { if (view) close(); return; }
        cancelHold(false); pendLpBtn = null; armSup(bt || hb); sy.stopEv(ev);
        if (view) close(); else open(bt);
        return;
      }
      if (view && sy.isIn(view.rootEl, tgt)) return;
      var trig = br.matchModelTriggerButton(tgt, rt, doc);
      if (!trig) { if (view) close(); return; }
      if (isLock(trig)) { cancelHold(false); if (view) close(); return; }
      sy.stopEv(ev); cancelHold(false); pendLpBtn = null; trailMs = 0; trailBtn = null;
      if (br.setHoldTooltipSuppression) br.setHoldTooltipSuppression(doc, true);
      if (br.suppressNativeTooltip) br.suppressNativeTooltip(doc, trig, true);
      var sx = Number(ev.clientX) || 0, sy0 = Number(ev.clientY) || 0;
      var st = {
        btn: trig, wasOpen: Boolean(view), wasNativeMenuOpen: sy.isNativeMenuOpen(doc, trig, view ? view.rootEl : null),
        pid: ev.pointerId !== undefined ? ev.pointerId : 1, pt: typeof ev.pointerType === 'string' && ev.pointerType ? ev.pointerType : 'mouse',
        sx: sx, sy: sy0, lx: sx, ly: sy0, drifted: false, longP: false, ring: null, rTm: 0, oTm: 0,
      };
      hold = st;
      st.rTm = setT(function () {
        if (hold !== st || dead || isLock(trig)) { cancelHold(false); return; }
        st.rTm = 0;
        st.ring = sy.spawnHoldRing(doc, rt, sty, trig, reqRaf, HOLD_OPEN_MS, HOLD_RING_MS);
        if (st.ring) ringOn = true;
      }, HOLD_RING_MS);
      st.oTm = setT(function () {
        if (hold !== st || dead || isLock(trig)) { cancelHold(false); return; }
        st.longP = true; pendLpBtn = trig; cancelHold(true); armSup(trig);
        if (st.wasOpen) close(); else open(trig);
      }, HOLD_OPEN_MS);
    }

    function onMouseDown(ev) {
      if (isMod(ev) || (view && sy.isIn(view.rootEl, sy.normTarget(ev.target)))) return;
      var tgt = sy.normTarget(ev.target), nowMs = Date.now();
      if ((hold && sy.isIn(hold.btn, tgt)) || (supMs && nowMs <= supMs && (!supBtn || sy.isIn(supBtn, tgt))) || (trailMs && nowMs <= trailMs && sy.isIn(trailBtn, tgt))) sy.stopEv(ev);
    }

    function onMove(ev) {
      if (!hold || !ev || dead) return;
      var mx = Number(ev.clientX) || 0, my = Number(ev.clientY) || 0;
      hold.lx = mx; hold.ly = my;
      var dx = mx - hold.sx, dy = my - hold.sy;
      if (!hold.drifted && dx * dx + dy * dy >= HOLD_DRIFT_SQ) {
        hold.drifted = true;
        if (hold.rTm) { clrT(hold.rTm); hold.rTm = 0; }
        if (hold.oTm) { clrT(hold.oTm); hold.oTm = 0; }
        if (hold.ring) {
          if (hold.ring.raf && cRaf) cRaf(hold.ring.raf);
          if (hold.ring.el) sty.safeRemove(hold.ring.el);
          hold.ring = null;
        }
        if (br.setHoldTooltipSuppression) br.setHoldTooltipSuppression(doc, false);
        if (br.suppressNativeTooltip) br.suppressNativeTooltip(doc, hold.btn, false);
      }
    }

    function onUp(ev) {
      if (dead || curMode === 'off' || !ev || replaying) return;
      if (pendLpBtn) {
        var lp = pendLpBtn; pendLpBtn = null; armSup(lp);
        if (!view || !sy.isIn(view.rootEl, sy.normTarget(ev.target))) sy.stopEv(ev);
        return;
      }
      if (!hold) return;
      var st = hold, btn = st.btn;
      if (isLock(btn)) { cancelHold(false); armTrail(btn); if (view) close(); return; }
      var ux = ev.clientX !== undefined ? Number(ev.clientX) || st.sx : st.lx;
      var uy = ev.clientY !== undefined ? Number(ev.clientY) || st.sy : st.ly;
      var dx = ux - st.sx, dy = uy - st.sy, drifted = st.drifted || dx * dx + dy * dy >= HOLD_DRIFT_SQ;
      sy.stopEv(ev); cancelHold(false);
      var inBtn = sy.isIn(btn, sy.normTarget(ev.target));
      if ((!drifted || inBtn) && !st.longP && sy.isConn(doc, btn)) {
        if (view) close(true);
        replayNativeClick(btn, { clientX: ux, clientY: uy, pointerId: ev.pointerId !== undefined ? ev.pointerId : st.pid, pointerType: typeof ev.pointerType === 'string' && ev.pointerType ? ev.pointerType : st.pt, wasNativeMenuOpen: st.wasNativeMenuOpen });
      } else armTrail(btn);
    }

    function onCancel() { pendLpBtn = null; if (hold) { var b = hold.btn; cancelHold(false); armTrail(b); } }

    function onSupClick(ev) {
      if (replaying) return;
      var tgt = sy.normTarget(ev && ev.target);
      if (trailMs) {
        if (Date.now() > trailMs) { trailMs = 0; trailBtn = null; }
        else if (ev && sy.isIn(trailBtn, tgt)) { sy.stopEv(ev); if (ev.type === 'click') { trailMs = 0; trailBtn = null; } return; }
      }
      if (!supMs) { if (ev && ev.type === 'click' && !view) scheduleBadgeSync(60); return; }
      if (Date.now() > supMs) { supMs = 0; supBtn = null; return; }
      if (ev && view && sy.isIn(view.rootEl, tgt)) return;
      sy.stopEv(ev);
      if (ev && ev.type === 'click') { supMs = 0; supBtn = null; }
    }

    function onKey(ev) {
      if (hold) cancelHold(false);
      if (!view || !ev) return;
      if (ev.key === 'Escape') { sy.stopEv(ev); close(); return; }
      if (sy.isEditable(ev, doc, view.rootEl)) return;
    }

    function onResize() {
      if (hold) cancelHold(false);
      if (!view || dead) return;
      if (!reqRaf) { readDims(view.rootEl.parentElement); syncView(); if (view.refreshCursor) view.refreshCursor(true); return; }
      if (resizeRaf) return;
      resizeRaf = reqRaf(function () {
        resizeRaf = 0;
        if (dead || !view) return;
        readDims(view.rootEl.parentElement);
        syncView();
        if (view && view.refreshCursor) view.refreshCursor(true);
      });
    }

    function onEnvChange() {
      if (dead || curMode === 'off') return;
      sty.invalidateComputedThemeCache(doc);
      syncBadges();
      if (view) { readDims(view.rootEl.parentElement); syncView(); }
    }

    function watchTheme() {
      var Obs = (rt && rt.MutationObserver) || (typeof MutationObserver === 'function' ? MutationObserver : null);
      if (Obs && doc && doc.documentElement) {
        if (themeObs) try { themeObs.disconnect(); } catch (e) {}
        themeObs = new Obs(onEnvChange);
        try { themeObs.observe(doc.documentElement, { attributes: true, attributeFilter: THEME_ATTRS }); } catch (e) {}
      }
      if (rt && isFn(rt.matchMedia)) {
        try {
          var mql = rt.matchMedia('(prefers-reduced-motion: reduce)');
          if (mql && isFn(mql.addEventListener)) { rmMql = mql; rmHandler = onEnvChange; mql.addEventListener('change', rmHandler); }
        } catch (e2) {}
      }
    }

    function consumePending() {
      var po = rt && rt.__agPeriodicPendingOpen;
      if (!po || typeof po !== 'object') return;
      try { delete rt.__agPeriodicPendingOpen; } catch (e) { rt.__agPeriodicPendingOpen = null; }
      var dAt = Number(po.pointerDownAt) || 0, age = Date.now() - dAt;
      if (!po.autoOpen || po.releasedEarly || !Number.isFinite(age) || age < 0 || age >= 2500) return;
      if (po.releasedAt) { if (Number(po.releasedAt) - dAt >= 260) try { open(po.trigger || null); } catch (e) {} return; }
      if (!po.trigger || age >= 260 || !doc || !doc.addEventListener) { try { open(po.trigger || null); } catch (e) {} return; }
      var trig = po.trigger, wasOpenAtMount = sy.isNativeMenuOpen(doc, trig, null), done = false, tm = 0;
      var off = function () {
        if (done) return; done = true; if (tm) { clrT(tm); tm = 0; }
        try { doc.removeEventListener('pointerup', onPendUp, true); doc.removeEventListener('pointercancel', off, true); } catch (e) {}
        pendOpenOff = null;
      };
      var onPendUp = function (ev) {
        off();
        if (dead || view || wasOpenAtMount || !sy.isConn(doc, trig) || isLock(trig)) return;
        var cx = ev && ev.clientX !== undefined ? Number(ev.clientX) || 0 : 0, cy = ev && ev.clientY !== undefined ? Number(ev.clientY) || 0 : 0;
        var pid = ev && ev.pointerId !== undefined ? ev.pointerId : 1, pt = ev && typeof ev.pointerType === 'string' && ev.pointerType ? ev.pointerType : 'mouse';
        if (pendVerifyTm) clrT(pendVerifyTm);
        pendVerifyTm = setT(function () {
          pendVerifyTm = 0;
          if (dead || view || !sy.isConn(doc, trig) || isLock(trig) || sy.isNativeMenuOpen(doc, trig, null)) return;
          replayNativeClick(trig, { clientX: cx, clientY: cy, pointerId: pid, pointerType: pt, wasNativeMenuOpen: false });
        }, 85);
      };
      pendOpenOff = off; doc.addEventListener('pointerup', onPendUp, true); doc.addEventListener('pointercancel', off, true);
      tm = setT(function () { if (!done) { off(); if (!dead && curMode === 'on') try { open(trig || null); } catch (e) {} } }, Math.max(16, 260 - age));
    }

    function activate() {
      if (!doc || !doc.documentElement) return;
      doc.documentElement.setAttribute(sty.ROOT_MARKER_ATTR, '1'); sty.ensureStyles(doc);
      onD('pointerdown', onDown, true); onD('mousedown', onMouseDown, true);
      onD('pointermove', onMove, true); onD('pointerup', onUp, true);
      onD('pointercancel', onCancel, true); onD('contextmenu', onCancel, true);
      onD('mouseup', onSupClick, true); onD('click', onSupClick, true);
      onD('keydown', onKey, true); onR('resize', onResize, false);
      watchTheme(); syncBadges();
    }

    function deactivate() {
      if (pendOpenOff) pendOpenOff();
      if (pendVerifyTm) { clrT(pendVerifyTm); pendVerifyTm = 0; }
      cancelHold(false); cancelResizeRaf(); pendLpBtn = null; replaying = false;
      if (badgeTm) { clrT(badgeTm); badgeTm = 0; }
      if (liveModelMgr) liveModelMgr.disconnect();
      if (themeObs) { try { themeObs.disconnect(); } catch (e) {} themeObs = null; }
      if (rmMql && rmHandler && isFn(rmMql.removeEventListener)) { try { rmMql.removeEventListener('change', rmHandler); } catch (e2) {} }
      rmMql = null; rmHandler = null; supMs = 0; supBtn = null; trailMs = 0; trailBtn = null;
      close(true); unbind(); sty.invalidateComputedThemeCache(doc);
      if (sty.cleanupUiResiduals) sty.cleanupUiResiduals(doc);
    }

    var api = {
      __prismPickerMode: 'standard',
      destroy: function () {
        if (dead) return;
        dead = true; curMode = 'off'; deactivate();
        if (rt && rt.__agPrismPeriodicPicker === api) { try { delete rt.__agPrismPeriodicPicker; } catch (e) { rt.__agPrismPeriodicPicker = undefined; } }
      },
      getStatus: function () {
        return { status: dead ? 'destroyed' : curMode === 'on' ? 'active' : 'off', mode: curMode, pickerVariant: 'standard', rendererMode: '2d-dom', motionTier: curMotionTier(), open: Boolean(view && !dead), orchLatched: Boolean(orchOn), selectedZ: selZ, selectedAuxIndex: selAux, availableCount: availEls.length };
      },
      setMode: function (m) {
        if (dead) return api;
        var n = m === 'off' ? 'off' : 'on';
        if (n !== curMode) { curMode = n; if (n === 'off') deactivate(); else activate(); }
        return api;
      },
      open: open, close: close, isOpen: function () { return Boolean(view && !dead); }, syncBadges: syncBadges,
      onHostTriggerChanged: function () { scheduleBadgeSync(40, true); },
    };

    activate();
    if (rt && typeof rt === 'object') { rt.__agPrismPeriodicPicker = api; rt.__agPeriodicFullLoaded = true; consumePending(); }
    return api;
  }

  return Object.assign({ mountPeriodicPicker: mountPeriodicPicker, createPeriodicModelPickerController: mountPeriodicPicker }, defCat, defBr, defSty, defView);
});

/**
 * patches/prism-picker/adapter.js - fork-side adapter for the vendored
 * Obsidian Prism 2D model picker (slice B).
 *
 * Upstream: RMvdesi/obsidian-prism @ bf64fdc (v1.0.9-beta.2), GPL-3.0-only.
 * Vendored files in this bundle (verbatim, only a fork header added):
 * model-catalog.js, host-bridge.js, orch-live-badge.js,
 * periodic-2d-style.js, periodic-2d-view.js, periodic-2d-sync.js,
 * periodic-2d-picker.js. The stub periodic-picker-stub.js is NOT
 * vendored: its two-phase load exists to lazy-load the 312 KB 3D picker
 * via a __agPrismSetting("request-periodic-picker") channel the fork
 * does not have; the full 2D set ships in this bundle and the
 * controller's own syncBadges() provides the trigger keycap glyphs.
 * The 3D files (periodic-picker.js 312 KB, keyboard-3d-gl.js 571 KB)
 * are NOT vendored — 2D only, by design.
 *
 * HOST-BRIDGE REBIND (the Android blocker, resolved on evidence):
 * host-bridge.js is vendored VERBATIM — no fork edits — because its
 * fiber-first reader matches prop names that literally exist in this
 * fork's own web/main.js bundle (the fork ships the same Antigravity
 * web app; JSX prop names survive minification):
 *   setModelConfigByLabelForConversation 3x, setCurrentModelConfigByLabel 2x,
 *   visibleModelConfigs 8x, getModelConfigForConversation 3x, effortIndex 3x,
 *   modelOptions 4x, selectedModel 16x, currentModelConfig 27x,
 *   setIsOpen 29x, setSelectedModel 15x.
 * Its reader walks the trigger's React fiber for exactly those shapes
 * (props.value with effortIndex Map + modelOptions array; props with
 * setIsOpen + setSelectedModel + modelOptions; props.value with
 * setModelConfigByLabelForConversation), and commitModelOption() then
 * calls setModelConfigByLabelForConversation(label, conversationId,
 * true) and ALSO clicks the native menu item. The names that do NOT
 * exist in main.js are the bridge-internal ones (onSelectModel 0x —
 * the fiber reader never sets ctx.onSelectModel, so that branch is
 * dead upstream too; unwrappedSetSelectedModel 0x — that is the ctx
 * field name for props.setSelectedModel, which DOES exist 15x;
 * orchestratorPlanners 0x — the orchestrator-planner path is dead in
 * this bundle). The guaranteed commit path is the DOM fallback:
 * triggerDomMenuItemIfPresent() clicks the
 * [data-testid="model-selector-panel"] item whose text equals the
 * label — the fork's own model menu commits on exactly that click
 * (touch_model_menu never changes commit semantics; it only opens the
 * effort submenu). probe().hostContext reports which path the bridge
 * actually resolves to on this page ('fiber' | 'dom' | 'mock' |
 * 'none' | 'no-bridge'): static grep cannot prove the fiber walk
 * reaches those props at runtime, so the tablet test must confirm it
 * (see the PR body). No fiber function is ever called blindly: the
 * bridge checks typeof === 'function' before every call.
 *
 * TOUCH_MODEL_MENU COLLISION (HIGH, from mapping — resolved by
 * suspension, not co-install): the fork's touch_model_menu arms a
 * MutationObserver on #root when the user touches the model trigger
 * or panel, scans for [data-testid="model-selector-effort-group"],
 * and registers capture-phase pointerdown/mousedown/click handlers
 * on the effort row (400 ms reopen guard + 70/260 ms retries). The
 * Prism picker owns the same trigger (hold 420 ms opens the 2D grid,
 * 650 ms click-suppression window) and dismisses the native menu on
 * open. Co-installing both live would double-handle trigger taps.
 * Coordination: while the Prism picker is mounted, the adapter calls
 * window.__agTouchModelMenu.suspend() (added in this slice — a flag
 * checked in onInteract/scan/armPanelObserver; see
 * touch_model_menu/public-api.js). Suspended, touch_model_menu arms
 * nothing and registers no rows; the picker's own effort UI
 * (per-cell effort buttons) replaces the native effort submenu, so
 * nothing is lost. On picker destroy, resume() re-arms it (and
 * re-scans if the panel is open). When the picker is OFF (the
 * default), suspend() is never called and touch_model_menu behaves
 * exactly as stock — proven by the test suite.
 *
 * GATING (default OFF — the design-doc exception for slice B):
 * the picker mounts only when enabled by one of, in precedence order:
 *   - window.__AG_PRISM_PICKER__ === true, or
 *   - localStorage 'ag_prism_picker' === 'true' | '1', or
 *   - the shared Prism config picker === 'on'
 *     (__agPrism.getConfig().picker, slice A foundation).
 * localStorage 'false' | '0' explicitly disables even if the config
 * says 'on'. The slice-A kill-switch also kills this slice:
 * window.__AG_PRISM__ === false or localStorage 'ag_prism_enabled'
 * === 'false' | '0' means the picker never mounts. setEnabled()
 * writes the localStorage flag and mirrors into __agPrism.setConfig()
 * when slice A is present, so the two stay in sync. When disabled,
 * this bundle injects NOTHING: no style element, no grid root, no
 * keycap glyphs, no document listeners, no __agPrismPeriodicPicker.
 * Re-enable by clearing the off-ramp and reloading, or live via
 * __agPrismPicker.setEnabled(true) / __agPrism.setConfig({picker:'on'}).
 *
 * Wiring into slice A: the picker reads the data-ag-cs-* attributes
 * and __agPrism.getState().cfg that PR #19's loader/public-api
 * provide (its style module resolves the theme profile from those
 * attributes; the controller calls __agPrism.sync() on close). This
 * bundle reuses them and duplicates nothing; if slice A was killed,
 * the picker still mounts on its own flag but with default theming.
 */
'use strict';

if (window.__agPrismPicker && window.__agPrismPicker.__installed) {
  return;
}

var PRISM_PICKER_VERSION = '1.0.9-beta.2+fork-b1';
var PRISM_PICKER_KEY = 'ag_prism_picker';

/* Slice-A kill-switch, mirrored: if the theme core is killed, the
 * picker (a Prism slice) is killed too. */
var PRISM_PICKER_KILLED = false;
try {
  if (window.__AG_PRISM__ === false) PRISM_PICKER_KILLED = true;
} catch (e) { /* ignore */ }
try {
  var _pickerEnabledStored = window.localStorage && window.localStorage.getItem('ag_prism_enabled');
  if (_pickerEnabledStored === 'false' || _pickerEnabledStored === '0') PRISM_PICKER_KILLED = true;
} catch (e) { /* ignore */ }

var PICKER_STATE = {
  installed: false,
  api: null,
  suspendedTouchMenu: false,
  /* Re-entrancy guard: destroying the controller closes the grid, and
   * close() calls __agPrism.sync() (slice A), which notifies this
   * adapter to sync — while the enable flag is still on, that sync
   * would instantly re-mount the controller mid-destroy. While
   * destroying is true, syncPrismPicker() is a no-op; a later explicit
   * install()/sync() re-mounts normally. */
  destroying: false
};

function isPrismPickerEnabled() {
  if (PRISM_PICKER_KILLED) return false;
  try {
    if (window.__AG_PRISM_PICKER__ === true) return true;
  } catch (e) { /* ignore */ }
  try {
    if (window.localStorage) {
      var v = window.localStorage.getItem(PRISM_PICKER_KEY);
      if (v === 'true' || v === '1') return true;
      if (v === 'false' || v === '0') return false;
    }
  } catch (e) { /* ignore */ }
  try {
    if (window.__agPrism && typeof window.__agPrism.getConfig === 'function') {
      if (window.__agPrism.getConfig().picker === 'on') return true;
    }
  } catch (e) { /* ignore */ }
  return false;
}

function suspendTouchModelMenu() {
  try {
    var tmm = window.__agTouchModelMenu;
    if (tmm && typeof tmm.suspend === 'function') {
      tmm.suspend();
      PICKER_STATE.suspendedTouchMenu = true;
    }
  } catch (e) { /* ignore: older build without suspend() */ }
}

function resumeTouchModelMenu() {
  if (!PICKER_STATE.suspendedTouchMenu) return;
  PICKER_STATE.suspendedTouchMenu = false;
  try {
    var tmm = window.__agTouchModelMenu;
    if (tmm && typeof tmm.resume === 'function') tmm.resume();
  } catch (e) { /* ignore */ }
}

function mountPrismPicker() {
  if (PICKER_STATE.api) return true;
  var factory = null;
  try {
    factory = window.__agPrismPeriodicPickerFactory || null;
  } catch (e) { /* ignore */ }
  if (!factory || typeof factory.mountPeriodicPicker !== 'function') return false;
  /* Suspend FIRST: touch_model_menu must not arm its observer or
   * register capture handlers on rows while the picker owns the trigger. */
  suspendTouchModelMenu();
  var api = null;
  try {
    api = factory.mountPeriodicPicker({ root: window, doc: window.document, mode: 'on' });
  } catch (e) {
    api = null;
  }
  if (!api || typeof api.getStatus !== 'function') {
    resumeTouchModelMenu();
    return false;
  }
  PICKER_STATE.api = api;
  return true;
}

function destroyPrismPickerController() {
  var api = PICKER_STATE.api;
  PICKER_STATE.api = null;
  if (api) {
    PICKER_STATE.destroying = true;
    try {
      if (typeof api.destroy === 'function') api.destroy();
    } catch (e) { /* ignore */ }
    PICKER_STATE.destroying = false;
  }
  /* Belt-and-braces: upstream destroy() already runs
   * cleanupUiResiduals (style element, grid root, keycaps, marker
   * attrs); run it again in case the controller died mid-mount. */
  try {
    var sty = window.__agPeriodic2dStyle;
    if (sty && typeof sty.cleanupUiResiduals === 'function') {
      sty.cleanupUiResiduals(window.document);
    }
  } catch (e) { /* ignore */ }
  resumeTouchModelMenu();
}

function installPrismPicker() {
  if (PRISM_PICKER_KILLED) return false;
  if (PICKER_STATE.installed) return true;
  PICKER_STATE.installed = true;
  if (isPrismPickerEnabled()) mountPrismPicker();
  return true;
}

function syncPrismPicker() {
  if (PRISM_PICKER_KILLED || !PICKER_STATE.installed) return false;
  /* Re-entrancy guard (see PICKER_STATE.destroying): a close() inside
   * destroy() syncs slice A, which notifies us — never re-mount
   * mid-destroy. */
  if (PICKER_STATE.destroying) return false;
  if (isPrismPickerEnabled()) {
    if (!mountPrismPicker()) return false;
    /* Refresh the trigger keycap glyphs: the controller only syncs
     * them at mount, but triggers mount/unmount with the React app,
     * so a sync after the app renders (or after a theme change, via
     * slice A's syncPrism) must re-decorate them. */
    try {
      var api = PICKER_STATE.api;
      if (api && typeof api.syncBadges === 'function') api.syncBadges();
    } catch (e) { /* ignore */ }
    return true;
  }
  if (PICKER_STATE.api) destroyPrismPickerController();
  return false;
}

function setPrismPickerEnabled(on) {
  var want = on === true || on === 'on' || on === '1' || on === 1;
  try {
    if (window.localStorage) {
      window.localStorage.setItem(PRISM_PICKER_KEY, want ? 'true' : 'false');
    }
  } catch (e) { /* ignore */ }
  /* Mirror into the shared Prism config so __agPrism.getConfig().picker
   * and the flag never disagree (slice A persists ag_prism_config). */
  try {
    if (window.__agPrism && typeof window.__agPrism.setConfig === 'function') {
      window.__agPrism.setConfig({ picker: want ? 'on' : 'off' });
    }
  } catch (e) { /* ignore */ }
  return syncPrismPicker();
}

function destroyPrismPicker() {
  destroyPrismPickerController();
  PICKER_STATE.installed = false;
}

/* Which commit path would the bridge take on this page right now?
 * 'mock' = the bridge test hook __agPeriodicMockHost is set (tests);
 * 'fiber' = the fiber reader found a host commit function
 * (setModelConfigByLabelForConversation / setSelectedModel);
 * 'dom' = only the DOM-menu fallback (click the native menu item);
 * 'none' = no host context at all (no trigger, no open panel);
 * 'no-bridge' = host-bridge.js did not load. */
function probePrismPickerHostContext() {
  try {
    if (window.__agPeriodicMockHost) return 'mock';
    var br = window.__agPeriodicHostBridge;
    if (!br || typeof br.readHostModelContext !== 'function') return 'no-bridge';
    var trig = null;
    try {
      trig = window.document && window.document.querySelector
        ? window.document.querySelector('[data-testid="model-selector-trigger"]')
        : null;
    } catch (e) { /* ignore */ }
    var ctx = br.readHostModelContext(trig, window, window.document);
    if (!ctx) return 'none';
    if (ctx._isDomMenuCtx) return 'dom';
    if (typeof ctx.setModelConfigByLabelForConversation === 'function') return 'fiber';
    if (typeof ctx.unwrappedSetSelectedModel === 'function') return 'fiber';
    if (typeof ctx.setCurrentModelConfigByLabel === 'function') return 'fiber';
    if (ctx.modelOptions && ctx.modelOptions.length) return 'dom';
    return 'unknown';
  } catch (e) {
    return 'error';
  }
}

function getPrismPickerStatus() {
  var api = PICKER_STATE.api;
  if (api && typeof api.getStatus === 'function') {
    try { return api.getStatus(); } catch (e) { /* ignore */ }
  }
  return {
    status: 'off', mode: 'off', pickerVariant: 'standard',
    rendererMode: '2d-dom', open: false, orchLatched: false,
    motionTier: 'off'
  };
}

function probePrismPicker() {
  var st = getPrismPickerStatus();
  var tmmSuspended = false;
  try {
    var tmm = window.__agTouchModelMenu;
    if (tmm && typeof tmm.probe === 'function') tmmSuspended = !!tmm.probe().suspended;
  } catch (e) { /* ignore */ }
  return {
    installed: PICKER_STATE.installed,
    enabled: isPrismPickerEnabled(),
    killed: PRISM_PICKER_KILLED,
    version: PRISM_PICKER_VERSION,
    picker: isPrismPickerEnabled() ? 'on' : 'off',
    mounted: !!PICKER_STATE.api,
    status: st.status,
    mode: st.mode,
    open: !!st.open,
    availableCount: typeof st.availableCount === 'number' ? st.availableCount : null,
    selectedZ: typeof st.selectedZ === 'number' ? st.selectedZ : null,
    touchMenuSuspended: tmmSuspended,
    hostContext: probePrismPickerHostContext(),
    catalog: !!window.__agPeriodicModelCatalog,
    bridge: !!window.__agPeriodicHostBridge,
    style: !!window.__agPeriodic2dStyle,
    view: !!window.__agPeriodic2dView,
    factory: !!window.__agPrismPeriodicPickerFactory
  };
}

/**
 * patches/prism-picker/public-api.js - expose probe and start immediately.
 *
 * Later slices read the picker through __agPrismPicker (status, open,
 * close); the context vial (slice C) reads the live model through the
 * same host bridge. setEnabled() is the only writer: persist the
 * ag_prism_picker flag (+ mirror into __agPrism config) -> sync.
 * destroy() tears down per REMOVE_EXPRESSION (controller destroy ->
 * remove owned DOM/CSS -> delete globals -> resume touch_model_menu)
 * and leaves the namespace so install() can run again.
 */
window.__agPrismPicker = {
  __installed: true,
  version: PRISM_PICKER_VERSION,
  getStatus: getPrismPickerStatus,
  isEnabled: isPrismPickerEnabled,
  setEnabled: setPrismPickerEnabled,
  sync: syncPrismPicker,
  install: installPrismPicker,
  destroy: destroyPrismPicker,
  probe: probePrismPicker,
  open: function (btn) {
    try {
      var api = PICKER_STATE.api;
      if (api && typeof api.open === 'function') return api.open(btn);
    } catch (e) { /* ignore */ }
    return false;
  },
  close: function (immediate) {
    try {
      var api = PICKER_STATE.api;
      if (api && typeof api.close === 'function') api.close(immediate);
    } catch (e) { /* ignore */ }
  }
};

installPrismPicker();


})();
