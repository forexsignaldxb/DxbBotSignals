export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'https://dxbbotsignals.onrender.com').replace(/\/$/, '');

export type Instrument = {
  symbol: string;
  category: string;
  display_name?: string;
  provider?: string;
};

export type Quote = {
  symbol: string;
  bid: number;
  ask: number;
  spread: number;
  updated_at?: string;
  provider?: string;
  cached?: boolean;
  price_basis?: string;
};

export async function apiGet<T>(path: string, accessToken: string): Promise<T> {
  const response = await fetch(API_URL + path, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.detail || `API request failed (${response.status})`);
  return body as T;
}

export async function apiRequest<T>(path: string, accessToken: string, method: 'POST' | 'PATCH' | 'DELETE', payload?: unknown): Promise<T> {
  const response = await fetch(API_URL + path, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
      ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.detail || `API request failed (${response.status})`);
  return body as T;
}
