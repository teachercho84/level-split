// 화면 구성과 이벤트. 계산은 calc.js / recommend.js, 파일 처리는 io.js에 있다.

import {
  BOUNDARY_LABEL, boundariesFor, levelsFor, finalCuts, evaluateClasses, distribution, allTotals,
  ratioSum,
} from './calc.js';
import { diagnose, recommend } from './recommend.js';
import { readScoreFile, downloadTemplate, downloadResults } from './io.js';
import {
  loadState, saveState, clearState, defaultState, normalizeState, makeItem, emptyCuts,
  validateSettings, trimNum,
} from './model.js';

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const pct = (r) => (r === null || r === undefined ? '' : `${(r * 100).toFixed(1)}%`);
const fmt = (v) => (v === null || v === undefined ? '' : String(Math.round(v * 1000) / 1000));

let state = loadState();
let uploaded = null; // { fileName, classes } — 메모리에만 보관(저장하지 않음)
let uploadMsg = { errors: [], warnings: [] };
let undoCuts = null; // 추천값 적용 직전의 분할점수 (null이 되면 적용 결과 패널도 함께 사라진다)
let lastApply = null; // 추천값 적용 전·후 진단과 수행 분할점수 변화 (적용 결과 패널용)
let applyFresh = false; // 적용 직후 첫 렌더에서만 짧게 강조하기 위한 표시
let currentStep = 1; // 지금 보고 있는 단계(1~5)
let analyzed = false; // 4단계에 들어가 분석을 시작했는지(그 전에는 메뉴에도 결과를 보여주지 않는다)
let analysisTab = 'dist'; // 4단계 안의 탭: 'dist'(분포·추천) | 'students'(학생별 점수)
let studentClass = 'all'; // 학생별 점수 탭에서 보는 반: 'all' 또는 반 번호(인덱스)
const cutErrors = new Map(); // "항목id:경계" → 오류 메시지

// ── 파생 값 ───────────────────────────────────────────────────────
function derive() {
  const problems = validateSettings(state);
  const settingsOk = problems.length === 0;
  const finals = finalCuts(state.items, state.cuts, state.grade);
  const keys = boundariesFor(state.grade);
  const finalsComplete = keys.every((b) => finals[b] !== null) && cutErrors.size === 0;
  const cutsOk = settingsOk && finalsComplete;
  return { problems, settingsOk, finals, keys, cutsOk };
}

function persist() {
  saveState(state);
}

// ── 배너 ──────────────────────────────────────────────────────────
let infoTimer = null;
function showError(msg) {
  const el = $('errorBanner');
  el.textContent = msg || '';
  el.hidden = !msg;
}
function showInfo(msg) {
  const el = $('infoBanner');
  el.textContent = msg || '';
  el.hidden = !msg;
  clearTimeout(infoTimer);
  if (msg) infoTimer = setTimeout(() => (el.hidden = true), 6000);
}

// 4단계 화면에서는 그 안의 알림 영역에, 다른 단계에서는 페이지 위 배너에 표시
let stepInfoTimer = null;
function notify(msg) {
  if (currentStep === 4) {
    const el = $('stepInfo');
    el.textContent = msg || '';
    el.hidden = !msg;
    clearTimeout(stepInfoTimer);
    if (msg) stepInfoTimer = setTimeout(() => (el.hidden = true), 6000);
  } else showInfo(msg);
}

// ── 머리글 요약 ───────────────────────────────────────────────────
function renderSummary() {
  const g = state.grade;
  const kind = g === 1 ? '공통과목 (A~E, I)' : '선택과목 (A~E)';
  $('summary').textContent = `${g}학년 · ${kind}${state.subject ? ` · ${state.subject}` : ''}`;
}

// ── 1. 평가 설정 ──────────────────────────────────────────────────
function itemRowHtml(it) {
  const isPaper = it.type === 'paper';
  return `<tr data-id="${esc(it.id)}">
    <td class="cell-text"><input class="cell-input cell-name" data-f="name" value="${esc(it.name)}" aria-label="항목 이름" autocomplete="off"></td>
    <td><span class="tag ${isPaper ? 'tag-paper' : 'tag-perf'}">${isPaper ? '지필' : '수행'}</span></td>
    <td><input class="cell-input cell-num" type="number" data-f="ratio" min="0" max="100" step="any" value="${esc(it.ratio)}" aria-label="${esc(it.name)} 반영비율(%)"></td>
    <td><input class="cell-input cell-num" type="number" data-f="max" min="1" step="any" value="${esc(it.max)}" aria-label="${esc(it.name)} 배점"></td>
    <td><button type="button" class="icon-btn" data-del aria-label="${esc(it.name)} 삭제" ${state.items.length <= 1 ? 'disabled' : ''}>✕</button></td>
  </tr>`;
}

/** 학년·과목명·항목·비율·배점이 처음 기본값 그대로인지 */
function isDefaultSettings() {
  const d = defaultState();
  return (
    state.grade === d.grade && state.subject.trim() === '' &&
    state.aMaxPct === d.aMaxPct && state.iAllowed === d.iAllowed &&
    state.items.length === d.items.length &&
    state.items.every((it, i) => {
      const b = d.items[i];
      return it.name === b.name && it.type === b.type && it.ratio === b.ratio && it.max === b.max;
    })
  );
}

function settingsStatusHtml(problems) {
  if (problems.length === 0) {
    const note = isDefaultSettings() ? ' 지금은 기본값 그대로예요. 평가계획서와 같은지 확인하세요.' : '';
    return `<p class="status status-ok">✅ 설정이 올바릅니다.${esc(note)}</p>`;
  }
  return `<ul class="status status-bad">${problems.map((p) => `<li>⚠️ ${esc(p)}</li>`).join('')}</ul>`;
}

function renderSettings() {
  const { problems } = derive();
  const sum = ratioSum(state.items);
  $('cardSettings').innerHTML = `
    <div class="card-head">
      <h2 class="card-title" id="stepSettings">1. 평가 설정</h2>
      <div class="head-actions">
        <button type="button" class="btn btn-quiet btn-small" id="cfgExport">설정 내보내기</button>
        <button type="button" class="btn btn-quiet btn-small" id="cfgImport">설정 가져오기</button>
        <input type="file" id="cfgImportFile" class="sr-only" accept=".json,application/json" tabindex="-1" aria-label="설정 파일 선택">
      </div>
    </div>
    <div class="class-card inline-card">
      <label class="field-inline">학년
        <select id="gradeSel">${[1, 2, 3].map((g) => `<option value="${g}" ${state.grade === g ? 'selected' : ''}>${g}학년</option>`).join('')}</select>
      </label>
      <label class="field-inline field-grow">과목명
        <input type="text" id="subjectInp" value="${esc(state.subject)}" placeholder="예: 공통수학1 (선택)" autocomplete="off">
      </label>
      <span class="soft class-note">${state.grade === 1 ? '1학년 공통과목: 성취도 A·B·C·D·E·I(미도달)' : '2·3학년 선택과목: 성취도 A·B·C·D·E (미도달 없음)'}</span>
    </div>
    <div class="table-scroll">
      <table class="grid compact" id="itemsTable">
        <thead><tr><th scope="col">평가 항목 이름</th><th scope="col">구분</th><th scope="col">반영비율(%)</th><th scope="col">배점(만점)</th><th scope="col"><span class="sr-only">삭제</span></th></tr></thead>
        <tbody>${state.items.map(itemRowHtml).join('')}</tbody>
        <tfoot><tr><td class="cell-text">반영비율 합계</td><td></td><td id="sumCell" class="${Math.abs(sum - 100) < 1e-6 ? 'sum-ok' : 'sum-bad'}">${trimNum(sum)}%</td><td></td><td></td></tr></tfoot>
      </table>
    </div>
    <div class="toolbar toolbar-top">
      <button type="button" class="btn btn-flat" data-add="paper">+ 지필평가 추가</button>
      <button type="button" class="btn btn-flat" data-add="perf">+ 수행평가 추가</button>
      <span class="soft toolbar-tip">지필이 없는 과목은 지필 항목을 지우면 됩니다. 반영비율은 평가계획서 기준(%)으로, 합계가 100이어야 해요.</span>
    </div>
    <div id="settingsStatus">${settingsStatusHtml(problems)}</div>
    <details class="advanced">
      <summary>고급 설정</summary>
      <div class="advanced-body">
        <label class="field-inline">A 비율 상한(%)
          <input type="number" id="aMaxInp" min="0" max="100" step="any" value="${esc(state.aMaxPct)}">
        </label>
        <label class="field-inline" ${state.grade === 1 ? '' : 'hidden'}>I(미도달) 허용 인원
          <input type="number" id="iAllowInp" min="0" step="1" value="${esc(state.iAllowed)}">
        </label>
        <span class="soft">기본값은 A 23.9% 이하, 1학년 I 0명입니다. 학교 기준이 다를 때만 바꾸세요.</span>
      </div>
    </details>`;
}

function updateSettingsStatus() {
  const { problems } = derive();
  const sum = ratioSum(state.items);
  const cell = $('sumCell');
  if (cell) {
    cell.textContent = `${trimNum(sum)}%`;
    cell.className = Math.abs(sum - 100) < 1e-6 ? 'sum-ok' : 'sum-bad';
  }
  const st = $('settingsStatus');
  if (st) st.innerHTML = settingsStatusHtml(problems);
}

function bindSettings() {
  const root = $('cardSettings');
  root.addEventListener('input', (e) => {
    const t = e.target;
    if (t.matches('[data-f]')) {
      const id = t.closest('tr').dataset.id;
      const it = state.items.find((x) => x.id === id);
      const f = t.dataset.f;
      if (f === 'name') it.name = t.value;
      else it[f] = t.value === '' ? 0 : Number(t.value);
      persist();
      updateSettingsStatus();
      renderAll(['settings']);
    } else if (t.id === 'subjectInp') {
      state.subject = t.value;
      persist();
      renderAll(['settings']);
    } else if (t.id === 'aMaxInp') {
      const v = Number(t.value);
      state.aMaxPct = Number.isFinite(v) && t.value !== '' ? v : 23.9;
      persist();
      renderAll(['settings']);
    } else if (t.id === 'iAllowInp') {
      const v = Math.floor(Number(t.value));
      state.iAllowed = Number.isFinite(v) && v >= 0 ? v : 0;
      persist();
      renderAll(['settings']);
    }
  });
  root.addEventListener('change', (e) => {
    if (e.target.id === 'gradeSel') {
      state.grade = Number(e.target.value);
      cutErrors.clear();
      undoCuts = null;
      persist();
      renderAll();
    } else if (e.target.id === 'cfgImportFile') {
      importSettings(e.target.files?.[0]);
      e.target.value = '';
    }
  });
  root.addEventListener('click', (e) => {
    const add = e.target.closest('[data-add]');
    const del = e.target.closest('[data-del]');
    if (add) {
      const it = makeItem(add.dataset.add, state.items);
      state.items.push(it);
      state.cuts[it.id] = emptyCuts(it.type);
      if (uploaded) {
        uploaded = null; // 새 항목의 점수가 없으면 0점으로 계산되므로 다시 올리게 한다
        showInfo('평가 항목이 바뀌어 올린 점수를 지웠어요. 점수 파일을 다시 올려 주세요.');
      }
      undoCuts = null;
      persist();
      renderAll();
    } else if (del) {
      const id = del.closest('tr').dataset.id;
      state.items = state.items.filter((x) => x.id !== id);
      delete state.cuts[id];
      for (const k of [...cutErrors.keys()]) if (k.startsWith(`${id}:`)) cutErrors.delete(k);
      if (uploaded) {
        uploaded = null; // 항목이 바뀌면 올린 점수와 맞지 않으므로 다시 올리게 한다
        showInfo('평가 항목이 바뀌어 올린 점수를 지웠어요. 점수 파일을 다시 올려 주세요.');
      }
      undoCuts = null;
      persist();
      renderAll();
    } else if (e.target.id === 'cfgExport') {
      exportSettings();
    } else if (e.target.id === 'cfgImport') {
      $('cfgImportFile').click();
    }
  });
}

function exportSettings() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `분할점수설정${state.subject ? `_${state.subject}` : ''}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importSettings(file) {
  if (!file) return;
  try {
    const next = normalizeState(JSON.parse(await file.text()));
    if (!next) throw new Error('형식 오류');
    state = next;
    cutErrors.clear();
    uploaded = null;
    undoCuts = null;
    persist();
    renderAll();
    showError('');
    showInfo('설정을 가져왔어요. 학생 점수는 다시 올려 주세요.');
  } catch {
    showError('설정 파일을 읽을 수 없어요. “설정 내보내기”로 저장한 .json 파일인지 확인해 주세요.');
  }
}

// ── 2. 분할점수 입력 ──────────────────────────────────────────────
function renderCuts() {
  const d = derive();
  const root = $('cardCuts');
  if (!d.settingsOk) {
    root.innerHTML = `<h2 class="card-title" id="stepCuts">2. 분할점수 입력</h2>
      <p class="empty-state">1단계의 설정 문제를 먼저 해결해 주세요.</p>`;
    return;
  }
  const head = state.items
    .map((it) => `<th scope="col">${esc(it.name)}<span class="th-sub">${it.type === 'paper' ? '지필' : '수행'} · ${trimNum(it.ratio)}% · ${trimNum(it.max)}점</span></th>`)
    .join('');
  const body = d.keys
    .map((b) => {
      const cells = state.items
        .map((it) => {
          const v = state.cuts[it.id]?.[b];
          const isPaper = it.type === 'paper';
          const key = `${it.id}:${b}`;
          return `<td><input class="cell-input cell-num ${isPaper ? '' : 'cell-perf'}" type="number" inputmode="decimal"
            data-item="${esc(it.id)}" data-b="${b}" min="0" max="${esc(it.max)}" step="${isPaper ? '0.01' : '1'}"
            value="${v === null || v === undefined ? '' : esc(v)}" aria-label="${esc(it.name)} ${BOUNDARY_LABEL[b]} 분할점수"
            ${cutErrors.has(key) ? 'aria-invalid="true"' : ''}></td>`;
        })
        .join('');
      const f = d.finals[b];
      return `<tr><th scope="row">${BOUNDARY_LABEL[b]}</th>${cells}<td class="cell-final" id="fc-${b}">${f === null ? '—' : fmt(f)}</td></tr>`;
    })
    .join('');
  root.innerHTML = `
    <h2 class="card-title" id="stepCuts">2. 분할점수 입력과 최종 분할점수</h2>
    <div class="table-scroll">
      <table class="grid compact cuts-table">
        <thead><tr><th scope="col">성취수준 경계</th>${head}<th scope="col" class="th-final">최종 분할점수<span class="th-sub">자동 계산</span></th></tr></thead>
        <tbody>${body}</tbody>
      </table>
    </div>
    <p class="field-msg" id="cutsMsg" role="status">${cutMsgText()}</p>
    <p class="soft card-note">
      <b>지필</b>은 나이스에 입력한 분할점수를 그대로 입력하세요(소수 둘째 자리까지). 시험 전에 확정되므로 추천 과정에서도 바뀌지 않아요.
      <b>수행</b>은 처음에 기본값 90·80·70·60·50으로 두고, 학생 점수를 올리고 분석한 뒤 추천값으로 바꾸세요(정수만 가능).
      최종 분할점수 = Σ 분할점수 × (반영비율 ÷ 배점).
    </p>`;
}

function cutMsgText() {
  return cutErrors.size ? `⚠️ ${[...new Set(cutErrors.values())].join(' / ')}` : '';
}

function updateFinals() {
  const d = derive();
  for (const b of d.keys) {
    const cell = $(`fc-${b}`);
    if (cell) cell.textContent = d.finals[b] === null ? '—' : fmt(d.finals[b]);
  }
  const m = $('cutsMsg');
  if (m) m.textContent = cutMsgText();
}

function bindCuts() {
  $('cardCuts').addEventListener('input', (e) => {
    const t = e.target;
    if (!t.matches('input[data-item]')) return;
    const it = state.items.find((x) => x.id === t.dataset.item);
    const b = t.dataset.b;
    const key = `${it.id}:${b}`;
    const raw = t.value.trim();
    let v = null;
    let err = '';
    if (raw !== '') {
      const n = Number(raw);
      if (!Number.isFinite(n)) err = '숫자만 입력할 수 있어요';
      else if (n < 0 || n > Number(it.max)) err = `분할점수는 0~${trimNum(it.max)} 사이여야 해요`;
      else if (it.type === 'perf' && !Number.isInteger(n)) err = '수행 분할점수는 정수만 가능해요';
      else if (it.type === 'paper' && Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) err = '지필 분할점수는 소수 둘째 자리까지만 가능해요';
      else v = n;
    }
    if (err) cutErrors.set(key, err);
    else cutErrors.delete(key);
    t.setAttribute('aria-invalid', err ? 'true' : 'false');
    state.cuts[it.id][b] = v;
    undoCuts = null;
    persist();
    updateFinals();
    renderAll(['cuts']);
  });
}

// ── 3. 점수 올리기 ────────────────────────────────────────────────
function renderUpload() {
  const d = derive();
  const root = $('cardUpload');
  const disabled = !d.settingsOk;
  const names = state.items.map((it) => it.name).join(' · ');
  const classChips = uploaded
    ? uploaded.classes.map((c) => `<span class="chip chip-plain">${esc(c.name)} ${c.students.length}명</span>`).join('')
    : '';
  const total = uploaded ? uploaded.classes.reduce((s, c) => s + c.students.length, 0) : 0;
  root.innerHTML = `
    <div class="card-head">
      <h2 class="card-title" id="stepUpload">3. 학생 점수 올리기</h2>
      <button type="button" class="btn btn-quiet btn-small" id="tplBtn" ${disabled ? 'disabled' : ''}>양식 내려받기</button>
    </div>
    <label class="dropzone ${disabled ? 'is-disabled' : ''}" id="dropzone">
      <input type="file" id="fileInput" class="sr-only" accept=".xlsx,.xls,.xlsm,.csv" ${disabled ? 'disabled' : ''}>
      <span class="dropzone-main">${uploaded ? '다른 점수 파일로 바꾸려면 끌어다 놓거나 클릭하세요' : '점수 엑셀(또는 CSV) 파일을 끌어다 놓거나 클릭해서 선택하세요'}</span>
      <span class="dropzone-hint">머리글: 반 · 번호 · ${esc(names)} (미응시는 빈칸 → 0점). 반은 몇 개든, 한 시트에 이어 써도 되고 시트를 반마다 나눠도 돼요.</span>
      ${uploaded ? `<span class="dropzone-file">${esc(uploaded.fileName)}</span>` : ''}
    </label>
    <div id="uploadMsg">${uploadMsgHtml()}</div>
    ${uploaded ? `<div class="upload-summary"><span class="count">${uploaded.classes.length}개 반 · ${total}명</span><div class="chips">${classChips}</div>
      <button type="button" class="btn btn-primary" id="analyzeBtn" ${d.cutsOk ? '' : 'disabled'}>분석하기 →</button>
      <button type="button" class="btn btn-flat btn-small" id="clearScores">점수 지우기</button></div>
    ${uploaded && !d.cutsOk ? '<p class="soft card-note">2단계의 분할점수를 모두 입력하면 분석할 수 있어요.</p>' : ''}` : ''}`;
}

function uploadMsgHtml() {
  let html = '';
  if (uploadMsg.errors.length)
    html += `<div class="banner banner-error"><ul class="plain-list">${uploadMsg.errors.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div>`;
  if (uploadMsg.warnings.length)
    html += `<div class="banner banner-info"><ul class="plain-list">${uploadMsg.warnings.map((m) => `<li>${esc(m)}</li>`).join('')}</ul></div>`;
  return html;
}

async function handleFile(file) {
  if (!file) return;
  try {
    const res = await readScoreFile(file, state.items);
    uploadMsg = { errors: res.errors, warnings: res.warnings };
    uploaded = res.errors.length === 0 && res.classes.length ? { fileName: file.name, classes: res.classes } : null;
    analyzed = false; // 새 파일은 다시 '분석하기'를 눌러야 결과가 보인다
    undoCuts = null;
    showError('');
  } catch (err) {
    uploaded = null;
    uploadMsg = { errors: [`파일을 읽지 못했어요: ${err.message || err}`], warnings: [] };
  }
  renderAll();
}

function bindUpload() {
  const root = $('cardUpload');
  root.addEventListener('change', (e) => {
    if (e.target.id === 'fileInput') {
      handleFile(e.target.files?.[0]);
      e.target.value = '';
    }
  });
  root.addEventListener('click', (e) => {
    if (e.target.id === 'tplBtn') {
      try {
        downloadTemplate(state.items, state.subject);
      } catch (err) {
        showError(err.message);
      }
    } else if (e.target.id === 'analyzeBtn') {
      goStep(4);
    } else if (e.target.id === 'clearScores') {
      uploaded = null;
        uploadMsg = { errors: [], warnings: [] };
      undoCuts = null;
      renderAll();
    }
  });
  root.addEventListener('dragover', (e) => {
    const dz = e.target.closest('#dropzone');
    if (dz && !dz.classList.contains('is-disabled')) {
      e.preventDefault();
      dz.classList.add('is-over');
    }
  });
  root.addEventListener('dragleave', (e) => e.target.closest('#dropzone')?.classList.remove('is-over'));
  root.addEventListener('drop', (e) => {
    const dz = e.target.closest('#dropzone');
    if (!dz) return;
    e.preventDefault();
    dz.classList.remove('is-over');
    if (!dz.classList.contains('is-disabled')) handleFile(e.dataTransfer?.files?.[0]);
  });
}

// ── 4. 성취도 분석 ────────────────────────────────────────────────
function analysisModel() {
  const d = derive();
  if (!uploaded || !d.cutsOk) return null;
  const evaluated = evaluateClasses(uploaded.classes, state.items, d.finals, state.grade);
  const dist = distribution(evaluated, state.grade);
  const totals = allTotals(uploaded.classes, state.items);
  const diag = diagnose({
    items: state.items, cuts: state.cuts, grade: state.grade, totals,
    aMaxPct: state.aMaxPct, iAllowed: state.iAllowed,
  });
  return { d, evaluated, dist, totals, diag };
}

function renderAnalysis(model) {
  const root = $('cardAnalysis');
  root.hidden = !model;
  if (!model) return;
  const { dist, diag } = model;
  const lv = levelsFor(state.grade);
  const head = dist.perClass.map((c) => `<th scope="col">${esc(c.name)}<br>인원</th><th scope="col">${esc(c.name)}<br>비율</th>`).join('');
  const rows = lv
    .map((l) => {
      const cells = dist.perClass
        .map((c) => `<td>${c.counts[l]}</td><td>${c.total ? pct(c.counts[l] / c.total) : ''}</td>`)
        .join('');
      const hot = (l === 'A' && diag.aOk === false) || (l === 'I' && diag.iOk === false);
      return `<tr class="${hot ? 'row-hot' : ''}"><th scope="row">${l}</th>${cells}<td>${dist.overall.counts[l]}</td><td>${dist.overall.total ? pct(dist.overall.counts[l] / dist.overall.total) : ''}</td></tr>`;
    })
    .join('');
  const sumCells = dist.perClass.map((c) => `<td>${c.total}</td><td></td>`).join('');
  const aLine = `<tr>
      <td class="cell-text">A 등급 비율이 ${trimNum(state.aMaxPct)}% 이하인가?</td>
      <td>${pct(diag.aRatio)} (${diag.aCount}/${diag.n}명, 허용 ${diag.allowed}명)</td>
      <td class="${diag.aOk ? 'ok' : 'bad'}">${diag.aOk ? '✅ 정상' : '⚠️ 초과 — 아래 추천 확인'}</td></tr>`;
  const iLine = state.grade === 1
    ? `<tr><td class="cell-text">I(미도달) 인원이 ${state.iAllowed}명 이하인가?</td><td>${diag.iCount}명</td>
        <td class="${diag.iOk ? 'ok' : 'bad'}">${diag.iOk ? '✅ 정상' : '⚠️ 미도달 발생 — 아래 추천 확인'}</td></tr>`
    : `<tr><td class="cell-text">I(미도달) 인원 확인 (1학년만 적용)</td><td>해당없음</td><td class="soft">2~3학년 해당없음</td></tr>`;
  const allOk = diag.aOk && (state.grade !== 1 || diag.iOk);
  root.innerHTML = `
    <h2 class="card-title" id="stepAnalysis">성취도 분석 (진단)</h2>
    <div class="table-scroll">
      <table class="grid compact dist-table">
        <thead><tr><th scope="col">성취도</th>${head}<th scope="col">전체<br>인원</th><th scope="col">전체<br>비율</th></tr></thead>
        <tbody>${rows}<tr class="row-sum"><th scope="row">합계(응시)</th>${sumCells}<td>${dist.overall.total}</td><td></td></tr></tbody>
      </table>
    </div>
    <h3 class="sub-title">현재 수행 분할점수 기준 조건 진단</h3>
    <div class="table-scroll">
      <table class="grid compact diag ${applyFresh ? 'flash' : ''}">
        <thead><tr><th scope="col">진단 항목</th><th scope="col">결과</th><th scope="col">조치</th></tr></thead>
        <tbody>${aLine}${iLine}</tbody>
      </table>
    </div>
    <p class="banner ${allOk ? 'banner-info' : 'banner-error'} diag-note">${allOk
      ? '✅ 진단이 모두 정상이에요. 현재 수행 분할점수를 그대로 사용해도 됩니다. 추천 카드는 참고용으로만 보세요.'
      : '⚠️ 위 진단에서 경고가 있어요. 아래 추천에서 조건을 만족하는 수행 분할점수를 확인하세요.'}</p>`;
}

// ── 4-2. 학생별 점수 탭 ───────────────────────────────────────────
function renderAnalysisTabs(model) {
  const bar = $('analysisTabs');
  bar.hidden = !model;
  const tabs = [['dist', '분포·진단·추천'], ['students', '학생별 점수·성취도']];
  bar.innerHTML = tabs
    .map(([k, t]) => `<button type="button" role="tab" class="subtab ${analysisTab === k ? 'is-active' : ''}" data-atab="${k}" aria-selected="${analysisTab === k}">${t}</button>`)
    .join('');
  const students = analysisTab === 'students';
  if (model) {
    $('cardAnalysis').hidden = students;
    $('cardRecommend').hidden = students || $('cardRecommend').hidden;
  }
}

const editKey = (ci, si, id) => `${ci}:${si}:${id}`;

function studentRowHtml(cls, ci, st, si) {
  const edits = uploaded?.edits || {};
  const cells = state.items.map((it) => {
    const v = st.scores[it.id];
    const k = editKey(ci, si, it.id);
    if (it.type !== 'perf') return `<td>${fmt(v)}</td>`;
    const changed = k in edits;
    return `<td class="${changed ? 'cell-edited' : ''}"><input type="number" class="score-input" inputmode="decimal" step="any" min="0" max="${it.max}"
        value="${v === undefined || v === null ? '' : fmt(v)}" data-ci="${ci}" data-si="${si}" data-item="${esc(it.id)}"
        aria-label="${esc(cls.name)} ${esc(st.no)}번 ${esc(it.name)}" ${changed ? `title="원래 점수: ${esc(fmt(edits[k]))}"` : ''}></td>`;
  }).join('');
  return `<tr class="${st.level === null ? 'row-hot' : ''}" data-ci="${ci}" data-si="${si}">
        <td>${esc(cls.name)}</td><th scope="row">${esc(st.no)}</th>${cells}
        <td class="cell-total">${st.total === null ? '' : fmt(Math.round(st.total * 100) / 100)}</td>
        <td class="cell-level"><span class="lvl lvl-${st.level ?? 'none'}">${st.level ?? '-'}</span></td></tr>`;
}

function editedSummaryHtml() {
  const n = Object.keys(uploaded?.edits || {}).length;
  return n
    ? `<span class="edit-note">✏️ 수정한 점수 ${n}개</span> <button type="button" class="btn btn-quiet btn-small" data-sreset="1">모두 원래대로</button>`
    : '';
}

function renderStudents(model) {
  const root = $('cardStudents');
  root.hidden = !model || analysisTab !== 'students';
  if (!model) return;
  const { evaluated } = model;
  if (studentClass !== 'all' && !evaluated[Number(studentClass)]) studentClass = 'all';
  const filter = [['all', '전체']].concat(evaluated.map((c, i) => [String(i), c.name]))
    .map(([k, t]) => `<button type="button" class="chip chip-filter ${String(studentClass) === k ? 'is-active' : ''}" data-sclass="${k}">${esc(t)}</button>`)
    .join('');
  const head = state.items.map((it) => `<th scope="col">${esc(it.name)}<span class="th-sub">/${trimNum(it.max)}${it.type === 'perf' ? ' · 수정 가능' : ''}</span></th>`).join('');
  let count = 0;
  const rows = evaluated
    .flatMap((cls, ci) => (studentClass === 'all' || String(ci) === String(studentClass)
      ? cls.students.map((st, si) => { count += 1; return studentRowHtml(cls, ci, st, si); })
      : []))
    .join('');
  root.innerHTML = `
    <h2 class="card-title" id="stepStudents">학생별 점수와 성취도</h2>
    <div class="chips students-filter" role="group" aria-label="반 선택">${filter}</div>
    <p class="soft card-note">총 ${count}명 · <b>수행평가 점수 칸은 직접 고칠 수 있어요.</b> 고치면 최종점수·성취도·분포·추천이 바로 다시 계산됩니다. 고친 점수는 이 화면(브라우저)에만 반영되고 원본 파일은 바뀌지 않으며, 결과 엑셀에는 고친 점수가 들어갑니다.</p>
    <p class="edit-bar" id="editBar">${editedSummaryHtml()}</p>
    <div class="table-scroll students-scroll">
      <table class="grid compact dist-table students-table">
        <thead><tr><th scope="col">반</th><th scope="col">번호</th>${head}<th scope="col">최종점수</th><th scope="col">성취도</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

/** 수행 점수 한 칸을 고쳤을 때: 입력 중인 칸은 그대로 두고 나머지 화면만 다시 계산 */
function onScoreEdit(input) {
  const ci = Number(input.dataset.ci);
  const si = Number(input.dataset.si);
  const id = input.dataset.item;
  const item = state.items.find((it) => it.id === id);
  const stu = uploaded?.classes[ci]?.students[si];
  if (!item || !stu) return;
  const raw = input.value.trim();
  const v = raw === '' ? null : Number(raw);
  const bad = v !== null && (!Number.isFinite(v) || v < 0 || v > item.max);
  input.classList.toggle('is-invalid', bad);
  if (bad) {
    input.title = `0 ~ ${trimNum(item.max)} 사이로 입력해 주세요`;
    return;
  }
  const k = editKey(ci, si, id);
  uploaded.edits ||= {};
  if (!(k in uploaded.edits)) uploaded.edits[k] = stu.scores[id] ?? null;
  if (v === null) delete stu.scores[id];
  else stu.scores[id] = v;
  if ((uploaded.edits[k] ?? null) === v) delete uploaded.edits[k]; // 원래 값으로 되돌리면 수정 표시도 지운다
  input.parentElement.classList.toggle('cell-edited', k in uploaded.edits);
  renderAll(['students']);
  const tr = input.closest('tr');
  const st = analysisModel()?.evaluated[ci]?.students[si];
  if (tr && st) {
    tr.querySelector('.cell-total').textContent = st.total === null ? '' : fmt(Math.round(st.total * 100) / 100);
    tr.querySelector('.cell-level').innerHTML = `<span class="lvl lvl-${st.level ?? 'none'}">${st.level ?? '-'}</span>`;
    tr.classList.toggle('row-hot', st.level === null);
  }
  $('editBar').innerHTML = editedSummaryHtml();
}

function bindAnalysisTabs() {
  $('analysisTabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-atab]');
    if (!b) return;
    analysisTab = b.dataset.atab;
    renderAll();
  });
  $('cardStudents').addEventListener('click', (e) => {
    if (e.target.closest('[data-sreset]') && uploaded?.edits) {
      for (const [k, orig] of Object.entries(uploaded.edits)) {
        const [ci, si, id] = k.split(':');
        const stu = uploaded.classes[Number(ci)]?.students[Number(si)];
        if (!stu) continue;
        if (orig === null) delete stu.scores[id];
        else stu.scores[id] = orig;
      }
      uploaded.edits = {};
      renderAll();
      return;
    }
    const b = e.target.closest('[data-sclass]');
    if (!b) return;
    studentClass = b.dataset.sclass;
    renderAll();
  });
  $('cardStudents').addEventListener('input', (e) => {
    if (e.target.classList?.contains('score-input')) onScoreEdit(e.target);
  });
}

// ── 5. 수행 분할점수 추천 ─────────────────────────────────────────
let lastRec = null;

function renderRecommend(model) {
  const root = $('cardRecommend');
  root.hidden = !model;
  lastRec = null;
  if (!model) return;
  const rec = recommend({
    items: state.items, cuts: state.cuts, grade: state.grade, totals: model.totals,
    aMaxPct: state.aMaxPct, iAllowed: state.iAllowed,
  });
  lastRec = rec;
  if (!rec.ok) {
    root.innerHTML = `<h2 class="card-title" id="stepRecommend">수행 분할점수 추천 (처방)</h2><p class="empty-state">${esc(rec.reason)}</p>`;
    return;
  }
  const perf = state.items.filter((it) => rec.perfIds.includes(it.id));
  const head1 = perf.map((it) => `<th scope="colgroup" colspan="3">${esc(it.name)}</th>`).join('');
  const head2 = perf.map(() => '<th scope="col">현재</th><th scope="col">추천</th><th scope="col">급간</th>').join('');
  const rows = rec.rows
    .map((r) => {
      const cells = perf
        .map((it) => {
          const cur = state.cuts[it.id][r.boundary];
          const nw = r.perf[it.id];
          const gap = r.gaps[it.id];
          const wide = gap !== null && (gap / Number(it.max)) * 100 > 15 + 1e-9;
          return `<td class="soft">${esc(cur)}</td><td class="rec-val ${cur === nw ? '' : 'rec-changed'} ${nw > Number(it.max) ? 'rec-over' : ''}">${nw}</td><td class="${wide ? 'gap-bad' : 'soft'}">${gap === null ? '' : gap}</td>`;
        })
        .join('');
      return `<tr><th scope="row">${BOUNDARY_LABEL[r.boundary]}</th>${cells}<td>${fmt(r.final)}</td></tr>`;
    })
    .join('');
  const c = rec.checks;
  const chk = (ok, text) => `<li class="${ok ? 'ok' : 'bad'}">${ok ? '✅' : '⚠️'} ${text}</li>`;
  const checks = [
    chk(c.aOk && c.feasible, `검증 ① A 비율(${c.feasible ? '추천값 적용 시' : '추천값을 그대로 쓴다면 · 실현 불가'}): ${pct(c.aRatio)} (${c.aCount}/${rec.n}명, 상한 ${trimNum(state.aMaxPct)}%)`),
    state.grade === 1
      ? chk(c.iOk && c.feasible, `검증 ② I(미도달) 인원(${c.feasible ? '추천값 적용 시' : '추천값을 그대로 쓴다면 · 실현 불가'}): ${c.iCount}명 (허용 ${state.iAllowed}명)`)
      : '<li class="soft">검증 ② I(미도달) 인원: 해당없음 (2~3학년)</li>',
    chk(c.feasible, c.feasible
      ? '검증 ③ 추천 분할점수 실현 가능성: 가능'
      : `검증 ③ 추천 분할점수 실현 가능성: 불가능 — ${c.outOfRange.slice(0, 3).map((o) => `${o.item} ${BOUNDARY_LABEL[o.boundary]}=${o.value}`).join(', ')} 가 0~배점 범위를 벗어나요. 수행 분할점수만으로는 조건을 만족할 수 없어요.`),
    chk(c.gapOk, `급간 최대 ${trimNum(c.maxGapPct)}점 (기준 15점 이내)${c.gapOk ? '' : ' — 빨간 칸은 폭이 넓어요'}`),
    rec.belowZero.length
      ? chk(false, `일부 경계가 0 미만이라 0으로 맞췄어요(${[...new Set(rec.belowZero.map((o) => `${o.item} ${BOUNDARY_LABEL[o.boundary]}`))].slice(0, 4).join(', ')}). 급간이 15점보다 좁아져요.`)
      : '',
  ].join('');
  const cap = rec.capped;
  const capNote = cap
    ? `<p class="banner banner-error">배점을 넘는 추천값(${c.outOfRange.slice(0, 3).map((o) => `${o.item} ${BOUNDARY_LABEL[o.boundary]}=${o.value}`).join(', ')})이라 그대로 적용할 수 없어요.
배점 한도로 적용하면 A 비율 ${pct(cap.diag.aRatio)} (${cap.diag.aCount}/${rec.n}명) — 상한 ${trimNum(state.aMaxPct)}% ${cap.diag.aOk ? '이내' : '초과'}${state.grade === 1 ? `, I(미도달) ${cap.diag.iCount}명 (허용 ${state.iAllowed}명)` : ''}</p>`
    : '';
  const alreadyOk = model.diag.aOk && (state.grade !== 1 || model.diag.iOk);
  const same = rec.rows.every((r) => perf.every((it) => state.cuts[it.id][r.boundary] === r.perf[it.id]));
  root.innerHTML = `
    <h2 class="card-title" id="stepRecommend">수행 분할점수 추천 (처방)</h2>
    ${alreadyOk && !same ? '<p class="banner banner-info">현재 수행 분할점수가 이미 조건을 만족해요. 꼭 바꿀 필요는 없습니다. 아래 추천값은 조건을 만족하는 범위에서 가장 낮은 정수 수행 분할점수예요.</p>' : ''}
    ${same ? '<p class="soft same-note">✅ 현재 수행 분할점수가 추천값과 같아요.</p>' : ''}
    <div class="table-scroll">
      <table class="grid compact rec-table">
        <thead><tr><th scope="col" rowspan="2">성취수준 경계</th>${head1}<th scope="col" rowspan="2">추천 적용 시<br>최종 분할점수</th></tr><tr>${head2}</tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <ul class="checks">${checks}</ul>
    ${capNote}
    <div class="toolbar toolbar-top">
      <button type="button" class="btn btn-primary" id="applyRec" ${c.feasible ? '' : 'disabled'}>추천값 적용</button>
      ${cap ? '<button type="button" class="btn btn-quiet" id="applyCapped">배점 한도로 적용</button>' : ''}
      <button type="button" class="btn btn-flat" id="undoRec" ${undoCuts ? '' : 'hidden'}>적용 전 값으로 되돌리기</button>
      <span class="soft toolbar-tip">적용하면 2단계의 수행 분할점수가 추천값으로 바뀌어요. 나이스에도 같은 값을 입력하세요.</span>
    </div>
    ${applyResultHtml()}`;
}

/** 추천값을 적용한 직후, 버튼 바로 아래에 보여주는 적용 전 → 후 요약 */
function applyResultHtml() {
  if (!undoCuts || !lastApply) return '';
  const { before, after, changes, feasible } = lastApply;
  const g1 = state.grade === 1;
  const mark = (ok) => (ok ? '✅' : '⚠️');
  const okAll = after.aOk && (!g1 || after.iOk) && feasible;
  const line = (label, b, a, bOk, aOk) => `<li><span class="ar-label">${label}</span>
      <span class="${bOk ? 'ok' : 'bad'}">${b} ${mark(bOk)}</span><span class="ar-arrow" aria-label="에서">→</span>
      <span class="${aOk ? 'ok' : 'bad'}">${a} ${mark(aOk)}</span></li>`;
  const rows = [
    line('A 비율', `${pct(before.aRatio)} (${before.aCount}/${before.n}명)`, `${pct(after.aRatio)} (${after.aCount}/${after.n}명)`, before.aOk, after.aOk),
    g1 ? line('I(미도달)', `${before.iCount}명`, `${after.iCount}명`, before.iOk, after.iOk) : '',
    ...changes.map((c) => `<li><span class="ar-label">${esc(c.name)}</span><span class="soft">${esc(c.from)}</span><span class="ar-arrow" aria-label="에서">→</span><b>${esc(c.to)}</b></li>`),
  ].join('');
  const msg = okAll
    ? '✅ 진단이 모두 정상이에요. 나이스에도 같은 값을 입력하세요.'
    : `⚠️ 적용했지만 아직 조건을 만족하지 못해요.${feasible ? '' : ' 수행 분할점수만으로는 조건을 만족할 수 없는 경우예요(위 검증 ③ 참고).'}`;
  return `<div class="apply-result ${okAll ? 'is-ok' : 'is-bad'} ${applyFresh ? 'is-new' : ''}" id="applyResult" role="status">
    <p class="ar-title">추천값을 적용했어요</p>
    <ul class="ar-list">${rows}</ul>
    <p class="ar-msg ${okAll ? 'ok' : 'bad'}">${msg}</p>
  </div>`;
}

function bindRecommend() {
  $('cardRecommend').addEventListener('click', (e) => {
    const targetId = e.target.id;
    if ((targetId === 'applyRec' || targetId === 'applyCapped') && lastRec?.ok) {
      const rec = lastRec;
      const capped = targetId === 'applyCapped';
      if (capped ? !rec.capped : !rec.checks.feasible) return; // 배점을 넘는 추천값은 그대로 적용하지 않는다
      const newCuts = capped ? rec.capped.newCuts : rec.newCuts;
      const beforeDiag = analysisModel()?.diag;
      const keys = boundariesFor(state.grade);
      const changes = rec.perfIds.map((id) => {
        const it = state.items.find((x) => x.id === id);
        const labels = keys.map((k) => BOUNDARY_LABEL[k]).join('·');
        return {
          name: `${it.name} (${labels})`,
          from: keys.map((k) => state.cuts[id][k]).join(' · '),
          to: keys.map((k) => newCuts[id][k]).join(' · '),
        };
      });
      undoCuts = JSON.parse(JSON.stringify(state.cuts));
      for (const id of rec.perfIds) state.cuts[id] = { ...state.cuts[id], ...newCuts[id] };
      persist();
      lastApply = { before: beforeDiag, after: analysisModel()?.diag, changes, feasible: rec.checks.feasible };
      applyFresh = true; // 이번 렌더에서만 짧게 강조
      renderAll();
      applyFresh = false;
      $('applyResult')?.scrollIntoView?.({ block: 'nearest' });
    } else if (e.target.id === 'undoRec' && undoCuts) {
      state.cuts = undoCuts;
      undoCuts = null;
      lastApply = null;
      persist();
      renderAll();
      notify('적용 전 값으로 되돌렸어요.');
    }
  });
}

// ── 6. 내보내기 ───────────────────────────────────────────────────
function bindExport() {
  $('exportBtn').addEventListener('click', () => {
    try {
      const model = analysisModel();
      downloadResults({
        state,
        evaluated: model?.evaluated,
        dist: model?.dist,
        rec: lastRec,
      });
    } catch (err) {
      showError(err.message || String(err));
    }
  });
}

// ── 단계 메뉴 ─────────────────────────────────────────────────────
const STEP_TITLES = ['평가 설정', '분할점수 입력', '점수 올리기', '분석·추천', '결과 저장'];

/** 잠긴 단계면 { reason, short }, 열려 있으면 null */
function stepLock(n) {
  const d = derive();
  if (n === 3 && !d.settingsOk)
    return { reason: '1단계의 설정 문제를 먼저 해결해 주세요.', short: '설정을 먼저 완료' };
  if (n === 4) {
    if (!uploaded) return { reason: '3단계에서 점수 파일을 먼저 올려 주세요.', short: '점수를 먼저 올리기' };
    if (!d.cutsOk) return { reason: '2단계의 분할점수를 모두 입력해 주세요.', short: '분할점수를 입력' };
  }
  if (n === 5 && !d.cutsOk)
    return { reason: '2단계의 분할점수를 모두 입력해 주세요.', short: '분할점수를 입력' };
  return null;
}

function stepStatus(n, model, d) {
  if (n === 1) {
    return d.settingsOk
      ? { text: `✅ 설정 완료${isDefaultSettings() ? ' (기본값)' : ''}`, cls: 'is-done' }
      : { text: `⚠️ ${d.problems[0]}`, cls: 'is-warn' };
  }
  if (n === 2) {
    if (!d.settingsOk) return { text: '1단계를 먼저', cls: '' };
    return d.cutsOk ? { text: '✅ 최종 분할점수 완성', cls: 'is-done' } : { text: '입력 중', cls: '' };
  }
  if (n === 3) {
    if (!uploaded) return { text: '점수 파일 대기', cls: '' };
    const total = uploaded.classes.reduce((s, c) => s + c.students.length, 0);
    return { text: `${uploaded.classes.length}개 반 · ${total}명`, cls: 'is-done' };
  }
  if (n === 4) {
    if (!model || !analyzed) return { text: '분석 대기', cls: '' };
    const { diag } = model;
    const ok = diag.aOk && (state.grade !== 1 || diag.iOk);
    const i = state.grade === 1 ? ` · I ${diag.iCount}명` : '';
    return { text: `${ok ? '✅' : '⚠️'} A ${pct(diag.aRatio)}${i}`, cls: ok ? 'is-done' : 'is-warn' };
  }
  return { text: '엑셀로 저장', cls: '' };
}

function renderNav(model) {
  const d = derive();
  const items = STEP_TITLES.map((title, idx) => {
    const n = idx + 1;
    const lock = stepLock(n);
    const st = stepStatus(n, model, d);
    const cls = ['step-item', n === currentStep ? 'is-active' : '', lock ? 'is-locked' : st.cls].filter(Boolean).join(' ');
    return `<li><button type="button" class="${cls}" data-step="${n}"
        ${n === currentStep ? 'aria-current="step"' : ''} ${lock ? `aria-disabled="true" title="${esc(lock.reason)}"` : ''}>
        <span class="step-num">${n}</span>
        <span class="step-text"><b>${title}</b><small>${esc(lock ? `🔒 ${lock.short}` : st.text)}</small></span>
      </button></li>`;
  });
  $('stepNav').innerHTML = `<ol class="step-list">${items.join('')}</ol>`;
}

function renderActions() {
  const hasPrev = currentStep > 1;
  // 3단계는 업로드 카드의 '분석하기' 버튼이 다음 단계로 안내한다
  const hasNext = currentStep < 5 && currentStep !== 3;
  const lock = hasNext ? stepLock(currentStep + 1) : null;
  $('stepActions').innerHTML = `
    ${hasPrev ? '<button type="button" class="btn btn-quiet btn-large step-btn" data-go="prev">← 이전</button>' : '<span></span>'}
    ${hasNext ? `<button type="button" class="btn btn-primary btn-large step-btn" data-go="next" ${lock ? `aria-disabled="true" title="${esc(lock.reason)}"` : ''}>다음 →</button>` : ''}`;
}

function syncHash() {
  const h = `#step-${currentStep}`;
  if (window.location.hash !== h) window.history.replaceState(null, '', h);
}

function showStep() {
  for (const el of document.querySelectorAll('.step')) el.hidden = Number(el.dataset.step) !== currentStep;
}

function goStep(n) {
  const lock = stepLock(n);
  if (lock) {
    showInfo(lock.reason);
    return false;
  }
  showInfo('');
  if (n === 4) analyzed = true; // 4단계에 들어가는 순간부터 분석 결과를 보여준다
  currentStep = n;
  renderAll();
  window.scrollTo?.({ top: 0 }); // 머리글까지 보이는 페이지 맨 위로
  return true;
}

function initialStep() {
  const m = /^#step-([1-5])$/.exec(window.location.hash || '');
  if (m && !stepLock(Number(m[1]))) return Number(m[1]);
  return derive().cutsOk ? 3 : 1;
}

// ── 전체 렌더링 ───────────────────────────────────────────────────
// skip: 지금 입력 중이라 다시 그리면 안 되는 카드
function renderAll(skip = []) {
  renderSummary();
  if (!skip.includes('settings')) renderSettings();
  if (!skip.includes('cuts')) renderCuts();
  renderUpload();
  const model = analysisModel();
  renderAnalysis(model);
  renderRecommend(model);
  renderAnalysisTabs(model);
  if (!skip.includes('students')) renderStudents(model);
  if (!uploaded) analyzed = false;
  // 점수가 사라지는 등으로 지금 단계가 잠기면 열려 있는 가장 가까운 앞 단계로 돌아간다
  while (currentStep > 1 && stepLock(currentStep)) currentStep -= 1;
  updateSettingsStatus(); // '(기본값)' 안내 등 1단계 상태 문구도 항상 최신으로
  renderNav(model);
  showStep();
  renderActions();
  syncHash();
}

// ── 공통 UI ───────────────────────────────────────────────────────
function bindShell() {
  const help = $('helpDialog');
  $('openHelp').addEventListener('click', () => help.showModal());
  $('helpClose').addEventListener('click', () => help.close());
  help.addEventListener('click', (e) => {
    if (e.target === help) help.close();
  });
  $('stepNav').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-step]');
    if (btn) goStep(Number(btn.dataset.step));
  });
  $('stepActions').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-go]');
    if (btn) goStep(currentStep + (btn.dataset.go === 'next' ? 1 : -1));
  });
  window.addEventListener('hashchange', () => {
    const m = /^#step-([1-5])$/.exec(window.location.hash || '');
    if (m && Number(m[1]) !== currentStep && !stepLock(Number(m[1]))) {
      currentStep = Number(m[1]);
      renderAll();
    }
  });
  $('resetAll').addEventListener('click', () => {
    if (!confirm('설정과 올린 점수를 모두 지우고 처음 상태로 되돌릴까요?')) return;
    clearState();
    state = defaultState();
    uploaded = null;
    uploadMsg = { errors: [], warnings: [] };
    undoCuts = null;
    cutErrors.clear();
    showError('');
    renderAll();
    showInfo('처음 상태로 되돌렸어요.');
  });
}

bindShell();
bindSettings();
bindCuts();
bindUpload();
bindRecommend();
bindAnalysisTabs();
bindExport();
currentStep = initialStep();
renderAll();
