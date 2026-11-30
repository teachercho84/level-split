import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseSheets, readScoreFile } from '../js/io.js';
import { exampleItems } from './helpers.mjs';

// vendor 파일은 UMD(CommonJS) 형식이라 type:module 환경에서는 직접 평가해서 불러온다
const mod = { exports: {} };
new Function('module', 'exports', readFileSync(new URL('../vendor/xlsx.full.min.js', import.meta.url), 'utf8')).call(
  mod.exports, mod, mod.exports,
);
const XLSX = mod.exports;
globalThis.XLSX = XLSX;

const H = ['반', '번호', '1차 지필', '2차 지필', '수행1'];

test('한 시트에 반 열이 있으면 반별로 나눈다 (숫자 반 → "N반")', () => {
  const rows = [H, [1, 1, 13.2, 13.2, 90], [1, 2, 19.4, 19.4, 100], [2, 1, 22.6, 22.6, 86]];
  const r = parseSheets([{ name: '점수', rows }], exampleItems);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.classes.map((c) => [c.name, c.students.length]), [['1반', 2], ['2반', 1]]);
  assert.deepEqual(r.classes[0].students[0], { no: 1, scores: { p1: 13.2, p2: 13.2, f1: 90 } });
});

test('반 열이 없으면 시트 이름이 반 이름, 번호 열이 없으면 자동 번호', () => {
  const rows = [['1차 지필', '2차 지필', '수행1'], [10, 20, 30], [null, null, null], [40, 50, 60]];
  const r = parseSheets([{ name: '3반', rows }, { name: '2반', rows }], exampleItems);
  assert.deepEqual(r.classes.map((c) => c.name), ['3반', '2반']);
  assert.equal(r.classes[0].students.length, 2); // 빈 줄은 학생 없음
  assert.equal(r.classes[0].students[1].no, 2);
});

test('빈칸은 null(미응시=0점), 일부만 입력해도 학생으로 인정', () => {
  const rows = [H, [1, 1, 50, null, null]];
  const r = parseSheets([{ name: 's', rows }], exampleItems);
  assert.deepEqual(r.classes[0].students[0].scores, { p1: 50, p2: null, f1: null });
});

test('항목 열이 없거나 점수가 배점 초과/음수면 오류, 숫자 아닌 값은 경고', () => {
  const miss = parseSheets([{ name: 's', rows: [['반', '번호', '1차 지필', '2차 지필'], [1, 1, 1, 2]] }], exampleItems);
  assert.match(miss.errors[0], /수행1/);
  const bad = parseSheets([{ name: 's', rows: [H, [1, 1, 101, 5, 5], [1, 2, -1, 5, 5]] }], exampleItems);
  assert.equal(bad.errors.length, 2);
  assert.match(bad.errors[0], /s!C2/);
  const txt = parseSheets([{ name: 's', rows: [H, [1, 1, '결시', 5, 5]] }], exampleItems);
  assert.deepEqual(txt.errors, []);
  assert.equal(txt.warnings.length, 1);
  assert.equal(txt.classes[0].students[0].scores.p1, null);
});

test('머리글이 없는 파일은 안내 오류', () => {
  const r = parseSheets([{ name: 's', rows: [['a', 'b'], [1, 2]] }], exampleItems);
  assert.match(r.errors[0], /머리글/);
});

test('항목 이름의 공백·줄바꿈 차이는 무시', () => {
  const rows = [['반', '1차\n지필', '2차 지필 ', '수행 1'.replace(' ', '')], [1, 1, 2, 3]];
  const r = parseSheets([{ name: 's', rows }], exampleItems);
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.classes[0].students[0].scores, { p1: 1, p2: 2, f1: 3 });
});

test('SheetJS 왕복: xlsx와 csv 파일을 실제로 읽는다', async () => {
  const aoa = [H, [1, 1, 13.2, 13.2, 90], [1, 2, 19.4, 19.4, 100], [2, 1, 22.6, 22.6, 86]];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '점수');
  const xlsxBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const fileX = { arrayBuffer: async () => xlsxBuf };
  const rx = await readScoreFile(fileX, exampleItems);
  assert.deepEqual(rx.errors, []);
  assert.equal(rx.classes.length, 2);

  const csv = '반,번호,1차 지필,2차 지필,수행1\n1,1,13.2,13.2,90\n1,2,19.4,19.4,100\n2,1,22.6,22.6,86\n';
  const csvBuf = new TextEncoder().encode(csv).buffer;
  const rc = await readScoreFile({ arrayBuffer: async () => csvBuf }, exampleItems);
  assert.deepEqual(rc.errors, []);
  assert.deepEqual(rc.classes.map((c) => c.students.length), [2, 1]);
});

test('CSV: UTF-8(BOM 포함)과 한국어 엑셀 기본 cp949 모두 읽는다', async () => {
  const csv = '반,번호,1차 지필,2차 지필,수행1\r\n1,1,13.2,13.2,90\r\n';
  const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(csv)]).buffer;
  const r1 = await readScoreFile({ arrayBuffer: async () => bom }, exampleItems);
  assert.deepEqual(r1.errors, []);
  assert.equal(r1.classes[0].students.length, 1);

  // cp949 인코딩 바이트 (TextEncoder는 euc-kr 인코딩을 지원하지 않으므로 헤더를 직접 구성)
  const enc = { 반: [0xb9, 0xdd], 번호: [0xb9, 0xf8, 0xc8, 0xa3], '1차 지필': [0x31, 0xc2, 0xf7, 0x20, 0xc1, 0xf6, 0xc7, 0xca], '2차 지필': [0x32, 0xc2, 0xf7, 0x20, 0xc1, 0xf6, 0xc7, 0xca], 수행1: [0xbc, 0xf6, 0xc7, 0xe0, 0x31] };
  const head = [...enc['반'], 0x2c, ...enc['번호'], 0x2c, ...enc['1차 지필'], 0x2c, ...enc['2차 지필'], 0x2c, ...enc['수행1'], 0x0d, 0x0a];
  const body = [...new TextEncoder().encode('1,1,13.2,13.2,90\r\n')];
  const r2 = await readScoreFile({ arrayBuffer: async () => new Uint8Array([...head, ...body]).buffer }, exampleItems);
  assert.deepEqual(r2.errors, []);
  assert.equal(r2.classes[0].students[0].scores.f1, 90);
});
