// ## AI 影像辨識引擎 -- google 免費 api
import { auth } from '../config/firebase';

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
 * 透過後端安全代理 (/api/ocr) 辨識台股券商截圖（前端完全無需暴露 API Key）
 */
export async function parseStockScreenshotWithGemini({
  file,
  importMode = 'TRADES',
  masterStocks = [],
}) {
  const currentUser = auth?.currentUser;
  if (!currentUser) {
    throw new Error('請先登入 Google 帳號才能使用截圖辨識！');
  }

  const idToken = await currentUser.getIdToken();
  const base64Data = await compressImageToBase64(file);

  const response = await fetch('/api/ocr', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      base64Data,
      importMode,
    }),
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data?.error || '截圖辨識請求失敗');
  }

  const parsed = data?.items || [];
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('截圖中未偵測到任何股票交易或庫存明細。');
  }

  const todayStr = new Date().toISOString().slice(0, 10);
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