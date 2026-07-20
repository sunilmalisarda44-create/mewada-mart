import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, ScrollView, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function AdminAI() {
  const { token } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [cfg, setCfg] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try { setCfg(await apiFetch(token, '/api/admin/ai/config')); }
    catch (e: any) { setErr(e.message); setCfg(null); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const formatKey = (key: string) => key.replace(/_/g, ' ').split(' ').map(w => w[0]?.toUpperCase() + w.slice(1)).join(' ');
  const formatValue = (val: any): string => {
    if (typeof val === 'boolean') return val ? 'Enabled' : 'Disabled';
    if (typeof val === 'number') return val.toString();
    if (typeof val === 'string') return val;
    return JSON.stringify(val);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="admin-ai-screen">
      <View style={styles.header}>
        <Pressable testID="ai-back" onPress={() => router.back()} style={styles.iconBtn}><Ionicons name="chevron-back" size={24} color={COLORS.onSurface} /></Pressable>
        <Text style={styles.headerTitle}>AI Control Center</Text>
        <View style={styles.iconBtn} />
      </View>
      {err && <Text style={styles.error} testID="ai-error">{err}</Text>}
      {loading ? <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} /> : !cfg ? (
        <View style={styles.empty}>
          <Ionicons name="sparkles-outline" size={48} color={COLORS.muted} />
          <Text style={styles.emptyText}>No AI configuration available</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} testID="ai-config">
          {Object.entries(cfg).map(([key, val]: [string, any], idx: number) => (
            <View key={idx} style={styles.configItem} testID={`ai-config-${idx}`}>
              <Text style={styles.configKey}>{formatKey(key)}</Text>
              <Text style={styles.configValue}>{formatValue(val)}</Text>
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
  error: { color: COLORS.error, backgroundColor: COLORS.errorContainer, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, marginTop: SPACING.xs },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACING.md },
  emptyText: { color: COLORS.muted, fontSize: 16 },
  content: { padding: SPACING.md, gap: SPACING.md },
  configItem: { padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceSecondary },
  configKey: { fontWeight: '600', color: COLORS.onSurface, marginBottom: SPACING.xs },
  configValue: { color: COLORS.onSurfaceSecondary, fontSize: 14 },
});
