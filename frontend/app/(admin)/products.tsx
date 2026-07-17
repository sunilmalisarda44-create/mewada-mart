import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, Alert, Platform, TextInput } from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

interface Product { id: string; title: string; image_url: string; price: number; stock: number; seller_name?: string; approval_status?: string; approval_note?: string; description?: string; }
type Filter = 'pending' | 'approved' | 'rejected';

const META: Record<Filter, { color: string; label: string }> = {
  pending: { color: COLORS.warning, label: 'Pending' },
  approved: { color: COLORS.success, label: 'Approved' },
  rejected: { color: COLORS.error, label: 'Rejected' },
};

export default function AdminProducts() {
  const { token } = useAuth();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>('pending');
  const [items, setItems] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try { setItems(await apiFetch(token, `/api/admin/products?status_filter=${filter}`)); }
    catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  }, [token, filter]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const decide = async (p: Product, approve: boolean) => {
    setBusy(prev => ({ ...prev, [p.id]: true })); setErr(null);
    try {
      await apiFetch(token, `/api/admin/products/${p.id}/approval`, {
        method: 'POST', body: JSON.stringify({ approve, note: note[p.id] || '' }),
      });
      await load();
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(prev => ({ ...prev, [p.id]: false })); }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="admin-products-screen">
      <View style={styles.header}>
        <Pressable testID="ap-back" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={COLORS.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Product Approval</Text>
        <View style={styles.iconBtn} />
      </View>

      <View style={styles.tabs}>
        {(['pending', 'approved', 'rejected'] as Filter[]).map(f => (
          <Pressable key={f} testID={`ap-tab-${f}`} onPress={() => setFilter(f)}
            style={[styles.tab, filter === f && { backgroundColor: META[f].color + '22', borderColor: META[f].color }]}>
            <Text style={[styles.tabText, filter === f && { color: META[f].color, fontWeight: '700' }]}>{META[f].label}</Text>
          </Pressable>
        ))}
      </View>

      {err && <Text style={styles.err} testID="ap-error">{err}</Text>}

      {loading ? (
        <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} />
      ) : items.length === 0 ? (
        <View style={styles.empty}><Ionicons name="pricetag-outline" size={48} color={COLORS.muted} /><Text style={styles.emptyText}>No {META[filter].label.toLowerCase()} products</Text></View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: SPACING.lg, gap: SPACING.md }} keyboardShouldPersistTaps="handled">
          {items.map(p => (
            <View key={p.id} style={styles.card} testID={`ap-item-${p.id}`}>
              <View style={styles.rowTop}>
                <Image source={p.image_url} style={styles.img} contentFit="cover" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.pt} numberOfLines={2}>{p.title}</Text>
                  <Text style={styles.pp}>₹{p.price} • Stock {p.stock}</Text>
                  <Text style={styles.pm}>By {p.seller_name || '—'}</Text>
                </View>
                <View style={[styles.statusPill, { backgroundColor: META[filter].color + '22' }]}>
                  <Text style={[styles.statusText, { color: META[filter].color }]}>{META[filter].label}</Text>
                </View>
              </View>
              {p.description ? <Text style={styles.desc} numberOfLines={3}>{p.description}</Text> : null}
              {p.approval_note ? <Text style={styles.oldNote}>Prev note: {p.approval_note}</Text> : null}

              {filter !== 'approved' && (
                <TextInput
                  testID={`ap-note-${p.id}`}
                  placeholder="Note (optional)"
                  placeholderTextColor={COLORS.muted}
                  value={note[p.id] || ''}
                  onChangeText={t => setNote(prev => ({ ...prev, [p.id]: t }))}
                  style={styles.noteInput}
                />
              )}

              <View style={styles.actions}>
                {filter !== 'approved' && (
                  <Pressable
                    testID={`ap-approve-${p.id}`}
                    disabled={busy[p.id]}
                    onPress={() => decide(p, true)}
                    style={[styles.actionBtn, styles.approveBtn, busy[p.id] && { opacity: 0.5 }]}
                  >
                    {busy[p.id] ? <ActivityIndicator color={COLORS.surface} size="small" /> : <><Ionicons name="checkmark" size={16} color={COLORS.surface} /><Text style={styles.approveText}>Approve</Text></>}
                  </Pressable>
                )}
                {filter !== 'rejected' && (
                  <Pressable
                    testID={`ap-reject-${p.id}`}
                    disabled={busy[p.id]}
                    onPress={() => decide(p, false)}
                    style={[styles.actionBtn, styles.rejectBtn, busy[p.id] && { opacity: 0.5 }]}
                  >
                    <Ionicons name="close" size={16} color={COLORS.error} />
                    <Text style={styles.rejectText}>Reject</Text>
                  </Pressable>
                )}
              </View>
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
  tabs: { flexDirection: 'row', gap: SPACING.sm, padding: SPACING.md },
  tab: { flex: 1, paddingVertical: SPACING.sm, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', backgroundColor: COLORS.surface },
  tabText: { color: COLORS.onSurfaceSecondary, fontSize: 13, fontWeight: '600' },
  err: { color: COLORS.error, textAlign: 'center', padding: SPACING.sm },
  empty: { alignItems: 'center', marginTop: SPACING.xxl, gap: SPACING.sm },
  emptyText: { color: COLORS.muted },
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, backgroundColor: COLORS.surface },
  rowTop: { flexDirection: 'row', gap: SPACING.md, alignItems: 'flex-start' },
  img: { width: 64, height: 64, borderRadius: RADIUS.sm, backgroundColor: COLORS.surfaceSecondary },
  pt: { fontWeight: '700', color: COLORS.onSurface, fontSize: 14 },
  pp: { color: COLORS.brand, fontWeight: '600', fontSize: 13, marginTop: 2 },
  pm: { color: COLORS.muted, fontSize: 12, marginTop: 2 },
  statusPill: { paddingHorizontal: SPACING.sm, paddingVertical: 3, borderRadius: RADIUS.pill },
  statusText: { fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  desc: { color: COLORS.onSurfaceSecondary, fontSize: 13, marginTop: SPACING.sm },
  oldNote: { color: COLORS.muted, fontSize: 12, marginTop: SPACING.xs, fontStyle: 'italic' },
  noteInput: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.sm, marginTop: SPACING.md, color: COLORS.onSurface, fontSize: 13 },
  actions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.md },
  actionBtn: { flex: 1, flexDirection: 'row', gap: SPACING.xs, paddingVertical: SPACING.sm, borderRadius: RADIUS.md, alignItems: 'center', justifyContent: 'center' },
  approveBtn: { backgroundColor: COLORS.success },
  approveText: { color: COLORS.surface, fontWeight: '700' },
  rejectBtn: { borderWidth: 1, borderColor: COLORS.error },
  rejectText: { color: COLORS.error, fontWeight: '700' },
});
