/** Who is signed in, the sign-in dialog and short messages. */
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { getStoredToken, getStoredUser, setStoredAuth } from '../lib/storage';
import type { User } from '../types';

interface Session {
  user: User | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string, name: string) => Promise<void>;
  signOut: () => void;
  update: (u: User) => void;
  dialog: { open: boolean; reason: string };
  ask: (reason?: string) => void;
  close: () => void;
  toast: (text: string) => void;
  message: { id: number; text: string } | null;
}
const Ctx = createContext<Session | null>(null);
export const useSession = (): Session => useContext(Ctx)!;

export const SessionProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => getStoredUser());
  const [dialog, setDialog] = useState({ open: false, reason: '' });
  const [message, setMessage] = useState<Session['message']>(null);

  const toast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setMessage({ id, text });
    window.setTimeout(() => setMessage((m) => (m?.id === id ? null : m)), 4200);
  }, []);
  const accept = useCallback((r: { token: string; user: User }) => { setStoredAuth(r.token, r.user); setUser(r.user); setDialog({ open: false, reason: '' }); }, []);

  useEffect(() => {
    if (!getStoredToken()) return;
    api.me().then((u) => { setUser(u); setStoredAuth(getStoredToken(), u); }).catch((e) => { if (e instanceof ApiError && e.status === 401) { setStoredAuth(null, null); setUser(null); } });
  }, []);

  return (
    <Ctx.Provider value={{
      user, dialog, message, toast,
      signIn: async (email, password) => { const r = await api.login(email, password); accept(r); toast(`Signed in as ${r.user.name}`); },
      signUp: async (email, password, name) => { const r = await api.signup(email, password, name); accept(r); toast(`Account created. Welcome, ${r.user.name}`); },
      signOut: () => { setStoredAuth(null, null); setUser(null); toast('Signed out'); },
      update: (u) => { setUser(u); setStoredAuth(getStoredToken(), u); },
      ask: (reason = '') => setDialog({ open: true, reason }),
      close: () => setDialog({ open: false, reason: '' }),
    }}>{children}</Ctx.Provider>
  );
};
