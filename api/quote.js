// ## 支援 Yahoo query1 + query2 雙節點 + 臺灣證交所/櫃買中心官方備援 報價接口的高可用版本
export default async function handler(req, res) {
  const symbol = String(req.query.symbol || '').trim().toUpperCase();
  if (!symbol) {
    return res.status(400).json({ error: '缺少股票代號' });
  }

  res.setHeader('Cache-Control', 's-maxage=10, stale-while-revalidate=30');

  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    Accept: 'application/json',
  };

  // 通道 1：Yahoo Finance (同時嘗試 query1 與 query2 避開機房 IP 限制)
  const fetchYahoo = async (host, suffix) => {
    try {
      const url = `https://${host}.finance.yahoo.com/v8/finance/chart/${symbol}${suffix}?interval=1d&range=2d`;
      const response = await fetch(url, { headers });
      if (!response.ok) return null;

      const data = await response.json();
      const meta = data?.chart?.result?.[0]?.meta;
      if (!meta) return null;

      const prevClose = Number(meta.chartPreviousClose || meta.previousClose);
      const regularPrice = Number(meta.regularMarketPrice);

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

  // 通道 2：臺灣證交所 MIS 即時行情官方備援（當 Yahoo 擋機房 IP 時接手）
  const fetchTwseMis = async () => {
    try {
      const url = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=tse_${symbol}.tw|otc_${symbol}.tw&json=1&delay=0`;
      const response = await fetch(url, { headers });
      if (!response.ok) return null;

      const data = await response.json();
      const item = data?.msgArray?.find((m) => Number(m.y) > 0.1);
      if (!item) return null;

      const prevClose = Number(item.y);
      const lastTrade = Number(item.z);
      return {
        refPrice: prevClose,
        lastPrice: lastTrade > 0.1 ? lastTrade : prevClose,
      };
    } catch {
      return null;
    }
  };

  try {
    // 優先競速 Yahoo query1 / query2 的上市(.TW)與上櫃(.TWO)
    const yahooResults = await Promise.all([
      fetchYahoo('query1', '.TW'),
      fetchYahoo('query1', '.TWO'),
      fetchYahoo('query2', '.TW'),
      fetchYahoo('query2', '.TWO'),
    ]);
    const validYahoo = yahooResults.find((r) => r && r.refPrice > 0.1);
    if (validYahoo) {
      return res.status(200).json(validYahoo);
    }

    // 若 Yahoo 阻擋 Vercel 機房 IP，自動切換證交所官方 MIS 接口
    const misResult = await fetchTwseMis();
    if (misResult) {
      return res.status(200).json(misResult);
    }

    return res.status(404).json({ error: '查無此代號報價' });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}