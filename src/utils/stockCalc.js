//  ## 純函式：台股手續費、證交稅、退佣與幣別格式化
export const STATUTORY_FEE_RATE = 0.001425; // 法定手續費 0.1425%

export const DEFAULT_BROKERS = [
  {
    id: 'broker_yuanta',
    name: '台新證券 (主力波段)',
    discountRate: 2.8,
    rebateType: 'next_month',
    payoutDay: 10,
    minFeeRegular: 20,
    minFeeOddLot: 1,
    color: 'red',
  },
  {
    id: 'broker_kgi',
    name: '兆豐證券 (當沖專用)',
    discountRate: 1.8,
    rebateType: 'next_month',
    payoutDay: 10,
    minFeeRegular: 20,
    minFeeOddLot: 1,
    color: 'blue',
  },
];

export const POPULAR_STOCKS = [
  { code: '2330', name: '台積電', isEtf: false },
  { code: '2317', name: '鴻海', isEtf: false },
  { code: '2454', name: '聯發科', isEtf: false },
  { code: '2603', name: '長榮', isEtf: false },
  { code: '3231', name: '緯創', isEtf: false },
  { code: '2382', name: '廣達', isEtf: false },
  { code: '0050', name: '元大台灣50', isEtf: true },
  { code: '0056', name: '元大高股息', isEtf: true },
  { code: '00878', name: '國泰永續高股息', isEtf: true },
  { code: '00919', name: '群益台灣精選高息', isEtf: true },
];

export const BROKER_BADGE_COLORS = {
  red: 'bg-red-100 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800',
  blue: 'bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
  amber: 'bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  purple: 'bg-purple-100 text-purple-700 border-purple-200 dark:bg-purple-950/60 dark:text-purple-300 dark:border-purple-800',
  emerald: 'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
};

/**
 * 計算未折讓原價手續費 (無條件捨去至整數，套用整股/零股低消)
 */
export function calculateRawFee(price, shares, broker) {
  const amount = Number(price) * Number(shares);
  if (amount <= 0) return 0;
  const raw = Math.floor(amount * STATUTORY_FEE_RATE);
  const isOddLot = Number(shares) < 1000;
  const minFee = isOddLot
    ? Number(broker?.minFeeOddLot ?? 1)
    : Number(broker?.minFeeRegular ?? 20);
  return Math.max(raw, minFee);
}

/**
 * 計算單筆交易預估退佣金額
 */
export function calculateRebate(rawFee, discountRate) {
  if (rawFee <= 0) return 0;
  const rate = Number(discountRate);
  if (isNaN(rate) || rate >= 10) return 0;
  if (rate <= 0) return rawFee;
  const actualPaid = Math.floor(rawFee * (rate / 10));
  return Math.max(0, rawFee - actualPaid);
}

/**
 * 計算證交稅 (僅賣出時課徵)
 */
export function calculateTax(tradeType, price, shares, isEtf) {
  const isSell =
    tradeType === 'SELL' ||
    tradeType === 'DAY_SELL' ||
    tradeType === 'DAY_SHORT_SELL' ||
    tradeType === 'DAY_TRADE_SELL' ||
    tradeType === 'SHORT_DAY_TRADE_SELL';
  if (!isSell) return 0;

  const amount = Number(price) * Number(shares);
  if (amount <= 0) return 0;

  let taxRate = 0.003;
  if (isEtf) {
    taxRate = 0.001;
  } else if (
    tradeType === 'DAY_SELL' ||
    tradeType === 'DAY_SHORT_SELL' ||
    tradeType === 'DAY_TRADE_SELL' ||
    tradeType === 'SHORT_DAY_TRADE_SELL'
  ) {
    taxRate = 0.0015;
  }
  return Math.floor(amount * taxRate);
}

/**
 * 計算預期退佣入帳日期字串
 */
export function getExpectedPayoutDate(tradeDateStr, broker) {
  if (!broker || broker.rebateType === 'daily') {
    return `${tradeDateStr} (日退/次日入帳)`;
  }
  const [yStr, mStr] = tradeDateStr.slice(0, 7).split('-');
  let nextY = parseInt(yStr, 10);
  let nextM = parseInt(mStr, 10) + 1;
  if (nextM > 12) {
    nextM = 1;
    nextY += 1;
  }
  const day = String(
    Math.min(28, Math.max(1, parseInt(broker.payoutDay || broker.rebateDay || 15, 10)))
  ).padStart(2, '0');
  return `${nextY}-${String(nextM).padStart(2, '0')}-${day}`;
}

/**
 * ✅ 供新版 TradeTab.jsx 即時試算列呼叫的整合函式
 */
export function calcTradeFees({
  price = 0,
  shares = 0,
  isSell = false,
  isDayTrade = false,
  isEtf = false,
  discount = 10,
}) {
  const p = Number(price) || 0;
  const s = Number(shares) || 0;
  const amount = Math.round(p * s);
  if (amount <= 0) {
    return { amount: 0, rawFee: 0, discountedFee: 0, rebate: 0, tax: 0, netAmount: 0 };
  }
  const rawFee = calculateRawFee(p, s, null);
  const rebate = calculateRebate(rawFee, discount);
  const discountedFee = Math.max(0, rawFee - rebate);
  const tradeType = isSell ? (isDayTrade ? 'DAY_TRADE_SELL' : 'SELL') : 'BUY';
  const tax = calculateTax(tradeType, p, s, isEtf);
  const netAmount = isSell ? amount - rawFee - tax : -(amount + rawFee);

  return { amount, rawFee, discountedFee, rebate, tax, netAmount };
}

export const formatCurrency = (num) => {
  const val = Math.round(num || 0);
  return new Intl.NumberFormat('zh-TW', {
    style: 'currency',
    currency: 'TWD',
    maximumFractionDigits: 0,
  }).format(val);
};

export const formatNumber = (num) => new Intl.NumberFormat('zh-TW').format(num || 0);

export const getPnLColorClass = (val) => {
  if (val > 0) return 'text-red-600 dark:text-red-400';
  if (val < 0) return 'text-emerald-600 dark:text-emerald-400';
  return 'text-slate-600 dark:text-slate-400';
};

export const getPnLBgClass = (val) => {
  if (val > 0)
    return 'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800';
  if (val < 0)
    return 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
  return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
};

export const getLocalDateTimeString = () => {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now - offset).toISOString().slice(0, 16);
};


/**
 * 雙向先進先出（FIFO）庫存與已實現損益計算引擎：
 * 1. 支援「先買後賣（現股買進 → 一般賣出 / 當沖賣出）」
 * 2. 支援「先賣後買（當沖先賣 → 現股買進回補）」
 * 3. 支援「部分平倉（例如庫存 2 張、波段賣 1 張，自動扣減 1 張庫存並結算 1 張損益）」
 * 4. 同分鐘多筆成交自動依「BUY / SHORT_DAY_TRADE_SELL 優先、SELL / DAY_TRADE_SELL 在後」精準配對
 */
export function calculatePortfolioAndPnL(rawTransactions, brokers) {
  const brokerMap = new Map((brokers || []).map((b) => [b.id, b]));
  const fallbackBroker = brokers?.[0] || {
    id: 'default',
    name: '預設券商',
    discountRate: 2.8,
    rebateType: 'next_month',
    payoutDay: 15,
    minFeeRegular: 20,
    minFeeOddLot: 1,
    color: 'red',
  };

  // 1. 補齊每筆交易的基礎費用與退佣資訊
  const enriched = (rawTransactions || []).map((tx) => {
    const broker = brokerMap.get(tx.brokerId) || fallbackBroker;
    const price = Number(tx.price) || 0;
    const shares = Number(tx.shares) || 0;
    const amount = Math.round(price * shares);
    const rawFee = calculateRawFee(price, shares, broker);
    const rebate = calculateRebate(rawFee, broker.discountRate ?? 10);
    const tax = calculateTax(tx.tradeType, price, shares, !!tx.isEtf);

    // 計算預計退佣入帳日標籤
    let payoutDateLabel = '次日入帳';
    if (broker.rebateType !== 'daily' && tx.tradeTime) {
      const d = new Date(tx.tradeTime);
      if (!isNaN(d.getTime())) {
        const nextMonth = new Date(d.getFullYear(), d.getMonth() + 1, broker.payoutDay || 15);
        payoutDateLabel = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, '0')}-${String(nextMonth.getDate()).padStart(2, '0')}`;
      }
    }

    return {
      ...tx,
      broker,
      price,
      shares,
      amount,
      rawFee,
      rebate,
      tax,
      payoutDateLabel,
    };
  });

  // 2. 依時間正序排列（若時間完全相同，同日先買後賣時讓 BUY 排在 SELL 前面；先賣後買則讓 SHORT 排在 BUY 前面）
  const chronological = [...enriched].sort((a, b) => {
    const tA = a.tradeTime || '';
    const tB = b.tradeTime || '';
    if (tA !== tB) return tA.localeCompare(tB);

    const priority = {
      SHORT_DAY_TRADE_SELL: 1,
      BUY: 2,
      DAY_TRADE_SELL: 3,
      SELL: 4,
    };
    return (priority[a.tradeType] || 9) - (priority[b.tradeType] || 9);
  });

  // 依「券商_股票代號」建立多單庫存佇列（longLots）與空單待回補佇列（shortLots）
  const longLotsMap = new Map();
  const shortLotsMap = new Map();
  const realizedTrades = [];

  const getQueue = (map, key) => {
    if (!map.has(key)) map.set(key, []);
    return map.get(key);
  };

  for (const tx of chronological) {
    const key = `${tx.brokerId}_${tx.symbol}`;
    const longQueue = getQueue(longLotsMap, key);
    const shortQueue = getQueue(shortLotsMap, key);

    if (tx.tradeType === 'BUY') {
      let remainingShares = tx.shares;

      // A. 若先前有「先賣後買」的空單待回補，優先進行空單回補平倉！
      while (remainingShares > 0 && shortQueue.length > 0) {
        const openShort = shortQueue[0];
        const matchedShares = Math.min(remainingShares, openShort.remainingShares);

        const sellRatio = matchedShares / openShort.totalShares;
        const buyRatio = matchedShares / tx.shares;

        const sellAmount = Math.round(openShort.price * matchedShares);
        const sellFee = Math.round(openShort.rawFee * sellRatio);
        const sellTax = Math.round(openShort.tax * sellRatio);
        const sellRebate = Math.round(openShort.rebate * sellRatio);

        const buyAmount = Math.round(tx.price * matchedShares);
        const buyFee = Math.round(tx.rawFee * buyRatio);
        const buyRebate = Math.round(tx.rebate * buyRatio);

        const totalRebate = sellRebate + buyRebate;
        const bookPnL = sellAmount - sellFee - sellTax - (buyAmount + buyFee);
        const truePnL = bookPnL + totalRebate;

        realizedTrades.push({
          id: `${openShort.txId}_${tx.id}_${matchedShares}`,
          brokerId: tx.brokerId,
          broker: tx.broker,
          symbol: tx.symbol,
          name: tx.name,
          isEtf: !!tx.isEtf,
          tradeType: 'SHORT_DAY_TRADE_SELL',
          openTime: openShort.tradeTime,
          closeTime: tx.tradeTime,
          shares: matchedShares,
          buyPrice: tx.price,
          sellPrice: openShort.price,
          buyAmount,
          sellAmount,
          rawFee: buyFee + sellFee,
          tax: sellTax,
          rebate: totalRebate,
          bookPnL,
          truePnL,
        });

        openShort.remainingShares -= matchedShares;
        remainingShares -= matchedShares;
        if (openShort.remainingShares <= 0) shortQueue.shift();
      }

      // B. 剩餘買進股數進入多單庫存（若買 2 張，這裡就是 2000 股）
      if (remainingShares > 0) {
        longQueue.push({
          txId: tx.id,
          brokerId: tx.brokerId,
          broker: tx.broker,
          symbol: tx.symbol,
          name: tx.name,
          isEtf: !!tx.isEtf,
          tradeTime: tx.tradeTime,
          price: tx.price,
          totalShares: tx.shares,
          remainingShares,
          rawFee: tx.rawFee,
          rebate: tx.rebate,
        });
      }
    } else {
      // SELL / DAY_TRADE_SELL / SHORT_DAY_TRADE_SELL
      let remainingShares = tx.shares;

      // A. 若是多單庫存賣出（先買後賣，或波段庫存 2 張賣 1 張），依 FIFO 扣減庫存並結算損益
      while (remainingShares > 0 && longQueue.length > 0) {
        const openLong = longQueue[0];
        const matchedShares = Math.min(remainingShares, openLong.remainingShares);

        const buyRatio = matchedShares / openLong.totalShares;
        const sellRatio = matchedShares / tx.shares;

        const buyAmount = Math.round(openLong.price * matchedShares);
        const buyFee = Math.round(openLong.rawFee * buyRatio);
        const buyRebate = Math.round(openLong.rebate * buyRatio);

        const sellAmount = Math.round(tx.price * matchedShares);
        const sellFee = Math.round(tx.rawFee * sellRatio);
        const sellTax = Math.round(tx.tax * sellRatio);
        const sellRebate = Math.round(tx.rebate * sellRatio);

        const totalRebate = buyRebate + sellRebate;
        const bookPnL = sellAmount - sellFee - sellTax - (buyAmount + buyFee);
        const truePnL = bookPnL + totalRebate;

        realizedTrades.push({
          id: `${openLong.txId}_${tx.id}_${matchedShares}`,
          brokerId: tx.brokerId,
          broker: tx.broker,
          symbol: tx.symbol,
          name: tx.name,
          isEtf: !!tx.isEtf,
          tradeType: tx.tradeType === 'SHORT_DAY_TRADE_SELL' ? 'DAY_TRADE_SELL' : tx.tradeType,
          openTime: openLong.tradeTime,
          closeTime: tx.tradeTime,
          shares: matchedShares,
          buyPrice: openLong.price,
          sellPrice: tx.price,
          buyAmount,
          sellAmount,
          rawFee: buyFee + sellFee,
          tax: sellTax,
          rebate: totalRebate,
          bookPnL,
          truePnL,
        });

        // 扣減該筆庫存剩餘股數（2000 股賣 1000 股後，openLong.remainingShares 自動變為 1000 股留在庫存）
        openLong.remainingShares -= matchedShares;
        remainingShares -= matchedShares;
        if (openLong.remainingShares <= 0) longQueue.shift();
      }

      // B. 若無多單庫存卻執行賣出（當沖先賣後買），進入空單待回補佇列，等後續 BUY 單進來自動平倉計算損益
      if (remainingShares > 0) {
        shortQueue.push({
          txId: tx.id,
          brokerId: tx.brokerId,
          broker: tx.broker,
          symbol: tx.symbol,
          name: tx.name,
          isEtf: !!tx.isEtf,
          tradeTime: tx.tradeTime,
          price: tx.price,
          totalShares: tx.shares,
          remainingShares,
          rawFee: tx.rawFee,
          tax: tx.tax,
          rebate: tx.rebate,
        });
      }
    }
  }

  // 3. 彙整尚未賣出的剩餘庫存清單（每筆皆已精準反映部分賣出後的剩餘股數與按比例分攤成本）
  const holdings = [];
  for (const lots of longLotsMap.values()) {
    for (const lot of lots) {
      if (lot.remainingShares > 0) {
        const ratio = lot.remainingShares / lot.totalShares;
        const remainAmount = Math.round(lot.price * lot.remainingShares);
        const remainFee = Math.round(lot.rawFee * ratio);
        const remainRebate = Math.round(lot.rebate * ratio);

        holdings.push({
          ...lot,
          shares: lot.remainingShares,
          amount: remainAmount,
          rawFee: remainFee,
          rebate: remainRebate,
          netCost: remainAmount + remainFee - remainRebate,
        });
      }
    }
  }

  // 最新交易排在最前面供明細展示
  const enrichedTxsDesc = [...chronological].reverse();
  const realizedDesc = [...realizedTrades].reverse();

  return {
    enrichedTxs: enrichedTxsDesc,
    holdings,
    realizedTrades: realizedDesc,
  };
}