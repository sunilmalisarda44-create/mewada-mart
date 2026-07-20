import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function AdminDashboard() {
  const { token } = useAuth();
  const router = useRouter();
  const [d, setD] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try { setD(await apiFetch(token, '/api/admin/dashboard')); } catch {} finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (loading) return <SafeAreaView style={styles.safe}><ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} /></SafeAreaView>;

  const metrics = [
    { label: 'Total Revenue', value: `₹${d?.revenue ?? 0}`, icon: 'cash', color: COLORS.brand },
    { label: 'Total Orders', value: d?.orders_count ?? 0, icon: 'cube', color: COLORS.info },
    { label: 'Users', value: d?.users_count ?? 0, icon: 'people', color: COLORS.success },
    { label: 'Sellers', value: d?.sellers_count ?? 0, icon: 'storefront', color: COLORS.warning },
    { label: 'Products', value: d?.products_count ?? 0, icon: 'pricetag', color: COLORS.info },
    { label: 'Pending KYC', value: d?.pending_kyc ?? 0, icon: 'shield-checkmark', color: COLORS.error },
  ];

  const tiles = [
    { label: 'Product Approval', icon: 'checkmark-done-circle', route: '/(admin)/products', testID: 'nav-products' },
    { label: 'User Management', icon: 'people-circle',           route: '/(admin)/users',    testID: 'nav-users' },
    { label: 'Payouts',          icon: 'wallet',                  route: '/(admin)/payouts',  testID: 'nav-payouts' },
    { label: 'Commission',       icon: 'cash',                    route: '/(admin)/commission', testID: 'nav-commission' },
    { label: 'Coupons',          icon: 'pricetag',                route: '/(admin)/coupons',  testID: 'nav-coupons' },
    { label: 'Banners',          icon: 'images',                  route: '/(admin)/banners',  testID: 'nav-banners' },
    { label: 'Wallets',          icon: 'wallet',                  route: '/(admin)/wallets',  testID: 'nav-wallets' },
    { label: 'Brands',           icon: 'storefront',              route: '/(admin)/brands',   testID: 'nav-brands' },
    { label: 'Inventory',        icon: 'cube',                    route: '/(admin)/inventory', testID: 'nav-inventory' },
    { label: 'Tax & GST',        icon: 'calculator',              route: '/(admin)/tax',      testID: 'nav-tax' },
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="admin-dashboard-screen">
      <ScrollView contentContainerStyle={{ padding: SPACING.lg, paddingBottom: SPACING.xxl }}>
        <Text style={styles.title}>Admin Overview</Text>
        <Text style={styles.subtitle}>Mewada Mart platform metrics</Text>

        <View style={styles.grid}>
          {metrics.map(m => (
            <View key={m.label} style={styles.card}>
              <View style={[styles.iconBox, { backgroundColor: m.color + '22' }]}><Ionicons name={m.icon as any} size={18} color={m.color} /></View>
              <Text style={styles.value}>{m.value}</Text>
              <Text style={styles.label}>{m.label}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.section}>Manage Platform</Text>
        <View style={styles.tiles}>
          {tiles.map(t => (
            <Pressable
              key={t.label}
              testID={t.testID}
              onPress={() => router.push(t.route as any)}
              style={({ pressed }) => [styles.tile, pressed && { opacity: 0.85 }]}
            >
              <Ionicons name={t.icon as any} size={22} color={COLORS.brand} />
              <Text style={styles.tileLabel}>{t.label}</Text>
              <Ionicons name="chevron-forward" size={18} color={COLORS.muted} />
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  title: { fontSize: 24, fontWeight: '700', color: COLORS.onSurface },
  subtitle: { color: COLORS.muted, marginTop: SPACING.xs, marginBottom: SPACING.xl },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
  card: { width: '47%', backgroundColor: COLORS.surfaceSecondary, padding: SPACING.md, borderRadius: RADIUS.md },
  iconBox: { width: 36, height: 36, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  value: { fontSize: 22, fontWeight: '800', color: COLORS.onSurface, marginTop: SPACING.md },
  label: { color: COLORS.muted, fontSize: 12, marginTop: SPACING.xs },
  section: { fontSize: 13, fontWeight: '700', color: COLORS.onSurfaceSecondary, marginTop: SPACING.xl, marginBottom: SPACING.md, textTransform: 'uppercase' },
  tiles: { gap: SPACING.sm },
  tile: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, backgroundColor: COLORS.surface },
  tileLabel: { flex: 1, color: COLORS.onSurface, fontWeight: '600' },
});
