// ## 頁籤 4：次月/日退佣對帳單
import React, { useState } from 'react';
import {
  CalendarClock,
  Clock,
  CheckCircle2,
  AlertCircle,
  BellRing,
  Eye,
  EyeOff,
} from 'lucide-react';
import { BROKER_BADGE_COLORS, formatCurrency } from '../utils/stockCalc';

export default function RebateTab({
  rebateBatches,
  pendingRebate,
  onTogglePaidStatus,
  onGoToSettings,
}) {
  // 預設不隱藏已入帳，但提供一鍵切換，避免未來一年後畫面過長
  const [hidePaid, setHidePaid] = useState(false);

  // 取得台灣本地今日 YYYY-MM-DD 字串
  const getTodayStr = () => {
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now - offset).toISOString().slice(0, 10);
  };

  const todayStr = getTodayStr();

  // 解析預計入帳日 YYYY-MM-DD（日退類型則不觸發過期紅字）
  const getDueStatus = (batch) => {
    if (batch.isPaid) return null; // 已核對入帳 -> 提醒標籤立刻完全消失
    if (batch.broker?.rebateType === 'daily') return null;

    const match = String(batch.payoutDateLabel || '').match(/(\d{4}-\d{2}-\d{2})/);
    if (!match) return null;

    const payoutDate = match[1];
    if (todayStr === payoutDate) {
      return {
        type: 'today',
        text: '📅 今日預計入帳，請核對銀行交割戶',
        badgeClass:
          'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
        cardRing: 'border-blue-400 dark:border-blue-700 ring-1 ring-blue-400/30',
      };
    }
    if (todayStr > payoutDate) {
      return {
        type: 'overdue',
        text: `⚠️ 已過預計入帳日 (${payoutDate})，尚未核對入帳`,
        badgeClass:
          'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
        cardRing: 'border-red-400 dark:border-red-700 ring-1 ring-red-400/30',
      };
    }
    return null;
  };

  const dueCount = rebateBatches.filter((b) => getDueStatus(b) !== null).length;
  const visibleBatches = hidePaid
    ? rebateBatches.filter((b) => !b.isPaid)
    : rebateBatches;

  return (
    <div className="space-y-6">
      {/* 頂部總覽橫幅 */}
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

      {/* 到期對帳提醒橫幅（僅在有到期或過期未核對批次時出現，全數核對完畢自動消失） */}
      {dueCount > 0 && (
        <div className="bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs text-red-800 dark:text-red-200">
          <BellRing className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 animate-bounce" />
          <span>
            您目前有 <strong>{dueCount} 筆</strong> 退佣批次已達或超過預計入帳日，核對網銀收到款項後請點擊卡片上的「待入帳」切換為已入帳，提醒即會自動解除。
          </span>
        </div>
      )}

      {/* 列表控制列 */}
      {rebateBatches.length > 0 && (
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-slate-500">
            共 {visibleBatches.length} 筆退佣批次
          </span>
          <button
            type="button"
            onClick={() => setHidePaid((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50"
          >
            {hidePaid ? (
              <>
                <Eye className="w-3.5 h-3.5" /> 顯示全部（含已入帳）
              </>
            ) : (
              <>
                <EyeOff className="w-3.5 h-3.5" /> 只看「待入帳」批次
              </>
            )}
          </button>
        </div>
      )}

      {visibleBatches.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-12 border border-slate-200 dark:border-slate-800 text-center">
          <CalendarClock className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold">
            {rebateBatches.length > 0 ? '所有退佣批次皆已核對入帳！' : '尚無手續費退佣對帳資料'}
          </h3>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {visibleBatches.map((batch) => {
            const brokerColor =
              BROKER_BADGE_COLORS[batch.broker.color] || BROKER_BADGE_COLORS.red;
            const dueStatus = getDueStatus(batch);

            return (
              <div
                key={batch.batchKey}
                className={`bg-white dark:bg-slate-900 rounded-2xl p-5 border shadow-xs transition-all ${
                  batch.isPaid
                    ? 'border-emerald-200 dark:border-emerald-900/60 opacity-80'
                    : dueStatus
                    ? dueStatus.cardRing
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                {/* 到期 / 過期提醒標籤（點擊已入帳後自動消失） */}
                {dueStatus && (
                  <div
                    className={`mb-3 px-3 py-1.5 rounded-lg border text-xs font-bold flex items-center gap-1.5 ${dueStatus.badgeClass}`}
                  >
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>{dueStatus.text}</span>
                  </div>
                )}

                <div className="flex items-start justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
                  <div>
                    <span
                      className={`inline-block px-2 py-0.5 rounded text-xs font-bold border mb-1.5 ${brokerColor}`}
                    >
                      {batch.broker.name} ({batch.broker.discountRate}折)
                    </span>
                    <div className="text-base font-bold font-mono">
                      {batch.monthStr} 交易批次
                    </div>
                    <div className="text-xs text-slate-500 flex items-center gap-1 mt-0.5">
                      <Clock className="w-3.5 h-3.5 text-amber-500" />
                      預計入帳：
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {batch.payoutDateLabel}
                      </span>
                    </div>
                  </div>

                  <button
                    onClick={() => onTogglePaidStatus(batch.batchKey)}
                    className={`flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold border shrink-0 transition-colors ${
                      batch.isPaid
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                        : 'bg-amber-50 text-amber-700 border-amber-200 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800'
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
                    <span className="text-slate-400 block">
                      總成交金額 ({batch.tradeCount}筆)
                    </span>
                    <span className="text-sm font-bold font-mono mt-0.5 block">
                      {formatCurrency(batch.totalTurnover)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                    <span className="text-slate-400 block">未折讓原價手續費</span>
                    <span className="text-sm font-bold font-mono mt-0.5 block">
                      {formatCurrency(batch.totalRawFee)}
                    </span>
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