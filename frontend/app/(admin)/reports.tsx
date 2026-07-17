import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, ActivityIndicator, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

interface Report {
  total_revenue: number;
  orders_count: number;
  avg_order_value: number;
  status_breakdown: Record<string, number>;
  revenue_by_day: { date: string; revenue: number }[];
  top_sellers: { seller_name: string; revenue: number; units: number }[];
  top_products: { product_title: string; revenue: number; units: number }[];
}

const STATUS_COLORS: Record<string, string> = { placed: COLORS.info, shipped: COLORS.warning, delivered: COLORS.success, cancelled: COLORS.error };

export default function AdminReports() {
  const { token } = useAuth();
  const router = useRouter();
  const [d, setD] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try { setD(await apiFetch(token, '/api/admin/reports')); }
    catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const maxRev = d ? Math.max(1, ...d.revenue_by_day.map(x => x.revenue)) : 1;

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="admin-reports-screen">
      <View style={styles.header}>
        <Pressable testID="ar-back" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={COLORS.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Reports & Analytics</Text>
        <View style={styles.iconBtn} />
      </View>

      {loading ? <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} /> : (
        <ScrollView contentContainerStyle={{ padding: SPACING.lg, paddingBottom: SPACING.xxl }}>
          {err && <Text style={styles.err} testID="ar-error">{err}</Text>}

          <View style={styles.grid}>
            <Kpi label="Total Revenue" value={`₹${d?.total_revenue ?? 0}`} icon="cash" color={COLORS.brand} testID="kpi-revenue" />
            <Kpi label="Orders" value={String(d?.orders_count ?? 0)} icon="cube" color={COLORS.info} testID="kpi-orders" />
            <Kpi label="Avg Order Value" value={`₹${d?.avg_order_value ?? 0}`} icon="trending-up" color={COLORS.success} testID="kpi-aov" />
            <Kpi label="Cancelled" value={String(d?.status_breakdown?.cancelled ?? 0)} icon="close-circle" color={COLORS.error} testID="kpi-cancelled" />
          </View>

          <Text style={styles.section}>Revenue — Last 30 days</Text>
          <View style={styles.chartCard}>
            <View style={styles.bars}>
              {(d?.revenue_by_day || []).map(pt => (
                <View key={pt.date} style={styles.barWrap}>
                  <View style={[styles.bar, { height: pt.revenue > 0 ? Math.max(4, (pt.revenue / maxRev) * 100) : 2, backgroundColor: pt.revenue > 0 ? COLORS.brand : COLORS.border }]} />
                </View>
              ))}
            </View>
            <View style={styles.chartFoot}>
              <Text style={styles.footText}>{d?.revenue_by_day?.[0]?.date}</Text>
              <Text style={styles.footText}>{d?.revenue_by_day?.[d.revenue_by_day.length - 1]?.date}</Text>
            </View>
          </View>

          <Text style={styles.section}>Status Breakdown</Text>
          <View style={styles.statusRow}>
            {Object.entries(d?.status_breakdown || {}).map(([s, c]) => (
              <View key={s} style={[styles.statusBox, { backgroundColor: (STATUS_COLORS[s] || COLORS.muted) + '22' }]} testID={`status-${s}`}>
                <Text style={[styles.statusValue, { color: STATUS_COLORS[s] || COLORS.muted }]}>{c}</Text>
                <Text style={styles.statusLabel}>{s}</Text>
              </View>
            ))}
          </View>

          <Text style={styles.section}>Top Sellers</Text>
          {(d?.top_sellers || []).length === 0 ? (
            <Text style={styles.emptyText}>No seller data yet</Text>
          ) : (
            (d?.top_sellers || []).map((s, i) => (
              <View key={i} style={styles.listRow} testID={`top-seller-${i}`}>
                <Text style={styles.rank}>#{i + 1}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{s.seller_name}</Text>
                  <Text style={styles.rowMeta}>{s.units} units sold</Text>
                </View>
                <Text style={styles.rowRevenue}>₹{s.revenue}</Text>
              </View>
            ))
          )}

          <Text style={styles.section}>Top Products</Text>
          {(d?.top_products || []).length === 0 ? (
            <Text style={styles.emptyText}>No product data yet</Text>
          ) : (
            (d?.top_products || []).map((p, i) => (
              <View key={i} style={styles.listRow} testID={`top-product-${i}`}>
                <Text style={styles.rank}>#{i + 1}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{p.product_title}</Text>
                  <Text style={styles.rowMeta}>{p.units} units sold</Text>
                </View>
                <Text style={styles.rowRevenue}>₹{p.revenue}</Text>
              </View>
            ))
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function Kpi({ label, value, icon, color, testID }: any) {
  return (
    <View style={styles.card} testID={testID}>
      <View style={[styles.iconBox, { backgroundColor: color + '22' }]}><Ionicons name={icon} size={18} color={color} /></View>
      <Text style={styles.kpiValue}>{value}</Text>
      <Text style={styles.kpiLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700', color: COLORS.onSurface },
  err: { color: COLORS.error, marginBottom: SPACING.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.md, marginTop: SPACING.md },
  card: { width: '47%', backgroundColor: COLORS.surfaceSecondary, padding: SPACING.md, borderRadius: RADIUS.md },
  iconBox: { width: 32, height: 32, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  kpiValue: { fontSize: 20, fontWeight: '800', color: COLORS.onSurface, marginTop: SPACING.sm },
  kpiLabel: { color: COLORS.muted, fontSize: 12, marginTop: SPACING.xs },
  section: { fontSize: 13, fontWeight: '700', color: COLORS.onSurfaceSecondary, marginTop: SPACING.xl, marginBottom: SPACING.md, textTransform: 'uppercase' },
  chartCard: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md },
  bars: { height: 110, flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  barWrap: { flex: 1, alignItems: 'center', justifyContent: 'flex-end' },
  bar: { width: '100%', borderRadius: 2 },
  chartFoot: { flexDirection: 'row', justifyContent: 'space-between', marginTop: SPACING.sm },
  footText: { color: COLORS.muted, fontSize: 10 },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACING.sm },
  statusBox: { flex: 1, minWidth: '22%', paddingVertical: SPACING.md, borderRadius: RADIUS.md, alignItems: 'center' },
  statusValue: { fontSize: 18, fontWeight: '800' },
  statusLabel: { color: COLORS.onSurfaceSecondary, fontSize: 11, marginTop: 2, textTransform: 'capitalize' },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  rank: { color: COLORS.brand, fontWeight: '800', minWidth: 30 },
  rowTitle: { color: COLORS.onSurface, fontWeight: '600' },
  rowMeta: { color: COLORS.muted, fontSize: 12, marginTop: 2 },
  rowRevenue: { color: COLORS.brand, fontWeight: '700' },
  emptyText: { color: COLORS.muted, paddingVertical: SPACING.md },
});
