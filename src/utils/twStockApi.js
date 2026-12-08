// src/utils/twStockApi.js
let cachedTwStocks = null;
const refPriceCache = new Map();

/**
 * 載入台股（上市 + 上櫃 + ETF）完整股票代號與名稱總表
 */
export async function loadAllTwStocks() {
  if (cachedTwStocks && cachedTwStocks.length > 0) {
    return cachedTwStocks;
  }

  const fallbackList = [
    { code: '2330', name: '台積電', isEtf: false },
    { code: '2317', name: '鴻海', isEtf: false },
    { code: '2454', name: '聯發科', isEtf: false },
    { code: '2303', name: '聯電', isEtf: false },
    { code: '2492', name: '華新科', isEtf: false },
    { code: '2603', name: '長榮', isEtf: false },
    { code: '2609', name: '陽明', isEtf: false },
    { code: '2615', name: '萬海', isEtf: false },
    { code: '2881', name: '富邦金', isEtf: false },
    { code: '2882', name: '國泰金', isEtf: false },
    { code: '2891', name: '中信金', isEtf: false },
    { code: '3231', name: '緯創', isEtf: false },
    { code: '2382', name: '廣達', isEtf: false },
    { code: '6669', name: '緯穎', isEtf: false },
    { code: '3017', name: '奇鋐', isEtf: false },
    { code: '0050', name: '元大台灣50', isEtf: true },
    { code: '0056', name: '元大高股息', isEtf: true },
    { code: '00878', name: '國泰永續高股息', isEtf: true },
    { code: '00919', name: '群益台灣精選高息', isEtf: true },
    { code: '00929', name: '復華台灣科技優息', isEtf: true },
    { code: '00940', name: '元大台灣價值高息', isEtf: true },
    { code: '00632R', name: '元大台灣50反1', isEtf: true },
  ];

  try {
    const res = await fetch('https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockInfo');
    if (!res.ok) throw new Error('FinMind API 連線異常');
    const json = await res.json();
    const rows = json?.data || [];

    const map = new Map();
    rows.forEach((item) => {
      const code = String(item.stock_id || '').trim().toUpperCase();
      const name = String(item.stock_name || '').trim();
      if (!code || !name) return;
      // 排除權證（通常為 6 碼且開頭為 03~08 或末碼為 P/B/C/Q/X/Y）
      if (code.length === 6 && !code.startsWith('00')) return;

      const isEtf =
        code.startsWith('00') ||
        String(item.industry_category || '').toUpperCase().includes('ETF');

      if (!map.has(code)) {
        map.set(code, { code, name, isEtf });
      }
    });

    if (map.size > 500) {
      cachedTwStocks = Array.from(map.values());
      return cachedTwStocks;
    }
  } catch (err) {
    console.warn('載入台股總表改用內建精選清單：', err);
  }

  cachedTwStocks = fallbackList;
  return cachedTwStocks;
}

/**
 * 模糊搜尋台股代號或名稱（代號前綴優先排序）
 */
export function searchTwStocks(masterStocks, keyword) {
  const q = String(keyword || '').trim().toUpperCase();
  if (!q || !Array.isArray(masterStocks)) return [];

  const exact = [];
  const prefix = [];
  const partial = [];

  for (const s of masterStocks) {
    if (s.code === q || s.name.toUpperCase() === q) {
      exact.push(s);
    } else if (s.code.startsWith(q) || s.name.toUpperCase().startsWith(q)) {
      prefix.push(s);
    } else if (s.code.includes(q) || s.name.toUpperCase().includes(q)) {
      partial.push(s);
    }
    if (exact.length + prefix.length + partial.length >= 25) break;
  }

  return [...exact, ...prefix, ...partial].slice(0, 15);
}

/**
 * 依據台股（一般股票 / ETF）升降單位級距計算精準的平盤、漲停(+10%)、跌停(-10%)價格
 */
export function calcTwLimitPrices(refPrice, isEtf = false) {
  const base = Number(refPrice);
  if (!base || base <= 0.05) return null;

  const getTick = (p) => {
    if (isEtf) {
      return p < 50 ? 0.01 : 0.05;
    }
    if (p < 10) return 0.01;
    if (p < 50) return 0.05;
    if (p < 100) return 0.1;
    if (p < 500) return 0.5;
    if (p < 1000) return 1;
    return 5;
  };

  const decimals = isEtf || base < 100 ? 2 : base < 1000 ? 1 : 0;
  const roundFixed = (val) => Number(val.toFixed(decimals));

  const rawUp = base * 1.1;
  const upTick = getTick(rawUp);
  let limitUp = Math.floor((rawUp + 1e-9) / upTick) * upTick;
  const verifyUpTick = getTick(limitUp);
  limitUp = Math.floor((limitUp + 1e-9) / verifyUpTick) * verifyUpTick;

  const rawDown = base * 0.9;
  const downTick = getTick(rawDown);
  let limitDown = Math.ceil((rawDown - 1e-9) / downTick) * downTick;
  const verifyDownTick = getTick(limitDown);
  limitDown = Math.ceil((limitDown - 1e-9) / verifyDownTick) * verifyDownTick;

  return {
    flat: roundFixed(base),
    limitUp: roundFixed(limitUp),
    limitDown: roundFixed(limitDown),
  };
}

/**
 * 毫秒級取得台股平盤(昨收)與最新市價：
 * - localhost 開發環境：走 Vite 內建 Proxy 直連 Yahoo Finance（0.1 秒內回應）
 * - Vercel 正式環境：走自建 /api/quote Serverless 端點
 */
export async function fetchTwStockRefPrice(symbol) {
  const code = String(symbol || '').trim().toUpperCase();
  if (!code) return null;

  if (refPriceCache.has(code)) {
    return refPriceCache.get(code);
  }

  const isLocal =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  // 1. 本地開發環境：直接走 Vite Proxy 同時競速查詢上市(.TW)與上櫃(.TWO)
  if (isLocal) {
    const fetchLocalYahoo = async (suffix) => {
      try {
        const res = await fetch(
          `/api/yahoo-tw/v8/finance/chart/${code}${suffix}?interval=1d&range=2d`
        );
        if (!res.ok) return null;
        const json = await res.json();
        const meta = json?.chart?.result?.[0]?.meta;
        const prevClose = Number(meta?.chartPreviousClose || meta?.previousClose);
        const regularPrice = Number(meta?.regularMarketPrice);
        if (prevClose > 0.1) {
          return {
            refPrice: prevClose,
            lastPrice: regularPrice > 0.1 ? regularPrice : prevClose,
          };
        }
        return null;
      } catch {
        return null;
      }
    };

    const results = await Promise.all([fetchLocalYahoo('.TW'), fetchLocalYahoo('.TWO')]);
    const valid = results.find((r) => r && r.refPrice > 0.1) || null;
    if (valid) {
      refPriceCache.set(code, valid);
      return valid;
    }
  }

  // 2. 線上部署環境：走 Vercel Serverless /api/quote
  try {
    const res = await fetch(`/api/quote?symbol=${encodeURIComponent(code)}`);
    if (res.ok) {
      const data = await res.json();
      if (data?.refPrice > 0.1) {
        refPriceCache.set(code, data);
        return data;
      }
    }
  } catch {
    // 忽略錯誤
  }

  return null;
}