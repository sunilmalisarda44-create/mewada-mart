import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, TextInput } from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function Cart() {
  const { token } = useAuth();
  const router = useRouter();
  const [cart, setCart] = useState<any>({ items: [], total: 0 });
  const [coins, setCoins] = useState<any>({ balance: 0 });
  const [loading, setLoading] = useState(true);
  const [useCoins, setUseCoins] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try { 
      const [c, coins] = await Promise.all([
        apiFetch(token, '/api/cart'),
        apiFetch(token, '/api/coins/balance'),
      ]);
      setCart(c);
      setCoins(coins);
    } catch {} finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const remove = async (pid: string) => {
    await apiFetch(token, '/api/cart/remove', { method: 'POST', body: JSON.stringify({ product_id: pid, qty: 1 }) });
    load();
  };

  const getDiscount = () => useCoins;
  const getFinalTotal = () => Math.max(0, cart.total - getDiscount());

  const handleCoinsChange = (val: string) => {
    const num = parseInt(val) || 0;
    setUseCoins(Math.min(num, Math.min(coins.balance || 0, cart.total)));
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <Text style={styles.title}>My Cart</Text>
      {loading ? <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} /> :
        cart.items.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="cart-outline" size={64} color={COLORS.borderStrong} />
            <Text style={styles.emptyTitle}>Your cart is empty</Text>
            <Pressable testID="cart-shop" style={styles.shopBtn} onPress={() => router.push('/(customer)/home')}>
              <Text style={styles.shopBtnText}>Start Shopping</Text>
            </Pressable>
          </View>
        ) : (
          <>
            <ScrollView contentContainerStyle={{ paddingBottom: 240, paddingHorizontal: SPACING.lg }}>
              {cart.items.map((it: any) => (
                <View key={it.product_id} style={styles.row} testID={`cart-item-${it.product_id}`}>
                  <Image source={it.product.image_url} style={styles.img} contentFit="cover" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle} numberOfLines={2}>{it.product.title}</Text>
                    <Text style={styles.rowSub}>Qty: {it.qty}</Text>
                    <Text style={styles.rowPrice}>₹{it.line_total}</Text>
                  </View>
                  <Pressable testID={`cart-remove-${it.product_id}`} onPress={() => remove(it.product_id)} style={styles.trash}>
                    <Ionicons name="trash-outline" size={20} color={COLORS.error} />
                  </Pressable>
                </View>
              ))}
              
              {/* Mewada Coins Section */}
              {coins.balance > 0 && (
                <View style={styles.coinsSection}>
                  <View style={styles.coinsHeader}>
                    <Ionicons name="gift" size={20} color={COLORS.brand} />
                    <Text style={styles.coinsLabel}>Use Mewada Coins</Text>
                    <Text style={styles.coinsBalance}>Balance: {coins.balance}</Text>
                  </View>
                  <View style={styles.coinsInputRow}>
                    <TextInput
                      style={styles.coinsInput}
                      placeholder="0"
                      value={useCoins.toString()}
                      onChangeText={handleCoinsChange}
                      keyboardType="number-pad"
                      placeholderTextColor={COLORS.muted}
                      testID="coins-input"
                    />
                    <Text style={styles.coinsValue}>= ₹{getDiscount()}</Text>
                  </View>
                  <Text style={styles.coinsInfo}>1 Coin = ₹1 Discount</Text>
                </View>
              )}

              <View style={styles.summary}>
                <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Subtotal</Text><Text style={styles.summaryValue}>₹{cart.total}</Text></View>
                {useCoins > 0 && <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Coins Discount</Text><Text style={[styles.summaryValue, { color: COLORS.success }]}>-₹{getDiscount()}</Text></View>}
                <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Shipping</Text><Text style={styles.summaryValue}>Free</Text></View>
                <View style={[styles.summaryRow, { marginTop: SPACING.sm }]}><Text style={styles.totalLabel}>Total</Text><Text style={styles.totalValue}>₹{getFinalTotal()}</Text></View>
              </View>
            </ScrollView>
            <View style={styles.sticky}>
              <Pressable testID="checkout-btn" style={styles.checkout} onPress={() => router.push(`/(customer)/checkout?coins_used=${useCoins}`)}>
                <Text style={styles.checkoutText}>Proceed to Checkout • ₹{getFinalTotal()}</Text>
              </Pressable>
            </View>
          </>
        )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  title: { fontSize: 24, fontWeight: '700', color: COLORS.onSurface, padding: SPACING.lg },
  empty: { alignItems: 'center', marginTop: 80 },
  emptyTitle: { color: COLORS.onSurfaceSecondary, marginTop: SPACING.md, fontSize: 16, fontWeight: '600' },
  shopBtn: { backgroundColor: COLORS.brand, paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md, borderRadius: RADIUS.md, marginTop: SPACING.lg },
  shopBtnText: { color: COLORS.surface, fontWeight: '700' },
  row: { flexDirection: 'row', gap: SPACING.md, padding: SPACING.md, backgroundColor: COLORS.surfaceSecondary, borderRadius: RADIUS.md, marginBottom: SPACING.sm, alignItems: 'center' },
  img: { width: 70, height: 70, borderRadius: RADIUS.sm, backgroundColor: COLORS.surfaceTertiary },
  rowTitle: { fontWeight: '600', color: COLORS.onSurface },
  rowSub: { color: COLORS.muted, fontSize: 12, marginTop: 2 },
  rowPrice: { color: COLORS.brand, fontWeight: '700', marginTop: SPACING.xs },
  trash: { padding: SPACING.sm },
  coinsSection: { marginTop: SPACING.lg, padding: SPACING.lg, backgroundColor: COLORS.brandTertiary, borderRadius: RADIUS.md },
  coinsHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.md, marginBottom: SPACING.md },
  coinsLabel: { flex: 1, fontWeight: '600', color: COLORS.brand, fontSize: 14 },
  coinsBalance: { fontSize: 12, color: COLORS.brand, fontWeight: '600' },
  coinsInputRow: { flexDirection: 'row', gap: SPACING.md, alignItems: 'center', marginBottom: SPACING.md },
  coinsInput: { flex: 1, borderWidth: 1, borderColor: COLORS.brand, borderRadius: RADIUS.sm, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, fontSize: 14, color: COLORS.onSurface },
  coinsValue: { fontWeight: '700', color: COLORS.brand },
  coinsInfo: { fontSize: 12, color: COLORS.brand, fontStyle: 'italic' },
  summary: { marginTop: SPACING.lg, padding: SPACING.lg, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md },
  summaryRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: SPACING.xs },
  summaryLabel: { color: COLORS.muted },
  summaryValue: { color: COLORS.onSurface, fontWeight: '600' },
  totalLabel: { color: COLORS.onSurface, fontWeight: '700', fontSize: 16 },
  totalValue: { color: COLORS.brand, fontWeight: '800', fontSize: 18 },
  sticky: { position: 'absolute', bottom: 0, left: 0, right: 0, padding: SPACING.lg, backgroundColor: COLORS.surface, borderTopWidth: 1, borderTopColor: COLORS.border },
  checkout: { backgroundColor: COLORS.brand, borderRadius: RADIUS.md, padding: SPACING.lg, alignItems: 'center' },
  checkoutText: { color: COLORS.surface, fontWeight: '700', fontSize: 15 },
});
