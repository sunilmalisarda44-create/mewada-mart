import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

const STATUS_FILTERS = ['all', 'pending', 'paid'] as const;
type StatusFilter = typeof STATUS_FILTERS[number];

export default function AdminPayouts() {
  const { token } = useAuth();
  const router = useRouter();
  const [status, setStatus] = useState<StatusFilter>('all');
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    const qs = status !== 'all' ? `?status=${status}` : '';
    try { setItems(await apiFetch(token, `/api/admin/payouts${qs}`)); }
    catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  }, [status, token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const markPaid = async (id: string) => {
    setBusy(prev => ({ ...prev, [id]: true }));
    try {
      await apiFetch(token, `/api/admin/payouts/${id}/pay`, { method: 'POST' });
      load();
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(prev => ({ ...prev, [id]: false })); }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="admin-payouts-screen">
      <View style={styles.header}>
        <Pressable testID="payouts-back" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={COLORS.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Payouts</Text>
        <View style={styles.iconBtn} />
      </View>

      <View style={styles.filters}>
        {STATUS_FILTERS.map(f => (
          <Pressable
            key={f}
            testID={`payout-filter-${f}`}
            onPress={() => setStatus(f)}
            style={[styles.filterBtn, status === f && styles.filterBtnActive]}
          >
            <Text style={[styles.filterText, status === f && styles.filterTextActive]}>{f.toUpperCase()}</Text>
          </Pressable>
        ))}
      </View>

      {err && <Text style={styles.err}>{err}</Text>}

      {loading ? (
        <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} />
      ) : items.length === 0 ? (
        <View style={styles.empty}><Ionicons name="wallet" size={48} color={COLORS.muted} /><Text style={styles.emptyText}>No payouts found</Text></View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: SPACING.lg, gap: SPACING.sm, paddingBottom: SPACING.xxl }}>
          {items.map(item => (
            <View key={item.id} style={styles.card} testID={`payout-item-${item.id}`}>
              <View style={styles.row}>
                <Text style={styles.title}>Order #{item.order_id?.slice(0, 8).toUpperCase()}</Text>
                <Text style={[styles.status, item.status === 'paid' ? styles.paid : styles.pending]}>{item.status}</Text>
              </View>
              <Text style={styles.subtitle}>{item.seller_name || item.seller_id}</Text>
              <View style={styles.detailsRow}>
                <Text style={styles.detail}>Amount: ₹{item.amount?.toFixed?.(2) ?? item.amount}</Text>
                <Text style={styles.detail}>Fee: ₹{item.commission_amount?.toFixed?.(2) ?? item.commission_amount}</Text>
              </View>
              <Text style={styles.detail}>Rate: {item.commission_rate}%</Text>
              {item.status === 'pending' && (
                <Pressable
                  testID={`payout-pay-${item.id}`}
                  onPress={() => markPaid(item.id)}
                  disabled={busy[item.id]}
                  style={[styles.payBtn, busy[item.id] && { opacity: 0.7 }]}
                >
                  {busy[item.id] ? <ActivityIndicator size="small" color={COLORS.surface} /> : <Text style={styles.payBtnText}>Mark Paid</Text>}
                </Pressable>
              )}
            </View>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700', color: COLORS.onSurface },
  filters: { flexDirection: 'row', gap: SPACING.sm, padding: SPACING.md, flexWrap: 'wrap' },
  filterBtn: { paddingVertical: SPACING.xs, paddingHorizontal: SPACING.sm, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceSecondary },
  filterBtnActive: { backgroundColor: COLORS.brand },
  filterText: { color: COLORS.onSurfaceSecondary, fontSize: 12, fontWeight: '700' },
  filterTextActive: { color: COLORS.surface },
  err: { color: COLORS.error, paddingHorizontal: SPACING.md },
  empty: { alignItems: 'center', marginTop: SPACING.xxl, gap: SPACING.sm },
  emptyText: { color: COLORS.muted },
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, backgroundColor: COLORS.surfaceSecondary },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { fontSize: 16, fontWeight: '700', color: COLORS.onSurface },
  subtitle: { color: COLORS.muted, marginTop: SPACING.xs },
  detailsRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: SPACING.sm },
  detail: { color: COLORS.onSurfaceSecondary, fontSize: 13 },
  status: { textTransform: 'capitalize', fontWeight: '700' },
  paid: { color: COLORS.success },
  pending: { color: COLORS.warning },
  payBtn: { marginTop: SPACING.md, backgroundColor: COLORS.brand, paddingVertical: SPACING.sm, borderRadius: RADIUS.md, alignItems: 'center' },
  payBtnText: { color: COLORS.surface, fontWeight: '700' },
});
