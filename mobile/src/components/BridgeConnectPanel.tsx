import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';
import type { Session } from '@supabase/supabase-js';
import { apiGet, API_URL } from '../lib/api';
import { supabase } from '../lib/supabase';

const colors = { card: '#101d2e', line: '#24364b', text: '#edf5ff', muted: '#91a5bb', blue: '#38bdf8', green: '#34d399', red: '#fb7185', amber: '#fbbf24' };

type Props = { session: Session; onNotice: (message: string) => void };

export default function BridgeConnectPanel({ session, onNotice }: Props) {
  const [active, setActive] = useState(false);
  const [connected, setConnected] = useState(false);
  const [lastSeen, setLastSeen] = useState<string | null>(null);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const { data, error } = await supabase.rpc('get_my_mt5_bridge_token_status');
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      setActive(Boolean(row?.active));
      const status = await apiGet<{ connected: boolean; last_seen_at?: string | null }>('/v1/bridge/status', session.access_token);
      setConnected(Boolean(status.connected));
      setLastSeen(status.last_seen_at || null);
    } catch (error: any) {
      onNotice(error?.message || 'Could not check your MT5 bridge status.');
    } finally {
      setChecking(false);
    }
  }, [session.access_token, onNotice]);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 10000);
    return () => clearInterval(timer);
  }, [refresh]);

  const generate = async () => {
    setBusy(true);
    setToken('');
    try {
      const { data, error } = await supabase.rpc('create_my_mt5_bridge_token');
      if (error) throw error;
      if (typeof data !== 'string' || data.length < 32) throw new Error('The server did not return a valid bridge token.');
      setToken(data);
      setActive(true);
      onNotice('Permanent personal MT5 bridge token created. Copy it into bridge/.env.personal on your Windows PC.');
    } catch (error: any) {
      onNotice(error?.message || 'Could not generate a personal MT5 bridge token.');
    } finally {
      setBusy(false);
    }
  };

  const revoke = () => {
    Alert.alert('Revoke MT5 connection?', 'The Windows bridge will stop sending account data. You can generate a new token later.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Revoke', style: 'destructive', onPress: async () => {
        setBusy(true);
        try {
          const { error } = await supabase.rpc('revoke_my_mt5_bridge_token');
          if (error) throw error;
          setToken('');
          setActive(false);
          setConnected(false);
          onNotice('Your personal MT5 bridge token has been revoked.');
          await refresh();
        } catch (error: any) {
          onNotice(error?.message || 'Could not revoke the bridge token.');
        } finally {
          setBusy(false);
        }
      } }
    ]);
  };

  return <View style={{ backgroundColor: colors.card, borderColor: colors.line, borderWidth: 1, borderRadius: 14, padding: 16, gap: 10 }}>
    <Text style={{ color: colors.text, fontSize: 16, fontWeight: '800' }}>CONNECT YOUR MT5 TERMINAL</Text>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: connected ? colors.green : colors.amber }} />
      <Text style={{ color: connected ? colors.green : colors.amber, fontWeight: '800', fontSize: 12 }}>{checking ? 'CHECKING…' : connected ? 'BRIDGE CONNECTED' : active ? 'TOKEN ACTIVE · WAITING FOR PC' : 'NOT CONNECTED'}</Text>
      {checking && <ActivityIndicator size="small" color={colors.blue} />}
    </View>
    <Text style={{ color: colors.muted, fontSize: 12, lineHeight: 18 }}>
      Sign in to your broker directly in the MT5 desktop terminal on your Windows PC. DXB uses a private bridge token to receive your account balance and open positions. Your broker password stays inside MT5.
    </Text>
    {lastSeen && <Text style={{ color: colors.muted, fontSize: 11 }}>Last bridge update: {new Date(lastSeen).toLocaleString()}</Text>}
    {active && !token && <Text style={{ color: colors.amber, fontSize: 12, lineHeight: 18 }}>A permanent token is already active. Its original code cannot be displayed again. If you no longer have it, generate a replacement below and update the Windows bridge configuration.</Text>}
    {!!token && <View style={{ backgroundColor: '#07111f', borderWidth: 1, borderColor: colors.blue, borderRadius: 9, padding: 11, gap: 7 }}>
      <Text style={{ color: colors.amber, fontSize: 11, fontWeight: '900' }}>PRIVATE TOKEN · SHOWN ONCE</Text>
      <Text selectable style={{ color: '#bae6fd', fontSize: 12, lineHeight: 19 }}>{token}</Text>
      <Text style={{ color: colors.muted, fontSize: 11 }}>Long-press the token to select and copy it. Paste it into DXB_BRIDGE_TOKEN in bridge/.env.personal. Never share it or commit it to GitHub.</Text>
    </View>}
    <Pressable disabled={busy} onPress={generate} style={{ backgroundColor: colors.blue, padding: 12, borderRadius: 9, alignItems: 'center', opacity: busy ? 0.55 : 1 }}>
      <Text style={{ color: '#04111d', fontWeight: '900' }}>{busy ? 'PLEASE WAIT…' : active ? 'GENERATE REPLACEMENT TOKEN' : 'GENERATE PERMANENT BRIDGE TOKEN'}</Text>
    </Pressable>
    {active && <Pressable disabled={busy} onPress={revoke} style={{ borderWidth: 1, borderColor: colors.red, padding: 11, borderRadius: 9, alignItems: 'center', opacity: busy ? 0.55 : 1 }}>
      <Text style={{ color: colors.red, fontWeight: '800' }}>REVOKE TOKEN</Text>
    </Pressable>}
    <Pressable disabled={busy} onPress={refresh} style={{ padding: 8, alignItems: 'center' }}>
      <Text style={{ color: colors.blue, fontWeight: '700', fontSize: 12 }}>REFRESH CONNECTION STATUS</Text>
    </Pressable>
    <Text style={{ color: colors.muted, fontSize: 11, lineHeight: 17 }}>Keep your Windows PC awake, MT5 logged in, internet connected and personal bridge running. The token stays valid until you revoke it or generate a replacement. This connection is read-only; trade execution is not enabled.</Text>
  </View>;
}
