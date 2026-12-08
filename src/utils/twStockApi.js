// 內建熱門上市櫃權值股與 ETF 離線備援庫（確保無網路或官方 API 限流時仍可秒搜）
const FALLBACK_STOCKS = [
  { code: '2330', name: '台積電', isEtf: false },
  { code: '2317', name: '鴻海', isEtf: false },
  { code: '2454', name: '聯發科', isEtf: false },
  { code: '2308', name: '台達電', isEtf: false },
  { code: '2382', name: '廣達', isEtf: false },
  { code: '2881', name: '富邦金', isEtf: false },
  { code: '2882', name: '國泰金', isEtf: false },
  { code: '2891', name: '中信金', isEtf: false },
  { code: '2603', name: '長榮', isEtf: false },
  { code: '2609', name: '陽明', isEtf: false },
  { code: '2615', name: '萬海', isEtf: false },
  { code: '3231', name: '緯創', isEtf: false },
  { code: '6669', name: '緯穎', isEtf: false },
  { code: '3017', name: '奇鋐', isEtf: false },
  { code: '2303', name: '聯電', isEtf: false },
  { code: '3711', name: '日月光投控', isEtf: false },
  { code: '2357', name: '華碩', isEtf: false },
  { code: '3008', name: '大立光', isEtf: false },
  { code: '2412', name: '中華電', isEtf: false },
  { code: '1216', name: '統一', isEtf: false },
  { code: '0050', name: '元大台灣50', isEtf: true },
  { code: '0056', name: '元大高股息', isEtf: true },
  { code: '00878', name: '國泰永續高股息', isEtf: true },
  { code: '00919', name: '群益台灣精選高息', isEtf: true },
  { code: '00929', name: '復華台灣科技優息', isEtf: true },
  { code: '00940', name: '元大台灣價值高息', isEtf: true },
  { code: '00713', name: '元大台灣高息低波', isEtf: true },
  { code: '006208', name: '富邦台50', isEtf: true },
  { code: '00632R', name: '元大台灣50反1', isEtf: true },
  { code: '00679B', name: '元大美債20年', isEtf: true },
  { code: '00687B', name: '國泰20年美債', isEtf: true },
];

let cachedStockList = null;
let fetchPromise = null;

/**
 * 取得全台灣上市 (TWSE) 與上櫃 (TPEx) 股票與 ETF 清單
 * 透過免費公開資料源並搭配 sessionStorage 快取，避免重複請求
 */
export async function loadAllTwStocks() {
  if (cachedStockList) return cachedStockList;

  // 1. 檢查瀏覽器本地快取（當日有效）
  try {
    const saved = sessionStorage.getItem('tw_stocks_master_list');
    if (saved) {
      cachedStockList = JSON.parse(saved);
      return cachedStockList;
    }
  } catch (e) {
    // 忽略儲存空間讀取錯誤
  }

  if (fetchPromise) return fetchPromise;

  fetchPromise = (async () => {
    try {
      // 使用 FinMind 公開台股總表 API（支援 CORS，涵蓋上市、上櫃、興櫃與所有 ETF）
      const res = await fetch('https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockInfo');
      const json = await res.json();

      if (json && json.status === 200 && Array.isArray(json.data)) {
        const map = new Map();
        json.data.forEach((item) => {
          const code = String(item.stock_id || '').trim();
          const name = String(item.stock_name || '').trim();
          const type = String(item.type || '');
          // 過濾掉權證（通常為 6 碼且含英文字母，保留 4 碼一般股與 00 開頭 ETF）
          const isNormalStock = /^\d{4}$/.test(code);
          const isEtf = /^00\d{2,4}[A-Z]?$/.test(code) || type.includes('ETF');

          if ((isNormalStock || isEtf) && name && !map.has(code)) {
            map.set(code, { code, name, isEtf });
          }
        });

        // 合併備援清單確保不遺漏
        FALLBACK_STOCKS.forEach((s) => {
          if (!map.has(s.code)) map.set(s.code, s);
        });

        cachedStockList = Array.from(map.values());
        try {
          sessionStorage.setItem('tw_stocks_master_list', JSON.stringify(cachedStockList));
        } catch (e) {}
        return cachedStockList;
      }
    } catch (err) {
      console.warn('無法連線至外部台股總表，切換為內建清單：', err);
    }

    cachedStockList = FALLBACK_STOCKS;
    return cachedStockList;
  })();

  return fetchPromise;
}

/**
 * 根據輸入關鍵字（支援股票代號或中文股名）搜尋對應台股
 */
export function searchTwStocks(stockList, query) {
  const q = String(query || '').trim().toUpperCase();
  if (!q) return [];

  const list = stockList && stockList.length > 0 ? stockList : FALLBACK_STOCKS;

  // 優先完全符合代號，其次開頭符合代號，最後包含中文名稱
  const exactCode = [];
  const prefixCode = [];
  const nameMatch = [];

  for (const item of list) {
    if (item.code === q) {
      exactCode.push(item);
    } else if (item.code.startsWith(q)) {
      prefixCode.push(item);
    } else if (item.name.toUpperCase().includes(q)) {
      nameMatch.push(item);
    }
    if (exactCode.length + prefixCode.length + nameMatch.length >= 12) break;
  }

  return [...exactCode, ...prefixCode, ...nameMatch].slice(0, 8);
}