// 各欄位格式規則：每個規則都是純函式，回傳 null 代表通過，否則回傳錯誤原因。

export type RuleId =
  | 'contains115'
  | 'date'
  | 'fixed115'
  | 'category'
  | 'pc1n106'
  | 'status'
  | 'rate'
  | 'code1152'
  | 'ip';

export interface RuleDef {
  id: RuleId;
  label: string;
  /** 空白儲存格是否視為通過（true = 空白不檢查） */
  allowEmpty: boolean;
  check: (value: string) => string | null;
}

/** 無前導 0 的正整數 */
const POS_INT = /^[1-9]\d*$/;
/** 無前導 0 的非負整數（可單獨為 0） */
const NON_NEG_INT = /^(0|[1-9]\d*)$/;

export function validateContains115(v: string): string | null {
  return v.includes('(115_') ? null : '必須含有「(115_」';
}

export interface Ymd {
  /** 民國年 */
  y: number;
  m?: number;
  d?: number;
}

/** 寬鬆解析日期（允許前導 0、西元年），供日期篩選比對用。 */
export function parseDateLoose(raw: string): Ymd | null {
  const m = raw.trim().match(/^(\d{2,4})[/\-.](\d{1,2})(?:[/\-.](\d{1,2}))?$/);
  if (!m) return null;
  let y = Number(m[1]);
  if (y >= 1912) y -= 1911;
  const mo = Number(m[2]);
  const d = m[3] === undefined ? undefined : Number(m[3]);
  if (y < 1 || mo < 1 || mo > 12) return null;
  if (d !== undefined && (d < 1 || d > 31)) return null;
  return { y, m: mo, d };
}

export function formatRocDate(d: Ymd): string {
  return [d.y, d.m, d.d].filter((x) => x !== undefined).join('/');
}

export function validateDate(v: string): string | null {
  const parts = v.split('/');
  if (parts.length < 1 || parts.length > 3 || parts.some((p) => !/^\d+$/.test(p))) {
    return '格式須為 年/月/日（例：114/7/1）';
  }
  if (parts.some((p) => !POS_INT.test(p))) return '數字不可有前導 0（例：114/7/1）';
  const [y, m, d] = parts.map(Number);
  const yLen = parts[0].length;
  if (yLen === 3) {
    if (y < 100 || y > 199) return '民國年須為 100–199';
  } else if (yLen === 4) {
    if (y < 1912 || y > 2200) return '西元年須為 1912–2200';
  } else {
    return '年份須為民國 3 碼或西元 4 碼';
  }
  if (m !== undefined && (m < 1 || m > 12)) return '月份須為 1–12';
  if (d !== undefined && (d < 1 || d > 31)) return '日期須為 1–31';
  return null;
}

export function validateFixed115(v: string): string | null {
  return v === '115' ? null : '必須為 115';
}

const CATEGORIES = new Set(['4', '5', '10', '15', '17']);
export function validateCategory(v: string): string | null {
  return CATEGORIES.has(v) ? null : '必須為 4、5、10、15 或 17';
}

export function validatePc1n106(v: string): string | null {
  return /^PC1N106\d+$/.test(v) ? null : '須以 PC1N106 開頭，其後接數字';
}

const STATUSES = new Set(['V', '退', '調', '']);
export function validateStatus(v: string): string | null {
  return STATUSES.has(v) ? null : '只能為 V、退、調 或空白';
}

export function validateRate(v: string): string | null {
  const parts = v.split('/');
  if (parts.length > 2) return '格式須為 數字M/數字M 或 單一速率（如 4G）';
  for (const p of parts) {
    const m = p.match(/^(\d+)([KMGT])$/);
    if (!m) return '格式須為 數字M/數字M 或 單一速率（如 4G、6K），單位 K/M/G/T';
    if (!POS_INT.test(m[1])) return '數字不可有前導 0';
  }
  return null;
}

export function validateCode1152(v: string): string | null {
  return /^115[23]\d+$/.test(v) ? null : '須以 1152 或 1153 開頭，其後接數字';
}

export function validateIp(v: string): string | null {
  const parts = v.split('.');
  if (parts.length !== 4 || parts.some((p) => !/^\d+$/.test(p))) return '須為 IPv4（例：192.168.0.1）';
  if (parts.some((p) => !NON_NEG_INT.test(p))) return '數字不可有前導 0';
  if (parts.some((p) => Number(p) > 255)) return '每組須為 0–255';
  return null;
}

export const RULES: Record<RuleId, RuleDef> = {
  contains115: { id: 'contains115', label: '含 (115_', allowEmpty: true, check: validateContains115 },
  date: { id: 'date', label: '年月日', allowEmpty: true, check: validateDate },
  fixed115: { id: 'fixed115', label: '固定值 115', allowEmpty: true, check: validateFixed115 },
  category: { id: 'category', label: '類別 4/5/10/15/17', allowEmpty: true, check: validateCategory },
  pc1n106: { id: 'pc1n106', label: 'PC1N106 編號', allowEmpty: true, check: validatePc1n106 },
  status: { id: 'status', label: '狀態 V/退/調', allowEmpty: true, check: validateStatus },
  rate: { id: 'rate', label: '速率類型', allowEmpty: true, check: validateRate },
  code1152: { id: 'code1152', label: '1152/1153 編號', allowEmpty: true, check: validateCode1152 },
  ip: { id: 'ip', label: 'IP', allowEmpty: true, check: validateIp },
};

/** 全表掃描模式：判斷儲存格「看起來像」哪種格式。 */
export function detectRule(v: string): RuleId | null {
  if (/^\d{1,4}(\.\d{1,4}){2,4}$/.test(v)) return 'ip';
  if (/^\d{2,5}\/\d{1,3}(\/\d{1,3})?$/.test(v)) return 'date';
  if (/^\d+[kmgtKMGT](\/\d+[kmgtKMGT])?$/.test(v)) return 'rate';
  if (/^pc1n/i.test(v)) return 'pc1n106';
  return null;
}
