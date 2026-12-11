// api/auto-sync-trades.js
// 免 Firebase Admin 私鑰版：共用 src/config/firebase.js，支援 userEmail / syncToken 雙模式、Gemini 信件解析與 pending_trades 合併結轉
import { firebaseConfig, APP_ID } from '../src/config/firebase.js';

const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
const FIREBASE_API_KEY = firebaseConfig.apiKey;
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

// 將 JS 物件轉為 Firestore REST Value 格式
function toFirestoreFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined) continue;
    if (typeof v === 'boolean') fields[k] = { booleanValue: v };
    else if (typeof v === 'number') {
      fields[k] = Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    } else if (Array.isArray(v)) {
      fields[k] = { arrayValue: { values: v.map((item) => ({ stringValue: String(item) })) } };
    } else {
      fields[k] = { stringValue: String(v) };
    }
  }
  return fields;
}

// 將 Firestore REST Document 解析為一般 JS 物件
function fromFirestoreDoc(doc) {
  const out = {};
  if (!doc || !doc.fields) return out;
  for (const [k, val] of Object.entries(doc.fields)) {
    if ('stringValue' in val) out[k] = val.stringValue;
    else if ('integerValue' in val) out[k] = Number(val.integerValue);
    else if ('doubleValue' in val) out[k] = Number(val.doubleValue);
    else if ('booleanValue' in val) out[k] = val.booleanValue;
    else if ('arrayValue' in val) {
      out[k] = (val.arrayValue.values || []).map((x) => x.stringValue || x.integerValue || '');
    }
  }
  return out;
}

// 根據券商中文關鍵字對應系統內的 brokerId
function resolveBrokerId(brokerNameRaw, userBrokers = []) {
  const keywords = ['兆豐', '台新', '國泰', '元大', '凱基'];
  const matchedKw = keywords.find((kw) => (brokerNameRaw || '').includes(kw));
  if (matchedKw && Array.isArray(userBrokers)) {
    const found = userBrokers.find((b) => (b.name || '').includes(matchedKw));
    if (found) return found.id;
  }
  return userBrokers[0]?.id || 'megasec';
}

// 呼叫 Gemini 2.5 Flash 解析五家券商成交回報信（含 HTML 表格格式）
async function parseEmailsWithGemini(rawEmails = [], tradeDate = '') {
  const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
  if (!apiKey || !Array.isArray(rawEmails) || rawEmails.length === 0) return [];

  const combinedText = rawEmails
    .map((e, idx) => `--- 信件 ${idx + 1}（券商：${e.brokerName}）---\n${e.content}`)
    .join('\n\n');

  const prompt = `
你是台股券商成交回報信解析器。請從以下一或多封券商 Email（支援兆豐、台新、國泰、元大、凱基）中提取【所有已成交明細】，並嚴格回傳 JSON 陣列（不要包含 markdown 標記）。
日期為：${tradeDate}。

欄位格式：
[
  {
    "brokerName": "兆豐 或 台新 或 國泰 或 元大 或 凱基",
    "symbol": "股票代號(純數字或代碼，例如 2330、0050)",
    "name": "股票名稱",
    "tradeType": "BUY | SELL | DAY_TRADE_SELL | SHORT_DAY_TRADE_SELL",
    "price": 數字成交單價,
    "shares": 數字成交股數(若寫1張請換算為1000，若寫1000股則填1000),
    "tradeTime": "${tradeDate}THH:mm:ss(若信內有成交時間請帶入，若無具體時間請填 ${tradeDate}T13:30:00)",
    "orderNo": "委託書號或成交序號(若無則留空字串)"
  }
]
規則說明：
- 忽略「委託失敗、刪單、未成交」的紀錄，只提取「已成交」明細。
- 一般現股買進或當沖買進，tradeType 填 "BUY"。
- 明確標示現股當沖賣出，tradeType 填 "DAY_TRADE_SELL"；先賣後買當沖賣出填 "SHORT_DAY_TRADE_SELL"；一般現股賣出填 "SELL"。

信件內容如下：
${combinedText}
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

  if (!resp.ok) return [];
  const data = await resp.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

// 統一驗證身分：優先使用 userEmail 反查 registry，若無則使用 syncToken 反查 sync_tokens
async function resolveUserUid({ userEmail, syncToken }) {
  const cleanEmail = String(userEmail || '').trim().toLowerCase();
  if (cleanEmail) {
    const regResp = await fetch(
      `${FIRESTORE_BASE}/artifacts/${APP_ID}/registry?key=${FIREBASE_API_KEY}`
    );
    if (regResp.ok) {
      const regJson = await regResp.json();
      for (const doc of regJson.documents || []) {
        const m = fromFirestoreDoc(doc);
        if ((m.email || '').toLowerCase() === cleanEmail && m.status === 'approved') {
          return doc.name.split('/').pop();
        }
      }
    }
    throw new Error(`帳號 ${cleanEmail} 尚未核准或未在白名單名冊中`);
  }

  if (syncToken) {
    const tokenResp = await fetch(
      `${FIRESTORE_BASE}/artifacts/${APP_ID}/sync_tokens/${encodeURIComponent(syncToken)}?key=${FIREBASE_API_KEY}`
    );
    if (!tokenResp.ok) {
      throw new Error('無效的結轉金鑰，請至系統設定重新產生');
    }
    const tokenData = fromFirestoreDoc(await tokenResp.json());
    if (!tokenData.uid) throw new Error('金鑰未綁定有效帳號');
    return tokenData.uid;
  }

  throw new Error('缺少 userEmail 或 syncToken 身分驗證參數');
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    const payload = req.method === 'GET' ? req.query || {} : req.body || {};
    let uid = '';
    try {
      uid = await resolveUserUid({
        userEmail: payload.userEmail,
        syncToken: payload.syncToken,
      });
    } catch (authErr) {
      return res.status(403).json({ error: authErr.message });
    }

    // 1. GET：供 GAS 查詢今日哪些券商已由「官方 API」同步完成
    if (req.method === 'GET') {
      const targetDate = req.query?.date || new Date().toISOString().slice(0, 10);
      const logResp = await fetch(
        `${FIRESTORE_BASE}/artifacts/${APP_ID}/users/${uid}/sync_logs/${targetDate}?key=${FIREBASE_API_KEY}`
      );
      if (!logResp.ok) return res.status(200).json({ ok: true, apiSyncedBrokers: [] });
      const logData = fromFirestoreDoc(await logResp.json());
      return res.status(200).json({ ok: true, apiSyncedBrokers: logData.apiSyncedBrokers || [] });
    }

    if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

    // 2. POST：合併 rawEmails (Gemini解析)、pending_trades (盤中推播暫存) 與外部傳入的 trades
    const { source = 'EMAIL_GAS', trades = [], rawEmails = [], tradeDate = '' } = req.body || {};
    const mergedTrades = Array.isArray(trades) ? [...trades] : [];
    const pendingDocPaths = [];

    // 2a. 解析 GAS 傳來的原始信件內文
    if (Array.isArray(rawEmails) && rawEmails.length > 0) {
      const fallbackDate = new Date(
        new Date().toLocaleString('en-US', { timeZone: 'Asia/Taipei' })
      ).toISOString().slice(0, 10);
      const geminiTrades = await parseEmailsWithGemini(rawEmails, tradeDate || fallbackDate);
      mergedTrades.push(...geminiTrades);
    }

    // 2b. 讀取尚未結轉的盤中推播暫存單
    const pendingListResp = await fetch(
      `${FIRESTORE_BASE}/artifacts/${APP_ID}/users/${uid}/pending_trades?key=${FIREBASE_API_KEY}`
    );
    if (pendingListResp.ok) {
      const pJson = await pendingListResp.json();
      for (const pDoc of pJson.documents || []) {
        const pData = fromFirestoreDoc(pDoc);
        if (pData.settled === false) {
          pendingDocPaths.push(pDoc.name);
          mergedTrades.push(pData);
        }
      }
    }

    if (mergedTrades.length === 0) {
      return res.status(200).json({ ok: true, inserted: 0, skipped: 0, message: '無新的成交明細' });
    }

    // 3. 讀取該用戶的券商清單
    const settingsResp = await fetch(
      `${FIRESTORE_BASE}/artifacts/${APP_ID}/users/${uid}/config/settings?key=${FIREBASE_API_KEY}`
    );
    let userBrokers = [];
    if (settingsResp.ok) {
      const sJson = await settingsResp.json();
      const rawBrokers = sJson?.fields?.brokers?.arrayValue?.values || [];
      userBrokers = rawBrokers.map((b) => fromFirestoreDoc(b.mapValue));
    }

    // 4. 讀取近期交易以進行防重複去重
    const txListResp = await fetch(
      `${FIRESTORE_BASE}/artifacts/${APP_ID}/users/${uid}/transactions?pageSize=200&key=${FIREBASE_API_KEY}`
    );
    const existingExtIds = new Set();
    if (txListResp.ok) {
      const listJson = await txListResp.json();
      (listJson.documents || []).forEach((d) => {
        const parsed = fromFirestoreDoc(d);
        if (parsed.externalOrderId) existingExtIds.add(parsed.externalOrderId);
      });
    }

    let inserted = 0;
    let skipped = 0;

    for (const item of mergedTrades) {
      const fallbackHash = `${item.tradeTime}_${item.brokerName}_${item.symbol}_${item.tradeType}_${item.price}_${item.shares}`;
      const externalOrderId = item.orderNo ? `${item.brokerName}_${item.orderNo}` : fallbackHash;

      if (existingExtIds.has(externalOrderId)) {
        skipped += 1;
        continue;
      }

      const brokerId = item.brokerId || resolveBrokerId(item.brokerName, userBrokers);
      const cleanSymbol = String(item.symbol || '').trim();

      const writeResp = await fetch(
        `${FIRESTORE_BASE}/artifacts/${APP_ID}/users/${uid}/transactions?key=${FIREBASE_API_KEY}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fields: toFirestoreFields({
              brokerId,
              symbol: cleanSymbol,
              name: String(item.name || cleanSymbol).trim(),
              isEtf: typeof item.isEtf === 'boolean' ? item.isEtf : /^00\d+/.test(cleanSymbol),
              tradeType: item.tradeType,
              price: Number(item.price),
              shares: Number(item.shares),
              tradeTime: item.tradeTime,
              source: item.rawNotification ? 'MOBILE_PUSH' : source,
              externalOrderId,
              rawBrokerLabel: item.brokerName || '',
              createdAt: new Date().toISOString(),
            }),
          }),
        }
      );

      if (writeResp.ok) {
        existingExtIds.add(externalOrderId);
        inserted += 1;
      }
    }

    // 5. 將已結轉的 pending_trades 標記為 settled: true
    const nowIso = new Date().toISOString();
    for (const docFullName of pendingDocPaths) {
      await fetch(
        `https://firestore.googleapis.com/v1/${docFullName}?updateMask.fieldPaths=settled&updateMask.fieldPaths=settledAt&key=${FIREBASE_API_KEY}`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fields: toFirestoreFields({ settled: true, settledAt: nowIso }),
          }),
        }
      );
    }

    return res.status(200).json({
      ok: true,
      uid,
      source,
      inserted,
      skipped,
      message: `結轉完成：新增 ${inserted} 筆，略過重複 ${skipped} 筆`,
    });
  } catch (err) {
    console.error('auto-sync-trades error:', err);
    return res.status(500).json({ error: err.message || '伺服器寫入失敗' });
  }
}