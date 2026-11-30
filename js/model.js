// 설정(상태) 모델과 브라우저 저장소(localStorage)
// 학생 점수는 개인정보라서 저장하지 않는다. 저장되는 것은 평가 설정과 분할점수뿐이다.

import { BOUNDARIES } from './calc.js';

export const STORAGE_KEY = 'bunhal-helper-v1';
export const PERF_DEFAULT_CUTS = { AB: 90, BC: 80, CD: 70, DE: 60, EI: 50 };

const num = (v, d = null) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

export function emptyCuts(type) {
  if (type === 'perf') return { ...PERF_DEFAULT_CUTS };
  return Object.fromEntries(BOUNDARIES.map((b) => [b, null]));
}

/** 새 항목. 이름은 "N차 지필", "수행N" 순서대로 붙인다. */
export function makeItem(type, items) {
  const used = new Set(items.map((it) => it.id));
  let n = 1;
  while (used.has(`i${n}`)) n += 1;
  const sameType = items.filter((it) => it.type === type).length + 1;
  return {
    id: `i${n}`,
    name: type === 'paper' ? `${sameType}차 지필` : `수행${sameType}`,
    type,
    ratio: 0,
    max: 100,
  };
}

/** 예시 엑셀과 같은 기본값: 지필 30·30, 수행 40 */
export function defaultState() {
  const items = [
    { id: 'i1', name: '1차 지필', type: 'paper', ratio: 30, max: 100 },
    { id: 'i2', name: '2차 지필', type: 'paper', ratio: 30, max: 100 },
    { id: 'i3', name: '수행1', type: 'perf', ratio: 40, max: 100 },
  ];
  return {
    version: 1,
    grade: 2,
    subject: '',
    aMaxPct: 23.9,
    iAllowed: 0,
    items,
    cuts: Object.fromEntries(items.map((it) => [it.id, emptyCuts(it.type)])),
  };
}

/** 저장값/가져온 파일을 안전하게 정리. 형식이 맞지 않으면 null */
export function normalizeState(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.items) || raw.items.length === 0) return null;
  const d = defaultState();
  const items = [];
  const seen = new Set();
  for (const it of raw.items) {
    if (!it || (it.type !== 'paper' && it.type !== 'perf')) continue;
    let id = typeof it.id === 'string' && it.id ? it.id : `i${items.length + 1}`;
    while (seen.has(id)) id += '_';
    seen.add(id);
    items.push({
      id,
      name: typeof it.name === 'string' ? it.name : '',
      type: it.type,
      ratio: num(it.ratio, 0),
      max: num(it.max, 100) > 0 ? num(it.max, 100) : 100,
    });
  }
  if (items.length === 0) return null;
  const cuts = {};
  for (const it of items) {
    const src = raw.cuts?.[it.id] || {};
    cuts[it.id] = {};
    for (const b of BOUNDARIES) {
      const v = num(src[b], null);
      cuts[it.id][b] = v === null && it.type === 'perf' && !(b in src) ? PERF_DEFAULT_CUTS[b] : v;
    }
  }
  const grade = [1, 2, 3].includes(Number(raw.grade)) ? Number(raw.grade) : d.grade;
  return {
    version: 1,
    grade,
    subject: typeof raw.subject === 'string' ? raw.subject : '',
    aMaxPct: num(raw.aMaxPct, d.aMaxPct),
    iAllowed: Math.max(0, Math.floor(num(raw.iAllowed, 0))),
    items,
    cuts,
  };
}

export function loadState(storage = globalThis.localStorage) {
  try {
    const txt = storage?.getItem(STORAGE_KEY);
    if (!txt) return defaultState();
    return normalizeState(JSON.parse(txt)) || defaultState();
  } catch {
    return defaultState();
  }
}

export function saveState(state, storage = globalThis.localStorage) {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false; // 저장소를 쓸 수 없는 환경(시크릿 모드 등)에서도 화면은 동작
  }
}

export function clearState(storage = globalThis.localStorage) {
  try {
    storage?.removeItem(STORAGE_KEY);
  } catch {
    /* 무시 */
  }
}

/** 설정 검증 → 사람이 읽을 수 있는 문제 목록 */
export function validateSettings(state) {
  const problems = [];
  const names = new Set();
  for (const it of state.items) {
    const nm = it.name.trim();
    if (!nm) problems.push('항목 이름이 비어 있는 행이 있습니다.');
    else if (names.has(nm.replace(/\s+/g, ''))) problems.push(`항목 이름 '${nm}'이(가) 중복됩니다.`);
    names.add(nm.replace(/\s+/g, ''));
    if (!(it.max > 0)) problems.push(`'${nm || '이름 없음'}'의 배점은 0보다 커야 합니다.`);
  }
  const sum = state.items.reduce((s, it) => s + (Number(it.ratio) || 0), 0);
  if (Math.abs(sum - 100) > 1e-6) problems.push(`반영비율 합계가 ${trimNum(sum)}%입니다. 100%가 되어야 합니다.`);
  return problems;
}

export function trimNum(v) {
  return String(Math.round(v * 1000) / 1000);
}
