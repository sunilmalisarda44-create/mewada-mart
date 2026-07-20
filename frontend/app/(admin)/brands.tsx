import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, ScrollView, Pressable, TextInput, Modal, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function AdminBrands() {
  const { token } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [brands, setBrands] = useState<any[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [formName, setFormName] = useState('');
  const [formLogo, setFormLogo] = useState('');
  const [formDesc, setFormDesc] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try { setBrands(await apiFetch(token, '/api/admin/brands')); }
    catch (e: any) { setErr(e.message); setBrands([]); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const handleCreate = async () => {
    if (!formName.trim()) { setErr('Brand name required'); return; }
    setSubmitting(true);
    try {
      await apiFetch(token, '/api/admin/brands', {
        method: 'POST',
        body: JSON.stringify({
          name: formName.trim(),
          logo_url: formLogo.trim() || null,
          description: formDesc.trim() || null,
        }),
      });
      setFormName('');
      setFormLogo('');
      setFormDesc('');
      setShowModal(false);
      await load();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (brandId: string) => {
    Alert.alert('Delete brand?', 'Delete this brand?', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        try {
          await apiFetch(token, `/api/admin/brands/${brandId}`, { method: 'DELETE' });
          await load();
        } catch (e: any) {
          setErr(e.message);
        }
      } },
    ]);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="admin-brands-screen">
      <View style={styles.header}>
        <Pressable testID="brands-back" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={COLORS.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Brand Management</Text>
        <Pressable testID="brands-add" onPress={() => setShowModal(true)} style={styles.iconBtn}>
          <Ionicons name="add" size={24} color={COLORS.brand} />
        </Pressable>
      </View>

      {err && <Text style={styles.error} testID="brands-error">{err}</Text>}

      {loading ? (
        <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} />
      ) : brands.length === 0 ? (
        <View style={styles.empty}>
          <Ionicons name="storefront-outline" size={48} color={COLORS.muted} />
          <Text style={styles.emptyText}>No brands yet</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} testID="brands-list">
          {brands.map((brand: any, idx: number) => (
            <View key={idx} style={styles.brandCard} testID={`brand-card-${idx}`}>
              <View style={styles.brandHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.brandName}>{brand.name}</Text>
                  {brand.description && <Text style={styles.brandDesc}>{brand.description}</Text>}
                </View>
                <Pressable testID={`brand-delete-${idx}`} onPress={() => handleDelete(brand.id)} style={styles.deleteBtn}>
                  <Ionicons name="trash-outline" size={20} color={COLORS.error} />
                </Pressable>
              </View>
              {brand.logo_url && (
                <Text style={styles.logoUrl} numberOfLines={1}>{brand.logo_url}</Text>
              )}
            </View>
          ))}
        </ScrollView>
      )}

      <Modal visible={showModal} animationType="slide" testID="brands-modal">
        <SafeAreaView style={styles.safe}>
          <View style={styles.header}>
            <Pressable onPress={() => setShowModal(false)} style={styles.iconBtn}>
              <Ionicons name="close" size={24} color={COLORS.onSurface} />
            </Pressable>
            <Text style={styles.headerTitle}>New Brand</Text>
            <Pressable testID="brands-submit" onPress={handleCreate} disabled={submitting} style={styles.iconBtn}>
              {submitting ? <ActivityIndicator size="small" color={COLORS.brand} /> : <Ionicons name="checkmark" size={24} color={COLORS.brand} />}
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.formContent}>
            <Text style={styles.label}>Brand Name *</Text>
            <TextInput style={styles.input} placeholder="Enter brand name" value={formName} onChangeText={setFormName} editable={!submitting} testID="brands-name-input" />
            <Text style={styles.label}>Logo URL</Text>
            <TextInput style={styles.input} placeholder="https://..." value={formLogo} onChangeText={setFormLogo} editable={!submitting} testID="brands-logo-input" />
            <Text style={styles.label}>Description</Text>
            <TextInput style={[styles.input, { minHeight: 100 }]} placeholder="Brand description" value={formDesc} onChangeText={setFormDesc} multiline editable={!submitting} testID="brands-desc-input" />
          </ScrollView>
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
  brandCard: { padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceSecondary },
  brandHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: SPACING.sm },
  brandName: { fontSize: 16, fontWeight: '600', color: COLORS.onSurface },
  brandDesc: { fontSize: 13, color: COLORS.onSurfaceSecondary, marginTop: SPACING.xs },
  logoUrl: { fontSize: 11, color: COLORS.muted, marginTop: SPACING.xs },
  deleteBtn: { padding: SPACING.xs },
  formContent: { padding: SPACING.md, gap: SPACING.md },
  label: { fontWeight: '600', color: COLORS.onSurface, marginTop: SPACING.md },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.sm, paddingHorizontal: SPACING.sm, paddingVertical: SPACING.xs, color: COLORS.onSurface, backgroundColor: COLORS.surface },
});
