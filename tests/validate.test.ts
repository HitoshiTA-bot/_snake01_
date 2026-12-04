// 執行：npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  validateDate, validateIp, validateRate, validateCategory, validateStatus,
  validatePc1n106, validateCode1152, validateContains115, validateFixed115,
} from '../src/validators';
import { validateWorkbook } from '../src/validate-workbook';
import { checkLocation, locate, normTown, normVill } from '../src/geo';

const ok = (r: string | null) => assert.equal(r, null);
const bad = (r: string | null) => assert.notEqual(r, null);

test('欄位規則', () => {
  ok(validateDate('114/7/1')); bad(validateDate('114/07/01')); ok(validateDate('2025/7/1'));
  bad(validateDate('99/7/1')); bad(validateDate('114/13/1')); bad(validateDate('114/7/32'));
  ok(validateIp('192.168.0.1')); bad(validateIp('192.168.01.1')); bad(validateIp('256.1.1.1')); bad(validateIp('1.2.3'));
  ok(validateRate('60M/20M')); ok(validateRate('4G')); ok(validateRate('6K'));
  bad(validateRate('060M/20M')); bad(validateRate('04G')); bad(validateRate('60m/20m'));
  ok(validateCategory('17')); bad(validateCategory('6'));
  ok(validateStatus('退')); ok(validateStatus('')); bad(validateStatus('X'));
  ok(validatePc1n106('PC1N10612345')); bad(validatePc1n106('PC1N107123'));
  ok(validateCode1152('11531234')); bad(validateCode1152('11541234'));
  ok(validateContains115('ABC(115_01)')); bad(validateContains115('ABC(114_01)'));
  ok(validateFixed115('115')); bad(validateFixed115('114'));
});

test('里名與區名正規化', () => {
  assert.equal(normTown('新北市新店區公所'), '新店區');
  assert.equal(normTown('新店'), '新店區');
  assert.equal(normVill('瓦窯'), '瓦磘里');
  assert.equal(normVill('石[曹]里'), '石曹里');
});

test('地理核對：20 公尺邊界容差', () => {
  // 安和里／下城里界線上的點（距界數公尺）
  const lat = 24.971664, lon = 121.519399;
  assert.ok(locate(lat, lon));
  assert.equal(checkLocation(lat, lon, '新店區', '安和里').villError, null);
  assert.equal(checkLocation(lat, lon, '新店區', '下城里').villError, null);
  assert.notEqual(checkLocation(lat, lon, '新店區', '大坪林里').villError, null);
  // 區錯
  assert.notEqual(checkLocation(lat, lon, '板橋區', '').townError, null);
  // 新北市外（台北 101）
  assert.equal(checkLocation(25.033964, 121.564468, '信義區', '').outside, true);
});

function makeBook(rows: Record<string, unknown>[], sheet = '資料'): XLSX.WorkBook {
  const ws: XLSX.WorkSheet = {};
  let maxR = 2;
  rows.forEach((row, i) => {
    const r = i + 2; // 第 3 列起
    maxR = r;
    for (const [col, v] of Object.entries(row)) {
      ws[`${col}${r + 1}`] = typeof v === 'number' ? { t: 'n', v } : { t: 's', v: String(v) };
    }
  });
  ws['A1'] = { t: 's', v: '標題' };
  ws['!ref'] = `A1:BZ${maxR + 1}`;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheet);
  XLSX.utils.book_append_sheet(wb, { A1: { t: 's', v: 'x' }, A3: { t: 's', v: '1.2.3.04' }, '!ref': 'A1:A3' }, '範本');
  return wb;
}

const good = {
  AK: 'X(115_1)', BN: '114/7/1', BO: 115, BP: 4, BQ: 'PC1N1061', BR: 'R1', BS: 'V', BT: '60M/20M',
  BU: '11521', BV: '10.0.0.1', BW: '11531', BX: '10.0.0.2',
};

test('活頁簿：逐格、跨列、日期篩選、略過工作表', () => {
  const wb = makeBook([
    good,
    { ...good, BN: '114/07/01', BW: '11532', BQ: 'PC1N1062', BR: 'R2', BU: '11522' }, // 日期前導 0
    { ...good, BN: '114/7/2', BW: '11531', BQ: 'PC1N1063', BR: 'R3', BU: '11523' }, // BW 重複
    { ...good, BW: '11534', BR: 'R9', BU: '11521' }, // BQ 同第 3 列但 BR 不同
    { ...good, BW: '11535', BQ: 'PC1N1065', BR: 'R5', BU: '11525', BT: '4G', BX: '10.0.0.9' }, // 4G 但 BX 非 192.168
  ]);
  const res = validateWorkbook(wb, { mode: 'columns' });
  const cells = res.issues.map((i) => i.cell).sort();
  assert.deepEqual(res.sheetsSkipped, ['範本']);
  assert.deepEqual(cells, ['BN4', 'BR6', 'BW5', 'BX7'], JSON.stringify(res.issues, null, 1));

  const byDate = validateWorkbook(wb, { mode: 'columns', date: '2025/7/2' });
  assert.equal(byDate.rowsMatched, 1);
  assert.deepEqual(byDate.issues, []); // 只剩第 5 列，BW 重複對象不在篩選內

  const all = validateWorkbook(wb, { mode: 'columns', date: '114/7/2', ignoreDate: true });
  assert.equal(all.rowsMatched, null);
  assert.equal(all.issues.length, 4);
});

test('活頁簿：地理核對（預設關閉）', () => {
  const wb = makeBook([
    { ...good, AD: '新店區公所', AE: '安和里', AI: 24.971664, AJ: 121.519399 },
    { ...good, BW: '11539', AD: '新店區公所', AE: '大坪林里', AI: 24.971664, AJ: 121.519399 },
  ]);
  assert.equal(validateWorkbook(wb, { mode: 'columns' }).issues.length, 0);
  const res = validateWorkbook(wb, { mode: 'columns', geo: true });
  assert.deepEqual(res.issues.map((i) => i.cell), ['AE4']);
});

test('全表掃描', () => {
  const wb = makeBook([{ C: '192.168.01.1', D: '114/07/01', E: 'hello', F: '4G' }]);
  const res = validateWorkbook(wb, { mode: 'scan' });
  assert.deepEqual(res.issues.map((i) => i.cell).sort(), ['C3', 'D3']);
});
