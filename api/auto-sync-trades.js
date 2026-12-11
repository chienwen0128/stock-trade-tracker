// api/auto-sync-trades.js
// 統一成交明細結轉寫入接口（支援 GET 查詢 API 同步狀態 + POST 寫入 Email GAS / 券商 Open API）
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

// 根據券商中文關鍵字，自動對應系統內的 brokerId
function resolveBrokerId(brokerNameRaw, userBrokers = []) {
  const keywords = ['兆豐', '台新', '國泰', '元大', '凱基'];
  const matchedKw = keywords.find((kw) => (brokerNameRaw || '').includes(kw));

  if (matchedKw && Array.isArray(userBrokers)) {
    const found = userBrokers.find((b) => (b.name || '').includes(matchedKw));
    if (found) return found.id;
  }
  return userBrokers[0]?.id || 'megasec';
}

// 判斷是否為 ETF（00 開頭）
function checkIsEtf(symbol) {
  return /^00\d+/.test(String(symbol || '').trim());
}

export default async function handler(req, res) {
  // 允許 CORS 供前端與 GAS 呼叫
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') return res.status(200).end();

  try {
    // ==========================================
    // 1. GET：供 GAS 查詢今日哪些券商已由「官方 API」同步完成
    // ==========================================
    if (req.method === 'GET') {
      const { syncToken, date } = req.query || {};
      if (!syncToken) return res.status(401).json({ error: '缺少 syncToken' });

      const tokenSnap = await db.doc(`artifacts/${APP_ID}/sync_tokens/${syncToken}`).get();
      if (!tokenSnap.exists) return res.status(403).json({ error: '無效的金鑰' });

      const { uid } = tokenSnap.data();
      const targetDate = date || new Date().toISOString().slice(0, 10);
      const logSnap = await db
        .doc(`artifacts/${APP_ID}/users/${uid}/sync_logs/${targetDate}`)
        .get();

      const apiSyncedBrokers = logSnap.exists ? logSnap.data().apiSyncedBrokers || [] : [];
      return res.status(200).json({ ok: true, apiSyncedBrokers });
    }

    if (req.method !== 'POST') {
      return res.status(405).json({ error: 'Method Not Allowed' });
    }

    // ==========================================
    // 2. POST：接收成交明細並寫入對應 uid 的用戶帳本
    // ==========================================
    const {
      syncToken,
      source = 'EMAIL_GAS', // EMAIL_GAS | BROKER_API
      trades = [],
    } = req.body || {};

    if (!syncToken) {
      return res.status(401).json({ error: '缺少 syncToken 驗證金鑰' });
    }

    const tokenSnap = await db
      .doc(`artifacts/${APP_ID}/sync_tokens/${syncToken}`)
      .get();

    if (!tokenSnap.exists) {
      return res.status(403).json({ error: '無效的結轉金鑰，請至系統設定重新產生' });
    }

    const { uid } = tokenSnap.data();
    if (!uid) {
      return res.status(403).json({ error: '金鑰未綁定有效帳號' });
    }

    if (!Array.isArray(trades) || trades.length === 0) {
      return res.status(200).json({ ok: true, inserted: 0, skipped: 0, message: '無新的成交明細' });
    }

    // 讀取該用戶的券商清單與既有交易（用於防重複去重）
    const settingsSnap = await db
      .doc(`artifacts/${APP_ID}/users/${uid}/config/settings`)
      .get();
    const userBrokers = settingsSnap.exists ? settingsSnap.data().brokers || [] : [];

    const txColRef = db.collection(`artifacts/${APP_ID}/users/${uid}/transactions`);
    const existingSnap = await txColRef.orderBy('tradeTime', 'desc').limit(300).get();
    const existingExtIds = new Set();
    existingSnap.forEach((docSnap) => {
      const extId = docSnap.data().externalOrderId;
      if (extId) existingExtIds.add(extId);
    });

    let inserted = 0;
    let skipped = 0;
    const batch = db.batch();

    for (const item of trades) {
      const fallbackHash = `${item.tradeTime}_${item.brokerName}_${item.symbol}_${item.tradeType}_${item.price}_${item.shares}`;
      const externalOrderId = item.orderNo ? `${item.brokerName}_${item.orderNo}` : fallbackHash;

      if (existingExtIds.has(externalOrderId)) {
        skipped += 1;
        continue;
      }

      const brokerId = item.brokerId || resolveBrokerId(item.brokerName, userBrokers);
      const cleanSymbol = String(item.symbol || '').trim();
      const docRef = txColRef.doc();

      batch.set(docRef, {
        brokerId,
        symbol: cleanSymbol,
        name: String(item.name || cleanSymbol).trim(),
        isEtf: typeof item.isEtf === 'boolean' ? item.isEtf : checkIsEtf(cleanSymbol),
        tradeType: item.tradeType,
        price: Number(item.price),
        shares: Number(item.shares),
        tradeTime: item.tradeTime,
        source,
        externalOrderId,
        rawBrokerLabel: item.brokerName || '',
        createdAt: new Date().toISOString(),
      });

      existingExtIds.add(externalOrderId);
      inserted += 1;
    }

    if (inserted > 0) {
      await batch.commit();
    }

    // 若來源為券商官方 API，登記今日已完成 API 同步的券商名稱（讓稍後的 Email 腳本自動略過）
    if (source === 'BROKER_API' && trades.length > 0) {
      const todayStr = trades[0].tradeTime.slice(0, 10);
      const syncedNames = [...new Set(trades.map((t) => t.brokerName).filter(Boolean))];
      const logRef = db.doc(`artifacts/${APP_ID}/users/${uid}/sync_logs/${todayStr}`);
      const logSnap = await logRef.get();
      const prevList = logSnap.exists ? logSnap.data().apiSyncedBrokers || [] : [];
      const mergedList = [...new Set([...prevList, ...syncedNames])];

      await logRef.set(
        { apiSyncedBrokers: mergedList, updatedAt: new Date().toISOString() },
        { merge: true }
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