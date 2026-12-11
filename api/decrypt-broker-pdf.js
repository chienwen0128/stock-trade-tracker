// api/decrypt-broker-pdf.js
// 免 Firebase Admin 私鑰版：接收 GAS 傳來的加密 PDF（兆豐 / 台新），使用 pdfjs-dist 解密文字後交由 Gemini 解析並寫入 Firestore
import { firebaseConfig, APP_ID } from '../src/config/firebase.js';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
const FIREBASE_API_KEY = firebaseConfig.apiKey;
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;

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

function resolveBrokerId(brokerNameRaw, userBrokers = []) {
  const keywords = ['兆豐', '台新', '國泰', '元大', '凱基'];
  const matchedKw = keywords.find((kw) => (brokerNameRaw || '').includes(kw));
  if (matchedKw && Array.isArray(userBrokers)) {
    const found = userBrokers.find((b) => (b.name || '').includes(matchedKw));
    if (found) return found.id;
  }
  return userBrokers[0]?.id || 'megasec';
}

async function resolveUserUid({ userEmail, syncToken }) {
  const cleanEmail = String(userEmail || '').trim().toLowerCase();
  if (cleanEmail) {
    const regResp = await fetch(`${FIRESTORE_BASE}/artifacts/${APP_ID}/registry?key=${FIREBASE_API_KEY}`);
    if (regResp.ok) {
      const regJson = await regResp.json();
      for (const doc of regJson.documents || []) {
        const m = fromFirestoreDoc(doc);
        if ((m.email || '').toLowerCase() === cleanEmail && m.status === 'approved') {
          return doc.name.split('/').pop();
        }
      }
    }
  }
  if (syncToken) {
    const tokenResp = await fetch(
      `${FIRESTORE_BASE}/artifacts/${APP_ID}/sync_tokens/${encodeURIComponent(syncToken)}?key=${FIREBASE_API_KEY}`
    );
    if (tokenResp.ok) {
      const tokenData = fromFirestoreDoc(await tokenResp.json());
      if (tokenData.uid) return tokenData.uid;
    }
  }
  throw new Error('無效的使用者身分或結轉金鑰');
}

// 使用純 JS pdfjs-dist 帶入密碼解密並抽出所有頁面文字
async function extractTextFromEncryptedPdf(pdfBuffer, password) {
  const uint8Array = new Uint8Array(pdfBuffer);
  const loadingTask = pdfjsLib.getDocument({
    data: uint8Array,
    password: String(password || ''),
    useWorkerFetch: false,
    isEvalSupported: false,
    useSystemFonts: true,
  });

  const pdfDoc = await loadingTask.promise;
  let fullText = '';
  for (let pageNum = 1; pageNum <= pdfDoc.numPages; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const textContent = await page.getTextContent();
    const pageLines = textContent.items.map((item) => item.str).join(' ');
    fullText += `\n--- 第 ${pageNum} 頁 ---\n${pageLines}`;
  }
  return fullText;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

  try {
    const { userEmail = '', syncToken = '', brokerName = '', pdfBase64 = '', password = '', tradeDate = '' } = req.body || {};
    if (!pdfBase64) return res.status(400).json({ error: '缺少 pdfBase64 資料' });

    const uid = await resolveUserUid({ userEmail, syncToken });
    const pdfBuffer = Buffer.from(pdfBase64, 'base64');
    const extractedText = await extractTextFromEncryptedPdf(pdfBuffer, password);

    const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
    const prompt = `
你是台股券商電子對帳單解析器。以下是「${brokerName}」每日成交對帳單解密後的文字內容（日期：${tradeDate}）。
請提取【當日所有已成交明細】（忽略庫存總覽與未成交委託），嚴格回傳 JSON 陣列（不要 markdown 標記）：
[
  {
    "symbol": "股票代號(例如 2330、0050)",
    "name": "股票名稱",
    "tradeType": "BUY | SELL | DAY_TRADE_SELL | SHORT_DAY_TRADE_SELL",
    "price": 數字成交單價,
    "shares": 數字成交股數(1張=1000股),
    "tradeTime": "${tradeDate}THH:mm:ss(若無具體時間請填 ${tradeDate}T13:30:00)",
    "orderNo": "委託書號或成交序號(若無則留空字串)"
  }
]
對帳單文字內容：
${extractedText.slice(0, 12000)}
`;

    const geminiResp = await fetch(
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

    const gData = await geminiResp.json();
    const rawJson = gData?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
    const items = JSON.parse(rawJson);

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(200).json({ ok: true, inserted: 0, skipped: 0, message: `${brokerName} PDF 內無當日成交明細` });
    }

    const settingsResp = await fetch(`${FIRESTORE_BASE}/artifacts/${APP_ID}/users/${uid}/config/settings?key=${FIREBASE_API_KEY}`);
    let userBrokers = [];
    if (settingsResp.ok) {
      const sJson = await settingsResp.json();
      const rawBrokers = sJson?.fields?.brokers?.arrayValue?.values || [];
      userBrokers = rawBrokers.map((b) => fromFirestoreDoc(b.mapValue));
    }
    const brokerId = resolveBrokerId(brokerName, userBrokers);

    const txListResp = await fetch(`${FIRESTORE_BASE}/artifacts/${APP_ID}/users/${uid}/transactions?pageSize=200&key=${FIREBASE_API_KEY}`);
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

    for (const item of items) {
      const cleanSymbol = String(item.symbol || '').trim();
      const fallbackHash = `${item.tradeTime}_${brokerName}_${cleanSymbol}_${item.tradeType}_${item.price}_${item.shares}`;
      const externalOrderId = item.orderNo ? `${brokerName}_${item.orderNo}` : fallbackHash;

      if (existingExtIds.has(externalOrderId)) {
        skipped += 1;
        continue;
      }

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
              isEtf: /^00\d+/.test(cleanSymbol),
              tradeType: item.tradeType,
              price: Number(item.price),
              shares: Number(item.shares),
              tradeTime: item.tradeTime,
              source: 'ENCRYPTED_PDF_GAS',
              externalOrderId,
              rawBrokerLabel: brokerName,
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

    return res.status(200).json({
      ok: true,
      inserted,
      skipped,
      message: `${brokerName} PDF 結轉：新增 ${inserted} 筆，略過重複 ${skipped} 筆`,
    });
  } catch (err) {
    console.error('decrypt-broker-pdf error:', err);
    return res.status(500).json({ error: `PDF 解密失敗：${err.message}` });
  }
}