/* ==========================================================================
   2027 Project Management Mobile PWA — Client Logic (app.js v5.9 — Daily Report)
   Standalone GitHub Pages PWA + Google Sheets Modal + Fast JSON API (v5.7)
   - Mobile-First At-a-Glance Calendar + Selected-Day Split Panel + 7-Day Strip
   - Continuing Multi-Day Schedule Arrow Chains (SVG Curves + >> 날짜 Auto-Chain)
   - Instant 0ms Optimistic UI + Deadlock-Proof Background Sync Queue (SYNC_ENGINE)
   - Month / Week / Day (10-Minute Precision Drag & Resize Time-Blocking)
   - Integrated Daily Work Report (일일업무일지) with Edit/Hide/Add, Copy & A4 Print
   ========================================================================== */

// ★ 보안상 공개 저장소에는 /exec 주소를 저장하지 않습니다. 구글 시트 [앱_보안설정] B6 원클릭 링크 또는 우측 상단 ⚙️ 설정을 사용하세요.
const DEFAULT_API_URL = '';

const STORAGE_KEYS = {
  PIN: 'pm2027_pwa_pin_v52',
  API: 'pm2027_pwa_api_v52',
  CACHE: 'pm2027_pwa_cache_v52',
  QUEUE: 'pm2027_pwa_queue_v55',
  FAC_URL: 'pm2027_fac_url_v58',
  DAILY: 'pm2027_daily_report_v59',
  CAL_BACKLOG: 'pm2027_cal_backlog_open_v594'
};

const DEFAULT_FACILITY_APP_URL = 'https://mioon1402.github.io/asan-facility-app/';

function getFacilityAppUrl() {
  return (localStorage.getItem(STORAGE_KEYS.FAC_URL) || '').trim() ||
    (STATE.data && STATE.data.facilityAppUrl) ||
    DEFAULT_FACILITY_APP_URL;
}

function getFacilityHistoryUrl(eqId) {
  const base = getFacilityAppUrl().replace(/\?.*$/, '');
  return eqId ? (base + '?eq=' + encodeURIComponent(eqId) + '&mode=history') : base;
}

function isAppsScriptModalEnv() {
  return typeof google !== 'undefined' && Boolean(google && google.script && google.script.run);
}

// URL 파라미터 (?api=... 또는 ?k=배포ID)로 1클릭 기기 설정 지원
(function applyUrlSetupParams() {
  try {
    const params = new URLSearchParams(window.location.search);
    const paramApi = (params.get('api') || '').trim();
    const paramKey = (params.get('k') || '').trim();
    let changed = false;
    if (paramApi && paramApi.startsWith('https://script.google.com/')) {
      localStorage.setItem(STORAGE_KEYS.API, paramApi);
      changed = true;
    } else if (paramKey && /^[A-Za-z0-9_-]{30,}$/.test(paramKey)) {
      localStorage.setItem(STORAGE_KEYS.API, 'https://script.google.com/macros/s/' + paramKey + '/exec');
      changed = true;
    }
    if (changed && window.history && window.history.replaceState) {
      window.history.replaceState({}, document.title, window.location.pathname + (window.location.hash || ''));
    }
  } catch (e) {}
})();

// PWA Service Worker 등록 (Apps Script 모달 / file:// 제외)
if ('serviceWorker' in navigator && !isAppsScriptModalEnv() && window.location.protocol.indexOf('http') === 0) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(function () {});
  });
}

const initialTabFromEnv = (function () {
  if (window.__INITIAL_TAB__) return window.__INITIAL_TAB__;
  const h = (window.location.hash || '').replace(/^#/, '').trim();
  if (['home', 'calendar', 'gantt', 'work', 'misc', 'daily'].indexOf(h) !== -1) return h;
  return 'home';
})();

const STATE = {
  data: null,
  tab: initialTabFromEnv,
  workSubTab: 'logs',       // 'logs' | 'tasks' | 'photos'
  calView: 'month',         // 'month' | 'week' | 'day'
  calDate: null,            // YYYY-MM-DD
  calSources: { task: true, misc: true, gcal: true },
  calHideDone: false,
  calZoom: 'normal',        // 'compact' (14px) | 'normal' (22px) | 'wide' (30px) per 10 mins
  calMobileFit: true,       // fit all 7 columns on mobile screen at a glance (< 768px)
  calShowAllArrows: false,  // toggle all chain SVG arrows ON/OFF
  calHoverChainId: '',      // currently hovered/focused chain ID for spotlight + animated arrows
  calLinkMode: false,       // click-to-link predecessor -> successor mode
  calLinkSourceUid: '',     // selected predecessor UID in calLinkMode
  calScrollTop: null,
  calNeedsAutoScroll: true,
  calBacklogOpen: (function () {
    try {
      const saved = localStorage.getItem(STORAGE_KEYS.CAL_BACKLOG);
      if (saved === '1') return true;
      if (saved === '0') return false;
    } catch (e) {}
    return typeof window !== 'undefined' && window.innerWidth >= 1024;
  })(),
  calBacklogFilter: 'untimed', // 'untimed' | 'nodate' | 'misc' | 'task' | 'open'
  calBacklogSearch: '',
  ganttScale: 'day',        // 'day' | 'week' | 'month'
  ganttFilter: 'all',       // 'all' | 'open' | 'active'
  ganttStart: null,
  collapsedPrjs: {},
  logPrjFilter: '',
  logSearch: '',
  taskPrjFilter: '',
  taskStatusFilter: 'all',
  miscStatusFilter: 'open', // 'open' | 'all' | 'facility' | '진행중' | '부품대기' | '완료'
  miscCatFilter: '',
  miscSearch: '',
  facPanelOpen: true,
  dailyDate: null,          // YYYY-MM-DD (defaults to today)
  dailyWorker: '전체',
  dailySources: { fac: true, misc: true, log: true, task: true, gcal: false },
  dailyGroupMode: true,     // true: 사무작업/현장작업 구분, false: 통합 목록
  photoCache: {},
  pendingPhotos: []
};

/* ==========================================================================
   1. CORS-Safe JSON API Client + Apps Script Modal Bridge + PIN Auth
   ========================================================================== */
function getApiUrl() {
  return (localStorage.getItem(STORAGE_KEYS.API) || '').trim() || DEFAULT_API_URL;
}

function getPin() {
  return (localStorage.getItem(STORAGE_KEYS.PIN) || '').trim();
}

function setSyncStatus(text, tone) {
  const el = document.getElementById('syncStatusPill');
  if (!el) return;
  el.textContent = text;
  el.className = 'sync-pill' + (tone ? ' ' + tone : '');
}

let toastTimer = null;
function showToast(msg, type) {
  const el = document.getElementById('toastEl');
  if (!el) return;
  el.textContent = msg;
  el.className = 'toast' + (type ? ' ' + type : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.classList.add('hidden'); }, 3200);
}

function showConnError(msg) {
  const card = document.getElementById('connErrorCard');
  const msgEl = document.getElementById('connErrorMsg');
  if (msgEl && msg) msgEl.textContent = msg;
  if (card) card.classList.remove('hidden');
}

function hideConnError() {
  const card = document.getElementById('connErrorCard');
  if (card) card.classList.add('hidden');
}

/**
 * Unified API Caller:
 * 1) Mock test harness (window.__MOCK_API__)
 * 2) Google Sheets built-in Modal Dialog (google.script.run.runAppApiFromModal)
 * 3) Standalone PWA CORS-Safe Simple POST to Apps Script doPost(e)
 */
async function apiCall(action, payload) {
  if (window.__MOCK_API__ && typeof window.__MOCK_API__ === 'function') {
    return window.__MOCK_API__(action, payload || {});
  }

  if (isAppsScriptModalEnv()) {
    return new Promise(function (resolve, reject) {
      google.script.run
        .withSuccessHandler(function (res) {
          if (!res || res.ok === false) {
            reject(new Error((res && res.error) ? res.error : '시트 서버 처리 중 오류가 발생했습니다.'));
          } else {
            hideConnError();
            resolve(res);
          }
        })
        .withFailureHandler(function (err) {
          reject(new Error(err && err.message ? err.message : String(err)));
        })
        .runAppApiFromModal(action, payload || {});
    });
  }

  const apiUrl = getApiUrl();
  if (!apiUrl) {
    setSyncStatus('서버 미설정', 'warn');
    showConnError('Apps Script v5.7 웹앱 배포 주소(/exec)를 먼저 등록해 주세요. (구글 시트 [앱_보안설정] B6 원클릭 링크 사용)');
    throw new Error('API_URL_MISSING');
  }

  const pin = getPin();
  if (!pin) {
    promptPinAuth('구글 시트 [앱_보안설정] B5에 등록된 접속 암호(PIN)를 입력해 주세요.');
    throw new Error('AUTH_REQUIRED');
  }

  let resp;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timerId = ctrl ? setTimeout(function () { ctrl.abort(); }, 25000) : null;
  try {
    resp = await fetch(apiUrl, Object.assign({
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: action,
        pin: pin,
        payload: payload || {}
      })
    }, ctrl ? { signal: ctrl.signal } : {}));
  } catch (netErr) {
    setSyncStatus('연결 실패', 'warn');
    const isTimeout = netErr && netErr.name === 'AbortError';
    showConnError(isTimeout
      ? '서버 응답 시간이 초과되었습니다(25초). 네트워크 상태를 확인한 뒤 🔄 새로고침을 눌러 주세요.'
      : '서버 연결에 실패했습니다. Apps Script 웹앱이 「모든 사용자」 권한으로 배포되었는지와 인터넷 연결을 확인해 주세요.');
    throw new Error(isTimeout
      ? '서버 응답 시간 초과 — 잠시 후 다시 시도하세요.'
      : '네트워크/CORS 연결 실패 — Apps Script 배포 권한(모든 사용자)을 확인하세요.');
  } finally {
    if (timerId) clearTimeout(timerId);
  }

  const text = await resp.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (parseErr) {
    setSyncStatus('응답 오류', 'warn');
    showConnError('서버가 JSON 대신 HTML(구글 로그인 화면 등)을 반환했습니다. Code.gs v5.7이 「모든 사용자」 권한으로 새 버전 배포되었는지 확인해 주세요.');
    throw new Error('JSON 파싱 실패 (Apps Script 새 버전 배포 확인 필요)');
  }

  if (!json.ok) {
    if (json.authError) {
      localStorage.removeItem(STORAGE_KEYS.PIN);
      localStorage.removeItem(STORAGE_KEYS.CACHE);
      STATE.data = null;
      const sheetLink = document.getElementById('btnOpenSheet');
      if (sheetLink) { sheetLink.href = '#'; sheetLink.classList.add('hidden'); }
      promptPinAuth(json.error || '접속 암호(PIN)가 일치하지 않습니다.');
    }
    throw new Error(json.error || '서버 요청 처리 중 오류가 발생했습니다.');
  }

  hideConnError();
  return json;
}

function promptPinAuth(msg) {
  const overlay = document.getElementById('authOverlay');
  const sub = document.getElementById('authSubMsg');
  const inp = document.getElementById('pinInputField');
  if (sub && msg) sub.textContent = msg;
  if (inp) inp.value = '';
  if (overlay) overlay.classList.remove('hidden');
}

function tapPinDigit(d) {
  const inp = document.getElementById('pinInputField');
  if (inp && inp.value.length < 32) inp.value += d;
}

function clearPinDigits() {
  const inp = document.getElementById('pinInputField');
  if (inp) inp.value = '';
}

function submitPinAuth() {
  const inp = document.getElementById('pinInputField');
  const val = inp ? inp.value.trim() : '';
  if (!val) { showToast('접속 PIN을 입력해 주세요.', 'err'); return; }
  localStorage.setItem(STORAGE_KEYS.PIN, val);
  document.getElementById('authOverlay').classList.add('hidden');
  loadData(false);
}

function openSettingsModal() {
  document.getElementById('cfgApiUrl').value = localStorage.getItem(STORAGE_KEYS.API) || DEFAULT_API_URL;
  document.getElementById('cfgPin').value = getPin();
  const facEl = document.getElementById('cfgFacUrl');
  if (facEl) facEl.value = localStorage.getItem(STORAGE_KEYS.FAC_URL) || '';
  document.getElementById('modalSettings').classList.remove('hidden');
}

function closeSettingsModal() {
  document.getElementById('modalSettings').classList.add('hidden');
}

function saveSettingsModal() {
  const api = document.getElementById('cfgApiUrl').value.trim();
  const pin = document.getElementById('cfgPin').value.trim();
  const facEl = document.getElementById('cfgFacUrl');
  const fac = facEl ? facEl.value.trim() : '';
  if (api) localStorage.setItem(STORAGE_KEYS.API, api);
  else localStorage.removeItem(STORAGE_KEYS.API);
  if (fac) localStorage.setItem(STORAGE_KEYS.FAC_URL, fac);
  else localStorage.removeItem(STORAGE_KEYS.FAC_URL);
  if (pin) localStorage.setItem(STORAGE_KEYS.PIN, pin);
  closeSettingsModal();
  document.getElementById('authOverlay').classList.add('hidden');
  hideConnError();
  loadData(true);
}

function copyShareSetupLink() {
  const api = document.getElementById('cfgApiUrl').value.trim() || getApiUrl();
  if (!api) { showToast('먼저 Apps Script API 주소를 입력하세요.', 'err'); return; }
  const base = window.location.origin + window.location.pathname;
  const shareUrl = base + '?api=' + encodeURIComponent(api);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(shareUrl)
      .then(function () { showToast('스마트폰 설정 링크가 복사되었습니다!', 'ok'); })
      .catch(function () { window.prompt('아래 링크를 복사해 스마트폰에서 여세요:', shareUrl); });
  } else {
    window.prompt('아래 링크를 복사해 스마트폰에서 여세요:', shareUrl);
  }
}

function clearLocalCache() {
  localStorage.removeItem(STORAGE_KEYS.CACHE);
  STATE.photoCache = {};
  closeSettingsModal();
  showToast('로컬 캐시를 초기화했습니다.', 'ok');
  loadData(true);
}

/* ==========================================================================
   2. Utilities, Date & 10-Minute Time Helpers
   ========================================================================== */
function esc(str) {
  return String(str === null || str === undefined ? '' : str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function parseYMD(s) {
  if (!s) return null;
  const m = String(s).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}
function toYMD(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}
function addDays(ymd, n) {
  const d = parseYMD(ymd) || new Date();
  d.setDate(d.getDate() + n);
  return toYMD(d);
}
function diffDays(ymdA, ymdB) {
  const a = parseYMD(ymdA), b = parseYMD(ymdB);
  if (!a || !b) return 0;
  return Math.round((a - b) / 86400000);
}
function dowKr(ymd) {
  const d = parseYMD(ymd);
  return d ? ['일', '월', '화', '수', '목', '금', '토'][d.getDay()] : '';
}
function shortMD(ymd) {
  const d = parseYMD(ymd);
  return d ? (d.getMonth() + 1) + '/' + d.getDate() : '';
}
function firstLine(str) {
  const s = String(str || '').trim();
  const idx = s.search(/[\r\n]/);
  return idx === -1 ? s : s.slice(0, idx).trim();
}

function cleanHHMM(val) {
  if (!val) return '';
  const s = String(val).trim();
  if (!s || s === '종일') return '';
  if (/^24:00/.test(s)) return '24:00';
  const m = s.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return '';
  const hh = Math.min(23, Math.max(0, parseInt(m[1], 10)));
  const mm = Math.min(59, Math.max(0, parseInt(m[2], 10)));
  return String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0');
}

function timeToMins(hhmm) {
  const c = cleanHHMM(hhmm);
  if (!c) return null;
  if (c === '24:00') return 1440;
  const parts = c.split(':');
  return parseInt(parts[0], 10) * 60 + parseInt(parts[1], 10);
}

function minsToTime(mins) {
  const clamped = Math.max(0, Math.min(1440, Math.round(mins)));
  if (clamped >= 1440) return '24:00';
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

function snap10(mins) {
  return Math.max(0, Math.min(1440, Math.round(mins / 10) * 10));
}

function formatDurationKr(mins) {
  const d = Math.max(0, Math.round(mins));
  const h = Math.floor(d / 60);
  const m = d % 60;
  if (h > 0 && m > 0) return h + '시간 ' + m + '분';
  if (h > 0) return h + '시간';
  return m + '분';
}

function extractInlineTimeTag(text) {
  let raw = String(text || '');
  let st = '', et = '', prev = '';
  const tm = raw.match(/\[⏰\s*(\d{1,2}:\d{2})\s*~\s*(\d{1,2}:\d{2})\s*\]/);
  if (tm) {
    st = cleanHHMM(tm[1]);
    et = cleanHHMM(tm[2]);
    raw = raw.replace(/\s*\[⏰\s*\d{1,2}:\d{2}\s*~\s*\d{1,2}:\d{2}\s*\]/g, '');
  }
  const lm = raw.match(/\[🔗\s*([A-Za-z0-9:_-]+)\s*\]/);
  if (lm) {
    prev = String(lm[1] || '').trim();
    raw = raw.replace(/\s*\[🔗\s*[A-Za-z0-9:_-]+\s*\]/g, '');
  }
  return {
    cleanText: raw.trim(),
    startTime: st,
    endTime: et,
    prevId: prev
  };
}

function stripTimeTag(text) {
  return extractInlineTimeTag(text).cleanText;
}

function normalizeLoadedData(data) {
  if (!data) return data;
  (data.tasks || []).forEach(function (t) {
    const parsed = extractInlineTimeTag(t.memo || '');
    t.memo = parsed.cleanText;
    t.startTime = cleanHHMM(t.startTime) || parsed.startTime || '';
    t.endTime = cleanHHMM(t.endTime) || parsed.endTime || '';
    t.prevId = String(t.prevId || parsed.prevId || '').trim();
    if (t.startTime && !t.endTime) {
      t.endTime = minsToTime(Math.min(1440, timeToMins(t.startTime) + 60));
    }
  });
  (data.miscList || []).forEach(function (m) {
    const parsed = extractInlineTimeTag(m.content || '');
    m.content = parsed.cleanText;
    m.startTime = cleanHHMM(m.startTime) || parsed.startTime || '';
    m.endTime = cleanHHMM(m.endTime) || parsed.endTime || '';
    m.prevId = String(m.prevId || parsed.prevId || '').trim();
    m.eqId = String(m.eqId || '').trim();
    m.facLogId = String(m.facLogId || '').trim();
    m.facWorkType = String(m.facWorkType || '').trim();
    if (m.startTime && !m.endTime) {
      m.endTime = minsToTime(Math.min(1440, timeToMins(m.startTime) + 60));
    }
  });
  data.equipments = Array.isArray(data.equipments) ? data.equipments : [];
  data.facilityLogs = Array.isArray(data.facilityLogs) ? data.facilityLogs : [];
  if (data.dropdowns && !Array.isArray(data.dropdowns.facWorkTypes)) {
    data.dropdowns.facWorkTypes = ['고장수리', '예방점검', '부품교체', '설비제작', '동파방지', '개선작업', '기타'];
  }
  (data.gcalEvents || []).forEach(function (ev, idx) {
    if (!ev.id) ev.id = 'gcal-idx-' + idx;
  });
  return data;
}

function resolveMiscInlineDate(token, baseYmd) {
  const tok = String(token || '').trim();
  if (!tok) return '';
  const full = tok.match(/^(20\d{2})-(\d{1,2})-(\d{1,2})$/);
  if (full) {
    const y = Number(full[1]), mo = Number(full[2]), da = Number(full[3]);
    const dt = new Date(y, mo - 1, da);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== da) return '';
    return toYMD(dt);
  }
  const md = tok.match(/^(\d{1,2})\/(\d{1,2})$/);
  if (md) {
    const mo = Number(md[1]), da = Number(md[2]);
    if (mo < 1 || mo > 12 || da < 1 || da > 31) return '';
    const baseDt = parseYMD(baseYmd) || parseYMD(STATE.data && STATE.data.today) || new Date();
    const baseYr = baseDt.getFullYear();
    const baseMo = baseDt.getMonth() + 1;
    let yr = baseYr;
    if (baseMo >= 10 && mo <= 3) yr = baseYr + 1;
    else if (baseMo <= 2 && mo >= 11) yr = baseYr - 1;
    const dt = new Date(yr, mo - 1, da);
    if (dt.getMonth() !== mo - 1 || dt.getDate() !== da) return '';
    return toYMD(dt);
  }
  return '';
}

/**
 * Parses multi-day continuing logs inside a single 잡무_및_구매기록 memo
 * (e.g. "ZR9 라인 전기배관 공사 > 12/8 전선관 공사... >>12/9 ... >> 12/14 분전함...")
 * Returns null if fewer than 2 distinct dates exist, or an ordered array of step descriptors:
 * [{ date, detail, topic, startTime, endTime, isPrefixStep, stepIndex, totalSteps }]
 */
function parseMiscInlineSteps(m) {
  if (!m || !m.content) return null;
  const raw = String(m.content || '');
  if (raw.indexOf('>') === -1) return null;

  const re = /(>>?)\s*(?:(?:차주|금일|명일|내일)\s*)?((?:20\d{2}-\d{1,2}-\d{1,2})|(?:\d{1,2}\/\d{1,2}))(?![\/\d])/g;
  const matches = [];
  let hit;
  while ((hit = re.exec(raw)) !== null) {
    const ymd = resolveMiscInlineDate(hit[2], m.date);
    if (ymd) {
      matches.push({
        index: hit.index,
        endIndex: hit.index + hit[0].length,
        ymd: ymd,
        token: hit[2]
      });
    }
  }
  if (!matches.length) return null;

  const prefixText = raw.slice(0, matches[0].index).replace(/[\s\-:·]+$/, '').trim();
  const topic = prefixText ? firstLine(prefixText) : '';
  const byDate = {};
  const orderedDates = [];

  function addStepSegment(ymd, segBody, isPrefix, fallbackSt, fallbackEt) {
    let body = String(segBody || '').trim();
    let st = cleanHHMM(fallbackSt);
    let et = cleanHHMM(fallbackEt);
    const tm = body.match(/^\[(\d{1,2}:\d{2})\s*~\s*(\d{1,2}:\d{2})\]\s*/);
    if (tm) {
      st = cleanHHMM(tm[1]);
      et = cleanHHMM(tm[2]);
      body = body.slice(tm[0].length).trim();
    }
    if (st && (!et || timeToMins(et) <= timeToMins(st))) {
      et = minsToTime(Math.min(1440, timeToMins(st) + 60));
    }
    if (!byDate[ymd]) {
      byDate[ymd] = {
        date: ymd,
        detail: body || topic || '(진행 기록)',
        topic: topic,
        startTime: st || '',
        endTime: st ? (et || '') : '',
        isPrefixStep: Boolean(isPrefix)
      };
      orderedDates.push(ymd);
    } else {
      if (body) byDate[ymd].detail = (byDate[ymd].detail ? byDate[ymd].detail + ' / ' : '') + body;
      if (!byDate[ymd].startTime && st) {
        byDate[ymd].startTime = st;
        byDate[ymd].endTime = et;
      }
      if (!isPrefix) byDate[ymd].isPrefixStep = false;
    }
  }

  // If record's base m.date is distinct from all >> M/D steps (e.g. initial creation date or next scheduled work slot)
  const hasBaseDateInMatches = matches.some(function (x) { return x.ymd === m.date; });
  if (prefixText && m.date && !hasBaseDateInMatches) {
    addStepSegment(m.date, prefixText, true, m.startTime, m.endTime);
  }

  for (let i = 0; i < matches.length; i++) {
    const segStart = matches[i].endIndex;
    const segEnd = (i + 1 < matches.length) ? matches[i + 1].index : raw.length;
    const segText = raw.slice(segStart, segEnd).trim();
    const useRowTime = (matches[i].ymd === m.date && !byDate[m.date]);
    addStepSegment(
      matches[i].ymd,
      segText,
      false,
      useRowTime ? m.startTime : '',
      useRowTime ? m.endTime : ''
    );
  }

  if (orderedDates.length < 2) return null;

  orderedDates.sort();
  return orderedDates.map(function (ymd, idx) {
    const stp = byDate[ymd];
    stp.stepIndex = idx;
    stp.totalSteps = orderedDates.length;
    return stp;
  });
}

function mutateMiscInlineStepInRecord(m, item, next) {
  if (!m || !item) return null;
  const origStepDate = item.stepDate || item.startDate;
  let newDate = origStepDate;
  if (next.date) newDate = next.date;
  else if (typeof next.deltaDays === 'number' && next.deltaDays !== 0) {
    newDate = addDays(origStepDate, next.deltaDays);
  }

  // Prevent accidentally dropping one step onto another existing step date of the same MISC record
  if (newDate !== origStepDate) {
    const existingSteps = parseMiscInlineSteps(m) || [];
    const hasCollision = existingSteps.some(function (s) { return s.date === newDate; });
    if (hasCollision) {
      showToast('같은 잡무 기록 내 이미 ' + shortMD(newDate) + ' 단계가 있어 날짜 병합을 방지했습니다.', 'err');
      return { aborted: true };
    }
  }

  let newSt = item.startTime || '';
  let newEt = item.endTime || '';
  if (next.allDay) {
    newSt = '';
    newEt = '';
  } else if (next.startTime !== undefined) {
    newSt = cleanHHMM(next.startTime);
    newEt = cleanHHMM(next.endTime);
  }
  if (newSt && (!newEt || timeToMins(newEt) <= timeToMins(newSt))) {
    newEt = minsToTime(Math.min(1440, timeToMins(newSt) + 60));
  }

  const inlineRe = /(>>?)\s*((?:차주|금일|명일|내일)\s*)?((?:20\d{2}-\d{1,2}-\d{1,2})|(?:\d{1,2}\/\d{1,2}))(?![\/\d])(\s*\[\d{1,2}:\d{2}\s*~\s*\d{1,2}:\d{2}\])?(\s*)/g;

  if (item.isPrefixStep) {
    const oldYr = (parseYMD(m.date) || new Date()).getFullYear();
    const newYr = (parseYMD(newDate) || new Date()).getFullYear();
    if (oldYr !== newYr) {
      // Pin relative M/D tokens to YYYY-MM-DD before changing base m.date across years
      const prevBaseDate = m.date;
      m.content = String(m.content || '').replace(inlineRe, function (fullMatch, arrows, relWord, dateTok, oldTimeBracket, trailingWs) {
        const ymd = resolveMiscInlineDate(dateTok, prevBaseDate);
        if (!ymd || dateTok.indexOf('-') !== -1) return fullMatch;
        const wsAfter = trailingWs && trailingWs.indexOf('\n') !== -1 ? trailingWs : ' ';
        return arrows + ' ' + ymd + (oldTimeBracket || '') + wsAfter;
      });
    }
    m.date = newDate;
    m.startTime = newSt;
    m.endTime = newSt ? newEt : '';
  } else {
    const prevBaseDate = m.date;
    const baseYr = (parseYMD(prevBaseDate) || new Date()).getFullYear();
    const targetYr = (parseYMD(newDate) || new Date()).getFullYear();
    const willShiftBaseAcrossYear = (origStepDate === prevBaseDate && baseYr !== targetYr);
    let seenFirst = false;
    m.content = String(m.content || '').replace(inlineRe, function (fullMatch, arrows, relWord, dateTok, oldTimeBracket, trailingWs) {
      const ymd = resolveMiscInlineDate(dateTok, prevBaseDate);
      if (ymd !== origStepDate) {
        if (willShiftBaseAcrossYear && ymd && dateTok.indexOf('-') === -1) {
          const wsPin = trailingWs && trailingWs.indexOf('\n') !== -1 ? trailingWs : ' ';
          return arrows + ' ' + ymd + (oldTimeBracket || '') + wsPin;
        }
        return fullMatch;
      }
      const dt = parseYMD(newDate);
      const useFullYmd = dateTok.indexOf('-') !== -1 || Math.abs(targetYr - baseYr) >= 1;
      const dateOut = useFullYmd
        ? newDate
        : ((dt.getMonth() + 1) + '/' + dt.getDate());
      const keepRel = (newDate === origStepDate && relWord) ? relWord : '';
      let timeOut = '';
      if (!seenFirst && newSt) {
        timeOut = ' [' + newSt + '~' + newEt + ']';
      }
      seenFirst = true;
      const wsAfter = trailingWs && trailingWs.indexOf('\n') !== -1 ? trailingWs : ' ';
      return arrows + ' ' + keepRel + dateOut + timeOut + wsAfter;
    });
    if (origStepDate === prevBaseDate) {
      m.date = newDate;
      m.startTime = newSt;
      m.endTime = newSt ? newEt : '';
    }
  }
  return {
    newDate: newDate,
    startTime: newSt,
    endTime: newSt ? newEt : ''
  };
}

function build10MinTimeOptions(curVal, isEnd) {
  const cleanCur = cleanHHMM(curVal);
  const opts = ['<option value=""' + (!cleanCur ? ' selected' : '') + '>-- 종일 / 시간 미지정 --</option>'];
  let found = !cleanCur;
  const maxM = isEnd ? 1440 : 1430;
  const startM = isEnd ? 10 : 0;
  for (let m = startM; m <= maxM; m += 10) {
    const t = minsToTime(m);
    const sel = t === cleanCur;
    if (sel) found = true;
    opts.push('<option value="' + t + '"' + (sel ? ' selected' : '') + '>' + t + '</option>');
  }
  if (!found && cleanCur) {
    opts.push('<option value="' + esc(cleanCur) + '" selected>' + esc(cleanCur) + '</option>');
  }
  return opts.join('');
}

function syncEndTimeSelect(startSelId, endSelId) {
  const sEl = document.getElementById(startSelId);
  const eEl = document.getElementById(endSelId);
  if (!sEl || !eEl) return;
  const sMin = timeToMins(sEl.value);
  if (sMin === null) {
    eEl.value = '';
    return;
  }
  const eMin = timeToMins(eEl.value);
  if (eMin === null || eMin <= sMin) {
    eEl.value = minsToTime(Math.min(1440, sMin + 60));
  }
}

function effectiveProjectRange(prj, prjTasks) {
  let s = prj.startDate || '';
  let e = prj.endDate || '';
  if (!s && prjTasks.length) {
    const starts = prjTasks.map(function (t) { return t.startDate || t.dueDate; }).filter(Boolean).sort();
    if (starts.length) s = starts[0];
  }
  if (!e && prjTasks.length) {
    const ends = prjTasks.map(function (t) { return t.dueDate || t.startDate; }).filter(Boolean).sort();
    if (ends.length) e = ends[ends.length - 1];
  }
  if (!e) e = s;
  if (!s) s = e;
  return { start: s, end: e };
}

function statusPillClass(st) {
  if (st === '완료') return 'pill-done';
  if (st === '진행중') return 'pill-prog';
  if (st === '지연' || st === '부품대기') return 'pill-delay';
  if (st === '계획중' || st === '대기' || st === '검토중' || st === '업체방문예정') return 'pill-plan';
  return 'pill-hold';
}

function saveBootCache(data) {
  try { localStorage.setItem(STORAGE_KEYS.CACHE, JSON.stringify(data)); } catch (e) {}
}

function loadBootCache() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CACHE);
    return raw ? JSON.parse(raw) : null;
  } catch (e) { return null; }
}

/* ==========================================================================
   3. Instant Optimistic Engine + Ordered/Batched Sync Queue (Zero Dropped Edits)
   ========================================================================== */
const SYNC_ENGINE = {
  queue: [],              // [{ seq, entityKey, action, payload, tempId }]
  seqCounter: 0,
  flushing: false,
  timer: null,
  inFlightCount: 0,
  noBatchSupport: false,  // true when backend < v5.5
  noSchedSupport: false,  // true when backend < v5.4
  noLinkColSupport: false,// true when backend < v5.6
  noFacSyncSupport: false,// true when backend < v5.8
  drainWaiters: []
};

function hasPendingSyncWork() {
  return SYNC_ENGINE.queue.length > 0 || SYNC_ENGINE.inFlightCount > 0 || SYNC_ENGINE.flushing;
}

function savePersistedQueue() {
  try {
    if (SYNC_ENGINE.queue.length) {
      localStorage.setItem(STORAGE_KEYS.QUEUE, JSON.stringify(SYNC_ENGINE.queue));
    } else {
      localStorage.removeItem(STORAGE_KEYS.QUEUE);
    }
  } catch (e) {}
}

function loadPersistedQueue() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.QUEUE);
    if (!raw) return;
    const arr = JSON.parse(raw);
    if (Array.isArray(arr) && arr.length) {
      SYNC_ENGINE.queue = arr;
      arr.forEach(function (op) {
        if (op.seq && op.seq > SYNC_ENGINE.seqCounter) SYNC_ENGINE.seqCounter = op.seq;
      });
    }
  } catch (e) {}
}

function generateLocalNextId(list, prefix) {
  let maxNum = 0;
  (list || []).forEach(function (item) {
    const s = String((item && item.id) || '').trim();
    if (s.indexOf(prefix) === 0) {
      const n = parseInt(s.slice(prefix.length), 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  });
  return prefix + String(maxNum + 1).padStart(3, '0');
}

function recomputeLocalDerivedState() {
  const d = STATE.data;
  if (!d) return;
  const prjMap = {};
  (d.projects || []).forEach(function (p) { prjMap[p.id] = p; });

  (d.tasks || []).forEach(function (t) {
    if (t.projectId && prjMap[t.projectId]) {
      t.projectName = prjMap[t.projectId].name;
    }
    if (t.status === '완료') {
      t.progress = 100;
      t.delayStatus = '완료';
    } else if (t.dueDate && t.dueDate < d.today) {
      t.delayStatus = '지연';
    } else {
      t.delayStatus = '정상';
    }
  });

  (d.projects || []).forEach(function (p) {
    const pTasks = (d.tasks || []).filter(function (t) { return t.projectId === p.id; });
    p.totalTasks = pTasks.length;
    p.doneTasks = pTasks.filter(function (t) { return t.status === '완료'; }).length;
    if (pTasks.length > 0) {
      const sum = pTasks.reduce(function (acc, t) { return acc + (Number(t.progress) || 0); }, 0);
      p.progress = Math.round(sum / pTasks.length);
    }
    const pLogs = (d.logs || []).filter(function (l) { return l.projectId === p.id && l.date; });
    if (pLogs.length > 0) {
      const dates = pLogs.map(function (l) { return l.date; }).sort();
      p.lastLogDate = dates[dates.length - 1];
    }
  });

  const catSet = {};
  (d.dropdowns && d.dropdowns.miscCategory || []).forEach(function (c) { catSet[c] = true; });
  (d.miscList || []).forEach(function (m) {
    if (m.category && !catSet[m.category] && d.dropdowns && d.dropdowns.miscCategory) {
      catSet[m.category] = true;
      d.dropdowns.miscCategory.push(m.category);
    }
  });
}

function commitLocalOptimisticRender() {
  recomputeLocalDerivedState();
  saveBootCache(STATE.data);
  updateHeaderBadges();
  render(true);
}

function buildSaveTaskPayloadFromState(taskId, isNew) {
  const t = STATE.data.tasks.find(function (x) { return x.id === taskId; });
  if (!t) return null;
  const needV53Tag = SYNC_ENGINE.noSchedSupport && t.startTime;
  const needLinkTag = SYNC_ENGINE.noLinkColSupport && t.prevId;
  let memoOut = stripTimeTag(t.memo || '');
  if (needV53Tag) memoOut = (memoOut + ' [⏰ ' + t.startTime + '~' + (t.endTime || t.startTime) + ']').trim();
  if (needLinkTag) memoOut = (memoOut + ' [🔗 ' + t.prevId + ']').trim();
  return {
    id: isNew ? '' : t.id,
    projectId: t.projectId,
    phase: t.phase,
    name: t.name,
    status: t.status,
    startDate: t.startDate,
    dueDate: t.dueDate || t.startDate,
    progress: t.progress,
    memo: memoOut,
    startTime: t.startTime || '',
    endTime: t.startTime ? (t.endTime || '') : '',
    prevId: t.prevId || '',
    fast: true
  };
}

function buildSaveMiscPayloadFromState(miscId, isNew) {
  const m = STATE.data.miscList.find(function (x) { return x.id === miscId; });
  if (!m) return null;
  const needV53Tag = SYNC_ENGINE.noSchedSupport && m.startTime;
  const needLinkTag = SYNC_ENGINE.noLinkColSupport && m.prevId;
  let contentOut = stripTimeTag(m.content || '');
  if (needV53Tag) contentOut = (contentOut + ' [⏰ ' + m.startTime + '~' + (m.endTime || m.startTime) + ']').trim();
  if (needLinkTag) contentOut = (contentOut + ' [🔗 ' + m.prevId + ']').trim();
  return {
    id: isNew ? '' : m.id,
    date: m.date,
    category: m.category,
    status: m.status,
    owner: m.owner || '',
    content: contentOut,
    startTime: m.startTime || '',
    endTime: m.startTime ? (m.endTime || '') : '',
    prevId: m.prevId || '',
    eqId: m.eqId || '',
    facLogId: m.facLogId || '',
    facWorkType: m.facWorkType || '',
    syncToFacility: Boolean(m.syncToFacility),
    fast: true
  };
}

function remapPrevRef(val, tempId, realId) {
  if (!val) return val;
  if (val === tempId) return realId;
  if (val === 'task:' + tempId) return 'task:' + realId;
  if (val === 'misc:' + tempId) return 'misc:' + realId;
  return val;
}

function remapTempIdInClientState(tempId, realId) {
  if (!tempId || !realId || tempId === realId || !STATE.data) return;
  const d = STATE.data;
  (d.projects || []).forEach(function (p) { if (p.id === tempId) p.id = realId; });
  (d.tasks || []).forEach(function (t) {
    if (t.id === tempId) t.id = realId;
    if (t.projectId === tempId) t.projectId = realId;
    if (t.prevId) t.prevId = remapPrevRef(t.prevId, tempId, realId);
  });
  (d.miscList || []).forEach(function (m) {
    if (m.id === tempId) m.id = realId;
    if (m.prevId) m.prevId = remapPrevRef(m.prevId, tempId, realId);
  });
  (d.logs || []).forEach(function (l) {
    if (l.id === tempId) l.id = realId;
    if (l.taskId === tempId) l.taskId = realId;
    if (l.projectId === tempId) l.projectId = realId;
  });
  SYNC_ENGINE.queue.forEach(function (op) {
    if (op.entityKey && op.entityKey.indexOf(':' + tempId) !== -1) {
      op.entityKey = op.entityKey.replace(':' + tempId, ':' + realId);
    }
    if (op.payload) {
      if (op.payload.id === tempId) op.payload.id = realId;
      if (op.payload.taskId === tempId) op.payload.taskId = realId;
      if (op.payload.miscId === tempId) op.payload.miscId = realId;
      if (op.payload.projectId === tempId) op.payload.projectId = realId;
      if (op.payload.prevId) op.payload.prevId = remapPrevRef(op.payload.prevId, tempId, realId);
    }
  });
  savePersistedQueue();
  saveBootCache(d);
  render(true);
}

function updateSyncPillFromQueue() {
  const totalPending = SYNC_ENGINE.queue.length + SYNC_ENGINE.inFlightCount;
  if (totalPending > 0) {
    setSyncStatus('저장중 (' + totalPending + '건)', 'syncing');
  } else if (STATE.data) {
    const now = new Date();
    const hm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    STATE.data.syncedAt = STATE.data.syncedAt || hm;
    setSyncStatus('✓ 저장됨 ' + hm, 'ok');
  }
}

function detectServerCapabilitiesFromData(data) {
  if (!data) return;
  const ver = String(data.apiVersion || '').trim();
  SYNC_ENGINE.noLinkColSupport = !ver || ver < 'v5.6';
  SYNC_ENGINE.noFacSyncSupport = !ver || ver < 'v5.8';
  if (!ver) {
    // v5.3 server: lacks batchMutate and updateSchedule
    SYNC_ENGINE.noBatchSupport = true;
    SYNC_ENGINE.noSchedSupport = true;
  } else if (ver === 'v5.4') {
    SYNC_ENGINE.noBatchSupport = true;
    SYNC_ENGINE.noSchedSupport = false;
  } else {
    SYNC_ENGINE.noBatchSupport = false;
    SYNC_ENGINE.noSchedSupport = false;
  }
}

/**
 * Enqueues a mutation without blocking the UI, coalescing redundant pending edits
 * on the same item while preserving strict ordering across all items!
 */
function enqueueSyncOp(entityKey, action, payload, tempId) {
  if (!payload) return;
  const existingIdx = SYNC_ENGINE.queue.findIndex(function (x) { return x.entityKey === entityKey; });

  if (existingIdx !== -1) {
    const prev = SYNC_ENGINE.queue[existingIdx];
    const isStillNew = Boolean(prev.tempId);
    const idPart = entityKey.split(':').slice(1).join(':');
    let coalesced = false;

    if (entityKey.indexOf('task:') === 0) {
      const mergedTask = buildSaveTaskPayloadFromState(idPart, isStillNew);
      if (mergedTask) {
        prev.action = 'saveTask';
        prev.payload = mergedTask;
        coalesced = true;
      }
    } else if (entityKey.indexOf('misc:') === 0) {
      const mergedMisc = buildSaveMiscPayloadFromState(idPart, isStillNew);
      if (mergedMisc) {
        prev.action = 'saveMisc';
        prev.payload = mergedMisc;
        coalesced = true;
      }
    } else if (prev.action === action) {
      prev.payload = Object.assign({}, prev.payload, payload);
      coalesced = true;
    }

    if (coalesced) {
      // Remove any trailing duplicate entries for the same entityKey so stale ops never replay out of order
      SYNC_ENGINE.queue = SYNC_ENGINE.queue.filter(function (op, idx) {
        return idx === existingIdx || op.entityKey !== entityKey;
      });
    } else {
      SYNC_ENGINE.seqCounter += 1;
      SYNC_ENGINE.queue.push({
        seq: SYNC_ENGINE.seqCounter,
        entityKey: entityKey,
        action: action,
        payload: payload,
        tempId: tempId || ''
      });
    }
  } else {
    SYNC_ENGINE.seqCounter += 1;
    SYNC_ENGINE.queue.push({
      seq: SYNC_ENGINE.seqCounter,
      entityKey: entityKey,
      action: action,
      payload: payload,
      tempId: tempId || ''
    });
  }

  savePersistedQueue();
  updateSyncPillFromQueue();
  scheduleSyncFlush(90);
}

function scheduleSyncFlush(delayMs) {
  if (SYNC_ENGINE.timer) clearTimeout(SYNC_ENGINE.timer);
  SYNC_ENGINE.timer = setTimeout(function () {
    SYNC_ENGINE.timer = null;
    processSyncQueue();
  }, typeof delayMs === 'number' ? delayMs : 60);
}

function flushSyncQueueNow() {
  if (SYNC_ENGINE.timer) {
    clearTimeout(SYNC_ENGINE.timer);
    SYNC_ENGINE.timer = null;
  }
  if (!hasPendingSyncWork()) return Promise.resolve();
  return new Promise(function (resolve) {
    SYNC_ENGINE.drainWaiters.push(resolve);
    processSyncQueue();
  });
}

function notifyQueueDrained(forceResolve) {
  if (!forceResolve && hasPendingSyncWork()) return;
  while (SYNC_ENGINE.drainWaiters.length) {
    const fn = SYNC_ENGINE.drainWaiters.shift();
    try { fn(); } catch (e) {}
  }
}

function isPermanentSyncOpError(msg) {
  const s = String(msg || '');
  return s.indexOf('찾을 수 없습니다') !== -1 ||
         s.indexOf('누락되었습니다') !== -1 ||
         s.indexOf('지원하지 않는') !== -1 ||
         s.indexOf('변경할 날짜가 필요합니다') !== -1;
}

function translateSingleOpForServer(op) {
  if (SYNC_ENGINE.noSchedSupport && op.action === 'updateSchedule') {
    const p = op.payload || {};
    if (p.kind === 'task') {
      const tp = buildSaveTaskPayloadFromState(p.id, false);
      if (tp) return { action: 'saveTask', payload: tp };
    } else if (p.kind === 'misc') {
      const mp = buildSaveMiscPayloadFromState(p.id, false);
      if (mp) return { action: 'saveMisc', payload: mp };
    }
  }
  if (SYNC_ENGINE.noSchedSupport && op.action === 'saveTask' && op.payload && op.payload.startTime) {
    op.payload.memo = (stripTimeTag(op.payload.memo || '') + ' [⏰ ' + op.payload.startTime + '~' + (op.payload.endTime || op.payload.startTime) + ']').trim();
  }
  if (SYNC_ENGINE.noSchedSupport && op.action === 'saveMisc' && op.payload && op.payload.startTime) {
    op.payload.content = (stripTimeTag(op.payload.content || '') + ' [⏰ ' + op.payload.startTime + '~' + (op.payload.endTime || op.payload.startTime) + ']').trim();
  }
  return { action: op.action, payload: op.payload };
}

async function processSyncQueue() {
  if (SYNC_ENGINE.flushing) return;
  if (!SYNC_ENGINE.queue.length) {
    notifyQueueDrained(true);
    return;
  }

  SYNC_ENGINE.flushing = true;
  updateSyncPillFromQueue();
  let forceSinglePass = false;

  try {
    while (SYNC_ENGINE.queue.length > 0) {
      // Path A: Code.gs v5.5+ Batch Transaction (sends up to 25 rapid edits in ONE fast call!)
      const canBatch = !forceSinglePass && !SYNC_ENGINE.noBatchSupport &&
        (SYNC_ENGINE.queue.length > 1 || SYNC_ENGINE.queue[0].action !== 'saveLog');

      if (canBatch && SYNC_ENGINE.queue.every(function (x) { return x.action !== 'saveLog'; })) {
        const batch = SYNC_ENGINE.queue.splice(0, 25);
        SYNC_ENGINE.inFlightCount = batch.length;
        savePersistedQueue();
        updateSyncPillFromQueue();

        try {
          const res = await apiCall('batchMutate', { ops: batch });
          SYNC_ENGINE.inFlightCount = 0;
          if (res && res.idRemap) {
            Object.keys(res.idRemap).forEach(function (oldId) {
              remapTempIdInClientState(oldId, res.idRemap[oldId]);
            });
          }
          if (res && Array.isArray(res.results)) {
            let facErr = '';
            res.results.forEach(function (rr) {
              if (rr && rr.id && rr.facLogId && STATE.data) {
                const mm = STATE.data.miscList.find(function (x) { return x.id === rr.id; });
                if (mm && mm.facLogId !== rr.facLogId) {
                  mm.facLogId = rr.facLogId;
                  mm.syncToFacility = false;
                  render(true);
                }
              }
              if (rr && rr.facSyncError) facErr = rr.facSyncError;
            });
            if (facErr) showToast('설비일지 연동 지연: ' + facErr, 'err');
          }
          if (res && Array.isArray(res.skipped) && res.skipped.length) {
            showToast('시트에서 삭제된 항목 변경을 건너뛰었습니다: ' + res.skipped[0].error, 'err');
          }
          if (res && res.syncedAt && STATE.data) STATE.data.syncedAt = res.syncedAt;
          saveBootCache(STATE.data);
          updateSyncPillFromQueue();
          continue;
        } catch (batchErr) {
          SYNC_ENGINE.inFlightCount = 0;
          const bMsg = String(batchErr && batchErr.message ? batchErr.message : batchErr);
          if (bMsg.indexOf('알 수 없는 API action') !== -1) {
            SYNC_ENGINE.noBatchSupport = true;
            SYNC_ENGINE.queue = batch.concat(SYNC_ENGINE.queue);
            savePersistedQueue();
          } else if (isPermanentSyncOpError(bMsg) && batch.length > 1) {
            // Isolate only the single invalid row op by replaying this batch one-by-one
            forceSinglePass = true;
            SYNC_ENGINE.queue = batch.concat(SYNC_ENGINE.queue);
            savePersistedQueue();
          } else if (isPermanentSyncOpError(bMsg) && batch.length === 1) {
            savePersistedQueue();
            showToast('시트에서 삭제된 항목 변경을 건너뛰었습니다: ' + bMsg, 'err');
            continue;
          } else {
            SYNC_ENGINE.queue = batch.concat(SYNC_ENGINE.queue);
            savePersistedQueue();
            throw batchErr;
          }
        }
      }

      // Path B: Sequential FIFO Execution
      const op = SYNC_ENGINE.queue.shift();
      SYNC_ENGINE.inFlightCount = 1;
      savePersistedQueue();
      updateSyncPillFromQueue();

      try {
        const translated = translateSingleOpForServer(op);
        const resSingle = await apiCall(translated.action, translated.payload);
        SYNC_ENGINE.inFlightCount = 0;

        // ★ 중요: STATE.data를 이전 요청의 늦은 resSingle.data로 덮어쓰지 않음! (연속 수정 유실 원천 차단)
        if (op.tempId && resSingle && resSingle.id && resSingle.id !== op.tempId) {
          remapTempIdInClientState(op.tempId, resSingle.id);
        }
        if (resSingle && resSingle.id && resSingle.facLogId && STATE.data) {
          const mm2 = STATE.data.miscList.find(function (x) { return x.id === resSingle.id; });
          if (mm2) { mm2.facLogId = resSingle.facLogId; mm2.syncToFacility = false; render(true); }
        }
        if (resSingle && resSingle.facSyncError) {
          showToast('설비일지 연동 지연: ' + resSingle.facSyncError, 'err');
        }
        if (resSingle && resSingle.data && resSingle.data.apiVersion) {
          STATE.data.apiVersion = resSingle.data.apiVersion;
          detectServerCapabilitiesFromData(resSingle.data);
        }
        saveBootCache(STATE.data);
        updateSyncPillFromQueue();
      } catch (singleErr) {
        SYNC_ENGINE.inFlightCount = 0;
        const sMsg = String(singleErr && singleErr.message ? singleErr.message : singleErr);
        if (sMsg.indexOf('알 수 없는 API action') !== -1 && op.action === 'updateSchedule' && !SYNC_ENGINE.noSchedSupport) {
          SYNC_ENGINE.noSchedSupport = true;
          if (op.payload && op.payload.kind === 'gcal') {
            showToast('구글 캘린더 일정 이동은 Code.gs v5.7 배포 후 활성화됩니다.', 'err');
          } else {
            SYNC_ENGINE.queue.unshift(op);
            savePersistedQueue();
            continue;
          }
        } else if (isPermanentSyncOpError(sMsg)) {
          savePersistedQueue();
          showToast('시트에서 삭제된 항목 변경을 건너뛰었습니다: ' + sMsg, 'err');
          continue;
        } else {
          SYNC_ENGINE.queue.unshift(op);
          savePersistedQueue();
          throw singleErr;
        }
      }
    }
  } catch (err) {
    setSyncStatus('미저장 ' + SYNC_ENGINE.queue.length + '건 (재시도: 🔄)', 'warn');
    if (err.message !== 'AUTH_REQUIRED' && err.message !== 'API_URL_MISSING') {
      showToast('백그라운드 저장 지연: ' + err.message + ' (우측 상단 🔄 클릭 시 재전송)', 'err');
    }
  } finally {
    SYNC_ENGINE.flushing = false;
    SYNC_ENGINE.inFlightCount = 0;
    if (SYNC_ENGINE.queue.length === 0) {
      updateSyncPillFromQueue();
    }
    // Always wake any flushSyncQueueNow awaiters so UI refresh never deadlocks
    notifyQueueDrained(true);
  }
}

if (typeof window !== 'undefined' && window.addEventListener) {
  window.addEventListener('online', function () {
    if (SYNC_ENGINE.queue.length > 0) scheduleSyncFlush(150);
  });
}

/* ==========================================================================
   3B. Data Load & Navigation
   ========================================================================== */
function syncNavButtons() {
  document.querySelectorAll('#desktopNav button, #mobileNav button').forEach(function (b) {
    b.classList.toggle('active', b.getAttribute('data-tab') === STATE.tab);
  });
}

function applyLoadedData(data, preserveScroll) {
  normalizeLoadedData(data);
  detectServerCapabilitiesFromData(data);
  STATE.data = data;
  if (!STATE.ganttStart) {
    STATE.ganttStart = addDays(data.today, -5);
  }
  if (!STATE.calDate) {
    STATE.calDate = data.today;
  }
  if (data.sheetUrl && !isAppsScriptModalEnv()) {
    const link = document.getElementById('btnOpenSheet');
    if (link) { link.href = data.sheetUrl; link.classList.remove('hidden'); }
  }
  syncNavButtons();
  updateHeaderBadges();
  render(preserveScroll);
}

async function loadData(showFeedback) {
  const btn = document.getElementById('btnRefresh');
  if (btn) btn.classList.add('spinning');

  try {
    // 대기중인 로컬 변경사항이 있으면 먼저 시트에 모두 반영한 뒤 최신 데이터를 가져옴!
    if (SYNC_ENGINE.queue.length > 0 && ((getApiUrl() && getPin()) || isAppsScriptModalEnv() || window.__MOCK_API__)) {
      setSyncStatus('대기중 ' + SYNC_ENGINE.queue.length + '건 저장중', 'syncing');
      await flushSyncQueueNow();
    }

    setSyncStatus('동기화중', '');
    const res = await apiCall('init', {});

    // init 호출 도중에 사용자가 새로 수정/드래그한 항목이 생겼다면 덮어쓰기 방지!
    if (hasPendingSyncWork()) {
      updateSyncPillFromQueue();
      return;
    }

    const data = normalizeLoadedData(res.data);
    saveBootCache(data);
    applyLoadedData(data, true);
    setSyncStatus('동기화 ' + (data.syncedAt || '완료'), 'ok');
    if (showFeedback) showToast('최신 시트 데이터를 반영했습니다.', 'ok');
  } catch (err) {
    if (err.message !== 'AUTH_REQUIRED' && err.message !== 'API_URL_MISSING') {
      showToast(err.message, 'err');
      if (STATE.data) {
        setSyncStatus(SYNC_ENGINE.queue.length ? ('미저장 ' + SYNC_ENGINE.queue.length + '건') : '오프라인 캐시', 'warn');
      } else {
        document.getElementById('appRoot').innerHTML =
          '<div class="card empty-box">서버와 연결되지 않았습니다.<br><small style="color:var(--text-muted);">' + esc(err.message) + '</small><br><br><button type="button" class="btn btn-primary" onclick="openSettingsModal()">⚙️ 연결 설정 열기</button></div>';
      }
    } else if (!STATE.data) {
      document.getElementById('appRoot').innerHTML =
        '<div class="card empty-box">상단 안내에 따라 Apps Script API 주소와 접속 PIN을 입력해 주세요.</div>';
    }
  } finally {
    if (btn) btn.classList.remove('spinning');
  }
}

function updateHeaderBadges() {
  const d = STATE.data;
  if (!d) return;
  const openTasks = d.tasks.filter(function (t) { return t.status !== '완료'; }).length;
  document.getElementById('topSub').textContent =
    d.today + ' (' + dowKr(d.today) + ') · 프로젝트 ' + d.projects.length + ' · 미완료 작업 ' + openTasks;

  const todayTasks = d.tasks.filter(function (t) {
    const s = t.startDate || t.dueDate, e = t.dueDate || t.startDate;
    return s && e && s <= d.today && e >= d.today;
  }).length;
  const bOv = document.getElementById('badgeOverlap');
  if (bOv) {
    if (todayTasks >= 2) { bOv.textContent = todayTasks; bOv.classList.remove('hidden'); }
    else bOv.classList.add('hidden');
  }

  const openMisc = d.miscList.filter(function (m) { return m.status !== '완료'; }).length;
  const bMisc = document.getElementById('badgeMisc');
  if (bMisc) {
    if (openMisc > 0) { bMisc.textContent = openMisc; bMisc.classList.remove('hidden'); }
    else bMisc.classList.add('hidden');
  }
}

function setTab(tab) {
  STATE.tab = tab;
  closeFabMenu();
  syncNavButtons();
  render(false);
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function openCalendarAtDate(ymd, viewMode) {
  if (ymd) STATE.calDate = ymd;
  if (viewMode) {
    STATE.calView = viewMode;
    STATE.calNeedsAutoScroll = true;
  }
  setTab('calendar');
}

document.querySelectorAll('#desktopNav button, #mobileNav button').forEach(function (btn) {
  btn.addEventListener('click', function () { setTab(btn.getAttribute('data-tab')); });
});

function toggleFabMenu() { document.getElementById('fabMenu').classList.toggle('hidden'); }
function closeFabMenu() { document.getElementById('fabMenu').classList.add('hidden'); }
document.addEventListener('click', function (e) {
  if (!e.target.closest('#fabBtn') && !e.target.closest('#fabMenu')) closeFabMenu();
});

function render(preserveScroll) {
  if (!STATE.data) return;
  const prevTg = document.getElementById('calTgScroll');
  if (preserveScroll && prevTg) {
    STATE.calScrollTop = prevTg.scrollTop;
  }
  const root = document.getElementById('appRoot');
  const mainEl = root && root.closest ? root.closest('.main') : null;
  if (mainEl) {
    mainEl.classList.toggle('is-cal-wide', STATE.tab === 'calendar' && Boolean(STATE.calBacklogOpen));
  }
  if (STATE.tab === 'home') root.innerHTML = renderHome();
  else if (STATE.tab === 'calendar') {
    root.innerHTML = renderCalendar();
    afterCalendarRender(preserveScroll);
  }
  else if (STATE.tab === 'gantt') root.innerHTML = renderGantt();
  else if (STATE.tab === 'work') {
    root.innerHTML = renderWork();
    if (STATE.workSubTab === 'photos') hydrateVisiblePhotos();
  }
  else if (STATE.tab === 'misc') root.innerHTML = renderMisc();
  else if (STATE.tab === 'daily') root.innerHTML = renderDaily();
}

/* ==========================================================================
   4. TAB 1: 홈 (대시보드 — WBS + 잡무·구매 + 구글캘린더 통합 7일 일정)
   ========================================================================== */
function renderHome() {
  const d = STATE.data;
  const activePrjs = d.projects.filter(function (p) { return p.status !== '완료' && p.status !== '취소'; });
  const openTasks = d.tasks.filter(function (t) { return t.status !== '완료'; });
  const delayedTasks = d.tasks.filter(function (t) { return t.delayStatus === '지연' && t.status !== '완료'; });
  const openMisc = d.miscList.filter(function (m) { return m.status !== '완료'; });

  let maxTaskOv = 0, maxTaskOvDay = '';
  for (let i = 0; i < 7; i++) {
    const day = addDays(d.today, i);
    const cnt = d.tasks.filter(function (t) {
      const s = t.startDate || t.dueDate, e = t.dueDate || t.startDate;
      return s && e && s <= day && e >= day;
    }).length;
    if (cnt > maxTaskOv) { maxTaskOv = cnt; maxTaskOvDay = day; }
  }

  const unlinkedFacOpen = getUnlinkedOpenFacilityLogs();
  let alertHtml = '';
  if (delayedTasks.length > 0) {
    alertHtml =
      '<div class="alert-strip danger">' +
        '<div><strong>⏰ 지연 작업 ' + delayedTasks.length + '건</strong>이 마감일을 넘겼습니다.</div>' +
        '<button type="button" class="btn btn-sm" onclick="STATE.workSubTab=\'tasks\';STATE.taskStatusFilter=\'지연\';setTab(\'work\')">확인하기 →</button>' +
      '</div>';
  } else if (maxTaskOv >= 2) {
    alertHtml =
      '<div class="alert-strip warn">' +
        '<div><strong>🔥 일정 겹침 감지:</strong> ' + shortMD(maxTaskOvDay) + '(' + dowKr(maxTaskOvDay) + ')에 세부작업 <strong>' + maxTaskOv + '건</strong>이 겹쳐 있습니다.</div>' +
        '<button type="button" class="btn btn-sm" onclick="openCalendarAtDate(\'' + esc(maxTaskOvDay) + '\',\'day\')">일간 시간배치 →</button>' +
      '</div>';
  }
  if (unlinkedFacOpen.length > 0) {
    alertHtml +=
      '<div class="alert-strip warn" style="background:#eff6ff;border-color:#bfdbfe;color:#1e3a8a;margin-top:8px;">' +
        '<div><strong>🏭 설비 앱 미연동 미완료 ' + unlinkedFacOpen.length + '건:</strong> 일정·잡무로 가져와 한 번에 관리할 수 있습니다.</div>' +
        '<button type="button" class="btn btn-sm" onclick="STATE.facPanelOpen=true;setTab(\'misc\')">가져오기 →</button>' +
      '</div>';
  }

  const agendaDays = [];
  for (let i = 0; i < 7; i++) {
    const day = addDays(d.today, i);
    const items = [];
    d.tasks.forEach(function (t) {
      const s = t.startDate || t.dueDate, e = t.dueDate || t.startDate;
      if (s && e && s <= day && e >= day) {
        const timeLbl = t.startTime
          ? (t.startTime + (t.endTime ? '~' + t.endTime : ''))
          : (t.status === '완료' ? '완료' : (e === day ? '마감' : '진행'));
        items.push({
          kind: 'task',
          id: t.id,
          sortKey: t.startTime || '99:00',
          time: timeLbl,
          title: '[' + t.projectId + '] ' + t.name,
          status: (t.delayStatus === '지연' && t.status !== '완료') ? '지연' : t.status
        });
      }
    });
    d.miscList.forEach(function (m) {
      const inlineSteps = parseMiscInlineSteps(m);
      if (inlineSteps) {
        inlineSteps.forEach(function (stp) {
          if (stp.date === day) {
            const stepTitle = stp.topic ? (stp.topic + ' ▸ ' + firstLine(stp.detail)) : firstLine(stp.detail);
            items.push({
              kind: 'misc',
              id: m.id,
              stepDate: stp.date,
              sortKey: stp.startTime || '99:10',
              time: stp.startTime ? (stp.startTime + (stp.endTime ? '~' + stp.endTime : '')) : ('🔗 ' + (stp.stepIndex + 1) + '/' + stp.totalSteps),
              title: '[' + m.category + '] ' + stepTitle,
              status: m.status
            });
          }
        });
      } else if (m.date === day) {
        items.push({
          kind: 'misc',
          id: m.id,
          stepDate: '',
          sortKey: m.startTime || '99:10',
          time: m.startTime ? (m.startTime + (m.endTime ? '~' + m.endTime : '')) : '잡무',
          title: '[' + m.category + '] ' + firstLine(m.content),
          status: m.status
        });
      }
    });
    d.gcalEvents.forEach(function (ev) {
      if (ev.date === day) {
        const st = cleanHHMM(ev.startTime);
        items.push({
          kind: 'gcal',
          id: ev.id,
          sortKey: st || '99:20',
          time: st ? (st + (cleanHHMM(ev.endTime) ? '~' + cleanHHMM(ev.endTime) : '')) : '종일',
          title: ev.title
        });
      }
    });
    items.sort(function (a, b) { return a.sortKey.localeCompare(b.sortKey); });
    if (items.length) agendaDays.push({ day: day, isToday: i === 0, items: items });
  }

  const agendaHtml = agendaDays.length ? agendaDays.map(function (g) {
    const label = (g.isToday ? '오늘 · ' : '') + g.day + ' (' + dowKr(g.day) + ')';
    return '<div class="agenda-day">' +
      '<div class="agenda-date-hdr' + (g.isToday ? ' today' : '') + '" style="cursor:pointer;" onclick="openCalendarAtDate(\'' + esc(g.day) + '\',\'day\')" title="클릭하여 10분 단위 일간 시간표 열기">' +
        '<span>' + esc(label) + '</span>' +
        (g.items.length >= 3 ? ' <span class="pill pill-delay">' + g.items.length + '건</span>' : '') +
        '<span class="sec-sub" style="margin-left:auto;font-weight:600;color:var(--primary);">10분 시간표 →</span>' +
      '</div>' +
      g.items.map(function (it) {
        if (it.kind === 'task') {
          return '<div class="agenda-row task" onclick="openTaskModal(\'' + esc(it.id) + '\')">' +
            '<span class="agenda-time tabular">' + esc(it.time) + '</span>' +
            '<span class="agenda-text">📌 ' + esc(it.title) + '</span>' +
            '<span class="pill ' + statusPillClass(it.status) + '">' + esc(it.status) + '</span>' +
          '</div>';
        }
        if (it.kind === 'misc') {
          return '<div class="agenda-row misc" onclick="openMiscModal(\'' + esc(it.id) + '\',null,\'' + esc(it.stepDate || '') + '\')">' +
            '<span class="agenda-time tabular">' + esc(it.time) + '</span>' +
            '<span class="agenda-text">🧰 ' + esc(it.title) + '</span>' +
            '<span class="pill ' + statusPillClass(it.status) + '">' + esc(it.status) + '</span>' +
          '</div>';
        }
        return '<div class="agenda-row gcal" onclick="openGcalModal(\'' + esc(it.id) + '\')">' +
          '<span class="agenda-time tabular">' + esc(it.time) + '</span>' +
          '<span class="agenda-text">📅 ' + esc(it.title) + '</span>' +
        '</div>';
      }).join('') +
    '</div>';
  }).join('') : '<div class="empty-box" style="padding:18px;">향후 7일간 예정된 일정이 없습니다.</div>';

  const prjCards = d.projects.map(function (p) {
    const pTasks = d.tasks.filter(function (t) { return t.projectId === p.id; });
    const rng = effectiveProjectRange(p, pTasks);
    const dday = rng.end ? diffDays(rng.end, d.today) : null;
    let ddayBadge = '';
    if (dday !== null && p.status !== '완료') {
      if (dday < 0) ddayBadge = '<span class="pill pill-delay tabular">D+' + Math.abs(dday) + '</span>';
      else if (dday <= 7) ddayBadge = '<span class="pill pill-plan tabular">D-' + dday + '</span>';
      else ddayBadge = '<span class="pill pill-cat tabular">D-' + dday + '</span>';
    }
    return '<div class="item-card clickable" onclick="openProjectDetail(\'' + esc(p.id) + '\')">' +
      '<div class="item-top">' +
        '<div class="item-badges">' +
          '<span class="pill pill-id">' + esc(p.id) + '</span>' +
          '<span class="pill ' + statusPillClass(p.status) + '">' + esc(p.status) + '</span>' +
          (p.category ? '<span class="pill pill-cat">' + esc(p.category) + '</span>' : '') +
        '</div>' +
        ddayBadge +
      '</div>' +
      '<div class="item-title">' + esc(p.name) + '</div>' +
      '<div class="progress-track"><div class="progress-fill' + (p.progress >= 100 ? ' done' : '') + '" style="width:' + Math.min(100, p.progress) + '%"></div></div>' +
      '<div class="item-meta tabular">' +
        '<span>진척률 <strong>' + p.progress + '%</strong></span>' +
        '<span>작업 ' + p.doneTasks + '/' + p.totalTasks + '</span>' +
        (rng.start ? '<span>📅 ' + rng.start + (rng.end && rng.end !== rng.start ? ' ~ ' + rng.end : '') + '</span>' : '') +
      '</div>' +
    '</div>';
  }).join('');

  return '' +
    '<div class="kpi-grid">' +
      '<button type="button" class="kpi-card" onclick="setTab(\'gantt\')">' +
        '<div class="kpi-label">전체 프로젝트</div>' +
        '<div class="kpi-val blue tabular">' + activePrjs.length + '<span style="font-size:13px;color:var(--text-muted);font-weight:500;"> / ' + d.projects.length + '</span></div>' +
        '<div class="kpi-foot">미완료 프로젝트 기준</div>' +
      '</button>' +
      '<button type="button" class="kpi-card" onclick="STATE.workSubTab=\'tasks\';STATE.taskStatusFilter=\'진행중\';setTab(\'work\')">' +
        '<div class="kpi-label">미완료 세부작업</div>' +
        '<div class="kpi-val tabular">' + openTasks.length + '</div>' +
        '<div class="kpi-foot">총 ' + d.tasks.length + '건 중 완료 ' + (d.tasks.length - openTasks.length) + '건</div>' +
      '</button>' +
      '<button type="button" class="kpi-card" onclick="STATE.workSubTab=\'tasks\';STATE.taskStatusFilter=\'지연\';setTab(\'work\')">' +
        '<div class="kpi-label">지연 작업</div>' +
        '<div class="kpi-val ' + (delayedTasks.length ? 'red' : '') + ' tabular">' + delayedTasks.length + '</div>' +
        '<div class="kpi-foot">' + (delayedTasks.length ? '즉시 확인 필요' : '지연 없음') + '</div>' +
      '</button>' +
      '<button type="button" class="kpi-card" onclick="STATE.miscStatusFilter=\'open\';setTab(\'misc\')">' +
        '<div class="kpi-label">미완료 잡무·구매</div>' +
        '<div class="kpi-val ' + (openMisc.length ? 'amber' : '') + ' tabular">' + openMisc.length + '</div>' +
        '<div class="kpi-foot">진행중/부품대기</div>' +
      '</button>' +
    '</div>' +
    alertHtml +
    '<div class="quick-row">' +
      '<button type="button" class="quick-btn" onclick="setTab(\'calendar\')"><span class="ico">📅</span><span>드래그캘린더</span></button>' +
      '<button type="button" class="quick-btn" onclick="openLogModal()"><span class="ico">📝</span><span>진행로그</span></button>' +
      '<button type="button" class="quick-btn" onclick="openTaskModal()"><span class="ico">✅</span><span>작업추가</span></button>' +
      '<button type="button" class="quick-btn" onclick="openMiscModal()"><span class="ico">🧰</span><span>잡무·구매</span></button>' +
    '</div>' +
    '<section class="card">' +
      '<div class="sec-head">' +
        '<h2 class="sec-title">📅 오늘 &amp; 7일 통합 일정 (작업·잡무·구글캘린더)</h2>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
          '<button type="button" class="btn btn-sm btn-primary" onclick="STATE.dailyDate=STATE.data.today;setTab(\'daily\')">📋 일일일지</button>' +
          '<button type="button" class="btn btn-sm btn-soft" onclick="setTab(\'calendar\')">📅 캘린더</button>' +
          '<button type="button" class="btn btn-sm" onclick="runCalendarSync()">🔄 동기화</button>' +
        '</div>' +
      '</div>' +
      agendaHtml +
    '</section>' +
    '<section>' +
      '<div class="sec-head">' +
        '<h2 class="sec-title">📁 프로젝트 현황 (' + d.projects.length + ')</h2>' +
        '<button type="button" class="btn btn-sm btn-primary" onclick="openProjectModal()">+ 새 프로젝트</button>' +
      '</div>' +
      '<div class="project-grid">' + prjCards + '</div>' +
    '</section>';
}

/* ==========================================================================
   5. TAB 2: 캘린더 (Unified Drag & Drop — 월간 / 주간 / 일간 10분 단위)
   ========================================================================== */
function getCalPxPer10Min() {
  if (STATE.calView === 'week') {
    return STATE.calZoom === 'wide' ? 20 : (STATE.calZoom === 'compact' ? 11 : 15);
  }
  return STATE.calZoom === 'wide' ? 30 : (STATE.calZoom === 'compact' ? 15 : 22);
}

function isMobileCalViewport() {
  return typeof window !== 'undefined' && window.innerWidth < 768;
}

function getUnifiedCalItems(ignoreFilters) {
  const d = STATE.data;
  if (!d) return [];
  const list = [];

  if (ignoreFilters || STATE.calSources.task) {
    d.tasks.forEach(function (t) {
      const sDate = t.startDate || t.dueDate;
      const eDate = t.dueDate || t.startDate || sDate;
      if (!sDate) return;
      const isDone = t.status === '완료';
      if (!ignoreFilters && STATE.calHideDone && isDone) return;
      const isDelay = !isDone && t.delayStatus === '지연';
      const st = cleanHHMM(t.startTime);
      let et = cleanHHMM(t.endTime);
      let sMin = timeToMins(st);
      let eMin = timeToMins(et);
      if (sMin !== null && (eMin === null || eMin <= sMin)) {
        eMin = Math.min(1440, sMin + 60);
        et = minsToTime(eMin);
      }
      list.push({
        uid: 'task:' + t.id,
        baseUid: 'task:' + t.id,
        baseId: t.id,
        kind: 'task',
        id: t.id,
        startDate: sDate,
        endDate: eDate < sDate ? sDate : eDate,
        startTime: sMin !== null ? st : '',
        endTime: sMin !== null ? et : '',
        startMins: sMin,
        endMins: sMin !== null ? eMin : null,
        isTimed: sMin !== null,
        icon: '📌',
        badge: t.projectId,
        title: '[' + t.projectId + '] ' + t.name,
        shortTitle: t.name,
        mobileTitle: t.name,
        sub: t.projectName || t.phase || '',
        status: isDelay ? '지연' : t.status,
        isDone: isDone,
        tone: isDone ? 'tone-task-done' : (isDelay ? 'tone-task-delay' : 'tone-task'),
        prevRaw: t.prevId || '',
        raw: t
      });
    });
  }

  if (ignoreFilters || STATE.calSources.misc) {
    d.miscList.forEach(function (m) {
      if (!m.date) return;
      const isDone = m.status === '완료';
      if (!ignoreFilters && STATE.calHideDone && isDone) return;
      const tone = isDone ? 'tone-misc-done' : (m.status === '부품대기' ? 'tone-misc-wait' : 'tone-misc');
      const subStr = m.category + (m.owner ? ' · ' + m.owner : '') + ' (' + m.status + ')';
      const inlineSteps = parseMiscInlineSteps(m);

      if (inlineSteps && inlineSteps.length >= 2) {
        inlineSteps.forEach(function (stp, idx) {
          const st = cleanHHMM(stp.startTime);
          let et = cleanHHMM(stp.endTime);
          let sMin = timeToMins(st);
          let eMin = timeToMins(et);
          if (sMin !== null && (eMin === null || eMin <= sMin)) {
            eMin = Math.min(1440, sMin + 60);
            et = minsToTime(eMin);
          }
          const detailLine = firstLine(stp.detail) || '(진행 기록)';
          const shortTitle = stp.topic ? (stp.topic + ' ▸ ' + detailLine) : detailLine;
          const stepUid = 'misc:' + m.id + '@' + stp.date;
          const prevStepUid = idx === 0
            ? (m.prevId || '')
            : ('misc:' + m.id + '@' + inlineSteps[idx - 1].date);

          list.push({
            uid: stepUid,
            baseUid: 'misc:' + m.id,
            baseId: m.id,
            kind: 'misc',
            id: m.id,
            isInlineStep: true,
            isPrefixStep: Boolean(stp.isPrefixStep),
            stepDate: stp.date,
            stepIndex: idx,
            stepDetail: stp.detail,
            stepTopic: stp.topic || '',
            startDate: stp.date,
            endDate: stp.date,
            startTime: sMin !== null ? st : '',
            endTime: sMin !== null ? et : '',
            startMins: sMin,
            endMins: sMin !== null ? eMin : null,
            isTimed: sMin !== null,
            icon: '🧰',
            badge: m.category,
            title: '[' + m.category + '] ' + shortTitle,
            shortTitle: shortTitle,
            mobileTitle: detailLine,
            sub: subStr,
            status: m.status,
            isDone: isDone,
            tone: tone,
            prevRaw: prevStepUid,
            raw: m
          });
        });
      } else {
        const st = cleanHHMM(m.startTime);
        let et = cleanHHMM(m.endTime);
        let sMin = timeToMins(st);
        let eMin = timeToMins(et);
        if (sMin !== null && (eMin === null || eMin <= sMin)) {
          eMin = Math.min(1440, sMin + 60);
          et = minsToTime(eMin);
        }
        const line1 = firstLine(m.content) || '(내용 없음)';
        list.push({
          uid: 'misc:' + m.id,
          baseUid: 'misc:' + m.id,
          baseId: m.id,
          kind: 'misc',
          id: m.id,
          isInlineStep: false,
          startDate: m.date,
          endDate: m.date,
          startTime: sMin !== null ? st : '',
          endTime: sMin !== null ? et : '',
          startMins: sMin,
          endMins: sMin !== null ? eMin : null,
          isTimed: sMin !== null,
          icon: '🧰',
          badge: m.category,
          title: '[' + m.category + '] ' + line1,
          shortTitle: line1,
          mobileTitle: line1,
          sub: subStr,
          status: m.status,
          isDone: isDone,
          tone: tone,
          prevRaw: m.prevId || '',
          raw: m
        });
      }
    });
  }

  if (ignoreFilters || STATE.calSources.gcal) {
    d.gcalEvents.forEach(function (ev) {
      if (!ev.date) return;
      const st = cleanHHMM(ev.startTime);
      let et = cleanHHMM(ev.endTime);
      let sMin = timeToMins(st);
      let eMin = timeToMins(et);
      if (sMin !== null && (eMin === null || eMin <= sMin)) {
        eMin = Math.min(1440, sMin + 60);
        et = minsToTime(eMin);
      }
      list.push({
        uid: 'gcal:' + ev.id,
        baseUid: 'gcal:' + ev.id,
        baseId: ev.id,
        kind: 'gcal',
        id: ev.id,
        startDate: ev.date,
        endDate: ev.date,
        startTime: sMin !== null ? st : '',
        endTime: sMin !== null ? et : '',
        startMins: sMin,
        endMins: sMin !== null ? eMin : null,
        isTimed: sMin !== null,
        icon: '📅',
        badge: '캘린더',
        title: ev.title,
        shortTitle: ev.title,
        mobileTitle: ev.title,
        sub: ev.location || '구글 캘린더 일정',
        status: '일정',
        isDone: false,
        tone: 'tone-gcal',
        prevRaw: '',
        raw: ev
      });
    });
  }

  annotateCalendarChains(list, !ignoreFilters);
  return list;
}

function annotateCalendarChains(list, saveActiveEdges) {
  const byUid = {};
  const lastByBaseUid = {};
  const byBareId = {};

  list.forEach(function (it) {
    byUid[it.uid] = it;
    if (!lastByBaseUid[it.baseUid] || it.startDate >= lastByBaseUid[it.baseUid].startDate) {
      lastByBaseUid[it.baseUid] = it;
    }
    byBareId[it.baseId] = lastByBaseUid[it.baseUid];
  });

  function resolvePrevUid(ref, selfItem) {
    const r = String(ref || '').trim();
    if (!r) return '';
    if (byUid[r] && r !== selfItem.uid) return r;
    if (lastByBaseUid[r] && r !== selfItem.baseUid && lastByBaseUid[r].uid !== selfItem.uid) {
      return lastByBaseUid[r].uid;
    }
    if (byBareId[r] && r !== selfItem.baseId && byBareId[r].uid !== selfItem.uid) {
      return byBareId[r].uid;
    }
    return '';
  }

  const candPrev = {};
  list.forEach(function (it) {
    candPrev[it.uid] = resolvePrevUid(it.prevRaw, it);
  });

  const adj = {};
  const edges = [];
  list.forEach(function (it) { adj[it.uid] = []; });

  list.forEach(function (it) {
    const pUid = candPrev[it.uid];
    if (!pUid || !byUid[pUid]) return;
    // Cycle guard
    let cur = pUid;
    let safe = true;
    let hops = 0;
    while (cur && hops <= list.length + 1) {
      if (cur === it.uid) { safe = false; break; }
      cur = candPrev[cur];
      hops++;
    }
    if (!safe) return;
    it.resolvedPrevUid = pUid;
    adj[pUid].push(it.uid);
    adj[it.uid].push(pUid);
    edges.push({ fromUid: pUid, toUid: it.uid });
  });

  const visited = {};
  let chainCount = 0;

  list.forEach(function (startIt) {
    if (visited[startIt.uid]) return;
    const comp = [];
    const q = [startIt.uid];
    visited[startIt.uid] = true;
    while (q.length) {
      const u = q.shift();
      comp.push(byUid[u]);
      (adj[u] || []).forEach(function (nb) {
        if (!visited[nb]) {
          visited[nb] = true;
          q.push(nb);
        }
      });
    }
    if (comp.length < 2) return;

    chainCount += 1;
    comp.sort(function (a, b) {
      if (a.startDate !== b.startDate) return a.startDate.localeCompare(b.startDate);
      const am = a.isTimed ? a.startMins : -1;
      const bm = b.isTimed ? b.startMins : -1;
      if (am !== bm) return am - bm;
      if (b.resolvedPrevUid === a.uid) return -1;
      if (a.resolvedPrevUid === b.uid) return 1;
      return a.uid.localeCompare(b.uid);
    });

    const cid = 'chain-' + comp[0].uid.replace(/[^A-Za-z0-9_-]/g, '_');
    comp.forEach(function (member, idx) {
      member.chainId = cid;
      member.chainStep = idx + 1;
      member.chainTotal = comp.length;
      member.prevChainItem = idx > 0 ? comp[idx - 1] : null;
      member.nextChainItem = idx + 1 < comp.length ? comp[idx + 1] : null;
      member.chainMembers = comp;
    });
  });

  edges.forEach(function (e) {
    const f = byUid[e.fromUid];
    const t = byUid[e.toUid];
    e.chainId = (f && f.chainId) || (t && t.chainId) || '';
    e.fromItem = f;
    e.toItem = t;
  });

  if (saveActiveEdges) {
    STATE._calActiveEdges = edges;
    STATE._calChainCount = chainCount;
  }
  return edges;
}

function getItemsForDay(allItems, ymd) {
  return allItems.filter(function (it) {
    return it.startDate <= ymd && it.endDate >= ymd;
  }).sort(function (a, b) {
    if (a.isTimed && b.isTimed) return a.startMins - b.startMins;
    if (a.isTimed && !b.isTimed) return -1;
    if (!a.isTimed && b.isTimed) return 1;
    const order = { task: 1, misc: 2, gcal: 3 };
    return (order[a.kind] || 9) - (order[b.kind] || 9);
  });
}

function layoutTimedEventsForDay(timedItems) {
  const sorted = timedItems.slice().sort(function (a, b) {
    if (a.startMins !== b.startMins) return a.startMins - b.startMins;
    return (b.endMins - b.startMins) - (a.endMins - a.startMins);
  });

  const clusters = [];
  let curCluster = [];
  let clusterEnd = -1;

  sorted.forEach(function (ev) {
    if (!curCluster.length || ev.startMins < clusterEnd) {
      curCluster.push(ev);
      clusterEnd = Math.max(clusterEnd, ev.endMins);
    } else {
      clusters.push(curCluster);
      curCluster = [ev];
      clusterEnd = ev.endMins;
    }
  });
  if (curCluster.length) clusters.push(curCluster);

  const positioned = [];
  clusters.forEach(function (cluster) {
    const colEnds = [];
    const placements = [];
    cluster.forEach(function (ev) {
      let colIdx = -1;
      for (let c = 0; c < colEnds.length; c++) {
        if (colEnds[c] <= ev.startMins) {
          colIdx = c;
          colEnds[c] = ev.endMins;
          break;
        }
      }
      if (colIdx === -1) {
        colIdx = colEnds.length;
        colEnds.push(ev.endMins);
      }
      placements.push({ ev: ev, colIdx: colIdx });
    });
    const totalCols = Math.max(1, colEnds.length);
    placements.forEach(function (p) {
      positioned.push({
        item: p.ev,
        colIdx: p.colIdx,
        totalCols: totalCols
      });
    });
  });

  return positioned;
}

function setCalView(mode) {
  STATE.calView = mode;
  STATE.calNeedsAutoScroll = true;
  render(false);
}

function shiftCalPeriod(dir) {
  const cur = parseYMD(STATE.calDate || STATE.data.today) || new Date();
  if (STATE.calView === 'month') {
    const target = new Date(cur.getFullYear(), cur.getMonth() + dir, 1);
    STATE.calDate = toYMD(target);
  } else if (STATE.calView === 'week') {
    STATE.calDate = addDays(toYMD(cur), dir * 7);
  } else {
    STATE.calDate = addDays(toYMD(cur), dir);
  }
  render(true);
}

function jumpCalToday() {
  STATE.calDate = STATE.data.today;
  STATE.calNeedsAutoScroll = true;
  render(false);
}

function jumpCalToHour(hour) {
  const sc = document.getElementById('calTgScroll');
  if (!sc) return;
  const px10 = getCalPxPer10Min();
  sc.scrollTo({ top: Math.max(0, hour * 6 * px10 - 16), behavior: 'smooth' });
}

function toggleCalSource(srcKey) {
  STATE.calSources[srcKey] = !STATE.calSources[srcKey];
  render(true);
}

function toggleCalMobileFit() {
  STATE.calMobileFit = !STATE.calMobileFit;
  render(true);
}

function toggleCalShowAllArrows() {
  STATE.calShowAllArrows = !STATE.calShowAllArrows;
  if (!STATE.calShowAllArrows) STATE.calHoverChainId = '';
  render(true);
}

function focusChainOnMobile(chainId) {
  if (!chainId) return;
  STATE.calHoverChainId = (STATE.calHoverChainId === chainId) ? '' : chainId;
  render(true);
}

function selectCalMonthDay(ymd, specificChainId) {
  if (!ymd) return;
  STATE.calDate = ymd;
  if (specificChainId !== undefined) {
    STATE.calHoverChainId = specificChainId || '';
  } else {
    const dayItems = getItemsForDay(getUnifiedCalItems(false), ymd);
    const chained = dayItems.find(function (it) { return Boolean(it.chainId); });
    STATE.calHoverChainId = chained ? chained.chainId : '';
  }
  render(true);
}

function onCalDayNumClick(ymd) {
  if (isMobileCalViewport() && STATE.calMobileFit && STATE.calView === 'month') {
    const curSel = STATE.calDate || STATE.data.today;
    if (curSel === ymd) {
      openCalendarAtDate(ymd, 'day');
    } else {
      selectCalMonthDay(ymd);
    }
    return;
  }
  openCalendarAtDate(ymd, 'day');
}

function toggleCalLinkMode(forceOff) {
  if (forceOff === true) {
    STATE.calLinkMode = false;
  } else {
    STATE.calLinkMode = !STATE.calLinkMode;
  }
  STATE.calLinkSourceUid = '';
  render(true);
}

function resetCalLinkSource() {
  STATE.calLinkSourceUid = '';
  render(true);
}

function handleCalLinkModeClick(uid) {
  const clicked = findCalItemByUid(uid);
  if (!clicked || clicked.kind === 'gcal') {
    showToast('프로젝트 세부작업(📌) 또는 잡무·구매(🧰) 일정만 화살표로 연결할 수 있습니다.', 'err');
    return;
  }

  if (!STATE.calLinkSourceUid) {
    STATE.calLinkSourceUid = clicked.uid;
    render(true);
    return;
  }

  if (STATE.calLinkSourceUid === clicked.uid) {
    STATE.calLinkSourceUid = '';
    render(true);
    return;
  }

  const src = findCalItemByUid(STATE.calLinkSourceUid);
  if (!src) {
    STATE.calLinkSourceUid = clicked.uid;
    render(true);
    return;
  }

  if (src.baseUid === clicked.baseUid) {
    showToast('같은 잡무 내의 >> 날짜 단계들은 이미 자동으로 화살표 연결되어 있습니다.');
    STATE.calLinkSourceUid = '';
    render(true);
    return;
  }

  const srcRef = src.baseUid; // e.g. 'task:TASK-015' or 'misc:MISC-021'
  let targetEntity = null;
  if (clicked.kind === 'task') {
    targetEntity = STATE.data.tasks.find(function (x) { return x.id === clicked.baseId; });
  } else if (clicked.kind === 'misc') {
    targetEntity = STATE.data.miscList.find(function (x) { return x.id === clicked.baseId; });
  }
  if (!targetEntity) return;

  // Toggle unlink if already connected from src
  if (targetEntity.prevId === srcRef || targetEntity.prevId === src.baseId) {
    targetEntity.prevId = '';
    STATE.calLinkSourceUid = '';
    STATE.calLinkMode = false;
    commitLocalOptimisticRender();
    if (clicked.kind === 'task') {
      enqueueSyncOp('task:' + targetEntity.id, 'saveTask', buildSaveTaskPayloadFromState(targetEntity.id, false));
    } else {
      enqueueSyncOp('misc:' + targetEntity.id, 'saveMisc', buildSaveMiscPayloadFromState(targetEntity.id, false));
    }
    showToast('🔗 두 일정 간의 화살표 연결을 해제했습니다.');
    return;
  }

  // Prevent cycles across any depth (walk downstream from clicked)
  const downstreamOfClicked = getDownstreamBaseUids(clicked.baseUid);
  if (downstreamOfClicked[srcRef]) {
    // Direct 2-node reverse link: swap cleanly; deeper loop: block with clear toast
    let srcEntity = null;
    if (src.kind === 'task') srcEntity = STATE.data.tasks.find(function (x) { return x.id === src.baseId; });
    else if (src.kind === 'misc') srcEntity = STATE.data.miscList.find(function (x) { return x.id === src.baseId; });

    if (srcEntity && (srcEntity.prevId === clicked.baseUid || srcEntity.prevId === clicked.baseId)) {
      srcEntity.prevId = '';
      if (src.kind === 'task') {
        enqueueSyncOp('task:' + srcEntity.id, 'saveTask', buildSaveTaskPayloadFromState(srcEntity.id, false));
      } else {
        enqueueSyncOp('misc:' + srcEntity.id, 'saveMisc', buildSaveMiscPayloadFromState(srcEntity.id, false));
      }
    } else {
      showToast('순환 연결(무한 루프)이 발생하므로 이 방향으로는 연결할 수 없습니다.', 'err');
      return;
    }
  }

  targetEntity.prevId = srcRef;
  STATE.calShowAllArrows = true;
  STATE.calLinkSourceUid = '';
  STATE.calLinkMode = false;

  commitLocalOptimisticRender();
  if (clicked.kind === 'task') {
    enqueueSyncOp('task:' + targetEntity.id, 'saveTask', buildSaveTaskPayloadFromState(targetEntity.id, false));
  } else {
    enqueueSyncOp('misc:' + targetEntity.id, 'saveMisc', buildSaveMiscPayloadFromState(targetEntity.id, false));
  }
  showToast('🏹 화살표 연결 완료! (' + shortMD(src.startDate) + ' ➔ ' + shortMD(clicked.startDate) + ')');
}

function getWeekDaysSunToSat(ymd) {
  const d = parseYMD(ymd) || new Date();
  const sun = addDays(toYMD(d), -d.getDay());
  const days = [];
  for (let i = 0; i < 7; i++) days.push(addDays(sun, i));
  return days;
}

function renderCalendar() {
  const d = STATE.data;
  const curYMD = STATE.calDate || d.today;
  const curObj = parseYMD(curYMD) || new Date();
  const allItems = getUnifiedCalItems(false);
  const chainCnt = STATE._calChainCount || 0;

  let periodTitleDesktop = '';
  let periodTitleMobile = '';
  if (STATE.calView === 'month') {
    periodTitleDesktop = curObj.getFullYear() + '년 ' + (curObj.getMonth() + 1) + '월';
    periodTitleMobile = curObj.getFullYear() + '.' + String(curObj.getMonth() + 1).padStart(2, '0');
  } else if (STATE.calView === 'week') {
    const wDays = getWeekDaysSunToSat(curYMD);
    periodTitleDesktop = shortMD(wDays[0]) + '(일) ~ ' + shortMD(wDays[6]) + '(토)';
    periodTitleMobile = shortMD(wDays[0]) + '~' + shortMD(wDays[6]);
  } else {
    periodTitleDesktop = curYMD + ' (' + dowKr(curYMD) + ')';
    periodTitleMobile = (curObj.getMonth() + 1) + '.' + curObj.getDate() + ' (' + dowKr(curYMD) + ')';
  }

  const tipText = STATE.calView === 'month'
    ? '🖱️ <strong>드래그 &amp; 화살표 체인:</strong> 일정을 끌어 날짜 이동 · <strong>🔗 배지 일정에 마우스를 올리면 연속 진행 화살표</strong>가 표시됩니다.'
    : (STATE.calView === 'week'
      ? '🖱️ <strong>주간 드래그 &amp; 화살표:</strong> 요일·시간(10분 단위) 이동, 상·하단 시간 조절, 연속 일정 화살표 흐름 확인이 가능합니다.'
      : '🖱️ <strong>10분 단위 정밀 편집:</strong> 일정 블록 이동, <strong>상·하단 핸들로 시작~종료(10분 단위) 조절</strong>, 빈 시간대 드래그로 새 일정 추가!');

  const zoomControls = (STATE.calView === 'day' || STATE.calView === 'week')
    ? '<div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">' +
        '<button type="button" class="btn btn-xs" onclick="jumpCalToHour(8)">오전 08시</button>' +
        '<button type="button" class="btn btn-xs" onclick="jumpCalToHour(13)">오후 13시</button>' +
        '<div class="seg-tabs" style="padding:2px;">' +
          '<button type="button" style="padding:3px 8px;font-size:11px;" class="' + (STATE.calZoom === 'compact' ? 'active' : '') + '" onclick="STATE.calZoom=\'compact\';render(true)">축소</button>' +
          '<button type="button" style="padding:3px 8px;font-size:11px;" class="' + (STATE.calZoom === 'normal' ? 'active' : '') + '" onclick="STATE.calZoom=\'normal\';render(true)">10분 표준</button>' +
          '<button type="button" style="padding:3px 8px;font-size:11px;" class="' + (STATE.calZoom === 'wide' ? 'active' : '') + '" onclick="STATE.calZoom=\'wide\';render(true)">10분 정밀확대</button>' +
        '</div>' +
      '</div>'
    : '<div style="display:flex;gap:6px;">' +
        '<button type="button" class="btn btn-xs btn-soft" onclick="runCalendarSync()">🔄 구글캘린더 동기화</button>' +
        '<button type="button" class="btn btn-xs" onclick="runPushWbs()">📤 WBS→캘린더</button>' +
      '</div>';

  let linkBannerHtml = '';
  if (STATE.calLinkMode) {
    const srcItem = STATE.calLinkSourceUid ? findCalItemByUid(STATE.calLinkSourceUid) : null;
    linkBannerHtml = '<div class="cal-link-banner">' +
      (srcItem
        ? '<div>🔗 <strong>선행 선택됨:</strong> [' + esc(shortMD(srcItem.startDate) + ' · ' + srcItem.shortTitle) + '] ➔ 이어질 <strong>후속(다음) 일정</strong>을 선택하세요!</div>' +
          '<div style="display:flex;gap:6px;">' +
            '<button type="button" class="btn btn-xs" onclick="resetCalLinkSource()">다시 선택</button>' +
            '<button type="button" class="btn btn-xs btn-primary" onclick="toggleCalLinkMode(true)">종료</button>' +
          '</div>'
        : '<div>🔗 <strong>화살표 연결 모드:</strong> ① 먼저 <strong>선행(이전) 일정</strong>을 선택한 뒤, ② 이어질 <strong>후속(다음) 일정</strong>을 선택하세요.</div>' +
          '<button type="button" class="btn btn-xs" onclick="toggleCalLinkMode(true)">닫기</button>') +
    '</div>';
  }

  const bodyHtml = STATE.calView === 'month'
    ? renderCalendarMonth(curObj, allItems)
    : renderCalendarTimeGrid(STATE.calView === 'week' ? getWeekDaysSunToSat(curYMD) : [curYMD], allItems);

  const arrowBtnDesktop = STATE.calShowAllArrows
    ? ('🏹 화살표 보기 ON' + (chainCnt ? ' (' + chainCnt + ')' : ''))
    : ('🏹 화살표 보기' + (chainCnt ? ' (' + chainCnt + ')' : ''));
  const arrowBtnMobile = (STATE.calShowAllArrows ? '🏹 화살표 ON' : '🏹 화살표') + (chainCnt ? ' ' + chainCnt : '');

  const mobileFitChipHtml = (STATE.calView === 'month' || STATE.calView === 'week')
    ? '<button type="button" id="btnCalMobileFit" class="cal-src-chip cal-only-mobile ' + (STATE.calMobileFit ? 'on-task' : '') + '" onclick="toggleCalMobileFit()" title="모바일 한 화면 7일 맞춤 / 가로 확대 전환">' +
        (STATE.calMobileFit ? '📱 한눈에' : '🔍 크게보기') +
      '</button>'
    : '';

  const mobileTimeQuickChips = (STATE.calView === 'day' || STATE.calView === 'week')
    ? '<button type="button" class="cal-src-chip cal-only-mobile" onclick="jumpCalToHour(8)">⏰ 08시</button>' +
      '<button type="button" class="cal-src-chip cal-only-mobile" onclick="jumpCalToHour(13)">⏰ 13시</button>' +
      '<button type="button" class="cal-src-chip cal-only-mobile ' + (STATE.calZoom === 'wide' ? 'on-task' : '') + '" onclick="STATE.calZoom=(STATE.calZoom===\'wide\'?\'normal\':\'wide\');render(true)">' + (STATE.calZoom === 'wide' ? '🔍 정밀확대중' : '🔍 10분확대') + '</button>'
    : '<button type="button" class="cal-src-chip cal-only-mobile" onclick="runCalendarSync()">🔄 캘린더동기화</button>';

  return '' +
    '<div class="cal-toolbar">' +
      '<div class="cal-nav-group">' +
        '<button type="button" class="btn btn-sm" onclick="shiftCalPeriod(-1)" aria-label="이전 기간">◀</button>' +
        '<label class="cal-title-picker-wrap" title="눌러서 원하는 날짜로 바로 이동">' +
          '<span class="cal-period-title tabular cal-hide-mobile">' + esc(periodTitleDesktop) + '</span>' +
          '<span class="cal-period-title tabular cal-only-mobile">' + esc(periodTitleMobile) + ' <span style="font-size:10px;opacity:0.6;">▾</span></span>' +
          '<input type="date" class="cal-title-date-overlay" aria-label="날짜 바로가기" value="' + esc(curYMD) + '" onchange="if(this.value){STATE.calDate=this.value;render(true);}">' +
        '</label>' +
        '<button type="button" class="btn btn-sm" onclick="shiftCalPeriod(1)" aria-label="다음 기간">▶</button>' +
        '<button type="button" class="btn btn-sm btn-soft" onclick="jumpCalToday()">오늘</button>' +
        '<input type="date" class="input cal-date-picker tabular cal-hide-mobile" aria-label="날짜 선택" value="' + esc(curYMD) + '" onchange="if(this.value){STATE.calDate=this.value;render(true);}">' +
      '</div>' +
      '<div class="seg-tabs cal-view-tabs">' +
        '<button type="button" id="btnCalViewMonth" class="' + (STATE.calView === 'month' ? 'active' : '') + '" onclick="setCalView(\'month\')"><span class="cal-hide-mobile">월간</span><span class="cal-only-mobile">월</span></button>' +
        '<button type="button" id="btnCalViewWeek" class="' + (STATE.calView === 'week' ? 'active' : '') + '" onclick="setCalView(\'week\')"><span class="cal-hide-mobile">주간</span><span class="cal-only-mobile">주</span></button>' +
        '<button type="button" id="btnCalViewDay" class="' + (STATE.calView === 'day' ? 'active' : '') + '" onclick="setCalView(\'day\')"><span class="cal-hide-mobile">일간 (10분)</span><span class="cal-only-mobile">일·10분</span></button>' +
      '</div>' +
    '</div>' +
    '<div class="cal-subbar">' +
      '<div class="chip-row">' +
        '<button type="button" class="cal-src-chip on-filter cal-only-mobile" onclick="openQuickCalCreateModal(\'' + esc(curYMD) + '\', \'\', \'\')">+ 추가</button>' +
        mobileFitChipHtml +
        '<button type="button" id="btnCalToggleArrows" class="cal-src-chip ' + (STATE.calShowAllArrows ? 'on-task' : '') + '" onclick="toggleCalShowAllArrows()" title="연속 일정 간의 흐름 화살표를 항상 표시하거나 호버 시에만 표시합니다">' +
          '<span class="cal-hide-mobile">' + esc(arrowBtnDesktop) + '</span>' +
          '<span class="cal-only-mobile">' + esc(arrowBtnMobile) + '</span>' +
        '</button>' +
        '<button type="button" id="btnCalLinkMode" class="cal-src-chip ' + (STATE.calLinkMode ? 'on-filter' : '') + '" onclick="toggleCalLinkMode()" title="두 일정을 클릭하여 선행 ➔ 후속 화살표로 연결합니다">' +
          '<span class="cal-hide-mobile">' + (STATE.calLinkMode ? '🔗 연결 모드중' : '🔗 일정 연결') + '</span>' +
          '<span class="cal-only-mobile">' + (STATE.calLinkMode ? '🔗 연결중' : '🔗 연결') + '</span>' +
        '</button>' +
        '<button type="button" class="cal-src-chip ' + (STATE.calSources.task ? 'on-task' : '') + '" onclick="toggleCalSource(\'task\')"><span class="cal-hide-mobile">📌 프로젝트 작업</span><span class="cal-only-mobile">📌 작업</span></button>' +
        '<button type="button" class="cal-src-chip ' + (STATE.calSources.misc ? 'on-misc' : '') + '" onclick="toggleCalSource(\'misc\')"><span class="cal-hide-mobile">🧰 잡무·구매기록</span><span class="cal-only-mobile">🧰 잡무</span></button>' +
        '<button type="button" class="cal-src-chip ' + (STATE.calSources.gcal ? 'on-gcal' : '') + '" onclick="toggleCalSource(\'gcal\')"><span class="cal-hide-mobile">📅 구글캘린더</span><span class="cal-only-mobile">📅 구글</span></button>' +
        '<button type="button" class="cal-src-chip ' + (STATE.calHideDone ? 'on-filter' : '') + '" onclick="STATE.calHideDone=!STATE.calHideDone;render(true)">' + (STATE.calHideDone ? '✓ 미완료만' : '완료포함') + '</button>' +
        '<button type="button" class="cal-src-chip ' + (STATE.calBacklogOpen ? 'on-misc' : '') + '" onclick="toggleCalBacklog()" title="미완료·시간 미지정 잡무/작업을 오른쪽에 띄워 캘린더로 드래그 배정합니다">' +
          '<span class="cal-hide-mobile">📌 대기·미배정 ' + getCalBacklogItems('untimed').length + '</span>' +
          '<span class="cal-only-mobile">📌 대기 ' + getCalBacklogItems('untimed').length + '</span>' +
        '</button>' +
        mobileTimeQuickChips +
      '</div>' +
      '<button type="button" class="btn btn-sm btn-primary cal-hide-mobile" onclick="openQuickCalCreateModal(\'' + esc(curYMD) + '\', \'\', \'\')">+ 일정 추가</button>' +
    '</div>' +
    linkBannerHtml +
    '<div class="cal-tip-strip">' +
      '<span>' + tipText + '</span>' +
      zoomControls +
    '</div>' +
    '<div class="cal-split-layout ' + (STATE.calBacklogOpen ? 'has-backlog' : '') + '">' +
      '<div style="min-width:0;">' + bodyHtml + '</div>' +
      (STATE.calBacklogOpen ? renderCalBacklogPanel() : '') +
    '</div>';
}

function getCalBacklogItems(filterOverride) {
  const d = STATE.data || {};
  const flt = filterOverride || STATE.calBacklogFilter || 'untimed';
  const q = (STATE.calBacklogSearch || '').trim().toLowerCase();
  const list = [];

  (d.miscList || []).forEach(function (m) {
    if (!m || m.status === '완료') return;
    const hasDate = Boolean(m.date);
    const hasTime = Boolean(cleanHHMM(m.startTime));
    if (flt === 'nodate' && hasDate) return;
    if (flt === 'untimed' && hasTime) return;
    if (flt === 'task') return;
    const title = firstLine(m.content || '') || m.id;
    const hay = (m.id + ' ' + (m.category || '') + ' ' + (m.content || '') + ' ' + (m.owner || '')).toLowerCase();
    if (q && hay.indexOf(q) === -1) return;
    list.push({
      uid: 'bl:misc:' + m.id,
      kind: 'misc',
      id: m.id,
      baseId: m.id,
      icon: '🧰',
      shortTitle: title,
      category: m.category || '잡무',
      status: m.status || '진행중',
      owner: m.owner || '',
      startDate: m.date || '',
      dueDate: m.date || '',
      isTimed: hasTime,
      startMins: hasTime ? timeToMins(m.startTime) : 0,
      endMins: hasTime ? timeToMins(m.endTime || minsToTime(Math.min(1440, timeToMins(m.startTime) + 60))) : 60,
      startTime: m.startTime || '',
      endTime: m.endTime || ''
    });
  });

  (d.tasks || []).forEach(function (t) {
    if (!t || t.status === '완료') return;
    const hasDate = Boolean(t.startDate || t.dueDate);
    const hasTime = Boolean(cleanHHMM(t.startTime));
    if (flt === 'nodate' && hasDate) return;
    if (flt === 'untimed' && hasTime) return;
    if (flt === 'misc') return;
    const hay = (t.id + ' ' + (t.projectId || '') + ' ' + (t.projectName || '') + ' ' + (t.name || '')).toLowerCase();
    if (q && hay.indexOf(q) === -1) return;
    list.push({
      uid: 'bl:task:' + t.id,
      kind: 'task',
      id: t.id,
      icon: '📌',
      shortTitle: t.name || t.id,
      category: t.projectId || 'WBS',
      status: (t.delayStatus === '지연' ? '지연' : (t.status || '진행중')),
      owner: '',
      startDate: t.startDate || t.dueDate || '',
      dueDate: t.dueDate || t.startDate || '',
      isTimed: hasTime,
      startMins: hasTime ? timeToMins(t.startTime) : 0,
      endMins: hasTime ? timeToMins(t.endTime || minsToTime(Math.min(1440, timeToMins(t.startTime) + 60))) : 60,
      startTime: t.startTime || '',
      endTime: t.endTime || ''
    });
  });

  // Sort: dateless first, then oldest/delayed first
  list.sort(function (a, b) {
    if (!a.startDate && b.startDate) return -1;
    if (a.startDate && !b.startDate) return 1;
    if (a.startDate !== b.startDate) return String(a.startDate).localeCompare(String(b.startDate));
    return a.kind === 'misc' ? -1 : 1;
  });
  return list;
}

function findCalBacklogItemByUid(uid) {
  if (!uid || String(uid).indexOf('bl:') !== 0) return null;
  const all = getCalBacklogItems('open');
  for (let i = 0; i < all.length; i++) {
    if (all[i].uid === uid) return all[i];
  }
  return null;
}

function buildCalBacklogListHtml() {
  const items = getCalBacklogItems();
  if (!items.length) {
    return '<div class="cal-backlog-empty">표시할 미배정·미완료 항목이 없습니다. 🎉</div>';
  }
  return items.map(function (it) {
    const isTask = it.kind === 'task';
    const timeTag = !it.startDate
      ? '<span class="cal-bl-tag danger">날짜미지정</span>'
      : (!it.isTimed ? '<span class="cal-bl-tag warn">시간미지정</span>' : '<span class="cal-bl-tag">' + esc(it.startTime) + '</span>');
    return '<div class="cal-backlog-item ' + (isTask ? 'is-task' : '') + '" draggable="false" data-cal-chip-uid="' + esc(it.uid) + '" data-cal-on-date="' + esc(it.startDate || '') + '" data-cal-backlog="1" title="캘린더로 드래그해 날짜·시간 배정 / 클릭하여 수정">' +
      '<div class="cal-bl-top">' +
        '<div class="cal-bl-badges">' +
          '<span class="cal-bl-tag">' + esc(it.icon + ' ' + it.category) + '</span>' +
          timeTag +
          (it.status === '지연' || it.status === '부품대기' ? '<span class="cal-bl-tag danger">' + esc(it.status) + '</span>' : '') +
        '</div>' +
        '<span class="cal-chip-grip" style="opacity:0.65;font-size:12px;" title="잡고 드래그">⠿</span>' +
      '</div>' +
      '<div class="cal-bl-title">' + esc(it.shortTitle) + '</div>' +
      '<div class="cal-bl-meta">' +
        '<span class="tabular">' + esc(it.startDate ? shortMD(it.startDate) : '미배정') + (it.owner ? ' · ' + it.owner : '') + '</span>' +
        '<span>' + esc(it.id) + '</span>' +
      '</div>' +
    '</div>';
  }).join('');
}

function updateCalBacklogListOnly() {
  const el = document.getElementById('calBacklogListBody');
  if (el) el.innerHTML = buildCalBacklogListHtml();
}

function toggleCalBacklog() {
  STATE.calBacklogOpen = !STATE.calBacklogOpen;
  try {
    localStorage.setItem(STORAGE_KEYS.CAL_BACKLOG, STATE.calBacklogOpen ? '1' : '0');
  } catch (e) {}
  render(true);
}

function setCalBacklogFilter(f) {
  STATE.calBacklogFilter = f;
  render(true);
}

function renderCalBacklogPanel() {
  const f = STATE.calBacklogFilter || 'untimed';
  const cntUntimed = getCalBacklogItems('untimed').length;
  const cntNodate = getCalBacklogItems('nodate').length;
  const cntOpen = getCalBacklogItems('open').length;
  const cntMisc = getCalBacklogItems('misc').length;
  const cntTask = getCalBacklogItems('task').length;

  return '<aside class="cal-backlog-panel" id="calBacklogPanel">' +
    '<div class="cal-backlog-hdr">' +
      '<div class="cal-backlog-title">📌 대기·미배정 <span class="sec-sub tabular">(' + cntUntimed + ' / 전체 ' + cntOpen + ')</span></div>' +
      '<div style="display:flex;gap:4px;">' +
        '<button type="button" class="btn btn-xs btn-soft" onclick="openMiscModal()">+ 잡무</button>' +
        '<button type="button" class="btn btn-xs" onclick="toggleCalBacklog()" title="패널 닫기">✕</button>' +
      '</div>' +
    '</div>' +
    '<div class="cal-backlog-filters">' +
      '<button type="button" class="cal-bl-chip ' + (f === 'untimed' ? 'active' : '') + '" onclick="setCalBacklogFilter(\'untimed\')">시간미지정 ' + cntUntimed + '</button>' +
      '<button type="button" class="cal-bl-chip ' + (f === 'nodate' ? 'active' : '') + '" onclick="setCalBacklogFilter(\'nodate\')">날짜없음 ' + cntNodate + '</button>' +
      '<button type="button" class="cal-bl-chip ' + (f === 'misc' ? 'active' : '') + '" onclick="setCalBacklogFilter(\'misc\')">잡무 ' + cntMisc + '</button>' +
      '<button type="button" class="cal-bl-chip ' + (f === 'task' ? 'active' : '') + '" onclick="setCalBacklogFilter(\'task\')">작업 ' + cntTask + '</button>' +
      '<button type="button" class="cal-bl-chip ' + (f === 'open' ? 'active' : '') + '" onclick="setCalBacklogFilter(\'open\')">전체 ' + cntOpen + '</button>' +
    '</div>' +
    '<div class="cal-backlog-search">' +
      '<input class="input" placeholder="잡무·작업 검색..." value="' + esc(STATE.calBacklogSearch) + '" oninput="STATE.calBacklogSearch=this.value;updateCalBacklogListOnly()">' +
    '</div>' +
    '<div class="cal-backlog-list" id="calBacklogListBody">' +
      buildCalBacklogListHtml() +
    '</div>' +
    '<div class="cal-backlog-hint">🖱️ 끌어다 월·주·일 캘린더 칸에 놓으면 날짜·시간 자동 배정!</div>' +
  '</aside>';
}

function renderDayChainNavPills(it, onDate) {
  if (STATE.calView !== 'day' || !it.chainTotal || it.chainTotal < 2) return '';
  let out = '';
  if (it.prevChainItem && it.prevChainItem.startDate !== onDate) {
    out += '<span class="cal-day-chain-nav tabular" data-jump-cal-date="' + esc(it.prevChainItem.startDate) + '" title="이전 연결 일정(' + esc(it.prevChainItem.startDate) + ')으로 이동">◀ ' + esc(shortMD(it.prevChainItem.startDate)) + '</span>';
  }
  if (it.nextChainItem && it.nextChainItem.startDate !== onDate) {
    out += '<span class="cal-day-chain-nav tabular" data-jump-cal-date="' + esc(it.nextChainItem.startDate) + '" title="다음 연결 일정(' + esc(it.nextChainItem.startDate) + ')으로 이동">' + esc(shortMD(it.nextChainItem.startDate)) + ' ▶</span>';
  }
  return out;
}

function renderCalChipHtml(it, onDate) {
  const multiSpan = it.startDate !== it.endDate;
  const timeBadge = it.isTimed
    ? '<span class="cal-chip-time tabular">' + esc(it.startTime + (it.endTime ? '~' + it.endTime : '')) + '</span>'
    : (multiSpan ? '<span class="cal-chip-time tabular">' + esc(shortMD(it.startDate) + '~' + shortMD(it.endDate)) + '</span>' : '');
  const hasChain = Boolean(it.chainTotal && it.chainTotal >= 2);
  const chainBadge = hasChain
    ? '<span class="cal-chain-pill tabular">🔗 ' + it.chainStep + '/' + it.chainTotal + '</span>'
    : '';
  const miniChainDot = hasChain ? '<span class="cal-mini-chain-dot" aria-hidden="true"></span>' : '';
  const dayNav = renderDayChainNavPills(it, onDate);
  const extraCls =
    (STATE.calLinkMode && STATE.calLinkSourceUid === it.uid ? ' cal-link-src' : '') +
    (STATE.calHoverChainId && it.chainId === STATE.calHoverChainId ? ' cal-chain-focus' : '');
  const fullLabel = it.kind === 'task' ? ('[' + it.badge + '] ' + it.shortTitle) : it.shortTitle;
  const compactLabel = it.mobileTitle || it.shortTitle;

  return '<div class="cal-chip ' + it.tone + extraCls + '" ' +
    'data-cal-chip-uid="' + esc(it.uid) + '" ' +
    'data-cal-on-date="' + esc(onDate) + '" ' +
    (it.chainId ? 'data-chain-id="' + esc(it.chainId) + '" ' : '') +
    'title="' + esc(it.icon + ' ' + it.title + (it.isTimed ? ' (' + it.startTime + '~' + it.endTime + ')' : '') + (hasChain ? ' [연속 ' + it.chainStep + '/' + it.chainTotal + '단계]' : '') + ' — 드래그하여 이동 / 클릭하여 상세·수정') + '">' +
      '<span class="cal-chip-grip" aria-hidden="true">⋮⋮</span>' +
      '<span class="cal-chip-ico">' + it.icon + '</span>' +
      chainBadge +
      timeBadge +
      miniChainDot +
      '<span class="cal-chip-txt cal-txt-full">' + esc(fullLabel) + '</span>' +
      '<span class="cal-chip-txt cal-txt-compact">' + esc(compactLabel) + '</span>' +
      dayNav +
    '</div>';
}

function renderMobileSelectedDayPanel(selYMD, allItems) {
  const dt = parseYMD(selYMD) || new Date();
  const isToday = selYMD === STATE.data.today;
  const dayItems = getItemsForDay(allItems, selYMD);
  const dateHeader = (dt.getMonth() + 1) + '월 ' + dt.getDate() + '일 (' + dowKr(selYMD) + ')';

  const cardsHtml = dayItems.length ? dayItems.map(function (it) {
    const timeLbl = it.isTimed
      ? (it.startTime + (it.endTime ? '~' + it.endTime : ''))
      : (it.startDate !== it.endDate ? (shortMD(it.startDate) + '~' + shortMD(it.endDate)) : '종일');
    const hasChain = Boolean(it.chainTotal && it.chainTotal >= 2);
    const isFocusedChain = hasChain && STATE.calHoverChainId === it.chainId;
    const clickExpr = STATE.calLinkMode
      ? 'handleCalLinkModeClick(\'' + esc(it.uid) + '\')'
      : 'openCalItemModal(\'' + esc(it.uid) + '\')';

    return '<div class="cal-mdp-card kind-' + esc(it.kind) + (it.isDone ? ' is-done' : '') + (STATE.calLinkMode && STATE.calLinkSourceUid === it.uid ? ' cal-link-src' : '') + '" onclick="' + clickExpr + '">' +
      '<span class="cal-mdp-time tabular">' + esc(timeLbl) + '</span>' +
      '<div class="cal-mdp-body">' +
        '<div class="cal-mdp-item-title" style="' + (it.isDone ? 'text-decoration:line-through;' : '') + '">' + it.icon + ' ' + esc(it.title) + '</div>' +
        '<div class="cal-mdp-meta">' +
          '<span class="pill ' + statusPillClass(it.status) + '">' + esc(it.status) + '</span>' +
          (it.sub ? '<span>' + esc(it.sub) + '</span>' : '') +
          (hasChain
            ? '<button type="button" class="btn btn-xs ' + (isFocusedChain ? 'btn-primary' : 'btn-soft') + ' tabular" style="padding:1px 7px;font-size:10.5px;" onclick="event.stopPropagation();focusChainOnMobile(\'' + esc(it.chainId) + '\')">🏹 연속 ' + it.chainStep + '/' + it.chainTotal + '단계</button>'
            : '') +
        '</div>' +
      '</div>' +
    '</div>';
  }).join('') : '<div class="empty-box" style="padding:14px 8px;font-size:12.5px;">선택한 날짜에 일정이 없습니다. 우측 상단 <strong>[+ 추가]</strong>로 새 일정을 등록하세요.</div>';

  return '<div class="cal-mobile-day-panel" id="calMobileDayPanel">' +
    '<div class="cal-mdp-head">' +
      '<div class="cal-mdp-title tabular">' +
        '<span>📅 ' + esc(dateHeader) + '</span>' +
        (isToday ? '<span class="pill pill-delay" style="font-size:10.5px;">오늘</span>' : '') +
        '<span class="pill pill-cat tabular" style="font-size:10.5px;">' + dayItems.length + '건</span>' +
      '</div>' +
      '<div style="display:flex;gap:5px;">' +
        '<button type="button" class="btn btn-xs btn-soft" onclick="openCalendarAtDate(\'' + esc(selYMD) + '\',\'day\')">⏱ 10분 시간표</button>' +
        '<button type="button" class="btn btn-xs btn-primary" onclick="openQuickCalCreateModal(\'' + esc(selYMD) + '\',\'\',\'\')">+ 추가</button>' +
      '</div>' +
    '</div>' +
    '<div class="cal-mdp-list">' + cardsHtml + '</div>' +
  '</div>';
}

function renderCalendarMonth(curObj, allItems) {
  const year = curObj.getFullYear();
  const month = curObj.getMonth();
  const selYMD = STATE.calDate || STATE.data.today;
  const firstDay = new Date(year, month, 1);
  const startYMD = addDays(toYMD(firstDay), -firstDay.getDay());
  const lastDay = new Date(year, month + 1, 0);
  const totalDaysNeeded = firstDay.getDay() + lastDay.getDate();
  const numWeeks = Math.ceil(totalDaysNeeded / 7);
  const cellCount = Math.max(35, numWeeks * 7);

  const dows = ['일', '월', '화', '수', '목', '금', '토'].map(function (lbl, idx) {
    const cls = idx === 0 ? ' sun' : (idx === 6 ? ' sat' : '');
    return '<div class="cal-dow-cell' + cls + '">' + lbl + '</div>';
  }).join('');

  const cells = [];
  for (let i = 0; i < cellCount; i++) {
    const ymd = addDays(startYMD, i);
    const dt = parseYMD(ymd);
    const isOther = dt.getMonth() !== month;
    const isToday = ymd === STATE.data.today;
    const isSelected = ymd === selYMD;
    const dow = dt.getDay();
    const numCls = dow === 0 ? ' sun' : (dow === 6 ? ' sat' : '');
    const dayItems = getItemsForDay(allItems, ymd);

    cells.push(
      '<div class="cal-day-cell' + (isOther ? ' other-month' : '') + (isToday ? ' is-today' : '') + (isSelected ? ' is-selected' : '') + '" data-cal-month-date="' + esc(ymd) + '">' +
        '<div class="cal-day-hdr">' +
          '<button type="button" class="cal-day-num tabular' + numCls + '" onclick="onCalDayNumClick(\'' + esc(ymd) + '\')" title="' + esc(ymd) + ' 선택 / 일간(10분) 시간표 보기">' +
            (dt.getDate() === 1 || i === 0 ? (dt.getMonth() + 1) + '/' + dt.getDate() : dt.getDate()) +
          '</button>' +
          '<button type="button" class="cal-day-add" onclick="openQuickCalCreateModal(\'' + esc(ymd) + '\',\'\',\'\')" title="' + esc(ymd) + '에 새 일정 추가">+</button>' +
        '</div>' +
        dayItems.map(function (it) { return renderCalChipHtml(it, ymd); }).join('') +
      '</div>'
    );
  }

  const stageCls = 'cal-month-inner' +
    (STATE.calMobileFit ? ' is-mobile-fit' : '') +
    (STATE.calLinkMode ? ' cal-link-mode' : '') +
    (STATE.calHoverChainId ? ' cal-has-focus' : '');

  return '' +
    '<div class="cal-month-scroll">' +
      '<div class="' + stageCls + '" id="calArrowStage">' +
        '<div class="cal-dow-row">' + dows + '</div>' +
        '<div class="cal-month-grid">' + cells.join('') + '</div>' +
        '<svg class="cal-arrow-svg" id="calArrowSvg" aria-hidden="true"></svg>' +
      '</div>' +
    '</div>' +
    renderMobileSelectedDayPanel(selYMD, allItems);
}

function renderDayQuickWeekStrip(curYMD, allItems) {
  const wDays = getWeekDaysSunToSat(curYMD);
  return '<div class="cal-day-weekstrip">' + wDays.map(function (ymd) {
    const dt = parseYMD(ymd);
    const dow = dt.getDay();
    const isToday = ymd === STATE.data.today;
    const isActive = ymd === curYMD;
    const dowCls = dow === 0 ? ' sun' : (dow === 6 ? ' sat' : '');
    const dItems = getItemsForDay(allItems, ymd);
    const hasTask = dItems.some(function (x) { return x.kind === 'task'; });
    const hasMisc = dItems.some(function (x) { return x.kind === 'misc'; });
    const hasGcal = dItems.some(function (x) { return x.kind === 'gcal'; });

    return '<button type="button" class="cal-ws-btn' + (isToday ? ' is-today' : '') + (isActive ? ' is-active' : '') + '" onclick="STATE.calDate=\'' + esc(ymd) + '\';render(true)">' +
      '<span class="cal-ws-dow' + dowCls + '">' + dowKr(ymd) + '</span>' +
      '<span class="cal-ws-num tabular">' + dt.getDate() + '</span>' +
      '<span class="cal-ws-dots">' +
        (hasTask ? '<span class="cal-ws-dot task"></span>' : '') +
        (hasMisc ? '<span class="cal-ws-dot misc"></span>' : '') +
        (hasGcal ? '<span class="cal-ws-dot gcal"></span>' : '') +
      '</span>' +
    '</button>';
  }).join('') + '</div>';
}

function renderCalendarTimeGrid(daysList, allItems) {
  const isDay = daysList.length === 1;
  const px10 = getCalPxPer10Min();
  const totalHeight = 144 * px10; // 24h * 6 (10-minute slots) = 144 slots
  const colTemplate = 'repeat(' + daysList.length + ', minmax(0, 1fr))';

  // Header Columns
  const colHeadersHtml = daysList.map(function (ymd) {
    const dt = parseYMD(ymd);
    const dow = dt.getDay();
    const isToday = ymd === STATE.data.today;
    const dowCls = dow === 0 ? ' sun' : (dow === 6 ? ' sat' : '');
    return '<div class="cal-tg-col-h' + (isToday ? ' is-today' : '') + '" onclick="openCalendarAtDate(\'' + esc(ymd) + '\',\'day\')" title="클릭하여 일간 10분 시간표로 보기">' +
      '<div class="cal-tg-col-dow' + dowCls + '">' + dowKr(ymd) + (isDay ? '요일' : '') + '</div>' +
      '<div class="cal-tg-col-date tabular">' + (isDay ? ymd : (dt.getMonth() + 1) + '/' + dt.getDate()) + (isToday && isDay ? ' · 오늘' : '') + '</div>' +
    '</div>';
  }).join('');

  // All-day / Untimed Row
  const allDayCellsHtml = daysList.map(function (ymd) {
    const untimed = getItemsForDay(allItems, ymd).filter(function (it) { return !it.isTimed; });
    return '<div class="cal-allday-cell" data-cal-allday-date="' + esc(ymd) + '">' +
      (untimed.length
        ? untimed.map(function (it) { return renderCalChipHtml(it, ymd); }).join('')
        : '<span class="cal-allday-empty">' + (isDay ? '종일 일정 없음 (시간표 블록을 위로 끌면 종일 전환)' : '-') + '</span>') +
    '</div>';
  }).join('');

  // Left Time Axis Marks (every 10 min in Day normal/wide, or 30/60 min in compact/week)
  const show10MinLabels = isDay && px10 >= 20;
  const show30MinLabels = px10 >= 14;
  const axisMarks = [];
  for (let slot = 0; slot <= 144; slot++) {
    const mins = slot * 10;
    const mod = mins % 60;
    const topPx = slot * px10;
    if (mod === 0) {
      if (slot === 0) continue;
      const lbl = slot === 144 ? '24:00' : minsToTime(mins);
      axisMarks.push('<div class="cal-axis-mark hour tabular" style="top:' + (slot === 144 ? topPx - 7 : topPx) + 'px;">' + lbl + '</div>');
    } else if (mod === 30 && show30MinLabels) {
      axisMarks.push('<div class="cal-axis-mark half tabular" style="top:' + topPx + 'px;">' + (show10MinLabels ? minsToTime(mins) : ':30') + '</div>');
    } else if (show10MinLabels) {
      axisMarks.push('<div class="cal-axis-mark ten tabular" style="top:' + topPx + 'px;">:' + String(mod).padStart(2, '0') + '</div>');
    }
  }

  // Horizontal 10-Minute Grid Lines inside each day track
  const slotLines = [];
  for (let slot = 0; slot < 144; slot++) {
    const mod = (slot * 10) % 60;
    const lineCls = mod === 0 ? 'hour' : (mod === 30 ? 'half' : 'ten');
    slotLines.push('<div class="cal-slot-line ' + lineCls + '" style="top:' + (slot * px10) + 'px;height:' + px10 + 'px;"></div>');
  }
  const slotLinesHtml = slotLines.join('');

  // Now Line position
  const now = new Date();
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const nowTopPx = (nowMins / 10) * px10;

  // Day Tracks with Positioned Timed Blocks
  const dayTracksHtml = daysList.map(function (ymd) {
    const isToday = ymd === STATE.data.today;
    const timed = getItemsForDay(allItems, ymd).filter(function (it) { return it.isTimed; });
    const laidOut = layoutTimedEventsForDay(timed);

    const blocksHtml = laidOut.map(function (entry) {
      const it = entry.item;
      const durMins = Math.max(10, it.endMins - it.startMins);
      const topPx = (it.startMins / 10) * px10;
      const heightPx = Math.max(px10, (durMins / 10) * px10);
      const colW = 100 / entry.totalCols;
      const leftPct = entry.colIdx * colW;
      const isCompact = heightPx < 38;
      const chainBadge = (it.chainTotal && it.chainTotal >= 2)
        ? ' <span class="cal-chain-pill tabular">🔗 ' + it.chainStep + '/' + it.chainTotal + '</span>'
        : '';
      const dayNav = renderDayChainNavPills(it, ymd);
      const extraCls =
        (STATE.calLinkMode && STATE.calLinkSourceUid === it.uid ? ' cal-link-src' : '') +
        (STATE.calHoverChainId && it.chainId === STATE.calHoverChainId ? ' cal-chain-focus' : '');

      return '<div class="cal-ev-block ' + it.tone + (isCompact ? ' compact' : '') + extraCls + '" ' +
        'data-cal-block-uid="' + esc(it.uid) + '" ' +
        'data-cal-on-date="' + esc(ymd) + '" ' +
        (it.chainId ? 'data-chain-id="' + esc(it.chainId) + '" ' : '') +
        'data-start-mins="' + it.startMins + '" ' +
        'data-end-mins="' + it.endMins + '" ' +
        'style="top:' + topPx + 'px;height:' + heightPx + 'px;left:calc(' + leftPct.toFixed(2) + '% + 2px);width:calc(' + colW.toFixed(2) + '% - 5px);" ' +
        'title="' + esc(it.icon + ' ' + it.title + ' (' + it.startTime + '~' + it.endTime + ', ' + formatDurationKr(durMins) + ')') + '">' +
          '<div class="cal-rz-handle top" data-rz-dir="top" title="상단 드래그: 시작시간 10분 단위 조절"><span class="cal-rz-bar"></span></div>' +
          '<div class="cal-ev-head tabular">' +
            '<span>' + it.icon + ' <span class="js-ev-time">' + esc(it.startTime + ' ~ ' + it.endTime) + '</span>' + chainBadge + '</span>' +
            '<span style="display:inline-flex;gap:4px;align-items:center;">' + dayNav + (!isCompact ? '<span style="opacity:0.75;">' + esc(formatDurationKr(durMins)) + '</span>' : '') + '</span>' +
          '</div>' +
          '<div class="cal-ev-title">' + esc(isDay ? it.title : (it.mobileTitle || it.shortTitle)) + '</div>' +
          (!isCompact && heightPx >= 62 && it.sub ? '<div class="cal-ev-sub">' + esc(it.sub) + '</div>' : '') +
          '<div class="cal-rz-handle bot" data-rz-dir="bot" title="하단 드래그: 종료시간 10분 단위 조절"><span class="cal-rz-bar"></span></div>' +
        '</div>';
    }).join('');

    return '<div class="cal-day-track' + (isToday ? ' is-today' : '') + '" ' +
      'data-cal-track-date="' + esc(ymd) + '" ' +
      'style="height:' + totalHeight + 'px;">' +
        slotLinesHtml +
        (isToday ? '<div class="cal-now-line" style="top:' + nowTopPx.toFixed(1) + 'px;" title="현재 시각"></div>' : '') +
        blocksHtml +
      '</div>';
  }).join('');

  const stageCls = 'cal-tg-inner ' + (isDay ? 'is-day' : ('is-week' + (STATE.calMobileFit ? ' is-mobile-fit' : ''))) +
    (STATE.calLinkMode ? ' cal-link-mode' : '') +
    (STATE.calHoverChainId ? ' cal-has-focus' : '');

  const weekStripHtml = isDay ? renderDayQuickWeekStrip(daysList[0], allItems) : '';

  return weekStripHtml +
    '<div class="cal-tg-shell">' +
      '<div class="cal-tg-xscroll">' +
        '<div class="' + stageCls + '" id="calArrowStage">' +
          '<div class="cal-tg-head">' +
            '<div class="cal-axis-gutter">시간<br>(10분)</div>' +
            '<div class="cal-tg-cols-hdr" style="grid-template-columns:' + colTemplate + ';">' + colHeadersHtml + '</div>' +
          '</div>' +
          '<div class="cal-allday-row">' +
            '<div class="cal-axis-gutter">종일</div>' +
            '<div class="cal-allday-cols" style="grid-template-columns:' + colTemplate + ';">' + allDayCellsHtml + '</div>' +
          '</div>' +
          '<div class="cal-tg-scroll" id="calTgScroll">' +
            '<div class="cal-tg-body" style="height:' + totalHeight + 'px;">' +
              '<div class="cal-axis-rail" style="height:' + totalHeight + 'px;">' + axisMarks.join('') + '</div>' +
              '<div class="cal-days-canvas" style="grid-template-columns:' + colTemplate + ';height:' + totalHeight + 'px;">' + dayTracksHtml + '</div>' +
            '</div>' +
          '</div>' +
          '<svg class="cal-arrow-svg" id="calArrowSvg" aria-hidden="true"></svg>' +
        '</div>' +
      '</div>' +
    '</div>';
}

let CAL_ARROW_RAF = null;
let CAL_STAGE_RO = null;

function scheduleDrawCalendarArrows() {
  if (CAL_ARROW_RAF) return;
  CAL_ARROW_RAF = requestAnimationFrame(function () {
    CAL_ARROW_RAF = null;
    drawCalendarArrows();
  });
}

function setHoveredChainId(chainId) {
  const nextId = chainId || '';
  if (STATE.calHoverChainId === nextId) return;
  STATE.calHoverChainId = nextId;
  const stage = document.getElementById('calArrowStage');
  if (stage) {
    stage.classList.toggle('cal-has-focus', Boolean(nextId));
    stage.querySelectorAll('[data-chain-id]').forEach(function (el) {
      el.classList.toggle('cal-chain-focus', Boolean(nextId) && el.getAttribute('data-chain-id') === nextId);
    });
  }
  drawCalendarArrows();
}

function computeCalArrowPath(fromR, toR, stageR) {
  const isCompact = stageR.width > 0 && stageR.width < 520;
  const fLeft = fromR.left - stageR.left;
  const fRight = fromR.right - stageR.left;
  const fTop = fromR.top - stageR.top;
  const fBot = fromR.bottom - stageR.top;
  const fxC = fLeft + fromR.width / 2;
  const fyC = fTop + fromR.height / 2;

  const tLeft = toR.left - stageR.left;
  const tRight = toR.right - stageR.left;
  const tTop = toR.top - stageR.top;
  const txC = tLeft + toR.width / 2;
  const tyC = tTop + toR.height / 2;

  const sameColThresh = Math.min(24, Math.max(9, fromR.width * 0.42));

  // Case 1: Same column / same day stacked vertically
  if (Math.abs(txC - fxC) < sameColThresh) {
    if (tTop >= fBot - 4) {
      const x1 = fxC, y1 = fBot - 1;
      const x2 = txC, y2 = tTop + 1;
      if (y2 - y1 < 16) {
        const sx = Math.max(fRight, tRight) + (isCompact ? 9 : 16);
        return 'M ' + (fRight - 1).toFixed(1) + ' ' + fyC.toFixed(1) +
               ' C ' + sx.toFixed(1) + ' ' + fyC.toFixed(1) + ', ' +
                       sx.toFixed(1) + ' ' + tyC.toFixed(1) + ', ' +
                       (tRight - 1).toFixed(1) + ' ' + tyC.toFixed(1);
      }
      const dy = Math.max(14, (y2 - y1) * 0.45);
      return 'M ' + x1.toFixed(1) + ' ' + y1.toFixed(1) +
             ' C ' + x1.toFixed(1) + ' ' + (y1 + dy).toFixed(1) + ', ' +
                     x2.toFixed(1) + ' ' + (y2 - dy).toFixed(1) + ', ' +
                     x2.toFixed(1) + ' ' + y2.toFixed(1);
    }
    const sxUp = Math.max(fRight, tRight) + (isCompact ? 9 : 16);
    return 'M ' + (fRight - 1).toFixed(1) + ' ' + fyC.toFixed(1) +
           ' C ' + sxUp.toFixed(1) + ' ' + fyC.toFixed(1) + ', ' +
                   sxUp.toFixed(1) + ' ' + tyC.toFixed(1) + ', ' +
                   (tRight - 1).toFixed(1) + ' ' + tyC.toFixed(1);
  }

  // Case 2: Same week row moving right (adjacent or skipping days)
  if (txC > fxC && Math.abs(tyC - fyC) < (isCompact ? 24 : 34)) {
    const gap = tLeft - fRight;
    const isAdjacent = (txC - fxC) < Math.max(fromR.width, toR.width) * 1.48;
    if (isAdjacent && gap >= -5) {
      const x1 = fRight - (isCompact ? 1.5 : 3), y1 = fyC;
      const x2 = tLeft + (isCompact ? 1 : 2), y2 = tyC;
      const mx = (x1 + x2) / 2;
      const my = Math.min(y1, y2) - (isCompact ? 6.5 : 11);
      return 'M ' + x1.toFixed(1) + ' ' + y1.toFixed(1) +
             ' Q ' + mx.toFixed(1) + ' ' + my.toFixed(1) + ', ' +
                     x2.toFixed(1) + ' ' + y2.toFixed(1);
    }
    // Arch cleanly above intermediate day chips
    const x1 = fxC + Math.min(20, fromR.width * 0.18), y1 = fTop + 1;
    const x2 = txC - Math.min(20, toR.width * 0.18), y2 = tTop + 1;
    const archY = Math.min(y1, y2) - (isCompact ? 13 : 22);
    return 'M ' + x1.toFixed(1) + ' ' + y1.toFixed(1) +
           ' C ' + x1.toFixed(1) + ' ' + archY.toFixed(1) + ', ' +
                   x2.toFixed(1) + ' ' + archY.toFixed(1) + ', ' +
                   x2.toFixed(1) + ' ' + y2.toFixed(1);
  }

  // Case 3: Target is to the right on a different vertical level (e.g. Week time grid)
  if (txC > fxC && tLeft >= fRight - 6) {
    const x1 = fRight - 2, y1 = fyC;
    const x2 = tLeft + 2, y2 = tyC;
    const dx = Math.max(isCompact ? 14 : 24, (x2 - x1) * 0.48);
    return 'M ' + x1.toFixed(1) + ' ' + y1.toFixed(1) +
           ' C ' + (x1 + dx).toFixed(1) + ' ' + y1.toFixed(1) + ', ' +
                   (x2 - dx).toFixed(1) + ' ' + y2.toFixed(1) + ', ' +
                   x2.toFixed(1) + ' ' + y2.toFixed(1);
  }

  // Case 4: Next week row wrap (e.g. Fri 12/11 on row 2 -> Mon 12/14 on row 3)
  if (tyC >= fyC) {
    const x1 = fxC, y1 = fBot - 1;
    const x2 = txC, y2 = tTop + 1;
    const dy = Math.max(isCompact ? 16 : 26, Math.abs(y2 - y1) * 0.48);
    return 'M ' + x1.toFixed(1) + ' ' + y1.toFixed(1) +
           ' C ' + x1.toFixed(1) + ' ' + (y1 + dy).toFixed(1) + ', ' +
                   x2.toFixed(1) + ' ' + (y2 - dy).toFixed(1) + ', ' +
                   x2.toFixed(1) + ' ' + y2.toFixed(1);
  }

  // Fallback curve
  const x1 = fLeft + 2, y1 = fyC;
  const x2 = tRight - 2, y2 = tyC;
  const dx = Math.max(isCompact ? 16 : 26, Math.abs(x1 - x2) * 0.42);
  return 'M ' + x1.toFixed(1) + ' ' + y1.toFixed(1) +
         ' C ' + (x1 - dx).toFixed(1) + ' ' + y1.toFixed(1) + ', ' +
                 (x2 + dx).toFixed(1) + ' ' + y2.toFixed(1) + ', ' +
                 x2.toFixed(1) + ' ' + y2.toFixed(1);
}

function drawCalendarArrows() {
  const stage = document.getElementById('calArrowStage');
  const svg = document.getElementById('calArrowSvg');
  if (!stage || !svg) return;

  const showAll = Boolean(STATE.calShowAllArrows || STATE.calLinkMode);
  const focusChain = STATE.calHoverChainId || '';
  if (!showAll && !focusChain) {
    svg.innerHTML = '';
    return;
  }

  const edges = (STATE._calActiveEdges || []).filter(function (e) {
    return showAll || (focusChain && e.chainId === focusChain);
  });
  if (!edges.length) {
    svg.innerHTML = '';
    return;
  }

  const stageRect = stage.getBoundingClientRect();
  if (stageRect.width < 10 || stageRect.height < 10) return;

  const isCompact = stageRect.width < 520;
  svg.setAttribute('viewBox', '0 0 ' + Math.round(stageRect.width) + ' ' + Math.round(stageRect.height));

  const nodesByUid = {};
  stage.querySelectorAll('[data-cal-block-uid], [data-cal-chip-uid]').forEach(function (el) {
    const u = el.getAttribute('data-cal-block-uid') || el.getAttribute('data-cal-chip-uid');
    if (!u) return;
    if (!nodesByUid[u]) nodesByUid[u] = [];
    nodesByUid[u].push(el);
  });

  const tgScroll = document.getElementById('calTgScroll');
  const scRect = tgScroll ? tgScroll.getBoundingClientRect() : null;
  function isNodeVisibleInScroll(el, r) {
    if (!tgScroll || !scRect || !tgScroll.contains(el)) return true;
    return r.bottom > scRect.top + 4 && r.top < scRect.bottom - 4;
  }

  const haloW = isCompact ? '3.6' : '5.5';
  const strokeWBase = isCompact ? '1.8' : '2.35';
  const strokeWFocus = isCompact ? '2.15' : '2.8';

  const paths = [];
  edges.forEach(function (edge) {
    const fList = nodesByUid[edge.fromUid];
    const tList = nodesByUid[edge.toUid];
    if (!fList || !fList.length || !tList || !tList.length) return;
    const fromEl = fList[fList.length - 1];
    const toEl = tList[0];
    if (!fromEl || !toEl || fromEl === toEl) return;

    const fromR = fromEl.getBoundingClientRect();
    const toR = toEl.getBoundingClientRect();
    if (fromR.width < 2 || toR.width < 2) return;
    if (!isNodeVisibleInScroll(fromEl, fromR) || !isNodeVisibleInScroll(toEl, toR)) return;

    const dPath = computeCalArrowPath(fromR, toR, stageRect);
    const isFocused = Boolean(focusChain && edge.chainId === focusChain);
    const opacity = (focusChain && !isFocused) ? '0.28' : (isFocused ? '1' : '0.86');
    const stroke = isFocused ? '#1d4ed8' : '#2563eb';
    const marker = isFocused ? 'url(#calArrowHeadFocus)' : 'url(#calArrowHeadBase)';
    const sw = isFocused ? strokeWFocus : strokeWBase;

    paths.push(
      '<path class="cal-arrow-halo" d="' + dPath + '" style="stroke-width:' + haloW + ';opacity:' + opacity + ';"></path>' +
      '<path class="cal-arrow-path' + (isFocused ? ' is-focused' : '') + '" ' +
        'data-edge-from="' + esc(edge.fromUid) + '" data-edge-to="' + esc(edge.toUid) + '" ' +
        'd="' + dPath + '" stroke="' + stroke + '" marker-end="' + marker + '" style="stroke-width:' + sw + ';opacity:' + opacity + ';"></path>'
    );
  });

  if (!paths.length) {
    svg.innerHTML = '';
    return;
  }

  const mwBase = isCompact ? '5.2' : '6.5';
  const mwFocus = isCompact ? '5.6' : '7';
  const defs =
    '<defs>' +
      '<marker id="calArrowHeadBase" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="' + mwBase + '" markerHeight="' + mwBase + '" orient="auto-start-reverse">' +
        '<path d="M 0 1.2 L 9 5 L 0 8.8 z" fill="#2563eb"></path>' +
      '</marker>' +
      '<marker id="calArrowHeadFocus" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="' + mwFocus + '" markerHeight="' + mwFocus + '" orient="auto-start-reverse">' +
        '<path d="M 0 1 L 9.5 5 L 0 9 z" fill="#1d4ed8"></path>' +
      '</marker>' +
    '</defs>';

  svg.innerHTML = defs + paths.join('');
}

function afterCalendarRender(preserveScroll) {
  if (CAL_STAGE_RO) {
    try { CAL_STAGE_RO.disconnect(); } catch (e) {}
    CAL_STAGE_RO = null;
  }
  const stage = document.getElementById('calArrowStage');
  if (stage && typeof ResizeObserver !== 'undefined') {
    CAL_STAGE_RO = new ResizeObserver(function () {
      scheduleDrawCalendarArrows();
    });
    CAL_STAGE_RO.observe(stage);
  }

  const sc = document.getElementById('calTgScroll');
  if (sc) {
    if (preserveScroll && STATE.calScrollTop !== null && !STATE.calNeedsAutoScroll) {
      sc.scrollTop = STATE.calScrollTop;
    } else {
      // Auto-scroll to 07:40 (or earliest timed event - 30m) so work hours appear right away
      const px10 = getCalPxPer10Min();
      let targetSlot = 46; // 07:40
      const allTimed = getUnifiedCalItems(false).filter(function (it) {
        return it.isTimed && it.startDate <= (STATE.calDate || STATE.data.today) && it.endDate >= (STATE.calDate || STATE.data.today);
      });
      if (allTimed.length) {
        const earliestMin = Math.min.apply(null, allTimed.map(function (it) { return it.startMins; }));
        targetSlot = Math.max(0, Math.floor((earliestMin - 30) / 10));
      }
      sc.scrollTop = targetSlot * px10;
      STATE.calNeedsAutoScroll = false;
      STATE.calScrollTop = sc.scrollTop;
    }
    sc.addEventListener('scroll', function () {
      STATE.calScrollTop = sc.scrollTop;
      scheduleDrawCalendarArrows();
    }, { passive: true });
  }
  drawCalendarArrows();
  scheduleDrawCalendarArrows();
}

/* ==========================================================================
   5B. Unified Pointer Drag, 10-Min Resize & Empty-Slot Creation Engine
   ========================================================================== */
let CAL_DRAG = null;

function findCalItemByUid(uid) {
  if (uid && String(uid).indexOf('bl:') === 0) {
    return findCalBacklogItemByUid(uid);
  }
  const all = getUnifiedCalItems(false);
  for (let i = 0; i < all.length; i++) {
    if (all[i].uid === uid) return all[i];
  }
  const allUnfiltered = getUnifiedCalItems(true);
  for (let j = 0; j < allUnfiltered.length; j++) {
    if (allUnfiltered[j].uid === uid) return allUnfiltered[j];
  }
  return null;
}

function showCalGhost(x, y, line1, line2) {
  const g = document.getElementById('calDragGhost');
  if (!g) return;
  g.innerHTML = esc(line1) + (line2 ? '<span class="ghost-sub tabular">' + esc(line2) + '</span>' : '');
  g.style.left = Math.min(window.innerWidth - 260, Math.max(8, x + 14)) + 'px';
  g.style.top = Math.min(window.innerHeight - 64, Math.max(8, y + 14)) + 'px';
  g.classList.remove('hidden');
}

function hideCalGhost() {
  const g = document.getElementById('calDragGhost');
  if (g) g.classList.add('hidden');
}

function clearCalHighlights() {
  document.querySelectorAll('.cal-drop-over').forEach(function (el) { el.classList.remove('cal-drop-over'); });
  document.querySelectorAll('.dragging-src').forEach(function (el) { el.classList.remove('dragging-src'); });
  document.querySelectorAll('.is-active-drag').forEach(function (el) { el.classList.remove('is-active-drag'); });
  document.querySelectorAll('.cal-slot-preview').forEach(function (el) { el.remove(); });
}

function renderSlotPreview(trackEl, sMins, eMins, labelText) {
  document.querySelectorAll('.cal-slot-preview').forEach(function (el) { el.remove(); });
  if (!trackEl) return;
  const px10 = getCalPxPer10Min();
  const topPx = (sMins / 10) * px10;
  const heightPx = Math.max(px10, ((eMins - sMins) / 10) * px10);
  const div = document.createElement('div');
  div.className = 'cal-slot-preview tabular';
  div.style.top = topPx + 'px';
  div.style.height = heightPx + 'px';
  div.textContent = labelText;
  trackEl.appendChild(div);
}

function autoScrollTimeGridOnDrag(clientY) {
  const sc = document.getElementById('calTgScroll');
  if (!sc) return;
  const rect = sc.getBoundingClientRect();
  if (clientY < rect.top + 38 && clientY > rect.top - 30) {
    sc.scrollTop -= 14;
  } else if (clientY > rect.bottom - 38 && clientY < rect.bottom + 30) {
    sc.scrollTop += 14;
  }
}

function openCalItemModal(uid) {
  const parts = String(uid || '').split(':');
  const kind = parts[0];
  const rawRest = parts.slice(1).join(':');
  const atIdx = rawRest.indexOf('@');
  const id = atIdx === -1 ? rawRest : rawRest.slice(0, atIdx);
  const stepDate = atIdx === -1 ? '' : rawRest.slice(atIdx + 1);
  if (kind === 'task') openTaskModal(id);
  else if (kind === 'misc') openMiscModal(id, null, stepDate);
  else if (kind === 'gcal') openGcalModal(id);
}

function handleCalItemClickAction(uid, onDate) {
  if (uid && String(uid).indexOf('bl:') === 0) {
    const bit = findCalBacklogItemByUid(uid);
    if (bit) {
      if (bit.kind === 'misc') openMiscModal(bit.id);
      else if (bit.kind === 'task') openTaskModal(bit.id);
    }
    return;
  }
  if (STATE.calLinkMode) {
    handleCalLinkModeClick(uid);
    return;
  }
  // On mobile fit Month View, first tap on a different date selects that date & spotlights its chain arrows
  if (isMobileCalViewport() && STATE.calMobileFit && STATE.calView === 'month' && onDate) {
    const curSel = STATE.calDate || STATE.data.today;
    if (onDate !== curSel) {
      const it = findCalItemByUid(uid);
      selectCalMonthDay(onDate, it && it.chainId ? it.chainId : '');
      return;
    }
  }
  openCalItemModal(uid);
}

function applyOptimisticScheduleUpdate(item, next) {
  // next: { date, deltaDays, startTime, endTime, allDay }
  if (!STATE.data || !item) return null;

  if (item.kind === 'task') {
    const t = STATE.data.tasks.find(function (x) { return x.id === item.id; });
    if (!t) return null;
    const origS = t.startDate || t.dueDate;
    const origE = t.dueDate || t.startDate || origS;
    let newS = origS, newE = origE;
    if (!origS && next.date) {
      newS = next.date;
      newE = next.date;
    } else if (typeof next.deltaDays === 'number' && next.deltaDays !== 0 && origS) {
      newS = addDays(origS, next.deltaDays);
      newE = addDays(origE, next.deltaDays);
    } else if (next.date) {
      const span = origS ? Math.max(0, diffDays(origE, origS)) : 0;
      newS = next.date;
      newE = addDays(next.date, span);
    }
    t.startDate = newS;
    t.dueDate = newE;
    if (next.allDay) {
      t.startTime = '';
      t.endTime = '';
    } else if (next.startTime !== undefined) {
      t.startTime = next.startTime;
      t.endTime = next.endTime;
    }
    if (t.status !== '완료') {
      t.delayStatus = (t.dueDate && t.dueDate < STATE.data.today) ? '지연' : '정상';
    }
    return {
      kind: 'task',
      id: t.id,
      startDate: t.startDate,
      dueDate: t.dueDate,
      startTime: t.startTime,
      endTime: t.endTime,
      allDay: !t.startTime
    };
  }

  if (item.kind === 'misc') {
    const m = STATE.data.miscList.find(function (x) { return x.id === (item.baseId || item.id); });
    if (!m) return null;
    if (item.isInlineStep) {
      const mutRes = mutateMiscInlineStepInRecord(m, item, next);
      if (!mutRes || mutRes.aborted) return null;
      return {
        kind: 'misc-inline',
        id: m.id
      };
    }
    if (next.date) m.date = next.date;
    else if (typeof next.deltaDays === 'number' && next.deltaDays !== 0) m.date = addDays(m.date, next.deltaDays);
    if (next.allDay) {
      m.startTime = '';
      m.endTime = '';
    } else if (next.startTime !== undefined) {
      m.startTime = next.startTime;
      m.endTime = next.endTime;
    }
    return {
      kind: 'misc',
      id: m.id,
      date: m.date,
      startTime: m.startTime,
      endTime: m.startTime ? m.endTime : '',
      allDay: !m.startTime
    };
  }

  if (item.kind === 'gcal') {
    const ev = STATE.data.gcalEvents.find(function (x) { return x.id === item.id; });
    if (!ev) return null;
    if (next.date) ev.date = next.date;
    else if (typeof next.deltaDays === 'number' && next.deltaDays !== 0) ev.date = addDays(ev.date, next.deltaDays);
    if (next.allDay) {
      ev.startTime = '종일';
      ev.endTime = '';
    } else if (next.startTime !== undefined) {
      ev.startTime = next.startTime;
      ev.endTime = next.endTime;
    }
    return {
      kind: 'gcal',
      id: ev.id,
      date: ev.date,
      startTime: next.allDay ? '' : cleanHHMM(ev.startTime),
      endTime: next.allDay ? '' : cleanHHMM(ev.endTime),
      allDay: Boolean(next.allDay || !cleanHHMM(ev.startTime))
    };
  }
  return null;
}

function persistScheduleChange(changePayload) {
  if (!changePayload) {
    render(true);
    return;
  }
  commitLocalOptimisticRender();
  if (changePayload.kind === 'misc-inline') {
    enqueueSyncOp(
      'misc:' + changePayload.id,
      'saveMisc',
      buildSaveMiscPayloadFromState(changePayload.id, false)
    );
    return;
  }
  enqueueSyncOp(
    changePayload.kind + ':' + changePayload.id,
    'updateSchedule',
    Object.assign({ fast: true }, changePayload)
  );
}

function isInsideOverlayOrPanel(target) {
  return Boolean(target && target.closest && target.closest('#modalRoot, #modalSettings, #authOverlay, #lightboxRoot, #calMobileDayPanel'));
}

(function attachCalendarPointerEngine() {
  window.addEventListener('resize', function () {
    if (STATE.tab === 'calendar') scheduleDrawCalendarArrows();
  });

  // Prevent mobile browser from canceling an activated long-press drag while keeping normal vertical scrolling 60fps
  document.addEventListener('touchmove', function (e) {
    if (CAL_DRAG && CAL_DRAG.mode !== 'touch-pending' && CAL_DRAG.mode !== 'cell-tap') {
      if (e.cancelable) e.preventDefault();
    }
  }, { passive: false });

  document.addEventListener('pointerover', function (e) {
    if (STATE.tab !== 'calendar' || CAL_DRAG || e.pointerType === 'touch') return;
    if (isInsideOverlayOrPanel(e.target)) return;
    const node = e.target && e.target.closest ? e.target.closest('[data-chain-id]') : null;
    const cid = node ? (node.getAttribute('data-chain-id') || '') : '';
    if (cid !== STATE.calHoverChainId) {
      setHoveredChainId(cid);
    }
  });

  document.addEventListener('pointerdown', function (e) {
    if (STATE.tab !== 'calendar' || !STATE.data) return;
    if (e.button && e.button !== 0) return;
    if (isInsideOverlayOrPanel(e.target)) return;

    const jumpPill = e.target.closest('[data-jump-cal-date]');
    if (jumpPill) {
      e.preventDefault();
      e.stopPropagation();
      const jDate = jumpPill.getAttribute('data-jump-cal-date');
      if (jDate) {
        STATE.calDate = jDate;
        render(true);
      }
      return;
    }

    const rzHandle = e.target.closest('.cal-rz-handle');
    const evBlock = e.target.closest('[data-cal-block-uid]');
    const chipEl = e.target.closest('[data-cal-chip-uid]');
    const trackEl = e.target.closest('[data-cal-track-date]');
    const monthCellEl = e.target.closest('[data-cal-month-date]');

    // Ignore clicks on buttons/inputs inside cells
    if (!rzHandle && !evBlock && !chipEl && e.target.closest('button, input, select, a, label')) return;

    // In direct click-to-link mode, disable resize/slot-create and treat chip/block clicks cleanly
    if (STATE.calLinkMode && (evBlock || chipEl)) {
      e.preventDefault();
      e.stopPropagation();
      const targetUid = evBlock
        ? evBlock.getAttribute('data-cal-block-uid')
        : chipEl.getAttribute('data-cal-chip-uid');
      handleCalLinkModeClick(targetUid);
      return;
    }

    const isTouch = e.pointerType === 'touch';

    // 1) Top / Bottom 10-Minute Resize Handle on Timed Block
    if (rzHandle && evBlock) {
      e.preventDefault();
      e.stopPropagation();
      const uid = evBlock.getAttribute('data-cal-block-uid');
      const item = findCalItemByUid(uid);
      if (!item) return;
      const onDate = evBlock.getAttribute('data-cal-on-date');
      const dir = rzHandle.getAttribute('data-rz-dir'); // 'top' | 'bot'
      CAL_DRAG = {
        mode: dir === 'top' ? 'resize-top' : 'resize-bot',
        uid: uid,
        item: item,
        el: evBlock,
        trackEl: evBlock.closest('[data-cal-track-date]'),
        originDate: onDate,
        targetDate: onDate,
        origStart: item.startMins,
        origEnd: item.endMins,
        curStart: item.startMins,
        curEnd: item.endMins,
        startX: e.clientX,
        startY: e.clientY,
        moved: true
      };
      evBlock.classList.add('is-active-drag');
      return;
    }

    // 2) Timed Block Body Move (10-Minute Snap + Cross-Day Move + Drop to All-Day)
    if (evBlock) {
      const uid = evBlock.getAttribute('data-cal-block-uid');
      const item = findCalItemByUid(uid);
      if (!item) return;
      const onDate = evBlock.getAttribute('data-cal-on-date');
      const rect = evBlock.getBoundingClientRect();
      const px10 = getCalPxPer10Min();
      const grabOffsetMins = ((e.clientY - rect.top) / px10) * 10;

      const initBlockDrag = function () {
        CAL_DRAG = {
          mode: 'block-move',
          uid: uid,
          item: item,
          el: evBlock,
          originDate: onDate,
          targetDate: onDate,
          origStart: item.startMins,
          origEnd: item.endMins,
          duration: Math.max(10, item.endMins - item.startMins),
          curStart: item.startMins,
          curEnd: item.endMins,
          dropAllDay: false,
          grabOffsetMins: grabOffsetMins,
          startX: e.clientX,
          startY: e.clientY,
          moved: false
        };
      };

      if (isTouch) {
        const startX = e.clientX, startY = e.clientY;
        const holdTimer = setTimeout(function () {
          initBlockDrag();
          CAL_DRAG.moved = true;
          evBlock.classList.add('is-active-drag');
          showCalGhost(startX, startY, item.icon + ' ' + item.shortTitle, item.startTime + ' ~ ' + item.endTime + ' (드래그 이동중)');
        }, 210);
        CAL_DRAG = { mode: 'touch-pending', holdTimer: holdTimer, uid: uid, originDate: onDate, startX: startX, startY: startY };
      } else {
        e.preventDefault();
        initBlockDrag();
      }
      return;
    }

    // 3) Schedule Chip Drag (Month View Cell -> Cell, or All-Day Tray -> Time Grid / Day)
    if (chipEl) {
      const uid = chipEl.getAttribute('data-cal-chip-uid');
      const item = findCalItemByUid(uid);
      if (!item) return;
      const onDate = chipEl.getAttribute('data-cal-on-date');
      const touchedGrip = Boolean(e.target.closest('.cal-chip-grip'));

      const startChipDrag = function () {
        CAL_DRAG = {
          mode: 'chip-drag',
          uid: uid,
          item: item,
          el: chipEl,
          originDate: onDate,
          targetDate: null,
          targetMode: null, // 'month' | 'allday' | 'track'
          curStart: null,
          curEnd: null,
          startX: e.clientX,
          startY: e.clientY,
          moved: false
        };
      };

      if (isTouch && !touchedGrip) {
        const sx = e.clientX, sy = e.clientY;
        const holdTimer = setTimeout(function () {
          startChipDrag();
          CAL_DRAG.moved = true;
          chipEl.classList.add('dragging-src');
          showCalGhost(sx, sy, item.icon + ' ' + item.shortTitle, '원하는 날짜·시간으로 이동');
        }, 220);
        CAL_DRAG = { mode: 'touch-pending', holdTimer: holdTimer, uid: uid, originDate: onDate, startX: sx, startY: sy };
      } else {
        e.preventDefault();
        startChipDrag();
      }
      return;
    }

    // 4) Empty Month Cell Tap (selects date for Mobile Split Panel & spotlights chain arrows)
    if (monthCellEl) {
      CAL_DRAG = {
        mode: 'cell-tap',
        targetDate: monthCellEl.getAttribute('data-cal-month-date'),
        startX: e.clientX,
        startY: e.clientY,
        moved: false
      };
      return;
    }

    // 5) Empty Time-Track Drag to Create New 10-Minute Schedule (Mouse)
    if (trackEl && !isTouch) {
      e.preventDefault();
      const onDate = trackEl.getAttribute('data-cal-track-date');
      const rect = trackEl.getBoundingClientRect();
      const px10 = getCalPxPer10Min();
      const anchorSlot = Math.max(0, Math.min(143, Math.floor((e.clientY - rect.top) / px10)));
      const anchorMins = anchorSlot * 10;
      CAL_DRAG = {
        mode: 'slot-create',
        trackEl: trackEl,
        targetDate: onDate,
        anchorMins: anchorMins,
        curStart: anchorMins,
        curEnd: Math.min(1440, anchorMins + 30),
        startX: e.clientX,
        startY: e.clientY,
        moved: false
      };
    }
  });

  document.addEventListener('pointermove', function (e) {
    if (!CAL_DRAG) return;

    if (CAL_DRAG.mode === 'touch-pending' || CAL_DRAG.mode === 'cell-tap') {
      if (Math.hypot(e.clientX - CAL_DRAG.startX, e.clientY - CAL_DRAG.startY) > 8) {
        if (CAL_DRAG.holdTimer) clearTimeout(CAL_DRAG.holdTimer);
        CAL_DRAG = null;
      }
      return;
    }

    const dist = Math.hypot(e.clientX - CAL_DRAG.startX, e.clientY - CAL_DRAG.startY);
    if (!CAL_DRAG.moved && dist < 5) return;
    CAL_DRAG.moved = true;

    const px10 = getCalPxPer10Min();

    // A) Resize Top or Bottom in 10-Minute Increments
    if (CAL_DRAG.mode === 'resize-top' || CAL_DRAG.mode === 'resize-bot') {
      e.preventDefault();
      autoScrollTimeGridOnDrag(e.clientY);
      const rect = CAL_DRAG.trackEl.getBoundingClientRect();
      const cursorMins = snap10(((e.clientY - rect.top) / px10) * 10);
      if (CAL_DRAG.mode === 'resize-top') {
        CAL_DRAG.curStart = Math.max(0, Math.min(CAL_DRAG.origEnd - 10, cursorMins));
        CAL_DRAG.curEnd = CAL_DRAG.origEnd;
      } else {
        CAL_DRAG.curStart = CAL_DRAG.origStart;
        CAL_DRAG.curEnd = Math.min(1440, Math.max(CAL_DRAG.origStart + 10, cursorMins));
      }
      const dur = CAL_DRAG.curEnd - CAL_DRAG.curStart;
      CAL_DRAG.el.style.top = ((CAL_DRAG.curStart / 10) * px10) + 'px';
      CAL_DRAG.el.style.height = Math.max(px10, (dur / 10) * px10) + 'px';
      const timeSpan = CAL_DRAG.el.querySelector('.js-ev-time');
      const rangeStr = minsToTime(CAL_DRAG.curStart) + ' ~ ' + minsToTime(CAL_DRAG.curEnd);
      if (timeSpan) timeSpan.textContent = rangeStr;
      showCalGhost(e.clientX, e.clientY, '⏱ ' + rangeStr + ' (' + formatDurationKr(dur) + ')', CAL_DRAG.item.shortTitle);
      scheduleDrawCalendarArrows();
      return;
    }

    // B) Timed Block Move (10-Min Snap + Cross-Day + Drop onto All-Day Tray)
    if (CAL_DRAG.mode === 'block-move') {
      e.preventDefault();
      autoScrollTimeGridOnDrag(e.clientY);
      CAL_DRAG.el.classList.add('is-active-drag');
      document.querySelectorAll('.cal-drop-over').forEach(function (el) { el.classList.remove('cal-drop-over'); });
      document.querySelectorAll('.cal-slot-preview').forEach(function (el) { el.remove(); });

      // Temporarily ignore pointer events on dragged block to hit-test underneath
      const prevPE = CAL_DRAG.el.style.pointerEvents;
      CAL_DRAG.el.style.pointerEvents = 'none';
      const hitEl = document.elementFromPoint(e.clientX, e.clientY);
      CAL_DRAG.el.style.pointerEvents = prevPE;

      const alldayCell = hitEl ? hitEl.closest('[data-cal-allday-date]') : null;
      if (alldayCell) {
        alldayCell.classList.add('cal-drop-over');
        CAL_DRAG.dropAllDay = true;
        CAL_DRAG.targetDate = alldayCell.getAttribute('data-cal-allday-date');
        showCalGhost(e.clientX, e.clientY, CAL_DRAG.item.icon + ' ' + CAL_DRAG.item.shortTitle, '📌 ' + CAL_DRAG.targetDate + ' · 종일(시간 해제)');
        return;
      }

      CAL_DRAG.dropAllDay = false;
      const overTrack = (hitEl ? hitEl.closest('[data-cal-track-date]') : null) || CAL_DRAG.el.closest('[data-cal-track-date]');
      if (!overTrack) return;

      const tDate = overTrack.getAttribute('data-cal-track-date');
      CAL_DRAG.targetDate = tDate;
      const rect = overTrack.getBoundingClientRect();
      const rawStart = ((e.clientY - rect.top) / px10) * 10 - CAL_DRAG.grabOffsetMins;
      const newStart = Math.max(0, Math.min(1440 - CAL_DRAG.duration, snap10(rawStart)));
      const newEnd = newStart + CAL_DRAG.duration;
      CAL_DRAG.curStart = newStart;
      CAL_DRAG.curEnd = newEnd;

      const rangeStr = minsToTime(newStart) + ' ~ ' + minsToTime(newEnd);
      if (tDate === CAL_DRAG.originDate) {
        CAL_DRAG.el.style.top = ((newStart / 10) * px10) + 'px';
        const timeSpan = CAL_DRAG.el.querySelector('.js-ev-time');
        if (timeSpan) timeSpan.textContent = rangeStr;
        scheduleDrawCalendarArrows();
      } else {
        renderSlotPreview(overTrack, newStart, newEnd, '⏰ ' + rangeStr);
      }
      showCalGhost(
        e.clientX,
        e.clientY,
        '⏰ ' + rangeStr + ' (' + formatDurationKr(CAL_DRAG.duration) + ')',
        tDate + ' (' + dowKr(tDate) + ') · ' + CAL_DRAG.item.shortTitle
      );
      return;
    }

    // C) Chip Drag (Month View or All-Day Tray -> Month Cell / All-Day Cell / Time Track)
    if (CAL_DRAG.mode === 'chip-drag') {
      e.preventDefault();
      autoScrollTimeGridOnDrag(e.clientY);
      CAL_DRAG.el.classList.add('dragging-src');
      document.querySelectorAll('.cal-drop-over').forEach(function (el) { el.classList.remove('cal-drop-over'); });
      document.querySelectorAll('.cal-slot-preview').forEach(function (el) { el.remove(); });

      const hitEl = document.elementFromPoint(e.clientX, e.clientY);
      const monthCell = hitEl ? hitEl.closest('[data-cal-month-date]') : null;
      const alldayCell = hitEl ? hitEl.closest('[data-cal-allday-date]') : null;
      const trackEl = hitEl ? hitEl.closest('[data-cal-track-date]') : null;

      if (monthCell) {
        const tDate = monthCell.getAttribute('data-cal-month-date');
        monthCell.classList.add('cal-drop-over');
        CAL_DRAG.targetMode = 'month';
        CAL_DRAG.targetDate = tDate;
        showCalGhost(
          e.clientX,
          e.clientY,
          CAL_DRAG.item.icon + ' ' + CAL_DRAG.item.shortTitle,
          CAL_DRAG.originDate
            ? ('📅 ' + CAL_DRAG.originDate + ' → ' + tDate + ' (' + dowKr(tDate) + ')')
            : ('📅 ' + tDate + ' (' + dowKr(tDate) + ') · 날짜 배정')
        );
      } else if (alldayCell) {
        const tDate = alldayCell.getAttribute('data-cal-allday-date');
        alldayCell.classList.add('cal-drop-over');
        CAL_DRAG.targetMode = 'allday';
        CAL_DRAG.targetDate = tDate;
        showCalGhost(
          e.clientX,
          e.clientY,
          CAL_DRAG.item.icon + ' ' + CAL_DRAG.item.shortTitle,
          '📌 ' + tDate + ' (' + dowKr(tDate) + ') · 종일'
        );
      } else if (trackEl) {
        const tDate = trackEl.getAttribute('data-cal-track-date');
        const rect = trackEl.getBoundingClientRect();
        const defDur = (CAL_DRAG.item.isTimed && CAL_DRAG.item.endMins > CAL_DRAG.item.startMins)
          ? (CAL_DRAG.item.endMins - CAL_DRAG.item.startMins)
          : 60;
        const sMins = Math.max(0, Math.min(1440 - defDur, snap10(((e.clientY - rect.top) / px10) * 10)));
        const eMins = Math.min(1440, sMins + defDur);
        CAL_DRAG.targetMode = 'track';
        CAL_DRAG.targetDate = tDate;
        CAL_DRAG.curStart = sMins;
        CAL_DRAG.curEnd = eMins;
        const rangeStr = minsToTime(sMins) + ' ~ ' + minsToTime(eMins);
        renderSlotPreview(trackEl, sMins, eMins, '⏰ ' + rangeStr + ' (' + formatDurationKr(eMins - sMins) + ')');
        showCalGhost(
          e.clientX,
          e.clientY,
          '⏰ ' + rangeStr + ' 시간 배정',
          tDate + ' (' + dowKr(tDate) + ') · ' + CAL_DRAG.item.shortTitle
        );
      } else {
        CAL_DRAG.targetMode = null;
        CAL_DRAG.targetDate = null;
        showCalGhost(e.clientX, e.clientY, CAL_DRAG.item.icon + ' ' + CAL_DRAG.item.shortTitle, '이동할 날짜·시간 칸 위에 놓으세요');
      }
      return;
    }

    // D) Empty Slot Drag-to-Create Preview
    if (CAL_DRAG.mode === 'slot-create') {
      e.preventDefault();
      autoScrollTimeGridOnDrag(e.clientY);
      const rect = CAL_DRAG.trackEl.getBoundingClientRect();
      const curMins = snap10(((e.clientY - rect.top) / px10) * 10);
      const sMins = Math.max(0, Math.min(CAL_DRAG.anchorMins, curMins));
      const eMins = Math.min(1440, Math.max(CAL_DRAG.anchorMins + 10, curMins, sMins + 10));
      CAL_DRAG.curStart = sMins;
      CAL_DRAG.curEnd = eMins;
      const rangeStr = minsToTime(sMins) + ' ~ ' + minsToTime(eMins);
      renderSlotPreview(CAL_DRAG.trackEl, sMins, eMins, '+ 새 일정 ' + rangeStr + ' (' + formatDurationKr(eMins - sMins) + ')');
      showCalGhost(e.clientX, e.clientY, '+ 새 일정 추가', CAL_DRAG.targetDate + ' · ' + rangeStr);
    }
  });

  function finishCalPointer(e) {
    if (!CAL_DRAG) return;
    const st = CAL_DRAG;
    CAL_DRAG = null;
    if (st.holdTimer) clearTimeout(st.holdTimer);
    hideCalGhost();
    clearCalHighlights();

    if (st.mode === 'cell-tap') {
      if (st.targetDate && STATE.calDate !== st.targetDate) {
        selectCalMonthDay(st.targetDate);
      }
      return;
    }

    if (st.mode === 'touch-pending') {
      handleCalItemClickAction(st.uid, st.originDate);
      return;
    }

    if (!st.moved) {
      if (st.mode === 'chip-drag' || st.mode === 'block-move') {
        handleCalItemClickAction(st.uid, st.originDate);
      }
      return;
    }

    if (st.mode === 'resize-top' || st.mode === 'resize-bot') {
      if (st.curStart !== st.origStart || st.curEnd !== st.origEnd) {
        const payload = applyOptimisticScheduleUpdate(st.item, {
          startTime: minsToTime(st.curStart),
          endTime: minsToTime(st.curEnd),
          allDay: false
        });
        persistScheduleChange(payload);
      } else {
        render(true);
      }
      return;
    }

    if (st.mode === 'block-move') {
      if (st.dropAllDay && st.targetDate) {
        const delta = diffDays(st.targetDate, st.originDate);
        const payload = applyOptimisticScheduleUpdate(st.item, {
          date: st.targetDate,
          deltaDays: delta,
          allDay: true
        });
        persistScheduleChange(payload);
      } else if (st.targetDate && (st.targetDate !== st.originDate || st.curStart !== st.origStart)) {
        const delta = diffDays(st.targetDate, st.originDate);
        const payload = applyOptimisticScheduleUpdate(st.item, {
          date: st.targetDate,
          deltaDays: delta,
          startTime: minsToTime(st.curStart),
          endTime: minsToTime(st.curEnd),
          allDay: false
        });
        persistScheduleChange(payload);
      } else {
        render(true);
      }
      return;
    }

    if (st.mode === 'chip-drag') {
      if (st.targetMode === 'month' && st.targetDate && st.targetDate !== st.originDate) {
        const delta = st.originDate ? diffDays(st.targetDate, st.originDate) : 0;
        const payload = applyOptimisticScheduleUpdate(st.item, {
          date: st.targetDate,
          deltaDays: delta
        });
        persistScheduleChange(payload);
      } else if (st.targetMode === 'month' && st.targetDate && st.targetDate === st.originDate && String(st.uid || '').indexOf('bl:') === 0 && !st.item.isTimed) {
        showToast('⏰ 이미 ' + shortMD(st.targetDate) + '에 배치된 일정입니다. 시간 배정은 [주간]·[일간] 시간 칸에 놓아주세요.', '');
      } else if (st.targetMode === 'allday' && st.targetDate) {
        if (st.targetDate !== st.originDate || st.item.isTimed) {
          const delta = st.originDate ? diffDays(st.targetDate, st.originDate) : 0;
          const payload = applyOptimisticScheduleUpdate(st.item, {
            date: st.targetDate,
            deltaDays: delta,
            allDay: true
          });
          persistScheduleChange(payload);
        }
      } else if (st.targetMode === 'track' && st.targetDate && st.curStart !== null) {
        const delta = st.originDate ? diffDays(st.targetDate, st.originDate) : 0;
        const payload = applyOptimisticScheduleUpdate(st.item, {
          date: st.targetDate,
          deltaDays: delta,
          startTime: minsToTime(st.curStart),
          endTime: minsToTime(st.curEnd),
          allDay: false
        });
        persistScheduleChange(payload);
      }
      return;
    }

    if (st.mode === 'slot-create') {
      openQuickCalCreateModal(st.targetDate, minsToTime(st.curStart), minsToTime(st.curEnd));
    }
  }

  document.addEventListener('pointerup', finishCalPointer);
  document.addEventListener('pointercancel', function () {
    if (!CAL_DRAG) return;
    const prevMode = CAL_DRAG.mode;
    const wasMoved = Boolean(CAL_DRAG.moved);
    if (CAL_DRAG.holdTimer) clearTimeout(CAL_DRAG.holdTimer);
    CAL_DRAG = null;
    hideCalGhost();
    clearCalHighlights();
    // Do NOT re-render DOM during normal touch scrolling (touch-pending / cell-tap)!
    if (STATE.tab === 'calendar' && (prevMode === 'resize-top' || prevMode === 'resize-bot' || (prevMode === 'block-move' && wasMoved))) {
      render(true);
    }
  });
})();

/* ==========================================================================
   6. TAB 3: 간트 (Interactive Gantt + Sticky Overlap Heatmap)
   ========================================================================== */
function buildGanttSlots() {
  const slots = [];
  const base = STATE.ganttStart || addDays(STATE.data.today, -5);
  if (STATE.ganttScale === 'day') {
    for (let i = 0; i < 31; i++) {
      const s = addDays(base, i);
      const d = parseYMD(s);
      const dow = d.getDay();
      slots.push({
        start: s, end: s,
        labelTop: (d.getMonth() + 1) + '/' + d.getDate(),
        labelBot: ['일', '월', '화', '수', '목', '금', '토'][dow],
        isWeekend: dow === 0 || dow === 6,
        isToday: s === STATE.data.today,
        cls: ''
      });
    }
  } else if (STATE.ganttScale === 'week') {
    const bd = parseYMD(base);
    const shift = (bd.getDay() + 6) % 7;
    const mon = addDays(base, -shift);
    for (let i = 0; i < 16; i++) {
      const s = addDays(mon, i * 7);
      const e = addDays(s, 6);
      const d = parseYMD(s);
      slots.push({
        start: s, end: e,
        labelTop: (d.getMonth() + 1) + '/' + d.getDate(),
        labelBot: (i + 1) + '주',
        isWeekend: false,
        isToday: STATE.data.today >= s && STATE.data.today <= e,
        cls: 'wk'
      });
    }
  } else {
    const bd = parseYMD(base);
    const sy = bd.getFullYear(), sm = bd.getMonth();
    for (let i = 0; i < 14; i++) {
      const ms = new Date(sy, sm + i, 1);
      const me = new Date(sy, sm + i + 1, 0);
      const s = toYMD(ms), e = toYMD(me);
      slots.push({
        start: s, end: e,
        labelTop: String(ms.getFullYear()).slice(2) + '년',
        labelBot: (ms.getMonth() + 1) + '월',
        isWeekend: false,
        isToday: STATE.data.today >= s && STATE.data.today <= e,
        cls: 'mo'
      });
    }
  }
  return slots;
}

function shiftGantt(dir) {
  const step = STATE.ganttScale === 'day' ? 14 : (STATE.ganttScale === 'week' ? 56 : 180);
  STATE.ganttStart = addDays(STATE.ganttStart || STATE.data.today, dir * step);
  render(false);
}
function resetGanttToday() {
  STATE.ganttStart = STATE.ganttScale === 'month'
    ? STATE.data.today.slice(0, 7) + '-01'
    : addDays(STATE.data.today, STATE.ganttScale === 'day' ? -4 : -7);
  render(false);
}
function togglePrjCollapse(pid) {
  STATE.collapsedPrjs[pid] = !STATE.collapsedPrjs[pid];
  render(false);
}
function toggleAllCollapse() {
  const allCollapsed = STATE.data.projects.every(function (p) { return STATE.collapsedPrjs[p.id]; });
  STATE.data.projects.forEach(function (p) { STATE.collapsedPrjs[p.id] = !allCollapsed; });
  render(false);
}

function renderGantt() {
  const d = STATE.data;
  const slots = buildGanttSlots();
  const flt = STATE.ganttFilter;
  const treeRows = [];
  const activeProjectsForOv = [];
  const activeTasksForOv = [];

  d.projects.forEach(function (p) {
    const allPrjTasks = d.tasks.filter(function (t) { return t.projectId === p.id; });
    const filtTasks = allPrjTasks.filter(function (t) {
      if (flt === 'open') return t.status !== '완료';
      if (flt === 'active') return t.status === '진행중' || t.delayStatus === '지연';
      return true;
    });
    const showProj = flt === 'all' ? true
      : (flt === 'open' ? (p.status !== '완료' && p.status !== '취소')
      : (p.status === '진행중' || filtTasks.length > 0));
    if (!showProj) return;

    const rng = effectiveProjectRange(p, allPrjTasks);
    const pItem = { type: 'prj', data: p, start: rng.start, end: rng.end, childCount: filtTasks.length };
    treeRows.push(pItem);
    if (rng.start && rng.end) activeProjectsForOv.push(pItem);

    filtTasks.forEach(function (t) {
      const ts = t.startDate || t.dueDate, te = t.dueDate || t.startDate;
      const tItem = { type: 'task', data: t, start: ts, end: te };
      if (ts && te) activeTasksForOv.push(tItem);
      if (!STATE.collapsedPrjs[p.id]) treeRows.push(tItem);
    });
  });

  const ovPrj = slots.map(function (sl) {
    return activeProjectsForOv.filter(function (it) { return it.start <= sl.end && it.end >= sl.start; }).length;
  });
  const ovTask = slots.map(function (sl) {
    return activeTasksForOv.filter(function (it) { return it.start <= sl.end && it.end >= sl.start; }).length;
  });
  const maxOvP = Math.max.apply(null, [0].concat(ovPrj));
  const maxOvT = Math.max.apply(null, [0].concat(ovTask));
  function ovCls(n) { return n >= 3 ? 'ov-3' : (n === 2 ? 'ov-2' : (n === 1 ? 'ov-1' : '')); }

  const ovPRow = '<tr class="row-ov-p"><th class="sticky-col">🔥 프로젝트 겹침 <span style="float:right;" class="tabular">최대 ' + maxOvP + '</span></th>' +
    ovPrj.map(function (n, idx) {
      return '<th class="g-slot ' + slots[idx].cls + ' ' + ovCls(n) + ' tabular">' + (n || '') + '</th>';
    }).join('') + '</tr>';

  const ovTRow = '<tr class="row-ov-t"><th class="sticky-col">⚡ 작업 겹침 <span style="float:right;" class="tabular">최대 ' + maxOvT + '</span></th>' +
    ovTask.map(function (n, idx) {
      return '<th class="g-slot ' + slots[idx].cls + ' ' + ovCls(n) + ' tabular">' + (n || '') + '</th>';
    }).join('') + '</tr>';

  const dateRow = '<tr class="row-dates"><th class="sticky-col">프로젝트 / 하위 세부작업</th>' +
    slots.map(function (sl) {
      return '<th class="g-slot ' + sl.cls + (sl.isToday ? ' today-hdr' : '') + ' tabular" style="cursor:pointer;" onclick="openCalendarAtDate(\'' + esc(sl.start) + '\',\'day\')" title="클릭하여 일간 시간표 보기">' +
        '<div>' + esc(sl.labelTop) + '</div>' +
        '<div style="font-size:10px;opacity:0.85;">' + esc(sl.labelBot) + '</div>' +
      '</th>';
    }).join('') + '</tr>';

  const bodyRows = treeRows.length ? treeRows.map(function (row) {
    const isPrj = row.type === 'prj';
    const item = row.data;
    const barCls = isPrj
      ? (item.status === '완료' ? 'prj-done' : 'prj')
      : (item.delayStatus === '지연' ? 't-delay' : (item.status === '완료' ? 't-done' : (item.status === '진행중' ? 't-prog' : 't-wait')));

    const labelHtml = isPrj
      ? '<div class="g-label-cell">' +
          '<button type="button" class="g-chev" onclick="event.stopPropagation();togglePrjCollapse(\'' + esc(item.id) + '\')">' +
            (row.childCount > 0 ? (STATE.collapsedPrjs[item.id] ? '▶' : '▼') : '•') +
          '</button>' +
          '<div class="g-name" onclick="openProjectDetail(\'' + esc(item.id) + '\')">' +
            '<span class="g-id-mini">' + esc(item.id) + ' · ' + esc(item.status) + ' (' + item.progress + '%)</span>' +
            esc(item.name) +
          '</div>' +
        '</div>'
      : '<div class="g-label-cell" style="padding-left:14px;" onclick="openTaskModal(\'' + esc(item.id) + '\')">' +
          '<div class="g-name">' +
            '<span class="g-id-mini">└ ' + esc(item.id) + ' · ' + esc(item.delayStatus === '지연' ? '지연' : item.status) + (item.startTime ? ' · ' + item.startTime : '') + '</span>' +
            esc(item.name) +
          '</div>' +
        '</div>';

    const cellsHtml = slots.map(function (sl) {
      const hit = row.start && row.end && row.start <= sl.end && row.end >= sl.start;
      let bar = '';
      if (hit) {
        const isStart = row.start >= sl.start && row.start <= sl.end;
        const isEnd = row.end >= sl.start && row.end <= sl.end;
        const clickAttr = isPrj
          ? 'openProjectDetail(\'' + esc(item.id) + '\')'
          : 'openTaskModal(\'' + esc(item.id) + '\')';
        bar = '<div class="g-bar ' + barCls + (isStart ? ' start' : '') + (isEnd ? ' end' : '') + '" title="' + esc(item.name + ' (' + row.start + ' ~ ' + row.end + ')') + '" onclick="' + clickAttr + '"></div>';
      }
      return '<td class="g-slot ' + sl.cls + (sl.isWeekend ? ' weekend' : '') + (sl.isToday ? ' today-col' : '') + '">' + bar + '</td>';
    }).join('');

    return '<tr class="' + (isPrj ? 'g-row-prj' : 'g-row-task') + '"><td class="sticky-col">' + labelHtml + '</td>' + cellsHtml + '</tr>';
  }).join('') : '<tr><td colspan="' + (slots.length + 1) + '" class="empty-box">표시할 일정이 없습니다.</td></tr>';

  return '' +
    '<div class="gantt-toolbar">' +
      '<div class="seg-tabs">' +
        '<button type="button" class="' + (STATE.ganttScale === 'day' ? 'active' : '') + '" onclick="STATE.ganttScale=\'day\';resetGanttToday()">일간</button>' +
        '<button type="button" class="' + (STATE.ganttScale === 'week' ? 'active' : '') + '" onclick="STATE.ganttScale=\'week\';resetGanttToday()">주간</button>' +
        '<button type="button" class="' + (STATE.ganttScale === 'month' ? 'active' : '') + '" onclick="STATE.ganttScale=\'month\';resetGanttToday()">월간</button>' +
      '</div>' +
      '<div style="display:flex;gap:6px;align-items:center;">' +
        '<button type="button" class="btn btn-sm" onclick="shiftGantt(-1)">◀ 이전</button>' +
        '<button type="button" class="btn btn-sm btn-soft" onclick="resetGanttToday()">오늘</button>' +
        '<button type="button" class="btn btn-sm" onclick="shiftGantt(1)">다음 ▶</button>' +
      '</div>' +
    '</div>' +
    '<div class="filter-bar">' +
      '<div class="chip-row">' +
        '<button type="button" class="chip ' + (flt === 'all' ? 'active' : '') + '" onclick="STATE.ganttFilter=\'all\';render()">전체</button>' +
        '<button type="button" class="chip ' + (flt === 'open' ? 'active' : '') + '" onclick="STATE.ganttFilter=\'open\';render()">미완료만</button>' +
        '<button type="button" class="chip ' + (flt === 'active' ? 'active' : '') + '" onclick="STATE.ganttFilter=\'active\';render()">진행중/지연</button>' +
        '<button type="button" class="chip" onclick="toggleAllCollapse()">접기/펼치기</button>' +
        '<button type="button" class="chip" style="color:var(--primary);border-color:#93c5fd;" onclick="setTab(\'calendar\')">📅 드래그 캘린더로 전환 →</button>' +
      '</div>' +
    '</div>' +
    '<div class="gantt-legend">' +
      '<span><i class="lg-dot" style="background:#1e3a8a"></i>프로젝트</span>' +
      '<span><i class="lg-dot" style="background:#3b82f6"></i>진행중</span>' +
      '<span><i class="lg-dot" style="background:#22c55e"></i>완료</span>' +
      '<span><i class="lg-dot" style="background:#ef4444"></i>지연</span>' +
      '<span><i class="lg-dot" style="background:#f59e0b"></i>대기/보류</span>' +
      '<span>| 겹침: <i class="lg-dot" style="background:#fde047"></i>2건 <i class="lg-dot" style="background:#ef4444"></i>3건+</span>' +
    '</div>' +
    '<div class="gantt-wrap">' +
      '<table class="gantt-table"><thead>' + ovPRow + ovTRow + dateRow + '</thead><tbody>' + bodyRows + '</tbody></table>' +
    '</div>' +
    '<div class="card" style="margin-top:12px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;">' +
      '<span style="font-size:12.5px;color:var(--text-sub);font-weight:600;">📅 구글 캘린더 양방향 연동</span>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
        '<button type="button" class="btn btn-sm btn-soft" onclick="runCalendarSync()">🔄 캘린더 → 시트</button>' +
        '<button type="button" class="btn btn-sm" onclick="runPushWbs()">📤 WBS → 구글 캘린더</button>' +
      '</div>' +
    '</div>';
}

/* ==========================================================================
   7. TAB 4: 작업·로그 (진행로그 / 세부작업 / 현장사진)
   ========================================================================== */
function renderWork() {
  const sub = STATE.workSubTab;
  const d = STATE.data;
  const header = '' +
    '<div class="gantt-toolbar">' +
      '<div class="seg-tabs">' +
        '<button type="button" class="' + (sub === 'logs' ? 'active' : '') + '" onclick="STATE.workSubTab=\'logs\';render()">진행로그 (' + d.logs.length + ')</button>' +
        '<button type="button" class="' + (sub === 'tasks' ? 'active' : '') + '" onclick="STATE.workSubTab=\'tasks\';render()">세부작업 (' + d.tasks.length + ')</button>' +
        '<button type="button" class="' + (sub === 'photos' ? 'active' : '') + '" onclick="STATE.workSubTab=\'photos\';render()">현장사진 (' + d.photos.length + ')</button>' +
      '</div>' +
      (sub === 'logs'
        ? '<button type="button" class="btn btn-sm btn-primary" onclick="openLogModal()">+ 로그 작성</button>'
        : (sub === 'tasks'
          ? '<button type="button" class="btn btn-sm btn-primary" onclick="openTaskModal()">+ 작업 추가</button>'
          : '<button type="button" class="btn btn-sm btn-primary" onclick="openQuickPhotoModal()">📷 사진 올리기</button>')) +
    '</div>';

  if (sub === 'logs') return header + renderLogsList();
  if (sub === 'tasks') return header + renderTasksList();
  return header + renderPhotosGrid();
}

function buildLogsCardsHtml() {
  const d = STATE.data;
  const taskMap = {};
  d.tasks.forEach(function (t) { taskMap[t.id] = t; });
  const q = STATE.logSearch.trim().toLowerCase();
  const filtered = d.logs.filter(function (l) {
    if (STATE.logPrjFilter && l.projectId !== STATE.logPrjFilter) return false;
    if (q) {
      const hay = (l.id + ' ' + l.projectId + ' ' + l.projectName + ' ' + l.taskId + ' ' + l.summary + ' ' + l.details + ' ' + l.issues).toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });

  return filtered.length ? filtered.map(function (l) {
    const task = taskMap[l.taskId];
    const attached = d.photos.filter(function (ph) { return ph.logId === l.id; });
    return '<div class="item-card" style="margin-bottom:10px;">' +
      '<div class="item-top">' +
        '<div class="item-badges">' +
          '<span class="pill pill-id">' + esc(l.id) + '</span>' +
          '<span class="pill pill-prog">' + esc(l.logType || '진행기록') + '</span>' +
          (l.projectId ? '<span class="pill pill-cat">' + esc(l.projectId) + '</span>' : '') +
          (l.taskId ? '<span class="pill pill-cat">' + esc(l.taskId) + '</span>' : '') +
        '</div>' +
        '<span class="sec-sub tabular">' + esc(l.date) + '</span>' +
      '</div>' +
      '<div class="item-title">' + esc(l.summary || '(제목 없음)') + '</div>' +
      '<div class="item-meta" style="margin-bottom:6px;">' +
        (l.projectName ? '<span>📁 ' + esc(l.projectName) + '</span>' : '') +
        (task ? '<span>📌 ' + esc(task.name) + '</span>' : '') +
      '</div>' +
      (l.details ? '<div class="log-box">' + esc(l.details) + '</div>' : '') +
      (l.issues ? '<div class="log-callout issue"><strong>이슈/조치:</strong> ' + esc(l.issues) + '</div>' : '') +
      (l.nextAction ? '<div class="log-callout next"><strong>다음 액션:</strong> ' + esc(l.nextAction) + '</div>' : '') +
      '<div class="card-actions">' +
        '<button type="button" class="btn btn-xs btn-soft" onclick="openQuickPhotoModal(\'' + esc(l.id) + '\')">📷 사진 추가' + (attached.length ? ' (' + attached.length + ')' : '') + '</button>' +
        (attached.length ? '<button type="button" class="btn btn-xs" onclick="openLogPhotosModal(\'' + esc(l.id) + '\')">🖼 사진 보기</button>' : '') +
        (l.reportUrl
          ? '<a class="btn btn-xs btn-success-soft" href="' + esc(l.reportUrl) + '" target="_blank" rel="noopener">📄 보고서 열기</a>' +
            '<button type="button" class="btn btn-xs" onclick="runGenerateReport(\'' + esc(l.id) + '\')" title="사진 포함 보고서 새로 생성">↻ 재생성</button>'
          : '<button type="button" class="btn btn-xs" onclick="runGenerateReport(\'' + esc(l.id) + '\')">📄 사진보고서 생성</button>') +
        '<button type="button" class="btn btn-xs" style="margin-left:auto;" onclick="openLogModal(\'' + esc(l.id) + '\')">✏️ 수정</button>' +
      '</div>' +
    '</div>';
  }).join('') : '<div class="card empty-box">조건에 맞는 진행로그가 없습니다.</div>';
}

function updateLogsListOnly() {
  const box = document.getElementById('logsListBody');
  if (box) box.innerHTML = buildLogsCardsHtml();
}

function renderLogsList() {
  const d = STATE.data;
  const prjOpts = '<option value="">전체 프로젝트</option>' + d.projects.map(function (p) {
    return '<option value="' + esc(p.id) + '"' + (STATE.logPrjFilter === p.id ? ' selected' : '') + '>' + esc(p.id + ' · ' + p.name) + '</option>';
  }).join('');

  return '' +
    '<div class="filter-bar">' +
      '<select class="select" style="max-width:240px;padding:7px 10px;" onchange="STATE.logPrjFilter=this.value;updateLogsListOnly()">' + prjOpts + '</select>' +
      '<input class="input search-input" placeholder="로그 검색..." value="' + esc(STATE.logSearch) + '" oninput="STATE.logSearch=this.value;updateLogsListOnly()" />' +
    '</div>' +
    '<div id="logsListBody">' + buildLogsCardsHtml() + '</div>';
}

function renderTasksList() {
  const d = STATE.data;
  const filtered = d.tasks.filter(function (t) {
    if (STATE.taskPrjFilter && t.projectId !== STATE.taskPrjFilter) return false;
    const st = STATE.taskStatusFilter;
    if (st === '진행중') return t.status === '진행중' || t.status === '대기' || t.status === '검토중';
    if (st === '지연') return t.delayStatus === '지연' && t.status !== '완료';
    if (st === '완료') return t.status === '완료';
    return true;
  });

  const prjOpts = '<option value="">전체 프로젝트</option>' + d.projects.map(function (p) {
    return '<option value="' + esc(p.id) + '"' + (STATE.taskPrjFilter === p.id ? ' selected' : '') + '>' + esc(p.id + ' · ' + p.name) + '</option>';
  }).join('');

  const listHtml = filtered.length ? filtered.map(function (t) {
    const isDone = t.status === '완료';
    const showSt = (!isDone && t.delayStatus === '지연') ? '지연' : t.status;
    return '<div class="item-card" style="margin-bottom:9px;">' +
      '<div class="task-row">' +
        '<button type="button" class="task-chk ' + (isDone ? 'checked' : '') + '" title="완료 전환" onclick="runToggleTask(\'' + esc(t.id) + '\',' + (!isDone) + ')">' + (isDone ? '✓' : '') + '</button>' +
        '<div style="flex:1;min-width:0;">' +
          '<div class="item-badges">' +
            '<span class="pill pill-id">' + esc(t.id) + '</span>' +
            '<span class="pill pill-cat">' + esc(t.projectId) + '</span>' +
            '<span class="pill ' + statusPillClass(showSt) + '">' + esc(showSt) + '</span>' +
            (t.startTime ? '<span class="pill pill-prog tabular">⏰ ' + esc(t.startTime + (t.endTime ? '~' + t.endTime : '')) + '</span>' : '') +
            (t.phase ? '<span class="sec-sub">' + esc(t.phase) + '</span>' : '') +
          '</div>' +
          '<div class="item-title" style="' + (isDone ? 'text-decoration:line-through;color:var(--text-muted);' : '') + '">' + esc(t.name) + '</div>' +
          '<div class="item-meta tabular">' +
            (t.projectName ? '<span>📁 ' + esc(t.projectName) + '</span>' : '') +
            '<span>📅 ' + esc(t.startDate || '-') + ' ~ ' + esc(t.dueDate || '-') + '</span>' +
            '<span>진척률 <strong>' + t.progress + '%</strong></span>' +
          '</div>' +
          (t.memo ? '<div class="sec-sub" style="margin-top:4px;">메모: ' + esc(t.memo) + '</div>' : '') +
          '<div class="card-actions">' +
            '<button type="button" class="btn btn-xs btn-soft" onclick="openLogModal(null, \'' + esc(t.id) + '\')">📝 이 작업 로그 쓰기</button>' +
            ((t.startDate || t.dueDate) ? '<button type="button" class="btn btn-xs" onclick="openCalendarAtDate(\'' + esc(t.startDate || t.dueDate) + '\',\'day\')">📅 10분 시간배치</button>' : '') +
            '<button type="button" class="btn btn-xs" onclick="openTaskModal(\'' + esc(t.id) + '\')">✏️ 수정</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }).join('') : '<div class="card empty-box">조건에 맞는 세부작업이 없습니다.</div>';

  return '' +
    '<div class="filter-bar">' +
      '<select class="select" style="max-width:230px;padding:7px 10px;" onchange="STATE.taskPrjFilter=this.value;render()">' + prjOpts + '</select>' +
      '<div class="chip-row">' +
        ['all', '진행중', '지연', '완료'].map(function (st) {
          const lbl = st === 'all' ? '전체' : (st === '진행중' ? '미완료' : st);
          return '<button type="button" class="chip ' + (STATE.taskStatusFilter === st ? 'active' : '') + '" onclick="STATE.taskStatusFilter=\'' + st + '\';render()">' + lbl + '</button>';
        }).join('') +
      '</div>' +
    '</div>' +
    listHtml;
}

function renderPhotosGrid() {
  const photos = STATE.data.photos;
  if (!photos.length) return '<div class="card empty-box">등록된 현장사진이 없습니다. 진행로그 작성 시 사진을 함께 올릴 수 있습니다.</div>';
  return '<div class="photo-grid">' + photos.map(function (ph) {
    const cached = STATE.photoCache[ph.fileRef];
    return '<div class="photo-card" onclick="openLightboxById(\'' + esc(ph.id) + '\')">' +
      '<div class="photo-thumb-box" data-fileref="' + esc(ph.fileRef) + '">' +
        (cached ? '<img src="' + cached.dataUri + '" alt="' + esc(ph.caption) + '">' : '<span>불러오는 중...</span>') +
      '</div>' +
      '<div class="photo-info">' +
        '<div class="photo-cap">' + esc(ph.caption || '(설명 없음)') + '</div>' +
        '<div class="photo-sub tabular">' + esc(ph.logId || '-') + ' · ' + esc(ph.date || '') + '</div>' +
      '</div>' +
    '</div>';
  }).join('') + '</div>';
}

function hydrateVisiblePhotos() {
  document.querySelectorAll('.photo-thumb-box[data-fileref]').forEach(function (box) {
    const ref = box.getAttribute('data-fileref');
    if (!ref) return;
    if (STATE.photoCache[ref]) {
      box.innerHTML = '<img src="' + STATE.photoCache[ref].dataUri + '" alt="">';
      return;
    }
    apiCall('photo', { fileRef: ref }).then(function (res) {
      if (res && res.dataUri) {
        STATE.photoCache[ref] = res;
        box.innerHTML = '<img src="' + res.dataUri + '" alt="">';
      } else {
        box.innerHTML = '<span>미리보기 불가</span>';
      }
    }).catch(function () { box.innerHTML = '<span>로드 실패</span>'; });
  });
}

/* ==========================================================================
   8. TAB 5: 잡무·구매 (잡무_및_구매기록)
   ========================================================================== */
function getUnlinkedOpenFacilityLogs() {
  if (!STATE.data || !Array.isArray(STATE.data.facilityLogs)) return [];
  const linkedLogSet = {};
  (STATE.data.miscList || []).forEach(function (m) {
    if (m.facLogId) linkedLogSet[m.facLogId] = true;
  });
  return STATE.data.facilityLogs.filter(function (fl) {
    return fl && fl.id && fl.status !== '완료' && !fl.linkedMiscId && !linkedLogSet[fl.id];
  });
}

function findEquipmentById(eqId) {
  if (!eqId || !STATE.data || !Array.isArray(STATE.data.equipments)) return null;
  const target = String(eqId).trim().toUpperCase();
  return STATE.data.equipments.find(function (e) { return e.id.toUpperCase() === target; }) || null;
}

function getFilteredMisc() {
  const d = STATE.data;
  const q = STATE.miscSearch.trim().toLowerCase();
  return d.miscList.filter(function (m) {
    if (STATE.miscStatusFilter === 'open' && m.status === '완료') return false;
    if (STATE.miscStatusFilter === 'facility' && !m.eqId && !m.facLogId) return false;
    if (STATE.miscStatusFilter !== 'all' && STATE.miscStatusFilter !== 'open' && STATE.miscStatusFilter !== 'facility' && m.status !== STATE.miscStatusFilter) return false;
    if (STATE.miscCatFilter && m.category !== STATE.miscCatFilter) return false;
    if (q) {
      const hay = (m.content + ' ' + m.category + ' ' + m.id + ' ' + m.owner + ' ' + (m.eqId || '') + ' ' + (m.facLogId || '')).toLowerCase();
      if (hay.indexOf(q) === -1) return false;
    }
    return true;
  });
}

function buildMiscCardsHtml() {
  const filtered = getFilteredMisc();
  const nextStatusMap = { '진행중': '완료', '부품대기': '진행중', '업체방문예정': '진행중', '보류': '진행중', '완료': '진행중' };
  return filtered.length ? filtered.map(function (m) {
    const nextSt = nextStatusMap[m.status] || '완료';
    const inlineSteps = parseMiscInlineSteps(m);
    const latestDate = inlineSteps ? inlineSteps[inlineSteps.length - 1].date : m.date;
    const eqInfo = m.eqId ? findEquipmentById(m.eqId) : null;
    const eqBadge = m.eqId
      ? '<a class="pill pill-fac tabular" href="' + esc(getFacilityHistoryUrl(m.eqId)) + '" target="_blank" rel="noopener" title="' + esc(eqInfo ? eqInfo.stdName : m.eqId) + '">🏭 ' + esc(m.eqId) + '</a>'
      : '';
    const logBadge = m.facLogId
      ? '<a class="pill pill-fac tabular" href="' + esc(getFacilityHistoryUrl(m.eqId || '')) + '" target="_blank" rel="noopener">🔗 ' + esc(m.facLogId) + ' ↗</a>'
      : '';
    return '<div class="item-card" style="margin-bottom:9px;">' +
      '<div class="item-top">' +
        '<div class="item-badges">' +
          '<span class="pill pill-id">' + esc(m.id) + '</span>' +
          '<span class="pill pill-cat">' + esc(m.category) + '</span>' +
          '<span class="pill ' + statusPillClass(m.status) + '">' + esc(m.status) + '</span>' +
          eqBadge +
          logBadge +
          (inlineSteps ? '<span class="pill pill-prog tabular">🔗 연속 ' + inlineSteps.length + '단계</span>' : '') +
          (m.prevId ? '<span class="pill pill-plan tabular">🔗 선행연결</span>' : '') +
          (m.startTime ? '<span class="pill pill-prog tabular">⏰ ' + esc(m.startTime + (m.endTime ? '~' + m.endTime : '')) + '</span>' : '') +
          (m.owner ? '<span class="sec-sub">👤 ' + esc(m.owner) + '</span>' : '') +
        '</div>' +
        '<span class="sec-sub tabular">' + esc(m.date) + '</span>' +
      '</div>' +
      '<div class="log-box">' + esc(m.content) + '</div>' +
      '<div class="card-actions">' +
        '<button type="button" class="btn btn-xs ' + (m.status === '완료' ? '' : 'btn-success-soft') + '" onclick="runCycleMisc(\'' + esc(m.id) + '\',\'' + nextSt + '\')">' +
          (m.status === '완료' ? '↩ 진행중으로' : '✓ ' + nextSt + ' 처리') +
        '</button>' +
        (m.status !== '부품대기' ? '<button type="button" class="btn btn-xs" onclick="runCycleMisc(\'' + esc(m.id) + '\',\'부품대기\')">⏳ 부품대기</button>' : '') +
        (inlineSteps ? '<button type="button" class="btn btn-xs btn-soft" onclick="STATE.calShowAllArrows=true;openCalendarAtDate(\'' + esc(latestDate) + '\',\'month\')">🏹 화살표 흐름</button>' : '') +
        (latestDate ? '<button type="button" class="btn btn-xs btn-soft" onclick="openCalendarAtDate(\'' + esc(latestDate) + '\',\'day\')">📅 10분 시간배치</button>' : '') +
        '<button type="button" class="btn btn-xs" style="margin-left:auto;" onclick="openMiscModal(\'' + esc(m.id) + '\')">✏️ 수정</button>' +
      '</div>' +
    '</div>';
  }).join('') : '<div class="card empty-box">표시할 잡무·구매 기록이 없습니다.</div>';
}

function buildUnlinkedFacilityPanelHtml() {
  const list = getUnlinkedOpenFacilityLogs();
  if (!list.length) return '';
  const rowsHtml = STATE.facPanelOpen ? (
    '<div class="fac-open-list">' + list.slice(0, 12).map(function (fl) {
      return '<div class="fac-open-row">' +
        '<div class="item-top">' +
          '<div class="item-badges">' +
            '<span class="pill pill-fac tabular">' + esc(fl.id) + '</span>' +
            '<span class="pill ' + statusPillClass(fl.status) + '">' + esc(fl.status) + '</span>' +
            '<span class="pill pill-cat">' + esc(fl.workType || '설비') + '</span>' +
            (fl.photoCount ? '<span class="sec-sub">📸 ' + fl.photoCount + '</span>' : '') +
            (fl.worker ? '<span class="sec-sub">👤 ' + esc(fl.worker) + '</span>' : '') +
          '</div>' +
          '<span class="sec-sub tabular">' + esc(fl.date) + '</span>' +
        '</div>' +
        '<div style="font-size:12.5px;font-weight:700;color:var(--text);">' + esc(fl.stdName || fl.eqId) + '</div>' +
        '<div style="font-size:12px;color:var(--text-sub);line-height:1.4;">' + esc(firstLine(fl.detail || fl.reason)) + '</div>' +
        '<div class="card-actions">' +
          '<button type="button" class="btn btn-xs btn-primary" onclick="runImportFacilityLog(\'' + esc(fl.id) + '\')">+ 잡무·일정 가져오기</button>' +
          '<button type="button" class="btn btn-xs btn-success-soft" onclick="runCompleteFacilityLog(\'' + esc(fl.id) + '\')">✓ 설비일지 완료</button>' +
          '<a class="btn btn-xs" style="margin-left:auto;text-decoration:none;" href="' + esc(getFacilityHistoryUrl(fl.eqId)) + '" target="_blank" rel="noopener">설비앱 ↗</a>' +
        '</div>' +
      '</div>';
    }).join('') +
    (list.length > 12 ? '<div class="sec-sub" style="text-align:center;">외 ' + (list.length - 12) + '건은 공장 설비 앱에서 확인하세요.</div>' : '') +
    '</div>'
  ) : '';

  return '<div class="fac-open-panel">' +
    '<div class="fac-open-hdr" onclick="STATE.facPanelOpen=!STATE.facPanelOpen;render(true)">' +
      '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
        '<strong style="font-size:13px;color:#1e3a8a;">🏭 설비 앱 미완료 이력 (미연동 ' + list.length + '건)</strong>' +
        '<span class="sec-sub">한 번만 가져오면 양쪽 상태 자동 동기화</span>' +
      '</div>' +
      '<span class="sec-sub" style="font-weight:700;color:var(--primary);">' + (STATE.facPanelOpen ? '접기 ▲' : '펼치기 ▼') + '</span>' +
    '</div>' +
    rowsHtml +
  '</div>';
}

function updateMiscListOnly() {
  const box = document.getElementById('miscListBody');
  if (box) box.innerHTML = buildMiscCardsHtml();
  const cnt = document.getElementById('miscCountBadge');
  if (cnt) cnt.textContent = '(' + getFilteredMisc().length + ')';
}

function renderMisc() {
  const count = getFilteredMisc().length;
  const facNotice = SYNC_ENGINE.noFacSyncSupport
    ? '<div class="alert-strip warn" style="margin-bottom:10px;"><div><strong>ℹ️ 백엔드 업데이트 안내:</strong> Code.gs v5.8 배포 후 설비 선택·양방향 일지 자동연동이 활성화됩니다.</div></div>'
    : '';
  return '' +
    '<div class="sec-head">' +
      '<h2 class="sec-title">🧰 잡무 및 구매기록 <span id="miscCountBadge">(' + count + ')</span></h2>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
        '<a class="btn btn-sm" style="text-decoration:none;" href="' + esc(getFacilityAppUrl()) + '" target="_blank" rel="noopener">🏭 설비 앱 ↗</a>' +
        '<button type="button" class="btn btn-sm btn-soft" onclick="setTab(\'calendar\')">📅 캘린더</button>' +
        '<button type="button" class="btn btn-sm btn-primary" onclick="openMiscModal()">+ 새 기록</button>' +
      '</div>' +
    '</div>' +
    facNotice +
    buildUnlinkedFacilityPanelHtml() +
    '<div class="filter-bar">' +
      '<div class="chip-row">' +
        [['open', '미완료만'], ['facility', '🏭 설비연동'], ['all', '전체'], ['진행중', '진행중'], ['부품대기', '부품대기'], ['완료', '완료']].map(function (pair) {
          return '<button type="button" class="chip ' + (STATE.miscStatusFilter === pair[0] ? 'active' : '') + '" onclick="STATE.miscStatusFilter=\'' + pair[0] + '\';render()">' + pair[1] + '</button>';
        }).join('') +
      '</div>' +
      '<input class="input search-input" placeholder="내용·설비ID(EQ-)·LOG-·담당자 검색..." value="' + esc(STATE.miscSearch) + '" oninput="STATE.miscSearch=this.value;updateMiscListOnly()" />' +
    '</div>' +
    '<div id="miscListBody">' + buildMiscCardsHtml() + '</div>';
}

/* ==========================================================================
   9. Modals (Project / Task / Misc / GCal / QuickSlot / Log+Photo / Lightbox)
   ========================================================================== */
function showModal(title, bodyHtml, footerHtml) {
  document.getElementById('modalRoot').innerHTML =
    '<div class="modal-backdrop">' +
      '<div class="modal-sheet">' +
        '<div class="modal-hdr"><h3 class="modal-title">' + title + '</h3><button type="button" class="icon-btn" style="width:32px;height:32px;" onclick="closeModal()">✕</button></div>' +
        '<div class="modal-body">' + bodyHtml + '</div>' +
        (footerHtml ? '<div class="modal-ftr">' + footerHtml + '</div>' : '') +
      '</div>' +
    '</div>';
}
function closeModal() {
  document.getElementById('modalRoot').innerHTML = '';
  STATE.pendingPhotos = [];
}

function openProjectDetail(pid) {
  const p = STATE.data.projects.find(function (x) { return x.id === pid; });
  if (!p) return;
  const tasks = STATE.data.tasks.filter(function (t) { return t.projectId === pid; });
  const logs = STATE.data.logs.filter(function (l) { return l.projectId === pid; }).slice(0, 5);

  const tasksHtml = tasks.length ? tasks.map(function (t) {
    const isDone = t.status === '완료';
    return '<div class="agenda-row task" onclick="closeModal();openTaskModal(\'' + esc(t.id) + '\')">' +
      '<span class="pill ' + statusPillClass(t.delayStatus === '지연' && !isDone ? '지연' : t.status) + '">' + esc(t.status) + '</span>' +
      '<span class="agenda-text">' + esc(t.id + ' · ' + t.name) + '</span>' +
      '<span class="sec-sub tabular">' + esc((t.dueDate || '') + (t.startTime ? ' ' + t.startTime : '')) + '</span>' +
    '</div>';
  }).join('') : '<div class="sec-sub">등록된 세부작업이 없습니다.</div>';

  const logsHtml = logs.length ? logs.map(function (l) {
    return '<div class="agenda-row" style="cursor:pointer;" onclick="closeModal();openLogModal(\'' + esc(l.id) + '\')">' +
      '<span class="agenda-time tabular">' + esc(shortMD(l.date)) + '</span>' +
      '<span class="agenda-text">' + esc(l.summary || l.id) + '</span>' +
      '<span class="pill pill-cat">' + esc(l.taskId || '') + '</span>' +
    '</div>';
  }).join('') : '<div class="sec-sub">최근 진행로그가 없습니다.</div>';

  const body = '' +
    '<div class="item-badges" style="margin-bottom:8px;">' +
      '<span class="pill pill-id">' + esc(p.id) + '</span>' +
      '<span class="pill ' + statusPillClass(p.status) + '">' + esc(p.status) + '</span>' +
      '<span class="pill pill-cat">' + esc(p.category) + '</span>' +
      '<span class="pill pill-cat">우선순위: ' + esc(p.priority) + '</span>' +
    '</div>' +
    '<div class="item-meta tabular" style="margin-bottom:8px;">' +
      '<span>📅 ' + esc(p.startDate || '-') + ' ~ ' + esc(p.endDate || '-') + '</span>' +
      '<span>진척률 <strong>' + p.progress + '%</strong> (' + p.doneTasks + '/' + p.totalTasks + ')</span>' +
      (p.budget ? '<span>예산 ' + esc(p.budget) + '만원</span>' : '') +
    '</div>' +
    (p.note ? '<div class="log-callout next" style="margin-bottom:12px;">' + esc(p.note) + '</div>' : '') +
    '<div class="sec-head"><span class="sec-title" style="font-size:13.5px;">📌 하위 세부작업 (' + tasks.length + ')</span><button type="button" class="btn btn-xs btn-soft" onclick="closeModal();openTaskModal(null,\'' + esc(p.id) + '\')">+ 작업 추가</button></div>' +
    '<div style="margin-bottom:14px;">' + tasksHtml + '</div>' +
    '<div class="sec-head"><span class="sec-title" style="font-size:13.5px;">📝 최근 진행로그</span></div>' +
    logsHtml;

  const folderBtn = p.folderUrl
    ? '<a class="btn btn-sm" href="' + esc(p.folderUrl) + '" target="_blank" rel="noopener">📁 폴더 열기</a>'
    : '<button type="button" class="btn btn-sm" onclick="runCreateFolder(\'' + esc(p.id) + '\')">📁 전용폴더 생성</button>';

  showModal(esc(p.name), body,
    folderBtn +
    '<button type="button" class="btn btn-sm btn-primary" onclick="closeModal();openProjectModal(\'' + esc(p.id) + '\')">✏️ 수정</button>'
  );
}

function buildOptions(list, cur) {
  return list.map(function (v) {
    return '<option value="' + esc(v) + '"' + (v === cur ? ' selected' : '') + '>' + esc(v) + '</option>';
  }).join('');
}

function openProjectModal(pid) {
  const p = pid ? STATE.data.projects.find(function (x) { return x.id === pid; }) : null;
  const dd = STATE.data.dropdowns;
  const body = '' +
    '<input type="hidden" id="fPrjId" value="' + esc(p ? p.id : '') + '">' +
    '<div class="form-group"><label class="form-label">프로젝트명 *</label><input class="input" id="fPrjName" value="' + esc(p ? p.name : '') + '" placeholder="예: 3라인 자동화 설비 개선"></div>' +
    '<div class="form-row-2">' +
      '<div class="form-group"><label class="form-label">카테고리</label><select class="select" id="fPrjCat">' + buildOptions(dd.category, p ? p.category : dd.category[0]) + '</select></div>' +
      '<div class="form-group"><label class="form-label">상태</label><select class="select" id="fPrjStat">' + buildOptions(dd.projectStatus, p ? p.status : '계획중') + '</select></div>' +
    '</div>' +
    '<div class="form-row-2">' +
      '<div class="form-group"><label class="form-label">우선순위</label><select class="select" id="fPrjPrio">' + buildOptions(dd.priority, p ? p.priority : '중간') + '</select></div>' +
      '<div class="form-group"><label class="form-label">예산 (만원)</label><input class="input" type="number" id="fPrjBudget" value="' + esc(p ? p.budget : '') + '" placeholder="선택 입력"></div>' +
    '</div>' +
    '<div class="form-row-2">' +
      '<div class="form-group"><label class="form-label">시작예정일</label><input class="input" type="date" id="fPrjStart" value="' + esc(p ? p.startDate : STATE.data.today) + '"></div>' +
      '<div class="form-group"><label class="form-label">목표완료일</label><input class="input" type="date" id="fPrjEnd" value="' + esc(p ? p.endDate : '') + '"></div>' +
    '</div>' +
    '<div class="form-group"><label class="form-label">목표 및 비고</label><textarea class="textarea" id="fPrjNote">' + esc(p ? p.note : '') + '</textarea></div>';

  showModal(p ? '프로젝트 수정 (' + esc(p.id) + ')' : '새 프로젝트 등록', body,
    '<button type="button" class="btn" onclick="closeModal()">취소</button>' +
    '<button type="button" class="btn btn-primary" id="btnSavePrj" onclick="submitProject()">저장</button>'
  );
}

function submitProject() {
  const name = document.getElementById('fPrjName').value.trim();
  if (!name) { showToast('프로젝트명을 입력하세요.', 'err'); return; }

  const existingId = document.getElementById('fPrjId').value.trim();
  const isNew = !existingId;
  const localId = existingId || generateLocalNextId(STATE.data.projects, 'PRJ-');
  const prjFields = {
    name: name,
    category: document.getElementById('fPrjCat').value,
    status: document.getElementById('fPrjStat').value,
    priority: document.getElementById('fPrjPrio').value,
    budget: document.getElementById('fPrjBudget').value,
    startDate: document.getElementById('fPrjStart').value,
    endDate: document.getElementById('fPrjEnd').value,
    note: document.getElementById('fPrjNote').value
  };

  if (isNew) {
    STATE.data.projects.push(Object.assign({
      id: localId,
      progress: 0,
      totalTasks: 0,
      doneTasks: 0,
      lastLogDate: '',
      folderUrl: ''
    }, prjFields));
  } else {
    const p = STATE.data.projects.find(function (x) { return x.id === existingId; });
    if (p) Object.assign(p, prjFields);
  }

  closeModal();
  commitLocalOptimisticRender();
  enqueueSyncOp('prj:' + localId, 'saveProject', Object.assign({
    id: isNew ? '' : existingId,
    fast: true
  }, prjFields), isNew ? localId : '');
}

function normalizePrevRefValue(rawPrev) {
  const v = String(rawPrev || '').trim();
  if (!v) return '';
  if (v.indexOf('task:') === 0 || v.indexOf('misc:') === 0) return v.split('@')[0];
  if (v.indexOf('TASK-') === 0) return 'task:' + v;
  if (v.indexOf('MISC-') === 0) return 'misc:' + v;
  return v;
}

function getDownstreamBaseUids(rootBaseUid) {
  const normRoot = normalizePrevRefValue(rootBaseUid);
  const out = {};
  if (!normRoot || !STATE.data) return out;
  const childrenByPrev = {};
  (STATE.data.tasks || []).forEach(function (t) {
    const p = normalizePrevRefValue(t.prevId);
    if (!p) return;
    if (!childrenByPrev[p]) childrenByPrev[p] = [];
    childrenByPrev[p].push('task:' + t.id);
  });
  (STATE.data.miscList || []).forEach(function (m) {
    const p = normalizePrevRefValue(m.prevId);
    if (!p) return;
    if (!childrenByPrev[p]) childrenByPrev[p] = [];
    childrenByPrev[p].push('misc:' + m.id);
  });
  const queue = (childrenByPrev[normRoot] || []).slice();
  const visited = {};
  visited[normRoot] = true;
  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur || visited[cur]) continue;
    visited[cur] = true;
    out[cur] = true;
    const kids = childrenByPrev[cur];
    if (kids && kids.length) {
      for (let i = 0; i < kids.length; i++) {
        if (!visited[kids[i]]) queue.push(kids[i]);
      }
    }
  }
  return out;
}

function buildPrevScheduleOptionsHtml(selfBaseUid, curPrevVal) {
  const normCur = normalizePrevRefValue(curPrevVal);
  const blocked = selfBaseUid ? getDownstreamBaseUids(selfBaseUid) : {};
  const miscList = STATE.data.miscList || [];
  const taskList = STATE.data.tasks || [];
  let found = !normCur;

  const miscOpts = miscList.filter(function (m) {
    return ('misc:' + m.id) !== selfBaseUid;
  }).map(function (m) {
    const val = 'misc:' + m.id;
    const sel = val === normCur;
    if (sel) found = true;
    const isBlocked = !!blocked[val] && !sel;
    const steps = parseMiscInlineSteps(m);
    const dateLbl = steps ? (shortMD(steps[0].date) + '~' + shortMD(steps[steps.length - 1].date)) : shortMD(m.date);
    const titleStr = firstLine(m.content).slice(0, 36);
    return '<option value="' + esc(val) + '"' + (sel ? ' selected' : '') + (isBlocked ? ' disabled' : '') + '>' +
      esc('🧰 ' + m.id + ' (' + dateLbl + ') [' + m.category + '] ' + titleStr + (isBlocked ? ' (후속 일정 - 순환방지)' : '')) +
    '</option>';
  }).join('');

  const taskOpts = taskList.filter(function (t) {
    return ('task:' + t.id) !== selfBaseUid;
  }).map(function (t) {
    const val = 'task:' + t.id;
    const sel = val === normCur;
    if (sel) found = true;
    const isBlocked = !!blocked[val] && !sel;
    const dateLbl = shortMD(t.dueDate || t.startDate);
    return '<option value="' + esc(val) + '"' + (sel ? ' selected' : '') + (isBlocked ? ' disabled' : '') + '>' +
      esc('📌 ' + t.id + ' (' + dateLbl + ') [' + t.projectId + '] ' + t.name.slice(0, 34) + (isBlocked ? ' (후속 일정 - 순환방지)' : '')) +
    '</option>';
  }).join('');

  return '<option value=""' + (!normCur ? ' selected' : '') + '>-- 선행 일정 연결 없음 (독립 일정) --</option>' +
    (!found && normCur ? '<option value="' + esc(normCur) + '" selected>' + esc(normCur) + '</option>' : '') +
    (miscOpts ? '<optgroup label="🧰 잡무 · 구매기록">' + miscOpts + '</optgroup>' : '') +
    (taskOpts ? '<optgroup label="📌 프로젝트 세부작업">' + taskOpts + '</optgroup>' : '');
}

function jumpModalChainStep(uid, stepDate, sameBase) {
  closeModal();
  if (sameBase && stepDate) {
    openCalendarAtDate(stepDate, 'day');
  } else {
    openCalItemModal(uid);
  }
}

function buildChainTimelineBoxHtml(baseUid, focusStepDate) {
  if (!baseUid) return '';
  const all = getUnifiedCalItems(true);
  let hit = null;
  for (let i = 0; i < all.length; i++) {
    if (all[i].baseUid === baseUid && all[i].chainMembers && all[i].chainMembers.length >= 2) {
      hit = all[i];
      break;
    }
  }
  if (!hit) return '';

  const members = hit.chainMembers;
  const jumpMonthDate = focusStepDate || members[members.length - 1].startDate;

  const rowsHtml = members.map(function (mem, idx) {
    const sameBase = mem.baseUid === baseUid;
    const isCur = sameBase && (!focusStepDate || mem.startDate === focusStepDate);
    const timeStr = mem.isTimed ? (' · ⏰ ' + mem.startTime + '~' + mem.endTime) : '';
    const detailStr = mem.isInlineStep ? firstLine(mem.stepDetail) : mem.shortTitle;
    return '<div class="chain-step-item' + (isCur ? ' is-cur' : '') + '" ' +
      'onclick="jumpModalChainStep(\'' + esc(mem.uid) + '\',\'' + esc(mem.startDate) + '\',' + (sameBase ? 'true' : 'false') + ')" ' +
      'title="' + esc(sameBase ? '클릭하면 해당 날짜 10분 일간 시간표로 이동합니다' : '클릭하면 연결된 일정 상세 창을 엽니다') + '">' +
        '<span class="pill pill-id tabular" style="flex-shrink:0;">' + (idx + 1) + '/' + members.length + '</span>' +
        '<div style="flex:1;min-width:0;">' +
          '<div class="tabular" style="font-size:11px;color:var(--text-muted);font-weight:700;">' +
            esc(mem.startDate + ' (' + dowKr(mem.startDate) + ')' + timeStr) + ' · ' + mem.icon + ' ' + esc(mem.baseId) +
          '</div>' +
          '<div style="margin-top:1px;word-break:break-word;">' + esc(detailStr) + '</div>' +
        '</div>' +
        '<span class="pill ' + statusPillClass(mem.status) + '" style="flex-shrink:0;">' + esc(mem.status) + '</span>' +
      '</div>';
  }).join('');

  return '<div class="chain-timeline-box">' +
    '<div class="chain-timeline-hdr">' +
      '<span>🏹 연속 진행 타임라인 (' + members.length + '단계 연결됨)</span>' +
      '<button type="button" class="btn btn-xs btn-soft" onclick="closeModal();STATE.calShowAllArrows=true;openCalendarAtDate(\'' + esc(jumpMonthDate) + '\',\'month\')">캘린더 화살표 보기 →</button>' +
    '</div>' +
    '<div class="chain-step-list">' + rowsHtml + '</div>' +
  '</div>';
}

function openFollowUpFromTask(tid) {
  const src = STATE.data.tasks.find(function (x) { return x.id === tid; });
  if (!src) return;
  const nextDate = addDays(src.dueDate || src.startDate || STATE.data.today, 1);
  closeModal();
  openTaskModal(null, src.projectId, {
    date: nextDate,
    startTime: src.startTime || '',
    endTime: src.endTime || '',
    phase: src.phase,
    prevId: 'task:' + src.id,
    namePrefix: src.name + ' (후속) '
  });
}

function openFollowUpFromMisc(mid) {
  const src = STATE.data.miscList.find(function (x) { return x.id === mid; });
  if (!src) return;
  const steps = parseMiscInlineSteps(src);
  const lastDate = steps ? steps[steps.length - 1].date : (src.date || STATE.data.today);
  const nextDate = addDays(lastDate, 1);
  const topic = (steps && steps[0].topic) ? steps[0].topic : firstLine(src.content).split('>')[0].trim();
  closeModal();
  openMiscModal(null, {
    date: nextDate,
    startTime: src.startTime || '',
    endTime: src.endTime || '',
    category: src.category,
    owner: src.owner || '',
    prevId: 'misc:' + src.id,
    contentPrefix: topic ? (topic + ' - ') : ''
  });
}

function appendDatedArrowToMiscInput() {
  const ta = document.getElementById('fMiscContent');
  if (!ta) return;
  const refYmd = (STATE.tab === 'calendar' && STATE.calDate) ? STATE.calDate : STATE.data.today;
  const dt = parseYMD(refYmd) || new Date();
  const mdStr = (dt.getMonth() + 1) + '/' + dt.getDate();
  const cur = ta.value;
  const sep = (!cur || /\n\s*$/.test(cur)) ? '' : '\n';
  ta.value = cur + sep + '>> ' + mdStr + ' ';
  ta.focus();
  ta.selectionStart = ta.selectionEnd = ta.value.length;
}

function openTaskModal(tid, presetPrjId, presetSched) {
  const t = tid ? STATE.data.tasks.find(function (x) { return x.id === tid; }) : null;
  const dd = STATE.data.dropdowns;
  const prjId = t ? t.projectId : (presetPrjId || (STATE.data.projects[0] ? STATE.data.projects[0].id : ''));
  const prjOpts = STATE.data.projects.map(function (p) {
    return '<option value="' + esc(p.id) + '"' + (p.id === prjId ? ' selected' : '') + '>' + esc(p.id + ' · ' + p.name) + '</option>';
  }).join('');
  const pct = t ? t.progress : 0;
  const defDate = (presetSched && presetSched.date) ? presetSched.date : STATE.data.today;
  const curStartTime = t ? (t.startTime || '') : ((presetSched && presetSched.startTime) || '');
  const curEndTime = t ? (t.endTime || '') : ((presetSched && presetSched.endTime) || '');
  const curPrevId = t ? (t.prevId || '') : ((presetSched && presetSched.prevId) || '');
  const defPhase = t ? t.phase : ((presetSched && presetSched.phase) || dd.phase[0]);
  const defName = t ? t.name : ((presetSched && presetSched.namePrefix) || '');
  const chainBoxHtml = t ? buildChainTimelineBoxHtml('task:' + t.id, '') : '';

  const body = '' +
    '<input type="hidden" id="fTaskId" value="' + esc(t ? t.id : '') + '">' +
    chainBoxHtml +
    '<div class="form-group"><label class="form-label">소속 프로젝트 *</label><select class="select" id="fTaskPrj">' + prjOpts + '</select></div>' +
    '<div class="form-group"><label class="form-label">세부작업명 *</label><input class="input" id="fTaskName" value="' + esc(defName) + '" placeholder="예: 견적 검토 및 일정 확정"></div>' +
    '<div class="form-row-2">' +
      '<div class="form-group"><label class="form-label">단계(Phase)</label><select class="select" id="fTaskPhase">' + buildOptions(dd.phase, defPhase) + '</select></div>' +
      '<div class="form-group"><label class="form-label">상태</label><select class="select" id="fTaskStat">' + buildOptions(dd.taskStatus, t ? t.status : '진행중') + '</select></div>' +
    '</div>' +
    '<div class="form-row-2">' +
      '<div class="form-group"><label class="form-label">시작일</label><input class="input" type="date" id="fTaskStart" value="' + esc(t ? t.startDate : defDate) + '"></div>' +
      '<div class="form-group"><label class="form-label">마감일</label><input class="input" type="date" id="fTaskDue" value="' + esc(t ? t.dueDate : defDate) + '"></div>' +
    '</div>' +
    '<div class="form-row-2">' +
      '<div class="form-group">' +
        '<label class="form-label">시작시간 (10분 단위)</label>' +
        '<select class="select tabular" id="fTaskStartTime" onchange="syncEndTimeSelect(\'fTaskStartTime\',\'fTaskEndTime\')">' + build10MinTimeOptions(curStartTime, false) + '</select>' +
      '</div>' +
      '<div class="form-group">' +
        '<label class="form-label" style="display:flex;justify-content:space-between;"><span>종료시간 (10분 단위)</span><button type="button" style="border:none;background:none;color:var(--primary);font-size:11px;font-weight:700;padding:0;" onclick="document.getElementById(\'fTaskStartTime\').value=\'\';document.getElementById(\'fTaskEndTime\').value=\'\';">종일로 초기화</button></label>' +
        '<select class="select tabular" id="fTaskEndTime">' + build10MinTimeOptions(curEndTime, true) + '</select>' +
      '</div>' +
    '</div>' +
    '<div class="form-group">' +
      '<label class="form-label">🔗 선행(이전) 일정 화살표 연결</label>' +
      '<select class="select" id="fTaskPrevId">' + buildPrevScheduleOptionsHtml(t ? ('task:' + t.id) : '', curPrevId) + '</select>' +
    '</div>' +
    '<div class="form-group">' +
      '<label class="form-label">진척률: <strong id="fTaskPctVal" class="tabular">' + pct + '%</strong></label>' +
      '<input type="range" min="0" max="100" step="10" id="fTaskPct" value="' + pct + '" style="width:100%;accent-color:var(--primary);" oninput="document.getElementById(\'fTaskPctVal\').textContent=this.value+\'%\'">' +
    '</div>' +
    '<div class="form-group"><label class="form-label">산출물 및 메모</label><textarea class="textarea" id="fTaskMemo">' + esc(t ? t.memo : '') + '</textarea></div>';

  showModal(t ? '세부작업 수정 (' + esc(t.id) + ')' : '새 세부작업 추가', body,
    (t
      ? '<button type="button" class="btn btn-soft" onclick="closeModal();openLogModal(null,\'' + esc(t.id) + '\')">📝 로그 쓰기</button>' +
        '<button type="button" class="btn btn-soft" style="margin-right:auto;" onclick="openFollowUpFromTask(\'' + esc(t.id) + '\')" title="이 작업에서 화살표로 이어지는 다음 날짜 후속 작업을 생성합니다">↪ 후속 일정 잇기</button>'
      : '') +
    '<button type="button" class="btn" onclick="closeModal()">취소</button>' +
    '<button type="button" class="btn btn-primary" id="btnSaveTask" onclick="submitTask()">저장</button>'
  );
}

function submitTask() {
  const name = document.getElementById('fTaskName').value.trim();
  if (!name) { showToast('세부작업명을 입력하세요.', 'err'); return; }
  const stTime = document.getElementById('fTaskStartTime').value;
  let enTime = document.getElementById('fTaskEndTime').value;
  if (stTime && (!enTime || timeToMins(enTime) <= timeToMins(stTime))) {
    enTime = minsToTime(Math.min(1440, timeToMins(stTime) + 60));
  }
  const prevIdVal = document.getElementById('fTaskPrevId') ? document.getElementById('fTaskPrevId').value.trim() : '';
  const cleanMemo = stripTimeTag(document.getElementById('fTaskMemo').value);
  const existingId = document.getElementById('fTaskId').value.trim();
  const isNew = !existingId;
  if (!isNew && prevIdVal) {
    const normPrev = normalizePrevRefValue(prevIdVal);
    if (normPrev === ('task:' + existingId) || getDownstreamBaseUids('task:' + existingId)[normPrev]) {
      showToast('후속 일정을 선행으로 지정하면 순환 오류가 발생합니다.', 'err');
      return;
    }
  }
  const localId = existingId || generateLocalNextId(STATE.data.tasks, 'TASK-');
  const statusVal = document.getElementById('fTaskStat').value;
  const pctVal = statusVal === '완료' ? 100 : Number(document.getElementById('fTaskPct').value);
  const sDateVal = document.getElementById('fTaskStart').value;
  let dDateVal = document.getElementById('fTaskDue').value || sDateVal;
  if (sDateVal && dDateVal && dDateVal < sDateVal) dDateVal = sDateVal;
  const prjIdVal = document.getElementById('fTaskPrj').value;
  const phaseVal = document.getElementById('fTaskPhase').value;

  const taskFields = {
    projectId: prjIdVal,
    phase: phaseVal,
    name: name,
    status: statusVal,
    startDate: sDateVal,
    dueDate: dDateVal,
    progress: pctVal,
    memo: cleanMemo,
    startTime: stTime || '',
    endTime: stTime ? enTime : '',
    prevId: prevIdVal
  };

  if (isNew) {
    STATE.data.tasks.push(Object.assign({ id: localId, projectName: '', delayStatus: '정상' }, taskFields));
  } else {
    const t = STATE.data.tasks.find(function (x) { return x.id === existingId; });
    if (t) Object.assign(t, taskFields);
  }

  closeModal();
  commitLocalOptimisticRender();
  enqueueSyncOp('task:' + localId, 'saveTask', buildSaveTaskPayloadFromState(localId, isNew), isNew ? localId : '');
}

function filterMiscEqOptions(selectedId) {
  const qEl = document.getElementById('fMiscEqSearch');
  const sel = document.getElementById('fMiscEqId');
  if (!sel) return;
  const q = qEl ? qEl.value.trim().toLowerCase() : '';
  const curVal = selectedId !== undefined ? selectedId : sel.value;
  const equips = (STATE.data && Array.isArray(STATE.data.equipments)) ? STATE.data.equipments : [];
  const filtered = equips.filter(function (e) {
    if (e.id === curVal) return true;
    if (!q) return true;
    return (e.id + ' ' + e.stdName + ' ' + (e.grp || '') + ' ' + (e.mgmtNo || '')).toLowerCase().indexOf(q) !== -1;
  }).slice(0, 120);
  sel.innerHTML = '<option value="">(일반 잡무 — 설비 미연동)</option>' + filtered.map(function (e) {
    return '<option value="' + esc(e.id) + '"' + (e.id === curVal ? ' selected' : '') + '>' + esc(e.stdName) + '</option>';
  }).join('');
  onMiscEqChange();
}

function onMiscEqChange() {
  const sel = document.getElementById('fMiscEqId');
  const optsBox = document.getElementById('fMiscFacOptions');
  const linkBtn = document.getElementById('fMiscFacHistLink');
  const eqId = sel ? sel.value.trim() : '';
  if (optsBox) optsBox.classList.toggle('hidden', !eqId);
  if (linkBtn) {
    linkBtn.classList.toggle('hidden', !eqId);
    if (eqId) linkBtn.href = getFacilityHistoryUrl(eqId);
  }
}

function openMiscModal(mid, presetSched, focusStepDate) {
  const m = mid ? STATE.data.miscList.find(function (x) { return x.id === mid; }) : null;
  const dd = STATE.data.dropdowns;
  const defDate = (presetSched && presetSched.date) ? presetSched.date : STATE.data.today;
  const curStartTime = m ? (m.startTime || '') : ((presetSched && presetSched.startTime) || '');
  const curEndTime = m ? (m.endTime || '') : ((presetSched && presetSched.endTime) || '');
  const curPrevId = m ? (m.prevId || '') : ((presetSched && presetSched.prevId) || '');
  const defCat = m ? m.category : ((presetSched && presetSched.category) || '구매요청');
  const defOwner = m ? m.owner : ((presetSched && presetSched.owner) || '');
  const defContent = m ? m.content : ((presetSched && presetSched.contentPrefix) || '');
  const defEqId = m ? (m.eqId || '') : ((presetSched && presetSched.eqId) || '');
  const defFacLogId = m ? (m.facLogId || '') : '';
  const defFacWorkType = m ? (m.facWorkType || '고장수리') : '고장수리';
  const facWorkTypes = dd.facWorkTypes || ['고장수리', '예방점검', '부품교체', '설비제작', '동파방지', '개선작업', '기타'];
  const hasEquips = Array.isArray(STATE.data.equipments) && STATE.data.equipments.length > 0;
  const chainBoxHtml = m ? buildChainTimelineBoxHtml('misc:' + m.id, focusStepDate || '') : '';

  const facSectionHtml =
    '<div class="fac-sync-box' + (defFacLogId ? ' is-linked' : '') + '">' +
      '<div class="fac-sync-hdr">' +
        '<span>🏭 공장 설비 연동 (선택 · 이중입력 방지)</span>' +
        '<a id="fMiscFacHistLink" class="' + (defEqId ? '' : 'hidden') + '" href="' + esc(getFacilityHistoryUrl(defEqId)) + '" target="_blank" rel="noopener" style="font-size:11.5px;color:var(--primary);text-decoration:none;">설비 이력 ↗</a>' +
      '</div>' +
      (hasEquips
        ? '<input class="input" style="margin-bottom:6px;" id="fMiscEqSearch" placeholder="설비명 · ID(EQ-) · 라인 빠른 검색..." oninput="filterMiscEqOptions()" />' +
          '<select class="select" id="fMiscEqId" onchange="onMiscEqChange()"><option value="">(일반 잡무 — 설비 미연동)</option></select>'
        : '<input class="input" id="fMiscEqId" value="' + esc(defEqId) + '" placeholder="예: EQ-342 (Code.gs v5.8 배포 시 전체 목록 검색 지원)" oninput="onMiscEqChange()" />') +
      '<input type="hidden" id="fMiscFacLogId" value="' + esc(defFacLogId) + '">' +
      '<div id="fMiscFacOptions" class="' + (defEqId ? '' : 'hidden') + '" style="margin-top:8px;">' +
        '<div class="form-row-2" style="margin-bottom:4px;">' +
          '<div class="form-group" style="margin-bottom:0;"><label class="form-label">설비일지 구분</label><select class="select" id="fMiscFacWorkType">' + buildOptions(facWorkTypes, defFacWorkType) + '</select></div>' +
          '<div class="form-group" style="margin-bottom:0;"><label class="form-label">연동 상태</label><div style="padding:9px 10px;border-radius:var(--radius-sm);background:#fff;border:1px solid var(--border);font-size:12px;font-weight:700;color:' + (defFacLogId ? '#1d4ed8' : 'var(--text-muted)') + ';">' + (defFacLogId ? ('🔗 ' + esc(defFacLogId) + ' 연동됨') : '신규 연동 대기') + '</div></div>' +
        '</div>' +
        '<label class="check-row-inline">' +
          '<input type="checkbox" id="fMiscSyncFac" ' + ((defFacLogId || !m) ? 'checked' : '') + (defFacLogId ? ' disabled' : '') + ' />' +
          '<span>' + (defFacLogId ? '연동된 설비일지(' + esc(defFacLogId) + ')의 날짜·상태·설비 자동 동기화 중' : '저장 시 공장 설비 앱 [설비_일지기록]에도 자동 등록') + '</span>' +
        '</label>' +
      '</div>' +
    '</div>';

  const body = '' +
    '<input type="hidden" id="fMiscId" value="' + esc(m ? m.id : '') + '">' +
    chainBoxHtml +
    facSectionHtml +
    '<div class="form-row-2">' +
      '<div class="form-group"><label class="form-label">기준(최초) 날짜</label><input class="input" type="date" id="fMiscDate" value="' + esc(m ? m.date : defDate) + '"></div>' +
      '<div class="form-group"><label class="form-label">상태</label><select class="select" id="fMiscStat">' + buildOptions(dd.miscStatus, m ? m.status : '진행중') + '</select></div>' +
    '</div>' +
    '<div class="form-row-2">' +
      '<div class="form-group">' +
        '<label class="form-label">시작시간 (10분 단위)</label>' +
        '<select class="select tabular" id="fMiscStartTime" onchange="syncEndTimeSelect(\'fMiscStartTime\',\'fMiscEndTime\')">' + build10MinTimeOptions(curStartTime, false) + '</select>' +
      '</div>' +
      '<div class="form-group">' +
        '<label class="form-label" style="display:flex;justify-content:space-between;"><span>종료시간 (10분 단위)</span><button type="button" style="border:none;background:none;color:var(--primary);font-size:11px;font-weight:700;padding:0;" onclick="document.getElementById(\'fMiscStartTime\').value=\'\';document.getElementById(\'fMiscEndTime\').value=\'\';">종일로 초기화</button></label>' +
        '<select class="select tabular" id="fMiscEndTime">' + build10MinTimeOptions(curEndTime, true) + '</select>' +
      '</div>' +
    '</div>' +
    '<div class="form-row-2">' +
      '<div class="form-group"><label class="form-label">분류</label><select class="select" id="fMiscCat">' + buildOptions(dd.miscCategory, defCat) + '</select></div>' +
      '<div class="form-group"><label class="form-label">담당자</label><input class="input" id="fMiscOwner" value="' + esc(defOwner) + '" placeholder="선택 입력"></div>' +
    '</div>' +
    '<div class="form-group">' +
      '<label class="form-label">🔗 선행(이전) 일정 화살표 연결</label>' +
      '<select class="select" id="fMiscPrevId">' + buildPrevScheduleOptionsHtml(m ? ('misc:' + m.id) : '', curPrevId) + '</select>' +
    '</div>' +
    '<div class="form-group">' +
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px;">' +
        '<label class="form-label" style="margin-bottom:0;">내용 * <span style="font-weight:500;font-size:11px;color:var(--text-muted);">(내용에 &gt;&gt; 12/14 처럼 적으면 날짜별 자동 화살표 연결!)</span></label>' +
        '<button type="button" class="btn btn-xs btn-soft" onclick="appendDatedArrowToMiscInput()">+ &gt;&gt; 날짜 줄 추가</button>' +
      '</div>' +
      '<textarea class="textarea" style="min-height:118px;" id="fMiscContent" placeholder="예: ZR9 라인 전기배관 공사 > 12/8 전선관 60% 완료 >> 12/14 분전함 추가 제작">' + esc(defContent) + '</textarea>' +
    '</div>';

  showModal(m ? '잡무·구매 기록 수정 (' + esc(m.id) + ')' : '새 잡무·구매 기록', body,
    (m ? '<button type="button" class="btn btn-soft" style="margin-right:auto;" onclick="openFollowUpFromMisc(\'' + esc(m.id) + '\')" title="이 기록에서 화살표로 이어지는 별도 후속 일정을 새로 생성합니다">↪ 후속 일정 잇기</button>' : '') +
    '<button type="button" class="btn" onclick="closeModal()">취소</button>' +
    '<button type="button" class="btn btn-primary" id="btnSaveMisc" onclick="submitMisc()">저장</button>'
  );
  if (hasEquips) filterMiscEqOptions(defEqId);
}

function submitMisc() {
  const rawInput = document.getElementById('fMiscContent').value.trim();
  if (!rawInput) { showToast('내용을 입력하세요.', 'err'); return; }
  const stTime = document.getElementById('fMiscStartTime').value;
  let enTime = document.getElementById('fMiscEndTime').value;
  if (stTime && (!enTime || timeToMins(enTime) <= timeToMins(stTime))) {
    enTime = minsToTime(Math.min(1440, timeToMins(stTime) + 60));
  }
  const prevIdVal = document.getElementById('fMiscPrevId') ? document.getElementById('fMiscPrevId').value.trim() : '';
  const cleanContent = stripTimeTag(rawInput);
  const existingId = document.getElementById('fMiscId').value.trim();
  const isNew = !existingId;
  if (!isNew && prevIdVal) {
    const normPrev = normalizePrevRefValue(prevIdVal);
    if (normPrev === ('misc:' + existingId) || getDownstreamBaseUids('misc:' + existingId)[normPrev]) {
      showToast('후속 일정을 선행으로 지정하면 순환 오류가 발생합니다.', 'err');
      return;
    }
  }
  const localId = existingId || generateLocalNextId(STATE.data.miscList, 'MISC-');

  const eqIdEl = document.getElementById('fMiscEqId');
  const eqIdVal = eqIdEl ? eqIdEl.value.trim() : '';
  const facLogIdEl = document.getElementById('fMiscFacLogId');
  const facLogIdVal = facLogIdEl ? facLogIdEl.value.trim() : '';
  const facWtEl = document.getElementById('fMiscFacWorkType');
  const facWtVal = (eqIdVal && facWtEl) ? facWtEl.value : '';
  const syncFacEl = document.getElementById('fMiscSyncFac');
  const syncFacVal = Boolean(eqIdVal) && Boolean((syncFacEl && syncFacEl.checked) || facLogIdVal);

  const miscFields = {
    date: document.getElementById('fMiscDate').value || STATE.data.today,
    category: document.getElementById('fMiscCat').value,
    status: document.getElementById('fMiscStat').value,
    owner: document.getElementById('fMiscOwner').value.trim(),
    content: cleanContent,
    startTime: stTime || '',
    endTime: stTime ? enTime : '',
    prevId: prevIdVal,
    eqId: eqIdVal,
    facLogId: facLogIdVal,
    facWorkType: facWtVal,
    syncToFacility: syncFacVal
  };

  if (isNew) {
    STATE.data.miscList.unshift(Object.assign({ id: localId }, miscFields));
  } else {
    const m = STATE.data.miscList.find(function (x) { return x.id === existingId; });
    if (m) Object.assign(m, miscFields);
  }

  closeModal();
  commitLocalOptimisticRender();
  enqueueSyncOp('misc:' + localId, 'saveMisc', buildSaveMiscPayloadFromState(localId, isNew), isNew ? localId : '');
}

function openGcalModal(evId) {
  const ev = STATE.data.gcalEvents.find(function (x) { return x.id === evId; });
  if (!ev) return;
  const st = cleanHHMM(ev.startTime);
  const et = cleanHHMM(ev.endTime) || (st ? minsToTime(Math.min(1440, timeToMins(st) + 60)) : '');

  const body = '' +
    '<input type="hidden" id="fGcalId" value="' + esc(ev.id) + '">' +
    '<div class="item-badges" style="margin-bottom:8px;">' +
      '<span class="pill pill-prog">📅 구글 캘린더 연동 일정</span>' +
      (ev.location ? '<span class="pill pill-cat">📍 ' + esc(ev.location) + '</span>' : '') +
    '</div>' +
    '<div class="item-title" style="font-size:15.5px;margin-bottom:10px;">' + esc(ev.title) + '</div>' +
    (ev.memo ? '<div class="log-callout next" style="margin-bottom:12px;">' + esc(ev.memo) + '</div>' : '') +
    '<div class="form-group"><label class="form-label">일정 날짜</label><input class="input" type="date" id="fGcalDate" value="' + esc(ev.date) + '"></div>' +
    '<div class="form-row-2">' +
      '<div class="form-group">' +
        '<label class="form-label">시작시간 (10분 단위)</label>' +
        '<select class="select tabular" id="fGcalStartTime" onchange="syncEndTimeSelect(\'fGcalStartTime\',\'fGcalEndTime\')">' + build10MinTimeOptions(st, false) + '</select>' +
      '</div>' +
      '<div class="form-group">' +
        '<label class="form-label" style="display:flex;justify-content:space-between;"><span>종료시간 (10분 단위)</span><button type="button" style="border:none;background:none;color:var(--primary);font-size:11px;font-weight:700;padding:0;" onclick="document.getElementById(\'fGcalStartTime\').value=\'\';document.getElementById(\'fGcalEndTime\').value=\'\';">종일 전환</button></label>' +
        '<select class="select tabular" id="fGcalEndTime">' + build10MinTimeOptions(et, true) + '</select>' +
      '</div>' +
    '</div>';

  showModal('📅 구글 캘린더 일정 조정', body,
    '<button type="button" class="btn" onclick="closeModal()">닫기</button>' +
    '<button type="button" class="btn btn-primary" onclick="submitGcalScheduleModal()">일정 반영</button>'
  );
}

function submitGcalScheduleModal() {
  const id = document.getElementById('fGcalId').value;
  const dateVal = document.getElementById('fGcalDate').value;
  const st = document.getElementById('fGcalStartTime').value;
  let et = document.getElementById('fGcalEndTime').value;
  if (st && (!et || timeToMins(et) <= timeToMins(st))) {
    et = minsToTime(Math.min(1440, timeToMins(st) + 60));
  }
  const item = findCalItemByUid('gcal:' + id);
  if (!item) { closeModal(); return; }
  const payload = applyOptimisticScheduleUpdate(item, {
    date: dateVal,
    startTime: st,
    endTime: st ? et : '',
    allDay: !st
  });
  closeModal();
  persistScheduleChange(payload);
}

// 빈 시간대(10분 슬롯) 드래그 또는 [+ 일정 추가] 클릭 시 열리는 빠른 일정 생성 모달
function openQuickCalCreateModal(dateStr, startTime, endTime) {
  const ymd = dateStr || STATE.calDate || STATE.data.today;
  const schedLabel = startTime
    ? (ymd + ' (' + dowKr(ymd) + ') · ⏰ ' + startTime + ' ~ ' + endTime)
    : (ymd + ' (' + dowKr(ymd) + ') · 종일 / 시간 선택 가능');

  const body = '' +
    '<div class="auto-link-box tabular" style="margin-bottom:14px;">📅 선택한 시간: <strong>' + esc(schedLabel) + '</strong></div>' +
    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">' +
      '<button type="button" class="item-card clickable" style="text-align:center;padding:16px 10px;" ' +
        'onclick="closeModal();openMiscModal(null,{date:\'' + esc(ymd) + '\',startTime:\'' + esc(startTime || '') + '\',endTime:\'' + esc(endTime || '') + '\'})">' +
        '<div style="font-size:24px;margin-bottom:6px;">🧰</div>' +
        '<div style="font-weight:800;font-size:14px;color:var(--text);">잡무 · 구매기록 추가</div>' +
        '<div class="sec-sub" style="margin-top:3px;">현장 잡무, 구매요청, 설비점검</div>' +
      '</button>' +
      '<button type="button" class="item-card clickable" style="text-align:center;padding:16px 10px;" ' +
        'onclick="closeModal();openTaskModal(null,null,{date:\'' + esc(ymd) + '\',startTime:\'' + esc(startTime || '') + '\',endTime:\'' + esc(endTime || '') + '\'})">' +
        '<div style="font-size:24px;margin-bottom:6px;">📌</div>' +
        '<div style="font-weight:800;font-size:14px;color:var(--text);">프로젝트 세부작업 추가</div>' +
        '<div class="sec-sub" style="margin-top:3px;">프로젝트 소속 WBS 세부작업</div>' +
      '</button>' +
    '</div>';

  showModal('+ 새 일정 등록 유형 선택', body,
    '<button type="button" class="btn" onclick="closeModal()">취소</button>'
  );
}

function openLogModal(lid, presetTaskId) {
  const l = lid ? STATE.data.logs.find(function (x) { return x.id === lid; }) : null;
  const dd = STATE.data.dropdowns;
  STATE.pendingPhotos = [];
  const curTaskId = l ? l.taskId : (presetTaskId || '');

  const groupsHtml = '<option value="">-- 관련 세부작업(TASK-ID) 선택 --</option>' +
    STATE.data.projects.map(function (p) {
      const pts = STATE.data.tasks.filter(function (t) { return t.projectId === p.id; });
      if (!pts.length) return '';
      return '<optgroup label="' + esc(p.id + ' · ' + p.name) + '">' +
        pts.map(function (t) {
          return '<option value="' + esc(t.id) + '"' + (t.id === curTaskId ? ' selected' : '') + '>' +
            esc(t.id + ' · ' + t.name + ' [' + t.status + ']') + '</option>';
        }).join('') + '</optgroup>';
    }).join('');

  const body = '' +
    '<input type="hidden" id="fLogId" value="' + esc(l ? l.id : '') + '">' +
    '<div class="form-group">' +
      '<label class="form-label">관련 작업 (TASK-ID) * <span style="font-weight:400;color:var(--text-muted);">프로젝트ID 자동 연동</span></label>' +
      '<select class="select" id="fLogTask" onchange="updateAutoLinkedProject()">' + groupsHtml + '</select>' +
    '</div>' +
    '<div class="auto-link-box" id="autoPrjPreview">🔗 작업을 선택하면 프로젝트가 자동으로 연결됩니다.</div>' +
    '<div class="form-row-2">' +
      '<div class="form-group"><label class="form-label">기록일자</label><input class="input" type="date" id="fLogDate" value="' + esc(l ? l.date : STATE.data.today) + '"></div>' +
      '<div class="form-group"><label class="form-label">기록유형</label><select class="select" id="fLogType">' + buildOptions(dd.logType, l ? l.logType : '진행기록') + '</select></div>' +
    '</div>' +
    '<div class="form-group"><label class="form-label">진행요약 (제목) *</label><input class="input" id="fLogSummary" value="' + esc(l ? l.summary : '') + '" placeholder="예: 턴테이블 라인 현장 실사 및 견적 협의"></div>' +
    '<div class="form-group"><label class="form-label">상세 진행내용</label><textarea class="textarea" id="fLogDetails" placeholder="작업 내용, 협의 결과, 측정 수치 등">' + esc(l ? l.details : '') + '</textarea></div>' +
    '<div class="form-group"><label class="form-label">이슈 및 조치사항</label><textarea class="textarea" style="min-height:60px;" id="fLogIssues">' + esc(l ? l.issues : '') + '</textarea></div>' +
    '<div class="form-group"><label class="form-label">다음 액션아이템</label><textarea class="textarea" style="min-height:60px;" id="fLogNext">' + esc(l ? l.nextAction : '') + '</textarea></div>' +
    '<div class="form-group">' +
      '<label class="form-label">현장사진 첨부 (자동 압축 후 드라이브 저장)</label>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
        '<label class="btn btn-sm btn-soft" style="cursor:pointer;">📷 카메라 촬영<input type="file" accept="image/*" capture="environment" style="display:none;" onchange="handlePhotoPick(this.files);this.value=\'\';"></label>' +
        '<label class="btn btn-sm" style="cursor:pointer;">🖼 앨범에서 선택<input type="file" accept="image/*" multiple style="display:none;" onchange="handlePhotoPick(this.files);this.value=\'\';"></label>' +
      '</div>' +
      '<div class="upload-preview-list" id="uploadPreviewList"></div>' +
    '</div>';

  showModal(l ? '진행로그 수정 (' + esc(l.id) + ')' : '새 진행로그 작성', body,
    '<button type="button" class="btn" onclick="closeModal()">취소</button>' +
    '<button type="button" class="btn btn-primary" id="btnSaveLog" onclick="submitLog()">저장</button>'
  );
  updateAutoLinkedProject();
}

function updateAutoLinkedProject() {
  const sel = document.getElementById('fLogTask');
  const box = document.getElementById('autoPrjPreview');
  if (!sel || !box) return;
  const t = STATE.data.tasks.find(function (x) { return x.id === sel.value; });
  if (t) {
    box.innerHTML = '🔗 자동 연결 프로젝트: <strong>' + esc(t.projectId) + '</strong> · ' + esc(t.projectName);
  } else {
    box.innerHTML = '🔗 작업을 선택하면 프로젝트가 자동으로 연결됩니다.';
  }
}

function compressImageFile(file) {
  return new Promise(function (resolve, reject) {
    const reader = new FileReader();
    reader.onerror = function () { reject(new Error('파일 읽기 실패')); };
    reader.onload = function (ev) {
      const img = new Image();
      img.onerror = function () { reject(new Error('이미지 디코딩 실패')); };
      img.onload = function () {
        const maxDim = 1280;
        let w = img.width, h = img.height;
        if (w > maxDim || h > maxDim) {
          if (w >= h) { h = Math.round(h * maxDim / w); w = maxDim; }
          else { w = Math.round(w * maxDim / h); h = maxDim; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        canvas.getContext('2d').drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
        const sizeKb = Math.round((dataUrl.length * 3 / 4) / 1024);
        resolve({ dataUrl: dataUrl, mimeType: 'image/jpeg', caption: '', sizeKb: sizeKb });
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function handlePhotoPick(fileList) {
  if (!fileList || !fileList.length) return;
  const arr = Array.prototype.slice.call(fileList);
  showToast('사진 자동 압축 중...', '');
  Promise.all(arr.map(compressImageFile)).then(function (items) {
    STATE.pendingPhotos = STATE.pendingPhotos.concat(items);
    renderPendingPhotos();
    showToast(items.length + '장 준비 완료', 'ok');
  }).catch(function (err) { showToast('사진 처리 실패: ' + err.message, 'err'); });
}

function renderPendingPhotos() {
  const wrap = document.getElementById('uploadPreviewList');
  if (!wrap) return;
  wrap.innerHTML = STATE.pendingPhotos.map(function (p, idx) {
    return '<div class="upload-preview-item">' +
      '<img src="' + p.dataUrl + '" alt="">' +
      '<div style="flex:1;min-width:0;">' +
        '<input class="input" style="padding:6px 8px;font-size:12.5px;" placeholder="사진 설명 입력 (예: 메인 허브 배선)" value="' + esc(p.caption) + '" oninput="STATE.pendingPhotos[' + idx + '].caption=this.value">' +
        '<div class="sec-sub" style="margin-top:2px;">압축 크기 약 ' + p.sizeKb + 'KB</div>' +
      '</div>' +
      '<button type="button" class="icon-btn" style="width:30px;height:30px;" onclick="STATE.pendingPhotos.splice(' + idx + ',1);renderPendingPhotos()">✕</button>' +
    '</div>';
  }).join('');
}

async function submitLog() {
  const taskId = document.getElementById('fLogTask').value;
  const summary = document.getElementById('fLogSummary').value.trim();
  if (!taskId) { showToast('관련 작업(TASK-ID)을 선택하세요.', 'err'); return; }
  if (!summary) { showToast('진행요약(제목)을 입력하세요.', 'err'); return; }

  const existingId = document.getElementById('fLogId').value.trim();
  const logDate = document.getElementById('fLogDate').value || STATE.data.today;
  const logType = document.getElementById('fLogType').value;
  const details = document.getElementById('fLogDetails').value;
  const issues = document.getElementById('fLogIssues').value;
  const nextAction = document.getElementById('fLogNext').value;
  const linkedTask = STATE.data.tasks.find(function (x) { return x.id === taskId; }) || {};
  const totalPhotos = STATE.pendingPhotos.length;

  // 사진 첨부가 없는 일반 텍스트 진행로그는 0초 즉시 반영 + 백그라운드 저장!
  if (totalPhotos === 0) {
    const isNew = !existingId;
    const localId = existingId || generateLocalNextId(STATE.data.logs, 'LOG-');
    const logObj = {
      id: localId,
      date: logDate,
      projectId: linkedTask.projectId || '',
      projectName: linkedTask.projectName || '',
      taskId: taskId,
      logType: logType,
      summary: summary,
      details: details,
      issues: issues,
      nextAction: nextAction,
      reportUrl: ''
    };
    if (isNew) {
      STATE.data.logs.unshift(logObj);
    } else {
      const target = STATE.data.logs.find(function (x) { return x.id === existingId; });
      if (target) {
        logObj.reportUrl = target.reportUrl || '';
        Object.assign(target, logObj);
      }
    }
    closeModal();
    commitLocalOptimisticRender();
    showToast('진행로그가 즉시 반영되었습니다 (백그라운드 저장중)', 'ok');
    enqueueSyncOp('log:' + localId, 'saveLog', {
      id: isNew ? '' : existingId,
      taskId: taskId,
      projectId: linkedTask.projectId || '',
      date: logDate,
      logType: logType,
      summary: summary,
      details: details,
      issues: issues,
      nextAction: nextAction,
      fast: true
    }, isNew ? localId : '');
    return;
  }

  const btn = document.getElementById('btnSaveLog');
  btn.disabled = true; btn.textContent = '로그 저장 중...';

  try {
    await flushSyncQueueNow();
    const res = await apiCall('saveLog', {
      id: existingId,
      taskId: taskId,
      date: logDate,
      logType: logType,
      summary: summary,
      details: details,
      issues: issues,
      nextAction: nextAction
    });

    for (let i = 0; i < totalPhotos; i++) {
      btn.textContent = '사진 업로드 (' + (i + 1) + '/' + totalPhotos + ')...';
      await apiCall('uploadPhoto', {
        logId: res.id,
        projectId: res.projectId || linkedTask.projectId || '',
        taskId: res.taskId || taskId,
        caption: STATE.pendingPhotos[i].caption || summary,
        base64Data: STATE.pendingPhotos[i].dataUrl,
        mimeType: STATE.pendingPhotos[i].mimeType
      });
    }

    const latest = (await apiCall('init', {})).data;
    saveBootCache(latest);
    applyLoadedData(latest, true);
    closeModal();
    showToast('진행로그 저장 완료 (사진 ' + totalPhotos + '장 포함)', 'ok');
  } catch (err) {
    btn.disabled = false; btn.textContent = '저장';
    showToast('저장 실패: ' + err.message, 'err');
  }
}

function openQuickPhotoModal(presetLogId) {
  STATE.pendingPhotos = [];
  const logOpts = STATE.data.logs.map(function (l) {
    return '<option value="' + esc(l.id) + '"' + (l.id === presetLogId ? ' selected' : '') + '>' +
      esc(l.id + ' · ' + (l.summary || l.taskId) + ' (' + l.date + ')') + '</option>';
  }).join('');

  const body = '' +
    '<div class="form-group"><label class="form-label">연결할 진행로그 *</label><select class="select" id="fQuickPhotoLog">' + logOpts + '</select></div>' +
    '<div class="form-group">' +
      '<label class="form-label">사진 선택 / 촬영</label>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
        '<label class="btn btn-sm btn-soft" style="cursor:pointer;">📷 카메라 촬영<input type="file" accept="image/*" capture="environment" style="display:none;" onchange="handlePhotoPick(this.files);this.value=\'\';"></label>' +
        '<label class="btn btn-sm" style="cursor:pointer;">🖼 앨범에서 선택<input type="file" accept="image/*" multiple style="display:none;" onchange="handlePhotoPick(this.files);this.value=\'\';"></label>' +
      '</div>' +
      '<div class="upload-preview-list" id="uploadPreviewList"></div>' +
    '</div>';

  showModal('📷 현장사진 추가', body,
    '<button type="button" class="btn" onclick="closeModal()">취소</button>' +
    '<button type="button" class="btn btn-primary" id="btnUploadQuickPhoto" onclick="submitQuickPhotos()">업로드</button>'
  );
}

async function submitQuickPhotos() {
  const logId = document.getElementById('fQuickPhotoLog').value;
  if (!logId || !STATE.pendingPhotos.length) {
    showToast('업로드할 사진을 선택하세요.', 'err'); return;
  }
  const log = STATE.data.logs.find(function (l) { return l.id === logId; }) || {};
  const btn = document.getElementById('btnUploadQuickPhoto');
  btn.disabled = true;
  try {
    for (let i = 0; i < STATE.pendingPhotos.length; i++) {
      btn.textContent = '업로드 (' + (i + 1) + '/' + STATE.pendingPhotos.length + ')...';
      await apiCall('uploadPhoto', {
        logId: logId,
        projectId: log.projectId || '',
        taskId: log.taskId || '',
        caption: STATE.pendingPhotos[i].caption || log.summary || '현장사진',
        base64Data: STATE.pendingPhotos[i].dataUrl,
        mimeType: STATE.pendingPhotos[i].mimeType
      });
    }
    const latest = (await apiCall('init', {})).data;
    saveBootCache(latest);
    applyLoadedData(latest, true);
    closeModal();
    showToast('사진 ' + STATE.pendingPhotos.length + '장 업로드 완료!', 'ok');
  } catch (err) {
    btn.disabled = false; btn.textContent = '업로드';
    showToast('업로드 실패: ' + err.message, 'err');
  }
}

function openLogPhotosModal(logId) {
  const photos = STATE.data.photos.filter(function (ph) { return ph.logId === logId; });
  const body = '<div class="photo-grid" style="grid-template-columns:repeat(2,1fr);">' + photos.map(function (ph) {
    const cached = STATE.photoCache[ph.fileRef];
    return '<div class="photo-card" onclick="openLightboxById(\'' + esc(ph.id) + '\')">' +
      '<div class="photo-thumb-box" data-fileref="' + esc(ph.fileRef) + '">' +
        (cached ? '<img src="' + cached.dataUri + '" alt="">' : '<span>불러오는 중...</span>') +
      '</div>' +
      '<div class="photo-info"><div class="photo-cap">' + esc(ph.caption || ph.id) + '</div><div class="photo-sub">' + esc(ph.date) + '</div></div>' +
    '</div>';
  }).join('') + '</div>';
  showModal('🖼 ' + esc(logId) + ' 첨부사진 (' + photos.length + '장)', body,
    '<button type="button" class="btn btn-soft" onclick="closeModal();openQuickPhotoModal(\'' + esc(logId) + '\')">+ 사진 더 추가</button>' +
    '<button type="button" class="btn btn-primary" onclick="closeModal()">닫기</button>'
  );
  hydrateVisiblePhotos();
}

function openLightboxById(photoId) {
  const ph = STATE.data.photos.find(function (x) { return x.id === photoId; });
  if (!ph) return;
  openLightbox(ph.fileRef, ph.caption || ph.id);
}

function openLightbox(fileRef, caption) {
  const root = document.getElementById('lightboxRoot');
  const renderBox = function (res) {
    root.innerHTML =
      '<div class="lightbox" onclick="if(event.target===this)document.getElementById(\'lightboxRoot\').innerHTML=\'\'">' +
        '<img src="' + res.dataUri + '" alt="">' +
        '<div class="lightbox-cap">' + esc(caption) + '</div>' +
        '<div style="display:flex;gap:10px;margin-top:12px;">' +
          (res.viewUrl ? '<a class="btn btn-sm" href="' + esc(res.viewUrl) + '" target="_blank" rel="noopener">드라이브 원본 열기</a>' : '') +
          '<button type="button" class="btn btn-sm btn-primary" onclick="document.getElementById(\'lightboxRoot\').innerHTML=\'\'">닫기</button>' +
        '</div>' +
      '</div>';
  };
  if (STATE.photoCache[fileRef]) {
    renderBox(STATE.photoCache[fileRef]);
  } else {
    showToast('원본 사진 불러오는 중...', '');
    apiCall('photo', { fileRef: fileRef }).then(function (res) {
      if (res && res.dataUri) { STATE.photoCache[fileRef] = res; renderBox(res); }
      else showToast('사진을 열 수 없습니다.', 'err');
    }).catch(function (err) { showToast(err.message, 'err'); });
  }
}

/* ==========================================================================
   10. One-Click Actions (Report, Folder, Calendar, Status Toggle)
   ========================================================================== */
function runToggleTask(taskId, markDone) {
  const t = STATE.data && STATE.data.tasks.find(function (x) { return x.id === taskId; });
  if (!t) return;
  t.status = markDone ? '완료' : '진행중';
  t.progress = markDone ? 100 : (t.progress >= 100 ? 50 : t.progress);
  commitLocalOptimisticRender();
  enqueueSyncOp('task:' + taskId, 'toggleTaskDone', { taskId: taskId, markDone: Boolean(markDone), fast: true });
}

function runCycleMisc(miscId, nextStatus) {
  const m = STATE.data && STATE.data.miscList.find(function (x) { return x.id === miscId; });
  if (!m) return;
  m.status = String(nextStatus || '완료');
  if (m.facLogId && Array.isArray(STATE.data.facilityLogs)) {
    const fl = STATE.data.facilityLogs.find(function (x) { return x.id === m.facLogId; });
    if (fl) fl.status = m.status;
  }
  commitLocalOptimisticRender();
  enqueueSyncOp('misc:' + miscId, 'cycleMiscStatus', { miscId: miscId, nextStatus: m.status, fast: true });
}

async function runImportFacilityLog(logId) {
  if (SYNC_ENGINE.noFacSyncSupport) {
    showToast('Code.gs v5.8 배포 후 설비일지 가져오기가 가능합니다.', 'err');
    return;
  }
  showToast('설비일지(' + logId + ')를 잡무·일정으로 가져오는 중...', '');
  try {
    await flushSyncQueueNow();
    const res = await apiCall('importFacilityLog', { logId: logId });
    if (res && res.data) {
      saveBootCache(res.data);
      applyLoadedData(res.data, true);
    }
    showToast(res.alreadyLinked ? ('이미 ' + res.miscId + '로 연동되어 있습니다.') : ('가져오기 완료! (' + res.miscId + ' ↔ ' + logId + ')'), 'ok');
  } catch (err) {
    showToast('가져오기 실패: ' + err.message, 'err');
  }
}

async function runCompleteFacilityLog(logId) {
  if (SYNC_ENGINE.noFacSyncSupport) {
    showToast('Code.gs v5.8 배포 후 원격 완료 처리가 가능합니다.', 'err');
    return;
  }
  showToast('설비일지(' + logId + ') 완료 처리 중...', '');
  try {
    await flushSyncQueueNow();
    const res = await apiCall('updateFacilityLogStatus', { logId: logId, status: '완료' });
    if (res && res.data) {
      saveBootCache(res.data);
      applyLoadedData(res.data, true);
    }
    showToast('설비일지(' + logId + ') 완료 처리되었습니다.', 'ok');
  } catch (err) {
    showToast('완료 처리 실패: ' + err.message, 'err');
  }
}

async function runGenerateReport(logId) {
  showToast('사진보고서 생성 중... (현장사진 자동 삽입)', '');
  try {
    await flushSyncQueueNow();
    const res = await apiCall('generateReport', { logId: logId });
    saveBootCache(res.data);
    applyLoadedData(res.data, true);
    const cnt = res.report && res.report.embeddedCount ? ' · 사진 ' + res.report.embeddedCount + '장 삽입됨' : '';
    showToast('보고서 생성 완료!' + cnt, 'ok');
    if (res.report && res.report.docUrl) window.open(res.report.docUrl, '_blank');
  } catch (err) { showToast('보고서 생성 실패: ' + err.message, 'err'); }
}

async function runCreateFolder(projectId) {
  showToast('프로젝트 전용 폴더 생성 중...', '');
  try {
    await flushSyncQueueNow();
    const res = await apiCall('createProjectFolder', { projectId: projectId });
    saveBootCache(res.data);
    applyLoadedData(res.data, true);
    closeModal();
    showToast('전용 폴더가 준비되었습니다!', 'ok');
    if (res.folderUrl) window.open(res.folderUrl, '_blank');
  } catch (err) { showToast('폴더 생성 실패: ' + err.message, 'err'); }
}

async function runCalendarSync() {
  showToast('구글 캘린더 일정 동기화 중...', '');
  try {
    await flushSyncQueueNow();
    const res = await apiCall('syncCalendar', {});
    saveBootCache(res.data);
    applyLoadedData(res.data, true);
    showToast('캘린더 일정 ' + res.count + '건 동기화 완료!', 'ok');
  } catch (err) { showToast('동기화 실패: ' + err.message, 'err'); }
}

async function runPushWbs() {
  showToast('WBS 작업을 구글 캘린더에 등록 중...', '');
  try {
    await flushSyncQueueNow();
    const res = await apiCall('pushWbsCalendar', {});
    saveBootCache(res.data);
    applyLoadedData(res.data, true);
    showToast('구글 캘린더에 신규 ' + res.added + '건 등록 완료!', 'ok');
  } catch (err) { showToast('등록 실패: ' + err.message, 'err'); }
}

/* ==========================================================================
   10B. TAB 6: 일일일지 (자동 집계 · 개별 수정/삭제/추가 · 복사 · A4 인쇄)
   ========================================================================== */
function loadDailyStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DAILY);
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === 'object' ? obj : {};
  } catch (e) {
    return {};
  }
}

function saveDailyStore(store) {
  try { localStorage.setItem(STORAGE_KEYS.DAILY, JSON.stringify(store)); } catch (e) {}
}

function getDailyMetaDefaults() {
  const store = loadDailyStore();
  return {
    dept: (store.__meta && store.__meta.dept) || '개발팀',
    writer: (store.__meta && store.__meta.writer) || '문창민'
  };
}

function setDailyMeta(field, value) {
  const store = loadDailyStore();
  if (!store.__meta) store.__meta = { dept: '개발팀', writer: '문창민' };
  store.__meta[field] = String(value || '').trim();
  saveDailyStore(store);
}

function getDailyDayState(ymd) {
  const store = loadDailyStore();
  const s = store[ymd];
  return {
    hidden: (s && s.hidden && typeof s.hidden === 'object') ? s.hidden : {},
    edits: (s && s.edits && typeof s.edits === 'object') ? s.edits : {},
    custom: {
      today: (s && s.custom && Array.isArray(s.custom.today)) ? s.custom.today : [],
      tomorrow: (s && s.custom && Array.isArray(s.custom.tomorrow)) ? s.custom.tomorrow : [],
      notes: (s && s.custom && Array.isArray(s.custom.notes)) ? s.custom.notes : []
    }
  };
}

function updateDailyDayState(ymd, fn) {
  const store = loadDailyStore();
  const cur = getDailyDayState(ymd);
  fn(cur);
  store[ymd] = cur;
  saveDailyStore(store);
}

function formatKoreanDateFull(ymd) {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd || '';
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const dow = ['일', '월', '화', '수', '목', '금', '토'][dt.getDay()];
  return m[1] + '년 ' + Number(m[2]) + '월 ' + Number(m[3]) + '일 ' + dow + '요일';
}

function normalizeWorkerKey(name) {
  return String(name || '').replace(/\s+/g, '');
}

function dailyWorkerMatches(rawWorker, filter) {
  const f = normalizeWorkerKey(filter);
  if (!f || f === '전체') return true;
  const rw = normalizeWorkerKey(rawWorker);
  if (!rw) return true;
  return rw.indexOf(f) !== -1 || f.indexOf(rw) !== -1;
}

function dailyProjectWorkerOk(filter) {
  const f = normalizeWorkerKey(filter);
  if (!f || f === '전체') return true;
  return f.indexOf('문창민') !== -1 || '문창민매니저'.indexOf(f) !== -1;
}

function getDailyWorkerOptions() {
  const d = STATE.data || {};
  const set = {};
  (d.facilityLogs || []).forEach(function (fl) {
    String(fl.worker || '').split(/[,/]/).forEach(function (w) {
      const tw = w.trim();
      if (tw && tw.length <= 12) set[tw] = true;
    });
  });
  (d.miscList || []).forEach(function (m) {
    String(m.owner || '').split(/[,/]/).forEach(function (w) {
      const tw = w.trim();
      if (tw && tw.length <= 12) set[tw] = true;
    });
  });
  if (!set['문창민 매니저']) set['문창민 매니저'] = true;
  return ['전체'].concat(Object.keys(set).sort());
}

function inferDailyGroup(src, text) {
  if (src === 'log' || src === 'task' || src === 'gcal') return 'office';
  const s = String(text || '');
  if (/기안|견적|구매요청|구매신청|발주|협조전|사업자|지출결의|서류|계획|도면|미팅|회의|점검표|문의|연락/.test(s) &&
      !/용접|배선|설치|교체|가공|청소|조임|누수|수리|투광등|외등|용수/.test(s)) {
    return 'office';
  }
  return 'field';
}

function oneLineClean(s) {
  return String(s || '').trim().replace(/\n+/g, ' / ');
}

function cutDailyText(s, maxLen) {
  const str = String(s || '');
  const lim = maxLen || 220;
  return str.length > lim ? str.slice(0, lim - 3) + '...' : str;
}

function buildDailyAutoItems(ymd) {
  const d = STATE.data || {};
  const tmr = addDays(ymd, 1);
  const src = STATE.dailySources;
  const wf = STATE.dailyWorker || '전체';
  const prjOk = dailyProjectWorkerOk(wf);

  const todayRaw = [];
  const tmrRaw = [];
  const notesRaw = [];

  // Map misc items linked to facility logs on the same date so details are merged instead of duplicated
  const linkedMiscByFacLog = {};
  (d.miscList || []).forEach(function (m) {
    if (m.facLogId) {
      if (!linkedMiscByFacLog[m.facLogId]) linkedMiscByFacLog[m.facLogId] = [];
      linkedMiscByFacLog[m.facLogId].push(m);
    }
  });

  // 1) Facility Logs (설비일지) -> 오늘 실적
  if (src.fac && Array.isArray(d.facilityLogs)) {
    d.facilityLogs.forEach(function (fl) {
      if (!fl || fl.date !== ymd) return;
      if (!dailyWorkerMatches(fl.worker, wf)) return;
      const baseDetail = oneLineClean(fl.detail || fl.reason || '');
      let mergedDetail = baseDetail;
      const linked = linkedMiscByFacLog[fl.id] || [];
      linked.forEach(function (lm) {
        const mc = oneLineClean(lm.content || '');
        if (mc && mc !== baseDetail && mergedDetail.indexOf(mc) === -1) {
          mergedDetail = mergedDetail ? (mergedDetail + ' / ' + mc) : mc;
        }
      });
      const eqLabel = String(fl.stdName || fl.eqId || '').replace(/\s*\(EQ-[0-9]+\)$/, '').trim();
      const head = '[' + (fl.workType || '설비') + '] ' + (eqLabel ? eqLabel + ' — ' : '');
      const text = head + cutDailyText(mergedDetail, 260);
      const note = [fl.status || '', fl.worker || ''].filter(Boolean).join('\n');
      todayRaw.push({
        key: 'fac:' + fl.id,
        src: 'fac',
        srcLabel: '설비 ' + fl.id,
        refId: fl.eqId || fl.id,
        text: text,
        note: note,
        group: inferDailyGroup('fac', text)
      });
    });
  }

  // 2) Misc / Purchase List (잡무·구매 — >> M/D 연속일정 자동 추출!)
  if (src.misc && Array.isArray(d.miscList)) {
    d.miscList.forEach(function (m) {
      if (!m) return;
      if (!dailyWorkerMatches(m.owner, wf)) return;
      // Avoid duplicating if linked facLog is already included in today's facility logs
      const facAlreadyShown = Boolean(src.fac && m.facLogId && (d.facilityLogs || []).some(function (fl) {
        return fl && fl.id === m.facLogId && fl.date === ymd;
      }));

      const steps = parseMiscInlineSteps(m);
      if (steps) {
        steps.forEach(function (stp) {
          if (stp.date === ymd && !facAlreadyShown) {
            const label = (m.category || '잡무') + (stp.date === m.date ? '' : '·연속');
            const detail = stp.detail || stp.topic || m.content;
            const timeTag = stp.startTime ? ('[' + stp.startTime + (stp.endTime ? '~' + stp.endTime : '') + '] ') : '';
            const text = '[' + label + '] ' + timeTag + cutDailyText(oneLineClean(detail), 240);
            todayRaw.push({
              key: 'misc:' + m.id + ':' + stp.date,
              src: 'misc',
              srcLabel: '잡무 ' + m.id,
              refId: m.id,
              text: text,
              note: [m.status || '', m.owner || ''].filter(Boolean).join('\n'),
              group: inferDailyGroup('misc', text)
            });
          }
          if (stp.date === tmr && m.status !== '완료') {
            const detailT = stp.detail || stp.topic || m.content;
            const textT = '[' + (m.category || '잡무') + (stp.date === m.date ? '' : '·연속') + '] ' + cutDailyText(oneLineClean(detailT), 200);
            tmrRaw.push({
              key: 'tmr:misc:' + m.id + ':' + stp.date,
              src: 'misc',
              srcLabel: '잡무 ' + m.id,
              refId: m.id,
              text: textT,
              note: [m.status || '', m.owner || ''].filter(Boolean).join('\n'),
              group: inferDailyGroup('misc', textT)
            });
          }
        });
      } else {
        if (m.date === ymd && !facAlreadyShown) {
          const timeTag = m.startTime ? ('[' + m.startTime + (m.endTime ? '~' + m.endTime : '') + '] ') : '';
          const text = '[' + (m.category || '잡무') + '] ' + timeTag + cutDailyText(oneLineClean(m.content), 260);
          todayRaw.push({
            key: 'misc:' + m.id,
            src: 'misc',
            srcLabel: '잡무 ' + m.id,
            refId: m.id,
            text: text,
            note: [m.status || '', m.owner || ''].filter(Boolean).join('\n'),
            group: inferDailyGroup('misc', text)
          });
        }
        if (m.date === tmr && m.status !== '완료') {
          const textT = '[' + (m.category || '잡무') + '] ' + cutDailyText(oneLineClean(m.content), 200);
          tmrRaw.push({
            key: 'tmr:misc:' + m.id,
            src: 'misc',
            srcLabel: '잡무 ' + m.id,
            refId: m.id,
            text: textT,
            note: [m.status || '', m.owner || ''].filter(Boolean).join('\n'),
            group: inferDailyGroup('misc', textT)
          });
        }
      }
    });
  }

  // 3) Project Progress Logs (진행로그_보고서) -> 오늘 실적
  if (src.log && prjOk && Array.isArray(d.logs)) {
    d.logs.forEach(function (l) {
      if (!l || l.date !== ymd) return;
      const body = [l.summary || '', oneLineClean(l.details || '')].filter(Boolean).join(' / ');
      const text = '[프로젝트·' + (l.logType || '진행기록') + '] ' + (l.projectName || l.projectId || '') + ' — ' + cutDailyText(body, 220);
      todayRaw.push({
        key: 'log:' + l.id,
        src: 'log',
        srcLabel: '로그 ' + l.id,
        refId: l.id,
        text: text,
        note: [l.projectId || '', l.taskId || ''].filter(Boolean).join('\n'),
        group: 'office'
      });
    });
  }

  // 4) Project WBS Tasks (세부작업_WBS) -> 오늘 실적 & 명일계획
  if (src.task && prjOk && Array.isArray(d.tasks)) {
    d.tasks.forEach(function (t) {
      if (!t) return;
      const s = t.startDate || t.dueDate || '';
      const e = t.dueDate || t.startDate || '';
      const isToday = (s === ymd || e === ymd || (s && e && s <= ymd && e >= ymd && t.status === '진행중'));
      const isTmr = (t.status !== '완료') && (s === tmr || e === tmr || (s && e && s <= tmr && e >= tmr));
      const pct = (t.progress !== '' && t.progress !== undefined && t.progress !== null) ? (' (' + t.progress + '%)') : '';
      if (isToday) {
        const memoTxt = t.memo ? (' / ' + cutDailyText(oneLineClean(t.memo), 100)) : '';
        todayRaw.push({
          key: 'task:' + t.id,
          src: 'task',
          srcLabel: 'WBS ' + t.id,
          refId: t.id,
          text: '[프로젝트·WBS] ' + (t.projectName || t.projectId || '') + ' — ' + t.name + memoTxt,
          note: (t.status || '') + pct + (t.projectId ? '\n' + t.projectId : ''),
          group: 'office'
        });
      }
      if (isTmr) {
        tmrRaw.push({
          key: 'tmr:task:' + t.id,
          src: 'task',
          srcLabel: 'WBS ' + t.id,
          refId: t.id,
          text: '[프로젝트] ' + (t.projectName || t.projectId || '') + ' — ' + t.name,
          note: (t.status || '') + (t.projectId ? '\n' + t.projectId : ''),
          group: 'office'
        });
      }
    });
  }

  // 5) Google Calendar (옵션) -> 오늘 실적 & 명일계획
  if (src.gcal && prjOk && Array.isArray(d.gcalEvents)) {
    d.gcalEvents.forEach(function (ev) {
      if (!ev) return;
      const st = cleanHHMM(ev.startTime);
      const et = cleanHHMM(ev.endTime);
      const tTag = st ? ('[' + st + (et ? '~' + et : '') + '] ') : '';
      if (ev.date === ymd) {
        todayRaw.push({
          key: 'gcal:' + ev.id,
          src: 'gcal',
          srcLabel: '일정',
          refId: ev.id,
          text: '[캘린더] ' + tTag + (ev.title || ''),
          note: st ? (st + (et ? '~' + et : '')) : '종일',
          group: 'office'
        });
      }
      if (ev.date === tmr) {
        tmrRaw.push({
          key: 'tmr:gcal:' + ev.id,
          src: 'gcal',
          srcLabel: '일정',
          refId: ev.id,
          text: '[캘린더] ' + tTag + (ev.title || ''),
          note: st ? (st + (et ? '~' + et : '')) : '종일',
          group: 'office'
        });
      }
    });
  }

  // 6) Active Projects -> 특기사항
  const rankMap = { '진행중': 1, '계획중': 2, '보류': 3 };
  (d.projects || []).filter(function (p) {
    return p && p.id && p.status !== '완료' && p.status !== '종료' && p.status !== '취소';
  }).sort(function (a, b) {
    const ra = rankMap[a.status] || 4;
    const rb = rankMap[b.status] || 4;
    if (ra !== rb) return ra - rb;
    return String(a.id).localeCompare(String(b.id));
  }).forEach(function (p) {
    const dueStr = p.dueDate ? ('\n~' + shortMD(p.dueDate)) : '';
    notesRaw.push({
      key: 'prj:' + p.id,
      src: 'prj',
      srcLabel: p.id,
      refId: p.id,
      text: '[' + p.id + '] ' + p.name + (p.note ? ' — ' + oneLineClean(p.note) : ''),
      note: (p.status || '') + dueStr,
      group: 'office'
    });
  });

  return { today: todayRaw, tomorrow: tmrRaw, notes: notesRaw };
}

function buildDailyReportViewData(ymd) {
  const auto = buildDailyAutoItems(ymd);
  const st = getDailyDayState(ymd);

  function mergeSection(secKey) {
    const visible = [];
    const hiddenList = [];
    auto[secKey].forEach(function (item) {
      if (st.hidden[item.key]) {
        hiddenList.push(item);
        return;
      }
      const ed = st.edits[item.key];
      visible.push({
        key: item.key,
        src: item.src,
        srcLabel: item.srcLabel,
        refId: item.refId,
        text: ed && ed.text !== undefined ? ed.text : item.text,
        note: ed && ed.note !== undefined ? ed.note : item.note,
        group: (ed && ed.group) ? ed.group : item.group,
        isCustom: false,
        isEdited: Boolean(ed)
      });
    });
    st.custom[secKey].forEach(function (c) {
      visible.push({
        key: c.id,
        src: 'custom',
        srcLabel: '직접입력',
        refId: c.id,
        text: c.text || '',
        note: c.note || '',
        group: c.group || 'office',
        isCustom: true,
        isEdited: false
      });
    });
    return { visible: visible, hidden: hiddenList };
  }

  return {
    date: ymd,
    tomorrowDate: addDays(ymd, 1),
    today: mergeSection('today'),
    tomorrow: mergeSection('tomorrow'),
    notes: mergeSection('notes')
  };
}

function toggleDailySource(key) {
  STATE.dailySources[key] = !STATE.dailySources[key];
  render(true);
}

function shiftDailyDate(delta) {
  const base = STATE.dailyDate || (STATE.data && STATE.data.today) || toYMD(new Date());
  STATE.dailyDate = addDays(base, delta);
  render(false);
}

function hideOrDeleteDailyItem(sec, key, isCustom) {
  const ymd = STATE.dailyDate || (STATE.data && STATE.data.today);
  updateDailyDayState(ymd, function (st) {
    if (isCustom) {
      st.custom[sec] = st.custom[sec].filter(function (c) { return c.id !== key; });
    } else {
      st.hidden[key] = true;
    }
  });
  render(true);
  showToast(isCustom ? '항목을 삭제했습니다.' : '이 날짜 일지에서 제외했습니다. (언제든 복원 가능)');
}

function restoreHiddenDailySection(sec) {
  const ymd = STATE.dailyDate || (STATE.data && STATE.data.today);
  const view = buildDailyReportViewData(ymd);
  updateDailyDayState(ymd, function (st) {
    view[sec].hidden.forEach(function (item) { delete st.hidden[item.key]; });
  });
  render(true);
  showToast('제외한 항목을 모두 복원했습니다.', 'ok');
}

function resetDailyDayOverrides() {
  const ymd = STATE.dailyDate || (STATE.data && STATE.data.today);
  if (!confirm(ymd + ' 일지의 수정·제외·직접추가 내용을 모두 지우고 자동 원본으로 되돌릴까요?')) return;
  const store = loadDailyStore();
  delete store[ymd];
  saveDailyStore(store);
  render(true);
  showToast('자동 생성 원본으로 복원했습니다.', 'ok');
}

function openDailyItemSource(src, refId) {
  if (src === 'misc') openMiscModal(refId);
  else if (src === 'log') openLogModal(refId);
  else if (src === 'task') openTaskModal(refId);
  else if (src === 'prj') openProjectDetail(refId);
  else if (src === 'fac') window.open(getFacilityHistoryUrl(refId), '_blank', 'noopener');
}

function openDailyEditModal(sec, key) {
  const ymd = STATE.dailyDate || (STATE.data && STATE.data.today);
  const view = buildDailyReportViewData(ymd);
  const item = view[sec].visible.find(function (x) { return x.key === key; });
  if (!item) return;

  const showGroup = (sec !== 'notes');
  const body =
    (showGroup
      ? '<div class="form-group"><label class="form-label">구분</label>' +
        '<select class="select" id="dEdGroup">' +
          '<option value="office"' + (item.group === 'office' ? ' selected' : '') + '>사무작업</option>' +
          '<option value="field"' + (item.group === 'field' ? ' selected' : '') + '>현장작업</option>' +
        '</select></div>'
      : '') +
    '<div class="form-group"><label class="form-label">내용</label>' +
      '<textarea class="textarea" id="dEdText" rows="4">' + esc(item.text) + '</textarea>' +
      '<div class="sec-sub" style="margin-top:4px;">※ 이 수정은 ' + esc(ymd) + ' 일일일지에만 반영되며, 원본 프로젝트/잡무 데이터는 바뀌지 않습니다.</div>' +
    '</div>' +
    '<div class="form-group"><label class="form-label">비고 (상태 · 담당자 등)</label>' +
      '<textarea class="textarea" id="dEdNote" rows="2">' + esc(item.note) + '</textarea></div>';

  const ftr =
    (!item.isCustom && item.isEdited
      ? '<button type="button" class="btn" style="margin-right:auto;" onclick="revertDailyItemEdit(\'' + esc(sec) + '\',\'' + esc(key) + '\')">↺ 원본복원</button>'
      : '') +
    '<button type="button" class="btn" onclick="closeModal()">취소</button>' +
    '<button type="button" class="btn btn-primary" onclick="saveDailyItemEdit(\'' + esc(sec) + '\',\'' + esc(key) + '\',' + (item.isCustom ? 'true' : 'false') + ')">저장</button>';

  showModal('✏️ 일지 항목 수정', body, ftr);
}

function saveDailyItemEdit(sec, key, isCustom) {
  const ymd = STATE.dailyDate || (STATE.data && STATE.data.today);
  const text = (document.getElementById('dEdText').value || '').trim();
  const note = (document.getElementById('dEdNote').value || '').trim();
  const grpEl = document.getElementById('dEdGroup');
  const group = grpEl ? grpEl.value : 'office';
  if (!text) { showToast('내용을 입력해 주세요.', 'err'); return; }

  updateDailyDayState(ymd, function (st) {
    if (isCustom) {
      const target = st.custom[sec].find(function (c) { return c.id === key; });
      if (target) { target.text = text; target.note = note; target.group = group; }
    } else {
      st.edits[key] = { text: text, note: note, group: group };
    }
  });
  closeModal();
  render(true);
  showToast('일지 항목을 수정했습니다.', 'ok');
}

function revertDailyItemEdit(sec, key) {
  const ymd = STATE.dailyDate || (STATE.data && STATE.data.today);
  updateDailyDayState(ymd, function (st) { delete st.edits[key]; });
  closeModal();
  render(true);
  showToast('자동 원본 내용으로 되돌렸습니다.');
}

function openDailyAddModal(sec) {
  const secNames = { today: '금일실적', tomorrow: '명일계획', notes: '특기사항' };
  const meta = getDailyMetaDefaults();
  const showGroup = (sec !== 'notes');
  const body =
    (showGroup
      ? '<div class="form-group"><label class="form-label">구분</label>' +
        '<select class="select" id="dAddGroup">' +
          '<option value="office">사무작업</option>' +
          '<option value="field">현장작업</option>' +
        '</select></div>'
      : '') +
    '<div class="form-group"><label class="form-label">내용 *</label>' +
      '<textarea class="textarea" id="dAddText" rows="3" placeholder="예: 1라인 국소배기장치 배출구 점검"></textarea></div>' +
    '<div class="form-group"><label class="form-label">비고 (선택)</label>' +
      '<input class="input" id="dAddNote" value="' + esc(sec === 'today' ? meta.writer : '') + '" placeholder="예: 완료 / 문창민 매니저"></div>';

  const ftr =
    '<button type="button" class="btn" onclick="closeModal()">취소</button>' +
    '<button type="button" class="btn btn-primary" onclick="saveDailyAddItem(\'' + esc(sec) + '\')">+ 추가</button>';

  showModal('+ ' + (secNames[sec] || '') + ' 직접 추가', body, ftr);
}

function saveDailyAddItem(sec) {
  const ymd = STATE.dailyDate || (STATE.data && STATE.data.today);
  const text = (document.getElementById('dAddText').value || '').trim();
  const note = (document.getElementById('dAddNote').value || '').trim();
  const grpEl = document.getElementById('dAddGroup');
  const group = grpEl ? grpEl.value : 'office';
  if (!text) { showToast('내용을 입력해 주세요.', 'err'); return; }

  updateDailyDayState(ymd, function (st) {
    st.custom[sec].push({
      id: 'cust-' + Date.now() + '-' + Math.floor(Math.random() * 1000),
      text: text,
      note: note,
      group: group
    });
  });
  closeModal();
  render(true);
  showToast('항목을 추가했습니다.', 'ok');
}

function copyTextFallback(text, okMsg) {
  function done() { showToast(okMsg || '복사되었습니다!', 'ok'); }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(function () {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { showToast('복사 권한이 필요합니다.', 'err'); }
      document.body.removeChild(ta);
    });
  } else {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { showToast('복사 권한이 필요합니다.', 'err'); }
    document.body.removeChild(ta);
  }
}

function formatDailyLinesForExport(items, useGroups) {
  if (!items.length) return [];
  if (!useGroups) {
    return items.map(function (it, i) {
      return { text: (i + 1) + '. ' + it.text, note: it.note || '' };
    });
  }
  const office = items.filter(function (x) { return x.group === 'office'; });
  const field = items.filter(function (x) { return x.group !== 'office'; });
  const out = [];
  if (office.length) {
    out.push({ text: '-. 사무작업', note: '' });
    office.forEach(function (it, i) { out.push({ text: (i + 1) + '. ' + it.text, note: it.note || '' }); });
  }
  if (field.length) {
    out.push({ text: '-. 현장작업', note: '' });
    field.forEach(function (it, i) { out.push({ text: (i + 1) + '. ' + it.text, note: it.note || '' }); });
  }
  return out;
}

function copyDailyText() {
  const ymd = STATE.dailyDate || (STATE.data && STATE.data.today);
  const view = buildDailyReportViewData(ymd);
  const meta = getDailyMetaDefaults();
  const useGrp = STATE.dailyGroupMode;
  const lines = [
    '◆ 일일 업무 일지',
    '부서: ' + meta.dept + ' | 작성자: ' + meta.writer + ' | 작성일: ' + formatKoreanDateFull(ymd),
    '',
    '[금일실적]'
  ];
  const tLines = formatDailyLinesForExport(view.today.visible, useGrp);
  if (tLines.length) tLines.forEach(function (x) {
    const nr = x.note ? (' (' + x.note.replace(/\n+/g, ' · ') + ')') : '';
    lines.push(x.text + nr);
  });
  else lines.push('(없음)');

  lines.push('', '[명일계획 (' + shortMD(view.tomorrowDate) + ')]');
  const mLines = formatDailyLinesForExport(view.tomorrow.visible, false);
  if (mLines.length) mLines.forEach(function (x) {
    const nr = x.note ? (' (' + x.note.replace(/\n+/g, ' · ') + ')') : '';
    lines.push(x.text + nr);
  });
  else lines.push('(없음)');

  lines.push('', '[특기사항]');
  const nLines = formatDailyLinesForExport(view.notes.visible, false);
  if (nLines.length) nLines.forEach(function (x) {
    const nr = x.note ? (' (' + x.note.replace(/\n+/g, ' · ') + ')') : '';
    lines.push(x.text + nr);
  });
  else lines.push('(없음)');

  copyTextFallback(lines.join('\n'), '일일업무일지 텍스트가 복사되었습니다! (카톡/메일 붙여넣기)');
}

function copyDailyTsv() {
  const ymd = STATE.dailyDate || (STATE.data && STATE.data.today);
  const view = buildDailyReportViewData(ymd);
  const useGrp = STATE.dailyGroupMode;
  function escTsv(v) { return String(v || '').replace(/\t/g, ' ').replace(/\n+/g, ' / '); }
  const rows = [['구분', '내용', '비고'].join('\t')];
  formatDailyLinesForExport(view.today.visible, useGrp).forEach(function (x, i) {
    rows.push([i === 0 ? '금일실적' : '', escTsv(x.text), escTsv(x.note)].join('\t'));
  });
  formatDailyLinesForExport(view.tomorrow.visible, false).forEach(function (x, i) {
    rows.push([i === 0 ? '명일계획' : '', escTsv(x.text), escTsv(x.note)].join('\t'));
  });
  formatDailyLinesForExport(view.notes.visible, false).forEach(function (x, i) {
    rows.push([i === 0 ? '특기사항' : '', escTsv(x.text), escTsv(x.note)].join('\t'));
  });
  copyTextFallback(rows.join('\n'), '시트 붙여넣기용(TSV) 복사 완료! 엑셀/구글시트에 바로 붙여넣으세요.');
}

function buildDailySheetDisplayRows(secKey, data, useGroups, minRows) {
  const rows = [];
  if (useGroups && data.visible.length) {
    const office = data.visible.filter(function (x) { return x.group === 'office'; });
    const field = data.visible.filter(function (x) { return x.group !== 'office'; });
    if (office.length) {
      rows.push({ kind: 'group', text: '-. 사무작업' });
      office.forEach(function (it, i) { rows.push({ kind: 'item', num: i + 1, item: it }); });
    }
    if (field.length) {
      rows.push({ kind: 'group', text: '-. 현장작업' });
      field.forEach(function (it, i) { rows.push({ kind: 'item', num: i + 1, item: it }); });
    }
  } else {
    data.visible.forEach(function (it, i) {
      rows.push({ kind: 'item', num: i + 1, item: it });
    });
  }
  while (rows.length < minRows) {
    rows.push({ kind: 'empty' });
  }
  return rows;
}

function renderDailySheetSectionRows(secKey, label, data, useGroups, minRows, rowCls) {
  const rows = buildDailySheetDisplayRows(secKey, data, useGroups, minRows);
  const total = rows.length;
  return rows.map(function (r, idx) {
    const isFirst = idx === 0;
    const isLast = idx === total - 1;
    const cls = rowCls + (isLast ? ' sec-end' : '');
    const catTd = isFirst
      ? '<td class="daily-cat-cell" rowspan="' + total + '">' +
          '<div>' + esc(label) + '</div>' +
          '<button type="button" class="daily-cat-add" onclick="openDailyAddModal(\'' + esc(secKey) + '\')">+ 추가</button>' +
        '</td>'
      : '';

    if (r.kind === 'group') {
      return '<tr class="' + cls + '">' + catTd +
        '<td class="daily-content-cell is-group-hdr">' + esc(r.text) + '</td>' +
        '<td class="daily-note-cell"></td>' +
      '</tr>';
    }
    if (r.kind === 'empty') {
      return '<tr class="' + cls + '">' + catTd +
        '<td class="daily-content-cell">&nbsp;</td>' +
        '<td class="daily-note-cell">&nbsp;</td>' +
      '</tr>';
    }
    const it = r.item;
    const badgeClick = (it.src !== 'custom')
      ? ' onclick="openDailyItemSource(\'' + esc(it.src) + '\',\'' + esc(it.refId) + '\')" title="원본 항목 열기"'
      : '';
    return '<tr class="' + cls + '">' + catTd +
      '<td class="daily-content-cell">' +
        '<div class="daily-cell-inner">' +
          '<span class="daily-cell-text">' + esc(r.num + '. ' + it.text) + '</span>' +
          '<span class="daily-cell-actions">' +
            '<span class="daily-src-dot ' + esc(it.src) + '"' + badgeClick + '>' + esc(it.src === 'custom' ? '직접' : it.refId) + '</span>' +
            '<button type="button" class="daily-mini-btn" title="수정" onclick="openDailyEditModal(\'' + esc(secKey) + '\',\'' + esc(it.key) + '\')">✏️</button>' +
            '<button type="button" class="daily-mini-btn del" title="' + (it.isCustom ? '삭제' : '일지에서 제외') + '" onclick="hideOrDeleteDailyItem(\'' + esc(secKey) + '\',\'' + esc(it.key) + '\',' + (it.isCustom ? 'true' : 'false') + ')">✕</button>' +
          '</span>' +
        '</div>' +
      '</td>' +
      '<td class="daily-note-cell">' + esc(it.note || '') + '</td>' +
    '</tr>';
  }).join('');
}

function fitDailyPrintToOnePage() {
  const wrap = document.querySelector('.daily-sheet-wrap');
  if (!wrap) return;
  const rows = wrap.querySelectorAll('.daily-form-table tbody tr');
  let estPt = 112; // title + meta/approval + table thead
  rows.forEach(function (tr) {
    const minH = tr.classList.contains('sec-today') ? 20.5 : 17.5;
    const txtEl = tr.querySelector('.daily-cell-text');
    const txt = txtEl ? (txtEl.textContent || '') : '';
    const noteEl = tr.querySelector('.daily-note-cell');
    const note = noteEl ? (noteEl.textContent || '') : '';
    // Estimate visual line count at 8.5pt Korean width (~40 chars per content row, ~13 chars per note row)
    const contentLines = txt.split('\n').reduce(function (acc, seg) {
      let w = 0;
      for (let i = 0; i < seg.length; i++) w += seg.charCodeAt(i) > 127 ? 1 : 0.55;
      return acc + Math.max(1, Math.ceil(w / 40));
    }, 0);
    const noteLines = note ? note.split('\n').reduce(function (acc, seg) {
      let w = 0;
      for (let i = 0; i < seg.length; i++) w += seg.charCodeAt(i) > 127 ? 1 : 0.55;
      return acc + Math.max(1, Math.ceil(w / 12));
    }, 0) : 1;
    const lines = Math.max(1, contentLines, noteLines);
    estPt += Math.max(minH, lines * 11 + 4);
  });
  const maxPt = 760; // safely within A4 portrait printable height (281mm ~= 796pt)
  const zoom = estPt > maxPt ? Math.max(0.55, Number((maxPt / estPt).toFixed(3))) : 1;
  document.documentElement.style.setProperty('--daily-print-zoom', String(zoom));
}

function resetDailyPrintZoom() {
  document.documentElement.style.removeProperty('--daily-print-zoom');
}

function printDailyReport() {
  fitDailyPrintToOnePage();
  window.print();
}

window.addEventListener('beforeprint', function () {
  if (STATE.tab === 'daily') fitDailyPrintToOnePage();
});
window.addEventListener('afterprint', resetDailyPrintZoom);

function renderDaily() {
  const d = STATE.data;
  if (!STATE.dailyDate) STATE.dailyDate = d.today || toYMD(new Date());
  const ymd = STATE.dailyDate;
  const view = buildDailyReportViewData(ymd);
  const meta = getDailyMetaDefaults();
  const workers = getDailyWorkerOptions();
  const workerOpts = workers.map(function (w) {
    return '<option value="' + esc(w) + '"' + (STATE.dailyWorker === w ? ' selected' : '') + '>' + esc(w) + '</option>';
  }).join('');

  const s = STATE.dailySources;
  const facCnt = view.today.visible.filter(function (x) { return x.src === 'fac'; }).length;
  const miscCnt = view.today.visible.filter(function (x) { return x.src === 'misc'; }).length;
  const prjCnt = view.today.visible.filter(function (x) { return x.src === 'log' || x.src === 'task'; }).length;
  const hiddenTotal = view.today.hidden.length + view.tomorrow.hidden.length + view.notes.hidden.length;
  const hasOverrides = Boolean(
    hiddenTotal ||
    view.today.visible.some(function (x) { return x.isEdited || x.isCustom; }) ||
    view.tomorrow.visible.some(function (x) { return x.isEdited || x.isCustom; }) ||
    view.notes.visible.some(function (x) { return x.isEdited || x.isCustom; })
  );

  const approvalLabels = STATE.dailyApprovalCols === 5
    ? ['담&nbsp;&nbsp;&nbsp;당', '매니저', '책임매니저', '책임매니저', '팀&nbsp;&nbsp;&nbsp;장']
    : ['담당', '책임매니저', '팀&nbsp;&nbsp;&nbsp;장'];

  const approvalHtml =
    '<table class="daily-approval-table">' +
      '<tr>' + approvalLabels.map(function (lbl) { return '<th>' + lbl + '</th>'; }).join('') + '</tr>' +
      '<tr>' + approvalLabels.map(function () { return '<td class="daily-sign-cell"></td>'; }).join('') + '</tr>' +
    '</table>';

  const hiddenStripHtml = hiddenTotal
    ? '<div class="daily-hidden-strip">' +
        '<span>제외한 자동 항목: ' +
          (view.today.hidden.length ? '금일실적 <strong>' + view.today.hidden.length + '</strong>건 ' : '') +
          (view.tomorrow.hidden.length ? '명일계획 <strong>' + view.tomorrow.hidden.length + '</strong>건 ' : '') +
          (view.notes.hidden.length ? '특기사항 <strong>' + view.notes.hidden.length + '</strong>건' : '') +
        '</span>' +
        '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
          (view.today.hidden.length ? '<button type="button" class="btn btn-xs" onclick="restoreHiddenDailySection(\'today\')">금일 복원</button>' : '') +
          (view.tomorrow.hidden.length ? '<button type="button" class="btn btn-xs" onclick="restoreHiddenDailySection(\'tomorrow\')">명일 복원</button>' : '') +
          (view.notes.hidden.length ? '<button type="button" class="btn btn-xs" onclick="restoreHiddenDailySection(\'notes\')">특기 복원</button>' : '') +
        '</div>' +
      '</div>'
    : '';

  return '' +
    '<div class="card daily-no-print" style="margin-bottom:12px;">' +
      '<div class="daily-toolbar">' +
        '<div class="daily-date-row">' +
          '<button type="button" class="btn btn-sm" onclick="shiftDailyDate(-1)">◀ 전날</button>' +
          '<input type="date" class="input daily-date-input tabular" value="' + esc(ymd) + '" onchange="if(this.value){STATE.dailyDate=this.value;render(false);}">' +
          '<button type="button" class="btn btn-sm" onclick="shiftDailyDate(1)">다음날 ▶</button>' +
          '<button type="button" class="btn btn-sm btn-soft" onclick="STATE.dailyDate=STATE.data.today;render(false)">오늘</button>' +
          '<select class="select" style="width:auto;min-width:120px;padding:6px 10px;margin-left:auto;" onchange="STATE.dailyWorker=this.value;render(true)">' + workerOpts + '</select>' +
        '</div>' +
        '<div class="daily-filter-row">' +
          '<button type="button" class="daily-chip ' + (s.log ? 'active' : '') + '" onclick="toggleDailySource(\'log\')">📝 진행로그</button>' +
          '<button type="button" class="daily-chip ' + (s.task ? 'active' : '') + '" onclick="toggleDailySource(\'task\')">✅ WBS작업</button>' +
          '<button type="button" class="daily-chip ' + (s.misc ? 'active' : '') + '" onclick="toggleDailySource(\'misc\')">🧰 잡무·구매</button>' +
          '<button type="button" class="daily-chip ' + (s.fac ? 'active' : '') + '" onclick="toggleDailySource(\'fac\')">🏭 설비일지</button>' +
          '<button type="button" class="daily-chip ' + (s.gcal ? 'active' : '') + '" onclick="toggleDailySource(\'gcal\')">📅 캘린더</button>' +
          '<button type="button" class="daily-chip ' + (STATE.dailyGroupMode ? 'active' : '') + '" onclick="STATE.dailyGroupMode=!STATE.dailyGroupMode;render(true)">' +
            (STATE.dailyGroupMode ? '📂 사무/현장 구분' : '📋 통합 목록') +
          '</button>' +
          '<button type="button" class="daily-chip" onclick="STATE.dailyApprovalCols=(STATE.dailyApprovalCols===3?5:3);render(true)">' +
            '결재란 ' + STATE.dailyApprovalCols + '칸' +
          '</button>' +
        '</div>' +
        '<div class="daily-actions-row">' +
          '<div class="daily-actions-left">' +
            '<button type="button" class="btn btn-sm btn-primary" onclick="printDailyReport()">🖨️ A4 인쇄 / PDF</button>' +
            '<button type="button" class="btn btn-sm" onclick="copyDailyText()">📋 텍스트 복사</button>' +
            '<button type="button" class="btn btn-sm" onclick="copyDailyTsv()">📊 시트용 복사</button>' +
          '</div>' +
          '<div class="daily-actions-right">' +
            (hasOverrides ? '<button type="button" class="btn btn-xs" onclick="resetDailyDayOverrides()">↺ 원본 초기화</button>' : '') +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="daily-summary-bar" style="margin-bottom:0;">' +
        '<span>📌 금일실적 <strong>' + view.today.visible.length + '건</strong></span>' +
        '<span>· 프로젝트 <strong>' + prjCnt + '</strong></span>' +
        '<span>· 잡무 <strong>' + miscCnt + '</strong></span>' +
        '<span>· 설비 <strong>' + facCnt + '</strong></span>' +
        '<span style="margin-left:auto;font-size:11.5px;color:var(--text-muted);">※ 시트 양식(A3:I33) 동일 · 인쇄 시 버튼/배지 자동 숨김</span>' +
      '</div>' +
    '</div>' +

    '<div class="daily-paper">' +
      '<div class="daily-sheet-wrap">' +
        '<h1 class="daily-paper-title">◆ 일일 업무 일지</h1>' +
        '<div class="daily-top-flex">' +
          '<table class="daily-meta-plain">' +
            '<tr>' +
              '<th>부&nbsp;&nbsp;&nbsp;서</th>' +
              '<td><input class="daily-meta-input" value="' + esc(meta.dept) + '" onchange="setDailyMeta(\'dept\',this.value)" placeholder="개발팀"></td>' +
            '</tr>' +
            '<tr>' +
              '<th>작성자</th>' +
              '<td><input class="daily-meta-input" value="' + esc(meta.writer) + '" onchange="setDailyMeta(\'writer\',this.value)" placeholder="문창민"></td>' +
            '</tr>' +
            '<tr>' +
              '<th>작성일</th>' +
              '<td class="tabular">' + esc(formatKoreanDateFull(ymd)) + '</td>' +
            '</tr>' +
          '</table>' +
          approvalHtml +
        '</div>' +

        '<table class="daily-form-table">' +
          '<colgroup>' +
            '<col style="width:13%;">' +
            '<col style="width:65.5%;">' +
            '<col style="width:21.5%;">' +
          '</colgroup>' +
          '<thead>' +
            '<tr>' +
              '<th>구&nbsp;&nbsp;분</th>' +
              '<th>내&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;용</th>' +
              '<th>비&nbsp;&nbsp;고</th>' +
            '</tr>' +
          '</thead>' +
          '<tbody>' +
            renderDailySheetSectionRows('today', '금일실적', view.today, STATE.dailyGroupMode, 10, 'sec-today') +
            renderDailySheetSectionRows('tomorrow', '명일계획', view.tomorrow, false, 7, 'sec-tomorrow') +
            renderDailySheetSectionRows('notes', '특기사항', view.notes, false, 7, 'sec-notes') +
          '</tbody>' +
        '</table>' +
      '</div>' +
      hiddenStripHtml +
      '<div class="daily-sheet-foot">※ 인쇄 설정: A4 · 세로 · 배경 그래픽 켜기(파란 헤더/회색 구분색 유지) · 머리글/바닥글 끄기 권장</div>' +
    '</div>';
}

/* ==========================================================================
   11. Instant Boot (Cached snapshot + Pending Queue Replay + Live API)
   ========================================================================== */
(function boot() {
  syncNavButtons();
  loadPersistedQueue();

  window.addEventListener('beforeunload', function (e) {
    if (hasPendingSyncWork()) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  if (isAppsScriptModalEnv()) {
    const btnSet = document.getElementById('btnSettings');
    if (btnSet) btnSet.classList.add('hidden');
    loadData(false);
    return;
  }
  if ((getApiUrl() && getPin()) || window.__MOCK_API__) {
    const cached = loadBootCache();
    if (cached && cached.projects && !window.__MOCK_API__) {
      applyLoadedData(cached, false);
      setSyncStatus(SYNC_ENGINE.queue.length ? ('대기중 ' + SYNC_ENGINE.queue.length + '건 전송...') : '캐시 표시중', SYNC_ENGINE.queue.length ? 'syncing' : '');
    }
  }
  loadData(false);
})();
