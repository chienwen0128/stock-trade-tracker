// api/decrypt-broker-pdf.js
// 接收 GAS 傳來的加密 PDF 附件（兆豐 / 台新日對帳單），解密後交由 Gemini 解析並寫入對應 uid 帳本
import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { decrypt } from 'node-qpdf2';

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
const APP_ID = 'stock-trade-tracker-5users';

function resolveBrokerId(brokerNameRaw, userBrokers = []) {
  const keywords = ['兆豐', '台新', '國泰', '元大', '凱基'];
  const matchedKw = keywords.find((kw) => (brokerNameRaw || '').includes(kw));
  if (matchedKw && Array.isArray(userBrokers)) {
    const found = userBrokers.find((b) => (b.name || '').includes(matchedKw));
    if (found) return found.id;
  }
  return userBrokers[0]?.id || 'megasec';
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

  const tmpId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const encPath = path.join(os.tmpdir(), `enc_${tmpId}.pdf`);
  const decPath = path.join(os.tmpdir(), `dec_${tmpId}.pdf`);

  try {
    const { syncToken, brokerName = '', pdfBase64 = '', password = '', tradeDate = '' } = req.body || {};
    if (!syncToken || !pdfBase64) {
      return res.status(400).json({ error: '缺少 syncToken 或 pdfBase64 資料' });
    }

    // 1. 驗證用戶專屬金鑰
    const tokenSnap = await db.doc(`artifacts/${APP_ID}/sync_tokens/${syncToken}`).get();
    if (!tokenSnap.exists) return res.status(403).json({ error: '無效的 syncToken' });
    const { uid } = tokenSnap.data();

    // 2. 將加密 PDF 寫入暫存檔並以密碼解密
    fs.writeFileSync(encPath, Buffer.from(pdfBase64, 'base64'));
    await decrypt({
      input: encPath,
      output: decPath,
      password: String(password || ''),
    });
    const decryptedBase64 = fs.readFileSync(decPath).toString('base64');

    // 3. 直接將解密後的 PDF 傳給 Gemini 2.5 Flash 精準抽取當日成交明細（原生支援 PDF 表格讀取）
    const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY;
    const prompt = `
你是台股券商電子對帳單解析器。這是一份「${brokerName}」的每日成交對帳單 PDF，日期為 ${tradeDate}。
請提取文件中【當日所有成交明細】（忽略庫存總覽與未成交委託），嚴格回傳 JSON 陣列（不要 markdown 標記）：
[
  {
    "symbol": "股票代號(例如 2330)",
    "name": "股票名稱",
    "tradeType": "BUY | SELL | DAY_TRADE_SELL | SHORT_DAY_TRADE_SELL",
    "price": 數字成交單價,
    "shares": 數字成交股數(1張=1000股),
    "tradeTime": "${tradeDate}THH:mm:ss(若無具體時分秒請填 ${tradeDate}T13:30:00)",
    "orderNo": "委託書號或成交序號(若無則留空字串)"
  }
]
若無任何當日成交紀錄，請回傳 []。
`;

    const geminiResp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { inlineData: { mimeType: 'application/pdf', data: decryptedBase64 } },
                { text: prompt },
              ],
            },
          ],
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

    // 4. 寫入該用戶專屬 Firestore 帳本（含防重複去重）
    const settingsSnap = await db.doc(`artifacts/${APP_ID}/users/${uid}/config/settings`).get();
    const userBrokers = settingsSnap.exists ? settingsSnap.data().brokers || [] : [];
    const brokerId = resolveBrokerId(brokerName, userBrokers);

    const txColRef = db.collection(`artifacts/${APP_ID}/users/${uid}/transactions`);
    const existingSnap = await txColRef.orderBy('tradeTime', 'desc').limit(300).get();
    const existingExtIds = new Set();
    existingSnap.forEach((docSnap) => {
      if (docSnap.data().externalOrderId) existingExtIds.add(docSnap.data().externalOrderId);
    });

    let inserted = 0;
    let skipped = 0;
    const batch = db.batch();

    for (const item of items) {
      const cleanSymbol = String(item.symbol || '').trim();
      const fallbackHash = `${item.tradeTime}_${brokerName}_${cleanSymbol}_${item.tradeType}_${item.price}_${item.shares}`;
      const externalOrderId = item.orderNo ? `${brokerName}_${item.orderNo}` : fallbackHash;

      if (existingExtIds.has(externalOrderId)) {
        skipped += 1;
        continue;
      }

      batch.set(txColRef.doc(), {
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
      });

      existingExtIds.add(externalOrderId);
      inserted += 1;
    }

    if (inserted > 0) await batch.commit();

    return res.status(200).json({
      ok: true,
      inserted,
      skipped,
      message: `${brokerName} 對帳單結轉：新增 ${inserted} 筆，略過重複 ${skipped} 筆`,
    });
  } catch (err) {
    console.error('decrypt-broker-pdf error:', err);
    return res.status(500).json({ error: `PDF 解密解析失敗：${err.message}` });
  } finally {
    // 確保暫存的 PDF 檔案在記憶體/暫存區立即銷毀
    if (fs.existsSync(encPath)) fs.unlinkSync(encPath);
    if (fs.existsSync(decPath)) fs.unlinkSync(decPath);
  }
}