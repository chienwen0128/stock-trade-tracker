// ## 頁籤 1：下單表單、即時試算與交易明細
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
  Camera,
  Sparkles,
  Upload,
  X,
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
import { parseStockScreenshotWithGemini } from '../utils/aiVisionImporter';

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
    tradeType: 'BUY',
    price: '',
    buyPrice: '',
    sellPrice: '',
    shares: '1000',
    isEtf: false,
    note: '',
    linkedBuyTxId: null,
  });

  const [masterStocks, setMasterStocks] = useState([]);
  const [searchKeyword, setSearchKeyword] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [showDropdown, setShowDropdown] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const dropdownRef = useRef(null);

  // 📸 AI 影像辨識狀態（透過後端 /api/ocr 安全呼叫，前端無需輸入 API Key）
  const [showOcrPanel, setShowOcrPanel] = useState(false);
  const [ocrMode, setOcrMode] = useState('TRADES'); // 'TRADES' | 'INVENTORY'
  const [ocrBrokerId, setOcrBrokerId] = useState(defaultBrokerId);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrResults, setOcrResults] = useState([]);
  const fileInputRef = useRef(null);

  const isDayTradeMode =
    form.tradeType === 'DAY_TRADE_SELL' || form.tradeType === 'SHORT_DAY_TRADE_SELL';

  useEffect(() => {
    loadAllTwStocks().then((list) => setMasterStocks(list));
  }, []);

  useEffect(() => {
    if (!form.brokerId && brokers.length > 0) {
      setForm((prev) => ({ ...prev, brokerId: brokers[0].id }));
    }
    if (!ocrBrokerId && brokers.length > 0) {
      setOcrBrokerId(brokers[0].id);
    }
  }, [brokers, form.brokerId, ocrBrokerId]);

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

  // 處理截圖上傳或貼上
  const handleProcessImageFile = async (file) => {
    if (!file) return;
    setOcrLoading(true);
    try {
      const items = await parseStockScreenshotWithGemini({
        file,
        importMode: ocrMode,
        masterStocks,
      });
      setOcrResults(items);
    } catch (err) {
      alert(err.message);
    } finally {
      setOcrLoading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  // 支援直接在展開面板時按 Ctrl+V 貼上電腦截圖
  const handlePasteImage = (e) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i++) {
      if (items[i].type.indexOf('image') !== -1) {
        const file = items[i].getAsFile();
        handleProcessImageFile(file);
        break;
      }
    }
  };

  // 編輯辨識出來的單列欄位
  const updateOcrRow = (tempId, field, value) => {
    setOcrResults((prev) =>
      prev.map((row) => (row.tempId === tempId ? { ...row, [field]: value } : row))
    );
  };

  // 批次匯入所有辨識結果
  const handleBatchImportOcr = () => {
    if (ocrResults.length === 0) return;
    const targetBroker = ocrBrokerId || brokers[0]?.id;

    ocrResults.forEach((row) => {
      if (!row.symbol || !row.price || !row.shares) return;
      onAddTransaction({
        brokerId: targetBroker,
        symbol: row.symbol.toUpperCase(),
        name: row.name || row.symbol.toUpperCase(),
        tradeType: row.tradeType,
        price: Number(row.price),
        shares: Number(row.shares),
        isEtf: !!row.isEtf,
        tradeTime: row.tradeTime,
        note: ocrMode === 'INVENTORY' ? '截圖期初庫存建倉' : '截圖智慧匯入',
      });
    });

    setOcrResults([]);
    setShowOcrPanel(false);
  };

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

  const selectedBroker = brokers.find((b) => b.id === form.brokerId) || brokers[0];
  const discountRate = selectedBroker?.discountRate ?? 10;
  const sharesNum = parseInt(form.shares, 10) || 0;

  const singlePriceNum = parseFloat(form.price) || 0;
  const singleAmount = Math.round(singlePriceNum * sharesNum);
  const singleRawFee = calculateRawFee(singlePriceNum, sharesNum, selectedBroker);
  const singleTax = calculateTax(form.tradeType, singlePriceNum, sharesNum, form.isEtf);
  const singleRebate = calculateRebate(singleRawFee, discountRate);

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

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!form.symbol || !sharesNum || !form.brokerId) {
      alert('請完整填寫股票代號/名稱、成交股數與券商帳戶！');
      return;
    }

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

    if (isDayTradeMode) {
      if (isLinkedOffset) {
        onAddTransaction({
          ...basePayload,
          tradeType: 'DAY_TRADE_SELL',
          price: sellPriceNum,
          tradeTime: addSecondsToIso(currentTradeTime, 1),
        });
      } else if (currentTradeType === 'DAY_TRADE_SELL') {
        onAddTransaction({
          ...basePayload,
          tradeType: 'BUY',
          price: buyPriceNum,
          tradeTime: addSecondsToIso(currentTradeTime, 0),
        });
        onAddTransaction({
          ...basePayload,
          tradeType: 'DAY_TRADE_SELL',
          price: sellPriceNum,
          tradeTime: addSecondsToIso(currentTradeTime, 1),
        });
      } else {
        onAddTransaction({
          ...basePayload,
          tradeType: 'SHORT_DAY_TRADE_SELL',
          price: sellPriceNum,
          tradeTime: addSecondsToIso(currentTradeTime, 0),
        });
        onAddTransaction({
          ...basePayload,
          tradeType: 'BUY',
          price: buyPriceNum,
          tradeTime: addSecondsToIso(currentTradeTime, 1),
        });
      }
    } else {
      onAddTransaction({
        ...basePayload,
        tradeType: currentTradeType,
        price: singlePriceNum,
        tradeTime: currentTradeTime,
      });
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
      {/* 📸 AI 影像辨識上傳與核對面板 */}
      {showOcrPanel && (
        <div
          onPaste={handlePasteImage}
          className="bg-indigo-50/70 dark:bg-slate-900 border-2 border-indigo-300 dark:border-indigo-700 rounded-2xl p-5 shadow-md space-y-4"
        >
          <div className="flex items-center justify-between border-b border-indigo-200 dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-indigo-600" />
              <h3 className="text-base font-bold text-indigo-950 dark:text-white">
                AI 影像辨識匯入（券商交易明細 / 現有庫存截圖）
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setShowOcrPanel(false)}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Step 1: 截圖類型 + 匯入券商（完全免填 API Key） */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                截圖內容種類
              </label>
              <select
                value={ocrMode}
                onChange={(e) => setOcrMode(e.target.value)}
                className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold"
              >
                <option value="TRADES">交易明細 / 成交回報截圖</option>
                <option value="INVENTORY">目前庫存 / 持股總覽截圖 (期初建倉)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                歸屬券商帳戶
              </label>
              <select
                value={ocrBrokerId}
                onChange={(e) => setOcrBrokerId(e.target.value)}
                className="w-full bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold"
              >
                {brokers.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.discountRate}折)
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Step 2: 上傳或 Ctrl+V 貼上截圖（含個資裁切隱私提示） */}
          <div className="space-y-3">
            <div className="bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-800 rounded-xl px-3.5 py-2.5 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
              <span className="shrink-0 mt-0.5">🔒</span>
              <div>
                <strong>隱私安全提醒：</strong>
                Google AI Studio 免費層級之傳輸內容可能用於模型改善；上傳對帳單截圖前，
                <span className="underline font-bold text-red-700 dark:text-red-300">
                  建議先將圖片最上方顯示「真實姓名、身分證字號或完整證券帳號」的區域裁切掉，只保留股票代號、價格與股數即可
                </span>
                。
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-between gap-3 bg-white dark:bg-slate-800/60 border border-dashed border-indigo-300 dark:border-slate-700 rounded-xl p-4">
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <p className="font-bold">支援各家券商 App 截圖（三竹、元大、凱基、永豐、富邦等）</p>
                <p className="text-slate-400">
                  可直接點擊右側按鈕選擇照片，或在電腦上截圖後按 <kbd className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-700 rounded border text-[10px]">Ctrl + V</kbd> 直接貼上辨識。
                </p>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={(e) => handleProcessImageFile(e.target.files?.[0])}
                className="hidden"
              />
              <button
                type="button"
                disabled={ocrLoading}
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center gap-2 shrink-0 disabled:opacity-50"
              >
                <Upload className="w-4 h-4" />
                {ocrLoading ? 'AI 正在讀取辨識截圖...' : '上傳截圖開始辨識'}
              </button>
            </div>
          </div>

          {/* Step 3: 辨識結果核對與微調表格 */}
          {ocrResults.length > 0 && (
            <div className="space-y-3 bg-white dark:bg-slate-900 rounded-xl p-4 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-indigo-600">
                  已成功辨識 {ocrResults.length} 筆明細（匯入前可直接在下方修改數字）：
                </span>
                <button
                  type="button"
                  onClick={() => setOcrResults([])}
                  className="text-xs text-slate-400 hover:text-red-500"
                >
                  清除重來
                </button>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-400">
                      <th className="py-2 px-2">時間</th>
                      <th className="py-2 px-2">方向</th>
                      <th className="py-2 px-2">代號</th>
                      <th className="py-2 px-2">名稱</th>
                      <th className="py-2 px-2">成交價</th>
                      <th className="py-2 px-2">股數</th>
                      <th className="py-2 px-2">刪除</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {ocrResults.map((row) => (
                      <tr key={row.tempId}>
                        <td className="py-2 px-1">
                          <input
                            type="datetime-local"
                            value={row.tradeTime}
                            onChange={(e) => updateOcrRow(row.tempId, 'tradeTime', e.target.value)}
                            className="bg-slate-50 dark:bg-slate-800 border rounded px-2 py-1 text-[11px]"
                          />
                        </td>
                        <td className="py-2 px-1">
                          <select
                            value={row.tradeType}
                            onChange={(e) => updateOcrRow(row.tempId, 'tradeType', e.target.value)}
                            className="bg-slate-50 dark:bg-slate-800 border rounded px-2 py-1 text-[11px] font-bold"
                          >
                            <option value="BUY">現股買進</option>
                            <option value="SELL">一般賣出</option>
                            <option value="DAY_TRADE_SELL">當沖賣出</option>
                            <option value="SHORT_DAY_TRADE_SELL">當沖先賣</option>
                          </select>
                        </td>
                        <td className="py-2 px-1">
                          <input
                            type="text"
                            value={row.symbol}
                            onChange={(e) => updateOcrRow(row.tempId, 'symbol', e.target.value)}
                            className="w-16 bg-slate-50 dark:bg-slate-800 border rounded px-2 py-1 font-mono font-bold"
                          />
                        </td>
                        <td className="py-2 px-1">
                          <input
                            type="text"
                            value={row.name}
                            onChange={(e) => updateOcrRow(row.tempId, 'name', e.target.value)}
                            className="w-24 bg-slate-50 dark:bg-slate-800 border rounded px-2 py-1"
                          />
                        </td>
                        <td className="py-2 px-1">
                          <input
                            type="number"
                            step="0.01"
                            value={row.price}
                            onChange={(e) => updateOcrRow(row.tempId, 'price', e.target.value)}
                            className="w-20 bg-slate-50 dark:bg-slate-800 border rounded px-2 py-1 font-mono"
                          />
                        </td>
                        <td className="py-2 px-1">
                          <input
                            type="number"
                            value={row.shares}
                            onChange={(e) => updateOcrRow(row.tempId, 'shares', e.target.value)}
                            className="w-20 bg-slate-50 dark:bg-slate-800 border rounded px-2 py-1 font-mono"
                          />
                        </td>
                        <td className="py-2 px-1">
                          <button
                            type="button"
                            onClick={() =>
                              setOcrResults((prev) => prev.filter((r) => r.tempId !== row.tempId))
                            }
                            className="p-1 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <button
                type="button"
                onClick={handleBatchImportOcr}
                className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-xs"
              >
                確認無誤，一鍵批次匯入這 {ocrResults.length} 筆資料
              </button>
            </div>
          )}
        </div>
      )}

      {/* 原有新增交易表單卡片 */}
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <PlusCircle className="w-5 h-5 text-red-600" />
            <h2 className="text-base font-bold">新增交易委託紀錄</h2>
            {masterStocks.length > 0 && (
              <span className="hidden sm:inline-flex text-[11px] text-emerald-600 dark:text-emerald-400 font-medium items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                已連線台股總表 ({masterStocks.length} 檔)
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowOcrPanel((prev) => !prev)}
            className="px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 text-xs font-bold flex items-center gap-1.5 transition-colors"
          >
            <Camera className="w-3.5 h-3.5" />
            <span>AI 截圖匯入舊帳 / 庫存</span>
          </button>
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
          {isDayTradeMode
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
              請於上方輸入股票代號或名稱，或使用「AI 截圖匯入」快速轉入舊資料。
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