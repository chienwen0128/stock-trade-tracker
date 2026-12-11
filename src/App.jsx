import React, { useState, useEffect, useMemo } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  orderBy
} from 'firebase/firestore';
import { auth, db, isFirebaseConfigured } from './config/firebase';
import { DEFAULT_BROKERS, getLocalDateTimeString } from './utils/stockCalc';
import { processMultiBrokerPortfolio } from './utils/portfolioEngine';
import AuthGate from './components/AuthGate';
import TradeTab from './components/TradeTab';
import InventoryTab from './components/InventoryTab';
import RealizedTab from './components/RealizedTab';
import RebateTab from './components/RebateTab';
import SettingsTab from './components/SettingsTab';
import ChangelogTab, { VersionWelcomeModal } from './components/ChangelogTab';
import HistoryTab from './components/HistoryTab';
import {
  TrendingUp,
  Briefcase,
  CheckCircle,
  Coins,
  FileText,
  Settings,
  Megaphone,
  LogOut,
  Clock,
  ShieldAlert,
  AlertTriangle,
  Trash2,
} from 'lucide-react';

// ==========================================
// 🔑 管理員設定區：請填入您自己的 Gmail 帳號
// ==========================================
const ADMIN_EMAIL = 'dark01520@gmail.com';
const MAX_USERS = 10;
const APP_ID = 'stock-trade-tracker';

export default function App() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [memberStatus, setMemberStatus] = useState('checking'); // checking | approved | pending | full | revoked
  const [allMembers, setAllMembers] = useState([]);

  const [activeTab, setActiveTab] = useState('trade');
  const [transactions, setTransactions] = useState([]);
  const [brokers, setBrokers] = useState(DEFAULT_BROKERS);
  const [marketPrices, setMarketPrices] = useState({});
  const [paidBatches, setPaidBatches] = useState({});
  const [pnlMode, setPnlMode] = useState('true');
  const [prefillTrade, setPrefillTrade] = useState(null);
  const [syncConfig, setSyncConfig] = useState({ syncToken: '', gasWebAppUrl: '' });

  const [filterBroker, setFilterBroker] = useState('ALL');
  const [filterMonth, setFilterMonth] = useState('ALL');
  const [filterType, setFilterType] = useState('ALL');

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [toast, setToast] = useState(null);

  // 版本公告狀態
  const [releases, setReleases] = useState([]);
  const [unseenRelease, setUnseenRelease] = useState(null);

  const showToast = (msg, type = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 2800);
  };

  const isAdmin = useMemo(() => {
    if (!user?.email) return false;
    return user.email.toLowerCase().trim() === ADMIN_EMAIL.toLowerCase().trim();
  }, [user]);

  // 1. 監聽 Google 登入狀態與 10 人名額審核閘道
  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setAuthLoading(false);
      return;
    }

    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (!currentUser) {
        setMemberStatus('checking');
        setAuthLoading(false);
        return;
      }

      const emailLower = (currentUser.email || '').toLowerCase().trim();
      const isCurrentAdmin = emailLower === ADMIN_EMAIL.toLowerCase().trim();

      // ✅ 管理員最高優先權：比對到 ADMIN_EMAIL 立即放行，絕不會卡在等待審核
      if (isCurrentAdmin) {
        setMemberStatus('approved');
        setAuthLoading(false);
        try {
          const regRef = doc(db, 'artifacts', APP_ID, 'registry', currentUser.uid);
          await setDoc(
            regRef,
            {
              uid: currentUser.uid,
              email: currentUser.email,
              role: 'admin',
              status: 'approved',
              createdAt: getLocalDateTimeString(),
            },
            { merge: true }
          );
        } catch (err) {
          console.warn('管理員名冊背景同步提示（請確認 Firestore 規則已更新）：', err);
        }
        return;
      }

      // 一般受邀成員驗證流程
      try {
        const regRef = doc(db, 'artifacts', APP_ID, 'registry', currentUser.uid);
        const regSnap = await getDoc(regRef);

        if (regSnap.exists()) {
          const data = regSnap.data();
          setMemberStatus(data.status === 'approved' ? 'approved' : 'pending');
        } else {
          const allSnap = await getDocs(collection(db, 'artifacts', APP_ID, 'registry'));
          if (allSnap.size >= MAX_USERS) {
            setMemberStatus('full');
          } else {
            await setDoc(regRef, {
              uid: currentUser.uid,
              email: currentUser.email,
              role: 'member',
              status: 'pending',
              createdAt: getLocalDateTimeString(),
            });
            setMemberStatus('pending');
          }
        }
      } catch (err) {
        console.error('驗證成員權限失敗：', err);
        setMemberStatus('pending');
      } finally {
        setAuthLoading(false);
      }
    });

    return () => unsub();
  }, [user]);

  // 2. 監聽個人專屬隔離資料
  useEffect(() => {
    if (!user || memberStatus !== 'approved' || !db) return;

    const txQuery = query(
      collection(db, 'artifacts', APP_ID, 'users', user.uid, 'transactions'),
      orderBy('tradeTime', 'desc')
    );
    const unsubTxs = onSnapshot(txQuery, (snapshot) => {
      const list = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
      setTransactions(list);
    });

    const settingsRef = doc(db, 'artifacts', APP_ID, 'users', user.uid, 'config', 'settings');
    const unsubSettings = onSnapshot(settingsRef, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        if (Array.isArray(data.brokers) && data.brokers.length > 0) {
          setBrokers(data.brokers);
        }
        if (data.marketPrices) setMarketPrices(data.marketPrices);
        if (data.paidBatches) setPaidBatches(data.paidBatches);
        if (data.syncConfig) setSyncConfig(data.syncConfig);
      }
    });

    const selfRegRef = doc(db, 'artifacts', APP_ID, 'registry', user.uid);
    const unsubSelfReg = onSnapshot(selfRegRef, (snap) => {
      if (!isAdmin && (!snap.exists() || snap.data().status !== 'approved')) {
        setMemberStatus('revoked');
      }
    });

    return () => {
      unsubTxs();
      unsubSettings();
      unsubSelfReg();
    };
  }, [user, memberStatus, isAdmin]);

  // 3. 管理員監聽所有成員名冊
  useEffect(() => {
    if (!user || !isAdmin || memberStatus !== 'approved' || !db) return;
    const unsubAll = onSnapshot(collection(db, 'artifacts', APP_ID, 'registry'), (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setAllMembers(list);
    });
    return () => unsubAll();
  }, [user, isAdmin, memberStatus]);

  // 4. 全站監聽更版公告與未讀新版彈窗通知
  useEffect(() => {
    if (!user || memberStatus !== 'approved' || !db) return;
    const changelogRef = doc(db, 'artifacts', APP_ID, 'system', 'changelog');
    const unsub = onSnapshot(
      changelogRef,
      (snap) => {
        const list = snap.exists() ? snap.data().releases || [] : [];
        setReleases(list);

        if (list.length > 0) {
          const latest = list[0];
          const seenVersionId = localStorage.getItem('seen_system_release_id');
          if (seenVersionId !== latest.id) {
            setUnseenRelease(latest);
          }
        }
      },
      (err) => {
        console.warn('讀取更版公告提示（請確認 Firestore 規則已包含 system/{docId}）：', err);
      }
    );
    return () => unsub();
  }, [user, memberStatus]);

  const { enrichedTxs, openPositions, openShortPositions, realizedTrades } = useMemo(() => {
    return processMultiBrokerPortfolio(transactions, brokers, marketPrices);
  }, [transactions, brokers, marketPrices]);

  const summaryStats = useMemo(() => {
    let invBookCost = 0;
    let invTrueCost = 0;
    let invMarketVal = 0;
    let invUnrealizedBook = 0;
    let invUnrealizedTrue = 0;

    openPositions.forEach((p) => {
      invBookCost += p.totalRawCost;
      invTrueCost += p.totalTrueCost;
      invMarketVal += p.estMarketValue;
      invUnrealizedBook += p.unrealizedBookPnL;
      invUnrealizedTrue += p.unrealizedTruePnL;
    });

    let realizedBook = 0;
    let realizedTrue = 0;
    let realizedRebate = 0;
    let winCount = 0;

    realizedTrades.forEach((r) => {
      realizedBook += r.bookPnL;
      realizedTrue += r.truePnL;
      realizedRebate += r.totalRebate;
      const targetPnL = pnlMode === 'true' ? r.truePnL : r.bookPnL;
      if (targetPnL > 0) winCount += 1;
    });

    const winRate = realizedTrades.length > 0 ? (winCount / realizedTrades.length) * 100 : 0;

    return {
      invBookCost,
      invTrueCost,
      invMarketVal,
      invUnrealizedBook,
      invUnrealizedTrue,
      realizedBook,
      realizedTrue,
      realizedRebate,
      winRate,
    };
  }, [openPositions, realizedTrades, pnlMode]);

  const availableMonths = useMemo(() => {
    const set = new Set(realizedTrades.map((r) => r.closeMonth));
    return Array.from(set).sort().reverse();
  }, [realizedTrades]);

  const filteredRealized = useMemo(() => {
    return realizedTrades.filter((item) => {
      if (filterBroker !== 'ALL' && item.broker.id !== filterBroker) return false;
      if (filterMonth !== 'ALL' && item.closeMonth !== filterMonth) return false;
      if (filterType === 'DAYTRADE' && !item.isDayTrade) return false;
      if (filterType === 'SWING' && item.isDayTrade) return false;
      return true;
    });
  }, [realizedTrades, filterBroker, filterMonth, filterType]);

  const { rebateBatches, pendingRebate } = useMemo(() => {
    const map = {};
    enrichedTxs.forEach((tx) => {
      if (tx.rebate <= 0) return;
      if (!map[tx.payoutBatchKey]) {
        map[tx.payoutBatchKey] = {
          batchKey: tx.payoutBatchKey,
          broker: tx.broker,
          monthStr: tx.monthStr,
          payoutDateLabel: tx.payoutDateLabel,
          tradeCount: 0,
          totalTurnover: 0,
          totalRawFee: 0,
          totalRebate: 0,
          isPaid: !!paidBatches[tx.payoutBatchKey],
        };
      }
      map[tx.payoutBatchKey].tradeCount += 1;
      map[tx.payoutBatchKey].totalTurnover += tx.amount;
      map[tx.payoutBatchKey].totalRawFee += tx.rawFee;
      map[tx.payoutBatchKey].totalRebate += tx.rebate;
    });

    const list = Object.values(map).sort((a, b) => b.monthStr.localeCompare(a.monthStr));
    const pending = list.reduce((sum, b) => (b.isPaid ? sum : sum + b.totalRebate), 0);
    return { rebateBatches: list, pendingRebate: pending };
  }, [enrichedTxs, paidBatches]);

  // 新增交易（改為背景寫入，搭配 onSnapshot 立即更新畫面，絕不卡住按鈕）
  const handleAddTransaction = (txPayload) => {
    if (!user) return;
    addDoc(
      collection(db, 'artifacts', APP_ID, 'users', user.uid, 'transactions'),
      txPayload
    ).catch((err) => {
      console.error('雲端背景同步失敗：', err);
      showToast(`雲端同步失敗：${err.message}`, 'error');
    });
    showToast('交易紀錄已新增');
  };

  // 單筆交易編輯更新處理
  const handleUpdateTransaction = async (txId, updatedFields) => {
    if (!user?.uid || !txId) return;
    try {
      const txRef = doc(db, 'artifacts', APP_ID, 'users', user.uid, 'transactions', txId);
      await updateDoc(txRef, updatedFields);
      showToast('已更新交易明細並重新計算損益與庫存');
    } catch (err) {
      console.error('更新交易失敗:', err);
      showToast('更新交易失敗：' + err.message, 'error');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !user) return;
    const targetId = deleteTarget.id;

    setDeleteTarget(null);
    setTransactions((prev) => prev.filter((item) => item.id !== targetId));

    try {
      await deleteDoc(
        doc(db, 'artifacts', APP_ID, 'users', user.uid, 'transactions', targetId)
      );
      showToast('已刪除此筆交易紀錄');
    } catch (err) {
      console.error('刪除交易失敗：', err);
      showToast(`刪除失敗：${err.message}`, 'error');
    }
  };

  const handleSaveBrokers = async (updatedBrokers, successMsg) => {
    if (!user) return;
    setBrokers(updatedBrokers);
    await setDoc(
      doc(db, 'artifacts', APP_ID, 'users', user.uid, 'config', 'settings'),
      { brokers: updatedBrokers },
      { merge: true }
    );
    if (successMsg) showToast(successMsg);
  };

  const handleMarketPriceChange = async (symbol, priceVal) => {
    const updated = { ...marketPrices, [symbol]: priceVal };
    setMarketPrices(updated);
    if (user) {
      await setDoc(
        doc(db, 'artifacts', APP_ID, 'users', user.uid, 'config', 'settings'),
        { marketPrices: updated },
        { merge: true }
      );
    }
  };

  const handleTogglePaidStatus = async (batchKey) => {
    const updated = { ...paidBatches, [batchKey]: !paidBatches[batchKey] };
    setPaidBatches(updated);
    if (user) {
      await setDoc(
        doc(db, 'artifacts', APP_ID, 'users', user.uid, 'config', 'settings'),
        { paidBatches: updated },
        { merge: true }
      );
    }
  };

  const handleGenerateSyncToken = async () => {
    if (!user) return;
    const newToken = `sync_${user.uid.slice(0, 6)}_${Math.random().toString(36).slice(2, 10)}`;
    const nextConfig = { ...syncConfig, syncToken: newToken };
    setSyncConfig(nextConfig);

    await setDoc(
      doc(db, 'artifacts', APP_ID, 'sync_tokens', newToken),
      { uid: user.uid, email: user.email, updatedAt: getLocalDateTimeString() },
      { merge: true }
    );
    await setDoc(
      doc(db, 'artifacts', APP_ID, 'users', user.uid, 'config', 'settings'),
      { syncConfig: nextConfig },
      { merge: true }
    );
    showToast('已產生專屬結轉金鑰');
  };

  const handleSaveGasUrl = async (url) => {
    if (!user) return;
    const nextConfig = { ...syncConfig, gasWebAppUrl: (url || '').trim() };
    setSyncConfig(nextConfig);
    await setDoc(
      doc(db, 'artifacts', APP_ID, 'users', user.uid, 'config', 'settings'),
      { syncConfig: nextConfig },
      { merge: true }
    );
    showToast('已儲存結轉觸發網址');
  };
  
  const handleApproveMember = async (targetUid, email) => {
    if (!isAdmin) return;
    await setDoc(
      doc(db, 'artifacts', APP_ID, 'registry', targetUid),
      { status: 'approved' },
      { merge: true }
    );
    showToast(`已放行成員 ${email}`);
  };

  const handleRevokeAndPurgeMember = async (targetUid, email) => {
    if (!isAdmin || targetUid === user.uid) return;
    const txSnap = await getDocs(
      collection(db, 'artifacts', APP_ID, 'users', targetUid, 'transactions')
    );
    const promises = txSnap.docs.map((d) => deleteDoc(d.ref));
    const cfgSnap = await getDocs(
      collection(db, 'artifacts', APP_ID, 'users', targetUid, 'config')
    );
    cfgSnap.docs.forEach((d) => promises.push(deleteDoc(d.ref)));
    await Promise.all(promises);
    await deleteDoc(doc(db, 'artifacts', APP_ID, 'registry', targetUid));
    showToast(`已註銷 ${email} 並清空所有資料`);
  };

  // 管理員發布新版本
  const handlePublishRelease = async (newRelease) => {
    if (!isAdmin || !db) return;
    const changelogRef = doc(db, 'artifacts', APP_ID, 'system', 'changelog');
    const updatedList = [newRelease, ...releases];
    await setDoc(changelogRef, { releases: updatedList }, { merge: true });
    localStorage.setItem('seen_system_release_id', newRelease.id);
    showToast(`已成功發布 ${newRelease.version} 更新公告！`);
  };

  // 管理員刪除版本紀錄
  const handleDeleteRelease = async (releaseId) => {
    if (!isAdmin || !db) return;
    const changelogRef = doc(db, 'artifacts', APP_ID, 'system', 'changelog');
    const updatedList = releases.filter((r) => r.id !== releaseId);
    await setDoc(changelogRef, { releases: updatedList }, { merge: true });
    showToast('已刪除該筆版本紀錄');
  };

  // 使用者關閉新版歡迎彈窗
  const handleDismissWelcomeModal = () => {
    if (unseenRelease) {
      localStorage.setItem('seen_system_release_id', unseenRelease.id);
    }
    setUnseenRelease(null);
  };

  // ✅ 動態 Loading Spinner 畫面
  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-4 text-slate-100">
        <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-8 flex flex-col items-center gap-4 shadow-2xl max-w-xs w-full">
          <div className="relative w-12 h-12 flex items-center justify-center">
            <div className="absolute inset-0 rounded-full border-4 border-slate-800"></div>
            <div className="absolute inset-0 rounded-full border-4 border-rose-500 border-t-transparent animate-spin"></div>
            <span className="text-[10px] font-bold text-rose-400">台股</span>
          </div>
          <div className="text-center space-y-1">
            <p className="text-sm font-bold text-white">正在連線雲端帳本</p>
            <p className="text-xs text-slate-400">驗證 Google 權限與同步庫存中...</p>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  if (memberStatus !== 'approved') {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4 text-slate-100">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-4 shadow-2xl">
          <div className="w-12 h-12 mx-auto rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
            {memberStatus === 'pending' ? (
              <Clock className="w-6 h-6 text-amber-400" />
            ) : (
              <ShieldAlert className="w-6 h-6 text-rose-400" />
            )}
          </div>
          <h2 className="text-lg font-bold text-white">
            {memberStatus === 'pending' && '已送出使用申請，等待管理員放行'}
            {memberStatus === 'full' && '本系統受邀名額已額滿 (上限 10 人)'}
            {memberStatus === 'revoked' && '此帳號存取權限已被管理員註銷'}
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            目前登入帳號：<span className="text-slate-200 font-medium">{user.email}</span>
            <br />
            {memberStatus === 'pending' &&
              '請通知管理員至系統後台核准您的 Gmail 帳號，核准後重新整理本頁面即可進入。'}
          </p>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 transition-colors"
          >
            登出並切換其他 Google 帳號
          </button>
        </div>
      </div>
    );
  }

  const currentVersionLabel = releases[0]?.version || 'v1.0.0';

  const tabs = [
    { id: 'trade', label: '交易記帳', mobileLabel: '記帳', icon: TrendingUp },
    { id: 'inventory', label: '目前庫存', mobileLabel: '庫存', icon: Briefcase },
    { id: 'realized', label: '已實現損益', mobileLabel: '損益', icon: CheckCircle },
    { id: 'rebate', label: '退佣對帳', mobileLabel: '退佣', icon: Coins },
    { id: 'history', label: '交易明細', mobileLabel: '明細', icon: FileText },
    { id: 'settings', label: '券商與安全', mobileLabel: '設定', icon: Settings },
    { id: 'changelog', label: `版本公告 (${currentVersionLabel})`, mobileLabel: currentVersionLabel, icon: Megaphone },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-24 md:pb-10">
      {toast && (
        <div className="fixed top-16 right-4 z-50 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold shadow-xl border border-slate-700">
          {toast.msg}
        </div>
      )}

      <header className="sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-5xl mx-auto px-4 h-14 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-red-600 flex items-center justify-center font-bold text-white text-sm">
              台股
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold leading-none">台股庫存與當沖退佣系統</h1>
                <button
                  type="button"
                  onClick={() => setActiveTab('changelog')}
                  className="px-1.5 py-0.5 rounded bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 font-mono text-[10px] font-extrabold hover:bg-red-100 transition-colors"
                  title="點擊查看系統更版紀錄"
                >
                  {currentVersionLabel}
                </button>
              </div>
              <span className="text-[11px] text-slate-400">{user.email}</span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden sm:flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl text-xs font-bold">
              <button
                type="button"
                onClick={() => setPnlMode('true')}
                className={`px-2.5 py-1 rounded-lg transition-colors ${
                  pnlMode === 'true'
                    ? 'bg-red-600 text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                扣除退佣真正損益
              </button>
              <button
                type="button"
                onClick={() => setPnlMode('book')}
                className={`px-2.5 py-1 rounded-lg transition-colors ${
                  pnlMode === 'book'
                    ? 'bg-slate-800 text-white dark:bg-slate-700'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                帳面未折讓損益
              </button>
            </div>

            <button
              type="button"
              onClick={() => signOut(auth)}
              className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-medium flex items-center gap-1.5"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>登出</span>
            </button>
          </div>
        </div>

        <nav className="hidden md:block border-t border-slate-100 dark:border-slate-800">
          <div className="max-w-5xl mx-auto px-4 flex gap-2">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-4 py-3 text-xs font-bold flex items-center gap-2 border-b-2 transition-colors ${
                    active
                      ? 'border-red-600 text-red-600 dark:text-red-400'
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      {openShortPositions.length > 0 && (
        <div className="max-w-5xl mx-auto px-4 pt-4">
          <div className="bg-purple-50 dark:bg-purple-950/70 border border-purple-300 dark:border-purple-500/40 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-purple-900 dark:text-purple-200">
              <AlertTriangle className="w-4 h-4 text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">尚有未買進回補的當沖先賣單：</span>
                {openShortPositions.map((item) => (
                  <span key={item.id} className="ml-1 font-medium">
                    {item.symbol} {item.name} ({item.unclosedShares} 股)
                  </span>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const target = openShortPositions[0];
                setPrefillTrade({
                  brokerId: target.broker.id,
                  symbol: target.symbol,
                  name: target.name,
                  isEtf: !!target.isEtf,
                  shares: String(target.unclosedShares),
                  tradeType: 'BUY',
                });
                setActiveTab('trade');
              }}
              className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-xs font-bold shrink-0"
            >
              一鍵買進回補
            </button>
          </div>
        </div>
      )}

      <main className="max-w-5xl mx-auto px-4 py-5">
        {activeTab === 'trade' && (
          <TradeTab
            enrichedTxs={enrichedTxs}
            brokers={brokers}
            onAddTransaction={handleAddTransaction}
            onRequestDelete={(tx) => setDeleteTarget(tx)}
            prefillTrade={prefillTrade}
            onClearPrefill={() => setPrefillTrade(null)}
            onGoToHistory={() => setActiveTab('history')}syncConfig={syncConfig}
            showToast={showToast}
          />
        )}

        {activeTab === 'inventory' && (
          <InventoryTab
            openPositions={openPositions}
            pnlMode={pnlMode}
            summaryStats={summaryStats}
            marketPrices={marketPrices}
            onMarketPriceChange={handleMarketPriceChange}
          />
        )}

        {activeTab === 'realized' && (
          <RealizedTab
            realizedTrades={realizedTrades}
            pnlMode={pnlMode}
            brokers={brokers}
          />
        )}

        {activeTab === 'rebate' && (
          <RebateTab
            rebateBatches={rebateBatches}
            pendingRebate={pendingRebate}
            onTogglePaidStatus={handleTogglePaidStatus}
            onGoToSettings={() => setActiveTab('settings')}
          />
        )}
        
        {activeTab === 'history' && (
          <HistoryTab
            enrichedTxs={enrichedTxs}
            brokers={brokers}
            onUpdateTransaction={handleUpdateTransaction}
            onRequestDelete={(tx) => setDeleteTarget(tx)}
            onQuickDayTradeOffset={(tx) => {
              setPrefillTrade({
                brokerId: tx.brokerId,
                symbol: tx.symbol,
                name: tx.name,
                isEtf: !!tx.isEtf,
                shares: String(tx.shares),
                buyPrice: String(tx.price),
                tradeType: 'DAY_TRADE_SELL',
              });
              setActiveTab('trade');
            }}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsTab
            user={user}
            isAdmin={isAdmin}
            maxUsers={MAX_USERS}
            allMembers={allMembers}
            onApproveMember={handleApproveMember}
            onRevokeAndPurgeMember={handleRevokeAndPurgeMember}
            brokers={brokers}
            onSaveBrokers={handleSaveBrokers}
            enrichedTxs={enrichedTxs}
            onLogout={() => signOut(auth)}
            showToast={showToast}
            syncConfig={syncConfig}
            onGenerateSyncToken={handleGenerateSyncToken}
            onSaveGasUrl={handleSaveGasUrl}
          />
        )}

        {activeTab === 'changelog' && (
          <ChangelogTab
            releases={releases}
            isAdmin={isAdmin}
            onPublishRelease={handlePublishRelease}
            onDeleteRelease={handleDeleteRelease}
          />
        )}
      </main>

      <nav className="md:hidden fixed bottom-0 inset-x-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 flex items-center overflow-x-auto no-scrollbar">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 min-w-[56px] shrink-0 py-2.5 px-1 flex flex-col items-center justify-center gap-1 text-[10px] font-bold whitespace-nowrap ${
                active ? 'text-red-600 dark:text-red-400' : 'text-slate-400'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.mobileLabel}</span>
            </button>
          );
        })}
      </nav>

      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="flex items-center gap-2 text-red-600 font-bold text-base">
              <Trash2 className="w-5 h-5" />
              <span>確認刪除此筆交易？</span>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              即將刪除 <strong>{deleteTarget.symbol} {deleteTarget.name}</strong>（{deleteTarget.broker?.name || ''}）之交易紀錄，刪除後系統將重新配對庫存與退佣。
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-sm font-semibold"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold"
              >
                確認刪除
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 新版本自動彈出公告視窗 */}
      <VersionWelcomeModal
        latestRelease={unseenRelease}
        onDismiss={handleDismissWelcomeModal}
      />
    </div>
  );
}