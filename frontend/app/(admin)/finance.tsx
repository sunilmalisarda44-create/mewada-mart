import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, ScrollView, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function AdminFinance() {
  const { token } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData(await apiFetch(token, '/api/admin/finance/summary')); }
    catch (e: any) { setData({ error: e.message }); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn}><Ionicons name="chevron-back" size={24} color={COLORS.onSurface} /></Pressable>
        <Text style={styles.headerTitle}>Finance Center</Text>
        <View style={styles.iconBtn} />
      </View>
      {loading ? <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} /> : (
        <ScrollView contentContainerStyle={{ padding: SPACING.md, gap: SPACING.md }}>
          {data?.error ? <Text style={{ color: COLORS.error }}>{data.error}</Text> : (
            <View style={styles.card}>
              <Text style={styles.kv}>Total Revenue: <Text style={styles.val}>₹{data.total_revenue}</Text></Text>
              <Text style={styles.kv}>Pending Payouts: <Text style={styles.val}>{data.payouts_pending}</Text></Text>
              <Text style={styles.kv}>Pending Refunds: <Text style={styles.val}>{data.refunds_pending}</Text></Text>
              <Text style={styles.kv}>Coins in Wallets: <Text style={styles.val}>₹{data.coins_total}</Text></Text>
            </View>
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
  card: { padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceSecondary },
  kv: { color: COLORS.onSurfaceSecondary, marginBottom: SPACING.sm },
  val: { color: COLORS.onSurface, fontWeight: '700' },
});
