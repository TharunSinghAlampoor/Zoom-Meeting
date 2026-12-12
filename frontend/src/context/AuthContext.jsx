import { createContext, useCallback, useEffect, useRef, useState } from 'react';
import { fetchCurrentUser, loginUser, registerUser, updateMyPreferences, updateMyProfile } from '../api/auth';
import {
  clearStoredTokens,
  getStoredToken,
  registerUnauthorizedHandler,
  setStoredTokens,
} from '../api/client';
import {
  applyGlobalPreferences,
  normalizeUserPreferences,
} from '../utils/userPreferences';

export const AuthContext = createContext(null);

function normalizeUser(profile) {
  if (!profile) {
    return null;
  }
  const fullName = profile.fullName || profile.name || profile.email || 'User';
  return {
    ...profile,
    name: profile.name || fullName,
    fullName,
    preferences: normalizeUserPreferences(profile.preferences),
  };
}

function mergePreferenceSections(currentPrefs, partialPrefs) {
  const base = normalizeUserPreferences(currentPrefs);
  if (!partialPrefs || typeof partialPrefs !== 'object') {
    return base;
  }
  const next = { ...base };
  for (const section of Object.keys(base)) {
    if (partialPrefs[section] && typeof partialPrefs[section] === 'object') {
      next[section] = { ...base[section], ...partialPrefs[section] };
    }
  }
  return next;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(() => getStoredToken());
  const [loading, setLoading] = useState(() => Boolean(getStoredToken()));

  const confirmedUserRef = useRef(null);
  const prefQueueRef = useRef(Promise.resolve());
  const pendingPrefCountRef = useRef(0);
  const authEpochRef = useRef(0);

  const logout = useCallback(() => {
    authEpochRef.current += 1;
    pendingPrefCountRef.current = 0;
    confirmedUserRef.current = null;
    clearStoredTokens();
    setToken(null);
    setUser(null);
    applyGlobalPreferences(null);
  }, []);

  useEffect(() => {
    return registerUnauthorizedHandler(() => {
      authEpochRef.current += 1;
      pendingPrefCountRef.current = 0;
      confirmedUserRef.current = null;
      setToken(null);
      setUser(null);
      applyGlobalPreferences(null);
    });
  }, []);

  useEffect(() => {
    const activePrefs = normalizeUserPreferences(user?.preferences);
    applyGlobalPreferences(activePrefs);

    if (typeof window === 'undefined' || !window.matchMedia) {
      return undefined;
    }
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSchemeChange = () => applyGlobalPreferences(activePrefs);
    mq.addEventListener?.('change', onSchemeChange);
    return () => mq.removeEventListener?.('change', onSchemeChange);
  }, [user?.preferences]);

  useEffect(() => {
    let active = true;
    const storedToken = getStoredToken();

    if (!storedToken) {
      setLoading(false);
      return undefined;
    }

    setLoading(true);
    fetchCurrentUser()
      .then((profile) => {
        if (active) {
          const normalized = normalizeUser(profile);
          authEpochRef.current += 1;
          pendingPrefCountRef.current = 0;
          confirmedUserRef.current = normalized;
          setUser(normalized);
          setToken(storedToken);
        }
      })
      .catch(() => {
        if (active) {
          authEpochRef.current += 1;
          pendingPrefCountRef.current = 0;
          confirmedUserRef.current = null;
          clearStoredTokens();
          setToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const applyAuthSession = useCallback((authData) => {
    setStoredTokens(authData.accessToken, authData.refreshToken);
    const normalized = normalizeUser(authData.user);
    authEpochRef.current += 1;
    pendingPrefCountRef.current = 0;
    confirmedUserRef.current = normalized;
    setToken(authData.accessToken);
    setUser(normalized);
    return authData;
  }, []);

  const login = useCallback(
    async (email, password) => {
      const authData = await loginUser({ email, password });
      return applyAuthSession(authData);
    },
    [applyAuthSession]
  );

  const register = useCallback(async (name, email, password) => {
    return registerUser({ name, email, password });
  }, []);

  const updateProfile = useCallback(async (payload) => {
    const epoch = authEpochRef.current;
    const updated = await updateMyProfile(payload);
    const normalized = normalizeUser(updated);
    if (epoch === authEpochRef.current) {
      confirmedUserRef.current = normalized;
      setUser(normalized);
    }
    return normalized;
  }, []);

  const updatePreferences = useCallback((partialPrefs) => {
    const epoch = authEpochRef.current;
    pendingPrefCountRef.current += 1;
    setUser((prev) => {
      if (!prev) {
        return prev;
      }
      return {
        ...prev,
        preferences: mergePreferenceSections(prev.preferences, partialPrefs),
      };
    });

    const run = prefQueueRef.current.then(async () => {
      if (epoch !== authEpochRef.current) {
        return null;
      }
      try {
        const updated = await updateMyPreferences(partialPrefs);
        const normalized = normalizeUser(updated);
        if (epoch === authEpochRef.current) {
          confirmedUserRef.current = normalized;
          pendingPrefCountRef.current = Math.max(0, pendingPrefCountRef.current - 1);
          if (pendingPrefCountRef.current === 0) {
            setUser(normalized);
          }
        }
        return normalized;
      } catch (err) {
        if (epoch === authEpochRef.current) {
          pendingPrefCountRef.current = Math.max(0, pendingPrefCountRef.current - 1);
          if (pendingPrefCountRef.current === 0 && confirmedUserRef.current) {
            setUser(confirmedUserRef.current);
          }
        }
        throw err;
      }
    });

    prefQueueRef.current = run.catch(() => {});
    return run;
  }, []);

  const preferences = normalizeUserPreferences(user?.preferences);

  const value = {
    user,
    token,
    loading,
    preferences,
    isAuthenticated: Boolean(user && token),
    login,
    applyAuthSession,
    register,
    logout,
    updateProfile,
    updatePreferences,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
