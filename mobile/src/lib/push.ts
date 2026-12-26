import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { API_URL } from './api';

export type PushPreferences = {
  new_signal: boolean;
  entry_reached: boolean;
  tp1_reached: boolean;
  sl_reached: boolean;
};

const PROJECT_ID = 'ebebdf22-7c3e-4346-82d7-ff457ec01255';

async function apiRequest<T>(path: string, accessToken: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(API_URL + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + accessToken,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.detail || 'Notification request failed (' + response.status + ').');
  return result as T;
}

export async function registerPushDevice(accessToken: string): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('trading-signals', {
      name: 'Trading signals',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 150, 250],
      lightColor: '#38bdf8',
    });
  }
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted) permission = await Notifications.requestPermissionsAsync();
  if (!permission.granted) throw new Error('Android notification permission was not granted.');
  const token = await Notifications.getExpoPushTokenAsync({ projectId: PROJECT_ID });
  await apiRequest('/v1/mobile/push/register', accessToken, 'POST', { expo_push_token: token.data });
}

export async function loadPushPreferences(accessToken: string): Promise<PushPreferences> {
  const result = await apiRequest<{ preferences: PushPreferences }>('/v1/mobile/push/preferences', accessToken);
  return result.preferences;
}

export async function savePushPreferences(accessToken: string, preferences: PushPreferences): Promise<PushPreferences> {
  const result = await apiRequest<{ preferences: PushPreferences }>('/v1/mobile/push/preferences', accessToken, 'PUT', { preferences });
  return result.preferences;
}

export async function sendPushTest(accessToken: string): Promise<void> {
  await apiRequest('/v1/mobile/push/test', accessToken, 'POST');
}
