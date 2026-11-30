// 분할점수·성취도 계산 (순수 함수, DOM 없음)
//
// 용어
//  - item  : 평가 항목 { id, name, type: 'paper'|'perf', ratio(%), max(배점) }
//  - cuts  : { [itemId]: { AB, BC, CD, DE, EI } }  항목별·등급경계별 분할점수(원점수)
//  - 가중치 w = ratio / max  → (원점수 × w)를 모두 더하면 100점 만점의 최종점수

export const BOUNDARIES = ['AB', 'BC', 'CD', 'DE', 'EI'];
export const BOUNDARY_LABEL = { AB: 'A/B', BC: 'B/C', CD: 'C/D', DE: 'D/E', EI: 'E/I' };
export const EPS = 1e-9;

/** 학년에 따라 쓰는 등급 경계 (1학년 공통: E/I까지, 2·3학년: D/E까지) */
export function boundariesFor(grade) {
  return Number(grade) === 1 ? BOUNDARIES : BOUNDARIES.slice(0, 4);
}

/** 학년에 따른 성취도 등급 */
export function levelsFor(grade) {
  return Number(grade) === 1 ? ['A', 'B', 'C', 'D', 'E', 'I'] : ['A', 'B', 'C', 'D', 'E'];
}

export function weight(item) {
  const max = Number(item.max);
  return max > 0 ? Number(item.ratio) / max : 0;
}

export function ratioSum(items) {
  return items.reduce((s, it) => s + (Number(it.ratio) || 0), 0);
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

/** 한 항목의 분할점수 값 (없으면 null) */
export function cutOf(cuts, itemId, boundary) {
  const v = cuts?.[itemId]?.[boundary];
  return isNum(v) ? v : null;
}

/** 지필 항목들의 기여분 합 (고정값). 비어 있는 칸이 있으면 null */
export function paperContribution(items, cuts, boundary) {
  let sum = 0;
  for (const it of items) {
    if (it.type !== 'paper') continue;
    const c = cutOf(cuts, it.id, boundary);
    if (c === null) return null;
    sum += c * weight(it);
  }
  return sum;
}

/** 수행 항목들의 기여분 합. 비어 있는 칸이 있으면 null */
export function perfContribution(items, cuts, boundary) {
  let sum = 0;
  for (const it of items) {
    if (it.type !== 'perf') continue;
    const c = cutOf(cuts, it.id, boundary);
    if (c === null) return null;
    sum += c * weight(it);
  }
  return sum;
}

/** 최종 분할점수 = Σ 분할점수 × 가중치. 입력이 비어 있으면 null */
export function finalCut(items, cuts, boundary) {
  const a = paperContribution(items, cuts, boundary);
  const b = perfContribution(items, cuts, boundary);
  if (a === null || b === null) return null;
  return a + b;
}

/** 경계별 최종 분할점수 { AB, BC, ... } (값이 없으면 null) */
export function finalCuts(items, cuts, grade) {
  const out = {};
  for (const b of boundariesFor(grade)) out[b] = finalCut(items, cuts, b);
  return out;
}

/**
 * 학생 한 명의 최종점수.
 * 점수를 하나도 입력하지 않았으면 null(학생 없음). 일부만 비면 미응시로 보고 0점 처리.
 */
export function studentTotal(items, scores) {
  let any = false;
  let sum = 0;
  for (const it of items) {
    const v = scores?.[it.id];
    if (isNum(v)) {
      any = true;
      sum += v * weight(it);
    }
  }
  return any ? sum : null;
}

/** 최종점수 → 성취도. finals가 비어 있으면 null */
export function levelOf(total, finals, grade) {
  if (total === null || total === undefined) return null;
  const keys = boundariesFor(grade);
  for (const k of keys) if (finals[k] === null || finals[k] === undefined) return null;
  const ge = (cut) => total >= cut - EPS;
  if (ge(finals.AB)) return 'A';
  if (ge(finals.BC)) return 'B';
  if (ge(finals.CD)) return 'C';
  if (ge(finals.DE)) return 'D';
  if (Number(grade) === 1) return ge(finals.EI) ? 'E' : 'I';
  return 'E';
}

/** 반별 학생 목록 → 최종점수·성취도 계산 */
export function evaluateClasses(classes, items, finals, grade) {
  return classes.map((cls) => ({
    name: cls.name,
    students: cls.students.map((s) => {
      const total = studentTotal(items, s.scores);
      return { no: s.no, scores: s.scores, total, level: levelOf(total, finals, grade) };
    }),
  }));
}

/** 응시 인원(최종점수가 있는 학생)의 최종점수 배열 */
export function allTotals(classes, items) {
  const out = [];
  for (const cls of classes)
    for (const s of cls.students) {
      const t = studentTotal(items, s.scores);
      if (t !== null) out.push(t);
    }
  return out;
}

/** 성취도 분포 집계: { levels, perClass:[{name,counts,total}], overall:{counts,total} } */
export function distribution(evaluated, grade) {
  const levels = levelsFor(grade);
  const blank = () => Object.fromEntries(levels.map((l) => [l, 0]));
  const perClass = evaluated.map((cls) => {
    const counts = blank();
    let total = 0;
    for (const s of cls.students) {
      if (s.level && s.level in counts) {
        counts[s.level] += 1;
        total += 1;
      }
    }
    return { name: cls.name, counts, total };
  });
  const overall = { counts: blank(), total: 0 };
  for (const c of perClass) {
    for (const l of levels) overall.counts[l] += c.counts[l];
    overall.total += c.total;
  }
  return { levels, perClass, overall };
}

/** 허용 A 인원 = floor(N × 상한%) */
export function allowedA(n, aMaxPct) {
  return Math.floor((n * aMaxPct) / 100 + EPS);
}
