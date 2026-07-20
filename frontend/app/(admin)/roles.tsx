import React, { useCallback, useState } from 'react';
import { View, Text, ActivityIndicator, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function AdminRoles() {
  const { token } = useAuth();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<any[]>([]);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try { setItems(await apiFetch(token, '/api/admin/roles')); }
    catch (e: any) { setErr(e.message); setItems([]); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="admin-roles-screen">
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Admin Roles & Permissions</Text>
      </View>
      {err && <Text style={styles.error} testID="roles-error">{err}</Text>}
      {loading ? (
        <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} />
      ) : items.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="people-outline" size={48} color={COLORS.muted} />
          <Text style={styles.emptyText}>No roles configured</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {items.map((r, idx) => (
            <View key={r.key || idx} style={styles.roleCard} testID={`role-${r.key}`}>
              <View style={styles.roleHeader}>
                <Text style={styles.roleTitle}>{r.key?.toUpperCase() || 'UNKNOWN'}</Text>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{Array.isArray(r.permissions) ? r.permissions.length : 0} perms</Text>
                </View>
              </View>
              {Array.isArray(r.permissions) && r.permissions.length > 0 && (
                <View style={styles.permList}>
                  {r.permissions.map((perm: string, i: number) => (
                    <View key={i} style={styles.permItem}>
                      <Ionicons name="checkmark-circle" size={14} color={COLORS.success} />
                      <Text style={styles.permText}>{perm}</Text>
                    </View>
                  ))}
                </View>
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
  header: { paddingHorizontal: SPACING.md, paddingVertical: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border, backgroundColor: COLORS.surfaceSecondary },
  headerTitle: { fontSize: 18, fontWeight: '700', color: COLORS.onSurface },
  content: { padding: SPACING.md, gap: SPACING.md },
  roleCard: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, backgroundColor: COLORS.surfaceSecondary },
  roleHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: SPACING.md },
  roleTitle: { fontSize: 15, fontWeight: '700', color: COLORS.onSurface },
  badge: { backgroundColor: COLORS.brand, paddingHorizontal: SPACING.sm, paddingVertical: 2, borderRadius: RADIUS.pill },
  badgeText: { fontSize: 11, color: COLORS.surface, fontWeight: '700' },
  permList: { gap: SPACING.sm },
  permItem: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  permText: { fontSize: 12, color: COLORS.onSurfaceSecondary },
  empty: { alignItems: 'center', justifyContent: 'center', marginTop: SPACING.xxl * 2, gap: SPACING.md },
  emptyText: { color: COLORS.muted, fontSize: 14 },
  error: { color: COLORS.error, padding: SPACING.md, fontSize: 12 },
});
