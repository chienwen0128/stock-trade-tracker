// ## 頁籤 2：多券商未平倉庫存與模擬現價損益
import React from 'react';
import { Layers } from 'lucide-react';
import {
  BROKER_BADGE_COLORS,
  formatCurrency,
  formatNumber,
  getPnLColorClass
} from '../utils/stockCalc';

export default function InventoryTab({
  openPositions,
  pnlMode,
  summaryStats,
  marketPrices,
  onMarketPriceChange
}) {
  const unrealizedTotal = pnlMode === 'true' ? summaryStats.invUnrealizedTrue : summaryStats.invUnrealizedBook;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-xs text-slate-500">
            {pnlMode === 'true' ? '庫存真實總成本 (扣除買進退佣)' : '庫存帳面總成本 (未折讓)'}
          </div>
          <div className="text-2xl font-bold font-mono mt-1">
            {formatCurrency(pnlMode === 'true' ? summaryStats.invTrueCost : summaryStats.invBookCost)}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-xs text-slate-500">預估目前庫存總市值</div>
          <div className="text-2xl font-bold font-mono mt-1">
            {formatCurrency(summaryStats.invMarketVal)}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="text-xs text-slate-500">
            {pnlMode === 'true' ? '真正未實現淨損益' : '帳面未實現損益'}
          </div>
          <div className={`text-2xl font-bold font-mono mt-1 ${getPnLColorClass(unrealizedTotal)}`}>
            {unrealizedTotal > 0 ? `+${formatCurrency(unrealizedTotal)}` : formatCurrency(unrealizedTotal)}
          </div>
        </div>
      </div>

      {openPositions.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-12 border border-slate-200 dark:border-slate-800 text-center">
          <Layers className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold">目前無未平倉現股庫存</h3>
          <p className="text-xs text-slate-500 mt-1">各券商帳戶之庫存皆已沖銷完畢，或尚未建立買進部位。</p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <th className="py-3.5 px-4 font-semibold">股票 / 所屬券商</th>
                  <th className="py-3.5 px-4 font-semibold text-right">持有股數</th>
                  <th className="py-3.5 px-4 font-semibold text-right">
                    {pnlMode === 'true' ? '真實均價' : '帳面均價'}
                  </th>
                  <th className="py-3.5 px-4 font-semibold text-right">模擬現價 (可改)</th>
                  <th className="py-3.5 px-4 font-semibold text-right">預估未實現損益</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {openPositions.map((pos) => {
                  const avgCost = pnlMode === 'true' ? pos.avgTruePrice : pos.avgBookPrice;
                  const totalCost = pnlMode === 'true' ? pos.totalTrueCost : pos.totalRawCost;
                  const unrealized = pnlMode === 'true' ? pos.unrealizedTruePnL : pos.unrealizedBookPnL;
                  const roi = totalCost > 0 ? (unrealized / totalCost) * 100 : 0;
                  const brokerColor = BROKER_BADGE_COLORS[pos.broker.color] || BROKER_BADGE_COLORS.red;

                  return (
                    <tr key={pos.partitionKey} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                      <td className="py-3.5 px-4">
                        <div className="font-bold">{pos.symbol} {pos.name}</div>
                        <span className={`inline-block mt-1 px-2 py-0.5 rounded text-[11px] font-medium border ${brokerColor}`}>
                          {pos.broker.name} ({pos.broker.discountRate}折)
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-medium">
                        {formatNumber(pos.totalShares)} 股
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono">
                        {avgCost.toFixed(2)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <input
                          type="number"
                          step="0.05"
                          value={marketPrices[pos.symbol] ?? pos.currentPrice}
                          onChange={(e) => onMarketPriceChange(pos.symbol, e.target.value)}
                          className="w-24 px-2.5 py-1 text-right font-mono text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                        />
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono">
                        <div className={`font-bold ${getPnLColorClass(unrealized)}`}>
                          {unrealized > 0 ? `+${formatCurrency(unrealized)}` : formatCurrency(unrealized)}
                        </div>
                        <div className={`text-xs ${getPnLColorClass(unrealized)}`}>
                          ({roi > 0 ? `+${roi.toFixed(2)}%` : `${roi.toFixed(2)}%`})
                        </div>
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
