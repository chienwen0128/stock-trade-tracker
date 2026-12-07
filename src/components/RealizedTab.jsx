// ## 頁籤 3：已實現損益報表與勝率統計
import React from 'react';
import { FileSpreadsheet } from 'lucide-react';
import {
  formatCurrency,
  formatNumber,
  getPnLColorClass,
  getPnLBgClass
} from '../utils/stockCalc';

export default function RealizedTab({
  filteredRealized,
  pnlMode,
  summaryStats,
  brokers,
  availableMonths,
  filterBroker,
  setFilterBroker,
  filterMonth,
  setFilterMonth,
  filterType,
  setFilterType
}) {
  const realizedTotal = pnlMode === 'true' ? summaryStats.realizedTrue : summaryStats.realizedBook;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-xs text-slate-500">
            {pnlMode === 'true' ? '真正已實現淨損益' : '帳面已實現損益'}
          </div>
          <div className={`text-xl sm:text-2xl font-bold font-mono mt-1 ${getPnLColorClass(realizedTotal)}`}>
            {realizedTotal > 0 ? `+${formatCurrency(realizedTotal)}` : formatCurrency(realizedTotal)}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-xs text-slate-500">已實現交易退佣總額</div>
          <div className="text-xl sm:text-2xl font-bold font-mono mt-1 text-amber-600">
            +{formatCurrency(summaryStats.realizedRebate)}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-xs text-slate-500">平倉勝率</div>
          <div className="text-xl sm:text-2xl font-bold font-mono mt-1">
            {summaryStats.winRate.toFixed(1)}%
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-xs text-slate-500">已平倉筆數</div>
          <div className="text-xl sm:text-2xl font-bold font-mono mt-1">
            {filteredRealized.length} 筆
          </div>
        </div>
      </div>

      {/* 篩選列 */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 flex flex-wrap gap-2">
        <select
          value={filterBroker}
          onChange={(e) => setFilterBroker(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium"
        >
          <option value="ALL">全部券商</option>
          {brokers.map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </select>
        <select
          value={filterMonth}
          onChange={(e) => setFilterMonth(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium"
        >
          <option value="ALL">全部月份</option>
          {availableMonths.map((m) => (
            <option key={m} value={m}>{m}</option>
          ))}
        </select>
        <select
          value={filterType}
          onChange={(e) => setFilterType(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium"
        >
          <option value="ALL">全部交易類型</option>
          <option value="DAYTRADE">現股當沖 (先買後賣/先賣後買)</option>
          <option value="SWING">波段平倉</option>
        </select>
      </div>

      {filteredRealized.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-12 border border-slate-200 dark:border-slate-800 text-center">
          <FileSpreadsheet className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold">尚無已實現平倉損益紀錄</h3>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <th className="py-3.5 px-4 font-semibold">標的 / 方向 / 券商</th>
                  <th className="py-3.5 px-4 font-semibold">平倉時間</th>
                  <th className="py-3.5 px-4 font-semibold text-right">股數</th>
                  <th className="py-3.5 px-4 font-semibold text-right">買進價 / 賣出價</th>
                  <th className="py-3.5 px-4 font-semibold text-right">預估退佣</th>
                  <th className="py-3.5 px-4 font-semibold text-right">
                    {pnlMode === 'true' ? '真正淨損益' : '帳面損益'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredRealized.map((item) => {
                  const displayPnL = pnlMode === 'true' ? item.truePnL : item.bookPnL;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="py-3.5 px-4">
                        <div className="font-bold flex items-center gap-1.5">
                          <span>{item.symbol} {item.name}</span>
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${
                              item.isDayTrade
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                                : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                            }`}
                          >
                            {item.directionLabel}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">{item.broker.name}</div>
                      </td>
                      <td className="py-3.5 px-4 text-xs font-mono text-slate-500">
                        {item.closeTime.replace('T', ' ')}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono">
                        {formatNumber(item.shares)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs">
                        買 {item.buyPrice} / 賣 {item.sellPrice}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono text-xs text-amber-600 font-semibold">
                        +{formatCurrency(item.totalRebate)}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono">
                        <span className={`inline-block px-2.5 py-1 rounded-lg text-xs font-bold border ${getPnLBgClass(displayPnL)}`}>
                          {displayPnL > 0 ? `+${formatCurrency(displayPnL)}` : formatCurrency(displayPnL)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
