// ## 專屬頁籤：完整交易明細查詢（支援當日/近5日/當月/近1月/自訂日期區間，預設近一年 + 單筆編輯）
import React, { useState, useMemo } from 'react';
import {
  Calendar,
  Search,
  Trash2,
  ArrowRightLeft,
  Filter,
  FileText,
  Edit3,
  Check,
  X,
} from 'lucide-react';
import {
  BROKER_BADGE_COLORS,
  formatCurrency,
} from '../utils/stockCalc';

const toYMD = (dateObj) => {
  const offset = dateObj.getTimezoneOffset() * 60000;
  return new Date(dateObj - offset).toISOString().slice(0, 10);
};

export default function HistoryTab({
  enrichedTxs,
  brokers,
  onUpdateTransaction,
  onRequestDelete,
  onQuickDayTradeOffset,
}) {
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
  const [selectedType, setSelectedType] = useState('ALL');
  const [keyword, setKeyword] = useState('');

  // 單筆線上編輯狀態
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({});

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

  const filteredTxs = useMemo(() => {
    const kw = keyword.trim().toUpperCase();
    return enrichedTxs.filter((tx) => {
      const txDate = (tx.tradeTime || '').slice(0, 10);
      if (startDate && txDate < startDate) return false;
      if (endDate && txDate > endDate) return false;
      if (selectedBroker !== 'ALL' && tx.brokerId !== selectedBroker) return false;
      if (selectedType !== 'ALL' && tx.tradeType !== selectedType) return false;
      if (
        kw &&
        !tx.symbol?.toUpperCase().includes(kw) &&
        !tx.name?.toUpperCase().includes(kw)
      ) {
        return false;
      }
      return true;
    });
  }, [enrichedTxs, startDate, endDate, selectedBroker, selectedType, keyword]);

  const summary = useMemo(() => {
    let buyTotal = 0;
    let sellTotal = 0;
    let totalRebate = 0;
    let totalTax = 0;

    filteredTxs.forEach((tx) => {
      if (tx.tradeType === 'BUY') {
        buyTotal += Number(tx.amount || 0);
      } else {
        sellTotal += Number(tx.amount || 0);
      }
      totalRebate += Number(tx.rebate || 0);
      totalTax += Number(tx.tax || 0);
    });

    return { buyTotal, sellTotal, totalRebate, totalTax };
  }, [filteredTxs]);

  const startEdit = (tx) => {
    setEditingId(tx.id);
    setEditForm({
      tradeTime: (tx.tradeTime || '').slice(0, 19),
      tradeType: tx.tradeType,
      brokerId: tx.brokerId,
      price: String(tx.price),
      shares: String(tx.shares),
      note: tx.note || '',
    });
  };

  const saveEdit = async (tx) => {
    if (!onUpdateTransaction) return;
    await onUpdateTransaction(tx.id, {
      tradeTime: editForm.tradeTime,
      tradeType: editForm.tradeType,
      brokerId: editForm.brokerId,
      price: Number(editForm.price),
      shares: Number(editForm.shares),
      note: editForm.note,
    });
    setEditingId(null);
  };

  const getTypeBadge = (type) => {
    switch (type) {
      case 'BUY':
        return <span className="px-2 py-0.5 rounded text-xs font-bold bg-red-100 text-red-700">現股買進</span>;
      case 'SELL':
        return <span className="px-2 py-0.5 rounded text-xs font-bold bg-emerald-100 text-emerald-700">一般賣出</span>;
      case 'DAY_TRADE_SELL':
        return <span className="px-2 py-0.5 rounded text-xs font-bold bg-amber-100 text-amber-800">當沖賣出(先買後賣)</span>;
      case 'SHORT_DAY_TRADE_SELL':
        return <span className="px-2 py-0.5 rounded text-xs font-bold bg-purple-100 text-purple-800">當沖先賣(先賣後買)</span>;
      default:
        return null;
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-red-600" />
            <h2 className="text-base font-bold">完整交易明細查詢</h2>
          </div>
          <span className="text-xs font-bold text-slate-500">
            符合條件：共 <span className="text-red-600 font-mono">{filteredTxs.length}</span> 筆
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

        {/* 日期區間 + 券商 + 方向 + 關鍵字 */}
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
              <option value="BUY">現股買進</option>
              <option value="SELL">一般賣出(波段)</option>
              <option value="DAY_TRADE_SELL">當沖賣出(先買後賣)</option>
              <option value="SHORT_DAY_TRADE_SELL">當沖先賣(先賣後買)</option>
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

        {/* 區間統計彙總 */}
        <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div>
            <span className="text-slate-400 block">區間買進總金額</span>
            <span className="font-bold font-mono text-red-600">{formatCurrency(summary.buyTotal)}</span>
          </div>
          <div>
            <span className="text-slate-400 block">區間賣出總金額</span>
            <span className="font-bold font-mono text-emerald-600">{formatCurrency(summary.sellTotal)}</span>
          </div>
          <div>
            <span className="text-slate-400 block">區間證交稅合計</span>
            <span className="font-bold font-mono">{formatCurrency(summary.totalTax)}</span>
          </div>
          <div>
            <span className="text-slate-400 block">區間預估退佣合計</span>
            <span className="font-bold font-mono text-amber-600">+{formatCurrency(summary.totalRebate)}</span>
          </div>
        </div>
      </div>

      {/* 明細清單 */}
      {filteredTxs.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-12 text-center">
          <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
            此日期區間與篩選條件下無交易紀錄
          </p>
          <p className="text-xs text-slate-400 mt-1">
            可嘗試調整上方的起始/結束日期，或切換「全部券商」與「全部交易類型」。
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredTxs.map((tx) => {
            const badgeColor = BROKER_BADGE_COLORS[tx.broker?.color] || BROKER_BADGE_COLORS.red;
            const isEditing = editingId === tx.id;

            return (
              <div
                key={tx.id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
              >
                {isEditing ? (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between text-xs font-bold text-indigo-600">
                      <span>編輯交易：{tx.symbol} {tx.name}</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => saveEdit(tx)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" /> 儲存重算
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="px-2.5 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center gap-1"
                        >
                          <X className="w-3.5 h-3.5" /> 取消
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                      <input
                        type="datetime-local"
                        step="1"
                        value={editForm.tradeTime}
                        onChange={(e) => setEditForm((p) => ({ ...p, tradeTime: e.target.value }))}
                        className="bg-slate-50 dark:bg-slate-800 border rounded-lg px-2 py-1.5 font-mono"
                      />
                      <select
                        value={editForm.tradeType}
                        onChange={(e) => setEditForm((p) => ({ ...p, tradeType: e.target.value }))}
                        className="bg-slate-50 dark:bg-slate-800 border rounded-lg px-2 py-1.5 font-bold"
                      >
                        <option value="BUY">現股買進</option>
                        <option value="SELL">一般賣出(波段)</option>
                        <option value="DAY_TRADE_SELL">當沖賣出(先買後賣)</option>
                        <option value="SHORT_DAY_TRADE_SELL">當沖先賣(先賣後買)</option>
                      </select>
                      <select
                        value={editForm.brokerId}
                        onChange={(e) => setEditForm((p) => ({ ...p, brokerId: e.target.value }))}
                        className="bg-slate-50 dark:bg-slate-800 border rounded-lg px-2 py-1.5"
                      >
                        {brokers.map((b) => (
                          <option key={b.id} value={b.id}>{b.name}</option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        value={editForm.price}
                        onChange={(e) => setEditForm((p) => ({ ...p, price: e.target.value }))}
                        className="bg-slate-50 dark:bg-slate-800 border rounded-lg px-2 py-1.5 font-mono"
                        placeholder="單價"
                      />
                      <input
                        type="number"
                        value={editForm.shares}
                        onChange={(e) => setEditForm((p) => ({ ...p, shares: e.target.value }))}
                        className="bg-slate-50 dark:bg-slate-800 border rounded-lg px-2 py-1.5 font-mono"
                        placeholder="股數"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        {getTypeBadge(tx.tradeType)}
                        <span className="font-mono font-bold text-sm">{tx.symbol}</span>
                        <span className="text-sm font-bold">{tx.name}</span>
                        <span className={`text-[11px] px-2 py-0.5 rounded border font-medium ${badgeColor}`}>
                          {tx.broker?.name}
                        </span>
                        {tx.note && (
                          <span className="text-[11px] px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                            {tx.note}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 flex items-center gap-3 flex-wrap font-mono">
                        <span>{tx.tradeTime?.replace('T', ' ')}</span>
                        <span>單價：<strong>{tx.price}</strong></span>
                        <span>股數：<strong>{Number(tx.shares).toLocaleString()}</strong></span>
                        <span>價金：<strong>{formatCurrency(tx.amount)}</strong></span>
                        <span className="text-amber-600">退佣：+{formatCurrency(tx.rebate)}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 self-end sm:self-center">
                      {tx.tradeType === 'BUY' && onQuickDayTradeOffset && (
                        <button
                          type="button"
                          onClick={() => onQuickDayTradeOffset(tx)}
                          className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-bold flex items-center gap-1"
                        >
                          <ArrowRightLeft className="w-3.5 h-3.5" />
                          當沖沖銷
                        </button>
                      )}

                      {onUpdateTransaction && (
                        <button
                          type="button"
                          onClick={() => startEdit(tx)}
                          className="p-2 rounded-lg bg-slate-100 hover:bg-indigo-50 text-slate-500 hover:text-indigo-600 transition-colors"
                          title="編輯此筆交易"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onRequestDelete(tx)}
                        className="p-2 rounded-lg bg-slate-100 hover:bg-red-50 text-slate-500 hover:text-red-600 transition-colors"
                        title="刪除此筆交易"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}