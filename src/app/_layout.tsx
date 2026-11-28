import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { Stack } from 'expo-router';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import * as SystemUI from 'expo-system-ui';
import { BarberZoneThemeProvider, useBzTheme } from '../constants/BzTheme';
import { HorariosProvider } from '../constants/HorariosContext';
import { CatalogoConfigProvider } from '../constants/CatalogoConfigContext';
import SplashAnimadoBz from '../components/SplashAnimadoBz';

function Raiz() {
  const { colors } = useBzTheme();
  const [mostrarSplash, setMostrarSplash] = useState(true);

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(colors.BzBg);
  }, [colors.BzBg]);

  return (
    <SafeAreaProvider
      initialMetrics={initialWindowMetrics}
      style={{
        flex: 1,
        backgroundColor: colors.BzBg,
        ...(Platform.OS === 'web' ? ({ minHeight: '100dvh', height: '100dvh' } as any) : {}),
      }}
    >
      <CatalogoConfigProvider>
        <HorariosProvider>
          <Stack
            screenOptions={{
              headerShown: false,
              contentStyle: { backgroundColor: colors.BzBg },
            }}
          />
          {mostrarSplash && (
            <SplashAnimadoBz onFinish={() => setMostrarSplash(false)} />
          )}
        </HorariosProvider>
      </CatalogoConfigProvider>
    </SafeAreaProvider>
  );
}

export default function RootLayout() {
  return (
    <BarberZoneThemeProvider>
      <Raiz />
    </BarberZoneThemeProvider>
  );
}