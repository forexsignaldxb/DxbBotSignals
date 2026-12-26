import React, { useMemo, useState } from 'react';
import { ScrollView, Text, View, useWindowDimensions } from 'react-native';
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

type Props = {
  candles: ChartCandle[];
  height?: number;
  levels?: ChartLevel[];
};

const COLORS = {
  grid: '#24364b',
  text: '#91a5bb',
  up: '#34d399',
  down: '#fb7185',
  background: '#0b1727',
};

export default function CandlestickChart({ candles, height = 280, levels = [] }: Props) {
  const { width: screenWidth } = useWindowDimensions();
  const [containerWidth, setContainerWidth] = useState(Math.max(260, screenWidth - 64));
  const chartWidth = Math.max(containerWidth, candles.length * 12 + 52);
  const chartHeight = height;
  const left = 8;
  const right = 94;
  const top = 14;
  const bottom = 26;
  const plotWidth = chartWidth - left - right;
  const plotHeight = chartHeight - top - bottom;

  const values = useMemo(() => {
    if (!candles.length) return { min: 0, max: 1, range: 1 };
    const lows = candles.map((c) => Number(c.low)).filter(Number.isFinite);
    const highs = candles.map((c) => Number(c.high)).filter(Number.isFinite);
    const overlayPrices = levels.map((item) => Number(item.price)).filter(Number.isFinite);
    const min = Math.min(...lows, ...overlayPrices);
    const max = Math.max(...highs, ...overlayPrices);
    const padding = Math.max((max - min) * 0.08, Math.abs(max) * 0.00001, 0.000001);
    return { min: min - padding, max: max + padding, range: max - min + padding * 2 };
  }, [candles, levels]);

  if (!candles.length) {
    return <View style={{ height, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: COLORS.text }}>No candle data available for this instrument and timeframe.</Text></View>;
  }

  const y = (price: number) => top + ((values.max - price) / values.range) * plotHeight;
  const slot = plotWidth / candles.length;
  const bodyWidth = Math.max(3, Math.min(9, slot * 0.62));
  const decimals = Math.min(6, Math.max(2, Math.ceil(-Math.log10(values.range / 5)) + 1));

  return (
    <View onLayout={(event) => setContainerWidth(Math.max(260, event.nativeEvent.layout.width))}>
      <ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={{ minWidth: containerWidth }}>
        <Svg width={chartWidth} height={chartHeight} style={{ backgroundColor: COLORS.background }}>
          {Array.from({ length: 5 }, (_, index) => {
            const price = values.max - (values.range * index) / 4;
            const yy = y(price);
            return (
              <React.Fragment key={'grid-' + index}>
                <Line x1={left} y1={yy} x2={chartWidth - right + 3} y2={yy} stroke={COLORS.grid} strokeDasharray="3 4" />
                <SvgText x={chartWidth - right + 7} y={yy + 4} fill={COLORS.text} fontSize="9">{price.toFixed(decimals)}</SvgText>
              </React.Fragment>
            );
          })}
          {levels.filter((item) => Number.isFinite(Number(item.price))).map((item, index) => {
            const yy = y(Number(item.price));
            return (
              <React.Fragment key={'level-' + item.label + '-' + index}>
                <Line x1={left} y1={yy} x2={chartWidth - right + 2} y2={yy}
                  stroke={item.color} strokeWidth={1.2} strokeDasharray="5 4" />
                <SvgText x={chartWidth - right + 6} y={yy - 3} fill={item.color} fontSize="8">
                  {item.label + ' ' + Number(item.price).toFixed(decimals)}
                </SvgText>
              </React.Fragment>
            );
          })}
          {candles.map((candle, index) => {
            const x = left + slot * index + slot / 2;
            const rising = candle.close >= candle.open;
            const color = rising ? COLORS.up : COLORS.down;
            const bodyTop = Math.min(y(candle.open), y(candle.close));
            const bodyHeight = Math.max(1.5, Math.abs(y(candle.open) - y(candle.close)));
            return (
              <React.Fragment key={String(candle.timestamp) + '-' + index}>
                <Line x1={x} y1={y(candle.high)} x2={x} y2={y(candle.low)} stroke={color} strokeWidth={1.2} />
                <Rect x={x - bodyWidth / 2} y={bodyTop} width={bodyWidth} height={bodyHeight} fill={color} rx={0.6} />
              </React.Fragment>
            );
          })}
          {[0, Math.floor(candles.length / 2), candles.length - 1].map((index) => {
            const candle = candles[index];
            if (!candle) return null;
            const label = new Date(candle.timestamp * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            return <SvgText key={'time-' + index} x={left + slot * index + slot / 2} y={chartHeight - 7} fill={COLORS.text} fontSize="9" textAnchor="middle">{label}</SvgText>;
          })}
        </Svg>
      </ScrollView>
    </View>
  );
}
