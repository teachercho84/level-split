// 수행 분할점수 추천 / 진단 (순수 함수)
//
// 지필 분할점수는 시험 전에 확정돼 고정이고, 수행 분할점수만 조정할 수 있다.
// 학생 최종점수 분포를 보고 아래 조건을 만족하는 "정수" 수행 분할점수를 역산한다.
//   1) A 비율 ≤ 상한(기본 23.9%)
//   2) 1학년 공통과목은 I(미도달) ≤ 허용 인원(기본 0명)
//   3) 급간은 15점 이내(2·3학년은 15점 고정, 1학년은 A/B~E/I를 4등분해 15 초과 시 경고)

import {
  EPS, boundariesFor, weight, cutOf, paperContribution, perfContribution,
  finalCuts, levelOf, allowedA,
} from './calc.js';

const GAP_DEFAULT = 15;

/** 현재 분할점수 기준 진단 (성취도 분석 카드용) */
export function diagnose({ items, cuts, grade, totals, aMaxPct = 23.9, iAllowed = 0 }) {
  const n = totals.length;
  const finals = finalCuts(items, cuts, grade);
  const complete = boundariesFor(grade).every((b) => finals[b] !== null);
  const allowed = allowedA(n, aMaxPct);
  if (!complete || n === 0) {
    return { complete, n, allowed, aCount: null, aRatio: null, aOk: null, iCount: null, iOk: null };
  }
  let aCount = 0;
  let iCount = 0;
  for (const t of totals) {
    const lv = levelOf(t, finals, grade);
    if (lv === 'A') aCount += 1;
    if (lv === 'I') iCount += 1;
  }
  const g1 = Number(grade) === 1;
  return {
    complete, n, allowed, aCount,
    aRatio: aCount / n,
    aOk: aCount <= allowed,
    iCount: g1 ? iCount : null,
    iOk: g1 ? iCount <= iAllowed : null,
  };
}

/** 경계별 수행 분할점수를 바꾼 새 cuts 객체 */
function withPerfCuts(cuts, perf, perfByBoundary) {
  const out = JSON.parse(JSON.stringify(cuts || {}));
  for (const it of perf) {
    out[it.id] = out[it.id] || {};
    for (const [b, map] of Object.entries(perfByBoundary)) out[it.id][b] = map[it.id];
  }
  return out;
}

/**
 * 수행 분할점수 추천.
 * @param abMode 'min'  : A≤상한을 만족하는 최소 정수 (기본)
 *               'excel': 기존 엑셀 방식(상한 인원의 마지막 학생까지 탈락시키는 더 엄격한 값)
 */
export function recommend({
  items, cuts, grade, totals,
  aMaxPct = 23.9, iAllowed = 0, abMode = 'min', gapPct = GAP_DEFAULT,
}) {
  const g1 = Number(grade) === 1;
  const keys = boundariesFor(grade);
  const perf = items.filter((it) => it.type === 'perf' && weight(it) > 0);
  const n = totals.length;

  if (perf.length === 0) return { ok: false, reason: '반영비율이 있는 수행평가 항목이 없습니다.' };
  if (n === 0) return { ok: false, reason: '학생 점수를 먼저 업로드해 주세요.' };

  for (const b of keys) {
    if (paperContribution(items, cuts, b) === null)
      return { ok: false, reason: `지필 분할점수(${b.replace('/', '')})를 모두 입력해 주세요.` };
    if (perfContribution(items, cuts, b) === null)
      return { ok: false, reason: `수행 분할점수(${b.replace('/', '')})를 모두 입력해 주세요.` };
  }

  const desc = [...totals].sort((a, b) => b - a);
  const asc = [...totals].sort((a, b) => a - b);
  const allowed = allowedA(n, aMaxPct);

  // 현재 수행 분할점수 비중을 유지하며 배분하기 위한 기준값(현재 기여가 0이면 균등)
  const baseFor = (boundary) => {
    const cur = perfContribution(items, cuts, boundary);
    const base = {};
    for (const it of perf) base[it.id] = cur > EPS ? cutOf(cuts, it.id, boundary) : 1;
    const contrib = perf.reduce((s, it) => s + base[it.id] * weight(it), 0);
    return { base, contrib };
  };

  const countA = (ab) => {
    const fin = perf.reduce((s, it) => s + ab[it.id] * weight(it), paperContribution(items, cuts, 'AB'));
    return totals.filter((t) => t >= fin - EPS).length;
  };

  // ── A/B ──────────────────────────────────────────────────────────
  const paperAB = paperContribution(items, cuts, 'AB');
  const { base: baseAB, contrib: contribAB } = baseFor('AB');
  const AB = {};
  if (abMode === 'excel') {
    const target = allowed === 0 ? desc[0] + 0.01 : desc[allowed - 1];
    const t = (target - paperAB) / contribAB;
    for (const it of perf) AB[it.id] = Math.max(0, Math.ceil(baseAB[it.id] * t - EPS));
  } else if (allowed >= n) {
    for (const it of perf) AB[it.id] = 0; // 상한이 사실상 없음
  } else {
    // 경계가 (허용인원+1)번째 점수를 "초과"해야 A가 허용 인원 이하가 된다
    const t = (desc[allowed] - paperAB) / contribAB;
    for (const it of perf) AB[it.id] = Math.max(0, Math.floor(baseAB[it.id] * t + EPS) + 1);
  }
  for (let i = 0; i < 2000 && countA(AB) > allowed; i += 1)
    for (const it of perf) AB[it.id] += 1; // 부동소수 오차 등을 최종 확인으로 보정

  const byBoundary = { AB };

  // 아래 경계가 0 미만으로 계산돼 0으로 올린 경우를 기록한다(급간이 좁아지거나 경계가 겹침).
  // A/B와 E/I가 0이 되는 것은 0이 최소값인 정상 상황이라 기록하지 않는다.
  const belowZero = [];
  const lowClamp = (raw, it, boundary) => {
    if (raw < 0) belowZero.push({ item: it.name, boundary, raw });
    return Math.max(0, raw);
  };

  // ── 나머지 경계 ──────────────────────────────────────────────────
  if (!g1) {
    // 2·3학년: A/B에서 15점(배점 100 기준)씩 낮춘다
    const BC = {}, CD = {}, DE = {};
    for (const it of perf) {
      const gap = (gapPct / 100) * Number(it.max);
      BC[it.id] = lowClamp(Math.floor(AB[it.id] - gap + EPS), it, 'BC');
      CD[it.id] = lowClamp(Math.floor(AB[it.id] - 2 * gap + EPS), it, 'CD');
      DE[it.id] = lowClamp(Math.floor(AB[it.id] - 3 * gap + EPS), it, 'DE');
    }
    Object.assign(byBoundary, { BC, CD, DE });
  } else {
    // 1학년: E/I를 먼저 정해 I가 허용 인원 이하가 되게 하고, 그 사이를 4등분
    const paperEI = paperContribution(items, cuts, 'EI');
    const { base: baseEI, contrib: contribEI } = baseFor('EI');
    const EI = {};
    const target = iAllowed < n ? asc[iAllowed] - 0.01 : -Infinity;
    const t = (target - paperEI) / contribEI;
    for (const it of perf) EI[it.id] = Math.max(0, Math.floor(baseEI[it.id] * t + EPS));
    const countI = (ei) => {
      const fin = perf.reduce((s, it) => s + ei[it.id] * weight(it), paperEI);
      return totals.filter((x) => x < fin - EPS).length;
    };
    for (let i = 0; i < 2000 && countI(EI) > iAllowed && perf.some((it) => EI[it.id] > 0); i += 1)
      for (const it of perf) EI[it.id] = Math.max(0, EI[it.id] - 1);
    // 지필 분할점수 간격이 극단적이면 E/I 수행값이 A/B보다 커질 수 있다 → A/B 이하로 제한
    // (E/I를 낮추는 방향이라 I 조건에는 항상 안전하다)
    for (const it of perf) EI[it.id] = Math.min(EI[it.id], AB[it.id]);

    const BC = {}, CD = {}, DE = {};
    for (const it of perf) {
      const a = AB[it.id], e = EI[it.id], q = (a - e) / 4;
      BC[it.id] = Math.max(0, Math.floor(a - q + EPS));
      CD[it.id] = Math.max(0, Math.floor(a - 2 * q + EPS));
      DE[it.id] = Math.max(0, Math.floor(a - 3 * q + EPS));
    }
    Object.assign(byBoundary, { BC, CD, DE, EI });
  }

  const newCuts = withPerfCuts(cuts, perf, byBoundary);
  const finals = finalCuts(items, newCuts, grade);

  // 표시용 행 + 급간
  const buildRows = (by, fin) => keys.map((b, idx) => {
    const prev = idx > 0 ? keys[idx - 1] : null;
    const gaps = {};
    for (const it of perf) gaps[it.id] = prev ? by[prev][it.id] - by[b][it.id] : null;
    return { boundary: b, perf: by[b], final: fin[b], gaps };
  });
  const maxGapOf = (rs) => {
    let m = 0;
    for (const r of rs)
      for (const it of perf)
        if (r.gaps[it.id] !== null) m = Math.max(m, (r.gaps[it.id] / Number(it.max)) * 100);
    return m;
  };
  const rows = buildRows(byBoundary, finals);
  const maxGapPct = maxGapOf(rows);

  // 검증
  const diag = diagnose({ items, cuts: newCuts, grade, totals, aMaxPct, iAllowed });
  const outOfRange = [];
  for (const it of perf)
    for (const b of keys) {
      const v = byBoundary[b][it.id];
      if (v < 0 || v > Number(it.max)) outOfRange.push({ item: it.name, boundary: b, value: v });
    }

  // 추천값이 배점을 넘어 그대로는 입력할 수 없을 때: 넘는 값만 배점으로 제한한 적용안.
  // 제한하면 A 비율 등을 못 맞출 수 있으므로 그때의 진단(diag)을 다시 계산해 함께 돌려준다.
  let capped = null;
  if (outOfRange.length > 0) {
    const cappedBy = {};
    for (const [b, map] of Object.entries(byBoundary)) {
      cappedBy[b] = {};
      for (const it of perf) cappedBy[b][it.id] = Math.min(Number(it.max), Math.max(0, map[it.id]));
    }
    const cappedCuts = withPerfCuts(cuts, perf, cappedBy);
    const cappedFinals = finalCuts(items, cappedCuts, grade);
    const cappedRows = buildRows(cappedBy, cappedFinals);
    capped = {
      newCuts: cappedCuts, finals: cappedFinals, rows: cappedRows,
      maxGapPct: maxGapOf(cappedRows),
      diag: diagnose({ items, cuts: cappedCuts, grade, totals, aMaxPct, iAllowed }),
    };
  }

  return {
    ok: true, n, allowed, perfIds: perf.map((it) => it.id),
    newCuts, rows, finals, capped, belowZero,
    checks: {
      aRatio: diag.aRatio, aCount: diag.aCount, aOk: diag.aOk,
      iCount: diag.iCount, iOk: diag.iOk,
      feasible: outOfRange.length === 0, outOfRange,
      maxGapPct, gapOk: maxGapPct <= gapPct + EPS,
    },
  };
}
