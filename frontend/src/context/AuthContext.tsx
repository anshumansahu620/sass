import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  clearStoredTokens,
  decodeJwt,
  fetchMyGroups,
  fetchMyProfile,
  getAccessToken,
  getRefreshToken,
  getStoredActiveGroupId,
  refreshAccessTokenSingleFlight,
  setStoredActiveGroupId,
  subscribeTokenChanges,
} from '../lib/api';
import type { Group, JwtClaims, UserProfile } from '../types/api';

interface AuthContextValue {
  accessToken: string;
  refreshToken: string;
  claims: JwtClaims | null;
  profile: UserProfile | null;
  isAuthenticated: boolean;
  isInitializing: boolean;
  groups: Group[];
  activeGroupId: string;
  activeGroup: Group | null;
  setActiveGroupId: (id: string) => void;
  reloadGroups: () => Promise<Group[]>;
  reloadProfile: () => Promise<UserProfile | null>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [accessToken, setAccessToken] = useState<string>(() => getAccessToken());
  const [refreshToken, setRefreshToken] = useState<string>(() => getRefreshToken());
  const [isInitializing, setIsInitializing] = useState<boolean>(true);
  const [groups, setGroups] = useState<Group[]>([]);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [activeGroupId, setActiveGroupIdState] = useState<string>(() => getStoredActiveGroupId());

  const claims = useMemo(() => (accessToken ? decodeJwt(accessToken) : null), [accessToken]);

  const setActiveGroupId = useCallback((id: string) => {
    setActiveGroupIdState(id);
    setStoredActiveGroupId(id);
  }, []);

  const reloadGroups = useCallback(async () => {
    if (!getAccessToken()) {
      setGroups([]);
      return [];
    }
    try {
      const list = await fetchMyGroups();
      setGroups(list);
      const current = getStoredActiveGroupId();
      if (list.length > 0 && (!current || !list.some((g) => g.id === current))) {
        setActiveGroupId(list[0].id);
      } else if (list.length === 0) {
        setActiveGroupId('');
      }
      return list;
    } catch {
      return [];
    }
  }, [setActiveGroupId]);

  const reloadProfile = useCallback(async () => {
    if (!getAccessToken()) {
      setProfile(null);
      return null;
    }
    try {
      const next = await fetchMyProfile();
      setProfile(next);
      return next;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    return subscribeTokenChanges((nextAccess, nextRefresh) => {
      setAccessToken(nextAccess);
      setRefreshToken(nextRefresh);
    });
  }, []);

  useEffect(() => {
    let mounted = true;
    async function bootstrap() {
      const token = getAccessToken();
      const parsed = token ? decodeJwt(token) : null;
      const isExpired = Boolean(parsed?.exp && parsed.exp * 1000 <= Date.now());

      if (token && isExpired) {
        const refreshed = await refreshAccessTokenSingleFlight();
        if (!refreshed && mounted) {
          setGroups([]);
          setProfile(null);
          setIsInitializing(false);
          return;
        }
      }

      if (getAccessToken()) {
        await Promise.all([reloadGroups(), reloadProfile()]);
      }
      if (mounted) setIsInitializing(false);
    }

    bootstrap();
    return () => {
      mounted = false;
    };
  }, [reloadGroups, reloadProfile]);

  useEffect(() => {
    if (accessToken) {
      reloadGroups();
      reloadProfile();
    } else {
      setGroups([]);
      setProfile(null);
    }
  }, [accessToken, reloadGroups, reloadProfile]);

  const logout = useCallback(() => {
    clearStoredTokens();
    setStoredActiveGroupId('');
    setActiveGroupIdState('');
    setGroups([]);
    setProfile(null);
  }, []);

  const activeGroup = useMemo(
    () => groups.find((g) => g.id === activeGroupId) || groups[0] || null,
    [groups, activeGroupId]
  );

  const value: AuthContextValue = {
    accessToken,
    refreshToken,
    claims,
    profile,
    isAuthenticated: Boolean(accessToken),
    isInitializing,
    groups,
    activeGroupId: activeGroup?.id || activeGroupId,
    activeGroup,
    setActiveGroupId,
    reloadGroups,
    reloadProfile,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
