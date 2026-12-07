// ## 主控台：狀態管理、Firebase 監聽與頁籤路由)
// ## 主控台：10人上限控管、管理員審核放行與徹底清空註銷
import React, { useState, useEffect, useMemo } from 'react';
import {
  GoogleAuthProvider,
  signInWithPopup,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  getDocs,
  onSnapshot,
  collection
} from 'firebase/firestore';
import {
  TrendingUp,
  PlusCircle,
  Layers,
  FileSpreadsheet,
  CalendarClock,
  Settings,
  Trash2,
  CheckCircle2,
  AlertCircle,
  BadgePercent,
  LogOut,
  AlertTriangle,
  Clock,
  ShieldAlert
} from 'lucide-react';

import { auth, db, isFirebaseConfigured, APP_ID } from './config/firebase';
import {
  DEFAULT_BROKERS,
  formatCurrency,
  formatNumber,
  getLocalDateTimeString
} from './utils/stockCalc';
import { processMultiBrokerPortfolio } from './utils/portfolioEngine';

import AuthGate from './components/AuthGate';
import TradeTab from './components/TradeTab';
import InventoryTab from './components/InventoryTab';
import RealizedTab from './components/RealizedTab';
import RebateTab from './components/RebateTab';
import SettingsTab from './components/SettingsTab';

// ==========================================
// 【重要】請將下方改為您自己的管理員 Gmail 帳號
// 管理員無需註冊即可直接用 Google 登入，並擁有審核放行與註銷成員的最高權限
// ==========================================
const ADMIN_EMAIL = 'dark01520@gmail.com';
const MAX_USERS_LIMIT = 10; // 最大成員上限 (含管理員)

export default function App() {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [memberStatus, setMemberStatus] = useState('checking'); // 'checking' | 'approved' | 'pending' | 'full' | 'revoked'
  const [allMembers, setAllMembers] = useState([]); // 管理員專用：所有成員名冊

  // 核心業務資料狀態
  const [brokers, setBrokers] = useState(DEFAULT_BROKERS);
  const [transactions, setTransactions] = useState([]);
  const [rebateStatuses, setRebateStatuses] = useState({});
  const [marketPrices, setMarketPrices] = useState({});

  // UI 分頁與顯示狀態
  const [activeTab, setActiveTab] = useState('trades');
  const [pnlMode, setPnlMode] = useState('true');
  const [toast, setToast] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [editingTx, setEditingTx] = useState(null);

  // 交易輸入表單狀態
  const [form, setForm] = useState({
    tradeTime: getLocalDateTimeString(),
    brokerId: DEFAULT_BROKERS[0].id,
    tradeType: 'BUY',
    isEtf: false,
    symbol: '',
    name: '',
    price: '',
    shares: '1000',
    note: ''
  });

  // 篩選狀態
  const [filterBroker, setFilterBroker] = useState('ALL');
  const [filterMonth, setFilterMonth] = useState('ALL');
  const [filterType, setFilterType] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const isAdmin = useMemo(() => {
    return Boolean(user?.email && user.email.toLowerCase() === ADMIN_EMAIL.toLowerCase());
  }, [user]);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  // 1. 監聽 Firebase Auth 狀態
  useEffect(() => {
    if (!auth) {
      setAuthLoading(false);
      return;
    }
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      if (!currentUser) {
        setMemberStatus('checking');
        setTransactions([]);
      }
      setAuthLoading(false);
    });
    return () => unsubscribe();
  }, []);

  // 2. 成員名冊與 10 人上限 / 審核狀態即時監聽
  useEffect(() => {
    if (!user || !db) return;

    const registryCol = collection(db, 'artifacts', APP_ID, 'registry');
    const userRegDoc = doc(db, 'artifacts', APP_ID, 'registry', user.uid);

    // 檢查並建立註冊名冊
    const verifyAndRegisterMember = async () => {
      try {
        const snap = await getDoc(userRegDoc);
        const userIsAdmin = user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();

        if (!snap.exists()) {
          // 檢查目前總人數是否已達 10 人上限 (管理員不受上限阻擋)
          const allSnap = await getDocs(registryCol);
          if (!userIsAdmin && allSnap.size >= MAX_USERS_LIMIT) {
            setMemberStatus('full');
            return;
          }

          await setDoc(userRegDoc, {
            uid: user.uid,
            email: user.email,
            displayName: user.displayName || user.email?.split('@')[0] || '未命名成員',
            role: userIsAdmin ? 'admin' : 'member',
            status: userIsAdmin ? 'approved' : 'pending', // 管理員自動放行，其餘需審核
            createdAt: new Date().toISOString()
          });
        } else if (userIsAdmin && snap.data().status !== 'approved') {
          await updateDoc(userRegDoc, { status: 'approved', role: 'admin' });
        }
      } catch (err) {
        console.error('Member registry check error:', err);
        showToast('讀取成員權限失敗，請確認 Firestore 安全規則是否已更新', 'error');
      }
    };

    verifyAndRegisterMember();

    // 即時監聽當前使用者的放行狀態 (若管理員按下註銷，此處會立刻偵測並踢出)
    const unsubMyStatus = onSnapshot(userRegDoc, (snap) => {
      if (snap.exists()) {
        setMemberStatus(snap.data().status);
      } else if (user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
        setMemberStatus('approved');
      } else {
        setMemberStatus('revoked');
      }
    });

    // 若為管理員，即時監聽全部 10 位成員名單
    let unsubAllMembers = () => {};
    if (user.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
      unsubAllMembers = onSnapshot(registryCol, (snap) => {
        const list = snap.docs
          .map((d) => ({ uid: d.id, ...d.data() }))
          .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
        setAllMembers(list);
      });
    }

    return () => {
      unsubMyStatus();
      unsubAllMembers();
    };
  }, [user]);

  // 3. 只有狀態為 'approved' (已放行) 的成員，才允許載入其專屬交易與券商資料
  useEffect(() => {
    if (!user || !db || memberStatus !== 'approved') return;

    const txCol = collection(db, 'artifacts', APP_ID, 'users', user.uid, 'transactions');
    const unsubTx = onSnapshot(txCol, (snap) => {
      setTransactions(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    const configDoc = doc(db, 'artifacts', APP_ID, 'users', user.uid, 'config', 'userConfig');
    const unsubConfig = onSnapshot(configDoc, (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        if (data.brokers && data.brokers.length > 0) {
          setBrokers(data.brokers);
          setForm((prev) => {
            const exists = data.brokers.some((b) => b.id === prev.brokerId);
            return exists ? prev : { ...prev, brokerId: data.brokers[0].id };
          });
        }
        if (data.rebateStatuses) setRebateStatuses(data.rebateStatuses);
        if (data.marketPrices) setMarketPrices(data.marketPrices);
      }
    });

    return () => {
      unsubTx();
      unsubConfig();
    };
  }, [user, memberStatus]);

  // 同步儲存使用者設定
  const persistUserConfig = async (newBrokers, newRebateStatuses, newMarketPrices) => {
    if (!db || !user || memberStatus !== 'approved') return;
    const configDoc = doc(db, 'artifacts', APP_ID, 'users', user.uid, 'config', 'userConfig');
    await setDoc(
      configDoc,
      {
        brokers: newBrokers,
        rebateStatuses: newRebateStatuses,
        marketPrices: newMarketPrices
      },
      { merge: true }
    );
  };

  // Google Gmail 一鍵登入
  const handleGoogleLogin = async () => {
    if (!auth) {
      showToast('尚未設定 Firebase 環境變數金鑰', 'error');
      return;
    }
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
    } catch (err) {
      console.error('Google login error:', err);
      showToast('Google 登入取消或失敗，請確認網域已加入 Firebase 白名單', 'error');
    }
  };

  // Email / 密碼 登入與註冊
  const handleEmailAuth = async (mode, email, password) => {
    if (!auth) {
      showToast('尚未設定 Firebase 環境變數金鑰', 'error');
      return;
    }
    try {
      if (mode === 'register') {
        await createUserWithEmailAndPassword(auth, email.trim(), password);
        showToast('註冊申請已送出，請等待管理員審核放行');
      } else {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      }
    } catch (err) {
      let msg = '驗證失敗，請檢查帳號與密碼（密碼至少需 6 碼）';
      if (err.code === 'auth/email-already-in-use') msg = '此 Email 已被註冊，請直接切換至登入';
      if (err.code === 'auth/wrong-password' || err.code === 'auth/invalid-credential') msg = '帳號或密碼錯誤';
      if (err.code === 'auth/weak-password') msg = '密碼強度不足，請輸入至少 6 個字元';
      showToast(msg, 'error');
    }
  };

  const handleLogout = async () => {
    if (auth) {
      await signOut(auth);
      setTransactions([]);
      setUser(null);
      setMemberStatus('checking');
      showToast('已安全登出帳號');
    }
  };

  // ==========================================
  // 管理員專屬功能：放行成員 & 徹底註銷成員並清空所有資料
  // ==========================================
  const handleApproveMember = async (targetUid, targetEmail) => {
    if (!isAdmin || !db) return;
    try {
      const targetRegRef = doc(db, 'artifacts', APP_ID, 'registry', targetUid);
      await updateDoc(targetRegRef, {
        status: 'approved',
        approvedAt: new Date().toISOString()
      });
      showToast(`已放行成員：${targetEmail}`);
    } catch (err) {
      console.error('Approve error:', err);
      showToast('放行操作失敗', 'error');
    }
  };

  const handleRevokeAndPurgeMember = async (targetUid, targetEmail) => {
    if (!isAdmin || !db) return;
    if (targetEmail?.toLowerCase() === ADMIN_EMAIL.toLowerCase()) {
      showToast('無法註銷管理員本人帳號', 'error');
      return;
    }

    try {
      // 1. 徹底刪除該成員填寫的所有交易明細 (transactions 子集合)
      const targetTxCol = collection(db, 'artifacts', APP_ID, 'users', targetUid, 'transactions');
      const txSnap = await getDocs(targetTxCol);
      for (const d of txSnap.docs) {
        await deleteDoc(d.ref);
      }

      // 2. 徹底刪除該成員的券商與退佣狀態設定檔 (config/userConfig)
      const targetConfigDoc = doc(db, 'artifacts', APP_ID, 'users', targetUid, 'config', 'userConfig');
      await deleteDoc(targetConfigDoc);

      // 3. 刪除該成員的註冊名冊紀錄 (使其失去登入存取權並釋出 10 人名額)
      const targetRegDoc = doc(db, 'artifacts', APP_ID, 'registry', targetUid);
      await deleteDoc(targetRegDoc);

      showToast(`已徹底註銷 ${targetEmail} 並清空其所有交易與設定資料`);
    } catch (err) {
      console.error('Purge member error:', err);
      showToast('註銷刪除過程發生錯誤，請確認 Firestore Rules 權限', 'error');
    }
  };

  // 執行投資組合與雙向當沖核心演算
  const { enrichedTxs, openPositions, openShortPositions, realizedTrades } = useMemo(() => {
    return processMultiBrokerPortfolio(transactions, brokers, marketPrices);
  }, [transactions, brokers, marketPrices]);

  const rebateBatches = useMemo(() => {
    const groups = {};
    enrichedTxs.forEach((tx) => {
      const key = tx.payoutBatchKey;
      if (!groups[key]) {
        groups[key] = {
          batchKey: key,
          broker: tx.broker,
          monthStr: tx.monthStr,
          payoutDateLabel: tx.payoutDateLabel,
          tradeCount: 0,
          totalTurnover: 0,
          totalRawFee: 0,
          totalRebate: 0,
          isPaid: !!rebateStatuses[key]
        };
      }
      groups[key].tradeCount += 1;
      groups[key].totalTurnover += tx.amount;
      groups[key].totalRawFee += tx.rawFee;
      groups[key].totalRebate += tx.rebate;
    });
    return Object.values(groups).sort((a, b) => b.monthStr.localeCompare(a.monthStr));
  }, [enrichedTxs, rebateStatuses]);

  const availableMonths = useMemo(() => {
    const set = new Set(enrichedTxs.map((t) => t.monthStr));
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [enrichedTxs]);

  const filteredTransactions = useMemo(() => {
    return [...enrichedTxs]
      .sort((a, b) => new Date(b.tradeTime) - new Date(a.tradeTime))
      .filter((tx) => {
        if (filterBroker !== 'ALL' && tx.broker.id !== filterBroker) return false;
        if (filterMonth !== 'ALL' && tx.monthStr !== filterMonth) return false;
        if (filterType === 'DAYTRADE' && tx.tradeType !== 'DAY_TRADE_SELL' && tx.tradeType !== 'SHORT_DAY_TRADE_SELL') return false;
        if (filterType === 'SWING' && (tx.tradeType === 'DAY_TRADE_SELL' || tx.tradeType === 'SHORT_DAY_TRADE_SELL')) return false;
        if (searchQuery.trim()) {
          const q = searchQuery.trim().toLowerCase();
          if (!tx.symbol.toLowerCase().includes(q) && !tx.name.toLowerCase().includes(q)) return false;
        }
        return true;
      });
  }, [enrichedTxs, filterBroker, filterMonth, filterType, searchQuery]);

  const filteredRealized = useMemo(() => {
    return realizedTrades.filter((item) => {
      if (filterBroker !== 'ALL' && item.broker.id !== filterBroker) return false;
      if (filterMonth !== 'ALL' && item.closeMonth !== filterMonth) return false;
      if (filterType === 'DAYTRADE' && !item.isDayTrade) return false;
      if (filterType === 'SWING' && item.isDayTrade) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        if (!item.symbol.toLowerCase().includes(q) && !item.name.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [realizedTrades, filterBroker, filterMonth, filterType, searchQuery]);

  const summaryStats = useMemo(() => {
    const realizedBook = filteredRealized.reduce((acc, r) => acc + r.bookPnL, 0);
    const realizedTrue = filteredRealized.reduce((acc, r) => acc + r.truePnL, 0);
    const realizedRebate = filteredRealized.reduce((acc, r) => acc + r.totalRebate, 0);
    const winCount = filteredRealized.filter((r) => (pnlMode === 'true' ? r.truePnL : r.bookPnL) > 0).length;
    const winRate = filteredRealized.length > 0 ? (winCount / filteredRealized.length) * 100 : 0;

    const invBookCost = openPositions.reduce((acc, p) => acc + p.totalRawCost, 0);
    const invTrueCost = openPositions.reduce((acc, p) => acc + p.totalTrueCost, 0);
    const invMarketVal = openPositions.reduce((acc, p) => acc + p.estMarketValue, 0);
    const invUnrealizedBook = openPositions.reduce((acc, p) => acc + p.unrealizedBookPnL, 0);
    const invUnrealizedTrue = openPositions.reduce((acc, p) => acc + p.unrealizedTruePnL, 0);

    const pendingRebate = rebateBatches
      .filter((b) => !b.isPaid)
      .reduce((acc, b) => acc + b.totalRebate, 0);

    return {
      realizedBook,
      realizedTrue,
      realizedRebate,
      winRate,
      invBookCost,
      invTrueCost,
      invMarketVal,
      invUnrealizedBook,
      invUnrealizedTrue,
      pendingRebate
    };
  }, [filteredRealized, openPositions, rebateBatches, pnlMode]);

  // CRUD 操作函式
  const handleSaveTransaction = async (e) => {
    e.preventDefault();
    if (!form.symbol.trim() || !form.price || !form.shares) {
      showToast('請完整填寫股票代號、價格與股數', 'error');
      return;
    }

    const priceNum = parseFloat(form.price);
    const sharesNum = parseInt(form.shares, 10);
    if (priceNum <= 0 || sharesNum <= 0) {
      showToast('成交價格與股數必須大於 0', 'error');
      return;
    }

    const selectedBroker = brokers.find((b) => b.id === form.brokerId) || brokers[0] || DEFAULT_BROKERS[0];
    const payload = {
      tradeTime: form.tradeTime,
      brokerId: selectedBroker.id,
      tradeType: form.tradeType,
      isEtf: Boolean(form.isEtf),
      symbol: form.symbol.trim().toUpperCase(),
      name: form.name.trim() || form.symbol.trim().toUpperCase(),
      price: priceNum,
      shares: sharesNum,
      note: form.note.trim(),
      updatedAt: new Date().toISOString()
    };

    try {
      if (editingTx) {
        const txRef = doc(db, 'artifacts', APP_ID, 'users', user.uid, 'transactions', editingTx.id);
        await updateDoc(txRef, payload);
        setEditingTx(null);
        showToast('雲端交易紀錄已更新');
      } else {
        const txCol = collection(db, 'artifacts', APP_ID, 'users', user.uid, 'transactions');
        await addDoc(txCol, { ...payload, createdAt: new Date().toISOString() });
        showToast(`已儲存 ${payload.symbol} 紀錄 (${selectedBroker.name})`);
      }
      setForm((prev) => ({ ...prev, price: '', note: '' }));
    } catch (err) {
      console.error('Save tx error:', err);
      showToast('儲存失敗，請稍後再試', 'error');
    }
  };

  const confirmDeleteTransaction = async () => {
    if (!deleteTarget) return;
    try {
      const txRef = doc(db, 'artifacts', APP_ID, 'users', user.uid, 'transactions', deleteTarget.id);
      await deleteDoc(txRef);
      showToast('已刪除該筆交易紀錄');
      setDeleteTarget(null);
    } catch (err) {
      console.error('Delete tx error:', err);
      showToast('刪除失敗', 'error');
    }
  };

  const handleQuickOffset = (tx, mode) => {
    setEditingTx(null);
    setActiveTab('trades');
    if (mode === 'LONG_DT_CLOSE') {
      setForm({
        tradeTime: getLocalDateTimeString(),
        brokerId: tx.broker.id,
        tradeType: 'DAY_TRADE_SELL',
        isEtf: tx.isEtf || false,
        symbol: tx.symbol,
        name: tx.name,
        price: String(tx.price),
        shares: String(tx.shares),
        note: '先買後賣當沖沖銷'
      });
      showToast(`已帶入 ${tx.symbol}「當沖賣出」，請輸入賣出價`);
    } else if (mode === 'SHORT_DT_COVER') {
      setForm({
        tradeTime: getLocalDateTimeString(),
        brokerId: tx.broker.id,
        tradeType: 'BUY',
        isEtf: tx.isEtf || false,
        symbol: tx.symbol,
        name: tx.name,
        price: String(tx.price),
        shares: String(tx.unclosedShares || tx.shares),
        note: '先賣後買當沖回補'
      });
      showToast(`已帶入 ${tx.symbol}「買進回補」，請輸入回補買進價`);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveBrokers = async (updatedBrokers, message) => {
    setBrokers(updatedBrokers);
    await persistUserConfig(updatedBrokers, rebateStatuses, marketPrices);
    showToast(message);
  };

  const toggleRebatePaidStatus = async (batchKey) => {
    const updated = { ...rebateStatuses, [batchKey]: !rebateStatuses[batchKey] };
    setRebateStatuses(updated);
    await persistUserConfig(brokers, updated, marketPrices);
    showToast(updated[batchKey] ? '已標記為「核對入帳」' : '已改回「待入帳」');
  };

  const handleMarketPriceChange = async (symbol, val) => {
    const updated = { ...marketPrices, [symbol]: val };
    setMarketPrices(updated);
    await persistUserConfig(brokers, rebateStatuses, updated);
  };

  const handleLoadSampleData = async () => {
    const now = new Date();
    const yyyy = now.getFullYear();
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');

    const b1 = brokers[0]?.id || 'broker_yuanta';
    const b2 = brokers[1]?.id || b1;

    const samples = [
      {
        tradeTime: `${yyyy}-${mm}-${dd}T09:10`,
        brokerId: b2,
        tradeType: 'BUY',
        isEtf: false,
        symbol: '2330',
        name: '台積電',
        price: 1050,
        shares: 1000,
        note: '先買後賣當沖進場'
      },
      {
        tradeTime: `${yyyy}-${mm}-${dd}T10:25`,
        brokerId: b2,
        tradeType: 'DAY_TRADE_SELL',
        isEtf: false,
        symbol: '2330',
        name: '台積電',
        price: 1055,
        shares: 1000,
        note: '先買後賣當沖獲利'
      },
      {
        tradeTime: `${yyyy}-${mm}-${dd}T11:05`,
        brokerId: b2,
        tradeType: 'SHORT_DAY_TRADE_SELL',
        isEtf: false,
        symbol: '2603',
        name: '長榮',
        price: 215,
        shares: 2000,
        note: '早盤拉高先賣出放空'
      },
      {
        tradeTime: `${yyyy}-${mm}-${dd}T12:40`,
        brokerId: b2,
        tradeType: 'BUY',
        isEtf: false,
        symbol: '2603',
        name: '長榮',
        price: 212,
        shares: 2000,
        note: '回跌買進回補空單'
      },
      {
        tradeTime: `${yyyy}-${mm}-03T13:15`,
        brokerId: b1,
        tradeType: 'BUY',
        isEtf: false,
        symbol: '2317',
        name: '鴻海',
        price: 210,
        shares: 3000,
        note: '主力波段持有'
      }
    ];

    const txCol = collection(db, 'artifacts', APP_ID, 'users', user.uid, 'transactions');
    for (const s of samples) {
      await addDoc(txCol, { ...s, createdAt: new Date().toISOString() });
    }
    showToast('已匯入多券商與雙向當沖範例資料');
  };

  // ==========================================
  // 畫面路由攔截：未登入 / 審核中 / 名額已滿 / 已被註銷
  // ==========================================
  if (authLoading || (user && memberStatus === 'checking')) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-4">
        <div className="w-12 h-12 border-4 border-red-600 border-t-transparent rounded-full animate-spin mb-4"></div>
        <p className="text-slate-600 dark:text-slate-300 font-medium">正在驗證專屬帳本權限...</p>
      </div>
    );
  }

  // 未登入：強制進入註冊/登入閘道 (不開放免註冊使用)
  if (!user) {
    return (
      <AuthGate
        toast={toast}
        maxUsers={MAX_USERS_LIMIT}
        onGoogleLogin={handleGoogleLogin}
        onEmailAuth={handleEmailAuth}
      />
    );
  }

  // 已註冊登入，但尚未經管理員放行 / 超過 10 人上限 / 已被管理員註銷
  if (memberStatus !== 'approved') {
    return (
      <div className="min-h-screen bg-slate-100 dark:bg-slate-950 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 rounded-3xl p-7 shadow-xl border border-slate-200 dark:border-slate-800 text-center space-y-5">
          {memberStatus === 'pending' && (
            <>
              <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
                <Clock className="w-8 h-8" />
              </div>
              <h2 className="text-xl font-bold">帳號已註冊，等待管理員放行</h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                您的帳號 <span className="font-bold text-slate-800 dark:text-slate-200">{user.email}</span> 已成功登記於系統名冊（上限 {MAX_USERS_LIMIT} 人）。請通知管理員在後台點擊「放行」後重新整理即可開始記帳。
              </p>
            </>
          )}

          {memberStatus === 'full' && (
            <>
              <div className="w-14 h-14 rounded-2xl bg-red-100 text-red-600 flex items-center justify-center mx-auto">
                <ShieldAlert className="w-8 h-8" />
              </div>
              <h2 className="text-xl font-bold">系統註冊名額已滿 ({MAX_USERS_LIMIT}/{MAX_USERS_LIMIT} 人)</h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                本系統僅限私人團隊 {MAX_USERS_LIMIT} 位成員使用，目前名額已額滿，無法建立新帳本空間。
              </p>
            </>
          )}

          {memberStatus === 'revoked' && (
            <>
              <div className="w-14 h-14 rounded-2xl bg-slate-200 text-slate-700 flex items-center justify-center mx-auto">
                <AlertTriangle className="w-8 h-8" />
              </div>
              <h2 className="text-xl font-bold">此帳號已被管理員註銷</h2>
              <p className="text-xs text-slate-500 leading-relaxed">
                您的使用權限已終止，且該帳號先前填寫的所有交易與設定資料皆已從資料庫徹底清空。
              </p>
            </>
          )}

          <div className="pt-2 flex gap-2 justify-center">
            <button
              onClick={() => window.location.reload()}
              className="px-4 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
            >
              重新檢查放行狀態
            </button>
            <button
              onClick={handleLogout}
              className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold"
            >
              登出切換帳號
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 待審核成員數量提示徽章 (僅管理員可見)
  const pendingMembersCount = isAdmin ? allMembers.filter((m) => m.status === 'pending').length : 0;

  const navTabs = [
    { id: 'trades', label: '交易與明細', shortLabel: '交易', icon: PlusCircle },
    { id: 'inventory', label: '目前庫存', shortLabel: '庫存', icon: Layers, badge: openPositions.length + openShortPositions.length },
    { id: 'realized', label: '已實現損益', shortLabel: '損益', icon: FileSpreadsheet },
    { id: 'rebate', label: '退佣對帳', shortLabel: '退佣', icon: CalendarClock },
    { id: 'settings', label: isAdmin ? '券商與成員管理' : '券商與安全', shortLabel: '設定', icon: Settings, badge: pendingMembersCount }
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 pb-24 md:pb-12">
      {/* 全域 Toast */}
      {toast && (
        <div className="fixed top-4 right-4 z-50 max-w-sm">
          <div
            className={`flex items-center gap-2.5 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium ${
              toast.type === 'error'
                ? 'bg-red-600 text-white border-red-700'
                : 'bg-slate-900 text-white border-slate-700 dark:bg-slate-800'
            }`}
          >
            {toast.type === 'error' ? <AlertCircle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {/* 刪除交易確認 Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 dark:border-slate-800">
            <h3 className="text-lg font-bold flex items-center gap-2">
              <Trash2 className="w-5 h-5 text-red-600" />
              確認刪除此筆交易？
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              即將刪除 <span className="font-bold text-slate-900 dark:text-white">{deleteTarget.symbol} {deleteTarget.name}</span>（{deleteTarget.broker?.name}）之交易紀錄，刪除後系統將重新配對庫存與退佣。
            </p>
            <div className="mt-6 flex justify-end gap-3">
              <button
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl text-sm font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800"
              >
                取消
              </button>
              <button
                onClick={confirmDeleteTransaction}
                className="px-4 py-2 rounded-xl text-sm font-medium bg-red-600 hover:bg-red-700 text-white"
              >
                確認刪除
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 頂部導覽列 */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-red-600 to-rose-700 flex items-center justify-center text-white shadow-xs">
              <TrendingUp className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-sm sm:text-base font-bold tracking-tight flex items-center gap-1.5">
                台股多券商當沖與退佣帳本
                {isAdmin && (
                  <span className="px-1.5 py-0.5 text-[10px] rounded bg-amber-100 text-amber-800 font-bold">
                    管理員
                  </span>
                )}
              </h1>
              <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-500"></span>
                <span className="truncate max-w-[160px] sm:max-w-[240px]">{user?.email}</span>
              </div>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-1 bg-slate-100 dark:bg-slate-800/80 p-1 rounded-xl">
            {navTabs.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-all ${
                    isActive
                      ? 'bg-white dark:bg-slate-900 text-red-600 dark:text-red-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{tab.label}</span>
                  {tab.badge > 0 && (
                    <span className="ml-1 px-1.5 py-0.2 text-xs rounded-full bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300">
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-3">
            <div className="text-right hidden sm:block">
              <div className="text-[10px] text-slate-400">待入帳退佣總額</div>
              <div className="text-sm font-bold font-mono text-amber-600 dark:text-amber-400">
                {formatCurrency(summaryStats.pendingRebate)}
              </div>
            </div>
            <button
              onClick={handleLogout}
              title="安全登出帳號"
              className="p-2 rounded-xl text-slate-500 hover:text-red-600 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* 主內容區 */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-5 space-y-6">
        {isAdmin && pendingMembersCount > 0 && (
          <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 rounded-2xl p-4 flex items-center justify-between gap-3">
            <div className="text-xs sm:text-sm font-bold text-amber-900 dark:text-amber-200">
              目前有 {pendingMembersCount} 位新註冊成員正在等待您審核放行！
            </div>
            <button
              onClick={() => setActiveTab('settings')}
              className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0"
            >
              前往審核放行
            </button>
          </div>
        )}

        {openShortPositions.length > 0 && (
          <div className="bg-purple-50 dark:bg-purple-950/40 border border-purple-300 dark:border-purple-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-purple-600 dark:text-purple-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-bold text-purple-900 dark:text-purple-200">
                  您有 {openShortPositions.length} 筆「先賣後買當沖空單」尚未買進回補！
                </div>
                <div className="text-xs text-purple-700 dark:text-purple-300 mt-0.5">
                  請務必於今日收盤前完成買進回補，避免產生借券/標借費用。
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {openShortPositions.map((sp) => (
                <button
                  key={sp.id}
                  onClick={() => handleQuickOffset(sp, 'SHORT_DT_COVER')}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-700 text-white shadow-xs"
                >
                  回補 {sp.symbol} ({formatNumber(sp.unclosedShares)}股)
                </button>
              ))}
            </div>
          </div>
        )}

        {(activeTab === 'inventory' || activeTab === 'realized') && (
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-600 dark:text-amber-400">
                <BadgePercent className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-bold">損益計算基準切換</div>
                <div className="text-xs text-slate-500">
                  {pnlMode === 'true'
                    ? '已加回各券商對應折數之退佣金額（顯示真正淨損益）'
                    : '以成交當下「未折讓原價手續費」計算（與券商 App 帳面一致）'}
                </div>
              </div>
            </div>

            <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-xl shrink-0">
              <button
                onClick={() => setPnlMode('book')}
                className={`flex-1 sm:flex-initial px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all ${
                  pnlMode === 'book'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                帳面未折讓損益
              </button>
              <button
                onClick={() => setPnlMode('true')}
                className={`flex-1 sm:flex-initial px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all ${
                  pnlMode === 'true'
                    ? 'bg-red-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                扣除退佣真正損益
              </button>
            </div>
          </div>
        )}

        {activeTab === 'trades' && (
          <TradeTab
            brokers={brokers}
            form={form}
            setForm={setForm}
            editingTx={editingTx}
            setEditingTx={setEditingTx}
            onSaveTransaction={handleSaveTransaction}
            filteredTransactions={filteredTransactions}
            hasAnyTransactions={transactions.length > 0}
            onLoadSampleData={handleLoadSampleData}
            onQuickOffset={handleQuickOffset}
            onDeleteTarget={setDeleteTarget}
            filterBroker={filterBroker}
            setFilterBroker={setFilterBroker}
            filterMonth={filterMonth}
            setFilterMonth={setFilterMonth}
            filterType={filterType}
            setFilterType={setFilterType}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            availableMonths={availableMonths}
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
            filteredRealized={filteredRealized}
            pnlMode={pnlMode}
            summaryStats={summaryStats}
            brokers={brokers}
            availableMonths={availableMonths}
            filterBroker={filterBroker}
            setFilterBroker={setFilterBroker}
            filterMonth={filterMonth}
            setFilterMonth={setFilterMonth}
            filterType={filterType}
            setFilterType={setFilterType}
          />
        )}

        {activeTab === 'rebate' && (
          <RebateTab
            rebateBatches={rebateBatches}
            pendingRebate={summaryStats.pendingRebate}
            onTogglePaidStatus={toggleRebatePaidStatus}
            onGoToSettings={() => setActiveTab('settings')}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsTab
            user={user}
            isAdmin={isAdmin}
            maxUsers={MAX_USERS_LIMIT}
            allMembers={allMembers}
            onApproveMember={handleApproveMember}
            onRevokeAndPurgeMember={handleRevokeAndPurgeMember}
            brokers={brokers}
            onSaveBrokers={handleSaveBrokers}
            enrichedTxs={enrichedTxs}
            onLogout={handleLogout}
            showToast={showToast}
          />
        )}
      </main>

      {/* 手機版底部固定 App 導覽列 */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 px-2 py-1.5">
        <div className="grid grid-cols-5 gap-1">
          {navTabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`relative flex flex-col items-center justify-center py-1.5 rounded-xl transition-all ${
                  isActive
                    ? 'text-red-600 dark:text-red-400 bg-red-50/70 dark:bg-red-950/40'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-bold mt-0.5">{tab.shortLabel}</span>
                {tab.badge > 0 && (
                  <span className="absolute top-1 right-3 w-4 h-4 text-[10px] font-bold rounded-full bg-red-600 text-white flex items-center justify-center">
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
