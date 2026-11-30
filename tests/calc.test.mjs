import test from 'node:test';
import assert from 'node:assert/strict';
import {
  finalCuts, studentTotal, levelOf, evaluateClasses, distribution, allTotals, allowedA, weight,
} from '../js/calc.js';
import { exampleItems, exampleCuts, exampleClasses } from './helpers.mjs';

const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, `${msg ?? ''} ${a} vs ${b}`);

test('최종 분할점수가 예시 엑셀(기초작업 I13~I16)과 일치', () => {
  const f = finalCuts(exampleItems, exampleCuts, 2);
  close(f.AB, 69.363, 'A/B');
  close(f.BC, 58.79, 'B/C');
  close(f.CD, 49.237, 'C/D');
  close(f.DE, 40.743, 'D/E');
  assert.equal(f.EI, undefined, '2학년은 E/I 없음');
});

test('가중치 = 반영비율 / 배점', () => {
  assert.equal(weight({ ratio: 30, max: 100 }), 0.3);
  assert.equal(weight({ ratio: 40, max: 20 }), 2);
});

test('학생 최종점수: 빈칸은 0점, 전부 빈칸이면 학생 없음', () => {
  close(studentTotal(exampleItems, { p1: 13.2, p2: 13.2, f1: 90 }), 43.92); // 엑셀 J5
  close(studentTotal(exampleItems, { p1: 50, p2: null, f1: null }), 15); // 미응시는 0점
  assert.equal(studentTotal(exampleItems, { p1: null, p2: null, f1: null }), null);
});

test('성취도 판정: 경계값은 윗 등급, 1학년은 I 판정', () => {
  const f2 = finalCuts(exampleItems, exampleCuts, 2);
  assert.equal(levelOf(69.363, f2, 2), 'A');
  assert.equal(levelOf(69.36, f2, 2), 'B');
  assert.equal(levelOf(10, f2, 2), 'E'); // 2학년은 I 없음
  const f1 = finalCuts(exampleItems, { ...exampleCuts, p1: { ...exampleCuts.p1, EI: 20 }, p2: { ...exampleCuts.p2, EI: 20 } }, 1);
  assert.equal(levelOf(10, f1, 1), 'I');
  assert.equal(levelOf(null, f2, 2), null);
});

test('예시 데이터 분포: 1반 A5 B6 C7 D2, 2반 A1 B3 C3 D2, 전체 A 6/29', () => {
  const classes = exampleClasses();
  const f = finalCuts(exampleItems, exampleCuts, 2);
  const dist = distribution(evaluateClasses(classes, exampleItems, f, 2), 2);
  assert.deepEqual(dist.perClass[0].counts, { A: 5, B: 6, C: 7, D: 2, E: 0 });
  assert.deepEqual(dist.perClass[1].counts, { A: 1, B: 3, C: 3, D: 2, E: 0 });
  assert.equal(dist.overall.total, 29);
  assert.equal(dist.overall.counts.A, 6);
  assert.equal(allTotals(classes, exampleItems).length, 29);
});

test('허용 A 인원 = floor(N×23.9%)', () => {
  assert.equal(allowedA(29, 23.9), 6);
  assert.equal(allowedA(100, 23.9), 23);
  assert.equal(allowedA(4, 23.9), 0);
});
