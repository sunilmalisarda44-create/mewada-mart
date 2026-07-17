import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

const OVERRIDE_TYPES = ['category', 'seller'] as const;

export default function AdminCommissionAdvanced() {
  const { token } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<any[]>([]);
  const [type, setType] = useState<typeof OVERRIDE_TYPES[number]>('category');
  const [targetId, setTargetId] = useState('');
  const [rate, setRate] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setItems(await apiFetch(token, '/api/admin/commission/overrides')); }
    catch (e: any) { setItems([]); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const createOverride = async () => {
    setBusy(true);
    setStatus(null);
    try {
      if (!targetId.trim()) throw new Error('Target ID is required');
      const payload = {
        type,
        target_id: targetId.trim(),
        rate: Number(rate),
        effective_from: effectiveFrom.trim() || undefined,
      };
      if (!payload.rate || Number.isNaN(payload.rate)) throw new Error('Valid commission rate is required');
      await apiFetch(token, '/api/admin/commission/overrides', { method: 'POST', body: JSON.stringify(payload) });
      setTargetId('');
      setRate('');
      setEffectiveFrom('');
      setStatus('Override created successfully');
      load();
    } catch (e: any) {
      setStatus(e.message);
    } finally {
      setBusy(false);
    }
  };

  const deleteOverride = async (id: string) => {
    setBusy(true);
    setStatus(null);
    try {
      await apiFetch(token, `/api/admin/commission/overrides/${id}`, { method: 'DELETE' });
      setStatus('Override deleted');
      load();
    } catch (e: any) {
      setStatus(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn}><Ionicons name="chevron-back" size={24} color={COLORS.onSurface} /></Pressable>
        <Text style={styles.headerTitle}>Commission Management</Text>
        <View style={styles.iconBtn} />
      </View>
      <ScrollView contentContainerStyle={{ padding: SPACING.md, gap: SPACING.sm }} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Add Override</Text>
          <View style={styles.row}>
            {OVERRIDE_TYPES.map(o => (
              <Pressable key={o} onPress={() => setType(o)} style={[styles.tabBtn, type === o && styles.tabBtnActive]}>
                <Text style={[styles.tabText, type === o && styles.tabTextActive]}>{o.toUpperCase()}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput
            testID="commission-target"
            value={targetId}
            onChangeText={setTargetId}
            placeholder={`Target ID (${type === 'category' ? 'category_id' : 'seller_id'})`}
            placeholderTextColor={COLORS.muted}
            style={styles.input}
          />
          <TextInput
            testID="commission-rate"
            value={rate}
            onChangeText={setRate}
            placeholder="Commission rate (%)"
            placeholderTextColor={COLORS.muted}
            keyboardType="numeric"
            style={styles.input}
          />
          <TextInput
            testID="commission-effective"
            value={effectiveFrom}
            onChangeText={setEffectiveFrom}
            placeholder="Effective from (YYYY-MM-DD optional)"
            placeholderTextColor={COLORS.muted}
            style={styles.input}
          />
          <Pressable testID="commission-create" onPress={createOverride} style={[styles.actionBtn, busy && { opacity: 0.6 }]} disabled={busy}>
            {busy ? <ActivityIndicator color={COLORS.surface} /> : <Text style={styles.actionText}>Create Override</Text>}
          </Pressable>
          {status ? <Text style={styles.status}>{status}</Text> : null}
        </View>

        {loading ? <ActivityIndicator color={COLORS.brand} style={{ marginTop: 20 }} /> : (
          items.length === 0 ? <Text style={{ color: COLORS.muted }}>No overrides configured</Text> : items.map(it => (
            <View key={it.id} style={styles.card}>
              <View style={styles.cardHeader}>
                <Text style={styles.title}>{it.type.toUpperCase()} • {it.target_id}</Text>
                <Pressable onPress={() => deleteOverride(it.id)} style={styles.deleteBtn}>
                  <Ionicons name="trash" size={18} color={COLORS.error} />
                </Pressable>
              </View>
              <Text style={styles.subtitle}>Rate: {it.rate}% • Effective: {it.effective_from}</Text>
              <Text style={styles.note}>Created at {it.created_at || 'N/A'}</Text>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700', color: COLORS.onSurface },
  card: { padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceSecondary, gap: SPACING.sm },
  sectionTitle: { fontWeight: '700', color: COLORS.onSurface, marginBottom: SPACING.sm },
  row: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.sm },
  tabBtn: { flex: 1, padding: SPACING.sm, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, alignItems: 'center' },
  tabBtnActive: { backgroundColor: COLORS.brand },
  tabText: { color: COLORS.onSurfaceSecondary, fontWeight: '700' },
  tabTextActive: { color: COLORS.surface },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.sm, color: COLORS.onSurface, backgroundColor: COLORS.surface },
  actionBtn: { backgroundColor: COLORS.brand, padding: SPACING.md, borderRadius: RADIUS.md, alignItems: 'center' },
  actionText: { color: COLORS.surface, fontWeight: '700' },
  status: { color: COLORS.success, marginTop: SPACING.sm, textAlign: 'center' },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontWeight: '700', color: COLORS.onSurface },
  subtitle: { color: COLORS.muted, marginTop: SPACING.xs },
  note: { color: COLORS.onSurfaceSecondary, marginTop: SPACING.xs, fontSize: 12 },
  deleteBtn: { padding: SPACING.xs },
});
