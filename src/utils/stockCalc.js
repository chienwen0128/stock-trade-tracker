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