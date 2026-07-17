import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function AdminCommission() {
  const { token } = useAuth();
  const router = useRouter();
  const [commission, setCommission] = useState<string>('10');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const data = await apiFetch(token, '/api/admin/commission');
      setCommission(String(data.commission_rate ?? 10));
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const save = async () => {
    setSaving(true);
    setErr(null);
    const value = parseFloat(commission);
    if (Number.isNaN(value) || value < 0 || value > 100) {
      setErr('Enter a valid commission percent between 0 and 100');
      setSaving(false);
      return;
    }
    try {
      await apiFetch(token, '/api/admin/commission', {
        method: 'POST',
        body: JSON.stringify({ rate: value }),
      });
      load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="admin-commission-screen">
      <View style={styles.header}>
        <Pressable testID="commission-back" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={COLORS.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Commission</Text>
        <View style={styles.iconBtn} />
      </View>

      <View style={styles.body}>
        {loading ? (
          <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} />
        ) : (
          <>
            <Text style={styles.label}>Platform commission rate</Text>
            <View style={styles.inputRow}>
              <TextInput
                testID="commission-input"
                value={commission}
                onChangeText={setCommission}
                keyboardType="numeric"
                placeholder="Commission %"
                placeholderTextColor={COLORS.muted}
                style={styles.input}
              />
              <Text style={styles.suffix}>%</Text>
            </View>
            {err ? <Text style={styles.err} testID="commission-error">{err}</Text> : null}
            <Pressable
              testID="commission-save"
              onPress={save}
              disabled={saving}
              style={[styles.saveBtn, saving && { opacity: 0.7 }]}
            >
              {saving ? <ActivityIndicator color={COLORS.surface} /> : <Text style={styles.saveText}>Save</Text>}
            </Pressable>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700', color: COLORS.onSurface },
  body: { padding: SPACING.lg },
  label: { color: COLORS.onSurfaceSecondary, fontSize: 14, marginBottom: SPACING.sm },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  input: { flex: 1, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, color: COLORS.onSurface, fontSize: 16, backgroundColor: COLORS.surfaceSecondary },
  suffix: { color: COLORS.onSurfaceSecondary, fontWeight: '700' },
  err: { color: COLORS.error, marginTop: SPACING.sm },
  saveBtn: { marginTop: SPACING.lg, backgroundColor: COLORS.brand, paddingVertical: SPACING.md, borderRadius: RADIUS.md, alignItems: 'center' },
  saveText: { color: COLORS.surface, fontWeight: '700' },
});
