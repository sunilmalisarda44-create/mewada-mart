import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, ScrollView, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function AdminBackup() {
  const { token } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try { setStats(await apiFetch(token, '/api/admin/backup/statistics')); }
    catch (e: any) { setErr(e.message); setStats(null); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const exportBackup = async () => {
    setExporting(true);
    try {
      await apiFetch(token, '/api/admin/backup/export');
      setErr('Backup exported successfully');
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setExporting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="admin-backup-screen">
      <View style={styles.header}>
        <Pressable testID="backup-back" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={COLORS.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Backup & Restore</Text>
        <View style={styles.iconBtn} />
      </View>

      {err && <Text style={[styles.error, err.includes('successfully') && { backgroundColor: COLORS.successContainer }]} testID="backup-message">{err}</Text>}

      {loading ? (
        <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} />
      ) : !stats ? (
        <View style={styles.empty}>
          <Ionicons name="cloud-download-outline" size={48} color={COLORS.muted} />
          <Text style={styles.emptyText}>No backup data available</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="shield-checkmark" size={28} color={COLORS.success} />
              <View style={{ flex: 1, marginLeft: SPACING.md }}>
                <Text style={styles.cardTitle}>Last Backup</Text>
                <Text style={styles.cardSubtitle}>{stats.last_backup_time || 'Never'}</Text>
              </View>
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="document" size={28} color={COLORS.info} />
              <View style={{ flex: 1, marginLeft: SPACING.md }}>
                <Text style={styles.cardTitle}>Backup Size</Text>
                <Text style={styles.cardSubtitle}>{stats.backup_size || 'N/A'}</Text>
              </View>
            </View>
          </View>

          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="checkmark-done-circle" size={28} color={COLORS.warning} />
              <View style={{ flex: 1, marginLeft: SPACING.md }}>
                <Text style={styles.cardTitle}>Backup Status</Text>
                <Text style={styles.cardSubtitle}>{stats.status || 'Unknown'}</Text>
              </View>
            </View>
          </View>

          <Pressable
            testID="backup-export"
            onPress={exportBackup}
            disabled={exporting}
            style={({ pressed }) => [styles.actionBtn, pressed && { opacity: 0.8 }]}
          >
            {exporting ? (
              <ActivityIndicator size="small" color={COLORS.surface} />
            ) : (
              <View style={styles.actionBtnContent}>
                <Ionicons name="download" size={22} color={COLORS.surface} />
                <Text style={styles.actionBtnText}>Export Backup</Text>
              </View>
            )}
          </Pressable>

          <Text style={styles.note}>Backups are automatically created daily. You can download a manual backup here for external storage.</Text>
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
  card: { padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceSecondary },
  cardHeader: { flexDirection: 'row', alignItems: 'center' },
  cardTitle: { fontWeight: '600', color: COLORS.onSurface, fontSize: 15 },
  cardSubtitle: { color: COLORS.onSurfaceSecondary, fontSize: 13, marginTop: SPACING.xs },
  actionBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.brand, padding: SPACING.lg, borderRadius: RADIUS.md, marginTop: SPACING.md },
  actionBtnContent: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md },
  actionBtnText: { color: COLORS.surface, fontWeight: '700', fontSize: 16 },
  note: { fontSize: 12, color: COLORS.onSurfaceSecondary, textAlign: 'center', marginTop: SPACING.md },
});
