// ## 5人獨立帳號登入與本機快取閘道
// ## 強制註冊/登入閘道：支援 Google Gmail 一鍵登入與上限 10 人提示
// ## 把申請註冊中的帳號密碼關閉
import React, { useState } from 'react';
import { ShieldCheck, LogIn, UserPlus, AlertCircle } from 'lucide-react';

export default function AuthGate({ toast, maxUsers, onGoogleLogin, onEmailAuth }) {
  const [authMode, setAuthMode] = useState('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setAuthSubmitting(true);
    try {
      await onEmailAuth(authMode, email, password);
    } finally {
      setAuthSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 dark:bg-slate-950 flex items-center justify-center p-4">
      {toast && (
        <div className="fixed top-4 right-4 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-lg text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-amber-400" />
          <span>{toast.message}</span>
        </div>
      )}

      <div className="max-w-md w-full bg-white dark:bg-slate-900 rounded-3xl p-7 shadow-xl border border-slate-200 dark:border-slate-800 space-y-6">
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-red-600 to-rose-700 text-white flex items-center justify-center mx-auto shadow-md">
            <ShieldCheck className="w-8 h-8" />
          </div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            台股庫存當沖與退佣帳本
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            私人團隊專屬系統 (限額 {maxUsers} 人 · 註冊後需管理員放行)
          </p>
        </div>

        {/* Google Gmail 一鍵登入按鈕 */}
        <button
          type="button"
          onClick={onGoogleLogin}
          className="w-full py-3 px-4 rounded-xl bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-white border border-slate-300 dark:border-slate-600 text-sm font-bold shadow-xs flex items-center justify-center gap-2.5 transition-all"
        >
          <svg className="w-5 h-5" viewBox="0 0 24 24">
            <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
            <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
            <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
            <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
          </svg>
          <span>使用 Google (Gmail) 一鍵登入 / 註冊</span>
        </button>

        <div className="relative flex py-1 items-center">
          <div className="grow border-t border-slate-200 dark:border-slate-700"></div>
          <span className="shrink mx-3 text-xs text-slate-400">或使用 Email 密碼</span>
          <div className="grow border-t border-slate-200 dark:border-slate-700"></div>
        </div>

        {/* 切換 Email 登入 / 註冊 */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
          <button
            type="button"
            onClick={() => setAuthMode('login')}
            className={`py-2 rounded-lg text-sm font-bold flex items-center justify-center gap-1.5 transition-all ${
              authMode === 'login'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-500'
            }`}
          >
            <LogIn className="w-4 h-4" /> 會員登入
          </button>
          <button
            type="button"
            onClick={() => setAuthMode('register')}
            className={`py-2 rounded-lg text-sm font-bold flex items-center justify-center gap-1.5 transition-all ${
              authMode === 'register'
                ? 'bg-white dark:bg-slate-900 text-red-600 dark:text-red-400 shadow-xs'
                : 'text-slate-500'
            }`}
          >
            <UserPlus className="w-4 h-4" /> 申請註冊
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Email 帳號
            </label>
            <input
              type="email"
              required
              placeholder="name@gmail.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-red-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              密碼（至少 6 碼）
            </label>
            <input
              type="password"
              required
              minLength={6}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm focus:ring-2 focus:ring-red-500 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={authSubmitting}
            className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold shadow-md transition-all disabled:opacity-50"
          >
            {authSubmitting ? '處理中...' : authMode === 'login' ? '登入我的專屬帳本' : '送出註冊申請'}
          </button>
        </form>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-400 space-y-1">
          <div className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            嚴格資料隔離與名額控管
          </div>
          <p>
            本系統僅限 {maxUsers} 位受邀成員使用，每人庫存與損益完全獨立隔離，互不可見。
          </p>
        </div>
      </div>
    </div>
  );
}