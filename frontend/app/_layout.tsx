import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { LogBox, View, ActivityIndicator } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { useIconFonts } from '@/src/hooks/use-icon-fonts';
import { AuthProvider, useAuth } from '@/src/auth/AuthContext';
import { COLORS } from '@/src/theme';

LogBox.ignoreAllLogs(true);
SplashScreen.preventAutoHideAsync();

function NavGate() {
  const { user, loading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    const seg0 = segments[0];
    const seg1 = segments[1];
    const inAuth = seg0 === '(auth)';
    const inCustomer = seg0 === '(customer)';
    const inSeller = seg0 === '(seller)';
    const inAdmin = seg0 === '(admin)';
    // Screens under (auth) that authenticated users are allowed to visit
    const publicAuthScreens = new Set(['verify-email', 'reset-password', 'forgot-password']);
    const inAllowedAuth = inAuth && publicAuthScreens.has(String(seg1 || ''));

    if (!user) {
      if (!inAuth) router.replace('/(auth)/welcome');
      return;
    }
    if (inAllowedAuth) return;
    if (user.role === 'customer' && !inCustomer) router.replace('/(customer)/home');
    else if (user.role === 'seller' && !inSeller) router.replace('/(seller)/dashboard');
    else if (user.role === 'admin' && !inAdmin) router.replace('/(admin)/dashboard');
  }, [user, loading, segments, router]);

  if (loading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.surface }}>
        <ActivityIndicator color={COLORS.brand} />
      </View>
    );
  }
  return <Stack screenOptions={{ headerShown: false }} />;
}

export default function RootLayout() {
  const [loaded, error] = useIconFonts();

  useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync();
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <NavGate />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
