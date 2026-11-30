// 점수 파일 읽기(엑셀/CSV)·양식 만들기·결과 내보내기
// 파싱은 순수 함수(parseSheets)로 분리해 테스트하고, SheetJS(XLSX)는 브라우저에서만 쓴다.

import {
  BOUNDARY_LABEL, boundariesFor, levelsFor, finalCuts,
} from './calc.js';

const norm = (v) => String(v ?? '').replace(/\s+/g, '').toLowerCase();
const CLASS_ALIASES = ['반', '학급'];
const NO_ALIASES = ['번호', 'no', 'no.'];

function className(v, fallback) {
  if (v === null || v === undefined || String(v).trim() === '') return fallback;
  if (typeof v === 'number' || /^\d+$/.test(String(v).trim())) return `${Number(v)}반`;
  return String(v).trim();
}

function colLetter(i) {
  let s = '';
  let n = i + 1;
  while (n) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** 시트 하나를 해석. 머리글(항목 이름 열)이 없으면 null */
function parseOneSheet(sheet, items) {
  const rows = sheet.rows || [];
  let headerIdx = -1;
  let cols = null;
  const names = items.map((it) => norm(it.name));
  for (let r = 0; r < Math.min(rows.length, 15); r += 1) {
    const cells = (rows[r] || []).map(norm);
    if (cells.some((c) => names.includes(c))) {
      headerIdx = r;
      cols = cells;
      break;
    }
  }
  if (headerIdx < 0) return null;

  const itemCol = {};
  const missing = [];
  items.forEach((it, i) => {
    const idx = cols.indexOf(names[i]);
    if (idx < 0) missing.push(it.name);
    else itemCol[it.id] = idx;
  });
  const classCol = cols.findIndex((c) => CLASS_ALIASES.includes(c));
  const noCol = cols.findIndex((c) => NO_ALIASES.includes(c));

  const errors = [];
  const warnings = [];
  const classes = new Map();
  let nonNumeric = 0;

  if (missing.length) {
    errors.push(`'${sheet.name}' 시트에 ${missing.map((m) => `'${m}'`).join(', ')} 열이 없습니다. 열 제목이 설정의 항목 이름과 같아야 해요.`);
    return { classes, errors, warnings, found: true };
  }

  const fallbackClass = classCol < 0 ? className(sheet.name, '1반') : '1반';
  for (let r = headerIdx + 1; r < rows.length; r += 1) {
    const row = rows[r] || [];
    const scores = {};
    let any = false;
    for (const it of items) {
      const raw = row[itemCol[it.id]];
      let v = null;
      if (typeof raw === 'number' && Number.isFinite(raw)) v = raw;
      else if (typeof raw === 'string' && raw.trim() !== '') {
        const n = Number(raw.replace(/,/g, '').trim());
        if (Number.isFinite(n)) v = n;
        else nonNumeric += 1;
      }
      if (v !== null) {
        const cell = `${sheet.name}!${colLetter(itemCol[it.id])}${r + 1}`;
        if (v < 0) errors.push(`${cell}: 점수가 음수입니다 (${v}).`);
        else if (v > Number(it.max) + 1e-9) errors.push(`${cell}: '${it.name}' 점수 ${v}가 배점(${it.max})보다 큽니다.`);
        any = true;
      }
      scores[it.id] = v;
    }
    if (!any) continue; // 점수가 하나도 없는 줄은 학생 없음(엑셀과 동일)
    const cname = classCol >= 0 ? className(row[classCol], fallbackClass) : fallbackClass;
    if (!classes.has(cname)) classes.set(cname, []);
    const list = classes.get(cname);
    const rawNo = noCol >= 0 ? row[noCol] : null;
    const no = rawNo !== null && rawNo !== undefined && String(rawNo).trim() !== '' ? rawNo : list.length + 1;
    list.push({ no, scores });
  }
  if (nonNumeric > 0)
    warnings.push(`'${sheet.name}' 시트에서 숫자가 아닌 점수 ${nonNumeric}칸을 빈칸(미응시, 0점)으로 처리했어요.`);
  return { classes, errors, warnings, found: true };
}

/**
 * 시트 목록 → 반별 학생 점수.
 * @param sheets [{ name, rows: any[][] }]
 * @returns { classes:[{name, students:[{no,scores}]}], errors:[], warnings:[] }
 */
export function parseSheets(sheets, items) {
  const merged = new Map();
  const errors = [];
  const warnings = [];
  let found = false;
  for (const sh of sheets) {
    const res = parseOneSheet(sh, items);
    if (!res) continue;
    found = true;
    errors.push(...res.errors);
    warnings.push(...res.warnings);
    for (const [name, list] of res.classes) {
      if (!merged.has(name)) merged.set(name, []);
      merged.get(name).push(...list);
    }
  }
  if (!found)
    errors.push('항목 이름이 들어 있는 머리글 줄을 찾지 못했어요. “양식 내려받기”로 받은 파일 형식을 사용해 주세요.');
  const classes = [...merged.entries()]
    .map(([name, students]) => ({ name, students }))
    .filter((c) => c.students.length > 0);
  if (found && classes.length === 0 && errors.length === 0) errors.push('학생 점수가 한 줄도 없어요.');
  // 오류가 많으면 앞의 일부만 보여준다
  if (errors.length > 8) {
    const more = errors.length - 8;
    errors.length = 8;
    errors.push(`…외 ${more}건`);
  }
  return { classes, errors, warnings };
}

// ── 브라우저(SheetJS) 전용 ────────────────────────────────────────

function getXLSX() {
  if (typeof globalThis.XLSX === 'undefined') throw new Error('엑셀 처리 라이브러리를 불러오지 못했습니다.');
  return globalThis.XLSX;
}

/** xlsx/xlsm(ZIP: 'PK') 또는 xls(OLE) 이면 true, 아니면 CSV 텍스트로 본다 */
function isBinaryWorkbook(buf) {
  const b = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
  const zip = b[0] === 0x50 && b[1] === 0x4b;
  const ole = b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0;
  return zip || ole;
}

/** CSV 바이트 → 문자열. UTF-8(BOM 허용)을 먼저 시도하고, 아니면 한국어 엑셀 기본인 cp949(euc-kr) */
function decodeCsv(buf) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '');
  } catch {
    return new TextDecoder('euc-kr').decode(buf);
  }
}

/** File → 반별 점수 (엑셀 .xlsx/.xls/.xlsm 또는 .csv) */
export async function readScoreFile(file, items) {
  const XLSX = getXLSX();
  const buf = await file.arrayBuffer();
  const wb = isBinaryWorkbook(buf)
    ? XLSX.read(buf, { type: 'array' })
    : XLSX.read(decodeCsv(buf), { type: 'string' });
  const sheets = wb.SheetNames.map((name) => ({
    name,
    rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: null, blankrows: true }),
  }));
  // CSV는 시트 이름이 'Sheet1'이므로 반 열이 없으면 1반으로 처리된다
  return parseSheets(sheets, items);
}

/** 점수 입력 양식 (설정의 항목 이름을 열 제목으로) */
export function downloadTemplate(items, subject = '') {
  const XLSX = getXLSX();
  const header = ['반', '번호', ...items.map((it) => it.name)];
  const aoa = [header, [1, 1], [1, 2], [2, 1]];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 6 }, { wch: 6 }, ...items.map(() => ({ wch: 12 }))];
  const guide = XLSX.utils.aoa_to_sheet([
    ['점수 입력 방법'],
    ['1) 첫 시트의 머리글(반·번호·항목 이름)은 바꾸지 마세요.'],
    ['2) 반마다 한 줄에 학생 한 명씩, 해당 항목의 원점수를 입력하세요.'],
    ['3) 반 열은 1, 2, 3처럼 숫자만 써도 됩니다. 반이 몇 개든 한 시트에 이어서 쓰면 돼요.'],
    ['4) 미응시는 칸을 비워 두세요. 자동으로 0점 처리됩니다.'],
    ['5) 학생이 없는 줄은 지우거나 비워 두세요.'],
    ['6) 항목 이름은 웹 화면의 평가 항목 이름과 같아야 합니다.'],
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '점수');
  XLSX.utils.book_append_sheet(wb, guide, '작성 방법');
  XLSX.writeFile(wb, `점수입력양식${subject ? `_${subject}` : ''}.xlsx`);
}

/** 결과 내보내기 */
export function downloadResults({ state, evaluated, dist, rec }) {
  const XLSX = getXLSX();
  const { items, cuts, grade } = state;
  const finals = finalCuts(items, cuts, grade);
  const keys = boundariesFor(grade);
  const wb = XLSX.utils.book_new();

  // 1) 분할점수
  const s1 = [['구분', ...items.map((it) => `${it.name}(${it.ratio}%, ${it.max}점)`), '최종 분할점수']];
  for (const b of keys)
    s1.push([BOUNDARY_LABEL[b], ...items.map((it) => cuts[it.id]?.[b] ?? ''), finals[b] === null ? '' : round(finals[b], 3)]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s1), '분할점수');

  // 2) 학생별 결과
  if (evaluated) {
    const s2 = [['반', '번호', ...items.map((it) => it.name), '최종점수', '성취도']];
    for (const cls of evaluated)
      for (const st of cls.students)
        s2.push([cls.name, st.no, ...items.map((it) => st.scores[it.id] ?? ''), st.total === null ? '' : round(st.total, 2), st.level ?? '']);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s2), '학생별 결과');
  }

  // 3) 성취도 분석
  if (dist) {
    const lv = levelsFor(grade);
    const head = ['성취도'];
    for (const c of dist.perClass) head.push(`${c.name} 인원`, `${c.name} 비율`);
    head.push('전체 인원', '전체 비율');
    const s3 = [head];
    for (const l of lv) {
      const row = [l];
      for (const c of dist.perClass) row.push(c.counts[l], c.total ? round(c.counts[l] / c.total, 4) : '');
      row.push(dist.overall.counts[l], dist.overall.total ? round(dist.overall.counts[l] / dist.overall.total, 4) : '');
      s3.push(row);
    }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s3), '성취도 분석');
  }

  // 4) 수행 분할점수 추천
  if (rec?.ok) {
    const perf = items.filter((it) => rec.perfIds.includes(it.id));
    const s4 = [['구분', ...perf.map((it) => `${it.name} 추천`), ...perf.map((it) => `${it.name} 급간`), '추천 적용 시 최종 분할점수']];
    for (const r of rec.rows)
      s4.push([BOUNDARY_LABEL[r.boundary], ...perf.map((it) => r.perf[it.id]), ...perf.map((it) => r.gaps[it.id] ?? ''), round(r.final, 3)]);
    s4.push([]);
    s4.push(['A 비율(추천 적용 시)', rec.checks.aRatio === null ? '' : round(rec.checks.aRatio, 4)]);
    if (rec.checks.iCount !== null) s4.push(['I 인원(추천 적용 시)', rec.checks.iCount]);
    s4.push(['실현 가능성', rec.checks.feasible ? '가능' : '불가능(범위 초과)']);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s4), '수행 분할점수 추천');
  }
  const name = `분할점수결과${state.subject ? `_${state.subject}` : ''}.xlsx`;
  XLSX.writeFile(wb, name);
  return name;
}

function round(v, d) {
  const p = 10 ** d;
  return Math.round(v * p) / p;
}
