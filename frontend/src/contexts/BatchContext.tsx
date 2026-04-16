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

export interface Batch {
  batchId: string;
  farmId: string;
  flockType: 'broiler' | 'layer';
  name: string;
  birdsStocked: number;
  startDate: string;
  status: 'active' | 'archived';
}

interface BatchContextValue {
  batches: Batch[];
  activeBatch: Batch | null;
  setActiveBatch: (batch: Batch | null) => void;
  loading: boolean;
  refreshBatches: () => Promise<void>;
}

const BatchContext = createContext<BatchContextValue | null>(null);

export function BatchProvider({ children }: { children: ReactNode }) {
  const { farm } = useFarm();
  const [batches, setBatches] = useState<Batch[]>([]);
  const [activeBatch, setActiveBatch] = useState<Batch | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshBatches = useCallback(async () => {
    if (!farm) {
      setBatches([]);
      setActiveBatch(null);
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const { data } = await apiClient<{ active: Batch[]; archived: Batch[] }>('/batches');
      const all = [...(data.active || []), ...(data.archived || [])];
      setBatches(all);
      // Auto-select first active batch if none selected
      const active = all.filter((b) => b.status === 'active');
      if (!activeBatch || !active.find((b) => b.batchId === activeBatch.batchId)) {
        setActiveBatch(active[0] || null);
      }
    } catch {
      setBatches([]);
    } finally {
      setLoading(false);
    }
  }, [farm, activeBatch]);

  useEffect(() => {
    if (farm) {
      refreshBatches();
    } else {
      setBatches([]);
      setActiveBatch(null);
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [farm]);

  return (
    <BatchContext.Provider
      value={{ batches, activeBatch, setActiveBatch, loading, refreshBatches }}
    >
      {children}
    </BatchContext.Provider>
  );
}

export function useBatch() {
  const ctx = useContext(BatchContext);
  if (!ctx) throw new Error('useBatch must be used within BatchProvider');
  return ctx;
}
