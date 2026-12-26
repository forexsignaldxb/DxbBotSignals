import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, Pressable,
  RefreshControl, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text,
  TextInput, View,
} from 'react-native';
import type { Session } from '@supabase/supabase-js';
import { apiGet, API_URL, Instrument, Quote } from './src/lib/api';
import { supabase, supabaseConfigured } from './src/lib/supabase';
import MarketScreen from './src/screens/MarketScreen';
import CandlestickChart from './src/components/CandlestickChart';
import BridgeConnectPanel from './src/components/BridgeConnectPanel';

type Tab = 'Home' | 'Watchlist' | 'Pairs' | 'Market' | 'Charts' | 'Account';
type Profile = { id: string; email?: string; full_name?: string; role?: string; account_status?: string };
type Subscription = { expires_at: string; plans?: { name?: string; code?: string } };
type Candle = { timestamp: number; open: number; high: number; low: number; close: number; volume?: number };
const C = { bg: '#07111f', card: '#101d2e', card2: '#0b1727', line: '#24364b', text: '#edf5ff', muted: '#91a5bb', blue: '#38bdf8', green: '#34d399', red: '#fb7185', amber: '#fbbf24' };
const DEFAULT_WATCH = ['EURUSD', 'GBPUSD', 'USDJPY', 'XAUUSD', 'BTCUSD'];
const TF = ['M1','M5','M15','M30','H1','H4','D1','W1','MN1'];

function money(value: unknown, digits = 5) {
  const n = Number(value);
  return Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: digits }) : '—';
}
function Panel({ children, style }: { children: React.ReactNode; style?: any }) {
  return <View style={[s.panel, style]}>{children}</View>;
}
function Action({ label, onPress, secondary = false, disabled = false }: { label: string; onPress: () => void; secondary?: boolean; disabled?: boolean }) {
  return <Pressable disabled={disabled} onPress={onPress} style={[s.action, secondary && s.actionSecondary, disabled && { opacity: .5 }]}><Text style={[s.actionText, secondary && { color: C.text }]}>{label}</Text></Pressable>;
}
function Field({ label, value, onChangeText, placeholder, secureTextEntry, keyboardType }: any) {
  return <View style={{ gap: 7, marginBottom: 14 }}><Text style={s.label}>{label}</Text><TextInput value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor="#60758b" secureTextEntry={secureTextEntry} keyboardType={keyboardType} autoCapitalize="none" style={s.input}/></View>;
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState<Tab>('Home');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [instruments, setInstruments] = useState<Instrument[]>([]);
  const [selected, setSelected] = useState<string[]>(DEFAULT_WATCH);
  const [quotes, setQuotes] = useState<Record<string, Quote>>({});
  const [quoteErrors, setQuoteErrors] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');
  const [symbol, setSymbol] = useState('EURUSD');
  const [timeframe, setTimeframe] = useState('M15');
  const [candles, setCandles] = useState<Candle[]>([]);
  const [chartSource, setChartSource] = useState<'MT5' | 'SiftingIO'>('SiftingIO');
  const [bridgeConnected, setBridgeConnected] = useState(false);
  const [positions, setPositions] = useState<any>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session)).finally(() => setAuthReady(true));
    const { data: listener } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => listener.subscription.unsubscribe();
  }, []);

  const loadProfile = useCallback(async (active: Session) => {
    const uid = active.user.id;
    const [p, sub] = await Promise.all([
      supabase.from('profiles').select('id,email,full_name,role,account_status').eq('id', uid).maybeSingle(),
      supabase.from('subscriptions').select('expires_at,plans(name,code)').eq('user_id', uid).eq('status', 'active').gt('expires_at', new Date().toISOString()).order('expires_at', { ascending: false }).limit(1),
    ]);
    if (p.error) throw p.error;
    setProfile(p.data as Profile | null);
    setSubscription((sub.data?.[0] as any) ?? null);
  }, []);

  const loadInstruments = useCallback(async () => {
    const response = await fetch(API_URL + '/v1/market/siftingio/instruments');
    const data = await response.json();
    if (!response.ok) throw new Error(data.detail || 'Could not load the instrument directory');
    setInstruments(data.items || []);
  }, []);

  const loadQuotes = useCallback(async (symbols: string[], active: Session) => {
    const next: Record<string, Quote> = {};
    const errors: Record<string, string> = {};
    await Promise.all(symbols.map(async (code) => {
      try { next[code] = await apiGet<Quote>('/v1/market/siftingio/quote?symbol=' + encodeURIComponent(code), active.access_token); }
      catch (e: any) { errors[code] = e.message || 'Quote unavailable'; }
    }));
    setQuotes((old) => ({ ...old, ...next }));
    setQuoteErrors(errors);
  }, []);

  const loadCandles = useCallback(async (active: Session, pair: string, tf: string) => {
    let isBridgeConnected = false;
    try {
      const status = await apiGet<{ connected: boolean }>('/v1/bridge/status', active.access_token);
      isBridgeConnected = Boolean(status.connected);
    } catch {
      isBridgeConnected = false;
    }
    setBridgeConnected(isBridgeConnected);

    if (isBridgeConnected) {
      try {
        const brokerData = await apiGet<{ candles: Candle[] }>(
          '/v1/market/personal-candles?symbol=' + encodeURIComponent(pair) + '&timeframe=' + encodeURIComponent(tf),
          active.access_token
        );
        if (brokerData.candles?.length) {
          setCandles(brokerData.candles);
          setChartSource('MT5');
          return;
        }
      } catch {
        // Keep the chart available through SiftingIO until personal MT5 history arrives.
      }
    }

    try {
      const data = await apiGet<{ candles: Candle[] }>('/v1/market/siftingio/candles?symbol=' + encodeURIComponent(pair) + '&timeframe=' + tf + '&limit=100', active.access_token);
      setCandles(data.candles || []);
      setChartSource('SiftingIO');
    } catch (e: any) {
      setNotice(e.message || 'Chart data unavailable');
      setCandles([]);
      setChartSource('SiftingIO');
    }
  }, []);

  const loadPositions = useCallback(async (active: Session) => {
    try { setPositions(await apiGet('/v1/market/positions', active.access_token)); }
    catch { setPositions(null); }
  }, []);

  useEffect(() => { loadInstruments().catch((e) => setNotice(e.message)); }, [loadInstruments]);
  useEffect(() => {
    if (!session) { setProfile(null); setSubscription(null); setPositions(null); return; }
    loadProfile(session).catch((e) => setNotice(e.message));
  }, [session, loadProfile]);
  useEffect(() => {
    if (!session || !selected.length) return;
    loadQuotes(selected, session);
    const timer = setInterval(() => loadQuotes(selected, session), 60_000);
    return () => clearInterval(timer);
  }, [session, selected, loadQuotes]);
  useEffect(() => {
    if (!session || tab !== 'Charts') return;
    loadCandles(session, symbol, timeframe);
    const timer = setInterval(() => loadCandles(session, symbol, timeframe), 5_000);
    return () => clearInterval(timer);
  }, [session, tab, symbol, timeframe, loadCandles]);
  useEffect(() => {
    if (session && tab === 'Account') loadPositions(session);
  }, [session, tab, loadPositions]);

  const doAuth = async () => {
    if (!supabaseConfigured) { setNotice('Mobile Supabase settings are not configured yet. Follow the setup instructions in mobile/.env.example.'); return; }
    if (!email.trim() || !password) { setNotice('Enter your email address and password.'); return; }
    setBusy(true); setNotice('');
    try {
      const result = register
        ? await supabase.auth.signUp({ email: email.trim(), password })
        : await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (result.error) throw result.error;
      if (register && !result.data.session) setNotice('Account created. Check your email to confirm your address, then sign in.');
      else setNotice('Signed in successfully.');
    } catch (e: any) { setNotice(e.message || 'Authentication failed'); }
    finally { setBusy(false); }
  };

  const filtered = useMemo(() => instruments.filter((item) => (category === 'All' || item.category === category) && (item.symbol.toLowerCase().includes(search.toLowerCase()) || (item.display_name || '').toLowerCase().includes(search.toLowerCase()))), [instruments, category, search]);
  const choosePair = (pair: string) => { setSymbol(pair); setTab('Charts'); };
  const toggleWatch = (pair: string) => {
    setSelected((current) => {
      if (current.includes(pair)) return current.filter((x) => x !== pair);
      if (current.length >= 5) { setNotice('You can monitor up to five pairs. Remove one before adding another.'); return current; }
      return [...current, pair];
    });
  };
  const refreshAll = async () => {
    if (!session) return;
    setRefreshing(true);
    try {
      await loadProfile(session);
      await loadQuotes(selected, session);
      if (tab === 'Charts') await loadCandles(session, symbol, timeframe);
      if (tab === 'Account') await loadPositions(session);
    } finally { setRefreshing(false); }
  };

  if (!authReady) return <SafeAreaView style={s.root}><StatusBar barStyle="light-content"/><View style={s.center}><ActivityIndicator color={C.blue}/><Text style={s.muted}>Starting DXB BOT SIGNALS…</Text></View></SafeAreaView>;

  if (!session) return <SafeAreaView style={s.root}><StatusBar barStyle="light-content"/><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={s.authWrap}>
    <View style={s.brandMark}><Text style={s.brandMarkText}>DXB</Text></View>
    <Text style={s.brand}>DXB BOT SIGNALS</Text><Text style={s.subBrand}>PROFESSIONAL MARKET WORKSPACE</Text>
    <Panel style={{ width: '100%', marginTop: 28 }}>
      <Text style={s.heading}>{register ? 'Create your account' : 'Welcome back'}</Text>
      <Text style={[s.muted, { marginBottom: 20 }]}>Sign in with the same account you use on the DXB website.</Text>
      <Field label="EMAIL ADDRESS" value={email} onChangeText={setEmail} placeholder="name@example.com" keyboardType="email-address"/>
      <Field label="PASSWORD" value={password} onChangeText={setPassword} placeholder="Your password" secureTextEntry/>
      <Action label={busy ? 'PLEASE WAIT…' : register ? 'CREATE ACCOUNT' : 'SIGN IN'} onPress={doAuth} disabled={busy}/>
      <Pressable onPress={() => { setRegister(!register); setNotice(''); }} style={{ padding: 14, alignItems: 'center' }}><Text style={s.link}>{register ? 'Already have an account? Sign in' : 'New member? Create an account'}</Text></Pressable>
      {!!notice && <Text style={s.notice}>{notice}</Text>}
      {!supabaseConfigured && <Text style={s.warning}>Setup required: add your Supabase publishable key to the Expo environment before authentication can work.</Text>}
    </Panel>
    <Text style={[s.muted, { marginTop: 22, textAlign: 'center' }]}>Secure sign-in · Existing membership · Android app</Text>
  </KeyboardAvoidingView></SafeAreaView>;

  const active = Boolean(subscription) || profile?.role === 'admin';
  const renderQuote = (pair: string) => {
    const q = quotes[pair];
    return <Panel key={pair} style={{ marginBottom: 10 }}>
      <View style={s.rowBetween}><Pressable onPress={() => choosePair(pair)}><Text style={s.symbol}>{pair}</Text><Text style={s.tiny}>SIFTINGIO REFERENCE</Text></Pressable><Text style={[s.pill, { color: q ? C.green : C.amber }]}>{q ? (q.cached ? 'CACHED' : 'AVAILABLE') : 'WAITING'}</Text></View>
      <View style={[s.rowBetween, { marginTop: 14 }]}>
        <View><Text style={s.label}>BID</Text><Text style={s.quote}>{q ? money(q.bid) : '—'}</Text></View>
        <View><Text style={s.label}>ASK</Text><Text style={[s.quote, { color: C.blue }]}>{q ? money(q.ask) : '—'}</Text></View>
        <View><Text style={s.label}>SPREAD</Text><Text style={s.quote}>{q ? money(q.spread, 8) : '—'}</Text></View>
      </View>
      {!!quoteErrors[pair] && <Text style={s.warning}>{quoteErrors[pair]}</Text>}
      {!!q?.updated_at && <Text style={s.tiny}>Quote timestamp: {new Date(q.updated_at).toLocaleString()}</Text>}
    </Panel>;
  };

  const renderHome = () => <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshAll} tintColor={C.blue}/>}>
    <View style={s.rowBetween}><View><Text style={s.eyebrow}>WELCOME BACK</Text><Text style={s.heading}>{profile?.full_name || profile?.email || session.user.email || 'Trader'}</Text></View><View style={s.statusDot}><Text style={{ color: C.green, fontWeight: '800' }}>● ONLINE</Text></View></View>
    <Panel><Text style={s.label}>MEMBERSHIP STATUS</Text><Text style={[s.bigValue, { color: active ? C.green : C.amber }]}>{profile?.role === 'admin' ? 'ADMIN' : subscription ? 'ACTIVE' : 'FREE ACCESS'}</Text><Text style={s.muted}>{subscription ? `${subscription.plans?.name || 'Subscription'} · valid until ${new Date(subscription.expires_at).toLocaleDateString()}` : profile?.role === 'admin' ? 'Administrator access' : 'Basic chart access. Subscribe on the website to unlock member tools.'}</Text></Panel>
    <View style={s.sectionHeader}><Text style={s.sectionTitle}>YOUR WATCHLIST</Text><Pressable onPress={() => setTab('Watchlist')}><Text style={s.link}>View all →</Text></Pressable></View>
    {selected.slice(0, 3).map(renderQuote)}
    <Panel><Text style={s.sectionTitle}>MARKET DATA SOURCE</Text><Text style={s.muted}>SiftingIO reference prices. These are aggregated market quotes, not executable broker prices. MT5 broker Bid / Ask is separate and requires your personal bridge.</Text></Panel>
    <Action label="OPEN LIVE CHARTS" onPress={() => setTab('Charts')}/>
  </ScrollView>;

  const renderWatchlist = () => <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshAll} tintColor={C.blue}/>}>
    <Text style={s.heading}>Market Watch</Text><Text style={s.muted}>Choose up to five instruments for automatic quote monitoring.</Text>
    {selected.length ? selected.map(renderQuote) : <Panel><Text style={s.muted}>No pairs selected. Open Find Pairs to add instruments.</Text></Panel>}
    <Action label="MANAGE / REPLACE PAIRS" onPress={() => setTab('Pairs')}/>
  </ScrollView>;

  const renderPairs = () => <View style={{ flex: 1 }}>
    <View style={{ padding: 16, paddingBottom: 8 }}><Text style={s.heading}>Find Pairs</Text><Text style={s.muted}>Forex · Crypto · Gold · Silver</Text>
      <TextInput value={search} onChangeText={setSearch} placeholder="Search EURUSD, BTCUSD, Gold…" placeholderTextColor="#60758b" style={s.input}/>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>{['All','Forex','Crypto','Precious Metals'].map((v) => <Pressable key={v} onPress={() => setCategory(v)} style={[s.filter, category === v && s.filterActive]}><Text style={{ color: category === v ? C.blue : C.muted, fontWeight: '700' }}>{v}</Text></Pressable>)}</ScrollView>
      <Text style={s.tiny}>{selected.length}/5 WATCHLIST SLOTS USED · TAP + TO ADD OR − TO REMOVE</Text>
    </View>
    <FlatList data={filtered} keyExtractor={(item) => item.symbol} contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }} renderItem={({ item }) => {
      const onList = selected.includes(item.symbol);
      return <Pressable onPress={() => choosePair(item.symbol)} style={s.pairRow}><View><Text style={s.pairName}>{item.symbol}</Text><Text style={s.tiny}>{item.display_name || item.category}</Text></View><Pressable onPress={() => toggleWatch(item.symbol)} style={[s.addButton, onList && s.removeButton]}><Text style={{ color: onList ? C.red : C.green, fontSize: 20, fontWeight: '900' }}>{onList ? '−' : '+'}</Text></Pressable></Pressable>;
    }}/>
  </View>;

  const renderCharts = () => <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshAll} tintColor={C.blue}/>}>
    <Text style={s.heading}>Live Charts</Text><View style={s.rowBetween}><Text style={s.muted}>Automatic MT5 / SiftingIO source switching.</Text><Text style={{ color: chartSource === 'MT5' ? C.green : C.blue, fontSize: 10, fontWeight: '900' }}>{chartSource === 'MT5' ? '● MT5 BROKER LIVE' : '● SIFTINGIO FALLBACK'}</Text></View>
    {bridgeConnected && chartSource !== 'MT5' && <Text style={s.warning}>MT5 bridge is connected. Waiting for broker candle history for {symbol} {timeframe}; showing SiftingIO temporarily.</Text>}
    <Panel><Text style={s.label}>INSTRUMENT</Text><ScrollView horizontal showsHorizontalScrollIndicator={false}>{instruments.map((item) => <Pressable key={item.symbol} onPress={() => setSymbol(item.symbol)} style={[s.filter, symbol === item.symbol && s.filterActive]}><Text style={{ color: symbol === item.symbol ? C.blue : C.muted, fontWeight: '700' }}>{item.symbol}</Text></Pressable>)}</ScrollView>
    <Text style={[s.label, { marginTop: 14 }]}>TIMEFRAME</Text><ScrollView horizontal showsHorizontalScrollIndicator={false}>{TF.map((tf) => <Pressable key={tf} onPress={() => setTimeframe(tf)} style={[s.filter, timeframe === tf && s.filterActive]}><Text style={{ color: timeframe === tf ? C.blue : C.muted, fontWeight: '700' }}>{tf}</Text></Pressable>)}</ScrollView></Panel>
    {renderQuote(symbol)}
    <Panel><View style={s.rowBetween}><Text style={s.sectionTitle}>{symbol} · {timeframe}</Text><Text style={s.tiny}>{candles.length} BARS</Text></View>
      {candles.length ? <CandlestickChart candles={candles.slice(-80)} height={290}/> : <Text style={s.muted}>No candles loaded yet. Check membership access and SiftingIO feed availability.</Text>}
    </Panel>
    <Text style={s.tiny}>Chart data is aggregated reference data and may differ from your broker's execution prices.</Text>
  </ScrollView>;

  const renderAccount = () => <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refreshAll} tintColor={C.blue}/>}>
    <Text style={s.heading}>Account</Text><Panel><Text style={s.label}>SIGNED IN AS</Text><Text style={s.symbol}>{session.user.email}</Text><Text style={s.muted}>Role: {profile?.role || 'Member'} · Account: {profile?.account_status || 'Checking'}</Text></Panel>
    <Panel><Text style={s.label}>SUBSCRIPTION</Text><Text style={[s.bigValue, { color: active ? C.green : C.amber }]}>{subscription ? 'ACTIVE' : profile?.role === 'admin' ? 'ADMIN' : 'NO ACTIVE PLAN'}</Text><Text style={s.muted}>{subscription ? `${subscription.plans?.name || 'Plan'} · expires ${new Date(subscription.expires_at).toLocaleString()}` : 'Manage plans and payments on the DXB BOT SIGNALS website.'}</Text></Panel>
    <BridgeConnectPanel session={session} onNotice={setNotice}/>
    <Panel><Text style={s.sectionTitle}>MT5 ACCOUNT</Text>{positions ? <><View style={s.metricGrid}><View><Text style={s.label}>BALANCE</Text><Text style={s.quote}>{money(positions.balance, 2)} {positions.currency}</Text></View><View><Text style={s.label}>EQUITY</Text><Text style={s.quote}>{money(positions.equity, 2)} {positions.currency}</Text></View><View><Text style={s.label}>FREE MARGIN</Text><Text style={s.quote}>{money(positions.free_margin, 2)}</Text></View><View><Text style={s.label}>OPEN POSITIONS</Text><Text style={s.quote}>{positions.positions?.length || 0}</Text></View></View>{(positions.positions || []).map((p: any) => <View key={String(p.ticket)} style={s.candleRow}><Text style={s.pairName}>{p.symbol} · {p.side}</Text><Text style={{ color: Number(p.profit) >= 0 ? C.green : C.red, fontWeight: '800' }}>{money(p.profit, 2)}</Text></View>)}</> : <Text style={s.muted}>No MT5 account snapshot received. Connect your personal bridge on your Windows PC. Your PC and MT5 terminal must remain running for live account updates.</Text>}</Panel>
    <Panel><Text style={s.sectionTitle}>MORE TOOLS</Text><Text style={s.muted}>The website currently provides the full subscription payment flow, admin portal, P/L calculator, and bridge setup. These native screens will be added in the next app milestones.</Text><Action label="SIGN OUT" secondary onPress={() => Alert.alert('Sign out?', 'You can sign in again with the same account.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Sign out', style: 'destructive', onPress: () => supabase.auth.signOut({ scope: 'local' }) }])}/></Panel>
  </ScrollView>;

  const renderMarket = () => <MarketScreen instruments={instruments} session={session!} onSelect={choosePair}/>;
  const screens: Record<Tab, () => React.ReactNode> = { Home: renderHome, Watchlist: renderWatchlist, Pairs: renderPairs, Market: renderMarket, Charts: renderCharts, Account: renderAccount };
  return <SafeAreaView style={s.root}>
    <StatusBar barStyle="light-content"/>
    <View style={s.topbar}><View><Text style={s.topBrand}>DXB <Text style={{ color: C.blue }}>BOT</Text> SIGNALS</Text><Text style={s.tiny}>MARKET INTELLIGENCE</Text></View><View style={s.liveTag}><View style={s.liveDot}/><Text style={{ color: C.green, fontSize: 10, fontWeight: '900' }}>SIGNED IN</Text></View></View>
    <View style={{ flex: 1 }}>{screens[tab]()}</View>
    {!!notice && <Pressable onPress={() => setNotice('')} style={s.noticeBar}><Text style={s.notice}>{notice}</Text><Text style={s.noticeDismiss}>×</Text></Pressable>}
    <View style={s.tabbar}>{(['Home','Watchlist','Pairs','Market','Charts','Account'] as Tab[]).map((item) => <Pressable key={item} onPress={() => { setTab(item); setNotice(''); }} style={s.tabItem}><Text style={[s.tabIcon, tab === item && { color: C.blue }]}>{({ Home: '⌂', Watchlist: '◫', Pairs: '⌕', Market: '↗', Charts: '▥', Account: '◎' } as any)[item]}</Text><Text style={[s.tabText, tab === item && { color: C.blue, fontWeight: '900' }]}>{item}</Text></Pressable>)}</View>
  </SafeAreaView>;
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14 },
  authWrap: { flex: 1, justifyContent: 'center', padding: 22 },
  brandMark: { width: 62, height: 62, borderRadius: 18, backgroundColor: '#10304a', borderWidth: 1, borderColor: '#246087', alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  brandMarkText: { color: C.blue, fontSize: 22, fontWeight: '900' },
  brand: { color: C.text, fontSize: 24, fontWeight: '900', textAlign: 'center', marginTop: 15, letterSpacing: 1 },
  subBrand: { color: C.muted, fontSize: 9, textAlign: 'center', letterSpacing: 2, marginTop: 6 },
  topbar: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderColor: C.line },
  topBrand: { color: C.text, fontSize: 16, fontWeight: '900', letterSpacing: .5 },
  liveTag: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 30, borderWidth: 1, borderColor: '#1c5945', backgroundColor: '#0b251f', paddingHorizontal: 10, paddingVertical: 7 },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.green },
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
  statusDot: { padding: 8, borderRadius: 30, backgroundColor: '#0b251f' },
  pill: { fontSize: 9, fontWeight: '900', letterSpacing: .8 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 },
  link: { color: C.blue, fontSize: 12, fontWeight: '800' },
  action: { backgroundColor: C.blue, borderRadius: 11, padding: 14, alignItems: 'center', marginTop: 5 },
  actionSecondary: { backgroundColor: '#1a2b40', borderWidth: 1, borderColor: '#3a526b' },
  actionText: { color: '#061321', fontSize: 12, fontWeight: '900', letterSpacing: .7 },
  input: { color: C.text, backgroundColor: C.card2, borderColor: C.line, borderWidth: 1, borderRadius: 11, paddingHorizontal: 13, paddingVertical: 12, fontSize: 14 },
  filter: { paddingHorizontal: 12, paddingVertical: 9, borderRadius: 9, borderWidth: 1, borderColor: C.line, marginRight: 7, backgroundColor: C.card2 },
  filterActive: { borderColor: '#1673a5', backgroundColor: '#102d43' },
  pairRow: { minHeight: 62, borderBottomWidth: 1, borderColor: C.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 5 },
  pairName: { color: C.text, fontSize: 14, fontWeight: '900' },
  addButton: { width: 38, height: 38, borderRadius: 11, backgroundColor: '#0b2a20', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#1b5a42' },
  removeButton: { backgroundColor: '#321c27', borderColor: '#673246' },
  candleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderColor: C.line, gap: 8 },
  metricGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 18 },
  noticeBar: { marginHorizontal: 12, marginBottom: 7, padding: 11, borderRadius: 10, borderWidth: 1, borderColor: '#6b4f1d', backgroundColor: '#2a2111', flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  notice: { color: '#f5d28a', fontSize: 11, flex: 1, lineHeight: 16 },
  warning: { color: C.amber, fontSize: 11, lineHeight: 16, marginTop: 9 },
  noticeDismiss: { color: C.amber, fontSize: 18, fontWeight: '900' },
  tabbar: { flexDirection: 'row', justifyContent: 'space-around', paddingTop: 9, paddingBottom: Platform.OS === 'android' ? 9 : 17, backgroundColor: '#091625', borderTopWidth: 1, borderColor: C.line },
  tabItem: { flex: 1, alignItems: 'center', gap: 3, paddingVertical: 3 },
  tabIcon: { color: C.muted, fontSize: 20, fontWeight: '800' },
  tabText: { color: C.muted, fontSize: 9, fontWeight: '700' },
});
