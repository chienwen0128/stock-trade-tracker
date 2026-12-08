// ## 頁籤 3：已實現損益報表（支援當日 / 近5日 / 當月 / 近1月 / 自訂日期區間，預設近一年）
import React, { useState, useMemo } from 'react';
import {
  CheckCircle,
  Calendar,
  Filter,
  Search,
  TrendingUp,
  TrendingDown,
} from 'lucide-react';
import {
  BROKER_BADGE_COLORS,
  formatCurrency,
  getPnLColorClass,
} from '../utils/stockCalc';

const toYMD = (dateObj) => {
  const offset = dateObj.getTimezoneOffset() * 60000;
  return new Date(dateObj - offset).toISOString().slice(0, 10);
};

export default function RealizedTab({
  realizedTrades = [],
  filteredRealized: legacyFiltered,
  pnlMode = 'true',
  brokers = [],
}) {
  // 相容舊版 props：優先使用完整 realizedTrades 進行日期區間篩選
  const sourceList = realizedTrades.length > 0 ? realizedTrades : legacyFiltered || [];

  const todayStr = useMemo(() => toYMD(new Date()), []);
  const oneYearAgoStr = useMemo(() => {
    const d = new Date();
    d.setFullYear(d.getFullYear() - 1);
    return toYMD(d);
  }, []);

  const [preset, setPreset] = useState('TODAY'); // TODAY | LAST_5D | THIS_MONTH | LAST_1M | CUSTOM_1Y | MANUAL
  const [startDate, setStartDate] = useState(oneYearAgoStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [selectedBroker, setSelectedBroker] = useState('ALL');
  const [selectedType, setSelectedType] = useState('ALL'); // ALL | DAYTRADE | SWING
  const [keyword, setKeyword] = useState('');

  // 快速區間切換
  const applyPreset = (type) => {
    setPreset(type);
    const now = new Date();
    const end = toYMD(now);

    if (type === 'TODAY') {
      setStartDate(end);
      setEndDate(end);
    } else if (type === 'LAST_5D') {
      const d = new Date();
      d.setDate(d.getDate() - 4);
      setStartDate(toYMD(d));
      setEndDate(end);
    } else if (type === 'THIS_MONTH') {
      const d = new Date(now.getFullYear(), now.getMonth(), 1);
      setStartDate(toYMD(d));
      setEndDate(end);
    } else if (type === 'LAST_1M') {
      const d = new Date();
      d.setMonth(d.getMonth() - 1);
      setStartDate(toYMD(d));
      setEndDate(end);
    } else if (type === 'CUSTOM_1Y') {
      const d = new Date();
      d.setFullYear(d.getFullYear() - 1);
      setStartDate(toYMD(d));
      setEndDate(end);
    }
  };

  // 依據平倉日期（closeTime）與篩選條件過濾已實現損益
  const filteredList = useMemo(() => {
    const kw = keyword.trim().toUpperCase();
    return sourceList.filter((item) => {
      const closeDate = (item.closeTime || item.tradeTime || '').slice(0, 10);
      if (startDate && closeDate < startDate) return false;
      if (endDate && closeDate > endDate) return false;

      const itemBrokerId = item.broker?.id || item.brokerId;
      if (selectedBroker !== 'ALL' && itemBrokerId !== selectedBroker) return false;

      // 判斷是否為當沖
      const isDt =
        typeof item.isDayTrade === 'boolean'
          ? item.isDayTrade
          : item.tradeType === 'DAY_TRADE_SELL' ||
            item.tradeType === 'SHORT_DAY_TRADE_SELL' ||
            (item.openTime && item.closeTime && item.openTime.slice(0, 10) === item.closeTime.slice(0, 10));

      if (selectedType === 'DAYTRADE' && !isDt) return false;
      if (selectedType === 'SWING' && isDt) return false;

      if (
        kw &&
        !item.symbol?.toUpperCase().includes(kw) &&
        !item.name?.toUpperCase().includes(kw)
      ) {
        return false;
      }

      return true;
    });
  }, [sourceList, startDate, endDate, selectedBroker, selectedType, keyword]);

  // 隨篩選區間即時重算上方四大統計指標
  const periodStats = useMemo(() => {
    let netPnL = 0;
    let totalRebate = 0;
    let winCount = 0;

    filteredList.forEach((item) => {
      const targetPnL = pnlMode === 'true' ? Number(item.truePnL || 0) : Number(item.bookPnL || 0);
      const rebateVal = Number(item.totalRebate ?? item.rebate ?? 0);
      netPnL += targetPnL;
      totalRebate += rebateVal;
      if (targetPnL > 0) winCount += 1;
    });

    const count = filteredList.length;
    const winRate = count > 0 ? (winCount / count) * 100 : 0;

    return { netPnL, totalRebate, winRate, count };
  }, [filteredList, pnlMode]);

  return (
    <div className="space-y-5">
      {/* 篩選與區間控制面板（與交易明細查詢完全一致） */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-5 h-5 text-red-600" />
            <h2 className="text-base font-bold">已實現損益查詢與統計</h2>
          </div>
          <span className="text-xs font-bold text-slate-500">
            區間平倉筆數：共 <span className="text-red-600 font-mono">{periodStats.count}</span> 筆
          </span>
        </div>

        {/* 快速區間按鈕 */}
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500 flex items-center gap-1 mr-1">
            <Calendar className="w-3.5 h-3.5" /> 快速區間：
          </span>
          {[
            { id: 'TODAY', label: '當日 (預設)' },
            { id: 'LAST_5D', label: '近 5 日' },
            { id: 'THIS_MONTH', label: '當月' },
            { id: 'LAST_1M', label: '近 1 月' },
            { id: 'CUSTOM_1Y', label: '近一年' },
          ].map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => applyPreset(btn.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                preset === btn.id
                  ? 'bg-red-600 text-white border-red-600'
                  : 'bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>

        {/* 起始日期 / 結束日期 / 券商帳戶 / 交易方向 / 關鍵字 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] text-slate-400 mb-1">起始日期</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setPreset('MANUAL');
              }}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">結束日期</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setPreset('MANUAL');
              }}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1 flex items-center gap-1">
              <Filter className="w-3 h-3" /> 券商帳戶
            </label>
            <select
              value={selectedBroker}
              onChange={(e) => setSelectedBroker(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold"
            >
              <option value="ALL">全部券商</option>
              {brokers.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1">交易方向</label>
            <select
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold"
            >
              <option value="ALL">全部交易類型</option>
              <option value="DAYTRADE">僅看當沖平倉</option>
              <option value="SWING">僅看波段平倉</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] text-slate-400 mb-1 flex items-center gap-1">
              <Search className="w-3 h-3" /> 股票代號 / 名稱
            </label>
            <input
              type="text"
              placeholder="輸入代號或股名..."
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs"
            />
          </div>
        </div>
      </div>

      {/* 四大動態統計指標卡片 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
          <span className="text-xs text-slate-400 block mb-1">
            {pnlMode === 'true' ? '區間真正已實現淨損益' : '區間帳面已實現損益'}
          </span>
          <span className={`text-xl font-extrabold font-mono ${getPnLColorClass(periodStats.netPnL)}`}>
            {periodStats.netPnL > 0 ? `+${formatCurrency(periodStats.netPnL)}` : formatCurrency(periodStats.netPnL)}
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
          <span className="text-xs text-slate-400 block mb-1">區間平倉退佣總額</span>
          <span className="text-xl font-extrabold font-mono text-amber-500">
            +{formatCurrency(periodStats.totalRebate)}
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
          <span className="text-xs text-slate-400 block mb-1">區間平倉勝率</span>
          <span className="text-xl font-extrabold font-mono text-slate-900 dark:text-white">
            {periodStats.winRate.toFixed(1)}%
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 shadow-xs">
          <span className="text-xs text-slate-400 block mb-1">區間已平倉筆數</span>
          <span className="text-xl font-extrabold font-mono text-slate-900 dark:text-white">
            {periodStats.count} 筆
          </span>
        </div>
      </div>

      {/* 已實現平倉損益明細列表 */}
      {filteredList.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center space-y-1.5">
          <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
            此日期區間與篩選條件下尚無已實現平倉損益紀錄
          </p>
          <p className="text-xs text-slate-400">
            請確認買進與賣出皆已記帳完成，或調整上方的起始/結束日期與篩選條件。
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredList.map((item) => {
            const displayPnL = pnlMode === 'true' ? Number(item.truePnL || 0) : Number(item.bookPnL || 0);
            const rebateVal = Number(item.totalRebate ?? item.rebate ?? 0);
            const badgeColor = BROKER_BADGE_COLORS[item.broker?.color] || BROKER_BADGE_COLORS.red;
            const isDt =
              typeof item.isDayTrade === 'boolean'
                ? item.isDayTrade
                : item.tradeType === 'DAY_TRADE_SELL' ||
                  item.tradeType === 'SHORT_DAY_TRADE_SELL' ||
                  (item.openTime && item.closeTime && item.openTime.slice(0, 10) === item.closeTime.slice(0, 10));

            return (
              <div
                key={item.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-bold ${
                        isDt
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-sky-100 text-sky-800'
                      }`}
                    >
                      {isDt ? '當沖平倉' : '波段平倉'}
                    </span>
                    <span className="font-mono font-bold text-sm">{item.symbol}</span>
                    <span className="text-sm font-bold">{item.name}</span>
                    <span className={`text-[11px] px-2 py-0.5 rounded border font-medium ${badgeColor}`}>
                      {item.broker?.name}
                    </span>
                  </div>

                  <div className="text-xs text-slate-500 flex items-center gap-3 flex-wrap font-mono">
                    <span>平倉日：<strong>{(item.closeTime || '').replace('T', ' ')}</strong></span>
                    <span>股數：<strong>{Number(item.shares).toLocaleString()}</strong></span>
                    <span>買進均價：<strong>{item.buyPrice}</strong></span>
                    <span>賣出均價：<strong>{item.sellPrice}</strong></span>
                    <span className="text-amber-600">雙邊退佣：+{formatCurrency(rebateVal)}</span>
                  </div>
                </div>

                <div className="flex items-center gap-3 self-end sm:self-center">
                  <div className="text-right">
                    <span className="text-[11px] text-slate-400 block">
                      {pnlMode === 'true' ? '真正損益 (含退佣)' : '帳面損益 (未折)'}
                    </span>
                    <span className={`text-base font-extrabold font-mono flex items-center justify-end gap-1 ${getPnLColorClass(displayPnL)}`}>
                      {displayPnL > 0 ? (
                        <TrendingUp className="w-4 h-4" />
                      ) : displayPnL < 0 ? (
                        <TrendingDown className="w-4 h-4" />
                      ) : null}
                      {displayPnL > 0 ? `+${formatCurrency(displayPnL)}` : formatCurrency(displayPnL)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}