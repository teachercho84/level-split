import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { exampleClasses } from './helpers.mjs';

// ── 환경 준비 (main.js는 import 시점에 화면을 그린다) ─────────────
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace(/<script[\s\S]*?<\/script>/g, '');
const dom = new JSDOM(html, { url: 'http://localhost/', pretendToBeVisual: true });
const { window } = dom;
for (const k of ['document', 'window', 'localStorage', 'Blob', 'URL', 'HTMLElement', 'Event']) {
  Object.defineProperty(globalThis, k, { value: window[k], configurable: true, writable: true });
}
globalThis.confirm = () => true;
const scrolls = [];
window.scrollTo = (opts) => scrolls.push(opts); // jsdom에는 구현이 없어서 호출만 기록한다
window.HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
window.HTMLDialogElement.prototype.close = function close() { this.open = false; };

const mod = { exports: {} };
new Function('module', 'exports', readFileSync(new URL('../vendor/xlsx.full.min.js', import.meta.url), 'utf8')).call(
  mod.exports, mod, mod.exports,
);
const XLSX = mod.exports;
globalThis.XLSX = XLSX;
const downloads = [];
XLSX.writeFile = (wb, name) => downloads.push({ wb, name });

await import('../js/main.js');

const $ = (id) => document.getElementById(id);
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
function type(el, value) {
  el.value = String(value);
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
}
const cutInput = (item, b) => document.querySelector(`input[data-item="${item}"][data-b="${b}"]`);
const navItem = (n) => document.querySelector(`#stepNav [data-step="${n}"]`);
const go = (n) => navItem(n).click();
const visibleSteps = () => [...document.querySelectorAll('.step')].filter((s) => !s.hidden).map((s) => Number(s.dataset.step));
const locked = (n) => navItem(n).getAttribute('aria-disabled') === 'true';

const PAPER = {
  i1: { AB: 56.32, BC: 44.41, CD: 35.5, DE: 29.07 },
  i2: { AB: 54.89, BC: 44.89, CD: 35.29, DE: 26.74 },
};
function fillPaperCuts() {
  for (const [id, m] of Object.entries(PAPER)) for (const [b, v] of Object.entries(m)) type(cutInput(id, b), v);
}

function scoreFile() {
  const rows = [['반', '번호', '1차 지필', '2차 지필', '수행1']];
  for (const c of exampleClasses())
    for (const s of c.students) rows.push([Number(c.name[0]), s.no, s.scores.p1, s.scores.p2, s.scores.f1]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), '점수');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  return { name: '점수.xlsx', arrayBuffer: async () => buf };
}
async function upload(file) {
  const input = $('fileInput');
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new window.Event('change', { bubbles: true }));
  await tick();
}

// ── 단계 메뉴 ─────────────────────────────────────────────────────
test('처음에는 1단계만 보이고, 왼쪽 메뉴에 5단계가 나온다', () => {
  assert.deepEqual(visibleSteps(), [1]);
  assert.equal(document.querySelectorAll('#stepNav .step-item').length, 5);
  assert.deepEqual(
    [...document.querySelectorAll('#stepNav .step-text b')].map((e) => e.textContent),
    ['평가 설정', '분할점수 입력', '점수 올리기', '분석·추천', '결과 저장'],
  );
  assert.equal(navItem(1).getAttribute('aria-current'), 'step');
  assert.equal(window.location.hash, '#step-1');
  assert.match(navItem(1).textContent, /설정 완료 \(기본값\)/);
  assert.match($('settingsStatus').textContent, /기본값 그대로/);
});

test('잠금: 점수와 분할점수가 없으면 4·5단계는 잠겨 있고, 누르면 이유를 알려 준다', () => {
  assert.equal(locked(2), false);
  assert.equal(locked(3), false); // 설정이 올바르면 열림
  assert.equal(locked(4), true);
  assert.equal(locked(5), true);
  assert.match(navItem(4).title, /점수 파일/);
  go(4);
  assert.deepEqual(visibleSteps(), [1], '잠긴 단계로는 이동하지 않는다');
  assert.match($('infoBanner').textContent, /점수 파일/);
});

test('초기 화면: 예시와 같은 기본 설정(지필 30·30, 수행 40), 합계 100%', () => {
  assert.equal(document.querySelectorAll('#itemsTable tbody tr').length, 3);
  assert.equal($('sumCell').textContent, '100%');
  assert.match($('summary').textContent, /2학년/);
  assert.equal(cutInput('i3', 'AB').value, '90');
  assert.equal(cutInput('i3', 'DE').value, '60');
  assert.equal(cutInput('i3', 'EI'), null); // 2학년은 E/I 행 없음
});

test('단계를 옮기면 페이지 맨 위로 스크롤한다 (1단계로 돌아갈 때도 머리글까지 보인다)', () => {
  scrolls.length = 0;
  go(2);
  go(1);
  assert.equal(scrolls.length, 2);
  assert.ok(scrolls.every((o) => o.top === 0));
});

test('이전/다음 버튼과 해시가 단계와 함께 움직인다', () => {
  assert.equal(document.querySelector('[data-go="prev"]'), null, '1단계에는 이전 버튼이 없다');
  document.querySelector('[data-go="next"]').click();
  assert.deepEqual(visibleSteps(), [2]);
  assert.equal(window.location.hash, '#step-2');
  assert.ok(document.querySelector('[data-go="prev"]'));
  document.querySelector('[data-go="prev"]').click();
  assert.deepEqual(visibleSteps(), [1]);
  go(2);
});

// ── 2단계: 분할점수 ───────────────────────────────────────────────
test('지필 분할점수를 입력하면 최종 분할점수가 자동 계산된다 (엑셀 69.363 등)', () => {
  assert.equal($('fc-AB').textContent, '—'); // 지필이 비어 있으면 계산 보류
  assert.match(navItem(2).textContent, /입력 중/);
  fillPaperCuts();
  assert.equal($('fc-AB').textContent, '69.363');
  assert.equal($('fc-BC').textContent, '58.79');
  assert.equal($('fc-CD').textContent, '49.237');
  assert.equal($('fc-DE').textContent, '40.743');
  assert.match(navItem(2).textContent, /최종 분할점수 완성/);
});

test('잘못된 분할점수 입력은 오류 표시: 지필 소수 셋째 자리, 수행 소수', () => {
  const p = cutInput('i1', 'AB');
  type(p, 56.321);
  assert.equal(p.getAttribute('aria-invalid'), 'true');
  assert.match($('cutsMsg').textContent, /소수 둘째/);
  assert.equal($('fc-AB').textContent, '—');
  type(cutInput('i1', 'AB'), 56.32);
  assert.equal($('cutsMsg').textContent, '');
  type(cutInput('i3', 'AB'), 90.5);
  assert.match($('cutsMsg').textContent, /정수/);
  type(cutInput('i3', 'AB'), 90);
  assert.equal($('cutsMsg').textContent, '');
  assert.equal($('fc-AB').textContent, '69.363');
});

// ── 3단계: 점수 올리기 → 4단계: 분석 ──────────────────────────────
test('점수를 올려도 4단계로 넘어가지 않지만, 메뉴의 4단계에는 진단이 바로 보인다', async () => {
  go(3);
  assert.deepEqual(visibleSteps(), [3]);
  assert.equal(window.location.hash, '#step-3');
  await upload(scoreFile());
  assert.deepEqual(visibleSteps(), [3], '업로드 직후에는 이동하지 않는다');
  assert.match($('cardUpload').textContent, /2개 반 · 29명/);
  assert.match(navItem(3).textContent, /2개 반 · 29명/);
  assert.equal(locked(4), false);
  assert.match(navItem(4).textContent, /분석 대기/);
  assert.doesNotMatch(navItem(4).textContent, /A \d/, '분석하기 전에는 결과를 보여주지 않는다');
  assert.equal(navItem(4).classList.contains('is-done'), false);
  assert.equal(document.querySelector('[data-go="next"]'), null, '3단계는 분석하기 버튼이 안내한다');
});

test('분석하기 → 4단계: 반별 성취도와 진단 (A 6/29 = 20.7% 정상)', () => {
  assert.equal($('analyzeBtn').textContent.trim(), '분석하기 →');
  $('analyzeBtn').click();
  assert.deepEqual(visibleSteps(), [4]);
  assert.equal(window.location.hash, '#step-4');
  assert.match(navItem(4).textContent, /✅ A 20\.7%/, '분석을 시작하면 메뉴에도 진단이 나온다');
  const text = $('cardAnalysis').textContent;
  assert.match(text, /20\.7%/);
  assert.match(text, /6\/29명/);
  assert.match(text, /✅ 정상/);
  assert.equal($('cardAnalysis').hidden, false);
});

test('추천: 수행 88/73/58/43 (최소 조정), 적용하면 입력칸이 바뀌고 되돌릴 수 있다', () => {
  assert.equal($('cardRecommend').hidden, false);
  const vals = [...document.querySelectorAll('#cardRecommend .rec-val')].map((e) => e.textContent);
  assert.deepEqual(vals, ['88', '73', '58', '43']);
  assert.match($('cardRecommend').textContent, /이미 조건을 만족/);
  $('applyRec').click();
  assert.deepEqual(visibleSteps(), [4], '적용해도 4단계에 머문다');
  // 적용 결과 패널이 버튼 바로 아래(추천 카드 안)에 생긴다
  const panel = $('applyResult');
  assert.ok(panel, '적용 결과 패널');
  assert.ok($('cardRecommend').contains(panel));
  assert.match(panel.textContent, /추천값을 적용했어요/);
  assert.match(panel.textContent, /A 비율\s*20\.7% \(6\/29명\) ✅\s*→\s*20\.7% \(6\/29명\) ✅/);
  assert.match(panel.textContent, /90 · 80 · 70 · 60\s*→\s*88 · 73 · 58 · 43/);
  assert.match(panel.textContent, /진단이 모두 정상/);
  assert.match($('cardRecommend').textContent, /현재 수행 분할점수가 추천값과 같아요/);
  assert.doesNotMatch($('cardRecommend').textContent, /꼭 바꿀 필요는 없습니다/, '적용 후에는 이미 조건을 만족한다는 안내를 숨긴다');
  assert.deepEqual(['AB', 'BC', 'CD', 'DE'].map((b) => cutInput('i3', b).value), ['88', '73', '58', '43']);
  assert.equal(JSON.parse(localStorage.getItem('bunhal-helper-v1')).cuts.i3.AB, 88);
  assert.equal($('undoRec').hidden, false);
  $('undoRec').click();
  assert.equal(cutInput('i3', 'AB').value, '90');
  assert.equal($('applyResult'), null, '되돌리면 적용 결과 패널도 사라진다');
});

test('이전 버튼으로 3단계, 다음 버튼으로 5단계로 간다', () => {
  document.querySelector('[data-go="prev"]').click();
  assert.deepEqual(visibleSteps(), [3]);
  go(4);
  document.querySelector('[data-go="next"]').click();
  assert.deepEqual(visibleSteps(), [5]);
  assert.equal(document.querySelector('[data-go="next"]'), null, '마지막 단계에는 다음 버튼이 없다');
  go(4);
});

test('2단계에서 수행 분할점수를 낮추면 메뉴의 4단계가 ⚠️로 바뀌고, 추천이 해소한다', () => {
  go(2);
  for (const [b, v] of Object.entries({ AB: 80, BC: 70, CD: 60, DE: 50 })) type(cutInput('i3', b), v);
  assert.match(navItem(4).textContent, /⚠️/);
  assert.ok(navItem(4).classList.contains('is-warn'));
  go(4);
  assert.match($('cardAnalysis').textContent, /⚠️ 초과/);
  assert.match($('cardRecommend').textContent, /검증 ① A 비율\(추천값 적용 시\): 20\.7%/);
  $('applyRec').click();
  assert.match($('cardAnalysis').textContent, /✅ 진단이 모두 정상/);
  assert.match(navItem(4).textContent, /✅/);
  assert.doesNotMatch(navItem(4).textContent, /⚠️/);
  // 적용 전 ⚠️ → 적용 후 ✅ 가 패널에 보인다
  const text = $('applyResult').textContent;
  assert.match(text, /A 비율\s*[\d.]+% \(\d+\/29명\) ⚠️\s*→\s*20\.7% \(6\/29명\) ✅/);
  assert.match(text, /80 · 70 · 60 · 50\s*→\s*88 · 73 · 58 · 43/);
  assert.ok($('applyResult').classList.contains('is-ok'));
  assert.equal($('applyResult').classList.contains('is-new'), true, '적용 직후에는 짧게 강조');
  go(3);
  go(4); // 화면이 다시 그려지면 강조는 다시 재생되지 않는다
  assert.ok($('applyResult'), '분할점수를 건드리기 전까지 패널은 유지된다');
  assert.equal($('applyResult').classList.contains('is-new'), false);
  // 분할점수를 다시 고치면 옛 결과 패널은 사라진다
  go(2);
  type(cutInput('i3', 'AB'), 89);
  go(4);
  assert.equal($('applyResult'), null);
});

// ── 5단계: 저장 ───────────────────────────────────────────────────
test('결과 엑셀 저장: 4개 시트', () => {
  go(5);
  assert.deepEqual(visibleSteps(), [5]);
  $('exportBtn').click();
  assert.equal(downloads.length, 1);
  assert.deepEqual(downloads[0].wb.SheetNames, ['분할점수', '학생별 결과', '성취도 분석', '수행 분할점수 추천']);
});

// ── 점수가 사라질 때 ──────────────────────────────────────────────
test('점수 지우기 → 4단계가 잠기고 현재 단계는 그대로(3단계)', () => {
  go(3);
  $('clearScores').click();
  assert.deepEqual(visibleSteps(), [3]);
  assert.equal(locked(4), true);
  assert.match(navItem(3).textContent, /점수 파일 대기/);
});

test('4단계에 있다가 점수가 사라지면 열려 있는 앞 단계로 돌아간다', async () => {
  go(3);
  await upload(scoreFile());
  assert.match(navItem(4).textContent, /분석 대기/, '새 파일을 올리면 다시 분석 대기');
  go(4); // 메뉴에서 직접 눌러도 그때부터 분석된다
  assert.deepEqual(visibleSteps(), [4]);
  assert.match(navItem(4).textContent, /A \d/);
  go(1); // 1단계에서 항목을 추가하면 점수가 지워진다
  document.querySelector('[data-add="perf"]').click();
  assert.equal(document.querySelectorAll('#itemsTable tbody tr').length, 4);
  assert.match($('infoBanner').textContent, /다시 올려/);
  assert.equal(locked(4), true);
  assert.match(navItem(4).textContent, /🔒/);
  go(3);
  assert.match(navItem(3).textContent, /점수 파일 대기/);
});

test('기본값을 바꾸면 "(기본값)" 표시가 사라지고, 다시 되돌리면 돌아온다', () => {
  go(1);
  assert.doesNotMatch(navItem(1).textContent, /기본값/, '수행2를 추가했으므로 기본값이 아니다');
  document.querySelectorAll('#itemsTable [data-del]')[3].click(); // 추가한 수행2 삭제 → 다시 기본 구성
  assert.match(navItem(1).textContent, /설정 완료 \(기본값\)/);
  const subject = $('subjectInp');
  type(subject, '공통수학1');
  assert.doesNotMatch(navItem(1).textContent, /기본값/);
  assert.doesNotMatch($('settingsStatus').textContent, /기본값 그대로/);
  type($('subjectInp'), '');
  assert.match(navItem(1).textContent, /\(기본값\)/);
});

test('주소의 #step-N으로도 단계를 바꿀 수 있다 (잠긴 단계는 무시)', async () => {
  window.location.hash = '#step-2';
  await tick();
  assert.deepEqual(visibleSteps(), [2]);
  window.location.hash = '#step-4';
  await tick();
  assert.deepEqual(visibleSteps(), [2], '점수가 없어서 4단계는 열리지 않는다');
  go(1);
});

// ── 1단계: 설정 ───────────────────────────────────────────────────
test('반영비율 합계가 100이 아니면 경고하고 3~5단계를 잠근다', () => {
  const first = document.querySelector('#itemsTable tbody tr input[data-f="ratio"]');
  type(first, 20);
  assert.equal($('sumCell').textContent, '90%');
  assert.match($('settingsStatus').textContent, /90%/);
  assert.match(navItem(1).textContent, /⚠️/);
  assert.equal(locked(3), true);
  assert.match($('cardCuts').textContent, /1단계의 설정 문제/);
  assert.equal($('fileInput').disabled, true);
  type(document.querySelector('#itemsTable tbody tr input[data-f="ratio"]'), 30);
  assert.equal($('sumCell').textContent, '100%');
  assert.equal(locked(3), false);
  assert.equal($('fileInput').disabled, false);
});

test('1학년 전환: E/I 행과 I 허용 인원 표시', () => {
  assert.equal(document.querySelectorAll('#itemsTable tbody tr').length, 3);
  const sel = $('gradeSel');
  sel.value = '1';
  sel.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.match($('summary').textContent, /1학년/);
  assert.ok(cutInput('i3', 'EI'), '1학년은 E/I 행이 있다');
  assert.equal(cutInput('i3', 'EI').value, '50');
  assert.equal($('iAllowInp').closest('label').hidden, false);
});

test('설정은 localStorage에 저장되고 점수는 저장되지 않는다', () => {
  const saved = localStorage.getItem('bunhal-helper-v1');
  assert.ok(saved);
  assert.ok(!/scores|13\.2/.test(saved));
});

test('전체 초기화: 1단계로 돌아가고 해시도 #step-1', () => {
  go(2);
  $('resetAll').click();
  assert.match($('summary').textContent, /2학년/);
  assert.equal(document.querySelectorAll('#itemsTable tbody tr').length, 3);
  assert.equal(cutInput('i1', 'AB').value, '');
  assert.deepEqual(visibleSteps(), [2], '초기화는 보고 있던 단계를 유지한다');
  go(1);
  assert.equal(window.location.hash, '#step-1');
});

test('1학년: 적용 결과 패널에 I(미도달) 인원이 n명 → 0명으로 나온다', async () => {
  go(1);
  const sel = $('gradeSel');
  sel.value = '1';
  sel.dispatchEvent(new window.Event('change', { bubbles: true }));
  go(2);
  for (const id of ['i1', 'i2'])
    for (const [b, v] of Object.entries({ AB: 70, BC: 62, CD: 56, DE: 50, EI: 45 })) type(cutInput(id, b), v);
  go(3);
  await upload(scoreFile());
  $('analyzeBtn').click();
  assert.deepEqual(visibleSteps(), [4]);
  assert.match($('cardAnalysis').textContent, /⚠️ 미도달 발생/);
  $('applyRec').click();
  const text = $('applyResult').textContent;
  assert.match(text, /I\(미도달\)\s*[1-9]\d*명 ⚠️\s*→\s*0명 ✅/);
  assert.match(navItem(4).textContent, /I 0명/);
});

test('추천값이 배점을 넘으면: 추천값 적용은 막히고, 배점 한도로 적용하면 100이 들어가며 되돌릴 수 있다', async () => {
  go(1);
  const sel = $('gradeSel');
  sel.value = '2';
  sel.dispatchEvent(new window.Event('change', { bubbles: true }));
  go(2);
  fillPaperCuts();
  for (const [b, v] of Object.entries({ AB: 90, BC: 80, CD: 70, DE: 60 })) type(cutInput('i3', b), v);
  go(3);
  // 10명 모두 만점 → A를 상한 이하로 줄이려면 수행 분할점수가 배점(100)을 넘어야 한다
  const rows = [['반', '번호', '1차 지필', '2차 지필', '수행1']];
  for (let no = 1; no <= 10; no += 1) rows.push([1, no, 100, 100, 100]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), '점수');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  await upload({ name: '만점.xlsx', arrayBuffer: async () => buf });
  $('analyzeBtn').click();
  assert.deepEqual(visibleSteps(), [4]);

  const card = $('cardRecommend').textContent;
  assert.ok(document.querySelector('#cardRecommend .rec-over'), '배점을 넘는 추천값 칸이 표시된다');
  assert.match(card, /배점을 넘는 추천값/);
  assert.match(card, /실현 불가/);
  assert.equal($('applyRec').disabled, true, '추천값 그대로 적용은 막는다');
  assert.ok($('applyCapped'), '배점 한도로 적용 버튼');
  $('applyRec').click();
  assert.equal(cutInput('i3', 'AB').value, '90', '막힌 버튼은 아무것도 바꾸지 않는다');

  $('applyCapped').click();
  assert.equal(cutInput('i3', 'AB').value, '100');
  assert.ok(Number(cutInput('i3', 'BC').value) <= 100);
  assert.match($('applyResult').textContent, /아직 조건을 만족하지 못해요/);
  $('undoRec').click();
  assert.equal(cutInput('i3', 'AB').value, '90');
});

test('4단계 "학생별 점수·성취도" 탭: 전체 29명 표와 반별 필터, 분포 탭으로 복귀', async () => {
  go(3);
  await upload(scoreFile());
  $('analyzeBtn').click();
  document.querySelector('[data-atab="students"]').click();
  assert.equal($('cardStudents').hidden, false);
  assert.equal($('cardAnalysis').hidden, true);
  assert.equal($('cardRecommend').hidden, true);
  assert.equal(document.querySelectorAll('.students-table tbody tr').length, 29);
  const levels = [...document.querySelectorAll('.students-table .lvl')].map((e) => e.textContent);
  assert.equal(levels.filter((l) => l === 'A').length, 6, '분포표의 A 6명과 일치');
  document.querySelector('[data-sclass="0"]').click();
  const rows = document.querySelectorAll('.students-table tbody tr');
  assert.ok(rows.length > 0 && rows.length < 29);
  document.querySelector('[data-atab="dist"]').click();
  assert.equal($('cardAnalysis').hidden, false);
  assert.equal($('cardStudents').hidden, true);
});

test('학생별 탭에서 수행 점수를 고치면 최종점수·성취도·분포가 다시 계산되고, 원래대로 되돌릴 수 있다', async () => {
  go(3);
  await upload(scoreFile());
  $('analyzeBtn').click();
  document.querySelector('[data-atab="students"]').click();
  document.querySelector('[data-sclass="all"]').click();
  assert.equal(document.querySelectorAll('.students-table .score-input').length, 29, '수행 칸만 입력 가능');
  const input = document.querySelector('.students-table .score-input');
  const tr = input.closest('tr');
  const beforeTotal = tr.querySelector('.cell-total').textContent;
  const beforeLevel = tr.querySelector('.cell-level').textContent;
  const orig = input.value;
  type(input, 0);
  assert.notEqual(tr.querySelector('.cell-total').textContent, beforeTotal, '최종점수가 바뀐다');
  assert.ok(input.parentElement.classList.contains('cell-edited'));
  assert.match($('editBar').textContent, /수정한 점수 1개/);
  type(input, 150); // 배점 초과는 반영하지 않는다
  assert.ok(input.classList.contains('is-invalid'));
  assert.match($('editBar').textContent, /수정한 점수 1개/);
  const edited = document.querySelector('.students-table .score-input');
  assert.equal(edited, input, '입력 중인 칸이 다시 그려지지 않는다');
  type(input, 100);
  const hi = tr.querySelector('.cell-level').textContent;
  assert.ok(['A', 'B', 'C', 'D', 'E'].includes(hi));
  document.querySelector('[data-sreset]').click();
  const again = document.querySelector('.students-table .score-input');
  assert.equal(again.value, orig);
  assert.equal(again.closest('tr').querySelector('.cell-total').textContent, beforeTotal);
  assert.equal(again.closest('tr').querySelector('.cell-level').textContent, beforeLevel);
  assert.equal(document.querySelector('[data-sreset]'), null);
});
