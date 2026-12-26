import React, { useMemo, useState } from 'react';
import { ScrollView, Text, View, useWindowDimensions, Pressable } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';

export type ChartCandle = {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};
type ChartLevel = { label: string; price: number; color: string };
type Props = { candles: ChartCandle[]; dailyCandles?: ChartCandle[]; weeklyCandles?: ChartCandle[]; monthlyCandles?: ChartCandle[]; height?: number; levels?: ChartLevel[] };
type Point = { index: number; value: number };
type Zone = { start: number; end: number; high: number; low: number; bullish: boolean };

const COLORS = {
  grid: '#24364b', text: '#91a5bb', up: '#34d399', down: '#fb7185',
  background: '#0b1727', ema20: '#38bdf8', ema50: '#fbbf24', ema200: '#c4b5fd',
  supertrend: '#a3e635', fib: '#94a3b8', pivot: '#f59e0b',
};

function ema(values: number[], period: number): Point[] {
  if (values.length < period) return [];
  const alpha = 2 / (period + 1);
  let current = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  const result: Point[] = [{ index: period - 1, value: current }];
  for (let i = period; i < values.length; i++) {
    current = values[i] * alpha + current * (1 - alpha);
    result.push({ index: i, value: current });
  }
  return result;
}
function supertrend(candles: ChartCandle[], period = 20, multiplier = 2): Point[] {
  if (candles.length < period) return [];
  const tr = candles.map((c, i) => {
    const previous = i ? candles[i - 1].close : c.close;
    return Math.max(c.high - c.low, Math.abs(c.high - previous), Math.abs(c.low - previous));
  });
  const atr: number[] = Array(period - 1).fill(NaN);
  let current = tr.slice(0, period).reduce((a, b) => a + b, 0) / period;
  atr.push(current);
  for (let i = period; i < tr.length; i++) {
    current = (current * (period - 1) + tr[i]) / period;
    atr.push(current);
  }
  let upper = 0, lower = 0, direction: 'BULLISH' | 'BEARISH' = 'BULLISH';
  const result: Point[] = [];
  for (let i = period - 1; i < candles.length; i++) {
    const c = candles[i], mid = (c.high + c.low) / 2;
    const basicUpper = mid + multiplier * atr[i], basicLower = mid - multiplier * atr[i];
    if (i === period - 1) { upper = basicUpper; lower = basicLower; direction = c.close >= mid ? 'BULLISH' : 'BEARISH'; }
    else {
      const prevClose = candles[i - 1].close, oldUpper = upper, oldLower = lower;
      upper = basicUpper < oldUpper || prevClose > oldUpper ? basicUpper : oldUpper;
      lower = basicLower > oldLower || prevClose < oldLower ? basicLower : oldLower;
      if (direction === 'BEARISH' && c.close > upper) direction = 'BULLISH';
      else if (direction === 'BULLISH' && c.close < lower) direction = 'BEARISH';
    }
    result.push({ index: i, value: direction === 'BULLISH' ? lower : upper });
  }
  return result;
}
function fvgZones(candles: ChartCandle[]): Zone[] {
  const zones: Zone[] = [];
  for (let i = Math.max(2, candles.length - 45); i < candles.length; i++) {
    const first = candles[i - 2], third = candles[i];
    if (third.low > first.high) zones.push({ start: i - 2, end: i, high: third.low, low: first.high, bullish: true });
    if (third.high < first.low) zones.push({ start: i - 2, end: i, high: first.low, low: third.high, bullish: false });
  }
  return zones.slice(-8);
}
function pivots(daily: ChartCandle[]): ChartLevel[] {
  if (daily.length < 2) return [];
  const p = daily[daily.length - 2];
  const pp = (p.high + p.low + p.close) / 3, range = p.high - p.low;
  return [
    { label: 'PP', price: pp, color: COLORS.pivot },
    { label: 'R1', price: 2 * pp - p.low, color: '#fb923c' },
    { label: 'S1', price: 2 * pp - p.high, color: '#fb923c' },
    { label: 'R2', price: pp + range, color: '#f97316' },
    { label: 'S2', price: pp - range, color: '#f97316' },
    { label: 'R3', price: p.high + 2 * (pp - p.low), color: '#ea580c' },
    { label: 'S3', price: p.low - 2 * (p.high - pp), color: '#ea580c' },
  ];
}
function periodLevels(daily: ChartCandle[], weekly: ChartCandle[], monthly: ChartCandle[]): ChartLevel[] {
  const result: ChartLevel[] = [];
  const add = (rows: ChartCandle[], prefix: string, color: string) => {
    if (rows.length < 2) return;
    const previous = rows[rows.length - 2];
    result.push(
      { label: prefix + 'H', price: previous.high, color },
      { label: prefix + 'L', price: previous.low, color },
      { label: prefix + 'C', price: previous.close, color },
    );
  };
  add(daily, 'PD', '#60a5fa');
  add(weekly, 'PW', '#c084fc');
  add(monthly, 'PM', '#f472b6');
  return result;
}
function swingLevels(candles: ChartCandle[]): ChartLevel[] {
  const points: ChartLevel[] = [];
  const start = Math.max(2, candles.length - 100);
  for (let i = start; i < candles.length - 2; i++) {
    const c = candles[i], neighbours = candles.slice(i - 2, i + 3).filter((_, n) => n !== 2);
    if (neighbours.every(x => c.high >= x.high)) points.push({ label: 'RES', price: c.high, color: '#fb7185' });
    if (neighbours.every(x => c.low <= x.low)) points.push({ label: 'SUP', price: c.low, color: '#34d399' });
  }
  const last = candles[candles.length - 1].close;
  const above = points.filter(x => x.price >= last).sort((a, b) => a.price - b.price).slice(0, 2);
  const below = points.filter(x => x.price < last).sort((a, b) => b.price - a.price).slice(0, 2);
  return [...above, ...below];
}

export default function CandlestickChart({ candles, dailyCandles = [], weeklyCandles = [], monthlyCandles = [], height = 280, levels = [] }: Props) {
  const { width: screenWidth } = useWindowDimensions();
  const [containerWidth, setContainerWidth] = useState(Math.max(260, screenWidth - 64));
  const [visible, setVisible] = useState({ ema: true, st: true, fib: true, fvg: true, pivots: true, sr: true, periods: true, volume: true });
  const visibleCandles = candles.slice(-100);
  const offset = candles.length - visibleCandles.length;
  const chartWidth = Math.max(containerWidth, visibleCandles.length * 12 + 52);
  const chartHeight = height, left = 8, right = 94, top = 14, bottom = 56;
  const plotWidth = chartWidth - left - right, plotHeight = chartHeight - top - bottom;
  const close = useMemo(() => candles.map(c => Number(c.close)), [candles]);
  const overlays = useMemo(() => {
    const fib: ChartLevel[] = [];
    if (candles.length >= 10) {
      const recent = candles.slice(-100), hi = Math.max(...recent.map(c => c.high)), lo = Math.min(...recent.map(c => c.low)), span = hi - lo;
      if (span > 0) [0.236, 0.382, 0.5, 0.618, 0.786].forEach((r, i) => fib.push({ label: ['F23.6', 'F38.2', 'F50', 'F61.8', 'F78.6'][i], price: hi - span * r, color: COLORS.fib }));
    }
    return {
      ema20: ema(close, 20), ema50: ema(close, 50), ema200: ema(close, 200),
      st: supertrend(candles), fib, fvg: fvgZones(candles),
      pivots: pivots(dailyCandles), sr: swingLevels(candles),
      periods: periodLevels(dailyCandles, weeklyCandles, monthlyCandles),
    };
  }, [candles, close, dailyCandles, weeklyCandles, monthlyCandles]);
  const allLevels = [
    ...levels,
    ...(visible.fib ? overlays.fib : []),
    ...(visible.pivots ? overlays.pivots : []),
    ...(visible.sr ? overlays.sr : []),
    ...(visible.periods ? overlays.periods : []),
  ].filter(item => Number.isFinite(Number(item.price)));
  const values = useMemo(() => {
    if (!candles.length) return { min: 0, max: 1, range: 1 };
    const lows = visibleCandles.map(c => Number(c.low)).filter(Number.isFinite);
    const highs = visibleCandles.map(c => Number(c.high)).filter(Number.isFinite);
    const overlayPrices = allLevels.map(item => Number(item.price)).filter(Number.isFinite);
    const min = Math.min(...lows, ...overlayPrices), max = Math.max(...highs, ...overlayPrices);
    const padding = Math.max((max - min) * 0.08, Math.abs(max) * 0.00001, 0.000001);
    return { min: min - padding, max: max + padding, range: max - min + padding * 2 };
  }, [visibleCandles, allLevels]);
  if (!candles.length) return <View style={{ height, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: COLORS.text }}>No candle data available for this instrument and timeframe.</Text></View>;
  const y = (price: number) => top + ((values.max - price) / values.range) * plotHeight;
  const slot = plotWidth / visibleCandles.length, bodyWidth = Math.max(3, Math.min(9, slot * 0.62));
  const decimals = Math.min(6, Math.max(2, Math.ceil(-Math.log10(values.range / 5)) + 1));
  const maxVolume = Math.max(1, ...visibleCandles.map(c => Number(c.volume || 0)));
  const line = (points: Point[], color: string, key: string) => points.map((point, i) => {
    const previous = points[i - 1];
    if (!previous || point.index !== previous.index + 1 || point.index < offset || previous.index < offset) return null;
    const x1 = left + slot * (previous.index - offset) + slot / 2;
    const x2 = left + slot * (point.index - offset) + slot / 2;
    return <Line key={key + i} x1={x1} y1={y(previous.value)} x2={x2} y2={y(point.value)} stroke={color} strokeWidth={1.6} />;
  });
  const toggle = (key: keyof typeof visible, label: string) => <Pressable key={key} onPress={() => setVisible(old => ({ ...old, [key]: !old[key] }))} style={{ paddingHorizontal: 8, paddingVertical: 6, borderRadius: 7, borderWidth: 1, borderColor: visible[key] ? '#267aa5' : '#24364b', backgroundColor: visible[key] ? '#102d43' : '#0b1727' }}><Text style={{ color: visible[key] ? '#38bdf8' : COLORS.text, fontSize: 9, fontWeight: '800' }}>{label}</Text></Pressable>;
  return (
    <View onLayout={event => setContainerWidth(Math.max(260, event.nativeEvent.layout.width))}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 9 }}>
        {toggle('ema', 'EMA 20/50/200')}{toggle('st', 'SUPERTREND 20/2')}{toggle('fib', 'FIB')}{toggle('fvg', 'FVG')}{toggle('pivots', 'PIVOTS')}{toggle('sr', 'S/R')}{toggle('periods', 'D/W/M LEVELS')}{toggle('volume', 'VOLUME')}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ minWidth: containerWidth }}>
        <Svg width={chartWidth} height={chartHeight} style={{ backgroundColor: COLORS.background }}>
          {Array.from({ length: 5 }, (_, index) => {
            const price = values.max - values.range * index / 4, yy = y(price);
            return <React.Fragment key={'grid-' + index}><Line x1={left} y1={yy} x2={chartWidth - right + 3} y2={yy} stroke={COLORS.grid} strokeDasharray="3 4" /><SvgText x={chartWidth - right + 7} y={yy + 4} fill={COLORS.text} fontSize="9">{price.toFixed(decimals)}</SvgText></React.Fragment>;
          })}
          {visible.fvg && overlays.fvg.map((zone, index) => {
            if (zone.end < offset) return null;
            const start = Math.max(0, zone.start - offset), end = zone.end - offset;
            const x = left + slot * start, w = Math.max(3, slot * (end - start + 1));
            return <Rect key={'fvg-' + index} x={x} y={y(zone.high)} width={w} height={Math.max(2, y(zone.low) - y(zone.high))} fill={zone.bullish ? '#34d399' : '#fb7185'} opacity={0.16} stroke={zone.bullish ? '#34d399' : '#fb7185'} strokeWidth={0.8} />;
          })}
          {allLevels.map((item, index) => {
            const yy = y(Number(item.price));
            return <React.Fragment key={'level-' + item.label + '-' + index}><Line x1={left} y1={yy} x2={chartWidth - right + 2} y2={yy} stroke={item.color} strokeWidth={1.1} strokeDasharray="5 4" /><SvgText x={chartWidth - right + 6} y={yy - 3} fill={item.color} fontSize="8">{item.label + ' ' + Number(item.price).toFixed(decimals)}</SvgText></React.Fragment>;
          })}
          {visible.ema && <>{line(overlays.ema20, COLORS.ema20, 'ema20')}{line(overlays.ema50, COLORS.ema50, 'ema50')}{line(overlays.ema200, COLORS.ema200, 'ema200')}</>}
          {visible.st && line(overlays.st, COLORS.supertrend, 'st')}
          {visibleCandles.map((candle, index) => {
            const x = left + slot * index + slot / 2, rising = candle.close >= candle.open, color = rising ? COLORS.up : COLORS.down;
            const bodyTop = Math.min(y(candle.open), y(candle.close)), bodyHeight = Math.max(1.5, Math.abs(y(candle.open) - y(candle.close)));
            const volumeHeight = (Number(candle.volume || 0) / maxVolume) * 18;
            return <React.Fragment key={String(candle.timestamp) + '-' + index}>
              <Line x1={x} y1={y(candle.high)} x2={x} y2={y(candle.low)} stroke={color} strokeWidth={1.2} />
              <Rect x={x - bodyWidth / 2} y={bodyTop} width={bodyWidth} height={bodyHeight} fill={color} rx={0.6} />
              {visible.volume && <Rect x={x - Math.max(1, bodyWidth / 2)} y={chartHeight - 28 - volumeHeight} width={Math.max(2, bodyWidth)} height={volumeHeight} fill={color} opacity={0.48} />}
            </React.Fragment>;
          })}
          {[0, Math.floor(visibleCandles.length / 2), visibleCandles.length - 1].map(index => {
            const candle = visibleCandles[index]; if (!candle) return null;
            const date = new Date(candle.timestamp * 1000);
            const label = date.toLocaleDateString([], { month: 'short', day: 'numeric' });
            return <SvgText key={'time-' + index} x={left + slot * index + slot / 2} y={chartHeight - 6} fill={COLORS.text} fontSize="9" textAnchor="middle">{label}</SvgText>;
          })}
        </Svg>
      </ScrollView>
      <Text style={{ color: COLORS.text, fontSize: 9, marginTop: 5 }}>EMA 20 <Text style={{ color: COLORS.ema20 }}>●</Text>  EMA 50 <Text style={{ color: COLORS.ema50 }}>●</Text>  EMA 200 <Text style={{ color: COLORS.ema200 }}>●</Text>  Supertrend <Text style={{ color: COLORS.supertrend }}>●</Text></Text>
      {visible.pivots && !overlays.pivots.length && <Text style={{ color: '#fbbf24', fontSize: 9, marginTop: 3 }}>Pivot levels need at least two daily candles from Exness.</Text>}
    </View>
  );
}
