import React, { useMemo, useState } from 'react';
import { ScrollView, Text, View, useWindowDimensions, Pressable } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';

export type ChartCandle = { timestamp: number; open: number; high: number; low: number; close: number; volume?: number };
type ChartLevel = { label: string; price: number; color: string };
type Props = { candles: ChartCandle[]; dailyCandles?: ChartCandle[]; weeklyCandles?: ChartCandle[]; monthlyCandles?: ChartCandle[]; height?: number; levels?: ChartLevel[] };
type Point = { index: number; value: number };
type Zone = { start: number; end: number; high: number; low: number; bullish: boolean };

const C = { grid: '#24364b', text: '#91a5bb', up: '#34d399', down: '#fb7185', bg: '#0b1727', ema20: '#38bdf8', ema50: '#fbbf24', ema200: '#c4b5fd', st: '#a3e635', fib: '#94a3b8', pivot: '#f59e0b' };

function ema(values: number[], period: number): Point[] {
  if (values.length < period) return [];
  const a = 2 / (period + 1);
  let v = values.slice(0, period).reduce((x, y) => x + y, 0) / period;
  const out: Point[] = [{ index: period - 1, value: v }];
  for (let i = period; i < values.length; i++) { v = values[i] * a + v * (1 - a); out.push({ index: i, value: v }); }
  return out;
}
function supertrend(rows: ChartCandle[], period = 20, multiplier = 2): Point[] {
  if (rows.length < period) return [];
  const tr = rows.map((c, i) => { const p = i ? rows[i - 1].close : c.close; return Math.max(c.high - c.low, Math.abs(c.high - p), Math.abs(c.low - p)); });
  const atr: number[] = Array(period - 1).fill(NaN);
  let a = tr.slice(0, period).reduce((x, y) => x + y, 0) / period; atr.push(a);
  for (let i = period; i < tr.length; i++) { a = (a * (period - 1) + tr[i]) / period; atr.push(a); }
  let upper = 0, lower = 0, direction: 'UP' | 'DOWN' = 'UP';
  const out: Point[] = [];
  for (let i = period - 1; i < rows.length; i++) {
    const c = rows[i], mid = (c.high + c.low) / 2, bu = mid + multiplier * atr[i], bl = mid - multiplier * atr[i];
    if (i === period - 1) { upper = bu; lower = bl; direction = c.close >= mid ? 'UP' : 'DOWN'; }
    else { const pc = rows[i - 1].close, ou = upper, ol = lower; upper = bu < ou || pc > ou ? bu : ou; lower = bl > ol || pc < ol ? bl : ol; if (direction === 'DOWN' && c.close > upper) direction = 'UP'; else if (direction === 'UP' && c.close < lower) direction = 'DOWN'; }
    out.push({ index: i, value: direction === 'UP' ? lower : upper });
  }
  return out;
}
function fvg(rows: ChartCandle[]): Zone[] {
  const out: Zone[] = [];
  for (let i = Math.max(2, rows.length - 45); i < rows.length; i++) {
    const a = rows[i - 2], c = rows[i];
    if (c.low > a.high) out.push({ start: i - 2, end: i, high: c.low, low: a.high, bullish: true });
    if (c.high < a.low) out.push({ start: i - 2, end: i, high: a.low, low: c.high, bullish: false });
  }
  return out.slice(-6);
}
function pivots(rows: ChartCandle[]): ChartLevel[] {
  if (rows.length < 2) return [];
  const p = rows[rows.length - 2], pp = (p.high + p.low + p.close) / 3, r = p.high - p.low;
  return [{ label: 'PP', price: pp, color: C.pivot }, { label: 'R1', price: 2 * pp - p.low, color: '#fb923c' }, { label: 'S1', price: 2 * pp - p.high, color: '#fb923c' }, { label: 'R2', price: pp + r, color: '#f97316' }, { label: 'S2', price: pp - r, color: '#f97316' }, { label: 'R3', price: p.high + 2 * (pp - p.low), color: '#ea580c' }, { label: 'S3', price: p.low - 2 * (p.high - pp), color: '#ea580c' }];
}
function periodLevels(d: ChartCandle[], w: ChartCandle[], m: ChartCandle[]): ChartLevel[] {
  const out: ChartLevel[] = [];
  const add = (rows: ChartCandle[], prefix: string, color: string) => { if (rows.length < 2) return; const p = rows[rows.length - 2]; out.push({ label: prefix + 'H', price: p.high, color }, { label: prefix + 'L', price: p.low, color }, { label: prefix + 'C', price: p.close, color }); };
  add(d, 'PD', '#60a5fa'); add(w, 'PW', '#c084fc'); add(m, 'PM', '#f472b6'); return out;
}
function swings(rows: ChartCandle[]): ChartLevel[] {
  const found: ChartLevel[] = [];
  for (let i = Math.max(2, rows.length - 100); i < rows.length - 2; i++) {
    const c = rows[i], n = rows.slice(i - 2, i + 3).filter((_, j) => j !== 2);
    if (n.every(x => c.high >= x.high)) found.push({ label: 'RES', price: c.high, color: C.down });
    if (n.every(x => c.low <= x.low)) found.push({ label: 'SUP', price: c.low, color: C.up });
  }
  const last = rows[rows.length - 1]?.close ?? 0;
  return [...found.filter(x => x.price >= last).sort((a,b) => a.price-b.price).slice(0,2), ...found.filter(x => x.price < last).sort((a,b) => b.price-a.price).slice(0,2)];
}

export default function CandlestickChart({ candles, dailyCandles = [], weeklyCandles = [], monthlyCandles = [], height = 420, levels = [] }: Props) {
  const { width } = useWindowDimensions();
  const [containerWidth, setContainerWidth] = useState(Math.max(260, width - 64));
  const [spacing, setSpacing] = useState(9);
  const [visible, setVisible] = useState({ ema20: false, ema50: false, ema200: false, st: false, fib: false, fvg: false, pivots: false, sr: false, periods: false, volume: true, levels: false });
  const rows = candles.slice(-300), offset = candles.length - rows.length;
  const left = 8, right = 76, top = 18, bottom = 48, volumeHeight = visible.volume ? 34 : 0;
  const chartWidth = Math.max(containerWidth, left + right + rows.length * spacing);
  const chartHeight = Math.max(380, height), plotWidth = chartWidth - left - right, plotHeight = chartHeight - top - bottom - volumeHeight;
  const closes = useMemo(() => candles.map(c => Number(c.close)), [candles]);
  const data = useMemo(() => {
    const recent = candles.slice(-80), hi = Math.max(...recent.map(c => c.high)), lo = Math.min(...recent.map(c => c.low)), span = hi - lo;
    const fib: ChartLevel[] = span > 0 ? [0.236,0.382,0.5,0.618,0.786].map((r,i) => ({ label: ['F23','F38','F50','F62','F79'][i], price: hi - span*r, color: C.fib })) : [];
    return { e20: ema(closes,20), e50: ema(closes,50), e200: ema(closes,200), st: supertrend(candles), fib, fvg: fvg(candles), pivots: pivots(dailyCandles), sr: candles.length ? swings(candles) : [], periods: periodLevels(dailyCandles,weeklyCandles,monthlyCandles) };
  }, [candles, closes, dailyCandles, weeklyCandles, monthlyCandles]);
  if (!candles.length) return <View style={{ height: chartHeight, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.text }}>No candle data available for this instrument and timeframe.</Text></View>;

  // Keep the price axis anchored to candle OHLC. Optional distant levels must never squash the candle structure.
  const min = Math.min(...rows.map(c => c.low)), max = Math.max(...rows.map(c => c.high));
  const pad = Math.max((max - min) * 0.08, Math.abs(max) * 0.00001, 0.000001), range = max - min + pad * 2;
  const y = (v: number) => top + ((max + pad - v) / range) * plotHeight;
  const slot = plotWidth / rows.length, body = Math.max(2, Math.min(9, slot * 0.58));
  const decimals = Math.min(6, Math.max(2, Math.ceil(-Math.log10(range / 5)) + 1));
  const maxVol = Math.max(1, ...rows.map(c => Number(c.volume || 0)));
  const line = (points: Point[], color: string, key: string) => points.map((p,i) => { const q=points[i-1]; if (!q || p.index !== q.index+1 || p.index<offset || q.index<offset) return null; return <Line key={key+i} x1={left+slot*(q.index-offset)+slot/2} y1={y(q.value)} x2={left+slot*(p.index-offset)+slot/2} y2={y(p.value)} stroke={color} strokeWidth={1.7}/>; });
  const toggle = (key: keyof typeof visible, label: string) => <Pressable key={key} onPress={() => setVisible(v => ({ ...v, [key]: !v[key] }))} style={{ paddingHorizontal: 9, paddingVertical: 7, borderRadius: 8, borderWidth: 1, borderColor: visible[key] ? '#267aa5' : '#24364b', backgroundColor: visible[key] ? '#102d43' : '#0b1727' }}><Text style={{ color: visible[key] ? '#38bdf8' : C.text, fontSize: 10, fontWeight: '800' }}>{label}</Text></Pressable>;
  const activeLevels = [...(visible.levels ? levels : []), ...(visible.fib ? data.fib : []), ...(visible.pivots ? data.pivots : []), ...(visible.sr ? data.sr : []), ...(visible.periods ? data.periods : [])];
  const inRange = activeLevels.filter(v => v.price >= min - pad && v.price <= max + pad).sort((a,b) => y(a.price)-y(b.price));
  let lastLabelY = -100;
  const levelNodes = inRange.map((item,i) => { const yy=y(item.price), showLabel=yy-lastLabelY>15; if(showLabel) lastLabelY=yy; return <React.Fragment key={item.label+'-'+i}><Line x1={left} y1={yy} x2={chartWidth-right+2} y2={yy} stroke={item.color} strokeWidth={1} strokeDasharray="5 5" opacity={0.8}/>{showLabel && <SvgText x={chartWidth-right+5} y={yy-2} fill={item.color} fontSize="8">{item.label}</SvgText>}</React.Fragment>; });
  const zoom = (delta: number) => setSpacing(v => Math.max(6, Math.min(18, v + delta)));
  return <View onLayout={e => setContainerWidth(Math.max(260,e.nativeEvent.layout.width))}>
    <View style={{ flexDirection:'row', alignItems:'center', justifyContent:'space-between', marginBottom:8 }}>
      <Text style={{ color:C.text, fontSize:10, fontWeight:'900' }}>PRICE CHART · {rows.length} CANDLES</Text>
      <View style={{ flexDirection:'row', alignItems:'center', gap:8 }}>
        <Pressable accessibilityLabel="Zoom out" onPress={() => zoom(-2)} style={{ paddingHorizontal:12,paddingVertical:6,backgroundColor:'#1a2b40',borderRadius:7 }}><Text style={{ color:C.text,fontSize:16 }}>−</Text></Pressable>
        <Pressable accessibilityLabel="Zoom in" onPress={() => zoom(2)} style={{ paddingHorizontal:12,paddingVertical:6,backgroundColor:'#1a2b40',borderRadius:7 }}><Text style={{ color:C.text,fontSize:16 }}>+</Text></Pressable>
        <Pressable accessibilityLabel="Reset zoom" onPress={() => setSpacing(9)} style={{ paddingHorizontal:9,paddingVertical:8,backgroundColor:'#1a2b40',borderRadius:7 }}><Text style={{ color:C.text,fontSize:9,fontWeight:'800' }}>RESET</Text></Pressable>
      </View>
    </View>
    <View style={{ flexDirection:'row',flexWrap:'wrap',gap:6,marginBottom:8 }}>
      {toggle('ema20','EMA 20')}{toggle('ema50','EMA 50')}{toggle('ema200','EMA 200')}{toggle('st','SUPERTREND 20/2')}
      {toggle('fib','FIB')}{toggle('fvg','FVG')}{toggle('pivots','PIVOTS')}{toggle('sr','S/R')}{toggle('periods','D/W/M')}{toggle('levels','TRADE LEVELS')}{toggle('volume','VOLUME')}
    </View>
    <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ minWidth: chartWidth }}>
      <Svg width={chartWidth} height={chartHeight} style={{ backgroundColor:C.bg }}>
        {Array.from({length:5},(_,i)=>{ const v=max+pad-range*i/4, yy=y(v); return <React.Fragment key={'grid'+i}><Line x1={left} y1={yy} x2={chartWidth-right+2} y2={yy} stroke={C.grid} strokeDasharray="3 4"/><SvgText x={chartWidth-right+5} y={yy+3} fill={C.text} fontSize="8">{v.toFixed(decimals)}</SvgText></React.Fragment>; })}
        {visible.fvg && data.fvg.map((z,i)=>{ if(z.end<offset) return null; const x=left+slot*Math.max(0,z.start-offset), w=Math.max(3,slot*(z.end-Math.max(z.start,offset)+1)); return <Rect key={'fvg'+i} x={x} y={y(z.high)} width={w} height={Math.max(2,y(z.low)-y(z.high))} fill={z.bullish?C.up:C.down} opacity={0.15} stroke={z.bullish?C.up:C.down}/>; })}
        {levelNodes}
        {visible.ema20 && line(data.e20,C.ema20,'e20')}{visible.ema50 && line(data.e50,C.ema50,'e50')}{visible.ema200 && line(data.e200,C.ema200,'e200')}{visible.st && line(data.st,C.st,'st')}
        {rows.map((c,i)=>{ const x=left+slot*i+slot/2, up=c.close>=c.open, color=up?C.up:C.down, y1=Math.min(y(c.open),y(c.close)), h=Math.max(1.5,Math.abs(y(c.open)-y(c.close))), vh=(Number(c.volume||0)/maxVol)*volumeHeight; return <React.Fragment key={String(c.timestamp)+'-'+i}><Line x1={x} y1={y(c.high)} x2={x} y2={y(c.low)} stroke={color} strokeWidth={1.2}/><Rect x={x-body/2} y={y1} width={body} height={h} fill={color} rx={0.7}/>{visible.volume && <Rect x={x-body/2} y={chartHeight-bottom-volumeHeight+volumeHeight-vh} width={body} height={vh} fill={color} opacity={0.45}/>}</React.Fragment>; })}
        {[0,Math.floor(rows.length/2),rows.length-1].map(i=>{ const c=rows[i]; if(!c)return null; return <SvgText key={'time'+i} x={left+slot*i+slot/2} y={chartHeight-7} fill={C.text} fontSize="8" textAnchor="middle">{new Date(c.timestamp*1000).toLocaleDateString([],{month:'short',day:'numeric'})}</SvgText>; })}
      </Svg>
    </ScrollView>
    <Text style={{ color:C.text,fontSize:9,marginTop:7 }}>Scroll horizontally to inspect candles. Use + / − to zoom. Indicators and price levels are off initially so candles remain clear.</Text>
    {visible.pivots && !data.pivots.length && <Text style={{ color:'#fbbf24',fontSize:9,marginTop:3 }}>Pivot levels need at least two daily candles from Exness.</Text>}
  </View>;
}
