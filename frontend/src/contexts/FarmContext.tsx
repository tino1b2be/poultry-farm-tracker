import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from 'react';
import { useAuth } from './AuthContext';
import { apiClient } from '../api/client';

export interface Farm {
  farmId: string;
  name: string;
  location?: string;
  contact?: string;
}

interface FarmContextValue {
  farm: Farm | null;
  loading: boolean;
  refreshFarm: () => Promise<void>;
}

const FarmContext = createContext<FarmContextValue | null>(null);

export function FarmProvider({ children }: { children: ReactNode }) {
  const { user, farm: authFarm } = useAuth();
  const [farm, setFarm] = useState<Farm | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshFarm = useCallback(async () => {
    if (!user) {
      setFarm(null);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const { data } = await apiClient<Farm>('/farms/me');
      setFarm(data);
    } catch {
      setFarm(null);
    } finally {
      setLoading(false);
    }
  }, [user]);

  // Sync from AuthContext's farm info on mount / change
  useEffect(() => {
    if (authFarm) {
      setFarm({ farmId: authFarm.farmId, name: authFarm.name });
      setLoading(false);
    } else if (!user) {
      setFarm(null);
      setLoading(false);
    }
  }, [authFarm, user]);

  return (
    <FarmContext.Provider value={{ farm, loading, refreshFarm }}>
      {children}
    </FarmContext.Provider>
  );
}

export function useFarm() {
  const ctx = useContext(FarmContext);
  if (!ctx) throw new Error('useFarm must be used within FarmProvider');
  return ctx;
}
