import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, TextInput } from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

interface Product {
  id: string; title: string; image_url: string; price: number; stock: number; approval_status?: string;
}

export default function Inventory() {
  const { token, user } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try {
      const list: Product[] = await apiFetch(token, `/api/products?seller_id=${user?.id}`);
      setItems(list);
      const d: Record<string, string> = {};
      list.forEach(p => { d[p.id] = String(p.stock); });
      setDrafts(d);
    } catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  }, [token, user?.id]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const bump = (p: Product, delta: number) => {
    const cur = parseInt(drafts[p.id] || '0', 10) || 0;
    const next = Math.max(0, cur + delta);
    setDrafts(prev => ({ ...prev, [p.id]: String(next) }));
  };

  const save = async (p: Product) => {
    const v = parseInt(drafts[p.id] || '0', 10);
    if (isNaN(v) || v < 0) { setErr('Stock must be a non-negative integer'); return; }
    setSaving(prev => ({ ...prev, [p.id]: true })); setErr(null);
    try {
      await apiFetch(token, `/api/seller/products/${p.id}/stock`, {
        method: 'PATCH', body: JSON.stringify({ stock: v }),
      });
      setItems(list => list.map(x => x.id === p.id ? { ...x, stock: v } : x));
    } catch (e: any) { setErr(e.message); }
    finally { setSaving(prev => ({ ...prev, [p.id]: false })); }
  };

  const lowStockCount = items.filter(p => p.stock <= 5).length;

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="seller-inventory-screen">
      <View style={styles.header}>
        <Pressable testID="inv-back" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={COLORS.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Inventory</Text>
        <View style={styles.iconBtn} />
      </View>
      {lowStockCount > 0 && (
        <View style={styles.warn} testID="inv-lowstock-banner">
          <Ionicons name="warning" size={16} color={COLORS.warning} />
          <Text style={styles.warnText}>{lowStockCount} product(s) low on stock (≤5)</Text>
        </View>
      )}
      {err && <Text style={styles.err} testID="inv-error">{err}</Text>}
      {loading ? (
        <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} />
      ) : items.length === 0 ? (
        <View style={styles.empty}><Ionicons name="cube-outline" size={48} color={COLORS.muted} /><Text style={styles.emptyText}>No products yet</Text></View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: SPACING.lg, gap: SPACING.md }} keyboardShouldPersistTaps="handled">
          {items.map(p => {
            const changed = drafts[p.id] !== String(p.stock);
            const low = p.stock <= 5;
            return (
              <View key={p.id} style={styles.card} testID={`inv-item-${p.id}`}>
                <Image source={p.image_url} style={styles.img} contentFit="cover" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.pt} numberOfLines={1}>{p.title}</Text>
                  <Text style={styles.pp}>₹{p.price} • Current: {p.stock}{low ? ' • LOW' : ''}</Text>
                  {p.approval_status && p.approval_status !== 'approved' && (
                    <Text style={[styles.pp, { color: p.approval_status === 'rejected' ? COLORS.error : COLORS.warning }]}>
                      {p.approval_status.toUpperCase()}
                    </Text>
                  )}
                  <View style={styles.stepper}>
                    <Pressable testID={`inv-minus-${p.id}`} onPress={() => bump(p, -1)} style={styles.stepBtn}>
                      <Ionicons name="remove" size={18} color={COLORS.onSurface} />
                    </Pressable>
                    <TextInput
                      testID={`inv-stock-${p.id}`}
                      style={styles.input}
                      value={drafts[p.id]}
                      onChangeText={t => setDrafts(prev => ({ ...prev, [p.id]: t.replace(/[^0-9]/g, '') }))}
                      keyboardType="number-pad"
                    />
                    <Pressable testID={`inv-plus-${p.id}`} onPress={() => bump(p, 1)} style={styles.stepBtn}>
                      <Ionicons name="add" size={18} color={COLORS.onSurface} />
                    </Pressable>
                    <Pressable
                      testID={`inv-save-${p.id}`}
                      onPress={() => save(p)}
                      disabled={!changed || saving[p.id]}
                      style={[styles.saveBtn, (!changed || saving[p.id]) && { opacity: 0.5 }]}
                    >
                      {saving[p.id] ? <ActivityIndicator color={COLORS.surface} size="small" /> : <Text style={styles.saveText}>Save</Text>}
                    </Pressable>
                  </View>
                </View>
              </View>
            );
          })}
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
  warn: { flexDirection: 'row', gap: SPACING.sm, backgroundColor: '#FEF3C7', padding: SPACING.sm, alignItems: 'center', justifyContent: 'center' },
  warnText: { color: COLORS.warning, fontWeight: '600', fontSize: 13 },
  err: { color: COLORS.error, textAlign: 'center', padding: SPACING.sm },
  empty: { alignItems: 'center', marginTop: SPACING.xxl, gap: SPACING.sm },
  emptyText: { color: COLORS.muted },
  card: { flexDirection: 'row', gap: SPACING.md, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.sm, backgroundColor: COLORS.surface },
  img: { width: 60, height: 60, borderRadius: RADIUS.sm, backgroundColor: COLORS.surfaceSecondary },
  pt: { fontWeight: '600', color: COLORS.onSurface },
  pp: { color: COLORS.muted, fontSize: 12, marginTop: 2 },
  stepper: { flexDirection: 'row', gap: SPACING.xs, alignItems: 'center', marginTop: SPACING.sm },
  stepBtn: { width: 32, height: 32, borderRadius: RADIUS.sm, borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center' },
  input: { minWidth: 50, textAlign: 'center', borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.sm, paddingHorizontal: SPACING.sm, paddingVertical: 6, color: COLORS.onSurface, fontWeight: '600' },
  saveBtn: { marginLeft: SPACING.sm, backgroundColor: COLORS.brand, paddingHorizontal: SPACING.md, paddingVertical: 8, borderRadius: RADIUS.sm },
  saveText: { color: COLORS.surface, fontWeight: '700', fontSize: 12 },
});
