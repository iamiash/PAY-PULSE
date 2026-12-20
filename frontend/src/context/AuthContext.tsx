import React, { createContext, useContext, useState, useEffect } from 'react';
import { User } from '../types';
import { userApi } from '../api/userApi';
import tokenStorage from '../api/tokenStorage';
import { authApi } from '../api/authApi';

interface AuthContextType {
  user: User | null;
  token: string | null;
  login: (token: string, user: User, refreshToken?: string, sessionId?: string) => void;
  logout: () => void;
  updateUser: (user: User) => void;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  token: null,
  login: () => {},
  logout: () => {},
  updateUser: () => {},
  loading: true,
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>((tokenStorage.getUser() as any) || null);
  const [token, setToken] = useState<string | null>(tokenStorage.getAccessToken());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const onExpired = () => logout();
    const onRefreshed = () => setToken(tokenStorage.getAccessToken());
    window.addEventListener('paypulse:auth-expired', onExpired);
    window.addEventListener('paypulse:auth-refreshed', onRefreshed);
    return () => {
      window.removeEventListener('paypulse:auth-expired', onExpired);
      window.removeEventListener('paypulse:auth-refreshed', onRefreshed);
    };
  }, []);

  useEffect(() => {
    if (token) {
      userApi
        .getProfile()
        .then((res) => {
          if (
            res.data.account_status === 'SUSPENDED' ||
            res.data.account_status === 'BANNED' ||
            res.data.account_status === 'DEACTIVATED' ||
            res.data.account_status === 'DELETED'
          ) {
            logout();
          } else {
            setUser(res.data);
            tokenStorage.setAuth({ accessToken: token, user: res.data as any });
          }
        })
        .catch(() => logout())
        .finally(() => setLoading(false));
    } else {
      setLoading(false);
    }
  }, [token]);

  const login = (newToken: string, newUser: User, refreshToken?: string, sessionId?: string) => {
    tokenStorage.setAuth({ accessToken: newToken, refreshToken, sessionId, user: newUser as any });
    setToken(newToken);
    setUser(newUser);
  };

  const logout = () => {
    void authApi.logout().finally(() => {
      tokenStorage.clear();
      setToken(null);
      setUser(null);
    });
  };

  const updateUser = (updatedUser: User) => {
    setUser(updatedUser);
    const accessToken = tokenStorage.getAccessToken();
    if (accessToken) tokenStorage.setAuth({ accessToken, user: updatedUser as any });
  };

  return (
    <AuthContext.Provider value={{ user, token, login, logout, updateUser, loading }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);

export default AuthContext;
