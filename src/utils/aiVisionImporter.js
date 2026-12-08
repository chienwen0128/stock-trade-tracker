// ## AI 影像辨識引擎 -- google 免費 api
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../config/firebase';

const APP_ID = 'stock-trade-tracker';

function compressImageToBase64(file, maxWidth = 1400) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let { width, height } = img;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        resolve(dataUrl.split(',')[1]);
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/**
 * 從 Firestore (artifacts/stock-trade-tracker/system/secrets) 安全讀取共享 Gemini API Key 並辨識截圖
 */
export async function parseStockScreenshotWithGemini({
  file,
  importMode = 'TRADES',
  masterStocks = [],
}) {
  const currentUser = auth?.currentUser;
  if (!currentUser || !db) {
    throw new Error('請先登入 Google 帳號才能使用截圖辨識！');
  }

  // 1. 直接從 Firestore system/secrets 讀取管理員設定的 geminiApiKey
  let apiKey = '';
  try {
    const secretRef = doc(db, 'artifacts', APP_ID, 'system', 'secrets');
    const secretSnap = await getDoc(secretRef);
    if (secretSnap.exists()) {
      apiKey = String(secretSnap.data()?.geminiApiKey || '').trim();
    }
  } catch (err) {
    console.error('讀取 Firestore secrets 失敗：', err);
    throw new Error(
      `無法讀取 AI 辨識金鑰（請確認 Firestore 規則已放行 system/secrets 讀取權限）：${err.message}`
    );
  }

  if (!apiKey) {
    throw new Error('系統尚未設定 geminiApiKey，請管理員至 Firestore system/secrets 填入！');
  }

  // 2. 壓縮圖片並呼叫 Google Gemini 2.5 Flash
  const base64Data = await compressImageToBase64(file);
  const todayStr = new Date().toISOString().slice(0, 10);
  const currentYear = new Date().getFullYear();

  const prompt =
    importMode === 'INVENTORY'
      ? `你是一個專業的台灣證券對帳單 OCR 辨識助手。這是一張台灣券商 App 的「庫存 / 持股明細」截圖。
請萃取出畫面上所有的持股項目，並嚴格只回傳純 JSON 陣列（不要有任何 markdown 標記或額外說明文字）。
每個物件必須包含以下欄位：
- "symbol": 股票代號（純字串，例如 "2330" 或 "00878"）
- "name": 股票名稱（例如 "台積電"）
- "tradeType": 固定填 "BUY"
- "price": 成本均價（純數字，例如 540.5；若無均價則抓現價）
- "shares": 持有股數（純整數，注意：若截圖顯示張數如「2張」或「2,000股」，請一律換算為股數 2000）
- "tradeTime": 建倉日期時間（格式 "YYYY-MM-DDTHH:mm"，若截圖未顯示買進日期請填 "${todayStr}T09:00"）`
      : `你是一個專業的台灣證券對帳單 OCR 辨識助手。這是一張台灣券商 App 的「交易明細 / 成交回報 / 歷史對帳單」截圖。
請萃取出畫面上所有的成交紀錄，並嚴格只回傳純 JSON 陣列（不要有任何 markdown 標記或額外說明文字）。
每個物件必須包含以下欄位：
- "symbol": 股票代號（純字串，例如 "2330" 或 "00878"）
- "name": 股票名稱（例如 "台積電"）
- "tradeType": 交易方向，請從以下四選一：
  * "BUY"：現股買進 / 買進
  * "SELL"：現股賣出 / 賣出
  * "DAY_TRADE_SELL"：現股當沖賣出（先買後賣的賣出單）
  * "SHORT_DAY_TRADE_SELL"：當沖先賣 / 資券當沖先賣
- "price": 成交單價（純數字，例如 540）
- "shares": 成交股數（純整數，注意：若截圖顯示「1張」請換算為 1000）
- "tradeTime": 成交日期與時間（格式 "YYYY-MM-DDTHH:mm"，例如 "2026-12-08T09:15"；若截圖只有日期沒有時間，時間請預設填 "09:00"；若只有月/日如 12/08，年份請補上 ${currentYear}）`;

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              {
                inline_data: {
                  mime_type: 'image/jpeg',
                  data: base64Data,
                },
              },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
        },
      }),
    }
  );

  const json = await response.json();
  if (!response.ok) {
    throw new Error(json?.error?.message || 'Gemini API 辨識請求失敗');
  }

  const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
  const cleanedJsonText = rawText
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();

  let parsed = [];
  try {
    parsed = JSON.parse(cleanedJsonText);
  } catch {
    throw new Error('無法解析辨識結果，請確認截圖內包含清楚的股票代號、價格與股數。');
  }

  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('截圖中未偵測到任何股票交易或庫存明細。');
  }

  const stockMap = new Map(masterStocks.map((s) => [s.code, s]));

  return parsed.map((item, idx) => {
    const code = String(item.symbol || '').trim().toUpperCase();
    const matched = stockMap.get(code);
    const isEtf = matched ? matched.isEtf : code.startsWith('00');

    return {
      tempId: `ocr_${Date.now()}_${idx}`,
      symbol: code,
      name: matched ? matched.name : String(item.name || code).trim(),
      tradeType: ['BUY', 'SELL', 'DAY_TRADE_SELL', 'SHORT_DAY_TRADE_SELL'].includes(
        item.tradeType
      )
        ? item.tradeType
        : 'BUY',
      price: Number(item.price) || 0,
      shares: Math.max(1, Math.round(Number(item.shares) || 0)),
      tradeTime: String(item.tradeTime || `${todayStr}T09:00`).slice(0, 16),
      isEtf,
    };
  });
}