import React, { useMemo, useState, useCallback, useEffect, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useSharedValue, useAnimatedStyle } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

export type ChartCandle = { timestamp: number; open: number; high: number; low: number; close: number; volume?: number };
type ChartLevel = { label: string; price: number; color: string };
type Props = { candles: ChartCandle[]; dailyCandles?: ChartCandle[]; weeklyCandles?: ChartCandle[]; monthlyCandles?: ChartCandle[]; height?: number; levels?: ChartLevel[] };
type Point = { index: number; value: number };
type Zone = { start: number; high: number; low: number; bullish: boolean };

const C = { grid: '#24364b', text: '#91a5bb', up: '#34d399', down: '#fb7185', bg: '#071321', ema20: '#38bdf8', ema50: '#fbbf24', ema200: '#c4b5fd', st: '#a3e635', fib: '#94a3b8', pivot: '#f59e0b' };
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function ema(values: number[], period: number): Point[] {
  if (values.length < period) return [];
  const alpha = 2 / (period + 1);
  let value = values.slice(0, period).reduce((a, b) => a + b, 0) / period;
  const out: Point[] = [{ index: period - 1, value }];
  for (let i = period; i < values.length; i++) { value = values[i] * alpha + value * (1 - alpha); out.push({ index: i, value }); }
  return out;
}

function sma(values: number[], period: number): Point[] {
  if (values.length < period) return [];
  const out: Point[] = [];
  let sum = values.slice(0, period).reduce((a, b) => a + b, 0);
  out.push({ index: period - 1, value: sum / period });
  for (let i = period; i < values.length; i++) {
    sum += values[i] - values[i - period];
    out.push({ index: i, value: sum / period });
  }
  return out;
}
function fvg(rows: ChartCandle[]): Zone[] {
  const out: Zone[] = [];
  for (let i = Math.max(2, rows.length - 120); i < rows.length; i++) {
    const first = rows[i - 2], third = rows[i];
    if (third.low > first.high && !rows.slice(i + 1).some(c => c.low <= first.high)) out.push({ start: i, high: third.low, low: first.high, bullish: true });
    if (third.high < first.low && !rows.slice(i + 1).some(c => c.high >= first.low)) out.push({ start: i, high: first.low, low: third.high, bullish: false });
  }
  return out.slice(-20);
}
function pivots(rows: ChartCandle[]): ChartLevel[] {
  if (rows.length < 2) return [];
  const p = rows[rows.length - 2], pp = (p.high + p.low + p.close) / 3, r = p.high - p.low;
  return [{ label: 'PP', price: pp, color: C.pivot }, { label: 'R1', price: 2 * pp - p.low, color: '#fb923c' }, { label: 'S1', price: 2 * pp - p.high, color: '#fb923c' }, { label: 'R2', price: pp + r, color: '#f97316' }, { label: 'S2', price: pp - r, color: '#f97316' }];
}
function swingLevels(rows: ChartCandle[]): ChartLevel[] {
  const found: ChartLevel[] = [];
  for (let i = Math.max(2, rows.length - 100); i < rows.length - 2; i++) {
    const c = rows[i], neighbours = rows.slice(i - 2, i + 3).filter((_, j) => j !== 2);
    if (neighbours.every(x => c.high >= x.high)) found.push({ label: 'RES', price: c.high, color: C.down });
    if (neighbours.every(x => c.low <= x.low)) found.push({ label: 'SUP', price: c.low, color: C.up });
  }
  const last = rows[rows.length - 1]?.close ?? 0;
  return [...found.filter(x => x.price >= last).sort((a,b) => a.price-b.price).slice(0,2), ...found.filter(x => x.price < last).sort((a,b) => b.price-a.price).slice(0,2)];
}

export default function CandlestickChart({ candles, dailyCandles = [], weeklyCandles = [], monthlyCandles = [], height = 420, levels = [] }: Props) {
  const { width: screenWidth } = useWindowDimensions();
  const [viewportWidth, setViewportWidth] = useState(Math.max(280, screenWidth - 64));
  const [visibleCount, setVisibleCount] = useState(64);
  const [startIndex, setStartIndex] = useState(Math.max(0, candles.length - 64));
  const [yZoom, setYZoom] = useState(1);
  const [priceOffset, setPriceOffset] = useState(0);
  const [crosshair, setCrosshair] = useState<{ index: number; price: number } | null>(null);
  const previousLength = useRef(candles.length);
  const [visible, setVisible] = useState({ ema9: true, sma9: true, ema20: false, ema50: false, ema200: false, fib: false, fvg: false, pivots: false, sr: false, periods: false, volume: true, levels: false });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsReady, setSettingsReady] = useState(false);
  const [chartType, setChartType] = useState<'candles' | 'line'>('candles');
  const SETTINGS_KEY = 'dxb-chart-indicators-v2';
  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(SETTINGS_KEY).then(raw => {
      if (!mounted || !raw) return;
      try {
        const saved = JSON.parse(raw);
        const savedVisible = saved.visible && typeof saved.visible === 'object' ? saved.visible : saved;
        setVisible(current => ({ ...current, ...Object.fromEntries(Object.keys(current).filter(key => typeof savedVisible[key] === 'boolean').map(key => [key, savedVisible[key]])) }));
        if (saved.chartType === 'candles' || saved.chartType === 'line') setChartType(saved.chartType);
      } catch {}
    }).catch(() => {}).finally(() => { if (mounted) setSettingsReady(true); });
    return () => { mounted = false; };
  }, []);
  useEffect(() => {
    if (settingsReady) AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify({ visible, chartType })).catch(() => {});
  }, [visible, chartType, settingsReady]);
  useEffect(() => {
    const previous = previousLength.current;
    setStartIndex(current => {
      const wasAtLatest = current >= Math.max(0, previous - visibleCount - 1);
      return wasAtLatest ? Math.max(0, candles.length - visibleCount) : clamp(current, 0, Math.max(0, candles.length - visibleCount));
    });
    previousLength.current = candles.length;
  }, [candles.length, visibleCount]);
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const pinchScale = useSharedValue(1);
  const panStart = useSharedValue(0);
  const chartHeight = Math.max(340, height);
  const left = 8, right = 76, top = 22, bottom = 36, volumeHeight = visible.volume ? 44 : 0;
  const plotWidth = Math.max(180, viewportWidth - left - right);
  const plotHeight = chartHeight - top - bottom - volumeHeight;
  const safeCount = Math.max(1, Math.min(visibleCount, candles.length));
  const maxStart = Math.max(0, candles.length - safeCount);
  const safeStart = clamp(startIndex, 0, maxStart);
  const rows = candles.slice(safeStart, safeStart + safeCount);
  const allCloses = useMemo(() => candles.map(c => Number(c.close)), [candles]);
  const indicators = useMemo(() => {
    const recent = candles.slice(-120);
    const hi = recent.length ? Math.max(...recent.map(c => c.high)) : 0;
    const lo = recent.length ? Math.min(...recent.map(c => c.low)) : 0;
    const span = hi - lo;
    const fib = span > 0 ? [0.236,0.382,0.5,0.618,0.786].map((r,i) => ({ label: ['F23','F38','F50','F62','F79'][i], price: hi - span*r, color: C.fib })) : [];
    const periods: ChartLevel[] = [];
    const add = (list: ChartCandle[], prefix: string, color: string) => { if (list.length < 2) return; const p = list[list.length - 2]; periods.push({ label: prefix+'H', price:p.high, color }, { label:prefix+'L', price:p.low, color }, { label:prefix+'C', price:p.close, color }); };
    add(dailyCandles,'PD','#60a5fa'); add(weeklyCandles,'PW','#c084fc'); add(monthlyCandles,'PM','#f472b6');
    return { e9: ema(allCloses,9), s9: sma(allCloses,9), e20: ema(allCloses,20), e50: ema(allCloses,50), e200: ema(allCloses,200), fib, fvg: fvg(candles), pivots: pivots(dailyCandles), sr: swingLevels(candles), periods };
  }, [candles, allCloses, dailyCandles, weeklyCandles, monthlyCandles]);

  const commitPan = useCallback((translationX: number, translationY: number) => {
    const slot = plotWidth / safeCount;
    const shift = Math.round(translationX / Math.max(slot, 1));
    setStartIndex(current => clamp(current - shift, 0, Math.max(0, candles.length - safeCount)));
    const visibleRows = candles.slice(clamp(startIndex, 0, Math.max(0, candles.length - safeCount)), clamp(startIndex, 0, Math.max(0, candles.length - safeCount)) + safeCount);
    const hi = visibleRows.length ? Math.max(...visibleRows.map(c => c.high)) : 1;
    const lo = visibleRows.length ? Math.min(...visibleRows.map(c => c.low)) : 0;
    const center = (hi + lo) / 2;
    const span = Math.max((hi - lo) / yZoom, Math.abs(center) * 0.00001, 0.000001);
    setPriceOffset(current => current + (translationY / Math.max(1, plotHeight)) * span * 1.12);
    dragX.set(0);
    dragY.set(0);
  }, [plotWidth, plotHeight, safeCount, candles, startIndex, yZoom, dragX, dragY]);
  const commitPinch = useCallback((scale: number) => {
    const next = clamp(Math.round(safeCount / scale), 20, Math.max(20, Math.min(180, candles.length)));
    const center = safeStart + Math.floor(safeCount / 2);
    setVisibleCount(next);
    setStartIndex(clamp(center - Math.floor(next / 2), 0, Math.max(0, candles.length - next)));
    pinchScale.set(1);
  }, [safeCount, safeStart, candles.length, pinchScale]);
  const minRaw = rows.length ? Math.min(...rows.map(c => c.low)) : 0;
  const maxRaw = rows.length ? Math.max(...rows.map(c => c.high)) : 1;
  const centerPrice = (minRaw + maxRaw) / 2;
  const baseRange = Math.max(maxRaw - minRaw, Math.abs(centerPrice) * 0.00001, 0.000001);
  const range = baseRange / yZoom;
  const min = centerPrice + priceOffset - range / 2, max = centerPrice + priceOffset + range / 2;
  const pad = range * 0.06;
  const y = (value: number) => top + ((max + pad - value) / (range + pad * 2)) * plotHeight;
  const updateCrosshair = useCallback((x: number, touchY: number) => {
    const local = clamp(Math.floor((x / Math.max(1, plotWidth)) * safeCount), 0, safeCount - 1);
    const price = max + pad - ((touchY - top) / Math.max(1, plotHeight)) * (range + pad * 2);
    setCrosshair({ index: safeStart + local, price });
  }, [plotWidth, safeCount, safeStart, max, pad, top, plotHeight, range]);
  const pan = Gesture.Pan().maxPointers(1).minDistance(3)
    .onUpdate(e => { dragX.set(e.translationX); dragY.set(e.translationY); })
    .onEnd(e => { scheduleOnRN(commitPan, e.translationX, e.translationY); });
  const pinch = Gesture.Pinch()
    .onUpdate(e => { pinchScale.set(clamp(e.scale, 0.55, 2.4)); })
    .onEnd(e => { scheduleOnRN(commitPinch, e.scale); });
  const hold = Gesture.LongPress().minDuration(260).onStart(e => { scheduleOnRN(updateCrosshair, e.x, e.y); });
  const clearCrosshair = Gesture.Tap().numberOfTaps(1).maxDuration(180).onEnd(() => { scheduleOnRN(setCrosshair, null); });
  const doubleTap = Gesture.Tap().numberOfTaps(2).onEnd(() => {
    scheduleOnRN(setVisibleCount, 64);
    scheduleOnRN(setStartIndex, Math.max(0, candles.length - 64));
    scheduleOnRN(setYZoom, 1);
    scheduleOnRN(setPriceOffset, 0);
    scheduleOnRN(setCrosshair, null);
  });
  const chartGestures = Gesture.Simultaneous(pan, pinch, hold, Gesture.Exclusive(doubleTap, clearCrosshair));
  const motionStyle = useAnimatedStyle(() => ({ transform: [{ translateX: dragX.get() }, { translateY: dragY.get() }, { scaleX: pinchScale.get() }] }));
  const slot = plotWidth / safeCount;
  const body = Math.max(2, Math.min(12, slot * 0.62));
  const decimals = Math.min(7, Math.max(2, Math.ceil(-Math.log10((range + pad * 2) / 5)) + 1));
  const maxVol = Math.max(1, ...rows.map(c => Number(c.volume || 0)));
  const formatPrice = (v: number) => v.toLocaleString(undefined, { maximumFractionDigits: decimals });
  const lineNodes = (points: Point[], color: string, key: string) => points.map((p,i) => {
    const q = points[i-1];
    if (!q || p.index !== q.index+1 || p.index < safeStart || p.index >= safeStart+safeCount || q.index < safeStart) return null;
    return <Line key={key+i} x1={left+slot*(q.index-safeStart)+slot/2} y1={y(q.value)} x2={left+slot*(p.index-safeStart)+slot/2} y2={y(p.value)} stroke={color} strokeWidth={1.7}/>;
  });
  const activeLevels = [...(visible.levels ? levels : []), ...(visible.fib ? indicators.fib : []), ...(visible.pivots ? indicators.pivots : []), ...(visible.sr ? indicators.sr : []), ...(visible.periods ? indicators.periods : [])];
  const levelNodes = activeLevels.filter(v => v.price >= min-pad && v.price <= max+pad).map((item,i) => {
    const yy = y(item.price);
    return <React.Fragment key={item.label+'-'+i}><Line x1={left} y1={yy} x2={left+plotWidth} y2={yy} stroke={item.color} strokeWidth={1} strokeDasharray="5 5" opacity={0.75}/><SvgText x={left+plotWidth+4} y={yy-2} fill={item.color} fontSize="8">{item.label}</SvgText></React.Fragment>;
  });
  const selected = crosshair ? candles[crosshair.index] : null;
  const toggle = (key: keyof typeof visible, label: string) => <Pressable key={key} onPress={() => setVisible(v => ({ ...v, [key]: !v[key] }))} style={{ paddingHorizontal:9,paddingVertical:7,borderRadius:8,borderWidth:1,borderColor:visible[key]?'#267aa5':C.grid,backgroundColor:visible[key]?'#102d43':C.bg }}><Text style={{ color:visible[key]?'#38bdf8':C.text,fontSize:10,fontWeight:'800' }}>{label}</Text></Pressable>;
  const zoomBy = (factor: number) => {
    const next = clamp(Math.round(safeCount / factor), 20, Math.max(20, Math.min(180, candles.length)));
    const center = safeStart + Math.floor(safeCount/2);
    setVisibleCount(next); setStartIndex(clamp(center-Math.floor(next/2),0,Math.max(0,candles.length-next)));
  };
  if (!candles.length) return <View style={{ height:chartHeight,alignItems:'center',justifyContent:'center' }}><Text style={{ color:C.text }}>No candle data available for this instrument and timeframe.</Text></View>;

  return <GestureHandlerRootView style={{ width:'100%' }} onLayout={e => setViewportWidth(Math.max(280,e.nativeEvent.layout.width))}>
    <View style={{ flexDirection:'row',alignItems:'center',justifyContent:'space-between',marginBottom:8 }}>
      <View><Text style={{ color:C.text,fontSize:10,fontWeight:'900' }}>DXB PRICE ACTION · {candles.length} BARS</Text><Text style={{ color:C.text,fontSize:9,marginTop:3 }}>Drag anywhere X/Y · Pinch zoom · Hold crosshair</Text></View>
      <View style={{ flexDirection:'row',gap:6 }}>
        <Pressable onPress={() => zoomBy(1.25)} style={{ paddingHorizontal:11,paddingVertical:7,backgroundColor:'#1a2b40',borderRadius:7 }}><Text style={{ color:C.text,fontSize:15 }}>＋</Text></Pressable>
        <Pressable onPress={() => zoomBy(0.8)} style={{ paddingHorizontal:11,paddingVertical:7,backgroundColor:'#1a2b40',borderRadius:7 }}><Text style={{ color:C.text,fontSize:9,fontWeight:'800' }}>－</Text></Pressable>
        <Pressable onPress={() => setSettingsOpen(value => !value)} style={{ paddingHorizontal:9,paddingVertical:8,backgroundColor:settingsOpen?'#123b56':'#1a2b40',borderRadius:7,borderWidth:1,borderColor:settingsOpen?'#267aa5':C.grid }}><Text style={{ color:'#7dd3fc',fontSize:9,fontWeight:'900' }}>CHART SETTINGS</Text></Pressable>
        <Pressable onPress={() => { setVisibleCount(64);setStartIndex(Math.max(0,candles.length-64));setYZoom(1);setPriceOffset(0);setCrosshair(null); }} style={{ paddingHorizontal:9,paddingVertical:8,backgroundColor:'#1a2b40',borderRadius:7 }}><Text style={{ color:C.text,fontSize:9,fontWeight:'800' }}>RESET</Text></Pressable>
      </View>
    </View>
    {settingsOpen && <View style={{ padding:10,backgroundColor:'#0b1b2c',borderWidth:1,borderColor:'#267aa5',borderRadius:10,marginBottom:8,gap:8 }}>
      <View style={{ flexDirection:'row',alignItems:'center',justifyContent:'space-between' }}><Text style={{ color:C.text,fontSize:11,fontWeight:'900' }}>CHART STYLE</Text><View style={{ flexDirection:'row',gap:6 }}><Pressable onPress={() => setChartType('candles')} style={{ paddingHorizontal:11,paddingVertical:7,borderRadius:7,borderWidth:1,borderColor:chartType==='candles'?'#267aa5':C.grid,backgroundColor:chartType==='candles'?'#102d43':C.bg }}><Text style={{ color:chartType==='candles'?'#7dd3fc':C.text,fontSize:10,fontWeight:'800' }}>CANDLES</Text></Pressable><Pressable onPress={() => setChartType('line')} style={{ paddingHorizontal:11,paddingVertical:7,borderRadius:7,borderWidth:1,borderColor:chartType==='line'?'#267aa5':C.grid,backgroundColor:chartType==='line'?'#102d43':C.bg }}><Text style={{ color:chartType==='line'?'#7dd3fc':C.text,fontSize:10,fontWeight:'800' }}>LINE</Text></Pressable></View></View>
      <View style={{ flexDirection:'row',alignItems:'center',justifyContent:'space-between' }}><Text style={{ color:C.text,fontSize:11,fontWeight:'900' }}>INDICATORS & OVERLAYS</Text><Pressable onPress={() => setVisible({ ema9:true,sma9:true,ema20:false,ema50:false,ema200:false,fib:false,fvg:false,pivots:false,sr:false,periods:false,volume:true,levels:false })}><Text style={{ color:'#7dd3fc',fontSize:10,fontWeight:'800' }}>RESET DEFAULTS</Text></Pressable></View>
      <View style={{ flexDirection:'row',flexWrap:'wrap',gap:6 }}>
        {toggle('ema9','EMA 9')}{toggle('sma9','SMA 9')}{toggle('ema20','EMA 20')}{toggle('ema50','EMA 50')}{toggle('ema200','EMA 200')}{toggle('fib','FIB')}{toggle('fvg','FVG')}{toggle('pivots','PIVOTS')}{toggle('sr','S/R')}{toggle('periods','D/W/M')}{toggle('levels','TRADE LEVELS')}{toggle('volume','VOLUME')}
      </View>
      <Text style={{ color:C.text,fontSize:9 }}>Selections are saved on this device and restored when the chart is reopened.</Text>
    </View>}
    {!!selected && <View style={{ flexDirection:'row',flexWrap:'wrap',gap:10,padding:9,backgroundColor:'#0b1b2c',borderRadius:8,marginBottom:7 }}>
      <Text style={{ color:C.text,fontSize:10,fontWeight:'900' }}>{new Date(selected.timestamp*1000).toLocaleString()}</Text>
      <Text style={{ color:C.up,fontSize:10 }}>O {formatPrice(selected.open)}</Text><Text style={{ color:C.up,fontSize:10 }}>H {formatPrice(selected.high)}</Text><Text style={{ color:C.down,fontSize:10 }}>L {formatPrice(selected.low)}</Text><Text style={{ color:C.text,fontSize:10 }}>C {formatPrice(selected.close)}</Text>
      <Pressable onPress={() => setCrosshair(null)}><Text style={{ color:'#7dd3fc',fontSize:10 }}>CLOSE ×</Text></Pressable>
    </View>}
    <GestureDetector gesture={chartGestures}>
      <Animated.View style={[{ flexDirection:'row',height:chartHeight,backgroundColor:C.bg,overflow:'hidden',borderRadius:8 },motionStyle]} onLayout={e => setViewportWidth(Math.max(280,e.nativeEvent.layout.width))}>
        <View style={{ width:plotWidth+left,height:chartHeight }}>
          <Svg width={plotWidth+left} height={chartHeight}>
            {Array.from({length:6},(_,i)=>{ const value=max+pad-(range+pad*2)*i/5, yy=y(value);return <React.Fragment key={'g'+i}><Line x1={left} y1={yy} x2={left+plotWidth} y2={yy} stroke={C.grid} strokeDasharray="3 5"/><SvgText x={left+3} y={yy-3} fill={C.text} fontSize="7">{''}</SvgText></React.Fragment>; })}
            {visible.fvg && indicators.fvg.map((z,i)=>{ if(z.start<safeStart||z.start>=safeStart+safeCount)return null;const x=left+slot*(z.start-safeStart);return <Rect key={'fvg'+i} x={x} y={y(z.high)} width={Math.max(2,left+plotWidth-x)} height={Math.max(2,y(z.low)-y(z.high))} fill={z.bullish?C.up:C.down} opacity={0.14} stroke={z.bullish?C.up:C.down}/>; })}
            {levelNodes}
            {visible.ema9 && lineNodes(indicators.e9,'#a78bfa','e9')}{visible.sma9 && lineNodes(indicators.s9,'#f59e0b','s9')}{visible.ema20 && lineNodes(indicators.e20,C.ema20,'e20')}{visible.ema50 && lineNodes(indicators.e50,C.ema50,'e50')}{visible.ema200 && lineNodes(indicators.e200,C.ema200,'e200')}
            {chartType==='candles' ? rows.map((c,i)=>{const x=left+slot*i+slot/2,up=c.close>=c.open,color=up?C.up:C.down,yOpen=y(c.open),yClose=y(c.close),vol=(Number(c.volume||0)/maxVol)*volumeHeight;return <React.Fragment key={String(c.timestamp)+'-'+i}><Line x1={x} y1={y(c.high)} x2={x} y2={y(c.low)} stroke={color} strokeWidth={1.2}/><Rect x={x-body/2} y={Math.min(yOpen,yClose)} width={body} height={Math.max(1.5,Math.abs(yOpen-yClose))} fill={color} rx={0.7}/>{visible.volume&&<Rect x={x-body/2} y={chartHeight-bottom-vol} width={body} height={vol} fill={color} opacity={0.42}/>}</React.Fragment>;}) : <>{rows.slice(1).map((c,i)=>{const previous=rows[i],x1=left+slot*i+slot/2,x2=left+slot*(i+1)+slot/2;return <Line key={'line-'+c.timestamp} x1={x1} y1={y(previous.close)} x2={x2} y2={y(c.close)} stroke="#38bdf8" strokeWidth={2.2}/>;})}{visible.volume&&rows.map((c,i)=>{const x=left+slot*i+slot/2,vol=(Number(c.volume||0)/maxVol)*volumeHeight;return <Rect key={'line-vol-'+c.timestamp} x={x-body/2} y={chartHeight-bottom-vol} width={body} height={vol} fill="#38bdf8" opacity={0.3}/>;})}</>}
            {crosshair!==null&&crosshair.index>=safeStart&&crosshair.index<safeStart+safeCount&&(()=>{const i=crosshair.index-safeStart,x=left+slot*i+slot/2,yy=y(crosshair.price);return <><Line x1={x} y1={top} x2={x} y2={chartHeight-bottom} stroke="#dbeafe" strokeDasharray="4 4"/><Line x1={left} y1={yy} x2={left+plotWidth} y2={yy} stroke="#dbeafe" strokeDasharray="4 4"/><Rect x={Math.max(left,x-2)} y={top} width={4} height={chartHeight-top-bottom} fill="#dbeafe" opacity={0.12}/></>;})()}
            {[0,Math.floor(rows.length/3),Math.floor(rows.length*2/3),rows.length-1].map(i=>{const c=rows[i];if(!c)return null;return <SvgText key={'t'+i} x={left+slot*i+slot/2} y={chartHeight-8} fill={C.text} fontSize="8" textAnchor="middle">{new Date(c.timestamp*1000).toLocaleDateString([],{month:'short',day:'numeric'})}</SvgText>;})}
          </Svg>
        </View>
        <View style={{ width:right,height:chartHeight,borderLeftWidth:1,borderColor:C.grid,justifyContent:'space-between',paddingVertical:top-2 }}>
          {Array.from({length:6},(_,i)=>{const value=max+pad-(range+pad*2)*i/5;return <Text key={'p'+i} style={{ color:C.text,fontSize:9,textAlign:'center' }}>{formatPrice(value)}</Text>;})}
          <Text style={{ color:'#7dd3fc',fontSize:8,textAlign:'center' }}>DRAG CHART</Text>
        </View>
      </Animated.View>
    </GestureDetector>
    <View style={{ flexDirection:'row',justifyContent:'space-between',marginTop:7 }}>
      <Text style={{ color:C.text,fontSize:9 }}>Bars {safeStart+1}–{Math.min(candles.length,safeStart+safeCount)} of {candles.length}</Text>
      <Text style={{ color:C.text,fontSize:9 }}>Price scale {yZoom.toFixed(2)}× · Double-tap reset</Text>
    </View>
  </GestureHandlerRootView>;
}
