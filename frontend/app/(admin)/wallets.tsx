import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

type Wallet = { id: string; name: string; email: string; role: string; coins_balance: number; wallet_balance: number; refund_wallet_balance: number; available_balance: number; pending_balance: number };

export default function AdminWallets() {
  const { token } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<Wallet[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [selectedUser, setSelectedUser] = useState<string>('');
  const [amount, setAmount] = useState('0');
  const [reason, setReason] = useState('');
  const [currency, setCurrency] = useState<'coins' | 'wallet' | 'refund'>('coins');

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try { setItems(await apiFetch(token, '/api/admin/wallets')); }
    catch (e:any) { setErr(e.message); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const adjust = async () => {
    if (!selectedUser || Number(amount) === 0) { setErr('Select user and amount'); return; }
    if (!reason.trim()) { setErr('Reason is required'); return; }
    setBusy(true); setErr(null);
    try {
      await apiFetch(token, '/api/admin/wallets/adjust', { method: 'POST', body: JSON.stringify({ user_id: selectedUser, amount: Number(amount), reason, currency }) });
      setAmount('0'); setReason(''); await load();
    } catch (e:any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn}><Ionicons name="chevron-back" size={24} color={COLORS.onSurface} /></Pressable>
        <Text style={styles.headerTitle}>Wallets</Text>
        <View style={styles.iconBtn} />
      </View>
      <ScrollView contentContainerStyle={{ padding: SPACING.lg, gap: SPACING.md }} keyboardShouldPersistTaps="handled">
        <View style={styles.formBox}>
          <Text style={styles.formTitle}>Adjust Wallet</Text>
          <TextInput style={styles.input} value={selectedUser} onChangeText={setSelectedUser} placeholder="User ID" placeholderTextColor={COLORS.muted} autoCapitalize="none" testID="wallet-user" />
          <View style={styles.currencyRow}>
            {['coins', 'wallet', 'refund'].map(c => (
              <Pressable key={c} onPress={() => setCurrency(c as any)} style={[styles.currencyButton, currency === c && styles.currencyButtonActive]} testID={`wallet-currency-${c}`}>
                <Text style={[styles.currencyText, currency === c && styles.currencyTextActive]}>{c}</Text>
              </Pressable>
            ))}
          </View>
          <TextInput style={styles.input} value={amount} onChangeText={setAmount} placeholder="Amount (+/-)" placeholderTextColor={COLORS.muted} keyboardType="numeric" testID="wallet-amount" />
          <TextInput style={styles.input} value={reason} onChangeText={setReason} placeholder="Reason" placeholderTextColor={COLORS.muted} testID="wallet-reason" />
          {err ? <Text style={styles.err}>{err}</Text> : null}
          <Pressable onPress={adjust} disabled={busy} style={[styles.saveButton, busy && { opacity: 0.5 }]}>
            {busy ? <ActivityIndicator color={COLORS.surface} /> : <Text style={styles.saveText}>Apply Adjustment</Text>}
          </Pressable>
        </View>
        {loading ? <ActivityIndicator color={COLORS.brand} style={{ marginTop: 32 }} /> : (
          items.length === 0 ? (
            <View style={styles.empty}><Ionicons name="wallet-outline" size={48} color={COLORS.muted} /><Text style={styles.emptyText}>No wallet records</Text></View>
          ) : items.map(item => (
            <View key={item.id} style={styles.card}>
              <Text style={styles.titleText}>{item.name}</Text>
              <Text style={styles.subtitle}>{item.email}</Text>
              <Text style={styles.meta}>{item.role}</Text>
              <Text style={styles.balance}>Coins: ₹{item.coins_balance}</Text>
              <Text style={styles.balance}>Wallet: ₹{item.wallet_balance}</Text>
              <Text style={styles.balance}>Refund: ₹{item.refund_wallet_balance}</Text>
              <Text style={styles.balance}>Available: ₹{item.available_balance}</Text>
              <Text style={styles.balance}>Pending: ₹{item.pending_balance}</Text>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { flexDirection: 'row', alignItems: 'center', padding: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontWeight: '700', color: COLORS.onSurface },
  formBox: { backgroundColor: COLORS.surfaceSecondary, borderRadius: RADIUS.md, padding: SPACING.md, gap: SPACING.sm },
  formTitle: { fontSize: 15, fontWeight: '700', color: COLORS.onSurface },
  input: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.sm, color: COLORS.onSurface, fontSize: 14 },
  err: { color: COLORS.error },
  saveButton: { backgroundColor: COLORS.brand, borderRadius: RADIUS.md, padding: SPACING.sm, alignItems: 'center' },
  saveText: { color: COLORS.surface, fontWeight: '700' },
  empty: { alignItems: 'center', marginTop: SPACING.xl, gap: SPACING.sm },
  emptyText: { color: COLORS.muted },
  currencyRow: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.sm },
  currencyButton: { flex: 1, padding: SPACING.sm, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, alignItems: 'center' },
  currencyButtonActive: { borderColor: COLORS.brand, backgroundColor: COLORS.brandTertiary },
  currencyText: { color: COLORS.onSurface, fontSize: 13 },
  currencyTextActive: { color: COLORS.brand, fontWeight: '700' },
  card: { backgroundColor: COLORS.surfaceSecondary, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, gap: SPACING.xs },
  titleText: { color: COLORS.onSurface, fontWeight: '700' },
  subtitle: { color: COLORS.muted, fontSize: 13 },
  meta: { color: COLORS.onSurfaceSecondary, fontSize: 12 },
  balance: { marginTop: SPACING.sm, color: COLORS.brand, fontWeight: '700' },
});
