import { readFileSync } from 'node:fs';

const fx = JSON.parse(readFileSync(new URL('./fixtures/example-scores.json', import.meta.url), 'utf8'));

/** 예시 엑셀과 같은 설정: 2학년, 지필 30/30 + 수행1 40 (모두 100점 만점) */
export const exampleItems = [
  { id: 'p1', name: '1차 지필', type: 'paper', ratio: 30, max: 100 },
  { id: 'p2', name: '2차 지필', type: 'paper', ratio: 30, max: 100 },
  { id: 'f1', name: '수행1', type: 'perf', ratio: 40, max: 100 },
];

export const exampleCuts = {
  p1: { AB: 56.32, BC: 44.41, CD: 35.5, DE: 29.07, EI: 0 },
  p2: { AB: 54.89, BC: 44.89, CD: 35.29, DE: 26.74, EI: 0 },
  f1: { AB: 90, BC: 80, CD: 70, DE: 60, EI: 50 },
};

export function exampleClasses() {
  return fx.classes.map((c) => ({
    name: c.name,
    students: c.rows.map((r, i) => ({
      no: i + 1,
      scores: { p1: r[0], p2: r[1], f1: r[2] },
    })),
  }));
}

/** 재현 가능한 난수 (mulberry32) */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
