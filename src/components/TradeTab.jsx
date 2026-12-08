// ## 頁籤 1：下單表單、即時試算與交易明細
import React, { useState, useEffect, useRef } from 'react';
import {
  PlusCircle,
  Trash2,
  ArrowRightLeft,
  Search,
  CheckCircle2,
  Building2,
  Clock,
  Tag,
  Link2,
} from 'lucide-react';
import {
  BROKER_BADGE_COLORS,
  calculateRawFee,
  calculateRebate,
  calculateTax,
  formatCurrency,
  getLocalDateTimeString,
  getPnLColorClass,
} from '../utils/stockCalc';
import { loadAllTwStocks, searchTwStocks } from '../utils/twStockApi';

export default function TradeTab({
  enrichedTxs,
  brokers,
  onAddTransaction,
  onRequestDelete,
  prefillTrade,
  onClearPrefill,
}) {
  const defaultBrokerId = brokers[0]?.id || '';

  const [form, setForm] = useState({
    tradeTime: getLocalDateTimeString(),
    brokerId: defaultBrokerId,
    symbol: '',
    name: '',
    tradeType: 'BUY', // BUY | SELL | DAY_TRADE_SELL | SHORT_DAY_TRADE_SELL
    price: '',
    buyPrice: '',
    sellPrice: '',
    shares: '1000',
    isEtf: false,
    note: '',
    linkedBuyTxId: null, // 若是點擊歷史買單的「當沖沖銷」，記錄該買單 ID 避免重複建立買單
  });

  const [masterStocks, setMasterStocks] = useState([]);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const dropdownRef = useRef(null);

  const isDayTradeMode =
    form.tradeType === 'DAY_TRADE_SELL' || form.tradeType === 'SHORT_DAY_TRADE_SELL';

  useEffect(() => {
    loadAllTwStocks().then((list) => setMasterStocks(list));
  }, []);

  useEffect(() => {
    if (!form.brokerId && brokers.length > 0) {
      setForm((prev) => ({ ...prev, brokerId: brokers[0].id }));
    }
  }, [brokers, form.brokerId]);

  useEffect(() => {
    if (prefillTrade) {
      setForm((prev) => ({
        ...prev,
        ...prefillTrade,
        price: prefillTrade.price || '',
        buyPrice: prefillTrade.buyPrice || '',
        sellPrice: prefillTrade.sellPrice || '',
        linkedBuyTxId: null,
        tradeTime: getLocalDateTimeString(),
      }));
      setSearchKeyword(`${prefillTrade.symbol} ${prefillTrade.name || ''}`.trim());
      if (onClearPrefill) onClearPrefill();
    }
  }, [prefillTrade, onClearPrefill]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleStockInputChange = (val) => {
    setSearchKeyword(val);
    const trimmed = val.trim();

    if (!trimmed) {
      setForm((prev) => ({
        ...prev,
        symbol: '',
        name: '',
        isEtf: false,
        linkedBuyTxId: null,
      }));
      setSuggestions([]);
      setShowDropdown(false);
      return;
    }

    const matched = searchTwStocks(masterStocks, trimmed);
    setSuggestions(matched);
    setShowDropdown(matched.length > 0);

    const exact = matched.find(
      (s) => s.code === trimmed.toUpperCase() || s.name === trimmed
    );
    if (exact) {
      setForm((prev) => ({
        ...prev,
        symbol: exact.code,
        name: exact.name,
        isEtf: exact.isEtf,
      }));
    } else if (/^[0-9A-Za-z]+$/.test(trimmed)) {
      setForm((prev) => ({
        ...prev,
        symbol: trimmed.toUpperCase(),
        isEtf: trimmed.startsWith('00'),
      }));
    } else {
      setForm((prev) => ({ ...prev, name: trimmed }));
    }
  };

  const handleSelectStock = (stock) => {
    setForm((prev) => ({
      ...prev,
      symbol: stock.code,
      name: stock.name,
      isEtf: stock.isEtf,
      linkedBuyTxId: null,
    }));
    setSearchKeyword(`${stock.code} ${stock.name}`);
    setShowDropdown(false);
  };

  // 即時試算
  const selectedBroker = brokers.find((b) => b.id === form.brokerId) || brokers[0];
  const discountRate = selectedBroker?.discountRate ?? 10;
  const sharesNum = parseInt(form.shares, 10) || 0;

  // 單筆模式計算
  const singlePriceNum = parseFloat(form.price) || 0;
  const singleAmount = Math.round(singlePriceNum * sharesNum);
  const singleRawFee = calculateRawFee(singlePriceNum, sharesNum, selectedBroker);
  const singleTax = calculateTax(form.tradeType, singlePriceNum, sharesNum, form.isEtf);
  const singleRebate = calculateRebate(singleRawFee, discountRate);

  // 當沖雙價模式計算
  const buyPriceNum = parseFloat(form.buyPrice) || 0;
  const sellPriceNum = parseFloat(form.sellPrice) || 0;
  const hasBothDayTradePrices = isDayTradeMode && buyPriceNum > 0 && sellPriceNum > 0;

  const dtBuyFee = calculateRawFee(buyPriceNum, sharesNum, selectedBroker);
  const dtSellFee = calculateRawFee(sellPriceNum, sharesNum, selectedBroker);
  const dtTotalRawFee = dtBuyFee + dtSellFee;
  const dtTotalRebate =
    calculateRebate(dtBuyFee, discountRate) + calculateRebate(dtSellFee, discountRate);
  const dtTax = calculateTax(form.tradeType, sellPriceNum, sharesNum, form.isEtf);
  const dtBookPnL = hasBothDayTradePrices
    ? Math.round(sellPriceNum * sharesNum) -
      dtSellFee -
      dtTax -
      (Math.round(buyPriceNum * sharesNum) + dtBuyFee)
    : 0;
  const dtTruePnL = dtBookPnL + dtTotalRebate;

  const addSecondsToIso = (isoStr, sec) => {
    const base = isoStr.length === 16 ? `${isoStr}:00` : isoStr;
    const d = new Date(base);
    if (isNaN(d.getTime())) return isoStr;
    d.setSeconds(d.getSeconds() + sec);
    const offset = d.getTimezoneOffset() * 60000;
    return new Date(d - offset).toISOString().slice(0, 19);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.symbol || !sharesNum || !form.brokerId) {
      alert('請完整填寫股票代號/名稱、成交股數與券商帳戶！');
      return;
    }

    // 1. 驗證必填金額
    if (isDayTradeMode) {
      if (!buyPriceNum || !sellPriceNum) {
        alert('當沖交易請同時填寫「買進成交價」與「賣出成交價」，買賣成對記錄才能精準沖銷庫存！');
        return;
      }
    } else if (!singlePriceNum) {
      alert('請填寫「成交單價」！');
      return;
    }

    const basePayload = {
      brokerId: form.brokerId,
      symbol: form.symbol.toUpperCase(),
      name: form.name || form.symbol.toUpperCase(),
      shares: sharesNum,
      isEtf: !!form.isEtf,
      note: form.note || '',
    };

    const currentTradeType = form.tradeType;
    const currentTradeTime = form.tradeTime;
    const isLinkedOffset = !!form.linkedBuyTxId;

    // 2. 檢查通過後立即清空輸入欄位
    setForm((prev) => ({
      ...prev,
      symbol: '',
      name: '',
      price: '',
      buyPrice: '',
      sellPrice: '',
      isEtf: false,
      note: '',
      linkedBuyTxId: null,
    }));
    setSearchKeyword('');
    setShowDropdown(false);

    // 3. 寫入雲端資料庫
    setSubmitting(true);
    try {
      if (isDayTradeMode) {
        if (isLinkedOffset) {
          // 情況 A：從既有的「現股買進」點擊「當沖沖銷」-> 買單已存在，只需補一筆當沖賣出即可 1:1 沖銷歸零
          await onAddTransaction({
            ...basePayload,
            tradeType: 'DAY_TRADE_SELL',
            price: sellPriceNum,
            tradeTime: addSecondsToIso(currentTradeTime, 1),
          });
        } else if (currentTradeType === 'DAY_TRADE_SELL') {
          // 情況 B：全新「先買後賣」當沖 -> 同時寫入買單 + 賣單，庫存完美歸零
          await Promise.all([
            onAddTransaction({
              ...basePayload,
              tradeType: 'BUY',
              price: buyPriceNum,
              tradeTime: addSecondsToIso(currentTradeTime, 0),
            }),
            onAddTransaction({
              ...basePayload,
              tradeType: 'DAY_TRADE_SELL',
              price: sellPriceNum,
              tradeTime: addSecondsToIso(currentTradeTime, 1),
            }),
          ]);
        } else {
          // 情況 C：全新「先賣後買」當沖 -> 同時寫入先賣單 + 買進回補單，庫存完美歸零
          await Promise.all([
            onAddTransaction({
              ...basePayload,
              tradeType: 'SHORT_DAY_TRADE_SELL',
              price: sellPriceNum,
              tradeTime: addSecondsToIso(currentTradeTime, 0),
            }),
            onAddTransaction({
              ...basePayload,
              tradeType: 'BUY',
              price: buyPriceNum,
              tradeTime: addSecondsToIso(currentTradeTime, 1),
            }),
          ]);
        }
      } else {
        // 情況 D：一般現股買進 / 波段賣出
        await onAddTransaction({
          ...basePayload,
          tradeType: currentTradeType,
          price: singlePriceNum,
          tradeTime: currentTradeTime,
        });
      }
    } catch (err) {
      console.error('寫入交易失敗：', err);
      alert(`寫入雲端失敗：${err.message}`);
    } finally {
      setSubmitting(false);
    }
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
    <div className="space-y-6">
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4"
      >
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
          <h2 className="text-base font-bold flex items-center gap-2">
            <PlusCircle className="w-5 h-5 text-red-600" />
            新增交易委託紀錄
          </h2>
          {masterStocks.length > 0 && (
            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              已連線台股總表 ({masterStocks.length} 檔)
            </span>
          )}
        </div>

        {/* 交易類型四選一 */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {[
            { id: 'BUY', label: '現股買進', active: 'border-red-500 bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300' },
            { id: 'SELL', label: '一般賣出(波段)', active: 'border-emerald-500 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300' },
            { id: 'DAY_TRADE_SELL', label: '當沖賣出(先買後賣)', active: 'border-amber-500 bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300' },
            { id: 'SHORT_DAY_TRADE_SELL', label: '當沖先賣(先賣後買)', active: 'border-purple-500 bg-purple-50 text-purple-800 dark:bg-purple-950/50 dark:text-purple-300' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                setForm((prev) => ({
                  ...prev,
                  tradeType: item.id,
                  linkedBuyTxId: item.id === 'DAY_TRADE_SELL' ? prev.linkedBuyTxId : null,
                }))
              }
              className={`py-2.5 px-2 rounded-xl border text-xs font-bold transition-all ${
                form.tradeType === item.id
                  ? item.active
                  : 'border-slate-200 dark:border-slate-800 text-slate-500 hover:border-slate-300'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* 若是從歷史買單點「當沖沖銷」進來，顯示關聯提示 */}
        {form.linkedBuyTxId && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-xl px-3.5 py-2.5 flex items-center justify-between text-xs text-amber-800 dark:text-amber-300">
            <div className="flex items-center gap-2 font-medium">
              <Link2 className="w-4 h-4 shrink-0" />
              <span>
                已自動帶入原買進單價格（<strong>{form.buyPrice} 元</strong>），送出後將僅補記賣單並直接將該筆庫存沖銷歸零。
              </span>
            </div>
            <button
              type="button"
              onClick={() => setForm((prev) => ({ ...prev, linkedBuyTxId: null }))}
              className="underline font-bold shrink-0 ml-2"
            >
              取消關聯
            </button>
          </div>
        )}

        {/* 成交時間 + 券商帳戶 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-slate-500 mb-1.5 flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" /> 成交時間
            </label>
            <input
              type="datetime-local"
              value={form.tradeTime}
              onChange={(e) => setForm((prev) => ({ ...prev, tradeTime: e.target.value }))}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm"
              required
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 mb-1.5 flex items-center gap-1">
              <Building2 className="w-3.5 h-3.5" /> 交易券商帳戶
            </label>
            <select
              value={form.brokerId}
              onChange={(e) => setForm((prev) => ({ ...prev, brokerId: e.target.value }))}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm"
              required
            >
              {brokers.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}（{b.discountRate}折 / {b.rebateType === 'daily' ? '日退' : `次月${b.payoutDay}日退`}）
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* 台股代號或名稱即時搜尋 + 鎖定標的 */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="relative" ref={dropdownRef}>
            <label className="block text-xs text-slate-500 mb-1.5 flex items-center gap-1">
              <Search className="w-3.5 h-3.5" /> 搜尋台股代號 或 股票名稱
            </label>
            <input
              type="text"
              placeholder="輸入 2330 或 台積電、00878..."
              value={searchKeyword}
              onChange={(e) => handleStockInputChange(e.target.value)}
              onFocus={() => suggestions.length > 0 && setShowDropdown(true)}
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm"
              required
            />

            {showDropdown && (
              <div className="absolute z-30 mt-1.5 w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl max-h-60 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {suggestions.map((item) => (
                  <button
                    key={item.code}
                    type="button"
                    onClick={() => handleSelectStock(item)}
                    className="w-full px-3.5 py-2.5 text-left hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between"
                  >
                    <div>
                      <span className="font-mono font-bold text-red-600 mr-2">{item.code}</span>
                      <span className="text-sm font-medium">{item.name}</span>
                    </div>
                    {item.isEtf && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-100 text-sky-700 font-bold">
                        ETF 0.1%稅
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs text-slate-500 mb-1.5 flex items-center gap-1">
              <Tag className="w-3.5 h-3.5" /> 已鎖定標的與稅率類別
            </label>
            <div className="flex items-center justify-between bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 min-h-[42px]">
              {form.symbol ? (
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold">{form.symbol}</span>
                  <span className="text-sm font-medium">{form.name}</span>
                </div>
              ) : (
                <span className="text-xs text-slate-400">請於左側輸入代號或股名...</span>
              )}

              <label className="flex items-center gap-1.5 text-xs font-medium cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={form.isEtf}
                  onChange={(e) => setForm((prev) => ({ ...prev, isEtf: e.target.checked }))}
                  className="rounded text-red-600"
                />
                <span>ETF (0.1%稅)</span>
              </label>
            </div>
          </div>
        </div>

        {/* 價格與股數區：當沖強制雙價成對記錄 vs 波段單價 */}
        {isDayTradeMode ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-red-600 dark:text-red-400 font-bold mb-1.5">
                買進成交價 (元) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                placeholder="例如：535"
                value={form.buyPrice}
                readOnly={!!form.linkedBuyTxId}
                onChange={(e) => setForm((prev) => ({ ...prev, buyPrice: e.target.value }))}
                className={`w-full border rounded-xl px-3.5 py-2.5 text-sm font-mono ${
                  form.linkedBuyTxId
                    ? 'bg-slate-100 dark:bg-slate-800/60 border-slate-300 text-slate-500 cursor-not-allowed'
                    : 'bg-red-50/40 dark:bg-slate-800 border-red-200 dark:border-slate-700'
                }`}
                required
              />
            </div>
            <div>
              <label className="block text-xs text-emerald-600 dark:text-emerald-400 font-bold mb-1.5">
                賣出成交價 (元) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                placeholder="例如：540"
                value={form.sellPrice}
                onChange={(e) => setForm((prev) => ({ ...prev, sellPrice: e.target.value }))}
                className="w-full bg-emerald-50/40 dark:bg-slate-800 border border-emerald-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-mono"
                required
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1.5">成交股數 (1張=1000股)</label>
              <input
                type="number"
                step="1"
                min="1"
                placeholder="1000"
                value={form.shares}
                onChange={(e) => setForm((prev) => ({ ...prev, shares: e.target.value }))}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-mono"
                required
              />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-slate-500 mb-1.5">成交單價 (元) *</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                placeholder="例如：1050"
                value={form.price}
                onChange={(e) => setForm((prev) => ({ ...prev, price: e.target.value }))}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-mono"
                required
              />
            </div>
            <div>
              <label className="block text-xs text-slate-500 mb-1.5">成交股數 (1張=1000股)</label>
              <input
                type="number"
                step="1"
                min="1"
                placeholder="1000"
                value={form.shares}
                onChange={(e) => setForm((prev) => ({ ...prev, shares: e.target.value }))}
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-mono"
                required
              />
            </div>
          </div>
        )}

        {/* 即時試算摘要：當沖雙價模式 */}
        {hasBothDayTradePrices && sharesNum > 0 && (
          <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
            <div>
              <span className="text-slate-400 block">雙邊手續費 (未折)</span>
              <span className="font-bold font-mono">{formatCurrency(dtTotalRawFee)}</span>
            </div>
            <div>
              <span className="text-slate-400 block">當沖證交稅 (0.15%)</span>
              <span className="font-bold font-mono">{formatCurrency(dtTax)}</span>
            </div>
            <div>
              <span className="text-slate-400 block">雙邊退佣折讓</span>
              <span className="text-amber-600 font-bold font-mono">+{formatCurrency(dtTotalRebate)}</span>
            </div>
            <div>
              <span className="text-slate-400 block">帳面損益 (未折)</span>
              <span className={`font-bold font-mono ${getPnLColorClass(dtBookPnL)}`}>
                {dtBookPnL > 0 ? `+${formatCurrency(dtBookPnL)}` : formatCurrency(dtBookPnL)}
              </span>
            </div>
            <div>
              <span className="text-slate-400 block">扣除退佣真正損益</span>
              <span className={`font-bold font-mono ${getPnLColorClass(dtTruePnL)}`}>
                {dtTruePnL > 0 ? `+${formatCurrency(dtTruePnL)}` : formatCurrency(dtTruePnL)}
              </span>
            </div>
          </div>
        )}

        {/* 即時試算摘要：波段單筆模式 */}
        {!isDayTradeMode && singlePriceNum > 0 && sharesNum > 0 && (
          <div className="bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>
              <span className="text-slate-400 block">成交總價金</span>
              <span className="font-bold font-mono">{formatCurrency(singleAmount)}</span>
            </div>
            <div>
              <span className="text-slate-400 block">帳面手續費 (未折)</span>
              <span className="font-bold font-mono">{formatCurrency(singleRawFee)}</span>
            </div>
            <div>
              <span className="text-slate-400 block">證交稅</span>
              <span className="font-bold font-mono">{formatCurrency(singleTax)}</span>
            </div>
            <div>
              <span className="text-slate-400 block">預估退佣折讓</span>
              <span className="text-amber-600 font-bold font-mono">
                +{formatCurrency(singleRebate)}
              </span>
            </div>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm transition-all shadow-xs disabled:opacity-50"
        >
          {submitting
            ? '正在寫入雲端帳本...'
            : isDayTradeMode
            ? form.linkedBuyTxId
              ? '確認沖銷此筆買單（補記賣單並歸零庫存）'
              : `確認新增成對當沖（${form.tradeType === 'DAY_TRADE_SELL' ? '先買後賣' : '先賣後買'}，買賣成對寫入）`
            : '確認新增此筆交易'}
        </button>
      </form>

      {/* 歷史交易明細列表 */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300">
          近期交易明細（共 {enrichedTxs.length} 筆）
        </h3>

        {enrichedTxs.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
            <p className="text-sm font-bold">目前尚無任何交易紀錄</p>
            <p className="text-xs text-slate-400 mt-1">
              請於上方輸入股票代號或名稱，新增您的第一筆買賣或當沖明細。
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {enrichedTxs.map((tx) => {
              const badgeColor = BROKER_BADGE_COLORS[tx.broker?.color] || BROKER_BADGE_COLORS.red;
              return (
                <div
                  key={tx.id}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      {getTypeBadge(tx.tradeType)}
                      <span className="font-mono font-bold text-sm">{tx.symbol}</span>
                      <span className="text-sm font-bold">{tx.name}</span>
                      <span className={`text-[11px] px-2 py-0.5 rounded border font-medium ${badgeColor}`}>
                        {tx.broker?.name}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 flex items-center gap-3 flex-wrap font-mono">
                      <span>{tx.tradeTime?.replace('T', ' ')}</span>
                      <span>單價：<strong>{tx.price}</strong></span>
                      <span>股數：<strong>{Number(tx.shares).toLocaleString()}</strong></span>
                      <span className="text-amber-600">退佣：+{formatCurrency(tx.rebate)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center">
                    {tx.tradeType === 'BUY' && (
                      <button
                        type="button"
                        onClick={() => {
                          setForm((prev) => ({
                            ...prev,
                            brokerId: tx.brokerId,
                            symbol: tx.symbol,
                            name: tx.name,
                            isEtf: !!tx.isEtf,
                            shares: String(tx.shares),
                            buyPrice: String(tx.price),
                            sellPrice: '',
                            linkedBuyTxId: tx.id,
                            tradeType: 'DAY_TRADE_SELL',
                          }));
                          setSearchKeyword(`${tx.symbol} ${tx.name}`);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-bold flex items-center gap-1"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        當沖沖銷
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
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}