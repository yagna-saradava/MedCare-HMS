import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import {
  apiFetch,
  clearStoredToken,
  getStoredToken,
  registerUnauthorizedHandler,
  setStoredToken,
} from '../api/client';
import type { AuthUser, UserRole } from '../types/hms';

interface LoginResponse {
  access_token: string;
  token_type: string;
  role: UserRole;
  username: string;
  qualifications?: string | null;
  active_hours?: string | null;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<AuthUser>;
  logout: (reason?: string) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const logout = useCallback((reason?: string) => {
    clearStoredToken(reason);
    setUser(null);
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler((reason) => {
      setUser(null);
      clearStoredToken(reason);
    });

    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }

    apiFetch<AuthUser>('/api/auth/me')
      .then((me) => setUser(me))
      .catch(() => {
        clearStoredToken('Session expired. Please sign in again.');
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const form = new URLSearchParams();
    form.append('username', username.trim());
    form.append('password', password);

    const data = await apiFetch<LoginResponse>(
      '/api/auth/login',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
      },
      true
    );

    setStoredToken(data.access_token);
    const authUser: AuthUser = {
      username: data.username,
      role: data.role,
      qualifications: data.qualifications,
      active_hours: data.active_hours,
    };
    setUser(authUser);
    return authUser;
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
