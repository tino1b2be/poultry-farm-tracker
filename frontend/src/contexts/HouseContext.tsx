import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  type ReactNode,
} from 'react';
import { useFarm } from './FarmContext';
import { apiClient } from '../api/client';

export interface House {
  houseId: string;
  farmId: string;
  name: string;
  description: string | null;
  startDate: string;
  isDefault: boolean;
  status: 'active' | 'archived';
  notes: string | null;
  isMolting?: boolean;
  moltStartDate?: string | null;
  moltEndDate?: string | null;
  createdAt?: string;
}

interface HouseContextValue {
  houses: House[];
  activeHouse: House | null;
  setActiveHouse: (house: House | null) => void;
  loading: boolean;
  refreshHouses: () => Promise<void>;
}

const HouseContext = createContext<HouseContextValue | null>(null);

export function HouseProvider({ children }: { children: ReactNode }) {
  const { farm } = useFarm();
  const [houses, setHouses] = useState<House[]>([]);
  const [activeHouse, setActiveHouse] = useState<House | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshHouses = useCallback(async () => {
    if (!farm) {
      setHouses([]);
      setActiveHouse(null);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const { data } = await apiClient<{ active: House[]; archived: House[] }>('/houses');
      const all = [...(data.active || []), ...(data.archived || [])];
      setHouses(all);
      // Auto-select the default active house if none selected
      const active = all.filter((h) => h.status === 'active');
      if (!activeHouse || !active.find((h) => h.houseId === activeHouse.houseId)) {
        const def = active.find((h) => h.isDefault);
        setActiveHouse(def ?? active[0] ?? null);
      }
    } catch {
      setHouses([]);
    } finally {
      setLoading(false);
    }
  }, [farm, activeHouse]);

  useEffect(() => {
    if (farm) {
      refreshHouses();
    } else {
      setHouses([]);
      setActiveHouse(null);
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [farm]);

  return (
    <HouseContext.Provider
      value={{ houses, activeHouse, setActiveHouse, loading, refreshHouses }}
    >
      {children}
    </HouseContext.Provider>
  );
}

export function useHouse() {
  const ctx = useContext(HouseContext);
  if (!ctx) throw new Error('useHouse must be used within HouseProvider');
  return ctx;
}
