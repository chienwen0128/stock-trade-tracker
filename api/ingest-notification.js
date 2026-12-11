// api/ingest-notification.js
// 接收手機 App 成交推播文字（支援 兆豐 / 台新 / 國泰 / 元大 / 凱基），解析後存入該用戶的 pending_trades 待結轉區
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

if (!getApps().length) {
  initializeApp({
    credential: cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, '\n'),
    }),
  });
}

const db = getFirestore();
const APP_ID = 'stock-trade-tracker-5users'; // 請確認與 firebase.js / App.jsx 的 APP_ID 一致

// 取得台灣時間今日日期字串 (YYYY-MM-DD)
function getTaiwanTodayStr() {
  const twNow = new Date(
    new Date().toLocaleString('en-US', { timeZone: 'Asia/Taipei' })
  );
  const y = twNow.getFullYear();
  const m = String(twNow.getMonth() + 1).padStart(2, '0');
  const d = String(twNow.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// 用 Gemini 解析五家券商推播文字
async function parseNotificationWithGemini(rawText) {
  const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
  if (!apiKey) throw new Error('Vercel 尚未設定 GEMINI_API_KEY');

  const todayStr = getTaiwanTodayStr();

  const prompt = `
你是台股券商成交通知解析器。請從以下手機推播通知文字中提取成交明細，並嚴格回傳 JSON 陣列（不要包含 markdown 標記）。
支援券商：兆豐、台新、國泰、元大、凱基。
今日台灣日期為：${todayStr}。

欄位格式：
[
  {
    "brokerName": "兆豐 或 台新 或 國泰 或 元大 或 凱基",
    "symbol": "股票代號(例如 2330)",
    "name": "股票名稱",
    "tradeType": "BUY | SELL | DAY_TRADE_SELL | SHORT_DAY_TRADE_SELL",
    "price": 數字成交價,
    "shares": 數字股數(若寫1張請換算為1000),
    "tradeTime": "${todayStr}THH:mm:ss(若通知內有成交時間請帶入，若無時間請填 ${todayStr}T13:30:00)",
    "orderNo": "委託書號或成交序號(若無則留空字串)"
  }
]
規則說明：
- 若為一般現股買進或當沖買進，tradeType 填 "BUY"。
- 若明確標示當沖先賣或無庫存先賣，tradeType 填 "SHORT_DAY_TRADE_SELL"。
- 若明確標示當沖賣出，tradeType 填 "DAY_TRADE_SELL"。
- 若為一般現股賣出，tradeType 填 "SELL"。
- 若該通知不是成交回報（例如委託成功但未成交、價格警示、行銷廣告），請回傳空陣列 []。

通知原文：
${rawText}
`;

  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    }
  );
  const data = await resp.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
  return JSON.parse(text);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

  try {
    const { syncToken, title = '', text = '' } = req.body || {};
    if (!syncToken) return res.status(401).json({ error: '缺少 syncToken' });

    const tokenSnap = await db.doc(`artifacts/${APP_ID}/sync_tokens/${syncToken}`).get();
    if (!tokenSnap.exists) return res.status(403).json({ error: '無效的 syncToken' });
    const { uid } = tokenSnap.data();

    const fullMsg = `${title}\n${text}`.trim();

    // 快速過濾：必須包含 兆豐/台新/國泰/元大/凱基 任一家，且包含「成交」關鍵字
    if (!/(兆豐|台新|國泰|元大|凱基)/.test(fullMsg) || !/成交/.test(fullMsg)) {
      return res.status(200).json({
        ok: true,
        ignored: true,
        message: '非目標五家券商之成交通知，已略過',
      });
    }

    const parsedItems = await parseNotificationWithGemini(fullMsg);
    if (!Array.isArray(parsedItems) || parsedItems.length === 0) {
      return res.status(200).json({ ok: true, saved: 0, message: '未解析出有效成交明細' });
    }

    // 存入該用戶的 pending_trades 待結轉區（等 13:30 收盤統一結轉入帳）
    const pendingCol = db.collection(`artifacts/${APP_ID}/users/${uid}/pending_trades`);
    const batch = db.batch();
    for (const item of parsedItems) {
      const docRef = pendingCol.doc();
      batch.set(docRef, {
        ...item,
        rawNotification: fullMsg,
        receivedAt: new Date().toISOString(),
        settled: false,
      });
    }
    await batch.commit();

    return res.status(200).json({
      ok: true,
      saved: parsedItems.length,
      message: `已暫存 ${parsedItems.length} 筆盤中成交回報，將於 13:30 收盤結轉入帳`,
    });
  } catch (err) {
    console.error('ingest-notification error:', err);
    return res.status(500).json({ error: err.message });
  }
}