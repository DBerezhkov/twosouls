import { io, type Socket } from 'socket.io-client';

export const socket: Socket = io({ transports: ['websocket', 'polling'] });

const TOKEN_KEY = 'twosouls_token';
const NAME_KEY = 'twosouls_name';

export function getToken(): string {
  let t = localStorage.getItem(TOKEN_KEY);
  if (!t) {
    t = crypto.randomUUID();
    localStorage.setItem(TOKEN_KEY, t);
  }
  return t;
}
export function setToken(t: string) { localStorage.setItem(TOKEN_KEY, t); }
export function getName(): string { return localStorage.getItem(NAME_KEY) ?? ''; }
export function setName(n: string) { localStorage.setItem(NAME_KEY, n); }

export function call<T = any>(ev: string, d?: unknown): Promise<T> {
  return new Promise(r => socket.emit(ev, d ?? {}, r));
}

export async function hello() {
  return call<{ worlds: WorldSummary[]; error?: string }>('hello', { token: getToken(), name: getName() });
}

export interface WorldSummary {
  id: string; code: string; started: boolean; slot: number; me: string; partner: string | null; day: number;
  levels: { name: string; cls: string; level: number }[];
}
