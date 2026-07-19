import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

type Coupon = { id?: string; code: string; discount_type: string; discount_value: number; expires_at?: string; active: boolean; usage_limit?: number };

export default function AdminCoupons() {
  const { token } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<Coupon | null>(null);

  const [code, setCode] = useState('');
  const [discountType, setDiscountType] = useState<'percentage' | 'fixed'>('percentage');
  const [discountValue, setDiscountValue] = useState('10');
  const [expiresAt, setExpiresAt] = useState('');
  const [usageLimit, setUsageLimit] = useState('');
  const [active, setActive] = useState(true);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try { setItems(await apiFetch(token, '/api/admin/coupons')); }
    catch (e:any) { setErr(e.message); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const reset = () => {
    setEditing(null); setCode(''); setDiscountType('percentage'); setDiscountValue('10'); setExpiresAt(''); setUsageLimit(''); setActive(true); setErr(null);
  };

  const save = async () => {
    if (!code.trim()) { setErr('Coupon code is required'); return; }
    if (!discountValue || Number(discountValue) <= 0) { setErr('Discount value is required'); return; }
    setBusy(true); setErr(null);
    try {
      const payload = {
        code: code.trim(), discount_type: discountType, discount_value: Number(discountValue), expires_at: expiresAt || null,
        active, usage_limit: usageLimit ? Number(usageLimit) : null,
      };
      if (editing?.code) {
        await apiFetch(token, `/api/admin/coupons/${editing.code}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch(token, '/api/admin/coupons', { method: 'POST', body: JSON.stringify(payload) });
      }
      reset(); await load();
    } catch (e:any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const remove = async (item: Coupon) => {
    setErr(null);
    try { await apiFetch(token, `/api/admin/coupons/${item.code}`, { method: 'DELETE' }); await load(); }
    catch (e:any) { setErr(e.message); }
  };

  const edit = (item: Coupon) => {
    setEditing(item); setCode(item.code); setDiscountType(item.discount_type as any); setDiscountValue(String(item.discount_value)); setExpiresAt(item.expires_at || ''); setUsageLimit(item.usage_limit ? String(item.usage_limit) : ''); setActive(item.active);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn}><Ionicons name="chevron-back" size={24} color={COLORS.onSurface} /></Pressable>
        <Text style={styles.headerTitle}>Coupons</Text>
        <View style={styles.iconBtn} />
      </View>
      <ScrollView contentContainerStyle={{ padding: SPACING.lg, gap: SPACING.md }} keyboardShouldPersistTaps="handled">
        <View style={styles.formBox}>
          <Text style={styles.formTitle}>{editing ? 'Edit coupon' : 'New coupon'}</Text>
          <TextInput style={styles.input} value={code} onChangeText={setCode} placeholder="Code" placeholderTextColor={COLORS.muted} autoCapitalize="characters" testID="coupon-code" />
          <View style={styles.inlineRow}>
            <Pressable style={[styles.tag, discountType === 'percentage' && styles.tagActive]} onPress={() => setDiscountType('percentage')}><Text style={[styles.tagText, discountType === 'percentage' && styles.tagTextActive]}>%</Text></Pressable>
            <Pressable style={[styles.tag, discountType === 'fixed' && styles.tagActive]} onPress={() => setDiscountType('fixed')}><Text style={[styles.tagText, discountType === 'fixed' && styles.tagTextActive]}>₹</Text></Pressable>
            <TextInput style={[styles.input, { flex: 1 }]} value={discountValue} onChangeText={setDiscountValue} placeholder="Value" placeholderTextColor={COLORS.muted} keyboardType="numeric" testID="coupon-value" />
          </View>
          <TextInput style={styles.input} value={expiresAt} onChangeText={setExpiresAt} placeholder="Expires at (ISO)" placeholderTextColor={COLORS.muted} autoCapitalize="none" testID="coupon-expires" />
          <TextInput style={styles.input} value={usageLimit} onChangeText={setUsageLimit} placeholder="Usage limit" placeholderTextColor={COLORS.muted} keyboardType="numeric" testID="coupon-limit" />
          <View style={styles.row}><Text style={styles.checkboxLabel}>Active</Text><Pressable onPress={() => setActive(!active)} style={[styles.checkbox, active && styles.checkboxActive]}><Text style={styles.checkboxText}>{active ? 'Yes' : 'No'}</Text></Pressable></View>
          {err ? <Text style={styles.err}>{err}</Text> : null}
          <View style={styles.actions}>
            <Pressable onPress={reset} style={[styles.button, styles.cancelButton]}><Text style={styles.cancelText}>Reset</Text></Pressable>
            <Pressable onPress={save} disabled={busy} style={[styles.button, styles.saveButton, busy && { opacity: 0.5 }]}>
              {busy ? <ActivityIndicator color={COLORS.surface} /> : <Text style={styles.saveText}>{editing ? 'Save coupon' : 'Add coupon'}</Text>}
            </Pressable>
          </View>
        </View>
        {loading ? <ActivityIndicator color={COLORS.brand} style={{ marginTop: 32 }} /> : (
          items.length === 0 ? (
            <View style={styles.empty}><Ionicons name="pricetag-outline" size={48} color={COLORS.muted} /><Text style={styles.emptyText}>No coupons yet</Text></View>
          ) : items.map(item => (
            <View key={item.code} style={styles.card}>
              <View style={styles.rowBetween}><Text style={styles.titleText}>{item.code}</Text><Text style={styles.small}>{item.active ? 'Active' : 'Inactive'}</Text></View>
              <Text style={styles.subtitle}>{item.discount_type === 'percentage' ? `${item.discount_value}% off` : `₹${item.discount_value} off`}</Text>
              <Text style={styles.meta}>{item.expires_at ? `Expires ${item.expires_at}` : 'No expiry'}</Text>
              <Text style={styles.meta}>{item.usage_limit ? `Usage left: ${item.usage_limit}` : 'Unlimited use'}</Text>
              <View style={styles.cardActions}>
                <Pressable onPress={() => edit(item)} style={styles.actionButton}><Text style={styles.actionText}>Edit</Text></Pressable>
                <Pressable onPress={() => remove(item)} style={styles.deleteButton}><Text style={styles.deleteText}>Delete</Text></Pressable>
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { flexDirection: 'row', alignItems: 'center', padding: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontWeight: '700', color: COLORS.onSurface },
  formBox: { backgroundColor: COLORS.surfaceSecondary, borderRadius: RADIUS.md, padding: SPACING.md, gap: SPACING.sm },
  formTitle: { fontSize: 15, fontWeight: '700', color: COLORS.onSurface },
  input: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.sm, color: COLORS.onSurface, fontSize: 14 },
  inlineRow: { flexDirection: 'row', gap: SPACING.sm },
  tag: { paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border },
  tagActive: { backgroundColor: COLORS.brand, borderColor: COLORS.brand },
  tagText: { color: COLORS.onSurfaceSecondary },
  tagTextActive: { color: COLORS.surface, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  checkboxLabel: { color: COLORS.onSurface, fontWeight: '600' },
  checkbox: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.sm },
  checkboxActive: { backgroundColor: COLORS.brand },
  checkboxText: { color: COLORS.onSurface },
  err: { color: COLORS.error },
  actions: { flexDirection: 'row', gap: SPACING.sm, justifyContent: 'flex-end' },
  button: { borderRadius: RADIUS.md, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, alignItems: 'center' },
  cancelButton: { borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  saveButton: { backgroundColor: COLORS.brand },
  cancelText: { color: COLORS.onSurfaceSecondary, fontWeight: '700' },
  saveText: { color: COLORS.surface, fontWeight: '700' },
  empty: { alignItems: 'center', marginTop: SPACING.xl, gap: SPACING.sm },
  emptyText: { color: COLORS.muted },
  card: { backgroundColor: COLORS.surfaceSecondary, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, gap: SPACING.xs },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  titleText: { color: COLORS.onSurface, fontWeight: '700' },
  subtitle: { color: COLORS.muted, fontSize: 13 },
  meta: { color: COLORS.onSurfaceSecondary, fontSize: 12 },
  small: { color: COLORS.muted, fontSize: 12 },
  cardActions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.sm },
  actionButton: { padding: SPACING.sm, borderRadius: RADIUS.md, backgroundColor: COLORS.brand },
  actionText: { color: COLORS.surface, fontWeight: '700' },
  deleteButton: { padding: SPACING.sm, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.error },
  deleteText: { color: COLORS.error, fontWeight: '700' },
});
