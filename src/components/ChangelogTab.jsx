//  ## 負責「版本歷史頁面（含管理員發布／刪除面板）」與「新版本自動彈窗通知」
import React, { useState } from 'react';
import {
  Sparkles,
  PlusCircle,
  Trash2,
  Megaphone,
  Calendar,
  Tag,
  CheckCircle2,
  X,
} from 'lucide-react';

const TAG_STYLES = {
  feature: {
    label: '✨ 新增功能',
    badge:
      'bg-indigo-100 text-indigo-700 border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800',
  },
  improve: {
    label: '⚡ 體驗優化',
    badge:
      'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  },
  fix: {
    label: '🛠️ 問題修復',
    badge:
      'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  },
};

/**
 * 新版本自動彈出公告視窗（具名匯出：VersionWelcomeModal）
 */
export function VersionWelcomeModal({ latestRelease, onDismiss }) {
  if (!latestRelease) return null;
  const tagInfo = TAG_STYLES[latestRelease.tag] || TAG_STYLES.feature;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/60 text-red-600">
              <Megaphone className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono font-extrabold text-base text-red-600">
                  {latestRelease.version}
                </span>
                <span
                  className={`text-[11px] px-2 py-0.5 rounded-md border font-bold ${tagInfo.badge}`}
                >
                  {tagInfo.label}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                發布日期：{latestRelease.releaseDate}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2.5">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            {latestRelease.title}
          </h3>
          <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
            {(latestRelease.items || []).map((line, idx) => (
              <li key={idx} className="flex items-start gap-2 leading-relaxed">
                <span className="text-red-500 font-bold mt-0.5">•</span>
                <span>{line}</span>
              </li>
            ))}
          </ul>
        </div>

        <button
          type="button"
          onClick={onDismiss}
          className="w-full py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm transition-colors shadow-xs"
        >
          我知道了，開始使用
        </button>
      </div>
    </div>
  );
}

/**
 * 系統更版公告與管理員設定分頁（預設匯出：ChangelogTab）
 */
export default function ChangelogTab({
  releases = [],
  isAdmin = false,
  onPublishRelease,
  onDeleteRelease,
}) {
  const getTodayStr = () => {
    const now = new Date();
    const offset = now.getTimezoneOffset() * 60000;
    return new Date(now - offset).toISOString().slice(0, 10);
  };

  const [form, setForm] = useState({
    version: '',
    releaseDate: getTodayStr(),
    tag: 'feature',
    title: '',
    contentText: '',
  });
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const version = form.version.trim();
    const title = form.title.trim();
    const items = form.contentText
      .split('\n')
      .map((line) => line.replace(/^[•\-*]\s*/, '').trim())
      .filter(Boolean);

    if (!version || !title || items.length === 0) {
      alert('請完整填寫版本號、更新標題與至少一項更新內容！');
      return;
    }

    setSaving(true);
    try {
      await onPublishRelease({
        id: `rel_${Date.now()}`,
        version:
          version.startsWith('v') || version.startsWith('V')
            ? version
            : `v${version}`,
        releaseDate: form.releaseDate || getTodayStr(),
        tag: form.tag,
        title,
        items,
        createdAt: new Date().toISOString(),
      });
      setForm({
        version: '',
        releaseDate: getTodayStr(),
        tag: 'feature',
        title: '',
        contentText: '',
      });
    } finally {
      setSaving(false);
    }
  };

  const latestVersion = releases[0]?.version || 'v1.0.0';

  return (
    <div className="space-y-6">
      {/* 頂部目前版本橫幅 */}
      <div className="bg-gradient-to-r from-slate-800 to-slate-900 dark:from-slate-900 dark:to-black rounded-2xl p-6 text-white shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-wider text-slate-300 font-semibold flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            系統版本資訊與更新日誌
          </div>
          <h2 className="text-2xl font-bold mt-1 flex items-center gap-3">
            <span>目前系統版本：</span>
            <span className="font-mono px-3 py-0.5 rounded-xl bg-red-600 text-white text-lg">
              {latestVersion}
            </span>
          </h2>
          <p className="text-xs text-slate-300 mt-1.5">
            每次發布新版本後，所有成員登入系統時皆會自動收到更新重點提示。
          </p>
        </div>
      </div>

      {/* 管理員專屬：發布新版本表單 */}
      {isAdmin && (
        <form
          onSubmit={handleSubmit}
          className="bg-white dark:bg-slate-900 border-2 border-red-200 dark:border-red-900/60 rounded-2xl p-5 shadow-xs space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
            <h3 className="text-base font-bold flex items-center gap-2 text-red-600">
              <PlusCircle className="w-5 h-5" />
              管理員發布新版本公告
            </h3>
            <span className="text-[11px] px-2 py-0.5 rounded bg-red-50 text-red-600 font-bold">
              僅管理員可見
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs text-slate-500 mb-1.5 flex items-center gap-1">
                <Tag className="w-3.5 h-3.5" /> 版本號 *
              </label>
              <input
                type="text"
                placeholder="例如：v1.3.0"
                value={form.version}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, version: e.target.value }))
                }
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-mono font-bold"
                required
              />
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1.5 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" /> 發布日期
              </label>
              <input
                type="date"
                value={form.releaseDate}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, releaseDate: e.target.value }))
                }
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-mono"
                required
              />
            </div>

            <div>
              <label className="block text-xs text-slate-500 mb-1.5">
                更新類型標籤
              </label>
              <select
                value={form.tag}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, tag: e.target.value }))
                }
                className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-bold"
              >
                <option value="feature">✨ 新增功能</option>
                <option value="improve">⚡ 體驗優化</option>
                <option value="fix">🛠️ 問題修復</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-500 mb-1.5">
              更新主標題 *
            </label>
            <input
              type="text"
              placeholder="例如：新增 AI 券商截圖辨識匯入與當沖雙價格輸入"
              value={form.title}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, title: e.target.value }))
              }
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm"
              required
            />
          </div>

          <div>
            <label className="block text-xs text-slate-500 mb-1.5">
              更新內容明細（每一行會自動變成一條清單項目）*
            </label>
            <textarea
              rows={4}
              placeholder={`新增「AI 截圖匯入」功能，支援上傳券商對帳單與庫存截圖\n當沖交易可同時輸入買進價與賣出價，自動成對沖銷庫存\n退佣對帳新增到期與過期未核對提醒標籤`}
              value={form.contentText}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, contentText: e.target.value }))
              }
              className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm leading-relaxed"
              required
            />
          </div>

          <button
            type="submit"
            disabled={saving}
            className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold text-sm transition-colors shadow-xs disabled:opacity-50"
          >
            {saving
              ? '正在發布版本公告...'
              : '發布此版本並推播給所有使用者'}
          </button>
        </form>
      )}

      {/* 歷史更版時間軸列表 */}
      <div className="space-y-4">
        <h3 className="text-sm font-bold text-slate-700 dark:text-slate-300">
          歷史更版紀錄（共 {releases.length} 版）
        </h3>

        {releases.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
            <CheckCircle2 className="w-10 h-10 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-bold">目前尚無更版紀錄</p>
            <p className="text-xs text-slate-400 mt-1">
              {isAdmin
                ? '請使用上方表單發布您的第一個正式版本公告！'
                : '管理員尚未發布更版日誌。'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {releases.map((rel, index) => {
              const tagInfo = TAG_STYLES[rel.tag] || TAG_STYLES.feature;
              const isLatest = index === 0;

              return (
                <div
                  key={rel.id}
                  className={`bg-white dark:bg-slate-900 rounded-2xl p-5 border shadow-xs transition-all ${
                    isLatest
                      ? 'border-red-300 dark:border-red-800 ring-1 ring-red-500/20'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="font-mono font-extrabold text-base text-red-600">
                        {rel.version}
                      </span>
                      {isLatest && (
                        <span className="px-2 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold">
                          最新版本
                        </span>
                      )}
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded-md border font-bold ${tagInfo.badge}`}
                      >
                        {tagInfo.label}
                      </span>
                      <span className="text-xs text-slate-400 font-mono">
                        {rel.releaseDate}
                      </span>
                    </div>

                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => onDeleteRelease(rel.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                        title="刪除此版本紀錄"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="mt-3 space-y-2">
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                      {rel.title}
                    </h4>
                    <ul className="space-y-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
                      {(rel.items || []).map((line, i) => (
                        <li key={i} className="flex items-start gap-2">
                          <span className="text-red-500 font-bold">•</span>
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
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