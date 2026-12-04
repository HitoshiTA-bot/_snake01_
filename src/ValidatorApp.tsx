import { useEffect, useMemo, useState } from 'react';
import type { WorkBook } from 'xlsx';
import './validator.css';
import { RULES, RuleId } from './validators';
import {
  COLUMN_RULES,
  ValidateOptions,
  issuesToCsv,
  readWorkbook,
  validateWorkbook,
} from './validate-workbook';
import { BORDER_TOL_M, GEO_SOURCE } from './geo';

const RULE_IDS = Object.keys(RULES) as RuleId[];

export default function ValidatorApp() {
  const [fileName, setFileName] = useState('');
  const [wb, setWb] = useState<WorkBook | null>(null);
  const [loadError, setLoadError] = useState('');
  const [mode, setMode] = useState<ValidateOptions['mode']>('columns');
  const [columnRules, setColumnRules] = useState<Record<string, RuleId | null>>({ ...COLUMN_RULES });
  const [date, setDate] = useState('');
  const [ignoreDate, setIgnoreDate] = useState(false);
  const [geo, setGeo] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [dragging, setDragging] = useState(false);

  async function load(file: File) {
    setFileName(file.name);
    setLoadError('');
    setWb(null);
    try {
      setWb(readWorkbook(await file.arrayBuffer()));
    } catch (e) {
      setLoadError(`無法讀取檔案：${(e as Error).message}`);
    }
  }

  const [result, setResult] = useState<ReturnType<typeof validateWorkbook> | null>(null);
  const [running, setRunning] = useState(false);
  useEffect(() => {
    if (!wb) {
      setResult(null);
      return;
    }
    setRunning(true);
    // 讓「檢查中」先畫出來再跑
    const t = setTimeout(() => {
      setResult(validateWorkbook(wb, { mode, columnRules, date, ignoreDate, geo }));
      setRunning(false);
    }, 10);
    return () => clearTimeout(t);
  }, [wb, mode, columnRules, date, ignoreDate, geo]);

  const csvUrl = useMemo(() => {
    if (!result?.issues.length) return '';
    return URL.createObjectURL(new Blob([issuesToCsv(result.issues)], { type: 'text/csv;charset=utf-8' }));
  }, [result]);
  useEffect(() => () => void (csvUrl && URL.revokeObjectURL(csvUrl)), [csvUrl]);

  return (
    <div className="xv">
      <header>
        <h1>Excel 格式驗證器</h1>
        <p className="muted">檔案只在這台電腦的瀏覽器裡處理，不會上傳到任何伺服器。</p>
      </header>

      <label
        className={`drop${dragging ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const f = e.dataTransfer.files[0];
          if (f) void load(f);
        }}
      >
        <input
          type="file"
          accept=".xlsx,.xlsm,.xls,.csv"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void load(f);
          }}
        />
        <span>{fileName ? `📄 ${fileName}（點此換檔）` : '點此選擇 Excel 檔，或拖曳到這裡'}</span>
      </label>
      {loadError && <p className="error">{loadError}</p>}

      <section className="panel">
        <div className="row">
          <strong>檢查模式</strong>
          <label>
            <input type="radio" checked={mode === 'columns'} onChange={() => setMode('columns')} /> 欄位對應
          </label>
          <label>
            <input type="radio" checked={mode === 'scan'} onChange={() => setMode('scan')} /> 全表掃描
          </label>
        </div>

        {mode === 'columns' && (
          <>
            <div className="row">
              <strong>只檢查日期</strong>
              <input
                type="text"
                placeholder="例：114/7/1（留空＝全部）"
                value={date}
                disabled={ignoreDate}
                onChange={(e) => setDate(e.target.value)}
              />
              <label>
                <input type="checkbox" checked={ignoreDate} onChange={(e) => setIgnoreDate(e.target.checked)} />{' '}
                忽略日期，檢查全部
              </label>
              {result?.rowsMatched != null && <span className="badge">符合 {result.rowsMatched} 列</span>}
            </div>
            {result?.dateError && <p className="error">{result.dateError}</p>}

            <div className="row">
              <label>
                <input type="checkbox" checked={geo} onChange={(e) => setGeo(e.target.checked)} />{' '}
                <strong>啟用地理核對（新北市）</strong>
              </label>
              <span className="muted">
                以 AI 緯度、AJ 經度核對 AD 區公所、AE 村里；界線 {BORDER_TOL_M} 公尺內視為相符（{GEO_SOURCE}）
              </span>
            </div>

            <button className="link" onClick={() => setShowRules((s) => !s)}>
              {showRules ? '▾' : '▸'} 調整各欄規則
            </button>
            {showRules && (
              <div className="rules">
                {Object.keys(COLUMN_RULES).map((col) => (
                  <label key={col}>
                    <span className="col">{col}</span>
                    <select
                      value={columnRules[col] ?? ''}
                      onChange={(e) =>
                        setColumnRules({ ...columnRules, [col]: (e.target.value || null) as RuleId | null })
                      }
                    >
                      <option value="">不檢查</option>
                      {RULE_IDS.map((id) => (
                        <option key={id} value={id}>
                          {RULES[id].label}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <button className="link" onClick={() => setColumnRules({ ...COLUMN_RULES })}>
                  還原預設
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {running && <p className="muted">檢查中…</p>}
      {result && !running && (
        <section>
          <div className="row summary">
            <span className={result.issues.length ? 'bad' : 'good'}>
              {result.issues.length ? `發現 ${result.issues.length} 個問題` : '✅ 沒有發現問題'}
            </span>
            <span className="muted">
              已檢查 {result.sheetsChecked.length} 個工作表
              {result.sheetsSkipped.length > 0 && `，略過：${result.sheetsSkipped.join('、')}`}
            </span>
            {csvUrl && (
              <a className="button" href={csvUrl} download={`${fileName.replace(/\.[^.]+$/, '')}-檢查結果.csv`}>
                匯出 CSV
              </a>
            )}
          </div>
          {result.issues.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>工作表</th>
                    <th>儲存格</th>
                    <th>格式</th>
                    <th>內容</th>
                    <th>錯誤原因</th>
                  </tr>
                </thead>
                <tbody>
                  {result.issues.slice(0, 2000).map((i, k) => (
                    <tr key={k}>
                      <td>{i.sheet}</td>
                      <td className="mono">{i.cell}</td>
                      <td>{i.rule}</td>
                      <td className="mono">{i.value || '（空白）'}</td>
                      <td>{i.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {result.issues.length > 2000 && <p className="muted">只顯示前 2000 筆，完整清單請匯出 CSV。</p>}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
