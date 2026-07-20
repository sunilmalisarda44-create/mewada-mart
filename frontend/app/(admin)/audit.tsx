import React, { useCallback, useState } from 'react';
import { View, Text, ActivityIndicator, ScrollView } from 'react-native';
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
    try {
      const response = await apiFetch(token, '/api/admin/audit/logs');
      // API may return arrays under different properties. Find the first
      // array we recognise and use it; otherwise default to [] so render
      // never crashes with "items.map is not a function".
      const extractArray = (resp: any): any[] => {
        if (!resp) return [];
        if (Array.isArray(resp)) return resp;
        if (Array.isArray(resp.logs)) return resp.logs;
        if (Array.isArray(resp.data)) return resp.data;
        if (Array.isArray(resp.data?.items)) return resp.data.items;
        if (Array.isArray(resp.items)) return resp.items;
        if (Array.isArray(resp.results)) return resp.results;
        if (Array.isArray(resp.rows)) return resp.rows;
        return [];
      };

      setItems(extractArray(response));
    }
    catch (error) {
      console.error('Error loading audit logs:', error);
      setItems([]);
    }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Also trigger load on mount for web direct navigation (ensures API
  // call runs when useFocusEffect may not fire).
  React.useEffect(() => { load(); }, [load]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: COLORS.surface }}>
      <View style={{ padding: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border }}>
        <Text style={{ fontWeight: '700' }}>Audit Logs</Text>
      </View>
      {loading ? <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} /> : (
        <ScrollView contentContainerStyle={{ padding: SPACING.md }}>
          {(() => {
            const renderItems = Array.isArray(items) ? items : (items && typeof items === 'object' ? Object.values(items) : []);
            return renderItems.map(it => (
              <View key={it.id} style={{ marginBottom: SPACING.sm }}>
                <Text style={{ fontWeight: '700' }}>{it.action || it.path}</Text>
                <Text style={{ color: COLORS.muted }}>{it.created_at} • {it.admin_id ?? 'system'}</Text>
              </View>
            ));
          })()}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
