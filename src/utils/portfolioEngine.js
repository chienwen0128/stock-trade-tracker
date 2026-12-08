// ## 核心演算法：多券商分艙、FIFO 成本與雙向當沖撮合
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

  // 依時間排序；若時間完全相同（如截圖批次匯入同分鐘），優先讓買單/先賣單排在平倉單前面
  const priorityMap = {
    SHORT_DAY_TRADE_SELL: 1,
    BUY: 2,
    DAY_TRADE_SELL: 3,
    SELL: 4,
  };
  const sorted = [...transactions].sort((a, b) => {
    const diff = new Date(a.tradeTime) - new Date(b.tradeTime);
    if (diff !== 0) return diff;
    return (priorityMap[a.tradeType] || 9) - (priorityMap[b.tradeType] || 9);
  });

  const enrichedTxs = sorted.map((tx) => {
    const broker = brokerMap[tx.brokerId] || fallbackBroker;
    const amount = Number(tx.price) * Number(tx.shares);
    const rawFee = calculateRawFee(tx.price, tx.shares, broker);
    const tax = calculateTax(tx.tradeType, tx.price, tx.shares, tx.isEtf);
    const rebate = calculateRebate(rawFee, broker.discountRate);
    const dateStr = tx.tradeTime.slice(0, 10);
    const monthStr = tx.tradeTime.slice(0, 7);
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
    const buyQueue = [];
    const shortSellQueue = [];

    txs.forEach((tx) => {
      const txShares = Number(tx.shares);
      const txPrice = Number(tx.price);

      if (tx.tradeType === 'BUY') {
        let sharesToBuy = txShares;

        for (let i = 0; i < shortSellQueue.length && sharesToBuy > 0; i++) {
          const s = shortSellQueue[i];
          if (s.remainingShares > 0 && s.dateStr === tx.dateStr) {
            const matched = Math.min(s.remainingShares, sharesToBuy);
            const sellRatio = matched / Number(s.shares);
            const buyRatio = matched / txShares;

            const sellAmount = Number(s.price) * matched;
            const buyAmount = txPrice * matched;
            const sellFee = Math.round(s.rawFee * sellRatio);
            const sellTax = Math.round(s.tax * sellRatio);
            const buyFee = Math.round(tx.rawFee * buyRatio);
            const sellRebate = Math.round(s.rebate * sellRatio);
            const buyRebate = Math.round(tx.rebate * buyRatio);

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

        if (sharesToBuy > 0) {
          buyQueue.push({
            ...tx,
            remainingShares: sharesToBuy,
            originalShares: txShares
          });
        }
      } else if (tx.tradeType === 'SHORT_DAY_TRADE_SELL') {
        shortSellQueue.push({
          ...tx,
          remainingShares: txShares
        });
      } else if (tx.tradeType === 'SELL' || tx.tradeType === 'DAY_TRADE_SELL') {
        let sharesToSell = txShares;

        if (tx.tradeType === 'DAY_TRADE_SELL') {
          for (let i = 0; i < buyQueue.length && sharesToSell > 0; i++) {
            const b = buyQueue[i];
            if (b.remainingShares > 0 && b.dateStr === tx.dateStr) {
              const matched = Math.min(b.remainingShares, sharesToSell);
              const buyRatio = matched / b.originalShares;
              const sellRatio = matched / txShares;

              const buyAmount = Number(b.price) * matched;
              const sellAmount = txPrice * matched;
              const buyFee = Math.round(b.rawFee * buyRatio);
              const sellFee = Math.round(tx.rawFee * sellRatio);
              const sellTax = Math.round(tx.tax * sellRatio);
              const buyRebate = Math.round(b.rebate * buyRatio);
              const sellRebate = Math.round(tx.rebate * sellRatio);

              const bookPnL = sellAmount - sellFee - sellTax - (buyAmount + buyFee);
              const totalRebate = buyRebate + sellRebate;
              const truePnL = bookPnL + totalRebate;

              realizedTrades.push({
                id: `longdt_${b.id}_${tx.id}_${matched}`,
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

        for (let i = 0; i < buyQueue.length && sharesToSell > 0; i++) {
          const b = buyQueue[i];
          if (b.remainingShares > 0) {
            const matched = Math.min(b.remainingShares, sharesToSell);
            const buyRatio = matched / b.originalShares;
            const sellRatio = matched / txShares;

            const buyAmount = Number(b.price) * matched;
            const sellAmount = txPrice * matched;
            const buyFee = Math.round(b.rawFee * buyRatio);
            const sellFee = Math.round(tx.rawFee * sellRatio);
            const sellTax = Math.round(tx.tax * sellRatio);
            const buyRebate = Math.round(b.rebate * buyRatio);
            const sellRebate = Math.round(tx.rebate * sellRatio);

            const isSameDayDt = tx.tradeType === 'DAY_TRADE_SELL';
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
      }
    });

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
        const principal = Number(b.price) * b.remainingShares;
        const fee = Math.round(b.rawFee * ratio);
        const rebate = Math.round(b.rebate * ratio);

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

      const estMarketValue = currentPrice * totalShares;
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