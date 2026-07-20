import React, { useCallback, useState } from 'react';
import { View, Text, ActivityIndicator, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function AdminSettings() {
  const { token } = useAuth();
  const [loading, setLoading] = useState(true);
  const [cfg, setCfg] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try { setCfg(await apiFetch(token, '/api/admin/settings')); }
    catch (e: any) { setErr(e.message); setCfg({}); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const formatValue = (key: string, value: any): string => {
    if (typeof value === 'boolean') return value ? 'Enabled' : 'Disabled';
    if (typeof value === 'number') return key.includes('rate') || key.includes('commission') ? `${value}%` : String(value);
    return String(value);
  };

  const formatKey = (key: string): string => {
    return key.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="admin-settings-screen">
      <View style={styles.header}>
        <Text style={styles.headerTitle}>System Settings</Text>
      </View>
      {err && <Text style={styles.error} testID="settings-error">{err}</Text>}
      {loading ? (
        <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} />
      ) : Object.keys(cfg || {}).length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="settings-outline" size={48} color={COLORS.muted} />
          <Text style={styles.emptyText}>No settings configured</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {Object.entries(cfg).map(([k, v]) => (
            <View key={k} style={styles.settingRow} testID={`setting-${k}`}>
              <View style={{ flex: 1 }}>
                <Text style={styles.settingKey}>{formatKey(k)}</Text>
                <Text style={styles.settingValue}>{formatValue(k, v)}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={COLORS.muted} />
            </View>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { paddingHorizontal: SPACING.md, paddingVertical: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border, backgroundColor: COLORS.surfaceSecondary },
  headerTitle: { fontSize: 18, fontWeight: '700', color: COLORS.onSurface },
  content: { padding: SPACING.md, gap: SPACING.md },
  settingRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, paddingVertical: SPACING.md, paddingHorizontal: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border, borderRadius: RADIUS.md },
  settingKey: { fontSize: 14, fontWeight: '700', color: COLORS.onSurface },
  settingValue: { fontSize: 13, color: COLORS.muted, marginTop: SPACING.xs },
  empty: { alignItems: 'center', justifyContent: 'center', marginTop: SPACING.xxl * 2, gap: SPACING.md },
  emptyText: { color: COLORS.muted, fontSize: 14 },
  error: { color: COLORS.error, padding: SPACING.md, fontSize: 12 },
});
