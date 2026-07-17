import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING } from '@/src/theme';

export default function AdminAudit() {
  const { token } = useAuth();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<any[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try { setItems(await apiFetch(token, '/api/admin/audit/logs')); }
    catch (e: any) { setItems([]); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.surface }}>
      <View style={{ padding: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border }}>
        <Text style={{ fontWeight: '700' }}>Audit Logs</Text>
      </View>
      {loading ? <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} /> : (
        <ScrollView contentContainerStyle={{ padding: SPACING.md }}>
          {items.map(it => (
            <View key={it.id} style={{ marginBottom: SPACING.sm }}>
              <Text style={{ fontWeight: '700' }}>{it.action || it.path}</Text>
              <Text style={{ color: COLORS.muted }}>{it.created_at} • {it.admin_id ?? 'system'}</Text>
            </View>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
