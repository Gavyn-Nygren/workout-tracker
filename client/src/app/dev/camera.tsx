import { router } from 'expo-router';
import { useMemo, type ComponentType } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText, Button } from '@/components/ui';
import { cameraStackStatus, type CameraStackStatus } from '@/features/form/spike/nativeCamera';
import { SchemeOverride, useAppTheme } from '@/theme/ThemeProvider';
import { spacing } from '@/theme/tokens';

/**
 * Developer → Camera spike (roadmap G4.2): the live camera, pose detection and skeleton overlay,
 * with the frame rate, latency, heat and battery readings, and timed runs to export.
 *
 * Expo Router loads every route file when a development bundle starts, so nothing here imports
 * camera code: the screen loads it only once the build is known to include it.
 */
export default function CameraSpikeRoute() {
  const loaded = useMemo((): { Spike: ComponentType } | { status: Exclude<CameraStackStatus, { ok: true }> } => {
    const status = cameraStackStatus();
    if (!status.ok) return { status };
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return { Spike: (require('@/features/form/spike/CameraSpike') as typeof import('@/features/form/spike/CameraSpike')).CameraSpike };
  }, []);
  if ('Spike' in loaded) return <loaded.Spike />;
  return <NeedsNewBuild status={loaded.status} />;
}

function NeedsNewBuild({ status }: { status: Exclude<CameraStackStatus, { ok: true }> }) {
  const insets = useSafeAreaInsets();
  return (
    <SchemeOverride scheme="dark">
      <NeedsNewBuildBody status={status} top={insets.top} bottom={insets.bottom} />
    </SchemeOverride>
  );
}

function NeedsNewBuildBody({ status, top, bottom }: { status: Exclude<CameraStackStatus, { ok: true }>; top: number; bottom: number }) {
  const { colors } = useAppTheme();
  return (
    <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: top + spacing.xl, paddingBottom: bottom + spacing.lg }]}>
      <View style={styles.body}>
        <AppText variant="title2">Needs the new Tracker Dev build</AppText>
        <AppText tone="secondary">
          The camera spike runs native camera and pose code that this build doesn&apos;t have. Install the Tracker Dev build made for G4.2 (see DEV_BUILD.md), then open this again.
        </AppText>
        <AppText variant="footnote" tone="secondary" selectable>
          {`Details: ${status.reason} ${status.g42Build ? 'This is a build made for G4.2 or later (it has the battery module).' : 'This build was made before G4.2 (it has no battery module).'}${status.registered ? ` Registered: ${status.registered.join(', ') || 'none'}.` : ''}`}
        </AppText>
      </View>
      <Button title="Close" variant="secondary" onPress={() => router.back()} />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, paddingHorizontal: spacing.lg, justifyContent: 'space-between' },
  body: { gap: spacing.md },
});
