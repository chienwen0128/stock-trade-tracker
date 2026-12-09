// ## 核心演算法：多券商分艙、精準方向優先撮合與 FIFO 庫存成本引擎
import {
  DEFAULT_BROKERS,
  calculateRawFee,
  calculateRebate,
  calculateTax,
  getExpectedPayoutDate
} from './stockCalc';

export function processMultiBrokerPortfolio(transactions, brokers, marketPrices) {
  const brokerMap = {};
  brokers.forEach((b) => {
    brokerMap[b.id] = b;
  });
  const fallbackBroker = brokers[0] || DEFAULT_BROKERS[0];

  // 1. 依時間正序排列（確保每一秒的操作順序精準）
  const sorted = [...transactions].sort((a, b) => {
    const tA = new Date(a.tradeTime).getTime();
    const tB = new Date(b.tradeTime).getTime();
    if (!isNaN(tA) && !isNaN(tB) && tA !== tB) return tA - tB;
    return String(a.tradeTime || '').localeCompare(String(b.tradeTime || ''));
  });

  const enrichedTxs = sorted.map((tx) => {
    const broker = brokerMap[tx.brokerId] || fallbackBroker;
    const amount = Math.floor(Number(tx.price) * Number(tx.shares));
    const rawFee = calculateRawFee(tx.price, tx.shares, broker);
    const tax = calculateTax(tx.tradeType, tx.price, tx.shares, tx.isEtf);
    const rebate = calculateRebate(rawFee, broker.discountRate);
    const dateStr = (tx.tradeTime || '').slice(0, 10);
    const monthStr = (tx.tradeTime || '').slice(0, 7);
    const payoutBatchKey =
      broker.rebateType === 'daily'
        ? `${broker.id}_DAILY_${monthStr}`
        : `${broker.id}_MONTH_${monthStr}`;
    const payoutDateLabel =
      broker.rebateType === 'daily'
        ? `${monthStr} 日退彙總`
        : getExpectedPayoutDate(dateStr, broker);

    return {
      ...tx,
      broker,
      amount,
      rawFee,
      tax,
      rebate,
      dateStr,
      monthStr,
      payoutBatchKey,
      payoutDateLabel
    };
  });

  const partitionGroups = {};
  enrichedTxs.forEach((tx) => {
    const key = `${tx.symbol}__${tx.broker.id}`;
    if (!partitionGroups[key]) partitionGroups[key] = [];
    partitionGroups[key].push(tx);
  });

  const openPositions = [];
  const openShortPositions = [];
  const realizedTrades = [];

  Object.keys(partitionGroups).forEach((partKey) => {
    const txs = partitionGroups[partKey];

    // 依時間軸推進的兩個佇列：多單買進佇列（buyQueue）與 空單先賣佇列（shortSellQueue）
    const buyQueue = [];
    const shortSellQueue = [];

    txs.forEach((tx) => {
      const txShares = Number(tx.shares);
      const txPrice = Number(tx.price);

      if (tx.tradeType === 'BUY') {
        let sharesToBuy = txShares;

        // 1. 若目前有同一天先賣出的空單（SHORT_DAY_TRADE_SELL），優先用這筆 BUY 回補平倉！
        for (let i = 0; i < shortSellQueue.length && sharesToBuy > 0; i++) {
          const s = shortSellQueue[i];
          if (s.remainingShares > 0 && s.dateStr === tx.dateStr) {
            const matched = Math.min(s.remainingShares, sharesToBuy);
            const sellRatio = matched / Number(s.shares);
            const buyRatio = matched / txShares;

            const sellAmount = Math.floor(Number(s.price) * matched);
            const buyAmount = Math.floor(txPrice * matched);
            const sellFee = Math.floor(s.rawFee * sellRatio);
            const sellTax = Math.floor(s.tax * sellRatio);
            const buyFee = Math.floor(tx.rawFee * buyRatio);
            const sellRebate = Math.floor(s.rebate * sellRatio);
            const buyRebate = Math.floor(tx.rebate * buyRatio);

            const bookPnL = sellAmount - sellFee - sellTax - (buyAmount + buyFee);
            const totalRebate = sellRebate + buyRebate;
            const truePnL = bookPnL + totalRebate;

            realizedTrades.push({
              id: `short_${s.id}_${tx.id}_${matched}`,
              symbol: tx.symbol,
              name: tx.name,
              broker: tx.broker,
              directionLabel: '先賣後買當沖',
              isDayTrade: true,
              openTime: s.tradeTime,
              closeTime: tx.tradeTime,
              closeMonth: tx.monthStr,
              shares: matched,
              buyPrice: txPrice,
              sellPrice: Number(s.price),
              totalRawFee: sellFee + buyFee,
              sellTax,
              totalRebate,
              bookPnL,
              truePnL
            });

            s.remainingShares -= matched;
            sharesToBuy -= matched;
          }
        }

        // 2. 剩餘的買進股數進入多單買進佇列（供後續當沖賣出或波段持有）
        if (sharesToBuy > 0) {
          buyQueue.push({
            ...tx,
            remainingShares: sharesToBuy,
            originalShares: txShares
          });
        }
      } else if (tx.tradeType === 'SHORT_DAY_TRADE_SELL') {
        // 明確標記「當沖先賣」，直接進入空單佇列等待後面的 BUY 回補（不動用先前買進的波段庫存）
        shortSellQueue.push({
          ...tx,
          remainingShares: txShares
        });
      } else {
        // SELL（一般波段賣出）或 DAY_TRADE_SELL（當沖先買後賣）
        let sharesToSell = txShares;

        // A. 若為 DAY_TRADE_SELL，優先配對「同一天」尚未平倉的買單（保留跨日舊庫存不動）
        if (tx.tradeType === 'DAY_TRADE_SELL') {
          for (let i = 0; i < buyQueue.length && sharesToSell > 0; i++) {
            const b = buyQueue[i];
            if (b.remainingShares > 0 && b.dateStr === tx.dateStr) {
              const matched = Math.min(b.remainingShares, sharesToSell);
              const buyRatio = matched / b.originalShares;
              const sellRatio = matched / txShares;

              const buyAmount = Math.floor(Number(b.price) * matched);
              const sellAmount = Math.floor(txPrice * matched);
              const buyFee = Math.floor(b.rawFee * buyRatio);
              const sellFee = Math.floor(tx.rawFee * sellRatio);
              const sellTax = Math.floor(tx.tax * sellRatio);
              const buyRebate = Math.floor(b.rebate * buyRatio);
              const sellRebate = Math.floor(tx.rebate * sellRatio);

              const bookPnL = sellAmount - sellFee - sellTax - (buyAmount + buyFee);
              const totalRebate = buyRebate + sellRebate;
              const truePnL = bookPnL + totalRebate;

              realizedTrades.push({
                id: `dt_${b.id}_${tx.id}_${matched}`,
                symbol: tx.symbol,
                name: tx.name,
                broker: tx.broker,
                directionLabel: '先買後賣當沖',
                isDayTrade: true,
                openTime: b.tradeTime,
                closeTime: tx.tradeTime,
                closeMonth: tx.monthStr,
                shares: matched,
                buyPrice: Number(b.price),
                sellPrice: txPrice,
                totalRawFee: buyFee + sellFee,
                sellTax,
                totalRebate,
                bookPnL,
                truePnL
              });

              b.remainingShares -= matched;
              sharesToSell -= matched;
            }
          }
        }

        // B. 依先進先出（FIFO）配對現有買進庫存（包含波段賣出、或當日買進後一般賣出）
        for (let i = 0; i < buyQueue.length && sharesToSell > 0; i++) {
          const b = buyQueue[i];
          if (b.remainingShares > 0) {
            const matched = Math.min(b.remainingShares, sharesToSell);
            const buyRatio = matched / b.originalShares;
            const sellRatio = matched / txShares;

            const buyAmount = Math.floor(Number(b.price) * matched);
            const sellAmount = Math.floor(txPrice * matched);
            const buyFee = Math.floor(b.rawFee * buyRatio);
            const sellFee = Math.floor(tx.rawFee * sellRatio);
            const sellTax = Math.floor(tx.tax * sellRatio);
            const buyRebate = Math.floor(b.rebate * buyRatio);
            const sellRebate = Math.floor(tx.rebate * sellRatio);

            const isSameDayDt =
              tx.tradeType === 'DAY_TRADE_SELL' || b.dateStr === tx.dateStr;
            const bookPnL = sellAmount - sellFee - sellTax - (buyAmount + buyFee);
            const totalRebate = buyRebate + sellRebate;
            const truePnL = bookPnL + totalRebate;

            realizedTrades.push({
              id: `fifo_${b.id}_${tx.id}_${matched}`,
              symbol: tx.symbol,
              name: tx.name,
              broker: tx.broker,
              directionLabel: isSameDayDt ? '先買後賣當沖' : '波段賣出',
              isDayTrade: isSameDayDt,
              openTime: b.tradeTime,
              closeTime: tx.tradeTime,
              closeMonth: tx.monthStr,
              shares: matched,
              buyPrice: Number(b.price),
              sellPrice: txPrice,
              totalRawFee: buyFee + sellFee,
              sellTax,
              totalRebate,
              bookPnL,
              truePnL
            });

            b.remainingShares -= matched;
            sharesToSell -= matched;
          }
        }

        // C. 若無庫存卻先賣出（例如 AI 匯入辨識為 SELL 的先賣單），進入空單佇列等後續 BUY 回補
        if (sharesToSell > 0) {
          shortSellQueue.push({
            ...tx,
            remainingShares: sharesToSell
          });
        }
      }
    });

    // 彙整最終剩餘波段庫存
    let totalShares = 0;
    let totalRawCost = 0;
    let totalBuyRebate = 0;
    let earliestBuyTime = '';
    const lastTx = txs[txs.length - 1];

    buyQueue.forEach((b) => {
      if (b.remainingShares > 0) {
        if (!earliestBuyTime || b.tradeTime < earliestBuyTime) {
          earliestBuyTime = b.tradeTime;
        }
        const ratio = b.remainingShares / b.originalShares;
        const principal = Math.floor(Number(b.price) * b.remainingShares);
        const fee = Math.floor(b.rawFee * ratio);
        const rebate = Math.floor(b.rebate * ratio);

        totalShares += b.remainingShares;
        totalRawCost += principal + fee;
        totalBuyRebate += rebate;
      }
    });

    if (totalShares > 0) {
      const avgBookPrice = totalRawCost / totalShares;
      const totalTrueCost = totalRawCost - totalBuyRebate;
      const avgTruePrice = totalTrueCost / totalShares;
      const currentPrice = marketPrices[lastTx.symbol]
        ? Number(marketPrices[lastTx.symbol])
        : Number(lastTx.price);

      const estMarketValue = Math.floor(currentPrice * totalShares);
      const estSellFee = calculateRawFee(currentPrice, totalShares, lastTx.broker);
      const estSellRebate = calculateRebate(estSellFee, lastTx.broker.discountRate);
      const estSellTax = calculateTax('SELL', currentPrice, totalShares, lastTx.isEtf);

      const unrealizedBookPnL = estMarketValue - estSellFee - estSellTax - totalRawCost;
      const unrealizedTruePnL =
        estMarketValue - (estSellFee - estSellRebate) - estSellTax - totalTrueCost;

      openPositions.push({
        id: partKey,
        partitionKey: partKey,
        symbol: lastTx.symbol,
        name: lastTx.name,
        isEtf: lastTx.isEtf,
        broker: lastTx.broker,
        buyDate: earliestBuyTime,
        tradeTime: earliestBuyTime,
        shares: totalShares,
        totalShares,
        avgBookPrice,
        rawAvgCost: avgBookPrice,
        avgTruePrice,
        trueAvgCost: avgTruePrice,
        totalRawCost,
        totalTrueCost,
        totalBuyRebate,
        currentPrice,
        estMarketValue,
        unrealizedBookPnL,
        unrealizedTruePnL
      });
    }

    shortSellQueue.forEach((s) => {
      if (s.remainingShares > 0) {
        openShortPositions.push({
          ...s,
          unclosedShares: s.remainingShares
        });
      }
    });
  });

  realizedTrades.sort((a, b) => new Date(b.closeTime) - new Date(a.closeTime));

  return {
    enrichedTxs: [...enrichedTxs].reverse(),
    openPositions,
    openShortPositions,
    realizedTrades
  };
}