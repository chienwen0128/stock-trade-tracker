// api/ocr.js
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  const geminiApiKey = process.env.GEMINI_API_KEY;
  const firebaseApiKey = process.env.VITE_FIREBASE_API_KEY;
  const firebaseProjectId = process.env.VITE_FIREBASE_PROJECT_ID;
  const adminEmail = (process.env.ADMIN_EMAIL || 'dark01520@gmail.com').toLowerCase().trim();
  const appId = 'stock-trade-tracker';

  if (!geminiApiKey) {
    return res.status(500).json({ error: '伺服器尚未設定 GEMINI_API_KEY 環境變數' });
  }

  // 1. 取得前端夾帶的 Firebase ID Token
  const authHeader = req.headers.authorization || '';
  const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!idToken) {
    return res.status(401).json({ error: '未登入或缺少身份驗證憑證' });
  }

  try {
    // 2. 向 Firebase Auth REST API 驗證 Token 真偽並取得使用者 UID 與 Email
    const userRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${firebaseApiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    const userData = await userRes.json();
    const firebaseUser = userData?.users?.[0];

    if (!userRes.ok || !firebaseUser?.localId) {
      return res.status(401).json({ error: '登入憑證已過期或無效，請重新整理網頁' });
    }

    const uid = firebaseUser.localId;
    const email = (firebaseUser.email || '').toLowerCase().trim();

    // 3. 驗證是否為管理員，或已列入 Firestore approved 白名單
    if (email !== adminEmail) {
      const regUrl = `https://firestore.googleapis.com/v1/projects/${firebaseProjectId}/databases/(default)/documents/artifacts/${appId}/registry/${uid}`;
      const regRes = await fetch(regUrl, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const regDoc = await regRes.json();
      const status = regDoc?.fields?.status?.stringValue;

      if (!regRes.ok || status !== 'approved') {
        return res.status(403).json({ error: '您的帳號尚未通過管理員審核，無法使用 AI 辨識功能' });
      }
    }

    // 4. 驗證通過，由後端安全地呼叫 Google Gemini 3.5 Flash-Lite
    const { base64Data, importMode } = req.body || {};
    if (!base64Data) {
      return res.status(400).json({ error: '缺少圖片資料' });
    }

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

    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${geminiApiKey}`,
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

    const geminiJson = await geminiRes.json();
    if (!geminiRes.ok) {
      return res
        .status(geminiRes.status)
        .json({ error: geminiJson?.error?.message || 'Gemini AI 辨識失敗' });
    }

    const rawText = geminiJson?.candidates?.[0]?.content?.parts?.[0]?.text || '[]';
    const cleanedJsonText = rawText
      .replace(/```json/gi, '')
      .replace(/```/g, '')
      .trim();

    let parsed = [];
    try {
      parsed = JSON.parse(cleanedJsonText);
    } catch {
      return res
        .status(422)
        .json({ error: '無法解析辨識結果，請確認截圖內包含清楚的股票代號、價格與股數。' });
    }

    return res.status(200).json({ items: parsed });
  } catch (err) {
    console.error('OCR Serverless Error:', err);
    return res.status(500).json({ error: `伺服器處理異常：${err.message}` });
  }
}