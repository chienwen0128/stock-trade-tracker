// ## 核心演算法：多券商分艙、同日優先對沖與 FIFO 庫存成本引擎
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

  // 1. 依時間正序排列
  const sorted = [...transactions].sort((a, b) => {
    const tA = new Date(a.tradeTime).getTime();
    const tB = new Date(b.tradeTime).getTime();
    if (!isNaN(tA) && !isNaN(tB) && tA !== tB) return tA - tB;
    return String(a.tradeTime || '').localeCompare(String(b.tradeTime || ''));
  });

  const enrichedTxs = sorted.map((tx) => {
    const broker = brokerMap[tx.brokerId] || fallbackBroker;
    const amount = Number(tx.price) * Number(tx.shares);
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

    // 為每筆交易建立可配對剩餘股數池
    const pool = txs.map((tx) => ({
      ...tx,
      remShares: Number(tx.shares),
      origShares: Number(tx.shares),
    }));

    // 依交易日期分組，優先執行「同一天反向對沖」（包含：先買後賣當沖 & 持有舊庫存時先賣後買當沖）
    const byDate = {};
    pool.forEach((item) => {
      if (!byDate[item.dateStr]) byDate[item.dateStr] = [];
      byDate[item.dateStr].push(item);
    });

    Object.keys(byDate).sort().forEach((dateStr) => {
      const dayItems = byDate[dateStr];
      const dayBuys = dayItems.filter((x) => x.tradeType === 'BUY');
      const daySells = dayItems.filter((x) => x.tradeType !== 'BUY');

      // 只要同一天同時有買與賣，優先在當日內部互相對沖，不洗掉跨日舊庫存！
      daySells.forEach((s) => {
        if (s.remShares <= 0) return;

        for (let i = 0; i < dayBuys.length && s.remShares > 0; i++) {
          const b = dayBuys[i];
          if (b.remShares <= 0) continue;

          const matched = Math.min(s.remShares, b.remShares);
          const buyRatio = matched / b.origShares;
          const sellRatio = matched / s.origShares;

          const buyAmount = Number(b.price) * matched;
          const sellAmount = Number(s.price) * matched;
          const buyFee = Math.round(b.rawFee * buyRatio);
          const sellFee = Math.round(s.rawFee * sellRatio);

          // 同一天對沖一律適用當沖證交稅率 (股票 0.15% / ETF 0.1%)
          const sellTax = calculateTax('DAY_TRADE_SELL', Number(s.price), matched, !!s.isEtf);
          const buyRebate = Math.round(b.rebate * buyRatio);
          const sellRebate = Math.round(s.rebate * sellRatio);

          const bookPnL = sellAmount - sellFee - sellTax - (buyAmount + buyFee);
          const totalRebate = buyRebate + sellRebate;
          const truePnL = bookPnL + totalRebate;

          // 判斷當日是「先買後賣」還是「先賣後買」
          const isShortFirst =
            s.tradeType === 'SHORT_DAY_TRADE_SELL' ||
            new Date(s.tradeTime) < new Date(b.tradeTime);

          realizedTrades.push({
            id: `dt_${dateStr}_${b.id}_${s.id}_${matched}`,
            symbol: s.symbol,
            name: s.name,
            broker: s.broker,
            directionLabel: isShortFirst ? '先賣後買當沖' : '先買後賣當沖',
            isDayTrade: true,
            openTime: isShortFirst ? s.tradeTime : b.tradeTime,
            closeTime: isShortFirst ? b.tradeTime : s.tradeTime,
            closeMonth: s.monthStr,
            shares: matched,
            buyPrice: Number(b.price),
            sellPrice: Number(s.price),
            totalRawFee: buyFee + sellFee,
            sellTax,
            totalRebate,
            bookPnL,
            truePnL
          });

          b.remShares -= matched;
          s.remShares -= matched;
        }
      });
    });

    // 第二階段：處理跨日波段庫存與未平倉部位（FIFO 先進先出）
    const buyQueue = [];
    const shortSellQueue = [];

    pool.forEach((tx) => {
      if (tx.remShares <= 0) return;

      if (tx.tradeType === 'BUY') {
        buyQueue.push({
          ...tx,
          remainingShares: tx.remShares,
          originalShares: tx.origShares
        });
      } else {
        // 跨日波段賣出：依 FIFO 扣減先前買進的舊庫存
        let sharesToSell = tx.remShares;

        for (let i = 0; i < buyQueue.length && sharesToSell > 0; i++) {
          const b = buyQueue[i];
          if (b.remainingShares > 0) {
            const matched = Math.min(b.remainingShares, sharesToSell);
            const buyRatio = matched / b.originalShares;
            const sellRatio = matched / tx.origShares;

            const buyAmount = Number(b.price) * matched;
            const sellAmount = Number(tx.price) * matched;
            const buyFee = Math.round(b.rawFee * buyRatio);
            const sellFee = Math.round(tx.rawFee * sellRatio);
            const sellTax = Math.round(tx.tax * sellRatio);
            const buyRebate = Math.round(b.rebate * buyRatio);
            const sellRebate = Math.round(tx.rebate * sellRatio);

            const bookPnL = sellAmount - sellFee - sellTax - (buyAmount + buyFee);
            const totalRebate = buyRebate + sellRebate;
            const truePnL = bookPnL + totalRebate;

            realizedTrades.push({
              id: `swing_${b.id}_${tx.id}_${matched}`,
              symbol: tx.symbol,
              name: tx.name,
              broker: tx.broker,
              directionLabel: '波段賣出',
              isDayTrade: false,
              openTime: b.tradeTime,
              closeTime: tx.tradeTime,
              closeMonth: tx.monthStr,
              shares: matched,
              buyPrice: Number(b.price),
              sellPrice: Number(tx.price),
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

        // 若連舊庫存都不夠扣，則列為未回補空單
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