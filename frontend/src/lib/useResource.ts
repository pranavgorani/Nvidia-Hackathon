"use client";

import { useCallback, useEffect, useState } from 'react';
import { message } from './types';

export function useResource<T>(load: () => Promise<T>) {
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const reload = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    const onRefresh = () => setRevision((value) => value + 1);
    window.addEventListener('docuflow-data-updated', onRefresh);
    return () => window.removeEventListener('docuflow-data-updated', onRefresh);
  }, []);

  useEffect(() => {
    let current = true;
    setLoading(true);
    setError('');
    load()
      .then((value) => {
        if (current) setData(value);
      })
      .catch((reason) => {
        if (current) {
          setError(message(reason));
          setData(null);
        }
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [load, revision]);

  return { data, error, loading, reload };
}
