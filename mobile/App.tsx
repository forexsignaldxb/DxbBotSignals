import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, Modal, Pressable, RefreshControl, SafeAreaView, Switch,
  ScrollView, StatusBar, StyleSheet, Text, TextInput, View,
} from 'react-native';
import type { Session } from '@supabase/supabase-js';
import { apiGet, apiRequest } from './src/lib/api';
import { supabase, supabaseConfigured } from './src/lib/supabase';
import CandlestickChart from './src/components/CandlestickChart';
import * as Notifications from 'expo-notifications';
import { loadPushPreferences, registerPushDevice, savePushPreferences, sendPushTest, type PushPreferences } from './src/lib/push';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

type Tab = 'Market Watch' | 'Positions' | 'Signals' | 'Charts' | 'Settings';
type Profile = { id: string; email?: string; full_name?: string; role?: string; account_status?: string };
type Subscription = { expires_at: string; plans?: { name?: string; code?: string } };
type Candle = { timestamp: number; open: number; high: number; low: number; close: number; volume?: number };
type Quote = { symbol: string; bid: number; ask: number; spread: number; updated_at?: string; provider?: string };

type ManualPosition = {
  id: string; symbol: string; direction: 'BUY' | 'SELL'; entry_price: number;
  volume: number; contract_size: number; stop_loss?: number | null; take_profit?: number | null;
  status: 'OPEN' | 'CLOSED'; close_price?: number | null; closed_at?: string | null;
  notes?: string; created_at: string;
};
type PositionForm = { symbol: string; direction: 'BUY' | 'SELL'; entry_price: string; volume: string; contract_size: string; stop_loss: string; take_profit: string; notes: string };
function positionContractSize(symbol: string) {
  const code = symbol.toUpperCase();
  if (code.startsWith('XAU')) return 100;
  if (code.startsWith('XAG')) return 5000;
  if (/^(BTC|ETH|XRP|SOL|ADA|DOGE|LTC|BCH|DOT|AVAX|LINK|BNB)/.test(code)) return 1;
  if (/^[A-Z]{6}$/.test(code)) return 100000;
  return 1;
}
function positionCurrency(symbol: string) {
  const code = symbol.toUpperCase().replace(/[^A-Z]/g, '');
  return code.length >= 6 ? code.slice(-3) : 'QUOTE';
}
function positionPnl(position: ManualPosition, exit: number) {
  const sign = position.direction === 'BUY' ? 1 : -1;
  return (exit - Number(position.entry_price)) * sign * Number(position.volume) * Number(position.contract_size);
}

type Signal = {
  id: string; symbol: string; direction: 'BUY' | 'SELL'; timeframe: string;
  entry_price: number; stop_loss: number; take_profit: number;
  status: 'ACTIVE' | 'TP_HIT' | 'SL_HIT' | 'CLOSED' | 'CANCELLED' | 'EXPIRED';
  created_at: string; updated_at?: string;
};
const C = { bg: '#07111f', card: '#101d2e', card2: '#0b1727', line: '#24364b', text: '#edf5ff', muted: '#91a5bb', blue: '#38bdf8', green: '#34d399', red: '#fb7185', amber: '#fbbf24' };
const SYMBOLS = ['EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'USDCAD', 'XAUUSD', 'XAGUSD', 'BTCUSD', 'ETHUSD', 'SOLUSD'];
const TIMEFRAMES = ['M1', 'M3', 'M5', 'M10', 'M15', 'M30', 'H1', 'H2', 'H4', 'D1', 'W1', 'MN1'];
const MARKET_CATEGORIES = ['All', 'Forex', 'Commodities', 'Metals', 'Indices', 'Crypto', 'Stocks', 'Unclassified'];
function classifyMarketSymbol(symbol: string) {
  const raw = String(symbol || '').toUpperCase();
  const base = raw.replace(/\.(A|M|R|Z)$/i, '').replace(/m$/i, '');
  if (/^(XAU|XAG)/.test(base) || /GOLD|SILVER/.test(base)) return 'Metals';
  if (/^(BTC|XBT|ETH|XRP|SOL|ADA|DOGE|LTC|BCH|DOT|AVAX|LINK|BNB|TON|SHIB|ETC|NEAR|ATOM|UNI|APT|FIL|ICP|SUI)/.test(base)) return 'Crypto';
  if (/^(USOIL|UKOIL|XNG|NATGAS|BRENT|WTI)/.test(base)) return 'Commodities';
  if (/^(US30|US500|USTEC|NAS100|SPX500|UK100|GER40|DE40|FRA40|JP225|HK50|AUS200|EU50)/.test(base)) return 'Indices';
  if (/^[A-Z]{6}$/.test(base)) return 'Forex';
  return 'Unclassified';
}
const API_SIGNALS_PATH = '/v1/signals/exness';

function fmt(value: unknown, digits = 5) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: digits }) : '—';
}
function Panel({ children, style }: { children: React.ReactNode; style?: any }) {
  return <View style={[s.panel, style]}>{children}</View>;
}
function Pill({ children, color = C.blue }: { children: React.ReactNode; color?: string }) {
  return <View style={[s.pill, { borderColor: color + '66', backgroundColor: color + '16' }]}><Text style={{ color, fontSize: 10, fontWeight: '900' }}>{children}</Text></View>;
}
function Button({ label, onPress, secondary = false, disabled = false }: { label: string; onPress: () => void; secondary?: boolean; disabled?: boolean }) {
  return <Pressable disabled={disabled} onPress={onPress} style={[s.button, secondary && s.buttonSecondary, disabled && { opacity: .5 }]}><Text style={[s.buttonText, secondary && { color: C.text }]}>{label}</Text></Pressable>;
}
function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} style={[s.chip, selected && s.chipActive]}><Text style={{ color: selected ? C.blue : C.muted, fontSize: 11, fontWeight: '800' }}>{label}</Text></Pressable>;
}
function Field({ label, value, onChangeText, placeholder, secureTextEntry, keyboardType }: any) {
  return <View style={{ gap: 7, marginBottom: 14 }}><Text style={s.label}>{label}</Text><TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor="#60758b" secureTextEntry={secureTextEntry} keyboardType={keyboardType} autoCapitalize="none" style={s.input}/></View>;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState<Tab>('Market Watch');
  const [marketSnapshot, setMarketSnapshot] = useState<any>(null);
  const [marketCatalogue, setMarketCatalogue] = useState<any>(null);
  const [marketLoading, setMarketLoading] = useState(false);
  const [catalogueLoading, setCatalogueLoading] = useState(false);
  const [marketError, setMarketError] = useState('');
  const [catalogueError, setCatalogueError] = useState('');
  const [marketCategory, setMarketCategory] = useState('All');
  const [marketSearch, setMarketSearch] = useState('');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [symbol, setSymbol] = useState('EURUSD');
  const [timeframe, setTimeframe] = useState('M15');
  const [quote, setQuote] = useState<Quote | null>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [dailyCandles, setDailyCandles] = useState<Candle[]>([]);
  const [weeklyCandles, setWeeklyCandles] = useState<Candle[]>([]);
  const [monthlyCandles, setMonthlyCandles] = useState<Candle[]>([]);

  const [positions, setPositions] = useState<ManualPosition[]>([]);
  const [positionQuotes, setPositionQuotes] = useState<Record<string, Quote & { error?: string }>>({});
  const [positionsLoading, setPositionsLoading] = useState(false);
  const [positionSaving, setPositionSaving] = useState(false);
  const [positionFilter, setPositionFilter] = useState<'OPEN' | 'CLOSED'>('OPEN');
  const [editingPositionId, setEditingPositionId] = useState<string | null>(null);
  const [positionForm, setPositionForm] = useState<PositionForm>({ symbol: 'XAUUSD', direction: 'BUY', entry_price: '', volume: '0.01', contract_size: '100', stop_loss: '', take_profit: '', notes: '' });

  const [signals, setSignals] = useState<Signal[]>([]);
  const [selectedSignal, setSelectedSignal] = useState<Signal | null>(null);
  const [signalFilter, setSignalFilter] = useState<'ACTIVE' | 'HISTORY'>('ACTIVE');
  const [signalUnavailable, setSignalUnavailable] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [chartExpanded, setChartExpanded] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [highlightedSignalId, setHighlightedSignalId] = useState<string | null>(null);
  const [pushPreferences, setPushPreferences] = useState<PushPreferences>({ new_signal: true, entry_reached: true, tp1_reached: true, sl_reached: true });

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session)).finally(() => setAuthReady(true));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener.subscription.unsubscribe();
  }, []);

  const loadProfile = useCallback(async (active: Session) => {
    const uid = active.user.id;
    const p = await supabase.from('profiles').select('id,email,full_name,role,account_status').eq('id', uid).maybeSingle();
    if (p.error) throw p.error;
    if (!p.data || p.data.role !== 'admin') {
      await supabase.auth.signOut();
      setProfile(null);
      setSubscription(null);
      throw new Error('This is a private, single-owner workspace. This account is not authorized.');
    }
    setProfile(p.data as Profile | null);
    setSubscription(null);
  }, []);

  const loadQuote = useCallback(async (active: Session, pair: string) => {
    const data = await apiGet<Quote>('/v1/market/exness/quote?symbol=' + encodeURIComponent(pair), active.access_token);
    setQuote(data);
  }, []);

  const loadCandles = useCallback(async (active: Session, pair: string, tf: string) => {
    const apiTimeframe = tf === 'MN1' ? 'MN' : tf;
    const candleUrl = '/v1/market/exness/candles?symbol=' + encodeURIComponent(pair) + '&timeframe=';
    const request = (interval: string) => apiGet<{ candles?: Candle[] }>(candleUrl + encodeURIComponent(interval) + '&limit=300', active.access_token);
    const [chartData, dailyData, weeklyData, monthlyData] = await Promise.all([
      request(apiTimeframe),
      tf === 'D1' ? Promise.resolve(null) : request('D1'),
      tf === 'W1' ? Promise.resolve(null) : request('W1'),
      tf === 'MN1' ? Promise.resolve(null) : request('MN'),
    ]);
    const toChartTime = (rows: Candle[] = []) => rows.map((candle) => ({
      ...candle, timestamp: Math.floor(Number(candle.timestamp) / 1000),
    }));
    setCandles(toChartTime(chartData.candles || []));
    setDailyCandles(toChartTime(tf === 'D1' ? chartData.candles || [] : dailyData?.candles || []));
    setWeeklyCandles(toChartTime(tf === 'W1' ? chartData.candles || [] : weeklyData?.candles || []));
    setMonthlyCandles(toChartTime(tf === 'MN1' ? chartData.candles || [] : monthlyData?.candles || []));
  }, []);


  const loadPositions = useCallback(async (active: Session) => {
    setPositionsLoading(true);
    try {
      const data = await apiGet<{ items?: ManualPosition[] }>('/v1/positions', active.access_token);
      setPositions(data.items || []);
    } catch (error: any) {
      setNotice(error.message || 'Could not load manual positions.');
    } finally { setPositionsLoading(false); }
  }, []);

  const loadSignals = useCallback(async (active: Session) => {
    try {
      const data = await apiGet<{ items?: Signal[] }>(API_SIGNALS_PATH, active.access_token);
      setSignals(data.items || []);
      setSignalUnavailable(false);
    } catch (error: any) {
      setSignals([]);
      setSignalUnavailable(error?.message?.includes('404') || error?.message?.includes('Not Found') || error?.message?.includes('not found'));
      if (!signalUnavailable && error?.message && !/404|Not Found|not found/i.test(error.message)) setNotice(error.message);
    }
  }, [signalUnavailable]);

  useEffect(() => {
    if (!session) { setProfile(null); setSubscription(null); setSignals([]); return; }
    loadProfile(session).catch((e) => setNotice(e.message));
  }, [session, loadProfile]);

  useEffect(() => {
    if (!session || profile?.role !== 'admin') return;
    loadPushPreferences(session.access_token)
      .then(setPushPreferences)
      .catch((error) => setNotice(error.message || 'Could not load notification settings.'));
  }, [session, profile?.role]);

  useEffect(() => {
    const handleNotificationResponse = (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const data = response.notification.request.content.data as { signalId?: string; screen?: string; eventType?: string };
      setTab('Signals');
      if (data?.eventType === 'tp1_reached' || data?.eventType === 'sl_reached') setSignalFilter('HISTORY');
      else setSignalFilter('ACTIVE');
      if (data?.signalId) setHighlightedSignalId(String(data.signalId));
    };
    Notifications.getLastNotificationResponseAsync().then(handleNotificationResponse).catch(() => {});
    const subscription = Notifications.addNotificationResponseReceivedListener(handleNotificationResponse);
    return () => subscription.remove();
  }, []);

  const enablePush = async () => {
    if (!session) return;
    setPushBusy(true);
    try {
      await registerPushDevice(session.access_token);
      const preferences = await loadPushPreferences(session.access_token);
      setPushPreferences(preferences);
      setPushEnabled(true);
      setNotice('Push notifications are enabled on this device.');
    } catch (error: any) {
      setNotice(error.message || 'Could not enable push notifications.');
    } finally {
      setPushBusy(false);
    }
  };

  const changePushPreference = async (key: keyof PushPreferences, value: boolean) => {
    const next = { ...pushPreferences, [key]: value };
    setPushPreferences(next);
    if (!session || !pushEnabled) return;
    try {
      setPushPreferences(await savePushPreferences(session.access_token, next));
    } catch (error: any) {
      setPushPreferences(pushPreferences);
      setNotice(error.message || 'Could not save notification settings.');
    }
  };

  const sendTestPush = async () => {
    if (!session) return;
    setPushBusy(true);
    try {
      await sendPushTest(session.access_token);
      setNotice('Test notification accepted for delivery. Check your Android notification tray.');
    } catch (error: any) {
      setNotice(error.message || 'Test notification could not be sent.');
    } finally {
      setPushBusy(false);
    }
  };

  useEffect(() => {
    if (!session) return;
    loadQuote(session, symbol).catch((e) => { setQuote(null); setNotice(e.message || 'Exness quote unavailable'); });
    const timer = setInterval(() => loadQuote(session, symbol).catch(() => setQuote(null)), 1500);
    return () => clearInterval(timer);
  }, [session, symbol, loadQuote]);

  useEffect(() => {
    if (!session || tab !== 'Charts') return;
    loadCandles(session, symbol, timeframe).catch((e) => { setCandles([]); setNotice(e.message || 'Exness candles unavailable'); });
    const timer = setInterval(() => loadCandles(session, symbol, timeframe).catch(() => {}), 60_000);
    return () => clearInterval(timer);
  }, [session, tab, symbol, timeframe, loadCandles]);


  useEffect(() => {
    if (!session || profile?.role !== 'admin' || tab !== 'Positions') return;
    loadPositions(session);
    const timer = setInterval(() => loadPositions(session), 10000);
    return () => clearInterval(timer);
  }, [session, profile?.role, tab, loadPositions]);

  useEffect(() => {
    if (!session || tab !== 'Positions') return;
    const symbols = [...new Set(positions.filter(item => item.status === 'OPEN').map(item => item.symbol))];
    if (!symbols.length) { setPositionQuotes({}); return; }
    let mounted = true;
    const refresh = async () => {
      const results = await Promise.all(symbols.map(async pair => {
        try {
          const q = await apiGet<Quote>('/v1/market/exness/quote?symbol=' + encodeURIComponent(pair), session.access_token);
          return [pair, q] as const;
        } catch (error: any) {
          return [pair, { symbol: pair, bid: 0, ask: 0, spread: 0, error: error.message || 'Quote unavailable' }] as const;
        }
      }));
      if (mounted) setPositionQuotes(Object.fromEntries(results));
    };
    refresh();
    const timer = setInterval(refresh, 2500);
    return () => { mounted = false; clearInterval(timer); };
  }, [session, tab, positions]);

  useEffect(() => {
    if (!session || (tab !== 'Signals' && !(tab === 'Charts' && selectedSignal))) return;
    loadSignals(session);
    const timer = setInterval(() => loadSignals(session), 10_000);
    return () => clearInterval(timer);
  }, [session, tab, loadSignals, selectedSignal?.id]);

  useEffect(() => {
    if (!selectedSignal) return;
    const latest = signals.find((item) => item.id === selectedSignal.id);
    if (latest && (latest.status !== selectedSignal.status || latest.updated_at !== selectedSignal.updated_at)) {
      setSelectedSignal(latest);
    }
  }, [signals, selectedSignal]);

  const doAuth = async () => {
    if (!supabaseConfigured) { setNotice('Add the Supabase publishable key to mobile environment settings before signing in.'); return; }
    if (!email.trim() || !password) { setNotice('Enter your email address and password.'); return; }
    setBusy(true); setNotice('');
    try {
      const result = await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (result.error) throw result.error;
      setNotice('Signed in successfully.');
    } catch (e: any) { setNotice(e.message || 'Authentication failed'); }
    finally { setBusy(false); }
  };

  useEffect(() => {
    if (!session || profile?.role !== 'admin') return;
    let mounted = true;
    const loadMarketStatus = async () => {
      try {
        setMarketLoading(true);
        const snapshot = await apiGet<any>('/v1/market/exness/status', session.access_token);
        if (mounted) { setMarketSnapshot(snapshot); setMarketError(''); }
      } catch (error: any) {
        if (mounted) setMarketError(error.message || 'Exness market feed unavailable.');
      } finally { if (mounted) setMarketLoading(false); }
    };
    loadMarketStatus();
    const timer = setInterval(loadMarketStatus, 15000);
    return () => { mounted = false; clearInterval(timer); };
  }, [session, profile?.role]);

  useEffect(() => {
    if (!session || profile?.role !== 'admin') return;
    let mounted = true;
    const loadTradableCatalogue = async () => {
      try {
        setCatalogueLoading(true);
        const catalogue = await apiGet<any>('/v1/market/exness/instruments', session.access_token);
        if (mounted) { setMarketCatalogue(catalogue); setCatalogueError(''); }
      } catch (error: any) {
        if (mounted) setCatalogueError(error.message || 'Exness account instrument list unavailable.');
      } finally { if (mounted) setCatalogueLoading(false); }
    };
    loadTradableCatalogue();
    const timer = setInterval(loadTradableCatalogue, 5 * 60 * 1000);
    return () => { mounted = false; clearInterval(timer); };
  }, [session, profile?.role]);

  const active = Boolean(subscription) || profile?.role === 'admin';
  const refreshAll = async () => {
    if (!session) return;
    setRefreshing(true);
    try {
      await loadProfile(session);
      await loadQuote(session, symbol);
      if (tab === 'Charts') await loadCandles(session, symbol, timeframe);
      if (tab === 'Signals') await loadSignals(session);
      if (tab === 'Positions') await loadPositions(session);
    } finally { setRefreshing(false); }
  };
  const chooseSignal = (item: Signal) => { setSelectedSignal(item); setSymbol(item.symbol); setTimeframe(item.timeframe); setTab('Charts'); };
  const visibleSignals = useMemo(() => signals.filter((item) => signalFilter === 'ACTIVE' ? item.status === 'ACTIVE' : item.status !== 'ACTIVE'), [signals, signalFilter]);

  if (!authReady) return <SafeAreaView style={s.root}><StatusBar barStyle="light-content"/><View style={s.center}><ActivityIndicator color={C.blue}/><Text style={s.muted}>Starting DXB BOT SIGNALS…</Text></View></SafeAreaView>;

  if (!session) return <SafeAreaView style={s.root}><StatusBar barStyle="light-content"/><ScrollView contentContainerStyle={s.authWrap} keyboardShouldPersistTaps="handled">
    <View style={s.brandMark}><Text style={s.brandMarkText}>DXB</Text></View>
    <Text style={s.brand}>DXB BOT SIGNALS</Text><Text style={s.subBrand}>NATIVE MARKET WORKSPACE</Text>
    <Panel style={{ width: '100%', marginTop: 28 }}>
      <Text style={s.heading}>Owner sign in</Text>
      <Text style={[s.muted, { marginBottom: 20 }]}>Sign in with your existing DXB BOT SIGNALS account.</Text>
      <Field label="EMAIL ADDRESS" value={email} onChangeText={setEmail} placeholder="name@example.com" keyboardType="email-address"/>
      <Field label="PASSWORD" value={password} onChangeText={setPassword} placeholder="Your password" secureTextEntry/>
      <Button label={busy ? 'PLEASE WAIT…' : 'SIGN IN'} onPress={doAuth} disabled={busy}/>
      {!!notice && <Text style={s.notice}>{notice}</Text>}
      {!supabaseConfigured && <Text style={s.warning}>Setup required: add your Supabase publishable key to the Expo environment.</Text>}
    </Panel>
    <Text style={[s.muted, { marginTop: 22, textAlign: 'center' }]}>Private owner access · Native Android</Text>
  </ScrollView></SafeAreaView>;

  const renderQuote = () => <Panel>
    <View style={s.rowBetween}><View><Text style={s.label}>EXNESS LIVE MARKET</Text><Text style={s.symbol}>{symbol}</Text></View><Pill color={quote ? C.green : C.amber}>{quote ? 'LIVE QUOTE' : 'WAITING'}</Pill></View>
    <View style={[s.rowBetween, { marginTop: 12 }]}>
      <View><Text style={s.label}>BID</Text><Text style={s.quote}>{quote ? fmt(quote.bid) : '—'}</Text></View>
      <View><Text style={s.label}>ASK</Text><Text style={[s.quote, { color: C.blue }]}>{quote ? fmt(quote.ask) : '—'}</Text></View>
      <View><Text style={s.label}>SPREAD</Text><Text style={s.quote}>{quote ? fmt(quote.spread, 8) : '—'}</Text></View>
    </View>
    <Text style={s.tiny}>{quote?.provider || 'Exness'} · {quote?.updated_at ? new Date(quote.updated_at).toLocaleTimeString() : 'Waiting for server quote'}</Text>
  </Panel>;

  const renderDashboard = () => <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshAll} tintColor={C.blue}/>}>
    <View style={s.rowBetween}><View><Text style={s.eyebrow}>WELCOME BACK</Text><Text style={s.heading}>{profile?.full_name || profile?.email || session.user.email || 'Trader'}</Text></View><Pill color={C.green}>SIGNED IN</Pill></View>
    <Panel><Text style={s.label}>MEMBERSHIP</Text><Text style={[s.bigValue, { color: active ? C.green : C.amber }]}>{profile?.role === 'admin' ? 'ADMIN' : subscription ? 'ACTIVE' : 'FREE ACCESS'}</Text><Text style={s.muted}>{subscription ? (subscription.plans?.name || 'Subscription') + ' · valid until ' + new Date(subscription.expires_at).toLocaleDateString() : profile?.role === 'admin' ? 'Administrator access' : 'Basic account access. Membership tools require an active plan.'}</Text></Panel>
    {renderQuote()}
    <View style={s.sectionHeader}><Text style={s.sectionTitle}>QUICK MARKETS</Text><Text style={s.link} onPress={() => setTab('Charts')}>Open charts →</Text></View>
    <View style={s.chipWrap}>{SYMBOLS.slice(0, 8).map((pair) => <Chip key={pair} label={pair} selected={symbol === pair} onPress={() => { setSymbol(pair); setTab('Charts'); }}/>)}</View>
    <Button label="VIEW SIGNALS" onPress={() => setTab('Signals')}/>
  </ScrollView>;

  const renderMarketWatch = () => {
    const quoteMap = new Map((marketSnapshot?.quotes || []).map((item: any) => [String(item.symbol || '').toUpperCase(), item]));
    const rows = (marketCatalogue?.instruments || []).filter((item: any) => item.tradable === true).map((item: any) => {
      const quote: any = quoteMap.get(String(item.symbol || '').toUpperCase()) || null;
      return { ...item, quote, category: classifyMarketSymbol(item.symbol) };
    });
    const filtered = rows.filter((item: any) => (marketCategory === 'All' || item.category === marketCategory) && String(item.symbol || '').toLowerCase().includes(marketSearch.trim().toLowerCase()));
    return <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing || marketLoading} onRefresh={refreshAll} tintColor={C.blue}/> }>
      <View style={s.rowBetween}><View><Text style={s.eyebrow}>EXNESS · READ-ONLY FEED</Text><Text style={s.heading}>Market Watch</Text></View><Pill color={marketSnapshot?.connected ? C.green : C.amber}>{marketSnapshot?.connected ? 'CONNECTED' : 'WAITING'}</Pill></View>
      <Text style={s.muted}>Only instruments currently marked tradable by your connected Exness account are shown. Original broker symbols and suffixes are preserved.</Text>
      <Panel><View style={s.rowBetween}><Text style={s.label}>FEED STATUS</Text><Text style={{ color: marketSnapshot?.connected ? C.green : C.amber, fontSize: 11, fontWeight: '900' }}>{marketSnapshot?.connected ? String(marketSnapshot.websocket || 'CONNECTED').toUpperCase() : 'WAITING'}</Text></View><Text style={s.bigValue}>{marketCatalogue ? rows.length : '—'}</Text><Text style={s.muted}>Tradable instruments · catalogue refreshes every 5 minutes · prices refresh every 15 seconds · read-only</Text></Panel>
      {!!marketError && <Panel style={{ borderColor: '#854d0e' }}><Text style={{ color: C.amber, fontSize: 12 }}>{marketError}</Text></Panel>}
      {!!catalogueError && <Panel style={{ borderColor: '#854d0e' }}><Text style={{ color: C.amber, fontSize: 12 }}>Account catalogue: {catalogueError}</Text></Panel>}
      <Panel><TextInput value={marketSearch} onChangeText={setMarketSearch} placeholder="Search exact broker symbol" placeholderTextColor="#60758b" autoCapitalize="characters" style={s.input}/><View style={s.chipWrap}>{MARKET_CATEGORIES.map((item) => <Chip key={item} label={item} selected={marketCategory === item} onPress={() => setMarketCategory(item)}/>)}</View></Panel>
      {filtered.length ? filtered.map((item: any) => {
        const fresh = Boolean(item.quote?.fresh_within_120_seconds);
        return <Pressable key={item.symbol} onPress={() => { setSymbol(item.symbol); setTab('Charts'); }}><Panel><View style={s.rowBetween}><View><Text style={s.symbol}>{item.symbol}</Text><Text style={s.tiny}>{item.category} · Tradable</Text></View><Pill color={fresh ? C.green : C.amber}>{fresh ? 'LIVE' : 'STALE'}</Pill></View><View style={[s.rowBetween, { marginTop: 8 }]}><View><Text style={s.label}>BID</Text><Text style={[s.quote, { color: C.red }]}>{item.quote?.bid != null ? fmt(item.quote.bid, 8) : '—'}</Text></View><View><Text style={s.label}>ASK</Text><Text style={[s.quote, { color: C.green }]}>{item.quote?.ask != null ? fmt(item.quote.ask, 8) : '—'}</Text></View><View><Text style={s.label}>SPREAD</Text><Text style={s.quote}>{item.quote?.bid != null && item.quote?.ask != null ? fmt(Number(item.quote.ask) - Number(item.quote.bid), 8) : '—'}</Text></View></View><Text style={s.tiny}>Tap to open chart · {item.quote?.updated_at ? new Date(item.quote.updated_at).toLocaleTimeString() : 'Quote unavailable'}</Text></Panel></Pressable>;
      }) : <Panel><Text style={s.sectionTitle}>{catalogueLoading && !marketCatalogue ? 'LOADING TRADABLE EXNESS INSTRUMENTS…' : 'NO MATCHING INSTRUMENTS'}</Text><Text style={s.muted}>{marketCatalogue ? 'No tradable instruments match this search or category.' : 'No verified Exness account instrument catalogue is available. Check the Trading API connection and read-only access.'}</Text></Panel>}
      <Text style={s.tiny}>Only instruments returned by the verified Exness account catalogue and marked tradable are shown. Bid/Ask appears only when an actual Exness quote is available; otherwise prices remain blank. No symbols or prices are invented.</Text>
    </ScrollView>;
  };


  const resetPositionForm = () => {
    setEditingPositionId(null);
    setPositionForm({ symbol: 'XAUUSD', direction: 'BUY', entry_price: '', volume: '0.01', contract_size: '100', stop_loss: '', take_profit: '', notes: '' });
  };
  const savePosition = async () => {
    if (!session) return;
    const payload = {
      symbol: positionForm.symbol.trim().toUpperCase(), direction: positionForm.direction,
      entry_price: Number(positionForm.entry_price), volume: Number(positionForm.volume),
      contract_size: Number(positionForm.contract_size),
      stop_loss: positionForm.stop_loss ? Number(positionForm.stop_loss) : null,
      take_profit: positionForm.take_profit ? Number(positionForm.take_profit) : null,
      notes: positionForm.notes,
    };
    if (!payload.symbol || ![payload.entry_price, payload.volume, payload.contract_size].every(value => Number.isFinite(value) && value > 0)) {
      setNotice('Enter a valid symbol, entry price, volume and contract size.'); return;
    }
    setPositionSaving(true);
    try {
      await apiRequest(editingPositionId ? '/v1/positions/' + editingPositionId : '/v1/positions', session.access_token, editingPositionId ? 'PATCH' : 'POST', payload);
      resetPositionForm();
      await loadPositions(session);
      setNotice('Manual position saved.');
    } catch (error: any) { setNotice(error.message || 'Could not save position.'); }
    finally { setPositionSaving(false); }
  };
  const editPosition = (item: ManualPosition) => {
    setEditingPositionId(item.id);
    setPositionForm({ symbol: item.symbol, direction: item.direction, entry_price: String(item.entry_price), volume: String(item.volume), contract_size: String(item.contract_size), stop_loss: item.stop_loss ? String(item.stop_loss) : '', take_profit: item.take_profit ? String(item.take_profit) : '', notes: item.notes || '' });
  };
  const closePosition = async (item: ManualPosition) => {
    if (!session) return;
    const q = positionQuotes[item.symbol];
    const closePrice = item.direction === 'BUY' ? Number(q?.bid) : Number(q?.ask);
    if (!(closePrice > 0)) { setNotice('A live Exness Bid/Ask quote is required to record the close.'); return; }
    Alert.alert('Record position close?', item.symbol + ' at ' + fmt(closePrice, 5), [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Close record', style: 'destructive', onPress: async () => {
        setPositionSaving(true);
        try {
          await apiRequest('/v1/positions/' + item.id + '/close', session.access_token, 'POST', { close_price: closePrice });
          await loadPositions(session);
          setNotice('Position closed and added to history.');
        } catch (error: any) { setNotice(error.message || 'Could not close position.'); }
        finally { setPositionSaving(false); }
      } },
    ]);
  };
  const deletePosition = async (item: ManualPosition) => {
    if (!session) return;
    Alert.alert('Delete position record?', 'This only deletes the journal record. It does not affect any broker trade.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        setPositionSaving(true);
        try {
          await apiRequest('/v1/positions/' + item.id, session.access_token, 'DELETE');
          await loadPositions(session);
          setNotice('Position record deleted.');
        } catch (error: any) { setNotice(error.message || 'Could not delete record.'); }
        finally { setPositionSaving(false); }
      } },
    ]);
  };

  const renderPositions = () => {
    const visible = positions.filter(item => item.status === positionFilter);
    return <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing || positionsLoading} onRefresh={() => session && loadPositions(session)} tintColor={C.blue}/>} keyboardShouldPersistTaps="handled">
      <View><Text style={s.eyebrow}>MANUAL POSITION JOURNAL</Text><Text style={s.heading}>Positions & live P/L</Text><Text style={s.muted}>Enter trades you open manually in your broker app. No broker account connection and no automatic orders.</Text></View>
      <Panel><Text style={s.label}>LIVE EXIT PRICE RULE</Text><Text style={s.muted}>BUY positions use Exness Bid. SELL positions use Exness Ask. Gross P/L excludes commissions, swaps and currency conversion.</Text></Panel>
      <Panel>
        <Text style={s.sectionTitle}>{editingPositionId ? 'EDIT OPEN POSITION' : 'ADD MANUAL POSITION'}</Text>
        <Field label="INSTRUMENT" value={positionForm.symbol} onChangeText={(value: string) => setPositionForm(current => ({ ...current, symbol: value.toUpperCase(), contract_size: String(positionContractSize(value)) }))} placeholder="XAUUSD"/>
        <Text style={s.label}>DIRECTION</Text><View style={s.chipWrap}><Chip label="BUY" selected={positionForm.direction === 'BUY'} onPress={() => setPositionForm(current => ({ ...current, direction: 'BUY' }))}/><Chip label="SELL" selected={positionForm.direction === 'SELL'} onPress={() => setPositionForm(current => ({ ...current, direction: 'SELL' }))}/></View>
        <Field label="ENTRY PRICE" value={positionForm.entry_price} onChangeText={(value: string) => setPositionForm(current => ({ ...current, entry_price: value }))} placeholder="Entry price" keyboardType="decimal-pad"/>
        <Field label="VOLUME (LOTS)" value={positionForm.volume} onChangeText={(value: string) => setPositionForm(current => ({ ...current, volume: value }))} placeholder="0.01" keyboardType="decimal-pad"/>
        <Field label="CONTRACT SIZE PER LOT" value={positionForm.contract_size} onChangeText={(value: string) => setPositionForm(current => ({ ...current, contract_size: value }))} placeholder="100" keyboardType="decimal-pad"/>
        <Field label="STOP LOSS (OPTIONAL)" value={positionForm.stop_loss} onChangeText={(value: string) => setPositionForm(current => ({ ...current, stop_loss: value }))} placeholder="Stop loss" keyboardType="decimal-pad"/>
        <Field label="TAKE PROFIT (OPTIONAL)" value={positionForm.take_profit} onChangeText={(value: string) => setPositionForm(current => ({ ...current, take_profit: value }))} placeholder="Take profit" keyboardType="decimal-pad"/>
        <Field label="NOTES" value={positionForm.notes} onChangeText={(value: string) => setPositionForm(current => ({ ...current, notes: value }))} placeholder="Optional notes"/>
        <Button label={positionSaving ? 'SAVING…' : editingPositionId ? 'SAVE CHANGES' : 'SAVE POSITION'} onPress={savePosition} disabled={positionSaving}/>
        {editingPositionId && <Button label="CANCEL EDIT" secondary onPress={resetPositionForm}/>}
        <Text style={s.tiny}>Contract-size defaults are editable estimates. Verify the Exness instrument specification. P/L is shown in the symbol's quote currency.</Text>
      </Panel>
      <View style={s.chipWrap}><Chip label={'OPEN (' + positions.filter(item => item.status === 'OPEN').length + ')'} selected={positionFilter === 'OPEN'} onPress={() => setPositionFilter('OPEN')}/><Chip label={'HISTORY (' + positions.filter(item => item.status === 'CLOSED').length + ')'} selected={positionFilter === 'CLOSED'} onPress={() => setPositionFilter('CLOSED')}/></View>
      {visible.length ? visible.map(item => {
        const q = positionQuotes[item.symbol];
        const exit = item.status === 'OPEN' ? (item.direction === 'BUY' ? Number(q?.bid) : Number(q?.ask)) : Number(item.close_price);
        const pnl = exit > 0 ? positionPnl(item, exit) : null;
        const currency = positionCurrency(item.symbol);
        return <Panel key={item.id}>
          <View style={s.rowBetween}><View><Text style={s.symbol}>{item.symbol}</Text><Text style={s.tiny}>{item.direction} · {item.volume} lots · {item.status}</Text></View><Text style={{ color: pnl === null ? C.amber : pnl >= 0 ? C.green : C.red, fontSize: 17, fontWeight: '900' }}>{pnl === null ? 'WAITING FOR QUOTE' : (pnl >= 0 ? '+' : '') + fmt(pnl, 2) + ' ' + currency}</Text></View>
          <View style={s.signalGrid}><View><Text style={s.label}>ENTRY</Text><Text style={s.quote}>{fmt(item.entry_price, 5)}</Text></View><View><Text style={s.label}>{item.status === 'OPEN' ? 'LIVE EXIT' : 'CLOSE'}</Text><Text style={s.quote}>{exit > 0 ? fmt(exit, 5) : '—'}</Text></View><View><Text style={s.label}>CONTRACT</Text><Text style={s.quote}>{fmt(item.contract_size, 2)}</Text></View></View>
          <Text style={s.muted}>SL {item.stop_loss ? fmt(item.stop_loss, 5) : '—'} · TP {item.take_profit ? fmt(item.take_profit, 5) : '—'}</Text>
          {item.status === 'OPEN' && <Text style={s.tiny}>BID {q?.bid ? fmt(q.bid, 5) : '—'} · ASK {q?.ask ? fmt(q.ask, 5) : '—'} · {q?.updated_at ? new Date(q.updated_at).toLocaleTimeString() : q?.error || 'Waiting for Exness quote'}</Text>}
          {!!item.notes && <Text style={s.muted}>{item.notes}</Text>}
          <View style={s.chipWrap}>{item.status === 'OPEN' && <><Button label="EDIT" secondary onPress={() => editPosition(item)}/><Button label="RECORD CLOSE" onPress={() => closePosition(item)} disabled={positionSaving || !(exit > 0)}/></>}<Button label="DELETE RECORD" secondary onPress={() => deletePosition(item)} disabled={positionSaving}/></View>
        </Panel>;
      }) : <Panel><Text style={s.sectionTitle}>{positionsLoading ? 'LOADING POSITIONS…' : positionFilter === 'OPEN' ? 'NO OPEN POSITIONS' : 'NO CLOSED POSITIONS'}</Text><Text style={s.muted}>Add a position after opening it manually in your broker app. The same journal is shared with the website.</Text></Panel>}
    </ScrollView>;
  };

  const renderSignals = () => <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshAll} tintColor={C.blue}/>}>
    <View><Text style={s.heading}>Trading Signals</Text><Text style={s.muted}>All generated signals are listed here with entry, stop-loss, take-profit and status.</Text><Text style={s.tiny}>Rule-based analytical alerts only. They are not guaranteed results and do not place trades.</Text></View>
    <View style={s.chipWrap}><Chip label="ACTIVE" selected={signalFilter === 'ACTIVE'} onPress={() => setSignalFilter('ACTIVE')}/><Chip label="HISTORY" selected={signalFilter === 'HISTORY'} onPress={() => setSignalFilter('HISTORY')}/></View>
    {visibleSignals.length ? visibleSignals.map((item) => <Pressable key={item.id} onPress={() => { setHighlightedSignalId(null); chooseSignal(item); }}><Panel style={item.id === highlightedSignalId ? { borderColor: C.blue, borderWidth: 2 } : undefined}>
      <View style={s.rowBetween}><View><Text style={s.symbol}>{item.symbol}</Text><Text style={s.tiny}>{item.timeframe} · {new Date(item.created_at).toLocaleString()}</Text></View><Pill color={item.direction === 'BUY' ? C.green : C.red}>{item.direction}</Pill></View>
      <View style={s.signalGrid}><View><Text style={s.label}>ENTRY</Text><Text style={s.quote}>{fmt(item.entry_price)}</Text></View><View><Text style={s.label}>STOP LOSS</Text><Text style={[s.quote, { color: C.red }]}>{fmt(item.stop_loss)}</Text></View><View><Text style={s.label}>TAKE PROFIT</Text><Text style={[s.quote, { color: C.green }]}>{fmt(item.take_profit)}</Text></View></View>
      <View style={s.rowBetween}><Pill color={item.status === 'ACTIVE' ? C.green : C.muted}>{item.status.replace('_', ' ')}</Pill><Text style={s.link}>Open chart →</Text></View>
    </Panel></Pressable>) : <Panel><Text style={s.sectionTitle}>{signalUnavailable ? 'SIGNAL SERVICE NOT CONNECTED YET' : 'NO SIGNALS TO DISPLAY'}</Text><Text style={s.muted}>{signalUnavailable ? 'The Exness signal service is currently unavailable. No legacy MT5 signals are shown here.' : signalFilter === 'ACTIVE' ? 'There are no active signals at the moment. New signals will appear here when generated.' : 'There is no signal history yet.'}</Text></Panel>}
  </ScrollView>;

  const renderCharts = () => <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshAll} tintColor={C.blue}/>}>
    <View><Text style={s.heading}>Live Charts</Text><Text style={s.muted}>Exness market data · Native chart screen</Text></View>
    <Panel><Text style={s.label}>INSTRUMENT</Text><View style={s.chipWrap}>{SYMBOLS.map((pair) => <Chip key={pair} label={pair} selected={symbol === pair} onPress={() => setSymbol(pair)}/>)}</View><Text style={[s.label, { marginTop: 10 }]}>TIMEFRAME</Text><View style={s.chipWrap}>{TIMEFRAMES.map((tf) => <Chip key={tf} label={tf} selected={timeframe === tf} onPress={() => setTimeframe(tf)}/>)}</View></Panel>
    {renderQuote()}
    <Panel><View style={s.rowBetween}><View><Text style={s.sectionTitle}>{symbol} · {timeframe}</Text><Text style={s.tiny}>{candles.length} BARS · FULL HISTORY</Text></View><Pressable onPress={() => setChartExpanded(true)} style={{ paddingHorizontal:12,paddingVertical:9,backgroundColor:"#123b56",borderRadius:8,borderWidth:1,borderColor:"#267aa5" }}><Text style={{ color:"#7dd3fc",fontSize:11,fontWeight:"900" }}>EXPAND CHART</Text></Pressable></View>
      {candles.length ? <CandlestickChart candles={candles} dailyCandles={dailyCandles} weeklyCandles={weeklyCandles} monthlyCandles={monthlyCandles} height={360} levels={[
        ...(quote ? [
          { label: 'BID', price: quote.bid, color: '#fb7185' },
          { label: 'ASK', price: quote.ask, color: '#38bdf8' },
          ...(selectedSignal?.symbol === symbol && selectedSignal?.timeframe === timeframe
            ? [{ label: 'LIVE EXIT', price: selectedSignal.direction === 'BUY' ? quote.bid : quote.ask, color: '#fbbf24' }]
            : []),
        ] : []),
        ...(selectedSignal?.symbol === symbol && selectedSignal?.timeframe === timeframe ? [
          { label: 'ENTRY', price: Number(selectedSignal.entry_price), color: '#a78bfa' },
          { label: 'STOP', price: Number(selectedSignal.stop_loss), color: '#fb7185' },
          { label: 'TARGET', price: Number(selectedSignal.take_profit), color: '#34d399' },
        ] : []),
      ]}/> : <Text style={s.muted}>Candles will appear when Exness returns history for this instrument and timeframe.</Text>}
    </Panel>
    {selectedSignal?.symbol === symbol && selectedSignal?.timeframe === timeframe
      ? <Panel><View style={s.rowBetween}><Text style={s.sectionTitle}>SELECTED SIGNAL</Text><Pill color={selectedSignal.direction === 'BUY' ? C.green : C.red}>{selectedSignal.direction}</Pill></View><Text style={s.muted}>Entry {fmt(selectedSignal.entry_price)} · Stop {fmt(selectedSignal.stop_loss)} · Target {fmt(selectedSignal.take_profit)}</Text><Text style={s.tiny}>Live exit reference uses Bid for BUY and Ask for SELL. Signal status: {selectedSignal.status}.</Text></Panel>
      : <Text style={s.tiny}>Select a signal from the Signals tab to show its entry, stop and target levels on this chart.</Text>}
  </ScrollView>;

  const renderAccount = () => <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshAll} tintColor={C.blue}/>}>
    <Text style={s.heading}>Account</Text>
    <Panel><Text style={s.label}>SIGNED IN AS</Text><Text style={s.symbol}>{session.user.email}</Text><Text style={s.muted}>Role: {profile?.role || 'Member'} · Account: {profile?.account_status || 'Checking'}</Text></Panel>
    <Panel><Text style={s.label}>SUBSCRIPTION</Text><Text style={[s.bigValue, { color: active ? C.green : C.amber }]}>{subscription ? 'ACTIVE' : profile?.role === 'admin' ? 'ADMIN' : 'NO ACTIVE PLAN'}</Text><Text style={s.muted}>{subscription ? (subscription.plans?.name || 'Plan') + ' · expires ' + new Date(subscription.expires_at).toLocaleString() : 'Manage plans and payments using the DXB BOT SIGNALS account portal.'}</Text></Panel>
    <Panel>
      <View style={s.rowBetween}><View style={{ flex: 1 }}><Text style={s.sectionTitle}>PUSH NOTIFICATIONS</Text><Text style={s.muted}>Receive signal alerts when DXB BOT SIGNALS is in the background or closed.</Text></View><Pill color={pushEnabled ? C.green : C.amber}>{pushEnabled ? 'ENABLED' : 'NOT ENABLED'}</Pill></View>
      <Button label={pushBusy ? 'PLEASE WAIT…' : pushEnabled ? 'REFRESH DEVICE REGISTRATION' : 'ENABLE NOTIFICATIONS'} onPress={enablePush} disabled={pushBusy}/>
      {([
        ['new_signal', 'New LONG / SHORT signals'],
        ['entry_reached', 'Entry level reached'],
        ['tp1_reached', 'Take-profit 1 reached'],
        ['sl_reached', 'Stop-loss reached'],
      ] as [keyof PushPreferences, string][]).map(([key, label]) => <View key={key} style={s.rowBetween}>
        <Text style={[s.muted, { flex: 1 }]}>{label}</Text>
        <Switch value={pushPreferences[key]} onValueChange={(value) => changePushPreference(key, value)} disabled={!pushEnabled || pushBusy} trackColor={{ false: C.line, true: '#1673a5' }} thumbColor={pushPreferences[key] ? C.blue : '#91a5bb'}/>
      </View>)}
      <Button label={pushBusy ? 'SENDING…' : 'SEND TEST NOTIFICATION'} secondary onPress={sendTestPush} disabled={!pushEnabled || pushBusy}/>
      <Text style={s.tiny}>Test alerts are simulated and never place trades. Android permission and internet access are required.</Text>
    </Panel>
    <Panel><Text style={s.sectionTitle}>MARKET CONNECTION</Text><Text style={s.muted}>Market quotes and candles are requested from the secure DXB API using Exness. Provider credentials remain on the server.</Text></Panel>
    <Button label="SIGN OUT" secondary onPress={() => Alert.alert('Sign out?', 'You can sign in again with the same account.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: () => supabase.auth.signOut({ scope: 'local' }) }])}/>
  </ScrollView>;

  const screens: Record<Tab, () => React.ReactNode> = { 'Market Watch': renderMarketWatch, Positions: renderPositions, Signals: renderSignals, Charts: renderCharts, Settings: renderAccount };
  const icons: Record<Tab, string> = { 'Market Watch': '≋', Positions: '◉', Signals: '↗', Charts: '▥', Settings: '⚙' };
  return <SafeAreaView style={s.root}>
    <StatusBar barStyle="light-content"/>
    <Modal visible={chartExpanded} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setChartExpanded(false)}>
      <SafeAreaView style={{ flex:1, backgroundColor:C.bg }}>
        <View style={{ paddingHorizontal:16,paddingVertical:12,borderBottomWidth:1,borderColor:C.line,flexDirection:"row",alignItems:"center",justifyContent:"space-between" }}>
          <View><Text style={s.sectionTitle}>FULL CHART · {symbol}</Text><Text style={s.tiny}>{timeframe} · Exness · {candles.length} candles</Text></View>
          <Pressable onPress={() => setChartExpanded(false)} style={{ paddingHorizontal:14,paddingVertical:9,backgroundColor:"#1a2b40",borderRadius:8 }}><Text style={{ color:C.text,fontWeight:"900" }}>CLOSE ✕</Text></Pressable>
        </View>
        <ScrollView style={{ flex:1 }} contentContainerStyle={{ padding:10,paddingBottom:24 }}>
          <View style={{ flexDirection:"row",flexWrap:"wrap",gap:6,marginBottom:10 }}>
            {TIMEFRAMES.map(tf=><Chip key={tf} label={tf} selected={timeframe===tf} onPress={()=>setTimeframe(tf)}/>)}
          </View>
          {candles.length ? <CandlestickChart candles={candles} dailyCandles={dailyCandles} weeklyCandles={weeklyCandles} monthlyCandles={monthlyCandles} height={640} levels={[
            ...(quote ? [{ label:"BID",price:quote.bid,color:"#fb7185" },{ label:"ASK",price:quote.ask,color:"#38bdf8" }] : []),
            ...(selectedSignal?.symbol===symbol&&selectedSignal?.timeframe===timeframe ? [{ label:"ENTRY",price:Number(selectedSignal.entry_price),color:"#a78bfa" },{ label:"STOP",price:Number(selectedSignal.stop_loss),color:"#fb7185" },{ label:"TARGET",price:Number(selectedSignal.take_profit),color:"#34d399" }] : []),
          ]}/> : <Text style={s.muted}>Waiting for Exness candle history.</Text>}
          <Text style={s.tiny}>Scroll horizontally through the available candle history. Use + / − to zoom and RESET to restore the default spacing.</Text>
        </ScrollView>
      </SafeAreaView>
    </Modal>

    <View style={s.topbar}><View><Text style={s.topBrand}>DXB <Text style={{ color: C.blue }}>BOT</Text> SIGNALS</Text><Text style={s.tiny}>NATIVE MARKET INTELLIGENCE</Text></View><Pill color={C.green}>ONLINE</Pill></View>
    <View style={{ flex: 1 }}>{screens[tab]()}</View>
    {!!notice && <Pressable onPress={() => setNotice('')} style={s.noticeBar}><Text style={s.notice}>{notice}</Text><Text style={s.noticeDismiss}>×</Text></Pressable>}
    <View style={s.tabbar}>{(['Market Watch', 'Positions', 'Signals', 'Charts', 'Settings'] as Tab[]).filter((item) => item !== 'Positions' || profile?.role === 'admin').map((item) => <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: tab === item }} onPress={() => { setTab(item); setNotice(''); }} style={s.tabItem}><Text style={[s.tabIcon, tab === item && { color: C.blue }]}>{icons[item]}</Text><Text style={[s.tabText, tab === item && { color: C.blue, fontWeight: '900' }]}>{item}</Text></Pressable>)}</View>
  </SafeAreaView>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  authWrap: { flexGrow: 1, justifyContent: 'center', padding: 22 },
  brandMark: { width: 62, height: 62, borderRadius: 18, backgroundColor: '#10304a', borderWidth: 1, borderColor: '#246087', alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  brandMarkText: { color: C.blue, fontSize: 22, fontWeight: '900' },
  brand: { color: C.text, fontSize: 24, fontWeight: '900', textAlign: 'center', marginTop: 15, letterSpacing: 1 },
  subBrand: { color: C.muted, fontSize: 9, textAlign: 'center', letterSpacing: 2, marginTop: 6 },
  topbar: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: C.line },
  topBrand: { color: C.text, fontSize: 16, fontWeight: '900', letterSpacing: .5 },
  content: { padding: 16, paddingBottom: 26, gap: 12 },
  panel: { backgroundColor: C.card, borderWidth: 1, borderColor: C.line, borderRadius: 16, padding: 16, gap: 9 },
  heading: { color: C.text, fontSize: 23, fontWeight: '900', letterSpacing: -.4 },
  sectionTitle: { color: C.text, fontSize: 13, fontWeight: '900', letterSpacing: .7 },
  eyebrow: { color: C.blue, fontSize: 10, fontWeight: '900', letterSpacing: 1.6 },
  label: { color: C.muted, fontSize: 10, fontWeight: '900', letterSpacing: 1 },
  muted: { color: C.muted, fontSize: 12, lineHeight: 18 },
  tiny: { color: '#71879e', fontSize: 9, letterSpacing: .5, marginTop: 3 },
  symbol: { color: C.text, fontSize: 17, fontWeight: '900' },
  quote: { color: C.text, fontSize: 15, fontWeight: '900', marginTop: 5 },
  bigValue: { fontSize: 25, fontWeight: '900' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  pill: { borderWidth: 1, borderRadius: 30, paddingHorizontal: 9, paddingVertical: 6, alignSelf: 'flex-start' },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
  link: { color: C.blue, fontSize: 12, fontWeight: '800' },
  button: { backgroundColor: C.blue, borderRadius: 11, padding: 14, alignItems: 'center', marginTop: 5 },
  buttonSecondary: { backgroundColor: '#1a2b40', borderWidth: 1, borderColor: '#3a526b' },
  buttonText: { color: '#061321', fontSize: 12, fontWeight: '900', letterSpacing: .7 },
  input: { color: C.text, backgroundColor: C.card2, borderColor: C.line, borderWidth: 1, borderRadius: 11, paddingHorizontal: 13, paddingVertical: 12, fontSize: 14 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: { paddingHorizontal: 11, paddingVertical: 9, borderRadius: 9, borderWidth: 1, borderColor: C.line, backgroundColor: C.card2 },
  chipActive: { borderColor: '#1673a5', backgroundColor: '#102d43' },
  signalGrid: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingVertical: 8, borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.line },
  noticeBar: { marginHorizontal: 12, marginBottom: 7, padding: 11, borderRadius: 10, borderWidth: 1, borderColor: '#6b4f1d', backgroundColor: '#2a2111', flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  notice: { color: '#f5d28a', fontSize: 11, flex: 1, lineHeight: 16 },
  warning: { color: C.amber, fontSize: 11, lineHeight: 16, marginTop: 9 },
  noticeDismiss: { color: C.amber, fontSize: 18, fontWeight: '900' },
  tabbar: { flexDirection: 'row', justifyContent: 'space-around', paddingTop: 9, paddingBottom: 9, backgroundColor: '#091625', borderTopWidth: 1, borderColor: C.line },
  tabItem: { flex: 1, alignItems: 'center', gap: 3, paddingVertical: 3 },
  tabIcon: { color: C.muted, fontSize: 20, fontWeight: '800' },
  tabText: { color: C.muted, fontSize: 9, fontWeight: '700' },
});
