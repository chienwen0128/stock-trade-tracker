// ## 5人獨立帳號登入與本機快取閘道
// ## 強制註冊/登入閘道：支援 Google Gmail 一鍵登入與上限 10 人提示
import React, { useState } from 'react';
import { signInWithPopup, GoogleAuthProvider } from 'firebase/auth';
import { auth, isFirebaseConfigured } from '../config/firebase';
import { ShieldCheck, AlertCircle, Lock, Sparkles } from 'lucide-react';

export default function AuthGate() {
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleGoogleLogin = async () => {
    setError('');
    if (!isFirebaseConfigured || !auth) {
      return setError('尚未完成 Firebase 環境變數設定，請檢查 .env 檔案。');
    }
    setLoading(true);
    try {
      const provider = new GoogleAuthProvider();
      // 強制每次點擊都跳出帳號選擇視窗，避免共用電腦誤登他人帳號
      provider.setCustomParameters({ prompt: 'select_account' });
      await signInWithPopup(auth, provider);
    } catch (err) {
      if (err.code === 'auth/popup-closed-by-user') {
        setError('已取消 Google 登入視窗。');
      } else if (err.code === 'auth/unauthorized-domain') {
        setError('此網域尚未加入 Firebase 授權清單 (Authorized domains)。');
      } else {
        setError(`登入失敗：${err.message}`);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 text-slate-100">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 md:p-8 shadow-2xl">
        {/* 系統標題與圖示 */}
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-12 h-12 bg-rose-600/20 border border-rose-500/30 rounded-xl flex items-center justify-center mb-3">
            <Lock className="w-6 h-6 text-rose-500" />
          </div>
          <h1 className="text-xl font-bold tracking-tight text-white">
            台股庫存與當沖退佣系統
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            私人受邀制 · 僅支援 Google 帳號驗證登入
          </p>
        </div>

        {/* 錯誤提示 */}
        {error && (
          <div className="mb-4 p-3 rounded-xl bg-rose-950/60 border border-rose-500/40 flex items-start gap-2.5 text-xs text-rose-200">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* 唯一的 Google 一鍵登入 / 申請按鈕 */}
        <button
          type="button"
          onClick={handleGoogleLogin}
          disabled={loading}
          className="w-full py-3.5 px-4 rounded-xl bg-white hover:bg-slate-100 active:scale-[0.99] text-slate-900 font-semibold text-sm flex items-center justify-center gap-3 transition-all shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
          <span>{loading ? '正在連接 Google 驗證...' : '使用 Google (Gmail) 一鍵登入 / 申請'}</span>
        </button>

        {/* 使用流程說明 */}
        <div className="mt-6 p-4 rounded-xl bg-slate-950/80 border border-slate-800/80 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-medium text-emerald-400">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>嚴格資料隔離與名額控管</span>
          </div>
          <ul className="text-xs text-slate-400 space-y-1.5 leading-relaxed pl-1">
            <li className="flex items-start gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
              <span>首次登入將自動送出名額申請，需經管理員核准後方可使用。</span>
            </li>
            <li className="flex items-start gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-slate-500 shrink-0 mt-0.5" />
              <span>全站上限 10 位受邀成員，每人庫存與損益完全獨立隔離，互不可見。</span>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}