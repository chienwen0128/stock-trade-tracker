// ## 頁籤 1：下單表單、即時試算與交易明細
import React, { useMemo } from 'react';
import {
  PlusCircle,
  X,
  Search,
  FileSpreadsheet,
  ArrowRightLeft,
  Edit3,
  Trash2
} from 'lucide-react';
import {
  DEFAULT_BROKERS,
  POPULAR_STOCKS,
  BROKER_BADGE_COLORS,
  calculateRawFee,
  calculateRebate,
  calculateTax,
  formatCurrency,
  formatNumber
} from '../utils/stockCalc';

const TRADE_TYPE_DISPLAY = {
  BUY: { label: '現股買進', badge: 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300' },
  SELL: { label: '一般賣出', badge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
  DAY_TRADE_SELL: { label: '當沖賣出(先買後賣)', badge: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
  SHORT_DAY_TRADE_SELL: { label: '當沖先賣(先賣後買)', badge: 'bg-purple-100 text-purple-800 dark:bg-purple-950 dark:text-purple-300' }
};

export default function TradeTab({
  brokers,
  form,
  setForm,
  editingTx,
  setEditingTx,
  onSaveTransaction,
  filteredTransactions,
  hasAnyTransactions,
  onLoadSampleData,
  onQuickOffset,
  onDeleteTarget,
  filterBroker,
  setFilterBroker,
  filterMonth,
  setFilterMonth,
  filterType,
  setFilterType,
  searchQuery,
  setSearchQuery,
  availableMonths
}) {
  const selectedBroker = useMemo(() => {
    return brokers.find((b) => b.id === form.brokerId) || brokers[0] || DEFAULT_BROKERS[0];
  }, [brokers, form.brokerId]);

  const previewCalc = useMemo(() => {
    const p = parseFloat(form.price) || 0;
    const s = parseInt(form.shares, 10) || 0;
    const amount = Math.round(p * s);
    const rawFee = calculateRawFee(p, s, selectedBroker);
    const rebate = calculateRebate(rawFee, selectedBroker.discountRate);
    const tax = calculateTax(form.tradeType, p, s, form.isEtf);
    const isBuy = form.tradeType === 'BUY';
    const netAmount = isBuy ? amount + rawFee : amount - rawFee - tax;
    return { amount, rawFee, rebate, tax, netAmount, isBuy };
  }, [form, selectedBroker]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* 左側：新增 / 編輯交易表單 */}
      <div className="lg:col-span-5">
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200 dark:border-slate-800 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold flex items-center gap-2">
              <PlusCircle className="w-5 h-5 text-red-600" />
              {editingTx ? '編輯交易紀錄' : '新增台股交易紀錄'}
            </h2>
            {editingTx && (
              <button
                onClick={() => setEditingTx(null)}
                className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1"
              >
                <X className="w-3.5 h-3.5" /> 取消編輯
              </button>
            )}
          </div>

          <form onSubmit={onSaveTransaction} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                下單證券帳戶（依券商獨立計算庫存與退佣）*
              </label>
              <select
                value={form.brokerId}
                onChange={(e) => setForm((prev) => ({ ...prev, brokerId: e.target.value }))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-semibold focus:ring-2 focus:ring-red-500 focus:outline-none"
              >
                {brokers.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} — {b.discountRate}折 ({b.rebateType === 'daily' ? '日退' : `次月${b.payoutDay}日退`})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                交易方向與當沖類別 *
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, tradeType: 'BUY' }))}
                  className={`p-2.5 rounded-xl border text-left transition-all ${
                    form.tradeType === 'BUY'
                      ? 'bg-red-600 text-white border-red-600 shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="text-xs font-bold">現股買進 (BUY)</div>
                  <div className={`text-[10px] mt-0.5 ${form.tradeType === 'BUY' ? 'text-red-100' : 'text-slate-400'}`}>
                    新倉買進 / 當沖空單回補
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, tradeType: 'SELL' }))}
                  className={`p-2.5 rounded-xl border text-left transition-all ${
                    form.tradeType === 'SELL'
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="text-xs font-bold">一般賣出 (波段)</div>
                  <div className={`text-[10px] mt-0.5 ${form.tradeType === 'SELL' ? 'text-emerald-100' : 'text-slate-400'}`}>
                    沖銷庫存 · 證交稅 0.3%
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, tradeType: 'DAY_TRADE_SELL' }))}
                  className={`p-2.5 rounded-xl border text-left transition-all ${
                    form.tradeType === 'DAY_TRADE_SELL'
                      ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="text-xs font-bold">當沖賣出 (先買後賣)</div>
                  <div className={`text-[10px] mt-0.5 ${form.tradeType === 'DAY_TRADE_SELL' ? 'text-amber-100' : 'text-slate-400'}`}>
                    沖同日買單 · 稅減半 0.15%
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, tradeType: 'SHORT_DAY_TRADE_SELL' }))}
                  className={`p-2.5 rounded-xl border text-left transition-all ${
                    form.tradeType === 'SHORT_DAY_TRADE_SELL'
                      ? 'bg-purple-600 text-white border-purple-600 shadow-xs'
                      : 'bg-slate-50 dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <div className="text-xs font-bold">當沖先賣 (先賣後買)</div>
                  <div className={`text-[10px] mt-0.5 ${form.tradeType === 'SHORT_DAY_TRADE_SELL' ? 'text-purple-100' : 'text-slate-400'}`}>
                    無庫存先放空 · 稅減半 0.15%
                  </div>
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs text-slate-500">熱門標的快選：</span>
                <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.isEtf}
                    onChange={(e) => setForm((prev) => ({ ...prev, isEtf: e.target.checked }))}
                    className="w-3.5 h-3.5 accent-blue-600 rounded"
                  />
                  ETF 商品 (賣出證交稅 0.1%)
                </label>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {POPULAR_STOCKS.map((s) => (
                  <button
                    key={s.code}
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, symbol: s.code, name: s.name, isEtf: s.isEtf }))}
                    className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                      form.symbol === s.code
                        ? 'bg-red-50 border-red-300 text-red-700 dark:bg-red-950/60 dark:border-red-700 dark:text-red-300'
                        : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {s.code} {s.name}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                交易時間 *
              </label>
              <input
                type="datetime-local"
                required
                value={form.tradeTime}
                onChange={(e) => setForm((prev) => ({ ...prev, tradeTime: e.target.value }))}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-red-500 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  股票代號 *
                </label>
                <input
                  type="text"
                  required
                  placeholder="如 2330"
                  value={form.symbol}
                  onChange={(e) => {
                    const val = e.target.value.toUpperCase();
                    const found = POPULAR_STOCKS.find((s) => s.code === val);
                    setForm((prev) => ({
                      ...prev,
                      symbol: val,
                      name: found ? found.name : prev.name,
                      isEtf: found ? found.isEtf : prev.isEtf
                    }));
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono uppercase focus:ring-2 focus:ring-red-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  股票名稱
                </label>
                <input
                  type="text"
                  placeholder="如 台積電"
                  value={form.name}
                  onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-red-500 focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  成交價格 (元) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  placeholder="0.00"
                  value={form.price}
                  onChange={(e) => setForm((prev) => ({ ...prev, price: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono focus:ring-2 focus:ring-red-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  成交股數 *
                </label>
                <input
                  type="number"
                  step="1"
                  min="1"
                  required
                  value={form.shares}
                  onChange={(e) => setForm((prev) => ({ ...prev, shares: e.target.value }))}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono focus:ring-2 focus:ring-red-500 focus:outline-none"
                />
                <div className="flex gap-1 mt-1.5">
                  {[1000, 2000, 5000, 100].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, shares: String(preset) }))}
                      className="px-2 py-0.5 text-[11px] rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                    >
                      {preset >= 1000 ? `${preset / 1000}張` : `${preset}股`}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <input
                type="text"
                placeholder="交易備註（選填）"
                value={form.note}
                onChange={(e) => setForm((prev) => ({ ...prev, note: e.target.value }))}
                className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-red-500 focus:outline-none"
              />
            </div>

            {/* 即時試算卡片 */}
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 space-y-1.5 text-xs">
              <div className="flex justify-between text-slate-500">
                <span>成交總價金：</span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">{formatCurrency(previewCalc.amount)}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>未折讓原價手續費 (0.1425%)：</span>
                <span className="font-mono">{formatCurrency(previewCalc.rawFee)}</span>
              </div>
              {!previewCalc.isBuy && (
                <div className="flex justify-between text-slate-500">
                  <span>
                    證交稅 ({form.isEtf ? '0.1% ETF' : form.tradeType === 'SELL' ? '0.3% 一般' : '0.15% 當沖減半'})：
                  </span>
                  <span className="font-mono">{formatCurrency(previewCalc.tax)}</span>
                </div>
              )}
              <div className="flex justify-between text-amber-600 dark:text-amber-400 font-semibold">
                <span>{selectedBroker.name} 退佣 ({selectedBroker.discountRate}折)：</span>
                <span className="font-mono">+{formatCurrency(previewCalc.rebate)}</span>
              </div>
              <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex justify-between items-center text-sm font-bold">
                <span>{previewCalc.isBuy ? '帳面交割應付：' : '帳面交割實收：'}</span>
                <span className={previewCalc.isBuy ? 'text-red-600' : 'text-emerald-600'}>
                  {formatCurrency(previewCalc.netAmount)}
                </span>
              </div>
            </div>

            <button
              type="submit"
              className="w-full py-3 rounded-xl text-sm font-bold text-white bg-slate-900 hover:bg-slate-800 dark:bg-red-600 dark:hover:bg-red-700 shadow-md transition-all"
            >
              {editingTx ? '儲存修改紀錄' : '確認寫入交易帳本'}
            </button>
          </form>
        </div>
      </div>

      {/* 右側：歷史交易明細 */}
      <div className="lg:col-span-7 space-y-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="搜尋股票代號或名稱..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <select
              value={filterBroker}
              onChange={(e) => setFilterBroker(e.target.value)}
              className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium"
            >
              <option value="ALL">全部券商帳戶</option>
              {brokers.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
            <select
              value={filterMonth}
              onChange={(e) => setFilterMonth(e.target.value)}
              className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium"
            >
              <option value="ALL">全部月份</option>
              {availableMonths.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium"
            >
              <option value="ALL">全部交易類型</option>
              <option value="DAYTRADE">僅看當沖賣出/先賣</option>
              <option value="SWING">僅看一般買賣</option>
            </select>
          </div>
        </div>

        {filteredTransactions.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-10 border border-slate-200 dark:border-slate-800 text-center space-y-3">
            <FileSpreadsheet className="w-10 h-10 text-slate-300 mx-auto" />
            <h3 className="text-base font-bold">尚無符合條件的交易明細</h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              請從左側表單新增交易，或點擊下方按鈕載入包含「多券商」與「先買後賣／先賣後買雙向當沖」的範例資料。
            </p>
            {!hasAnyTransactions && (
              <button
                onClick={onLoadSampleData}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-red-600 text-white hover:bg-red-700"
              >
                <PlusCircle className="w-4 h-4" /> 載入多券商與雙向當沖範例
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredTransactions.map((tx) => {
              const badgeStyle = TRADE_TYPE_DISPLAY[tx.tradeType] || TRADE_TYPE_DISPLAY.BUY;
              const brokerColor = BROKER_BADGE_COLORS[tx.broker.color] || BROKER_BADGE_COLORS.red;
              return (
                <div
                  key={tx.id}
                  className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`px-2 py-0.5 rounded-lg text-xs font-bold ${badgeStyle.badge}`}>
                          {badgeStyle.label}
                        </span>
                        <span className={`px-2 py-0.5 rounded-lg text-[11px] font-medium border ${brokerColor}`}>
                          {tx.broker.name} ({tx.broker.discountRate}折)
                        </span>
                        {tx.isEtf && (
                          <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-blue-100 text-blue-800">
                            ETF
                          </span>
                        )}
                      </div>
                      <div className="font-bold text-base">
                        {tx.symbol} {tx.name}
                        <span className="ml-2 text-xs font-normal font-mono text-slate-400">
                          {tx.tradeTime.replace('T', ' ')}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {tx.tradeType === 'BUY' && (
                        <button
                          onClick={() => onQuickOffset(tx, 'LONG_DT_CLOSE')}
                          className="px-2 py-1 rounded-lg text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 flex items-center gap-1"
                        >
                          <ArrowRightLeft className="w-3 h-3" /> 當沖沖銷
                        </button>
                      )}
                      {tx.tradeType === 'SHORT_DAY_TRADE_SELL' && (
                        <button
                          onClick={() => onQuickOffset(tx, 'SHORT_DT_COVER')}
                          className="px-2 py-1 rounded-lg text-[11px] font-bold bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 flex items-center gap-1"
                        >
                          <ArrowRightLeft className="w-3 h-3" /> 當沖回補
                        </button>
                      )}
                      <button
                        onClick={() => {
                          setEditingTx(tx);
                          setForm({
                            tradeTime: tx.tradeTime,
                            brokerId: tx.broker.id,
                            tradeType: tx.tradeType,
                            isEtf: tx.isEtf || false,
                            symbol: tx.symbol,
                            name: tx.name,
                            price: String(tx.price),
                            shares: String(tx.shares),
                            note: tx.note || ''
                          });
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => onDeleteTarget(tx)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                    <div>
                      <span className="text-slate-400 block">單價 × 股數</span>
                      <span className="font-mono font-semibold">{tx.price} × {formatNumber(tx.shares)}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">成交總價金</span>
                      <span className="font-mono font-semibold">{formatCurrency(tx.amount)}</span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">未折手續費 / 稅</span>
                      <span className="font-mono">
                        {formatCurrency(tx.rawFee)} {tx.tax > 0 ? `/ 稅 ${formatCurrency(tx.tax)}` : ''}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">預估退佣 ({tx.broker.rebateType === 'daily' ? '日退' : '次月'})</span>
                      <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                        +{formatCurrency(tx.rebate)}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
