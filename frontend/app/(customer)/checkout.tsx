import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, StyleSheet, ScrollView, Pressable, KeyboardAvoidingView, Platform, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

interface SavedAddress {
  id: string;
  label: string;
  name: string;
  phone: string;
  line1: string;
  line2?: string;
  city: string;
  state: string;
  pincode: string;
  is_default: boolean;
}

const formatAddress = (a: SavedAddress) =>
  `${a.name}, ${a.line1}${a.line2 ? ', ' + a.line2 : ''}, ${a.city}, ${a.state} ${a.pincode}`;

export default function Checkout() {
  const { token } = useAuth();
  const router = useRouter();

  // Saved addresses
  const [saved, setSaved] = useState<SavedAddress[]>([]);
  const [loadingAddr, setLoadingAddr] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [useManual, setUseManual] = useState(false);

  // Manual fallback
  const params = useLocalSearchParams<{ coins_used?: string }>();
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');

  const [coinsBalance, setCoinsBalance] = useState(0);
  const [walletBalance, setWalletBalance] = useState(0);
  const [refundBalance, setRefundBalance] = useState(0);
  const [coinsUsed, setCoinsUsed] = useState(0);
  const [walletUsed, setWalletUsed] = useState(0);
  const [refundUsed, setRefundUsed] = useState(0);
  const [cartTotal, setCartTotal] = useState(0);

  // Payment
  const [card, setCard] = useState('4242 4242 4242 4242');
  const [expiry, setExpiry] = useState('12/28');
  const [cvv, setCvv] = useState('123');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoadingAddr(true);
    try {
      const [list, summary, cart] = await Promise.all([
        apiFetch(token, '/api/addresses'),
        apiFetch(token, '/api/wallets/summary'),
        apiFetch(token, '/api/cart'),
      ]);
      const savedList: SavedAddress[] = list;
      setSaved(savedList);
      if (savedList.length > 0) {
        const preferred = savedList.find(a => a.is_default) || savedList[0];
        setSelectedId(preferred.id);
        setUseManual(false);
      } else {
        setUseManual(true);
      }
      setCoinsBalance(summary.coins_balance || 0);
      setWalletBalance(summary.wallet_balance || 0);
      setRefundBalance(summary.refund_wallet_balance || 0);
      setCartTotal(cart.total || 0);
      const initialCoins = Number(params.coins_used || 0) || 0;
      setCoinsUsed(Math.min(initialCoins, summary.coins_balance || 0, cart.total || 0));
    } catch (e: any) {
      setErr(e.message);
      setUseManual(true);
    } finally { setLoadingAddr(false); }
  }, [token, params.coins_used]);

  useEffect(() => { loadData(); }, [loadData]);

  const selected = useMemo(
    () => saved.find(a => a.id === selectedId) || null,
    [saved, selectedId]
  );

  const clampAmount = (value: number, balance: number, remainingTotal: number) => {
    return Math.min(Math.max(0, value || 0), balance, Math.max(0, remainingTotal));
  };

  const handleCoinsChange = (val: string) => {
    const num = Number(val) || 0;
    setCoinsUsed(clampAmount(num, coinsBalance, cartTotal - walletUsed - refundUsed));
  };

  const handleWalletChange = (val: string) => {
    const num = Number(val) || 0;
    setWalletUsed(clampAmount(num, walletBalance, cartTotal - coinsUsed - refundUsed));
  };

  const handleRefundChange = (val: string) => {
    const num = Number(val) || 0;
    setRefundUsed(clampAmount(num, refundBalance, cartTotal - coinsUsed - walletUsed));
  };

  const finalTotal = Math.max(0, cartTotal - coinsUsed - walletUsed - refundUsed);

  const pay = async () => {
    setErr(null);
    let addrStr = '';
    let phoneStr = '';
    if (useManual || !selected) {
      addrStr = address.trim();
      phoneStr = phone.trim();
      if (!addrStr) { setErr('Enter a delivery address'); return; }
      if (!/^\d{10,15}$/.test(phoneStr)) { setErr('Enter a valid phone (10–15 digits)'); return; }
    } else {
      addrStr = formatAddress(selected);
      phoneStr = selected.phone;
    }
    setBusy(true);
    try {
      const rz = await apiFetch(token, '/api/payments/razorpay/order', {
        method: 'POST', body: JSON.stringify({
          address: addrStr,
          phone: phoneStr,
          coins_used: coinsUsed,
          wallet_used: walletUsed,
          refund_wallet_used: refundUsed,
        }),
      });
      // Do not fabricate payment IDs or signatures. The server indicates whether a real
      // payment gateway is available; if not, surface a clear error so admins can configure it.
      if (!rz || rz.gateway_available === false) {
        throw new Error('Payment gateway not configured on server. Please contact support or configure Razorpay.');
      }
      // If gateway is available, client-side payment integration (Razorpay Checkout)
      // must be implemented to collect `razorpay_payment_id` and `razorpay_signature`.
      throw new Error('Payment gateway available but client-side checkout integration is not implemented.');
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.back}><Ionicons name="chevron-back" size={22} color={COLORS.onSurface} /></Pressable>
        <Text style={styles.title}>Checkout</Text>
      </View>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: SPACING.lg, paddingBottom: 120 }} keyboardShouldPersistTaps="handled">
          <View style={styles.rowBetween}>
            <Text style={styles.section}>Delivery Address</Text>
            <Pressable testID="co-manage-addresses" onPress={() => router.push('/(customer)/addresses' as any)}>
              <Text style={styles.linkText}>Manage</Text>
            </Pressable>
          </View>

          {loadingAddr ? (
            <ActivityIndicator color={COLORS.brand} style={{ marginVertical: SPACING.md }} />
          ) : (
            <>
              {saved.map(a => {
                const active = selectedId === a.id && !useManual;
                return (
                  <Pressable
                    key={a.id}
                    testID={`co-addr-${a.id}`}
                    onPress={() => { setSelectedId(a.id); setUseManual(false); setErr(null); }}
                    style={[styles.addrCard, active && styles.addrCardActive]}
                  >
                    <Ionicons
                      name={active ? 'radio-button-on' : 'radio-button-off'}
                      size={20}
                      color={active ? COLORS.brand : COLORS.muted}
                      style={{ marginTop: 2 }}
                    />
                    <View style={{ flex: 1 }}>
                      <View style={styles.addrHead}>
                        <View style={styles.labelPill}><Text style={styles.labelPillText}>{a.label}</Text></View>
                        {a.is_default && <View style={styles.defaultPill}><Text style={styles.defaultText}>Default</Text></View>}
                      </View>
                      <Text style={styles.addrName}>{a.name}</Text>
                      <Text style={styles.addrBody}>{a.line1}{a.line2 ? `, ${a.line2}` : ''}</Text>
                      <Text style={styles.addrBody}>{a.city}, {a.state} {a.pincode}</Text>
                      <Text style={styles.addrBody}>Phone: {a.phone}</Text>
                    </View>
                  </Pressable>
                );
              })}

              <Pressable
                testID="co-use-manual"
                onPress={() => { setUseManual(true); setSelectedId(null); setErr(null); }}
                style={[styles.addrCard, useManual && styles.addrCardActive, { alignItems: 'center' }]}
              >
                <Ionicons
                  name={useManual ? 'radio-button-on' : 'radio-button-off'}
                  size={20}
                  color={useManual ? COLORS.brand : COLORS.muted}
                />
                <Text style={styles.manualText}>
                  {saved.length > 0 ? 'Deliver to a different address' : 'Enter delivery address'}
                </Text>
              </Pressable>

              {useManual && (
                <View style={{ marginTop: SPACING.sm }}>
                  <TextInput
                    testID="co-address"
                    value={address}
                    onChangeText={setAddress}
                    multiline
                    placeholder="Full address"
                    style={[styles.input, { minHeight: 80 }]}
                    placeholderTextColor={COLORS.muted}
                  />
                  <TextInput
                    testID="co-phone"
                    value={phone}
                    onChangeText={setPhone}
                    keyboardType="phone-pad"
                    placeholder="Phone (10–15 digits)"
                    style={styles.input}
                    placeholderTextColor={COLORS.muted}
                  />
                  {saved.length === 0 && (
                    <Pressable testID="co-add-saved" onPress={() => router.push('/(customer)/addresses' as any)}>
                      <Text style={[styles.linkText, { marginTop: SPACING.xs }]}>+ Save this address to your account</Text>
                    </Pressable>
                  )}
                </View>
              )}
            </>
          )}

          <Text style={styles.section}>Applied Wallet Credits</Text>
          <View style={styles.card}>
            <Text style={styles.label}>Mewada Coins</Text>
            <TextInput
              testID="co-coins"
              value={coinsUsed.toString()}
              onChangeText={handleCoinsChange}
              style={styles.input}
              placeholder={`0 (max ${coinsBalance})`}
              keyboardType="number-pad"
              placeholderTextColor={COLORS.muted}
            />
            <Text style={styles.smallInfo}>Balance: ₹{coinsBalance}</Text>
            <Text style={styles.label}>Wallet Balance</Text>
            <TextInput
              testID="co-wallet"
              value={walletUsed.toString()}
              onChangeText={handleWalletChange}
              style={styles.input}
              placeholder={`0 (max ${walletBalance})`}
              keyboardType="number-pad"
              placeholderTextColor={COLORS.muted}
            />
            <Text style={styles.smallInfo}>Balance: ₹{walletBalance}</Text>
            <Text style={styles.label}>Refund Wallet</Text>
            <TextInput
              testID="co-refund"
              value={refundUsed.toString()}
              onChangeText={handleRefundChange}
              style={styles.input}
              placeholder={`0 (max ${refundBalance})`}
              keyboardType="number-pad"
              placeholderTextColor={COLORS.muted}
            />
            <Text style={styles.smallInfo}>Balance: ₹{refundBalance}</Text>
          </View>

          <Text style={styles.section}>Payment Method</Text>
          <View style={styles.card}>
            <View style={styles.cardHead}><Ionicons name="card" size={22} color={COLORS.brand} /><Text style={styles.cardHeadText}>Razorpay (Test Mode)</Text></View>
            <TextInput testID="co-card" value={card} onChangeText={setCard} style={styles.input} placeholder="Card number" placeholderTextColor={COLORS.muted} />
            <View style={{ flexDirection: 'row', gap: SPACING.md }}>
              <TextInput testID="co-expiry" value={expiry} onChangeText={setExpiry} style={[styles.input, { flex: 1 }]} placeholder="MM/YY" placeholderTextColor={COLORS.muted} />
              <TextInput testID="co-cvv" value={cvv} onChangeText={setCvv} style={[styles.input, { flex: 1 }]} placeholder="CVV" secureTextEntry placeholderTextColor={COLORS.muted} />
            </View>
            <Text style={styles.note}>* Payment processed via configured gateway; client-side checkout integration required.</Text>
          </View>
          <View style={styles.summaryBox}>
            <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Order Total</Text><Text style={styles.summaryValue}>₹{cartTotal}</Text></View>
            <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Coins used</Text><Text style={styles.summaryValue}>-₹{coinsUsed}</Text></View>
            <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Wallet used</Text><Text style={styles.summaryValue}>-₹{walletUsed}</Text></View>
            <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Refund used</Text><Text style={styles.summaryValue}>-₹{refundUsed}</Text></View>
            <View style={[styles.summaryRow, { marginTop: SPACING.sm }]}><Text style={styles.totalLabel}>Remaining to pay</Text><Text style={styles.totalValue}>₹{finalTotal}</Text></View>
          </View>
          {err && <Text style={styles.err} testID="co-error">{err}</Text>}
        </ScrollView>
      </KeyboardAvoidingView>
      <View style={styles.sticky}>
        <Pressable testID="co-pay" style={styles.pay} onPress={pay} disabled={busy || loadingAddr}>
          {busy ? <ActivityIndicator color={COLORS.surface} /> : <Text style={styles.payText}>Pay & Place Order</Text>}
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { flexDirection: 'row', alignItems: 'center', padding: SPACING.lg, gap: SPACING.sm },
  back: { padding: SPACING.xs },
  title: { fontSize: 20, fontWeight: '700', color: COLORS.onSurface },
  section: { fontSize: 13, fontWeight: '700', color: COLORS.onSurfaceSecondary, marginTop: SPACING.md, marginBottom: SPACING.sm, textTransform: 'uppercase', letterSpacing: 0.5 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: SPACING.md },
  linkText: { color: COLORS.brand, fontWeight: '600', fontSize: 13 },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, fontSize: 15, color: COLORS.onSurface, marginBottom: SPACING.sm },
  addrCard: { flexDirection: 'row', gap: SPACING.sm, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, marginBottom: SPACING.sm, backgroundColor: COLORS.surface },
  addrCardActive: { borderColor: COLORS.brand, backgroundColor: '#FFF9F1' },
  addrHead: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.xs },
  labelPill: { backgroundColor: COLORS.brandLight, paddingHorizontal: SPACING.sm, paddingVertical: 2, borderRadius: RADIUS.pill },
  labelPillText: { color: COLORS.brand, fontSize: 11, fontWeight: '700' },
  defaultPill: { backgroundColor: COLORS.success, paddingHorizontal: SPACING.sm, paddingVertical: 2, borderRadius: RADIUS.pill },
  defaultText: { color: COLORS.surface, fontSize: 11, fontWeight: '700' },
  addrName: { color: COLORS.onSurface, fontWeight: '700', fontSize: 14 },
  addrBody: { color: COLORS.onSurfaceSecondary, fontSize: 12, marginTop: 1 },
  manualText: { color: COLORS.onSurface, fontWeight: '600', fontSize: 14 },
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, backgroundColor: COLORS.surfaceSecondary },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.md },
  cardHeadText: { fontWeight: '700', color: COLORS.onSurface },
  note: { fontSize: 11, color: COLORS.muted, marginTop: SPACING.xs, fontStyle: 'italic' },
  smallInfo: { color: COLORS.muted, fontSize: 12, marginBottom: SPACING.sm },
  summaryBox: { marginTop: SPACING.lg, padding: SPACING.lg, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, backgroundColor: COLORS.surfaceSecondary },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: SPACING.xs },
  summaryLabel: { color: COLORS.muted },
  label: { fontSize: 13, fontWeight: '700', color: COLORS.onSurfaceSecondary, marginTop: SPACING.md, marginBottom: SPACING.xs },
  summaryValue: { color: COLORS.onSurface, fontWeight: '600', fontSize: 14 },
  totalLabel: { color: COLORS.onSurface, fontWeight: '700', fontSize: 16 },
  totalValue: { color: COLORS.brand, fontWeight: '800', fontSize: 16 },
  err: { color: COLORS.error, marginTop: SPACING.md },
  sticky: { padding: SPACING.lg, borderTopWidth: 1, borderTopColor: COLORS.border, backgroundColor: COLORS.surface },
  pay: { backgroundColor: COLORS.brand, borderRadius: RADIUS.md, padding: SPACING.lg, alignItems: 'center' },
  payText: { color: COLORS.surface, fontWeight: '700', fontSize: 16 },
});
