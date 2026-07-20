import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, Alert } from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function Wishlist() {
  const { token } = useAuth();
  const router = useRouter();
  const [wishlist, setWishlist] = useState<any>({ items: [] });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try { setWishlist(await apiFetch(token, '/api/wishlist')); } catch {} finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const remove = async (pid: string) => {
    await apiFetch(token, '/api/wishlist/remove', { method: 'POST', body: JSON.stringify({ product_id: pid }) });
    load();
  };

  const addToCart = async (pid: string) => {
    await apiFetch(token, '/api/cart/add', { method: 'POST', body: JSON.stringify({ product_id: pid, qty: 1 }) });
    await remove(pid);
    Alert.alert('Added to cart', 'Item moved from wishlist to cart.');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <Text style={styles.title}>My Wishlist</Text>
      {loading ? <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} /> :
        wishlist.items.length === 0 ? (
          <View style={styles.empty}>
            <Ionicons name="heart-outline" size={64} color={COLORS.borderStrong} />
            <Text style={styles.emptyTitle}>Your wishlist is empty</Text>
            <Pressable testID="wishlist-shop" style={styles.shopBtn} onPress={() => router.push('/(customer)/home')}>
              <Text style={styles.shopBtnText}>Start Shopping</Text>
            </Pressable>
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ paddingBottom: 40, paddingHorizontal: SPACING.lg }}>
            {wishlist.items.map((it: any) => (
              <View key={it.product_id} style={styles.card} testID={`wishlist-item-${it.product_id}`}>
                <Image source={it.product.image_url} style={styles.img} contentFit="cover" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.title2} numberOfLines={2}>{it.product.title}</Text>
                  <Text style={styles.seller}>{it.product.seller_name}</Text>
                  <Text style={styles.price}>₹{it.product.price}</Text>
                  <View style={styles.actions}>
                    <Pressable
                      testID={`wishlist-add-${it.product_id}`}
                      style={styles.addBtn}
                      onPress={() => addToCart(it.product_id)}
                    >
                      <Ionicons name="cart-outline" size={16} color={COLORS.surface} />
                      <Text style={styles.addBtnText}>Add</Text>
                    </Pressable>
                    <Pressable
                      testID={`wishlist-remove-${it.product_id}`}
                      style={styles.removeBtn}
                      onPress={() => remove(it.product_id)}
                    >
                      <Ionicons name="trash-outline" size={16} color={COLORS.error} />
                    </Pressable>
                  </View>
                </View>
              </View>
            ))}
          </ScrollView>
        )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  title: { fontSize: 24, fontWeight: '700', color: COLORS.onSurface, padding: SPACING.lg },
  title2: { fontWeight: '600', color: COLORS.onSurface, fontSize: 14 },
  empty: { alignItems: 'center', marginTop: 80 },
  emptyTitle: { color: COLORS.onSurfaceSecondary, marginTop: SPACING.md, fontSize: 16, fontWeight: '600' },
  shopBtn: { backgroundColor: COLORS.brand, paddingHorizontal: SPACING.xl, paddingVertical: SPACING.md, borderRadius: RADIUS.md, marginTop: SPACING.lg },
  shopBtnText: { color: COLORS.surface, fontWeight: '700' },
  card: { flexDirection: 'row', gap: SPACING.md, padding: SPACING.md, backgroundColor: COLORS.surfaceSecondary, borderRadius: RADIUS.md, marginBottom: SPACING.md, alignItems: 'center' },
  img: { width: 80, height: 80, borderRadius: RADIUS.sm, backgroundColor: COLORS.surfaceTertiary },
  seller: { color: COLORS.muted, fontSize: 12, marginTop: 2 },
  price: { color: COLORS.brand, fontWeight: '700', marginTop: SPACING.xs, fontSize: 14 },
  actions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.sm },
  addBtn: { flex: 1, flexDirection: 'row', gap: SPACING.xs, backgroundColor: COLORS.brand, padding: SPACING.sm, borderRadius: RADIUS.sm, alignItems: 'center', justifyContent: 'center' },
  addBtnText: { color: COLORS.surface, fontWeight: '600', fontSize: 12 },
  removeBtn: { padding: SPACING.sm, borderRadius: RADIUS.sm, backgroundColor: COLORS.brandTertiary, alignItems: 'center', justifyContent: 'center' },
});
