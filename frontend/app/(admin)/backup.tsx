import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, Platform, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

const API_URL = process.env.EXPO_PUBLIC_BACKEND_URL;

export default function AdminBackup() {
  const { token } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const exportBackup = async () => {
    setBusy(true);
    setStatus(null);
    try {
      const resp = await fetch(`${API_URL}/api/admin/backup/export`, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!resp.ok) {
        const err = await resp.text();
        throw new Error(err || 'Backup export failed');
      }
      if (Platform.OS === 'web') {
        const blob = await resp.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'mewada_backup.json';
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        setStatus('Backup downloaded');
      } else {
        setStatus('Backup export requested successfully. Download is available from the backend response.');
      }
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
        <Text style={styles.headerTitle}>Backup & Restore</Text>
        <View style={styles.iconBtn} />
      </View>
      <View style={styles.container}>
        <Pressable testID="backup-export" onPress={exportBackup} style={[styles.button, busy && { opacity: 0.6 }]} disabled={busy}>
          {busy ? <ActivityIndicator color={COLORS.surface} /> : <Text style={styles.buttonText}>Export Backup</Text>}
        </Pressable>
        {status ? <Text style={styles.status}>{status}</Text> : null}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { flexDirection: 'row', alignItems: 'center', padding: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontWeight: '700', color: COLORS.onSurface },
  container: { padding: SPACING.md },
  button: { backgroundColor: COLORS.brand, padding: SPACING.md, borderRadius: RADIUS.md, alignItems: 'center' },
  buttonText: { color: COLORS.surface, fontWeight: '700' },
  status: { marginTop: SPACING.sm, color: COLORS.onSurfaceSecondary },
});
