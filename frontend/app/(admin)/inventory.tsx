import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, ScrollView, Pressable, TextInput, Modal } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function AdminInventory() {
  const { token } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [inventory, setInventory] = useState<any[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<any>(null);
  const [showModal, setShowModal] = useState(false);
  const [newQty, setNewQty] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try { setInventory(await apiFetch(token, '/api/admin/inventory')); }
    catch (e: any) { setErr(e.message); setInventory([]); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const handleUpdateStock = async () => {
    if (!newQty.trim() || isNaN(parseInt(newQty))) { setErr('Valid quantity required'); return; }
    setSubmitting(true);
    try {
      await apiFetch(token, `/api/admin/inventory/${selectedProduct.product_id}`, {
        method: 'POST',
        body: JSON.stringify({
          quantity: parseInt(newQty),
          warehouse: 'default',
        }),
      });
      setSelectedProduct(null);
      setNewQty('');
      setShowModal(false);
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const getStatusColor = (status: string) => {
    if (status === 'In Stock') return COLORS.success;
    if (status === 'Low Stock') return COLORS.warning;
    return COLORS.error;
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="admin-inventory-screen">
      <View style={styles.header}>
        <Pressable testID="inventory-back" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={COLORS.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Inventory Management</Text>
        <View style={styles.iconBtn} />
      </View>

      {err && <Text style={styles.error} testID="inventory-error">{err}</Text>}

      {loading ? (
        <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} />
      ) : inventory.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="cube-outline" size={48} color={COLORS.muted} />
          <Text style={styles.emptyText}>No inventory available</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} testID="inventory-list">
          {inventory.map((item: any, idx: number) => (
            <Pressable key={idx} testID={`inventory-item-${idx}`} onPress={() => {
              setSelectedProduct(item);
              setNewQty(item.stock.toString());
              setShowModal(true);
            }} style={styles.itemCard}>
              <View style={styles.itemHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.productName} numberOfLines={2}>{item.product_title}</Text>
                  <Text style={styles.productPrice}>₹{item.price}</Text>
                </View>
                <View style={[styles.statusBadge, { backgroundColor: getStatusColor(item.status) }]}>
                  <Text style={styles.statusText}>{item.stock}</Text>
                </View>
              </View>
              <View style={styles.statusRow}>
                <Ionicons name={item.status === 'In Stock' ? 'checkmark-circle' : item.status === 'Low Stock' ? 'alert-circle' : 'close-circle'} size={18} color={getStatusColor(item.status)} />
                <Text style={[styles.statusLabel, { color: getStatusColor(item.status) }]}>{item.status}</Text>
              </View>
            </Pressable>
          ))}
        </ScrollView>
      )}

      <Modal visible={showModal} animationType="slide" testID="inventory-modal">
        <SafeAreaView style={styles.safe}>
          <View style={styles.header}>
            <Pressable onPress={() => setShowModal(false)} style={styles.iconBtn}>
              <Ionicons name="close" size={24} color={COLORS.onSurface} />
            </Pressable>
            <Text style={styles.headerTitle}>Update Stock</Text>
            <Pressable testID="inventory-submit" onPress={handleUpdateStock} disabled={submitting} style={styles.iconBtn}>
              {submitting ? <ActivityIndicator size="small" color={COLORS.brand} /> : <Ionicons name="checkmark" size={24} color={COLORS.brand} />}
            </Pressable>
          </View>
          {selectedProduct && (
            <ScrollView contentContainerStyle={styles.modalContent}>
              <Text style={styles.productLabel}>{selectedProduct.product_title}</Text>
              <Text style={styles.priceLabel}>₹{selectedProduct.price}</Text>
              
              <Text style={styles.label}>Current Stock: {selectedProduct.stock}</Text>
              <Text style={[styles.label, { marginTop: SPACING.md, fontWeight: '700' }]}>New Quantity *</Text>
              <TextInput
                style={styles.input}
                placeholder="0"
                value={newQty}
                onChangeText={setNewQty}
                keyboardType="number-pad"
                editable={!submitting}
                testID="inventory-qty-input"
              />
            </ScrollView>
          )}
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700', color: COLORS.onSurface },
  error: { color: COLORS.error, backgroundColor: COLORS.errorContainer, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, marginTop: SPACING.xs },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACING.md },
  emptyText: { color: COLORS.muted, fontSize: 16 },
  content: { padding: SPACING.md, gap: SPACING.md },
  itemCard: { padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceSecondary },
  itemHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: SPACING.sm },
  productName: { fontSize: 15, fontWeight: '600', color: COLORS.onSurface, marginBottom: SPACING.xs },
  productPrice: { fontSize: 13, color: COLORS.onSurfaceSecondary },
  statusBadge: { paddingHorizontal: SPACING.sm, paddingVertical: SPACING.xs, borderRadius: RADIUS.sm },
  statusText: { fontWeight: '700', color: COLORS.surface, fontSize: 14 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs },
  statusLabel: { fontWeight: '500' },
  modalContent: { padding: SPACING.md, gap: SPACING.md },
  productLabel: { fontSize: 18, fontWeight: '700', color: COLORS.onSurface },
  priceLabel: { fontSize: 16, color: COLORS.brand, fontWeight: '600', marginBottom: SPACING.md },
  label: { fontSize: 14, color: COLORS.onSurface, marginTop: SPACING.md },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.sm, paddingHorizontal: SPACING.sm, paddingVertical: SPACING.xs, color: COLORS.onSurface, backgroundColor: COLORS.surface, marginTop: SPACING.xs, fontSize: 16 },
});
