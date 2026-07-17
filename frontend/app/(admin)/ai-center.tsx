import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, ScrollView, Pressable, TextInput } from 'react-native';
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
  const [cfgText, setCfgText] = useState('');
  const [logs, setLogs] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await apiFetch(token, '/api/admin/ai/config');
      setCfg(data);
      setCfgText(typeof data === 'string' ? data : JSON.stringify(data, null, 2));
      const logsData = await apiFetch(token, '/api/admin/ai/logs');
      setLogs(logsData);
    } catch (e: any) {
      setCfg({ error: e.message });
      setCfgText('');
      setLogs([]);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const saveConfig = async () => {
    setSaving(true);
    setStatus(null);
    try {
      let parsed: any;
      try {
        parsed = JSON.parse(cfgText);
      } catch {
        throw new Error('Config must be valid JSON');
      }
      await apiFetch(token, '/api/admin/ai/config', { method: 'POST', body: JSON.stringify(parsed) });
      setStatus('AI configuration saved');
      load();
    } catch (e: any) {
      setStatus(e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn}><Ionicons name="chevron-back" size={24} color={COLORS.onSurface} /></Pressable>
        <Text style={styles.headerTitle}>AI Control Center</Text>
        <View style={styles.iconBtn} />
      </View>
      {loading ? <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} /> : (
        <ScrollView contentContainerStyle={{ padding: SPACING.md, gap: SPACING.sm }}>
          {cfg?.error ? <Text style={{ color: COLORS.error }}>{cfg.error}</Text> : (
            <>
              <Text style={styles.section}>Current AI Settings</Text>
              <TextInput
                testID="ai-config"
                value={cfgText}
                onChangeText={setCfgText}
                multiline
                style={[styles.input, { minHeight: 180 }]}
              />
              <Pressable testID="ai-save" disabled={saving} onPress={saveConfig} style={[styles.saveBtn, saving && { opacity: 0.6 }]}>
                {saving ? <ActivityIndicator color={COLORS.surface} /> : <Text style={styles.saveText}>Save AI Config</Text>}
              </Pressable>
              {status ? <Text style={styles.status}>{status}</Text> : null}
              <Text style={styles.section}>AI Logs</Text>
              {logs.length === 0 ? <Text style={{ color: COLORS.muted }}>No AI logs available.</Text> : logs.map(log => (
                <View key={log.id || `${log.created_at}-${log.action}`} style={styles.logRow}>
                  <Text style={styles.logAction}>{log.action || log.type || 'log'}</Text>
                  <Text style={styles.logDetail}>{JSON.stringify(log.details || log, null, 2).slice(0, 120)}</Text>
                  <Text style={styles.logDate}>{log.created_at}</Text>
                </View>
              ))}
            </>
          )}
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
  section: { fontWeight: '700', color: COLORS.onSurface, marginBottom: SPACING.sm, marginTop: SPACING.sm },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.sm, color: COLORS.onSurface, backgroundColor: COLORS.surface },
  saveBtn: { backgroundColor: COLORS.brand, padding: SPACING.md, borderRadius: RADIUS.md, alignItems: 'center', marginTop: SPACING.sm },
  saveText: { color: COLORS.surface, fontWeight: '700' },
  status: { color: COLORS.success, marginTop: SPACING.sm, textAlign: 'center' },
  logRow: { padding: SPACING.sm, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceSecondary, marginBottom: SPACING.sm },
  logAction: { fontWeight: '700', color: COLORS.onSurface },
  logDetail: { color: COLORS.muted, marginTop: SPACING.xs, fontSize: 12 },
  logDate: { color: COLORS.onSurfaceSecondary, marginTop: SPACING.xs, fontSize: 11 },
});
