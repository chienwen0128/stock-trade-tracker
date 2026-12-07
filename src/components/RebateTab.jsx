// ## 頁籤 4：次月/日退佣對帳單
import React from 'react';
import { CalendarClock, Clock, CheckCircle2 } from 'lucide-react';
import { BROKER_BADGE_COLORS, formatCurrency } from '../utils/stockCalc';

export default function RebateTab({
  rebateBatches,
  pendingRebate,
  onTogglePaidStatus,
  onGoToSettings
}) {
  return (
    <div className="space-y-6">
      <div className="bg-gradient-to-r from-amber-500 to-orange-600 rounded-2xl p-6 text-white shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-wider opacity-90 font-semibold">
            多券商分流退佣總覽
          </div>
          <h2 className="text-2xl font-bold mt-1">
            累計待入帳退佣：{formatCurrency(pendingRebate)}
          </h2>
          <p className="text-xs opacity-90 mt-1">
            系統依據各券商設定的折數與「日退／次月指定日退」自動分批計算
          </p>
        </div>
        <button
          onClick={onGoToSettings}
          className="px-4 py-2.5 rounded-xl bg-white/20 hover:bg-white/30 text-xs font-bold self-start sm:self-center"
        >
          管理券商折讓規則
        </button>
      </div>

      {rebateBatches.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-12 border border-slate-200 dark:border-slate-800 text-center">
          <CalendarClock className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold">尚無手續費退佣對帳資料</h3>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {rebateBatches.map((batch) => {
            const brokerColor = BROKER_BADGE_COLORS[batch.broker.color] || BROKER_BADGE_COLORS.red;
            return (
              <div
                key={batch.batchKey}
                className={`bg-white dark:bg-slate-900 rounded-2xl p-5 border shadow-xs ${
                  batch.isPaid
                    ? 'border-emerald-200 dark:border-emerald-900/60 opacity-85'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <span className={`inline-block px-2 py-0.5 rounded text-xs font-bold border mb-1.5 ${brokerColor}`}>
                      {batch.broker.name} ({batch.broker.discountRate}折)
                    </span>
                    <div className="text-base font-bold font-mono">{batch.monthStr} 交易批次</div>
                    <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                      <Clock className="w-3.5 h-3.5 text-amber-500" />
                      預計入帳：<span className="font-semibold text-slate-700 dark:text-slate-300">{batch.payoutDateLabel}</span>
                    </div>
                  </div>

                  <button
                    onClick={() => onTogglePaidStatus(batch.batchKey)}
                    className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold border shrink-0 ${
                      batch.isPaid
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100'
                    }`}
                  >
                    {batch.isPaid ? (
                      <>
                        <CheckCircle2 className="w-4 h-4" /> 已入帳
                      </>
                    ) : (
                      <>
                        <Clock className="w-4 h-4" /> 待入帳
                      </>
                    )}
                  </button>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <span className="text-slate-400 block">總成交金額 ({batch.tradeCount}筆)</span>
                    <span className="text-sm font-bold font-mono mt-0.5 block">{formatCurrency(batch.totalTurnover)}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <span className="text-slate-400 block">未折讓原價手續費</span>
                    <span className="text-sm font-bold font-mono mt-0.5 block">{formatCurrency(batch.totalRawFee)}</span>
                  </div>
                </div>

                <div className="mt-3 p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
                    應退佣金額 (退 {((10 - batch.broker.discountRate) * 10).toFixed(1)}%)
                  </span>
                  <span className="text-xl font-bold font-mono text-amber-600 dark:text-amber-400">
                    +{formatCurrency(batch.totalRebate)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
