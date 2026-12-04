// 讀取 Excel 活頁簿並依規則逐格、跨列、地理核對，回傳所有不符合的儲存格。

import * as XLSX from 'xlsx';
import { RULES, RuleId, detectRule, formatRocDate, parseDateLoose } from './validators';
import { checkLocation } from './geo';

/** 每個工作表的前幾列為標題，不檢查；資料從第 3 列開始。 */
export const HEADER_ROWS = 2;

/** 欄位對應模式：Excel 欄位 → 規則（依欄位位置，與標題文字無關）。 */
export const COLUMN_RULES: Record<string, RuleId> = {
  AK: 'contains115',
  BN: 'date',
  BO: 'fixed115',
  BP: 'category',
  BQ: 'pc1n106',
  BS: 'status',
  BT: 'rate',
  BU: 'code1152',
  BV: 'ip',
  BW: 'code1152',
  BX: 'ip',
  BY: 'ip',
  BZ: 'ip',
};

/** 一律不檢查的工作表。 */
export const SKIP_SHEETS = new Set([
  '刪除',
  '派出所代碼表',
  '複製用-表頭含語法',
  '工作表4',
  '範本',
  '暫存',
  '暫時2',
  '臨時1',
  '臨時2',
]);

/** 日期篩選所看的欄位 */
export const DATE_COLUMN = 'BN';
/** 地理核對所用欄位 */
export const GEO_COLUMNS = { district: 'AD', village: 'AE', lat: 'AI', lon: 'AJ' } as const;

export interface Issue {
  sheet: string;
  cell: string;
  column: string;
  rule: string;
  value: string;
  message: string;
}

export interface ValidateOptions {
  mode: 'columns' | 'scan';
  /** 欄位 → 規則；null 表示不檢查。省略時用 COLUMN_RULES */
  columnRules?: Record<string, RuleId | null>;
  /** 只檢查 BN 等於這一天的列（民國或西元皆可），空白 = 全部 */
  date?: string;
  /** 勾選時忽略 date，檢查全部列 */
  ignoreDate?: boolean;
  /** 啟用新北市地理核對（AI/AJ → AD/AE） */
  geo?: boolean;
}

export interface ValidateResult {
  issues: Issue[];
  sheetsChecked: string[];
  sheetsSkipped: string[];
  /** 有日期篩選時，符合日期的列數 */
  rowsMatched: number | null;
  /** 日期篩選輸入無法解析時的訊息 */
  dateError: string | null;
}

export function readWorkbook(data: ArrayBuffer): XLSX.WorkBook {
  return XLSX.read(data, { type: 'array', cellNF: true, cellDates: false });
}

/** 取出儲存格的文字值。Excel 真正日期（序號）轉成民國 年/月/日（無前導 0）。 */
export function cellText(cell: XLSX.CellObject | undefined): string {
  if (!cell || cell.v === undefined || cell.v === null) return '';
  if (cell.t === 'n' && cell.z && XLSX.SSF.is_date(cell.z)) {
    const d = XLSX.SSF.parse_date_code(cell.v as number);
    if (d) return `${d.y - 1911}/${d.m}/${d.d}`;
  }
  if (cell.t === 'd' && cell.v instanceof Date) {
    const d = cell.v;
    return `${d.getFullYear() - 1911}/${d.getMonth() + 1}/${d.getDate()}`;
  }
  if (cell.t === 'b') return cell.v ? 'TRUE' : 'FALSE';
  return String(cell.v).trim();
}

interface Row {
  r: number; // 0-based
  get(col: string): string;
}

function sameDay(a: ReturnType<typeof parseDateLoose>, b: ReturnType<typeof parseDateLoose>): boolean {
  return !!a && !!b && a.y === b.y && a.m === b.m && a.d === b.d;
}

export function validateWorkbook(wb: XLSX.WorkBook, opts: ValidateOptions): ValidateResult {
  const issues: Issue[] = [];
  const sheetsChecked: string[] = [];
  const sheetsSkipped: string[] = [];
  const colRules = opts.columnRules ?? COLUMN_RULES;

  let target: ReturnType<typeof parseDateLoose> = null;
  let dateError: string | null = null;
  if (opts.mode === 'columns' && !opts.ignoreDate && opts.date?.trim()) {
    target = parseDateLoose(opts.date);
    if (!target || target.d === undefined) dateError = `無法解析日期「${opts.date}」，請輸入如 114/7/1`;
  }
  const filtering = !!target && !dateError;
  let rowsMatched = 0;

  for (const name of wb.SheetNames) {
    if (SKIP_SHEETS.has(name.trim())) {
      sheetsSkipped.push(name);
      continue;
    }
    sheetsChecked.push(name);
    const ws = wb.Sheets[name];
    if (!ws['!ref']) continue;
    const range = XLSX.utils.decode_range(ws['!ref']);
    const add = (r: number, col: string, rule: string, value: string, message: string) =>
      issues.push({ sheet: name, cell: `${col}${r + 1}`, column: col, rule, value, message });

    if (opts.mode === 'scan') {
      for (let r = Math.max(range.s.r, HEADER_ROWS); r <= range.e.r; r++)
        for (let c = range.s.c; c <= range.e.c; c++) {
          const v = cellText(ws[XLSX.utils.encode_cell({ r, c })]);
          const id = v && detectRule(v);
          if (!id) continue;
          const err = RULES[id].check(v);
          if (err) add(r, XLSX.utils.encode_col(c), RULES[id].label, v, err);
        }
      continue;
    }

    // 欄位對應模式
    const rows: Row[] = [];
    for (let r = Math.max(range.s.r, HEADER_ROWS); r <= range.e.r; r++) {
      const get = (col: string) => cellText(ws[`${col}${r + 1}`]);
      if (filtering && !sameDay(parseDateLoose(get(DATE_COLUMN)), target)) continue;
      rows.push({ r, get });
    }
    rowsMatched += rows.length;

    for (const row of rows) {
      // 逐格
      for (const [col, id] of Object.entries(colRules)) {
        if (!id) continue;
        const rule = RULES[id];
        const v = row.get(col);
        if (!v && rule.allowEmpty) continue;
        const err = rule.check(v);
        if (err) add(row.r, col, rule.label, v, err);
      }
      // 逐列跨欄：BT=4G ⇔ BX=192.168.x.x
      const bt = row.get('BT');
      const bx = row.get('BX');
      const bxLan = /^192\.168\.\d{1,3}\.\d{1,3}$/.test(bx);
      if (bt === '4G' && !bxLan) add(row.r, 'BX', '4G/BX', bx, 'BT 為 4G 時，BX 必須為 192.168.x.x');
      else if (bxLan && bt !== '4G') add(row.r, 'BT', '4G/BX', bt, 'BX 為 192.168.x.x 時，BT 必須為 4G');

      if (opts.geo) checkGeo(row, add);
    }

    // 跨列：BW 不可重複
    const seenBw = new Map<string, number>();
    for (const row of rows) {
      const v = row.get('BW');
      if (!v) continue;
      const first = seenBw.get(v);
      if (first === undefined) seenBw.set(v, row.r);
      else add(row.r, 'BW', '不可重複', v, `與第 ${first + 1} 列 BW 重複`);
    }

    // 跨列：BQ／BR／BU 任一相同 → 三欄都要相同
    const keyCols = ['BQ', 'BR', 'BU'];
    const reported = new Set<string>();
    for (const col of keyCols) {
      const firstByValue = new Map<string, Row>();
      for (const row of rows) {
        const v = row.get(col);
        if (!v) continue;
        const first = firstByValue.get(v);
        if (!first) {
          firstByValue.set(v, row);
          continue;
        }
        const diff = keyCols.filter((k) => k !== col && first.get(k) !== row.get(k));
        const pair = `${first.r}:${row.r}`;
        if (diff.length && !reported.has(pair)) {
          reported.add(pair);
          add(
            row.r,
            diff[0],
            '一致性',
            keyCols.map((k) => `${k}=${row.get(k) || '（空白）'}`).join('、'),
            `與第 ${first.r + 1} 列 ${col} 相同，但 ${diff.join('、')} 不同（第 ${first.r + 1} 列：${keyCols
              .map((k) => `${k}=${first.get(k) || '（空白）'}`)
              .join('、')}）`,
          );
        }
      }
    }
  }

  return { issues, sheetsChecked, sheetsSkipped, rowsMatched: filtering ? rowsMatched : null, dateError };
}

function checkGeo(row: Row, add: (r: number, col: string, rule: string, value: string, message: string) => void) {
  const { district, village, lat: latCol, lon: lonCol } = GEO_COLUMNS;
  const latS = row.get(latCol);
  const lonS = row.get(lonCol);
  const lat = Number(latS);
  const lon = Number(lonS);
  if (!latS || !lonS || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
  const ad = row.get(district);
  const ae = row.get(village);
  if (!ad && !ae) return;
  const res = checkLocation(lat, lon, ad, ae);
  if (res.outside) {
    add(row.r, latCol, '地理核對', `${latS}, ${lonS}`, '座標不在新北市範圍內或查無村里');
    return;
  }
  if (res.townError) add(row.r, district, '地理核對', ad, res.townError);
  if (res.villError) add(row.r, village, '地理核對', ae, res.villError);
}

export function issuesToCsv(issues: Issue[]): string {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const lines = [['工作表', '儲存格', '欄位', '格式', '內容', '錯誤原因'].join(',')];
  for (const i of issues) lines.push([i.sheet, i.cell, i.column, i.rule, i.value, i.message].map(esc).join(','));
  return '﻿' + lines.join('\r\n');
}

export { formatRocDate };
