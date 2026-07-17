import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function AdminBI() {
  const { token } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await apiFetch(token, '/api/admin/bi')); }
    catch (e: any) { setData({ error: e.message }); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Business Intelligence</Text>
      </View>
      {loading ? <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} /> : (
        <ScrollView contentContainerStyle={{ padding: SPACING.md }}>
          {data?.error ? <Text style={{ color: COLORS.error }}>{data.error}</Text> : (
            <View>
              <Text style={styles.title}>Top Categories</Text>
              {data.top_categories?.map((c:any) => <Text key={c.category_id}>{c.category_id}: ₹{c.revenue.toFixed(2)}</Text>)}
              <Text style={[styles.title, { marginTop: SPACING.md }]}>Returns</Text>
              <Text>Total returns: {data.total_returns}</Text>
              <Text>Total refunded: ₹{data.total_refund_amount}</Text>
            </View>
          )}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { padding: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  headerTitle: { fontSize: 18, fontWeight: '700', color: COLORS.onSurface },
  title: { fontWeight: '700', marginBottom: SPACING.sm },
});
