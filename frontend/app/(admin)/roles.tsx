import React, { useCallback, useState } from 'react';
import { View, Text, ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING } from '@/src/theme';

export default function AdminRoles() {
  const { token } = useAuth();
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<any[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try { setItems(await apiFetch(token, '/api/admin/roles')); }
    catch (e: any) { setItems([]); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.surface }}>
      <View style={{ padding: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border }}>
        <Text style={{ fontWeight: '700' }}>Admin Roles</Text>
      </View>
      {loading ? <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} /> : (
        <ScrollView contentContainerStyle={{ padding: SPACING.md }}>
          {items.map(r => (
            <View key={r.key} style={{ marginBottom: SPACING.sm }}>
              <Text style={{ fontWeight: '700' }}>{r.key}</Text>
              <Text style={{ color: COLORS.muted }}>{JSON.stringify(r.permissions)}</Text>
            </View>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
