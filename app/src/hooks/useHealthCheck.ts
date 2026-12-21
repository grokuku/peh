import { useState, useEffect, useRef } from 'react';
import { api } from '@/lib/api';

type HealthStatus = 'online' | 'offline' | 'checking';

const HEALTH_CHECK_INTERVAL = 30000; // 30 seconds

/**
 * Polls the backend /api/health endpoint to determine real server status.
 * Returns 'checking' on first load, then 'online' or 'offline'.
 */
export function useHealthCheck() {
  const [status, setStatus] = useState<HealthStatus>('checking');
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    let cancelled = false;

    const check = async () => {
      try {
        await api.get('/api/health', { timeout: 5000 });
        if (!cancelled) setStatus('online');
      } catch {
        if (!cancelled) setStatus('offline');
      }
    };

    check();
    timerRef.current = setInterval(check, HEALTH_CHECK_INTERVAL);

    return () => {
      cancelled = true;
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  return status;
}
