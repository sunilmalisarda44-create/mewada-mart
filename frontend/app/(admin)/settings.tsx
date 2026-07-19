import React, { useCallback, useState } from 'react';
import { View, Text, ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING } from '@/src/theme';

export default function AdminSettings() {
  const { token } = useAuth();
  const [loading, setLoading] = useState(true);
  const [cfg, setCfg] = useState<any>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setCfg(await apiFetch(token, '/api/admin/settings')); }
    catch (e: any) { setCfg({}); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.surface }}>
      <View style={{ padding: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border }}>
        <Text style={{ fontWeight: '700' }}>System Settings</Text>
      </View>
      {loading ? <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} /> : (
        <ScrollView contentContainerStyle={{ padding: SPACING.md }}>
          {Object.keys(cfg || {}).length === 0 ? <Text style={{ color: COLORS.muted }}>No settings configured</Text> : Object.entries(cfg).map(([k,v]) => (
            <View key={k} style={{ marginBottom: SPACING.sm }}>
              <Text style={{ fontWeight: '700' }}>{k}</Text>
              <Text style={{ color: COLORS.muted }}>{JSON.stringify(v)}</Text>
            </View>
          ))}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
