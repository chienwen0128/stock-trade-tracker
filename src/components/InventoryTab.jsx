// ## 頁籤 2：目前庫存總覽（顯示買進交易日 + 自動抓取最新市價預估未實現損益）
import React, { useState, useEffect, useRef } from 'react';
import {
  Briefcase,
  RefreshCw,
  Calendar,
  TrendingUp,
  TrendingDown,
} from 'lucide-react';
import {
  BROKER_BADGE_COLORS,
  formatCurrency,
  getPnLColorClass,
} from '../utils/stockCalc';
import { fetchTwStockRefPrice } from '../utils/twStockApi';

export default function InventoryTab({
  openPositions = [],
  pnlMode = 'true',
  summaryStats = {},
  marketPrices = {},
  onMarketPriceChange,
}) {
  const [refreshingAll, setRefreshingAll] = useState(false);
  const [fetchingSymbol, setFetchingSymbol] = useState({});
  const [lastUpdatedTime, setLastUpdatedTime] = useState('');
  const autoFetchedRef = useRef(false);

  // 取得該筆庫存的買進交易日期（自動相容多種欄位命名）
  const getPositionBuyDate = (pos) => {
    const rawTime =
      pos.buyDate ||
      pos.tradeTime ||
      pos.openTime ||
      pos.firstBuyTime ||
      pos.lots?.[0]?.tradeTime ||
      '';
    if (!rawTime) return '—';
    return rawTime.replace('T', ' ').slice(0, 16);
  };

  // 更新單一股票最新市價
  const handleRefreshSinglePrice = async (symbol) => {
    if (!symbol || !onMarketPriceChange) return;
    setFetchingSymbol((prev) => ({ ...prev, [symbol]: true }));
    try {
      const quote = await fetchTwStockRefPrice(symbol);
      const latest = quote?.lastPrice || quote?.refPrice;
      if (latest) {
        await onMarketPriceChange(symbol, String(latest));
        setLastUpdatedTime(
          new Date().toTimeString().slice(0, 8)
        );
      }
    } finally {
      setFetchingSymbol((prev) => ({ ...prev, [symbol]: false }));
    }
  };

  // 一鍵更新所有庫存股票的目前最新市價
  const handleRefreshAllPrices = async () => {
    if (!openPositions.length || !onMarketPriceChange) return;
    setRefreshingAll(true);
    try {
      const uniqueSymbols = [...new Set(openPositions.map((p) => p.symbol))];
      await Promise.all(
        uniqueSymbols.map(async (sym) => {
          const quote = await fetchTwStockRefPrice(sym);
          const latest = quote?.lastPrice || quote?.refPrice;
          if (latest) {
            await onMarketPriceChange(sym, String(latest));
          }
        })
      );
      setLastUpdatedTime(new Date().toTimeString().slice(0, 8));
    } finally {
      setRefreshingAll(false);
    }
  };

  // 進入「目前庫存」頁籤時，自動幫所有持股抓一次最新市價
  useEffect(() => {
    if (openPositions.length > 0 && !autoFetchedRef.current) {
      autoFetchedRef.current = true;
      handleRefreshAllPrices();
    }
  }, [openPositions.length]);

  const totalCostDisplay =
    pnlMode === 'true' ? summaryStats.invTrueCost : summaryStats.invBookCost;
  const totalUnrealizedDisplay =
    pnlMode === 'true'
      ? summaryStats.invUnrealizedTrue
      : summaryStats.invUnrealizedBook;

  return (
    <div className="space-y-5">
      {/* 上方三大庫存總覽統計卡片 */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <span className="text-xs text-slate-400 block mb-1.5">
            {pnlMode === 'true'
              ? '庫存真實總成本 (扣除買進退佣)'
              : '庫存帳面總成本 (未折讓)'}
          </span>
          <span className="text-2xl font-extrabold font-mono text-slate-900 dark:text-white">
            {formatCurrency(totalCostDisplay || 0)}
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <span className="text-xs text-slate-400 block mb-1.5">
            預估目前庫存總市值
          </span>
          <span className="text-2xl font-extrabold font-mono text-slate-900 dark:text-white">
            {formatCurrency(summaryStats.invMarketVal || 0)}
          </span>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs">
          <span className="text-xs text-slate-400 block mb-1.5">
            {pnlMode === 'true' ? '真正未實現淨損益' : '帳面未實現損益'}
          </span>
          <span
            className={`text-2xl font-extrabold font-mono ${getPnLColorClass(
              totalUnrealizedDisplay || 0
            )}`}
          >
            {(totalUnrealizedDisplay || 0) > 0
              ? `+${formatCurrency(totalUnrealizedDisplay)}`
              : formatCurrency(totalUnrealizedDisplay || 0)}
          </span>
        </div>
      </div>

      {/* 庫存明細卡片 */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
        {/* 工具列：標題與一鍵更新市價按鈕 */}
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Briefcase className="w-4 h-4 text-red-600" />
            <h2 className="text-sm font-bold">
              持有庫存明細（共 {openPositions.length} 檔）
            </h2>
            {lastUpdatedTime && (
              <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono">
                · 已更新市價 ({lastUpdatedTime})
              </span>
            )}
          </div>

          {openPositions.length > 0 && (
            <button
              type="button"
              disabled={refreshingAll}
              onClick={handleRefreshAllPrices}
              className="px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-bold flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${refreshingAll ? 'animate-spin' : ''}`}
              />
              <span>{refreshingAll ? '正在抓取最新市價...' : '一鍵更新全部市價'}</span>
            </button>
          )}
        </div>

        {openPositions.length === 0 ? (
          <div className="p-12 text-center space-y-1.5">
            <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
              目前尚無未平倉波段庫存
            </p>
            <p className="text-xs text-slate-400">
              當您新增「現股買進」且尚未賣出平倉時，持股與即時未實現損益將自動顯示於此。
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-[11px] font-bold text-slate-400 bg-slate-50/60 dark:bg-slate-800/40">
                  <th className="py-3 px-4">股票 / 所屬券商</th>
                  <th className="py-3 px-3">買進交易日</th>
                  <th className="py-3 px-3 text-right">持有股數</th>
                  <th className="py-3 px-3 text-right">
                    {pnlMode === 'true' ? '真實均價' : '買進均價'}
                  </th>
                  <th className="py-3 px-4 text-center">目前市價 (可微調)</th>
                  <th className="py-3 px-4 text-right">預估未實現損益</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {openPositions.map((pos) => {
                  const badgeColor =
                    BROKER_BADGE_COLORS[pos.broker?.color] ||
                    BROKER_BADGE_COLORS.red;
                  const avgCost =
                    pnlMode === 'true'
                      ? pos.trueAvgCost ?? pos.avgTrueCost ?? pos.avgCost
                      : pos.rawAvgCost ?? pos.avgRawCost ?? pos.avgCost;
                  const unrealizedPnL =
                    pnlMode === 'true'
                      ? pos.unrealizedTruePnL
                      : pos.unrealizedBookPnL;
                  const totalCost =
                    pnlMode === 'true' ? pos.totalTrueCost : pos.totalRawCost;
                  const roiPct =
                    totalCost > 0 ? (unrealizedPnL / totalCost) * 100 : 0;

                  const currentInputPrice =
                    marketPrices[pos.symbol] !== undefined
                      ? marketPrices[pos.symbol]
                      : pos.currentPrice || '';

                  const isSingleLoading = !!fetchingSymbol[pos.symbol];

                  return (
                    <tr
                      key={pos.id || `${pos.broker?.id}_${pos.symbol}`}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                    >
                      {/* 股票名稱與券商 */}
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900 dark:text-white">
                          <span className="font-mono mr-1.5">{pos.symbol}</span>
                          <span>{pos.name}</span>
                        </div>
                        <span
                          className={`inline-block mt-1 text-[11px] px-2 py-0.5 rounded border font-medium ${badgeColor}`}
                        >
                          {pos.broker?.name} ({pos.broker?.discountRate}折)
                        </span>
                      </td>

                      {/* 買進交易日 */}
                      <td className="py-3.5 px-3">
                        <div className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg">
                          <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span>{getPositionBuyDate(pos)}</span>
                        </div>
                      </td>

                      {/* 持有股數 */}
                      <td className="py-3.5 px-3 text-right font-mono font-bold">
                        {Number(pos.shares).toLocaleString()} 股
                      </td>

                      {/* 真實均價 */}
                      <td className="py-3.5 px-3 text-right font-mono font-bold text-slate-700 dark:text-slate-200">
                        {Number(avgCost || 0).toFixed(2)}
                      </td>

                      {/* 目前市價（自動抓價 + 單檔重抓 + 可手動微調） */}
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-center gap-1.5">
                          <input
                            type="number"
                            step="0.01"
                            placeholder="市價"
                            value={currentInputPrice}
                            onChange={(e) =>
                              onMarketPriceChange &&
                              onMarketPriceChange(pos.symbol, e.target.value)
                            }
                            className="w-24 text-center font-mono font-bold text-sm bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-2.5 py-1.5 focus:outline-none focus:border-red-500"
                          />
                          <button
                            type="button"
                            disabled={isSingleLoading}
                            onClick={() => handleRefreshSinglePrice(pos.symbol)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-red-50 dark:bg-slate-800 text-slate-500 hover:text-red-600 transition-colors"
                            title="重新抓取此檔最新成交市價"
                          >
                            <RefreshCw
                              className={`w-3.5 h-3.5 ${
                                isSingleLoading ? 'animate-spin text-red-600' : ''
                              }`}
                            />
                          </button>
                        </div>
                      </td>

                      {/* 預估未實現損益 */}
                      <td className="py-3.5 px-4 text-right font-mono">
                        <div
                          className={`font-extrabold text-sm flex items-center justify-end gap-1 ${getPnLColorClass(
                            unrealizedPnL || 0
                          )}`}
                        >
                          {unrealizedPnL > 0 ? (
                            <TrendingUp className="w-3.5 h-3.5" />
                          ) : unrealizedPnL < 0 ? (
                            <TrendingDown className="w-3.5 h-3.5" />
                          ) : null}
                          <span>
                            {unrealizedPnL > 0
                              ? `+${formatCurrency(unrealizedPnL)}`
                              : formatCurrency(unrealizedPnL || 0)}
                          </span>
                        </div>
                        <div
                          className={`text-[11px] font-bold ${getPnLColorClass(
                            unrealizedPnL || 0
                          )}`}
                        >
                          ({roiPct > 0 ? `+${roiPct.toFixed(2)}%` : `${roiPct.toFixed(2)}%`})
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}