import { useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';

import { singleParams } from '@/lib/params';

/**
 * This screen's route params, each as one string, or undefined when missing. Params come from
 * links too, and a link can repeat a key (Expo Router then gives an array), so screens read them
 * through this hook, never useLocalSearchParams directly (tests/routeParams.test.ts checks).
 */
export function useRouteParams<K extends string>(): Partial<Record<K, string>> {
  const raw = useLocalSearchParams();
  return useMemo(() => singleParams(raw) as Partial<Record<K, string>>, [raw]);
}
