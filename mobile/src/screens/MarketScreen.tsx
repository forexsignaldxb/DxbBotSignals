import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, TextInput, View } from 'react-native';
import type { Session } from '@supabase/supabase-js';
import { apiGet, Instrument, Quote } from '../lib/api';

const C = { bg: '#07111f', card: '#101d2e', card2: '#0b1727', line: '#24364b', text: '#edf5ff', muted: '#91a5bb', blue: '#38bdf8', green: '#34d399', amber: '#fbbf24' };
const money = (value: unknown, digits = 5) => {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: digits }) : '—';
};
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
type Props = { instruments: Instrument[]; session: Session; onSelect: (symbol: string) => void };

export default function MarketScreen({ instruments, session, onSelect }: Props) {
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [loading, setLoading] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null);
  const loadingRef = useRef(false);

  const refresh = useCallback(async () => {
    if (!instruments.length || loadingRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    const next: Record<string, Quote> = {};
    const failed: Record<string, string> = {};
    try {
      // Four requests per batch with a pause keeps REST traffic rate-limited.
      for (let i = 0; i < instruments.length; i += 4) {
        const batch = instruments.slice(i, i + 4);
        await Promise.all(batch.map(async (item) => {
          try {
            next[item.symbol] = await apiGet<Quote>('/v1/market/siftingio/quote?symbol=' + encodeURIComponent(item.symbol), session.access_token);
          } catch (e: any) {
            failed[item.symbol] = e?.message || 'Quote unavailable';
          }
        }));
        if (i + 4 < instruments.length) await delay(4000);
      }
      setQuotes((old) => ({ ...old, ...next }));
      setErrors(failed);
      setLastRefresh(new Date());
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [instruments, session.access_token]);

  useEffect(() => { refresh(); }, [refresh]);

  const filtered = useMemo(() => instruments.filter((item) => {
    const cat = (item.category || '').toLowerCase();
    const matchesCategory = category === 'All' || (category === 'Forex' ? cat.includes('forex') : category === 'Crypto' ? cat.includes('crypto') : cat.includes('metal') || cat.includes('gold') || cat.includes('silver'));
    const term = search.trim().toLowerCase();
    return matchesCategory && (!term || item.symbol.toLowerCase().includes(term) || (item.display_name || '').toLowerCase().includes(term));
  }), [instruments, category, search]);

  const renderItem = ({ item }: { item: Instrument }) => {
    const quote = quotes[item.symbol];
    return <Pressable onPress={() => onSelect(item.symbol)} style={{ backgroundColor: C.card, borderColor: C.line, borderWidth: 1, borderRadius: 13, padding: 12, marginBottom: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.text, fontSize: 14, fontWeight: '900' }}>{item.symbol}</Text>
          <Text style={{ color: C.muted, fontSize: 10, marginTop: 3 }}>{item.display_name || item.category || 'Instrument'}</Text>
        </View>
        <Text style={{ color: quote ? (quote.cached ? C.amber : C.green) : C.muted, fontSize: 9, fontWeight: '900' }}>{quote ? (quote.cached ? 'CACHED' : 'QUOTE READY') : loading ? 'LOADING' : 'NO QUOTE'}</Text>
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
        <View style={{ flex: 1 }}><Text style={{ color: C.muted, fontSize: 9, fontWeight: '800' }}>BID</Text><Text style={{ color: C.text, fontSize: 14, fontWeight: '900', marginTop: 3 }}>{quote ? money(quote.bid) : '—'}</Text></View>
        <View style={{ flex: 1 }}><Text style={{ color: C.muted, fontSize: 9, fontWeight: '800' }}>ASK</Text><Text style={{ color: C.blue, fontSize: 14, fontWeight: '900', marginTop: 3 }}>{quote ? money(quote.ask) : '—'}</Text></View>
        <View style={{ flex: 1 }}><Text style={{ color: C.muted, fontSize: 9, fontWeight: '800' }}>SPREAD</Text><Text style={{ color: C.text, fontSize: 14, fontWeight: '900', marginTop: 3 }}>{quote ? money(quote.spread, 8) : '—'}</Text></View>
      </View>
      {quote?.updated_at ? <Text style={{ color: C.muted, fontSize: 9, marginTop: 9 }}>Updated {new Date(quote.updated_at).toLocaleTimeString()} · {quote.provider || 'SiftingIO reference'}</Text> : null}
      {errors[item.symbol] ? <Text style={{ color: C.amber, fontSize: 10, marginTop: 7 }}>{errors[item.symbol]}</Text> : null}
    </Pressable>;
  };

  return <View style={{ flex: 1, backgroundColor: C.bg }}>
    <View style={{ padding: 16, paddingBottom: 10, gap: 11 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.text, fontSize: 23, fontWeight: '900' }}>Live Market</Text>
          <Text style={{ color: C.muted, fontSize: 11, marginTop: 4 }}>All supported Forex, Crypto, Gold and Silver instruments</Text>
        </View>
        <Pressable onPress={refresh} disabled={loading || !instruments.length} style={{ backgroundColor: '#10304a', borderColor: '#246087', borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, opacity: loading ? 0.55 : 1 }}>
          <Text style={{ color: C.blue, fontSize: 11, fontWeight: '900' }}>{loading ? 'LOADING…' : '↻ REFRESH'}</Text>
        </Pressable>
      </View>
      <TextInput value={search} onChangeText={setSearch} placeholder="Search symbol or instrument…" placeholderTextColor="#60758b" style={{ color: C.text, backgroundColor: C.card2, borderColor: C.line, borderWidth: 1, borderRadius: 11, paddingHorizontal: 13, paddingVertical: 11, fontSize: 13 }}/>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
        {['All', 'Forex', 'Crypto', 'Precious Metals'].map((value) => <Pressable key={value} onPress={() => setCategory(value)} style={{ paddingHorizontal: 11, paddingVertical: 8, borderRadius: 9, borderWidth: 1, borderColor: category === value ? '#1673a5' : C.line, backgroundColor: category === value ? '#102d43' : C.card2 }}>
          <Text style={{ color: category === value ? C.blue : C.muted, fontSize: 10, fontWeight: '800' }}>{value}</Text>
        </Pressable>)}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ color: C.muted, fontSize: 9, fontWeight: '900' }}>{filtered.length} INSTRUMENTS</Text>
        <Text style={{ color: C.muted, fontSize: 9 }}>{lastRefresh ? 'Updated ' + lastRefresh.toLocaleTimeString() : 'Waiting for quotes'}</Text>
      </View>
      <View style={{ backgroundColor: '#211e14', borderColor: '#6b5424', borderWidth: 1, borderRadius: 9, padding: 9 }}>
        <Text style={{ color: C.amber, fontSize: 10, lineHeight: 15 }}>SiftingIO reference quotes use REST requests, not tick-by-tick streaming. Tap Refresh to request the full directory. Broker-executable prices require a connected MT5 bridge and a separate broker quote feed.</Text>
      </View>
      {loading ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><ActivityIndicator color={C.blue}/><Text style={{ color: C.muted, fontSize: 10 }}>Loading quotes in rate-limited batches…</Text></View> : null}
    </View>
    <FlatList data={filtered} keyExtractor={(item) => item.symbol} renderItem={renderItem} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }} ListEmptyComponent={<Text style={{ color: C.muted, padding: 20 }}>No instruments match your search.</Text>}/>
  </View>;
}
