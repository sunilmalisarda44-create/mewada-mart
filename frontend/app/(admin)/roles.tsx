import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, ScrollView, Pressable, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function AdminRoles() {
  const { token } = useAuth();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<any[]>([]);
  const [keyInput, setKeyInput] = useState('');
  const [permissionsInput, setPermissionsInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setItems(await apiFetch(token, '/api/admin/roles')); }
    catch (e: any) { setItems([]); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const createRole = async () => {
    setBusy(true);
    setStatus(null);
    try {
      if (!keyInput.trim()) throw new Error('Role key is required');
      const permissions = permissionsInput.split(',').map(p => p.trim()).filter(Boolean);
      if (permissions.length === 0) throw new Error('Provide at least one permission');
      await apiFetch(token, '/api/admin/roles', {
        method: 'POST',
        body: JSON.stringify({ key: keyInput.trim(), permissions }),
      });
      setKeyInput('');
      setPermissionsInput('');
      setStatus('Role created successfully');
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
        <Text style={styles.headerTitle}>Admin Roles</Text>
      </View>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.card}>
          <Text style={styles.section}>Create Role</Text>
          <TextInput
            testID="role-key"
            value={keyInput}
            onChangeText={setKeyInput}
            placeholder="Role key"
            placeholderTextColor={COLORS.muted}
            style={styles.input}
          />
          <TextInput
            testID="role-permissions"
            value={permissionsInput}
            onChangeText={setPermissionsInput}
            placeholder="Permissions (comma separated)"
            placeholderTextColor={COLORS.muted}
            style={styles.input}
          />
          <Pressable testID="role-create" disabled={busy} onPress={createRole} style={[styles.button, busy && { opacity: 0.6 }]}>
            <Text style={styles.buttonText}>{busy ? 'Creating...' : 'Create Role'}</Text>
          </Pressable>
          {status ? <Text style={styles.status}>{status}</Text> : null}
        </View>

        {loading ? <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} /> : (
          items.map(r => (
            <View key={r.key} style={styles.roleItem}>
              <Text style={styles.roleKey}>{r.key}</Text>
              <Text style={styles.rolePerms}>{JSON.stringify(r.permissions)}</Text>
            </View>
          ))
        )}
      </ScrollView>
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
  button: { backgroundColor: COLORS.brand, padding: SPACING.md, borderRadius: RADIUS.md, alignItems: 'center' },
  buttonText: { color: COLORS.surface, fontWeight: '700' },
  status: { color: COLORS.success, marginTop: SPACING.sm, textAlign: 'center' },
  roleItem: { padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, marginBottom: SPACING.sm },
  roleKey: { fontWeight: '700', color: COLORS.onSurface },
  rolePerms: { color: COLORS.muted, marginTop: SPACING.xs },
});
