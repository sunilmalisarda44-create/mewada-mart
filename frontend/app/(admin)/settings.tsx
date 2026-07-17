import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, ScrollView, Pressable, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function AdminSettings() {
  const { token } = useAuth();
  const [loading, setLoading] = useState(true);
  const [cfg, setCfg] = useState<any>(null);
  const [keyInput, setKeyInput] = useState('');
  const [valueInput, setValueInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setCfg(await apiFetch(token, '/api/admin/settings')); }
    catch (e: any) { setCfg({}); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const saveSetting = async () => {
    setBusy(true);
    setStatus(null);
    try {
      if (!keyInput.trim()) throw new Error('Key is required');
      let parsed: any = valueInput;
      try {
        parsed = JSON.parse(valueInput);
      } catch {
        parsed = valueInput;
      }
      await apiFetch(token, '/api/admin/settings', {
        method: 'POST',
        body: JSON.stringify({ key: keyInput.trim(), value: parsed }),
      });
      setStatus('Setting saved');
      setKeyInput('');
      setValueInput('');
      load();
    } catch (e: any) {
      setStatus(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>System Settings</Text>
      </View>
      {loading ? <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} /> : (
        <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <Text style={styles.section}>Create / Update Setting</Text>
            <TextInput
              testID="settings-key"
              value={keyInput}
              onChangeText={setKeyInput}
              placeholder="Setting key"
              placeholderTextColor={COLORS.muted}
              style={styles.input}
            />
            <TextInput
              testID="settings-value"
              value={valueInput}
              onChangeText={setValueInput}
              placeholder='Setting value (string or JSON)'
              placeholderTextColor={COLORS.muted}
              style={[styles.input, { minHeight: 80 }]}
              multiline
            />
            <Pressable testID="settings-save" disabled={busy} onPress={saveSetting} style={[styles.saveBtn, busy && { opacity: 0.6 }]}>
              <Text style={styles.saveText}>{busy ? 'Saving...' : 'Save Setting'}</Text>
            </Pressable>
            {status ? <Text style={styles.status}>{status}</Text> : null}
          </View>

          <Text style={styles.section}>Current Settings</Text>
          {Object.keys(cfg || {}).length === 0 ? <Text style={styles.emptyText}>No settings configured</Text> : Object.entries(cfg).map(([k, v]) => (
            <View key={k} style={styles.settingItem}>
              <Text style={styles.settingKey}>{k}</Text>
              <Text style={styles.settingValue}>{JSON.stringify(v)}</Text>
            </View>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { padding: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  headerTitle: { fontWeight: '700', color: COLORS.onSurface },
  container: { padding: SPACING.md, gap: SPACING.sm },
  card: { padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceSecondary },
  section: { fontWeight: '700', color: COLORS.onSurface, marginBottom: SPACING.sm },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.sm, backgroundColor: COLORS.surface, color: COLORS.onSurface, marginBottom: SPACING.sm },
  saveBtn: { backgroundColor: COLORS.brand, padding: SPACING.md, borderRadius: RADIUS.md, alignItems: 'center' },
  saveText: { color: COLORS.surface, fontWeight: '700' },
  status: { color: COLORS.success, marginTop: SPACING.sm, textAlign: 'center' },
  emptyText: { color: COLORS.muted },
  settingItem: { padding: SPACING.sm, borderRadius: RADIUS.sm, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, marginBottom: SPACING.sm },
  settingKey: { fontWeight: '700', color: COLORS.onSurface },
  settingValue: { color: COLORS.muted, marginTop: SPACING.xs },
});
