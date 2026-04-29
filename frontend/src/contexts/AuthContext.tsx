import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from 'react';
import {
  CognitoUserPool,
  CognitoUser,
  AuthenticationDetails,
  CognitoUserSession,
  CognitoUserAttribute,
} from 'amazon-cognito-identity-js';
import type { AuthUser, UserFarm } from '../types/auth';

const userPool = new CognitoUserPool({
  UserPoolId: import.meta.env.VITE_COGNITO_USER_POOL_ID || '',
  ClientId: import.meta.env.VITE_COGNITO_CLIENT_ID || '',
});

interface AuthContextValue {
  user: AuthUser | null;
  farm: UserFarm | null;
  loading: boolean;
  signUp: (email: string, password: string, name?: string) => Promise<CognitoUser>;
  confirmSignUp: (email: string, code: string) => Promise<void>;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => void;
  forgotPassword: (email: string) => Promise<void>;
  confirmPassword: (email: string, code: string, newPassword: string) => Promise<void>;
  getSession: () => Promise<CognitoUserSession | null>;
  getIdToken: () => Promise<string | null>;
  setFarm: (farm: UserFarm | null) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [farm, setFarm] = useState<UserFarm | null>(null);
  const [loading, setLoading] = useState(true);

  const getSession = useCallback((): Promise<CognitoUserSession | null> => {
    const cognitoUser = userPool.getCurrentUser();
    if (!cognitoUser) return Promise.resolve(null);

    return new Promise((resolve, reject) => {
      cognitoUser.getSession(
        (err: Error | null, session: CognitoUserSession | null) => {
          if (err || !session || !session.isValid()) {
            resolve(null);
          } else {
            resolve(session);
          }
        },
      );
    });
  }, []);

  const getIdToken = useCallback(async (): Promise<string | null> => {
    const session = await getSession();
    return session?.getIdToken().getJwtToken() ?? null;
  }, [getSession]);

  // Restore session on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const session = await getSession();
        if (cancelled) return;
        if (session) {
          const payload = session.getIdToken().decodePayload();
          setUser({ userId: payload.sub, email: payload.email, name: payload.name ?? null });
          // Try to fetch farm association
          await fetchFarm(session.getIdToken().getJwtToken());
        }
      } catch {
        // No valid session
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [getSession]);

  // Session expiry check — poll every 60s
  useEffect(() => {
    const interval = setInterval(async () => {
      if (!user) return;
      const session = await getSession();
      if (!session) {
        // Session expired — clear state, user will be redirected by routing
        setUser(null);
        setFarm(null);
      }
    }, 60_000);
    return () => clearInterval(interval);
  }, [user, getSession]);

  async function fetchFarm(idToken: string) {
    try {
      const apiBase = import.meta.env.VITE_API_BASE_URL;
      const res = await fetch(`${apiBase}/farms/me`, {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (res.ok) {
        const data = await res.json();
        // GET /farms/me returns { farms: [...] }
        const farms = data.farms || [];
        if (farms.length > 0) {
          const f = farms[0];
          setFarm({ farmId: f.farmId, name: f.name, role: f.role });
        }
      }
    } catch {
      // Network error — farm lookup failed, user will see choice screen
    }
  }

  const signUp = useCallback(
    (email: string, password: string, name?: string): Promise<CognitoUser> => {
      const attributes = [
        new CognitoUserAttribute({ Name: 'email', Value: email }),
        ...(name ? [new CognitoUserAttribute({ Name: 'name', Value: name })] : []),
      ];
      return new Promise((resolve, reject) => {
        userPool.signUp(email, password, attributes, [], (err, result) => {
          if (err || !result) {
            reject(err ?? new Error('Signup failed'));
          } else {
            resolve(result.user);
          }
        });
      });
    },
    [],
  );

  const confirmSignUp = useCallback(
    (email: string, code: string): Promise<void> => {
      const cognitoUser = new CognitoUser({
        Username: email,
        Pool: userPool,
      });
      return new Promise((resolve, reject) => {
        cognitoUser.confirmRegistration(code, true, (err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    },
    [],
  );

  const signIn = useCallback(
    (email: string, password: string): Promise<void> => {
      const cognitoUser = new CognitoUser({
        Username: email,
        Pool: userPool,
      });
      const authDetails = new AuthenticationDetails({
        Username: email,
        Password: password,
      });
      return new Promise((resolve, reject) => {
        cognitoUser.authenticateUser(authDetails, {
          onSuccess: async (session) => {
            const payload = session.getIdToken().decodePayload();
            setUser({ userId: payload.sub, email: payload.email, name: payload.name ?? null });
            await fetchFarm(session.getIdToken().getJwtToken());
            resolve();
          },
          onFailure: (err) => {
            reject(err);
          },
        });
      });
    },
    [],
  );

  const signOut = useCallback(() => {
    const cognitoUser = userPool.getCurrentUser();
    if (cognitoUser) cognitoUser.signOut();
    setUser(null);
    setFarm(null);
  }, []);

  const forgotPassword = useCallback(
    (email: string): Promise<void> => {
      const cognitoUser = new CognitoUser({
        Username: email,
        Pool: userPool,
      });
      return new Promise((resolve, reject) => {
        cognitoUser.forgotPassword({
          onSuccess: () => resolve(),
          onFailure: (err) => reject(err),
        });
      });
    },
    [],
  );

  const confirmPassword = useCallback(
    (email: string, code: string, newPassword: string): Promise<void> => {
      const cognitoUser = new CognitoUser({
        Username: email,
        Pool: userPool,
      });
      return new Promise((resolve, reject) => {
        cognitoUser.confirmPassword(code, newPassword, {
          onSuccess: () => resolve(),
          onFailure: (err) => reject(err),
        });
      });
    },
    [],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        farm,
        loading,
        signUp,
        confirmSignUp,
        signIn,
        signOut,
        forgotPassword,
        confirmPassword,
        getSession,
        getIdToken,
        setFarm,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
