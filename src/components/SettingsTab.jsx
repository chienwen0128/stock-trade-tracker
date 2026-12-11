// ## 頁籤 5：多券商管理、安全規則與 CSV 匯出
// ## 新增「管理員審核放行 & 徹底註銷清空資料」面板 + 「券商排序 & 設為預設」
import React, { useState, useEffect } from 'react';
import {
  Building2, Edit3, Trash2, ShieldCheck, Check, Copy, Download, LogOut, Users, UserCheck, UserX,
  ArrowUp, ArrowDown, Star, RefreshCw, KeyRound, Link2
} from 'lucide-react';
import { BROKER_BADGE_COLORS } from '../utils/stockCalc';


const FIRESTORE_RULES_SNIPPET = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // 1. 註冊名冊：登入者可建立/讀取自己名冊；管理員可讀寫與刪除所有人名冊
    match /artifacts/{appId}/registry/{userId} {
      allow read, create: if request.auth != null && request.auth.uid == userId;
      allow read, write, delete: if request.auth != null && request.auth.token.email == 'dark01520@gmail.com';
    }
    // 2. 個人交易與券商資料：僅限該 UID 本人 (且已放行) 可讀寫；管理員在執行註銷時可刪除該路徑下所有資料
    match /artifacts/{appId}/users/{userId}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == userId
        && get(/databases/$(database)/documents/artifacts/$(appId)/registry/$(userId)).data.status == 'approved';
      allow read, delete: if request.auth != null && request.auth.token.email == 'dark01520@gmail.com';
    }
  }
}`;

export default function SettingsTab({
  user, isAdmin, maxUsers, allMembers, onApproveMember, onRevokeAndPurgeMember, brokers,
  onSaveBrokers, enrichedTxs, onLogout, showToast, syncConfig, onGenerateSyncToken, onSaveGasUrl
}) {
  const [editingBroker, setEditingBroker] = useState(null);
  const [copiedRules, setCopiedRules] = useState(false);
  const [purgeConfirmTarget, setPurgeConfirmTarget] = useState(null);
  const [brokerForm, setBrokerForm] = useState({
    name: '',
    discountRate: '2.8',
    rebateType: 'next_month',
    payoutDay: '15',
    minFeeRegular: '20',
    minFeeOddLot: '1',
    color: 'amber',
  });

  const [gasUrlInput, setGasUrlInput] = useState(syncConfig?.gasWebAppUrl || '');

  useEffect(() => {
    setGasUrlInput(syncConfig?.gasWebAppUrl || '');
  }, [syncConfig?.gasWebAppUrl]);


  const handleSaveBroker = async (e) => {
    e.preventDefault();
    if (!brokerForm.name.trim()) return;

    const newBrokerObj = {
      id: editingBroker ? editingBroker.id : `broker_${Date.now()}`,
      name: brokerForm.name.trim(),
      discountRate: parseFloat(brokerForm.discountRate) || 2.8,
      rebateType: brokerForm.rebateType,
      payoutDay: Math.min(28, Math.max(1, parseInt(brokerForm.payoutDay, 10) || 15)),
      minFeeRegular: Math.max(0, parseInt(brokerForm.minFeeRegular, 10) || 20),
      minFeeOddLot: Math.max(0, parseInt(brokerForm.minFeeOddLot, 10) || 1),
      color: brokerForm.color || 'red',
      isDefault: editingBroker ? !!editingBroker.isDefault : brokers.length === 0,
    };

    const updatedBrokers = editingBroker
      ? brokers.map((b) => (b.id === editingBroker.id ? newBrokerObj : b))
      : [...brokers, newBrokerObj];

    await onSaveBrokers(updatedBrokers, editingBroker ? '券商設定已更新' : '已新增券商帳戶');
    setEditingBroker(null);
    setBrokerForm({
      name: '',
      discountRate: '2.8',
      rebateType: 'next_month',
      payoutDay: '15',
      minFeeRegular: '20',
      minFeeOddLot: '1',
      color: 'purple',
    });
  };

  const handleDeleteBroker = async (brokerId) => {
    if (brokers.length <= 1) {
      showToast('至少需保留一組券商帳戶', 'error');
      return;
    }
    const targetWasDefault = brokers.find((b) => b.id === brokerId)?.isDefault;
    const updated = brokers.filter((b) => b.id !== brokerId);
    if (targetWasDefault && updated.length > 0) {
      updated[0] = { ...updated[0], isDefault: true };
    }
    await onSaveBrokers(updated, '已移除該券商帳戶');
  };

  // 調整券商順序（direction: -1 為上移, +1 為下移）
  const handleMoveBroker = (index, direction) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= brokers.length) return;

    const updated = [...brokers];
    const [movedItem] = updated.splice(index, 1);
    updated.splice(targetIndex, 0, movedItem);
    onSaveBrokers(updated, '已更新券商顯示順序');
  };

  // 設定某家券商為「預設券商」（並自動將其移至第一順位）
  const handleSetDefaultBroker = (targetId) => {
    const updated = brokers.map((b) => ({
      ...b,
      isDefault: b.id === targetId,
    }));
    updated.sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0));
    const targetName = updated.find((b) => b.id === targetId)?.name || '';
    onSaveBrokers(updated, `已將「${targetName}」設為預設券商`);
  };

  const handleCopyRules = () => {
    navigator.clipboard.writeText(FIRESTORE_RULES_SNIPPET);
    setCopiedRules(true);
    showToast('已複製新版 Firestore 安全隔離規則');
    setTimeout(() => setCopiedRules(false), 2500);
  };

  const handleExportCSV = () => {
    const headers = [
      '交易時間', '交易券商', '券商折數', '交易方向', '商品類別',
      '股票代號', '股票名稱', '成交價', '股數', '成交價金',
      '未折讓手續費', '證交稅', '預估退佣', '預計入帳日', '備註',
    ];
    const typeLabelMap = {
      BUY: '現股買進',
      SELL: '一般賣出',
      DAY_TRADE_SELL: '當沖賣出(先買後賣)',
      SHORT_DAY_TRADE_SELL: '當沖先賣(先賣後買)',
    };
    const rows = enrichedTxs.map((tx) => [
      tx.tradeTime.replace('T', ' '),
      tx.broker.name,
      `${tx.broker.discountRate}折`,
      typeLabelMap[tx.tradeType] || tx.tradeType,
      tx.isEtf ? 'ETF' : '一般股票',
      tx.symbol,
      tx.name,
      tx.price,
      tx.shares,
      tx.amount,
      tx.rawFee,
      tx.tax,
      tx.rebate,
      tx.payoutDateLabel,
      `"${(tx.note || '').replace(/"/g, '""')}"`,
    ]);
    const csvContent = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `台股多券商當沖與退佣明細_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('已匯出 CSV 報表');
  };

  const hasExplicitDefault = brokers.some((b) => b.isDefault);

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {/* 註銷並清空成員資料確認 Modal */}
      {purgeConfirmTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-red-300 dark:border-red-800">
            <h3 className="text-lg font-bold text-red-600 flex items-center gap-2">
              <UserX className="w-5 h-5" />
              確定要註銷並徹底清空此帳號？
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              您即將註銷成員 <span className="font-bold text-slate-900 dark:text-white">{purgeConfirmTarget.email}</span>。
              執行後，系統會<strong>永久刪除該帳號所有的交易明細、券商設定檔以及註冊名冊</strong>（無法復原），並釋出 1 個名額。
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={() => setPurgeConfirmTarget(null)}
                className="px-4 py-2 rounded-xl text-sm font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800"
              >
                取消
              </button>
              <button
                onClick={async () => {
                  await onRevokeAndPurgeMember(purgeConfirmTarget.uid, purgeConfirmTarget.email);
                  setPurgeConfirmTarget(null);
                }}
                className="px-4 py-2 rounded-xl text-sm font-bold bg-red-600 hover:bg-red-700 text-white"
              >
                確認註銷並刪除所有資料
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 【管理員專屬區塊】成員審核放行與徹底註銷控制台 */}
      {isAdmin && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border-2 border-amber-400/70 dark:border-amber-700 shadow-xs space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-amber-600" />
              <h2 className="text-base font-bold">管理員專屬：成員放行與帳號註銷控制台</h2>
            </div>
            <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
              已註冊名額：{allMembers.length} / {maxUsers} 人
            </span>
          </div>

          <div className="space-y-2.5">
            {allMembers.map((m) => {
              const isSelf = m.email?.toLowerCase() === user?.email?.toLowerCase();
              return (
                <div
                  key={m.uid}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold">{m.email}</span>
                      {isSelf && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-slate-800 text-white">
                          管理員本人
                        </span>
                      )}
                      {!isSelf && m.status === 'approved' && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-100 text-emerald-700">
                          已放行使用中
                        </span>
                      )}
                      {!isSelf && m.status === 'pending' && (
                        <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-amber-100 text-amber-800 animate-pulse">
                          等待您放行
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                      註冊時間：{m.createdAt?.slice(0, 16).replace('T', ' ')} · UID: {m.uid.slice(0, 10)}...
                    </div>
                  </div>

                  {!isSelf && (
                    <div className="flex items-center gap-2 shrink-0">
                      {m.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => onApproveMember(m.uid, m.email)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs"
                        >
                          <UserCheck className="w-3.5 h-3.5" /> 審核放行
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPurgeConfirmTarget(m)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-bold"
                      >
                        <UserX className="w-3.5 h-3.5" /> 註銷並清空資料
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 區塊 A：多券商帳戶管理（支援排序與預設券商設定） */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-xs space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <Building2 className="w-5 h-5 text-red-600" />
            <h2 className="text-base font-bold">我的多券商帳戶與退佣規則</h2>
          </div>
          <span className="text-[11px] text-slate-400">
            可使用 ▲▼ 調整下拉選單排序，或點擊「設為預設」
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {brokers.map((b, idx) => {
            const badgeStyle = BROKER_BADGE_COLORS[b.color] || BROKER_BADGE_COLORS.red;
            const isDefaultBroker = hasExplicitDefault ? !!b.isDefault : idx === 0;

            return (
              <div
                key={b.id}
                className={`p-4 rounded-xl border transition-all flex flex-col justify-between gap-3 ${
                  isDefaultBroker
                    ? 'border-amber-300 dark:border-amber-700 bg-amber-50/30 dark:bg-amber-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[11px] font-mono text-slate-400 font-bold">
                        #{idx + 1}
                      </span>
                      <span className={`inline-block px-2 py-0.5 rounded text-xs font-bold border ${badgeStyle}`}>
                        {b.name}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                      折讓：{b.discountRate} 折 · {b.rebateType === 'daily' ? '日退/次日入帳' : `次月 ${b.payoutDay} 日退佣`}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      低消：整股 {b.minFeeRegular}元 / 零股 {b.minFeeOddLot}元
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingBroker(b);
                        setBrokerForm({
                          name: b.name,
                          discountRate: String(b.discountRate),
                          rebateType: b.rebateType,
                          payoutDay: String(b.payoutDay),
                          minFeeRegular: String(b.minFeeRegular),
                          minFeeOddLot: String(b.minFeeOddLot),
                          color: b.color || 'red',
                        });
                      }}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700"
                      title="編輯券商設定"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    {brokers.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleDeleteBroker(b.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                        title="刪除此券商"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* 預設設定與排序控制列 */}
                <div className="pt-2.5 border-t border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-2">
                  {isDefaultBroker ? (
                    <span className="px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-300 text-xs font-bold flex items-center gap-1">
                      <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                      預設券商
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleSetDefaultBroker(b.id)}
                      className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-50 dark:bg-slate-800 dark:hover:bg-amber-950/40 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-amber-700 text-xs font-semibold flex items-center gap-1 transition-colors"
                      title="設為下單與截圖匯入的預設券商"
                    >
                      <Star className="w-3.5 h-3.5" />
                      設為預設
                    </button>
                  )}

                  <div className="flex items-center gap-1 bg-white dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 p-0.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => handleMoveBroker(idx, -1)}
                      className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-30 transition-colors"
                      title="往前移動排序"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === brokers.length - 1}
                      onClick={() => handleMoveBroker(idx, 1)}
                      className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 disabled:opacity-30 transition-colors"
                      title="往後移動排序"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <form onSubmit={handleSaveBroker} className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
            {editingBroker ? `編輯券商：${editingBroker.name}` : '＋ 新增券商帳戶'}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">券商名稱 *</label>
              <input
                type="text"
                required
                placeholder="如：富邦證券 (零股)"
                value={brokerForm.name}
                onChange={(e) => setBrokerForm((prev) => ({ ...prev, name: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">手續費折數 (如 2.8) *</label>
              <input
                type="number"
                step="0.05"
                min="0.1"
                max="10"
                required
                value={brokerForm.discountRate}
                onChange={(e) => setBrokerForm((prev) => ({ ...prev, discountRate: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">退佣週期</label>
              <select
                value={brokerForm.rebateType}
                onChange={(e) => setBrokerForm((prev) => ({ ...prev, rebateType: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              >
                <option value="next_month">次月指定日退佣</option>
                <option value="daily">日退 / 次日入帳</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {brokerForm.rebateType === 'next_month' && (
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">次月退佣入帳日 (1-28)</label>
                <input
                  type="number"
                  min="1"
                  max="28"
                  value={brokerForm.payoutDay}
                  onChange={(e) => setBrokerForm((prev) => ({ ...prev, payoutDay: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono"
                />
              </div>
            )}
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">整股低消 (元)</label>
              <input
                type="number"
                min="0"
                value={brokerForm.minFeeRegular}
                onChange={(e) => setBrokerForm((prev) => ({ ...prev, minFeeRegular: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">零股低消 (元)</label>
              <input
                type="number"
                min="0"
                value={brokerForm.minFeeOddLot}
                onChange={(e) => setBrokerForm((prev) => ({ ...prev, minFeeOddLot: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-500 mb-1">標籤顏色</label>
              <select
                value={brokerForm.color}
                onChange={(e) => setBrokerForm((prev) => ({ ...prev, color: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
              >
                <option value="red">紅色標籤</option>
                <option value="blue">藍色標籤</option>
                <option value="amber">琥珀色標籤</option>
                <option value="purple">紫色標籤</option>
                <option value="emerald">綠色標籤</option>
              </select>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="submit"
              className="px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold"
            >
              {editingBroker ? '儲存券商修改' : '新增此券商帳戶'}
            </button>
            {editingBroker && (
              <button
                type="button"
                onClick={() => setEditingBroker(null)}
                className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold"
              >
                取消
              </button>
            )}
          </div>
        </form>
      </div>

      {/* 區塊 B：盤後自動結轉與 API 預留設定 */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-red-600" />
            <h3 className="text-base font-bold">盤後自動結轉設定（五家券商 Email / 預留 API）</h3>
          </div>
          <span className="text-[11px] px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
            多帳號獨立隔離
          </span>
        </div>

        <p className="text-xs text-slate-500 leading-relaxed">
          支援 <strong>兆豐、台新、國泰、元大、凱基</strong> 成交回報信自動解析入帳，並已預留官方 Open API 接口。請確保上方券商列表名稱包含這五家關鍵字，系統將自動套用各家折讓率。
        </p>

        {/* 1. 專屬結轉金鑰 */}
        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">
            1. 您的專屬帳號結轉金鑰（貼入 Google Apps Script 的 SYNC_TOKEN）
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              readOnly
              value={syncConfig?.syncToken || '尚未產生金鑰'}
              className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-mono"
            />
            <button
              type="button"
              onClick={() => {
                if (syncConfig?.syncToken) {
                  navigator.clipboard.writeText(syncConfig.syncToken);
                  showToast('已複製專屬結轉金鑰');
                }
              }}
              className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-xs font-bold flex items-center gap-1"
            >
              <Copy className="w-3.5 h-3.5" /> 複製
            </button>
            <button
              type="button"
              onClick={onGenerateSyncToken}
              className="px-3 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" /> 產生/重設
            </button>
          </div>
        </div>

        {/* 2. GAS Web App 觸發網址（供手機 13:30 按鈕主動結轉用） */}
        <div className="space-y-1.5">
          <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1">
            <Link2 className="w-3.5 h-3.5" /> 2. Google Apps Script Web App 網址（供 13:30 主動結轉按鈕呼叫）
          </label>
          <div className="flex gap-2">
            <input
              type="url"
              placeholder="https://script.google.com/macros/s/AKfycbwslrCnwtf98YCDgdqoU4dtENJbQI-rOfwIxaavpiJaj9hk0WzyL2TT7HXfOPfaVacV/exec"
              value={gasUrlInput}
              onChange={(e) => setGasUrlInput(e.target.value)}
              className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-mono"
            />
            <button
              type="button"
              onClick={() => onSaveGasUrl(gasUrlInput)}
              className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold"
            >
              儲存網址
            </button>
          </div>
        </div>
      </div>

      {/* 區塊 C：帳號安全與資料匯出 */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-xs space-y-4">
        <div className="flex items-center gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
          <ShieldCheck className="w-5 h-5 text-emerald-600" />
          <h2 className="text-base font-bold">帳號安全隔離與資料匯出</h2>
        </div>

        <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-500">目前登入身份：</span>
            <span className="font-bold text-slate-900 dark:text-white">{user?.email}</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-500">專屬資料庫隔離 UID：</span>
            <span className="font-mono text-[11px] bg-slate-200 dark:bg-slate-700 px-2 py-0.5 rounded">
              {user?.uid}
            </span>
          </div>
        </div>

        {isAdmin && (
          <div className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
            <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center justify-between">
              <span>新版 Firestore 安全隔離規則：</span>
              <button
                type="button"
                onClick={handleCopyRules}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-bold"
              >
                {copiedRules ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" /> 已複製
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" /> 複製安全規則
                  </>
                )}
              </button>
            </div>
            <pre className="p-3 rounded-xl bg-slate-900 text-emerald-400 font-mono text-[11px] overflow-x-auto">
              {FIRESTORE_RULES_SNIPPET}
            </pre>
          </div>
        )}

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={handleExportCSV}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 text-white text-xs font-bold"
          >
            <Download className="w-4 h-4" /> 匯出完整交易與退佣 CSV
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-bold"
          >
            <LogOut className="w-4 h-4" /> 安全登出此帳號
          </button>
        </div>
      </div>
    </div>
  );
}