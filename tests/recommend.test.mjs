import test from 'node:test';
import assert from 'node:assert/strict';
import { allTotals, finalCuts, boundariesFor, paperContribution, EPS } from '../js/calc.js';
import { recommend, diagnose } from '../js/recommend.js';
import { exampleItems, exampleCuts, exampleClasses, rng } from './helpers.mjs';

const totals = allTotals(exampleClasses(), exampleItems);
const base = { items: exampleItems, cuts: exampleCuts, grade: 2, totals };

test('현재(기본값 90/80/70/60) 진단: A 6/29 = 20.7% → 통과', () => {
  const d = diagnose(base);
  assert.equal(d.aCount, 6);
  assert.ok(Math.abs(d.aRatio - 6 / 29) < 1e-12);
  assert.equal(d.allowed, 6);
  assert.equal(d.aOk, true);
  assert.equal(d.iCount, null); // 2학년
});

test('엑셀 방식 재현(abMode=excel): 수행1 = 93/78/63/48, A 비율 17.2%', () => {
  const r = recommend({ ...base, abMode: 'excel' });
  assert.equal(r.ok, true);
  const perf = (b) => r.rows.find((x) => x.boundary === b).perf.f1;
  assert.deepEqual(['AB', 'BC', 'CD', 'DE'].map(perf), [93, 78, 63, 48]);
  assert.ok(Math.abs(r.checks.aRatio - 5 / 29) < 1e-12);
  // 엑셀 추천 시트의 목표 경계 최종점수(F9~F11)와 같은 값
  assert.ok(Math.abs(r.finals.BC - 57.99) < 1e-9);
  assert.ok(Math.abs(r.finals.CD - 46.437) < 1e-9);
  assert.ok(Math.abs(r.finals.DE - 35.943) < 1e-9);
});

test('최소 조정(기본): 수행1 = 88/73/58/43, A 6명(20.7%) — 조건을 만족하는 가장 낮은 정수', () => {
  const r = recommend(base);
  const perf = (b) => r.rows.find((x) => x.boundary === b).perf.f1;
  assert.deepEqual(['AB', 'BC', 'CD', 'DE'].map(perf), [88, 73, 58, 43]);
  assert.equal(r.checks.aCount, 6);
  assert.equal(r.checks.aOk, true);
  assert.equal(r.checks.feasible, true);
  assert.equal(r.checks.maxGapPct, 15);
  assert.equal(r.checks.gapOk, true);
  // 브루트포스: 87 이하면 A가 6명을 초과해야 한다
  for (let c = 0; c <= 100; c += 1) {
    const cuts = { ...exampleCuts, f1: { ...exampleCuts.f1, AB: c } };
    const ok = diagnose({ ...base, cuts }).aOk;
    assert.equal(ok, c >= 88, `수행 A/B=${c}`);
  }
});

test('모든 추천값은 정수, 지필 분할점수는 건드리지 않는다', () => {
  const r = recommend(base);
  for (const row of r.rows) assert.ok(Number.isInteger(row.perf.f1));
  assert.deepEqual(r.newCuts.p1, exampleCuts.p1);
  assert.deepEqual(r.newCuts.p2, exampleCuts.p2);
});

test('동점이 경계에 걸려도 A가 허용 인원을 넘지 않는다', () => {
  // 20명, 허용 A = 4명. 상위 5명이 모두 같은 점수 → 4명만 A로 만들 수 없음
  const t = [90, 90, 90, 90, 90, ...Array(15).fill(60)];
  const items = [{ id: 'f', name: '수행', type: 'perf', ratio: 100, max: 100 }];
  const cuts = { f: { AB: 90, BC: 80, CD: 70, DE: 60 } };
  const r = recommend({ items, cuts, grade: 2, totals: t });
  // 5명 모두 90점이므로 A를 4명 이하로 하려면 경계가 90 초과(=91)여야 한다
  assert.equal(r.rows[0].perf.f, 91);
  assert.equal(r.checks.aCount, 0);
  assert.equal(r.checks.aOk, true);
});

test('수행 비중 유지: 수행이 둘이면 현재 분할점수 비율대로 함께 오른다', () => {
  const items = [
    { id: 'p', name: '지필', type: 'paper', ratio: 60, max: 100 },
    { id: 'f1', name: '수행1', type: 'perf', ratio: 20, max: 100 },
    { id: 'f2', name: '수행2', type: 'perf', ratio: 20, max: 100 },
  ];
  const cuts = {
    p: { AB: 50, BC: 40, CD: 30, DE: 20 },
    f1: { AB: 90, BC: 80, CD: 70, DE: 60 },
    f2: { AB: 90, BC: 80, CD: 70, DE: 60 },
  };
  const rnd = rng(7);
  const t = Array.from({ length: 40 }, () => 30 + rnd() * 60);
  const r = recommend({ items, cuts, grade: 2, totals: t });
  assert.equal(r.ok, true);
  const ab = r.rows[0].perf;
  assert.equal(ab.f1, ab.f2); // 같은 비중이므로 같은 값
  assert.equal(r.checks.aOk, true);
});

test('조건을 만족할 수 없으면 feasible=false (추천값이 만점 초과)', () => {
  // 모두 100점 → A를 줄이려면 경계가 만점을 넘어야 함
  const t = Array(10).fill(100);
  const items = [{ id: 'f', name: '수행', type: 'perf', ratio: 100, max: 100 }];
  const cuts = { f: { AB: 90, BC: 80, CD: 70, DE: 60 } };
  const r = recommend({ items, cuts, grade: 2, totals: t });
  assert.equal(r.checks.feasible, false);
  assert.ok(r.checks.outOfRange.length > 0);
});

test('배점 초과 시 capped: 값이 0~배점으로 제한되고 진단은 제한값 기준으로 다시 계산된다', () => {
  const t = Array(10).fill(100);
  const items = [{ id: 'f', name: '수행', type: 'perf', ratio: 100, max: 100 }];
  const cuts = { f: { AB: 90, BC: 80, CD: 70, DE: 60 } };
  const r = recommend({ items, cuts, grade: 2, totals: t });
  assert.equal(r.checks.feasible, false);
  assert.ok(r.rows[0].perf.f > 100); // 원래 추천값은 배점 초과
  assert.ok(r.capped);
  const v = r.capped.rows.map((x) => x.perf.f);
  for (const x of v) assert.ok(x >= 0 && x <= 100);
  assert.equal(v[0], 100);
  for (let i = 1; i < v.length; i += 1) assert.ok(v[i] <= v[i - 1]); // 경계 순서 유지
  assert.deepEqual(r.capped.newCuts.f.AB, 100);
  // 100점으로 제한하면 모두 100점인 10명이 전부 A → 상한을 못 맞춘다(솔직하게 드러나야 함)
  assert.equal(r.capped.diag.aCount, 10);
  assert.equal(r.capped.diag.aOk, false);
});

test('실현 가능하면 capped는 null', () => {
  assert.equal(recommend(base).capped, null);
});

test('아래 경계가 0 미만이면 belowZero에 기록하고 값은 0 이상이다', () => {
  // 점수가 모두 낮아 A/B 추천값이 작다 → C/D, D/E가 0 미만으로 계산됨
  const t = Array.from({ length: 20 }, (_, i) => 10 + i);
  const items = [{ id: 'f', name: '수행', type: 'perf', ratio: 100, max: 100 }];
  const cuts = { f: { AB: 90, BC: 80, CD: 70, DE: 60 } };
  const r = recommend({ items, cuts, grade: 2, totals: t });
  const ab = r.rows[0].perf.f;
  assert.ok(ab < 45);
  for (const row of r.rows) assert.ok(row.perf.f >= 0);
  assert.ok(r.belowZero.some((z) => z.boundary === 'DE' && z.raw < 0));
  assert.ok(r.belowZero.every((z) => ['BC', 'CD', 'DE'].includes(z.boundary)));
});

test('A/B만 0이 되는 정상 상황은 belowZero가 비어 있다', () => {
  // 지필 기여가 이미 커서 수행이 0이어도 A가 상한 이하 → A/B=0 (정상)
  const t = Array(20).fill(50);
  const items = [
    { id: 'p', name: '지필', type: 'paper', ratio: 90, max: 100 },
    { id: 'f', name: '수행', type: 'perf', ratio: 10, max: 100 },
  ];
  const cuts = { p: { AB: 90, BC: 80, CD: 70, DE: 60 }, f: { AB: 90, BC: 80, CD: 70, DE: 60 } };
  const r = recommend({ items, cuts, grade: 2, totals: t });
  assert.equal(r.rows[0].perf.f, 0);
  assert.equal(r.belowZero.filter((z) => z.boundary === 'AB').length, 0);
});

test('입력 부족: 지필 분할점수가 비면 사유를 돌려준다', () => {
  const cuts = { ...exampleCuts, p1: { AB: null, BC: 1, CD: 1, DE: 1 } };
  const r = recommend({ ...base, cuts });
  assert.equal(r.ok, false);
  assert.match(r.reason, /지필/);
  assert.equal(recommend({ ...base, totals: [] }).ok, false);
});

test('1학년: 추천 후 I가 0명이고 A는 상한 이하', () => {
  const cuts = {
    p1: { AB: 70, BC: 62, CD: 56, DE: 50, EI: 45 },
    p2: { AB: 70, BC: 62, CD: 56, DE: 50, EI: 45 },
    f1: { AB: 90, BC: 80, CD: 70, DE: 60, EI: 50 },
  };
  const in1 = { items: exampleItems, cuts, grade: 1, totals };
  const before = diagnose(in1);
  assert.ok(before.iCount > 0, '기본값에서는 I가 발생하는 상황이어야 한다');
  const r = recommend(in1);
  assert.equal(r.ok, true);
  assert.equal(r.checks.iCount, 0);
  assert.equal(r.checks.iOk, true);
  assert.equal(r.checks.aOk, true);
  const eI = r.rows.find((x) => x.boundary === 'EI').perf.f1;
  assert.ok(Number.isInteger(eI) && eI >= 0);
  // 중간 경계는 A/B와 E/I 사이를 4등분(내림)
  const v = (b) => r.rows.find((x) => x.boundary === b).perf.f1;
  assert.equal(v('BC'), Math.floor(v('AB') - (v('AB') - v('EI')) / 4));
  assert.equal(v('DE'), Math.floor(v('AB') - (3 * (v('AB') - v('EI'))) / 4));
});

test('1학년 I 허용 인원을 1명으로 두면 최저점 1명까지 I 허용', () => {
  const items = [
    { id: 'p', name: '지필', type: 'paper', ratio: 50, max: 100 },
    { id: 'f', name: '수행', type: 'perf', ratio: 50, max: 100 },
  ];
  const cuts = {
    p: { AB: 80, BC: 70, CD: 60, DE: 50, EI: 40 },
    f: { AB: 90, BC: 80, CD: 70, DE: 60, EI: 50 },
  };
  const t = [95, 90, 80, 70, 60, 50, 45, 40, 30, 25];
  const r0 = recommend({ items, cuts, grade: 1, totals: t, iAllowed: 0 });
  const r1 = recommend({ items, cuts, grade: 1, totals: t, iAllowed: 1 });
  assert.equal(r0.checks.iCount, 0);
  assert.equal(r1.checks.iCount, 1);
});

test('무작위 속성 검사: 어떤 설정에서도 A≤상한, (가능하면) I≤허용, 정수·비음수', () => {
  const rnd = rng(2026);
  for (let trial = 0; trial < 300; trial += 1) {
    const grade = 1 + Math.floor(rnd() * 3);
    const nPaper = Math.floor(rnd() * 3); // 0~2
    const nPerf = 1 + Math.floor(rnd() * 3); // 1~3
    const raw = [
      ...Array.from({ length: nPaper }, (_, i) => ({ id: `p${i}`, type: 'paper', w: 1 + rnd() * 3 })),
      ...Array.from({ length: nPerf }, (_, i) => ({ id: `f${i}`, type: 'perf', w: 1 + rnd() * 2 })),
    ];
    const sum = raw.reduce((s, r) => s + r.w, 0);
    const items = raw.map((r) => ({
      id: r.id, name: r.id, type: r.type, ratio: (r.w / sum) * 100, max: [100, 50, 20][Math.floor(rnd() * 3)],
    }));
    const cuts = {};
    for (const it of items) {
      cuts[it.id] =
        it.type === 'paper'
          ? { AB: 70 + rnd() * 20, BC: 55 + rnd() * 10, CD: 40 + rnd() * 10, DE: 25 + rnd() * 10, EI: 10 + rnd() * 10 }
          : { AB: 0.9 * it.max, BC: 0.8 * it.max, CD: 0.7 * it.max, DE: 0.6 * it.max, EI: 0.5 * it.max };
      for (const b of Object.keys(cuts[it.id])) {
        if (it.type === 'paper') cuts[it.id][b] = Math.round((cuts[it.id][b] * it.max) / 100 * 100) / 100;
      }
    }
    const n = 5 + Math.floor(rnd() * 120);
    const tot = Array.from({ length: n }, () => {
      let s = 0;
      for (const it of items) s += rnd() * it.max * (it.ratio / it.max);
      return rnd() < 0.15 ? Math.round(s) : s; // 동점을 섞는다
    });
    const iAllowed = grade === 1 ? Math.floor(rnd() * 3) : 0;
    const r = recommend({ items, cuts, grade, totals: tot, iAllowed });
    assert.equal(r.ok, true);
    assert.equal(r.checks.aOk, true, `A 초과 trial=${trial}`);
    for (const row of r.rows)
      for (const id of r.perfIds) {
        assert.ok(Number.isInteger(row.perf[id]) && row.perf[id] >= 0, `정수·비음수 trial=${trial}`);
      }
    if (grade === 1 && !r.checks.iOk) {
      // 지필만으로 이미 경계가 최저점 근처 이상이면 수행으로 해결 불가 — 그때만 허용
      const asc = [...tot].sort((a, b) => a - b);
      const paperEI = paperContribution(items, r.newCuts, 'EI');
      assert.ok(paperEI > asc[iAllowed] - 0.01 - EPS, `I 해결 가능했는데 실패 trial=${trial}`);
    }
    // 지필은 그대로
    for (const it of items.filter((x) => x.type === 'paper')) assert.deepEqual(r.newCuts[it.id], cuts[it.id]);
    // 경계 순서(큰 → 작은)
    const keys = boundariesFor(grade);
    const fin = finalCuts(items, r.newCuts, grade);
    for (let i = 1; i < keys.length; i += 1) assert.ok(fin[keys[i - 1]] >= fin[keys[i]] - 1e-9);
  }
});
