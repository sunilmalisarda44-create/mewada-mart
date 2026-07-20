import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

interface Earnings {
  total_revenue: number;
  this_month: number;
  delivered_revenue: number;
  pending_payout: number;
  orders_count: number;
  avg_order_value: number;
  revenue_by_day: { date: string; revenue: number }[];
}

export default function SellerEarnings() {
  const { token } = useAuth();
  const [d, setD] = useState<Earnings>({
    total_revenue: 0,
    this_month: 0,
    delivered_revenue: 0,
    pending_payout: 0,
    orders_count: 0,
    avg_order_value: 0,
    revenue_by_day: [],
  });
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const res = await apiFetch(token, '/api/seller/earnings');
      setD({
        total_revenue: res?.total_revenue ?? 0,
        this_month: res?.this_month ?? 0,
        delivered_revenue: res?.delivered_revenue ?? 0,
        pending_payout: res?.pending_payout ?? 0,
        orders_count: res?.orders_count ?? 0,
        avg_order_value: res?.avg_order_value ?? 0,
        revenue_by_day: Array.isArray(res?.revenue_by_day) ? res.revenue_by_day : [],
      });
    }
    catch (e: any) { setErr(e?.message ?? String(e)); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  if (loading) return <SafeAreaView style={styles.safe}><ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} /></SafeAreaView>;

  const maxRev = d.revenue_by_day.length ? Math.max(1, ...d.revenue_by_day.map(x => x.revenue)) : 1;
  const kpis = [
    { label: 'Total Revenue', value: `₹${d?.total_revenue ?? 0}`, icon: 'cash', color: COLORS.brand },
    { label: 'This Month', value: `₹${d?.this_month ?? 0}`, icon: 'calendar', color: COLORS.info },
    { label: 'Delivered', value: `₹${d?.delivered_revenue ?? 0}`, icon: 'checkmark-circle', color: COLORS.success },
    { label: 'Pending', value: `₹${d?.pending_payout ?? 0}`, icon: 'time', color: COLORS.warning },
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="seller-earnings-screen">
      <ScrollView contentContainerStyle={{ padding: SPACING.lg, paddingBottom: SPACING.xxl }}>
        <Text style={styles.title}>Earnings</Text>
        <Text style={styles.subtitle}>Last 30 days • Payouts on delivery</Text>
        {err && <Text style={styles.err}>{err}</Text>}

        <View style={styles.grid}>
          {kpis.map(m => (
            <View key={m.label} style={styles.card} testID={`seller-kpi-${m.label.toLowerCase().replace(/ /g, '-')}`}>
              <View style={[styles.iconBox, { backgroundColor: m.color + '22' }]}><Ionicons name={m.icon as any} size={18} color={m.color} /></View>
              <Text style={styles.value}>{m.value}</Text>
              <Text style={styles.label}>{m.label}</Text>
            </View>
          ))}
        </View>

        <View style={styles.metaRow}>
          <View style={styles.metaCard}>
            <Text style={styles.metaLabel}>Orders</Text>
            <Text style={styles.metaValue}>{d?.orders_count ?? 0}</Text>
          </View>
          <View style={styles.metaCard}>
            <Text style={styles.metaLabel}>Avg Order Value</Text>
            <Text style={styles.metaValue}>₹{d?.avg_order_value ?? 0}</Text>
          </View>
        </View>

        <Text style={styles.section}>Revenue — Last 30 days</Text>
        <View style={styles.chartCard}>
            <View style={styles.bars}>
              {d.revenue_by_day.map(pt => {
                const h = pt.revenue > 0 ? Math.max(4, (pt.revenue / maxRev) * 100) : 2;
                return (
                  <View key={pt.date} style={styles.barWrap}>
                    <View style={[styles.bar, { height: h, backgroundColor: pt.revenue > 0 ? COLORS.brand : COLORS.border }]} />
                  </View>
                );
              })}
            </View>
            <View style={styles.chartFoot}>
              <Text style={styles.footText}>{d.revenue_by_day[0]?.date ?? ''}</Text>
              <Text style={styles.footText}>{d.revenue_by_day.length ? d.revenue_by_day[d.revenue_by_day.length - 1].date : ''}</Text>
            </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  title: { fontSize: 24, fontWeight: '700', color: COLORS.onSurface },
  subtitle: { color: COLORS.muted, marginTop: SPACING.xs, marginBottom: SPACING.lg },
  err: { color: COLORS.error, marginBottom: SPACING.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md },
  card: { width: '47%', backgroundColor: COLORS.surfaceSecondary, padding: SPACING.md, borderRadius: RADIUS.md },
  iconBox: { width: 32, height: 32, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  value: { fontSize: 20, fontWeight: '800', color: COLORS.onSurface, marginTop: SPACING.sm },
  label: { color: COLORS.muted, fontSize: 12, marginTop: SPACING.xs },
  metaRow: { flexDirection: 'row', gap: SPACING.md, marginTop: SPACING.lg },
  metaCard: { flex: 1, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md },
  metaLabel: { color: COLORS.muted, fontSize: 12 },
  metaValue: { color: COLORS.onSurface, fontSize: 18, fontWeight: '700', marginTop: 4 },
  section: { fontSize: 13, fontWeight: '700', color: COLORS.onSurfaceSecondary, marginTop: SPACING.xl, marginBottom: SPACING.md, textTransform: 'uppercase' },
  chartCard: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md },
  bars: { height: 110, flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  barWrap: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  bar: { width: '100%', borderRadius: 2 },
  chartFoot: { flexDirection: 'row', justifyContent: 'space-between', marginTop: SPACING.sm },
  footText: { color: COLORS.muted, fontSize: 10 },
});
