/* ==========================================================================
   2027 Project Management Mobile PWA — Client Logic (app.js)
   Standalone GitHub Pages PWA + CORS-Safe Google Apps Script JSON API (v5.3)
   ========================================================================== */

// ★ 보안상 공개 저장소에는 /exec 주소를 저장하지 않습니다. 구글 시트 [앱_보안설정] B6 원클릭 링크 또는 우측 상단 ⚙️ 설정을 사용하세요.
const DEFAULT_API_URL = '';

const STORAGE_KEYS = {
  PIN: 'pm2027_pwa_pin_v52',
  API: 'pm2027_pwa_api_v52',
  CACHE: 'pm2027_pwa_cache_v52'
};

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
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  } catch (e) {}
})();

// PWA Service Worker 등록
if ('serviceWorker' in navigator) {
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).catch(function () {});
  });
}

const STATE = {
  data: null,
  tab: 'home',
  workSubTab: 'logs',       // 'logs' | 'tasks' | 'photos'
  ganttScale: 'day',        // 'day' | 'week' | 'month'
  ganttFilter: 'all',       // 'all' | 'open' | 'active'
  ganttStart: null,
  collapsedPrjs: {},
  logPrjFilter: '',
  logSearch: '',
  taskPrjFilter: '',
  taskStatusFilter: 'all',
  miscStatusFilter: 'open', // 'open' | 'all' | '진행중' | '부품대기' | '완료'
  miscCatFilter: '',
  miscSearch: '',
  photoCache: {},
  pendingPhotos: []
};

/* ==========================================================================
   1. CORS-Safe JSON API Client + PIN Auth + Settings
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
 * CORS-Safe Simple POST to Google Apps Script doPost(e)
 * Uses text/plain;charset=utf-8 to prevent browser OPTIONS preflight!
 */
async function apiCall(action, payload) {
  if (window.__MOCK_API__ && typeof window.__MOCK_API__ === 'function') {
    return window.__MOCK_API__(action, payload || {});
  }

  const apiUrl = getApiUrl();
  if (!apiUrl) {
    setSyncStatus('서버 미설정', 'warn');
    showConnError('Apps Script v5.3 웹앱 배포 주소(/exec)를 먼저 등록해 주세요. (구글 시트 [앱_보안설정] B6 원클릭 링크 사용)');
    throw new Error('API_URL_MISSING');
  }

  const pin = getPin();
  if (!pin) {
    promptPinAuth('구글 시트 [앱_보안설정] B5에 등록된 접속 암호(PIN)를 입력해 주세요.');
    throw new Error('AUTH_REQUIRED');
  }

  let resp;
  try {
    resp = await fetch(apiUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: action,
        pin: pin,
        payload: payload || {}
      })
    });
  } catch (netErr) {
    setSyncStatus('연결 실패', 'warn');
    showConnError('서버 연결에 실패했습니다. Apps Script 웹앱이 「모든 사용자」 권한으로 배포되었는지와 인터넷 연결을 확인해 주세요.');
    throw new Error('네트워크/CORS 연결 실패 — Apps Script 배포 권한(모든 사용자)을 확인하세요.');
  }

  const text = await resp.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch (parseErr) {
    setSyncStatus('응답 오류', 'warn');
    showConnError('서버가 JSON 대신 HTML(구글 로그인 화면 등)을 반환했습니다. Code.gs v5.3이 「모든 사용자」 권한으로 새 버전 배포되었는지 확인해 주세요.');
    throw new Error('JSON 파싱 실패 (Apps Script v5.3 새 버전 배포 확인 필요)');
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
  document.getElementById('modalSettings').classList.remove('hidden');
}

function closeSettingsModal() {
  document.getElementById('modalSettings').classList.add('hidden');
}

function saveSettingsModal() {
  const api = document.getElementById('cfgApiUrl').value.trim();
  const pin = document.getElementById('cfgPin').value.trim();
  if (api) localStorage.setItem(STORAGE_KEYS.API, api);
  else localStorage.removeItem(STORAGE_KEYS.API);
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
   2. Utilities & Date Helpers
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
  if (!a || !b) return null;
  return Math.round((a - b) / 86400000);
}
function dowKr(ymd) {
  const d = parseYMD(ymd);
  return d ? ['일','월','화','수','목','금','토'][d.getDay()] : '';
}
function shortMD(ymd) {
  const d = parseYMD(ymd);
  return d ? (d.getMonth() + 1) + '/' + d.getDate() : '';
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
  if (st === '계획중' || st === '대기' || st === '검토중') return 'pill-plan';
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
   3. Data Load & Navigation
   ========================================================================== */
function applyLoadedData(data) {
  STATE.data = data;
  if (!STATE.ganttStart) {
    STATE.ganttStart = addDays(data.today, -5);
  }
  if (data.sheetUrl) {
    const link = document.getElementById('btnOpenSheet');
    if (link) { link.href = data.sheetUrl; link.classList.remove('hidden'); }
  }
  updateHeaderBadges();
  render();
}

async function loadData(showFeedback) {
  const btn = document.getElementById('btnRefresh');
  if (btn) btn.classList.add('spinning');
  setSyncStatus('동기화중', '');

  try {
    const res = await apiCall('init', {});
    const data = res.data;
    saveBootCache(data);
    applyLoadedData(data);
    setSyncStatus('동기화 ' + (data.syncedAt || '완료'), 'ok');
    if (showFeedback) showToast('최신 시트 데이터를 반영했습니다.', 'ok');
  } catch (err) {
    if (err.message !== 'AUTH_REQUIRED' && err.message !== 'API_URL_MISSING') {
      showToast(err.message, 'err');
      if (STATE.data) {
        setSyncStatus('오프라인 캐시', 'warn');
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
  document.querySelectorAll('#desktopNav button, #mobileNav button').forEach(function (b) {
    b.classList.toggle('active', b.getAttribute('data-tab') === tab);
  });
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

document.querySelectorAll('#desktopNav button, #mobileNav button').forEach(function (btn) {
  btn.addEventListener('click', function () { setTab(btn.getAttribute('data-tab')); });
});

function toggleFabMenu() { document.getElementById('fabMenu').classList.toggle('hidden'); }
function closeFabMenu() { document.getElementById('fabMenu').classList.add('hidden'); }
document.addEventListener('click', function (e) {
  if (!e.target.closest('#fabBtn') && !e.target.closest('#fabMenu')) closeFabMenu();
});

function render() {
  if (!STATE.data) return;
  const root = document.getElementById('appRoot');
  if (STATE.tab === 'home') root.innerHTML = renderHome();
  else if (STATE.tab === 'gantt') root.innerHTML = renderGantt();
  else if (STATE.tab === 'work') {
    root.innerHTML = renderWork();
    if (STATE.workSubTab === 'photos') hydrateVisiblePhotos();
  }
  else if (STATE.tab === 'misc') root.innerHTML = renderMisc();
}

/* ==========================================================================
   4. TAB 1: 홈 (대시보드)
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
        '<button type="button" class="btn btn-sm" onclick="setTab(\'gantt\')">간트에서 보기 →</button>' +
      '</div>';
  }

  const agendaDays = [];
  for (let i = 0; i < 7; i++) {
    const day = addDays(d.today, i);
    const items = [];
    d.tasks.forEach(function (t) {
      const s = t.startDate || t.dueDate, e = t.dueDate || t.startDate;
      if (s && e && s <= day && e >= day) {
        items.push({
          kind: 'task',
          id: t.id,
          time: t.status === '완료' ? '완료' : (e === day ? '마감' : '진행'),
          title: '[' + t.projectId + '] ' + t.name,
          status: t.delayStatus === '지연' ? '지연' : t.status
        });
      }
    });
    d.gcalEvents.forEach(function (ev) {
      if (ev.date === day) {
        items.push({ kind: 'gcal', time: ev.startTime || '종일', title: ev.title });
      }
    });
    if (items.length) agendaDays.push({ day: day, isToday: i === 0, items: items });
  }

  const agendaHtml = agendaDays.length ? agendaDays.map(function (g) {
    const label = (g.isToday ? '오늘 · ' : '') + g.day + ' (' + dowKr(g.day) + ')';
    return '<div class="agenda-day">' +
      '<div class="agenda-date-hdr' + (g.isToday ? ' today' : '') + '">' + esc(label) +
        (g.items.length >= 3 ? ' <span class="pill pill-delay">' + g.items.length + '건 겹침</span>' : '') +
      '</div>' +
      g.items.map(function (it) {
        if (it.kind === 'task') {
          return '<div class="agenda-row task" onclick="openTaskModal(\'' + esc(it.id) + '\')">' +
            '<span class="agenda-time">' + esc(it.time) + '</span>' +
            '<span class="agenda-text">📌 ' + esc(it.title) + '</span>' +
            '<span class="pill ' + statusPillClass(it.status) + '">' + esc(it.status) + '</span>' +
          '</div>';
        }
        return '<div class="agenda-row gcal">' +
          '<span class="agenda-time">' + esc(it.time) + '</span>' +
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
      '<button type="button" class="quick-btn" onclick="openLogModal()"><span class="ico">📝</span><span>진행로그</span></button>' +
      '<button type="button" class="quick-btn" onclick="openTaskModal()"><span class="ico">✅</span><span>작업추가</span></button>' +
      '<button type="button" class="quick-btn" onclick="openMiscModal()"><span class="ico">🧰</span><span>잡무·구매</span></button>' +
      '<button type="button" class="quick-btn" onclick="setTab(\'gantt\')"><span class="ico">📊</span><span>간트보기</span></button>' +
    '</div>' +
    '<section class="card">' +
      '<div class="sec-head">' +
        '<h2 class="sec-title">📅 오늘 &amp; 7일 통합 일정</h2>' +
        '<button type="button" class="btn btn-sm btn-soft" onclick="runCalendarSync()">🔄 캘린더 동기화</button>' +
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
   5. TAB 2: 간트·일정 (Interactive Gantt + Sticky Overlap Heatmap)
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
        labelBot: ['일','월','화','수','목','금','토'][dow],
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
  render();
}
function resetGanttToday() {
  STATE.ganttStart = STATE.ganttScale === 'month'
    ? STATE.data.today.slice(0, 7) + '-01'
    : addDays(STATE.data.today, STATE.ganttScale === 'day' ? -4 : -7);
  render();
}
function togglePrjCollapse(pid) {
  STATE.collapsedPrjs[pid] = !STATE.collapsedPrjs[pid];
  render();
}
function toggleAllCollapse() {
  const allCollapsed = STATE.data.projects.every(function (p) { return STATE.collapsedPrjs[p.id]; });
  STATE.data.projects.forEach(function (p) { STATE.collapsedPrjs[p.id] = !allCollapsed; });
  render();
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
      return '<th class="g-slot ' + sl.cls + (sl.isToday ? ' today-hdr' : '') + ' tabular">' +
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
            '<span class="g-id-mini">└ ' + esc(item.id) + ' · ' + esc(item.delayStatus === '지연' ? '지연' : item.status) + '</span>' +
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
   6. TAB 3: 작업·로그 (진행로그 / 세부작업 / 현장사진)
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
   7. TAB 4: 잡무·구매 (잡무_및_구매기록)
   ========================================================================== */
function getFilteredMisc() {
  const d = STATE.data;
  const q = STATE.miscSearch.trim().toLowerCase();
  return d.miscList.filter(function (m) {
    if (STATE.miscStatusFilter === 'open' && m.status === '완료') return false;
    if (STATE.miscStatusFilter !== 'all' && STATE.miscStatusFilter !== 'open' && m.status !== STATE.miscStatusFilter) return false;
    if (STATE.miscCatFilter && m.category !== STATE.miscCatFilter) return false;
    if (q && (m.content + ' ' + m.category + ' ' + m.id).toLowerCase().indexOf(q) === -1) return false;
    return true;
  });
}

function buildMiscCardsHtml() {
  const filtered = getFilteredMisc();
  const nextStatusMap = { '진행중': '완료', '부품대기': '진행중', '완료': '진행중' };
  return filtered.length ? filtered.map(function (m) {
    const nextSt = nextStatusMap[m.status] || '완료';
    return '<div class="item-card" style="margin-bottom:9px;">' +
      '<div class="item-top">' +
        '<div class="item-badges">' +
          '<span class="pill pill-id">' + esc(m.id) + '</span>' +
          '<span class="pill pill-cat">' + esc(m.category) + '</span>' +
          '<span class="pill ' + statusPillClass(m.status) + '">' + esc(m.status) + '</span>' +
        '</div>' +
        '<span class="sec-sub tabular">' + esc(m.date) + '</span>' +
      '</div>' +
      '<div class="log-box">' + esc(m.content) + '</div>' +
      '<div class="card-actions">' +
        '<button type="button" class="btn btn-xs ' + (m.status === '완료' ? '' : 'btn-success-soft') + '" onclick="runCycleMisc(\'' + esc(m.id) + '\',\'' + nextSt + '\')">' +
          (m.status === '완료' ? '↩ 진행중으로' : '✓ ' + nextSt + ' 처리') +
        '</button>' +
        (m.status !== '부품대기' ? '<button type="button" class="btn btn-xs" onclick="runCycleMisc(\'' + esc(m.id) + '\',\'부품대기\')">⏳ 부품대기</button>' : '') +
        '<button type="button" class="btn btn-xs" style="margin-left:auto;" onclick="openMiscModal(\'' + esc(m.id) + '\')">✏️ 수정</button>' +
      '</div>' +
    '</div>';
  }).join('') : '<div class="card empty-box">표시할 잡무·구매 기록이 없습니다.</div>';
}

function updateMiscListOnly() {
  const box = document.getElementById('miscListBody');
  if (box) box.innerHTML = buildMiscCardsHtml();
  const cnt = document.getElementById('miscCountBadge');
  if (cnt) cnt.textContent = '(' + getFilteredMisc().length + ')';
}

function renderMisc() {
  const count = getFilteredMisc().length;
  return '' +
    '<div class="sec-head">' +
      '<h2 class="sec-title">🧰 잡무 및 구매기록 <span id="miscCountBadge">(' + count + ')</span></h2>' +
      '<button type="button" class="btn btn-sm btn-primary" onclick="openMiscModal()">+ 새 기록</button>' +
    '</div>' +
    '<div class="filter-bar">' +
      '<div class="chip-row">' +
        [['open', '미완료만'], ['all', '전체'], ['진행중', '진행중'], ['부품대기', '부품대기'], ['완료', '완료']].map(function (pair) {
          return '<button type="button" class="chip ' + (STATE.miscStatusFilter === pair[0] ? 'active' : '') + '" onclick="STATE.miscStatusFilter=\'' + pair[0] + '\';render()">' + pair[1] + '</button>';
        }).join('') +
      '</div>' +
      '<input class="input search-input" placeholder="내용·업체 검색..." value="' + esc(STATE.miscSearch) + '" oninput="STATE.miscSearch=this.value;updateMiscListOnly()" />' +
    '</div>' +
    '<div id="miscListBody">' + buildMiscCardsHtml() + '</div>';
}

/* ==========================================================================
   8. Modals (Project / Task / Log+MultiPhoto / QuickPhoto / Misc / Lightbox)
   ========================================================================== */
function showModal(title, bodyHtml, footerHtml) {
  document.getElementById('modalRoot').innerHTML =
    '<div class="modal-backdrop" onclick="if(event.target===this)closeModal()">' +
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
      '<span class="sec-sub tabular">' + esc(t.dueDate || '') + '</span>' +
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

async function submitProject() {
  const name = document.getElementById('fPrjName').value.trim();
  if (!name) { showToast('프로젝트명을 입력하세요.', 'err'); return; }
  const btn = document.getElementById('btnSavePrj');
  btn.disabled = true; btn.textContent = '저장 중...';
  try {
    const res = await apiCall('saveProject', {
      id: document.getElementById('fPrjId').value,
      name: name,
      category: document.getElementById('fPrjCat').value,
      status: document.getElementById('fPrjStat').value,
      priority: document.getElementById('fPrjPrio').value,
      budget: document.getElementById('fPrjBudget').value,
      startDate: document.getElementById('fPrjStart').value,
      endDate: document.getElementById('fPrjEnd').value,
      note: document.getElementById('fPrjNote').value
    });
    saveBootCache(res.data);
    applyLoadedData(res.data);
    closeModal();
    showToast('프로젝트가 저장되었습니다 (' + res.id + ')', 'ok');
  } catch (err) {
    btn.disabled = false; btn.textContent = '저장';
    showToast('저장 실패: ' + err.message, 'err');
  }
}

function openTaskModal(tid, presetPrjId) {
  const t = tid ? STATE.data.tasks.find(function (x) { return x.id === tid; }) : null;
  const dd = STATE.data.dropdowns;
  const prjId = t ? t.projectId : (presetPrjId || (STATE.data.projects[0] ? STATE.data.projects[0].id : ''));
  const prjOpts = STATE.data.projects.map(function (p) {
    return '<option value="' + esc(p.id) + '"' + (p.id === prjId ? ' selected' : '') + '>' + esc(p.id + ' · ' + p.name) + '</option>';
  }).join('');
  const pct = t ? t.progress : 0;

  const body = '' +
    '<input type="hidden" id="fTaskId" value="' + esc(t ? t.id : '') + '">' +
    '<div class="form-group"><label class="form-label">소속 프로젝트 *</label><select class="select" id="fTaskPrj">' + prjOpts + '</select></div>' +
    '<div class="form-group"><label class="form-label">세부작업명 *</label><input class="input" id="fTaskName" value="' + esc(t ? t.name : '') + '" placeholder="예: 견적 검토 및 일정 확정"></div>' +
    '<div class="form-row-2">' +
      '<div class="form-group"><label class="form-label">단계(Phase)</label><select class="select" id="fTaskPhase">' + buildOptions(dd.phase, t ? t.phase : dd.phase[0]) + '</select></div>' +
      '<div class="form-group"><label class="form-label">상태</label><select class="select" id="fTaskStat">' + buildOptions(dd.taskStatus, t ? t.status : '진행중') + '</select></div>' +
    '</div>' +
    '<div class="form-row-2">' +
      '<div class="form-group"><label class="form-label">시작일</label><input class="input" type="date" id="fTaskStart" value="' + esc(t ? t.startDate : STATE.data.today) + '"></div>' +
      '<div class="form-group"><label class="form-label">마감일</label><input class="input" type="date" id="fTaskDue" value="' + esc(t ? t.dueDate : STATE.data.today) + '"></div>' +
    '</div>' +
    '<div class="form-group">' +
      '<label class="form-label">진척률: <strong id="fTaskPctVal" class="tabular">' + pct + '%</strong></label>' +
      '<input type="range" min="0" max="100" step="10" id="fTaskPct" value="' + pct + '" style="width:100%;accent-color:var(--primary);" oninput="document.getElementById(\'fTaskPctVal\').textContent=this.value+\'%\'">' +
    '</div>' +
    '<div class="form-group"><label class="form-label">산출물 및 메모</label><textarea class="textarea" id="fTaskMemo">' + esc(t ? t.memo : '') + '</textarea></div>';

  showModal(t ? '세부작업 수정 (' + esc(t.id) + ')' : '새 세부작업 추가', body,
    (t ? '<button type="button" class="btn btn-soft" style="margin-right:auto;" onclick="closeModal();openLogModal(null,\'' + esc(t.id) + '\')">📝 로그 쓰기</button>' : '') +
    '<button type="button" class="btn" onclick="closeModal()">취소</button>' +
    '<button type="button" class="btn btn-primary" id="btnSaveTask" onclick="submitTask()">저장</button>'
  );
}

async function submitTask() {
  const name = document.getElementById('fTaskName').value.trim();
  if (!name) { showToast('세부작업명을 입력하세요.', 'err'); return; }
  const btn = document.getElementById('btnSaveTask');
  btn.disabled = true; btn.textContent = '저장 중...';
  try {
    const res = await apiCall('saveTask', {
      id: document.getElementById('fTaskId').value,
      projectId: document.getElementById('fTaskPrj').value,
      phase: document.getElementById('fTaskPhase').value,
      name: name,
      status: document.getElementById('fTaskStat').value,
      startDate: document.getElementById('fTaskStart').value,
      dueDate: document.getElementById('fTaskDue').value,
      progress: Number(document.getElementById('fTaskPct').value),
      memo: document.getElementById('fTaskMemo').value
    });
    saveBootCache(res.data);
    applyLoadedData(res.data);
    closeModal();
    showToast('세부작업이 저장되었습니다 (' + res.id + ')', 'ok');
  } catch (err) {
    btn.disabled = false; btn.textContent = '저장';
    showToast('저장 실패: ' + err.message, 'err');
  }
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

  const btn = document.getElementById('btnSaveLog');
  btn.disabled = true; btn.textContent = '로그 저장 중...';

  try {
    const res = await apiCall('saveLog', {
      id: document.getElementById('fLogId').value,
      taskId: taskId,
      date: document.getElementById('fLogDate').value,
      logType: document.getElementById('fLogType').value,
      summary: summary,
      details: document.getElementById('fLogDetails').value,
      issues: document.getElementById('fLogIssues').value,
      nextAction: document.getElementById('fLogNext').value
    });

    const totalPhotos = STATE.pendingPhotos.length;
    for (let i = 0; i < totalPhotos; i++) {
      btn.textContent = '사진 업로드 (' + (i + 1) + '/' + totalPhotos + ')...';
      await apiCall('uploadPhoto', {
        logId: res.id,
        projectId: res.projectId,
        taskId: res.taskId,
        caption: STATE.pendingPhotos[i].caption || summary,
        base64Data: STATE.pendingPhotos[i].dataUrl,
        mimeType: STATE.pendingPhotos[i].mimeType
      });
    }

    const latest = totalPhotos > 0 ? (await apiCall('init', {})).data : res.data;
    saveBootCache(latest);
    applyLoadedData(latest);
    closeModal();
    showToast('진행로그 저장 완료' + (totalPhotos ? ' (사진 ' + totalPhotos + '장 포함)' : ''), 'ok');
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
    applyLoadedData(latest);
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

function openMiscModal(mid) {
  const m = mid ? STATE.data.miscList.find(function (x) { return x.id === mid; }) : null;
  const dd = STATE.data.dropdowns;
  const body = '' +
    '<input type="hidden" id="fMiscId" value="' + esc(m ? m.id : '') + '">' +
    '<div class="form-row-2">' +
      '<div class="form-group"><label class="form-label">날짜</label><input class="input" type="date" id="fMiscDate" value="' + esc(m ? m.date : STATE.data.today) + '"></div>' +
      '<div class="form-group"><label class="form-label">상태</label><select class="select" id="fMiscStat">' + buildOptions(dd.miscStatus, m ? m.status : '진행중') + '</select></div>' +
    '</div>' +
    '<div class="form-row-2">' +
      '<div class="form-group"><label class="form-label">분류</label><select class="select" id="fMiscCat">' + buildOptions(dd.miscCategory, m ? m.category : '구매요청') + '</select></div>' +
      '<div class="form-group"><label class="form-label">담당자</label><input class="input" id="fMiscOwner" value="' + esc(m ? m.owner : '') + '" placeholder="선택 입력"></div>' +
    '</div>' +
    '<div class="form-group"><label class="form-label">내용 *</label><textarea class="textarea" style="min-height:110px;" id="fMiscContent" placeholder="구매요청 내역, 업체 결제 조건, 설비 점검 메모 등">' + esc(m ? m.content : '') + '</textarea></div>';

  showModal(m ? '잡무·구매 기록 수정 (' + esc(m.id) + ')' : '새 잡무·구매 기록', body,
    '<button type="button" class="btn" onclick="closeModal()">취소</button>' +
    '<button type="button" class="btn btn-primary" id="btnSaveMisc" onclick="submitMisc()">저장</button>'
  );
}

async function submitMisc() {
  const content = document.getElementById('fMiscContent').value.trim();
  if (!content) { showToast('내용을 입력하세요.', 'err'); return; }
  const btn = document.getElementById('btnSaveMisc');
  btn.disabled = true; btn.textContent = '저장 중...';
  try {
    const res = await apiCall('saveMisc', {
      id: document.getElementById('fMiscId').value,
      date: document.getElementById('fMiscDate').value,
      category: document.getElementById('fMiscCat').value,
      status: document.getElementById('fMiscStat').value,
      owner: document.getElementById('fMiscOwner').value,
      content: content
    });
    saveBootCache(res.data);
    applyLoadedData(res.data);
    closeModal();
    showToast('잡무 기록이 저장되었습니다 (' + res.id + ')', 'ok');
  } catch (err) {
    btn.disabled = false; btn.textContent = '저장';
    showToast('저장 실패: ' + err.message, 'err');
  }
}

/* ==========================================================================
   9. One-Click Actions (Report, Folder, Calendar, Status Toggle)
   ========================================================================== */
async function runToggleTask(taskId, markDone) {
  showToast(markDone ? '완료 처리 중...' : '진행중으로 변경 중...', '');
  try {
    const res = await apiCall('toggleTaskDone', { taskId: taskId, markDone: markDone });
    saveBootCache(res.data);
    applyLoadedData(res.data);
    showToast(markDone ? '작업 완료 처리됨' : '진행중으로 변경됨', 'ok');
  } catch (err) { showToast(err.message, 'err'); }
}

async function runCycleMisc(miscId, nextStatus) {
  showToast('상태 변경 중...', '');
  try {
    const res = await apiCall('cycleMiscStatus', { miscId: miscId, nextStatus: nextStatus });
    saveBootCache(res.data);
    applyLoadedData(res.data);
    showToast('상태를 "' + nextStatus + '"(으)로 변경했습니다.', 'ok');
  } catch (err) { showToast(err.message, 'err'); }
}

async function runGenerateReport(logId) {
  showToast('사진보고서 생성 중... (현장사진 자동 삽입)', '');
  try {
    const res = await apiCall('generateReport', { logId: logId });
    saveBootCache(res.data);
    applyLoadedData(res.data);
    const cnt = res.report && res.report.embeddedCount ? ' · 사진 ' + res.report.embeddedCount + '장 삽입됨' : '';
    showToast('보고서 생성 완료!' + cnt, 'ok');
    if (res.report && res.report.docUrl) window.open(res.report.docUrl, '_blank');
  } catch (err) { showToast('보고서 생성 실패: ' + err.message, 'err'); }
}

async function runCreateFolder(projectId) {
  showToast('프로젝트 전용 폴더 생성 중...', '');
  try {
    const res = await apiCall('createProjectFolder', { projectId: projectId });
    saveBootCache(res.data);
    applyLoadedData(res.data);
    closeModal();
    showToast('전용 폴더가 준비되었습니다!', 'ok');
    if (res.folderUrl) window.open(res.folderUrl, '_blank');
  } catch (err) { showToast('폴더 생성 실패: ' + err.message, 'err'); }
}

async function runCalendarSync() {
  showToast('구글 캘린더 일정 동기화 중...', '');
  try {
    const res = await apiCall('syncCalendar', {});
    saveBootCache(res.data);
    applyLoadedData(res.data);
    showToast('캘린더 일정 ' + res.count + '건 동기화 완료!', 'ok');
  } catch (err) { showToast('동기화 실패: ' + err.message, 'err'); }
}

async function runPushWbs() {
  showToast('WBS 작업을 구글 캘린더에 등록 중...', '');
  try {
    const res = await apiCall('pushWbsCalendar', {});
    saveBootCache(res.data);
    applyLoadedData(res.data);
    showToast('구글 캘린더에 신규 ' + res.added + '건 등록 완료!', 'ok');
  } catch (err) { showToast('등록 실패: ' + err.message, 'err'); }
}

/* ==========================================================================
   10. Instant Boot (Show cached snapshot immediately, then sync live API)
   ========================================================================== */
(function boot() {
  if (getApiUrl() && getPin()) {
    const cached = loadBootCache();
    if (cached && cached.projects) {
      applyLoadedData(cached);
      setSyncStatus('캐시 표시중', '');
    }
  }
  loadData(false);
})();
