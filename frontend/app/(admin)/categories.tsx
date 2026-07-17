import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, TextInput, Alert, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

interface Category { id: string; name: string; icon?: string; image_url?: string; }

export default function AdminCategories() {
  const { token } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('');
  const [imageUrl, setImageUrl] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try { setItems(await apiFetch(token, '/api/categories')); }
    catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const clear = () => { setEditingId(null); setName(''); setIcon(''); setImageUrl(''); };

  const openEdit = (c: Category) => { setEditingId(c.id); setName(c.name); setIcon(c.icon || ''); setImageUrl(c.image_url || ''); };

  const save = async () => {
    if (!name.trim()) { setErr('Name is required'); return; }
    setBusy(true); setErr(null);
    try {
      if (editingId) {
        await apiFetch(token, `/api/admin/categories/${editingId}`, { method: 'PUT', body: JSON.stringify({ name: name.trim(), icon: icon.trim(), image_url: imageUrl.trim() }) });
      } else {
        await apiFetch(token, '/api/admin/categories', { method: 'POST', body: JSON.stringify({ name: name.trim(), icon: icon.trim(), image_url: imageUrl.trim() }) });
      }
      clear();
      await load();
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const remove = (c: Category) => {
    const doDelete = async () => {
      setErr(null);
      try { await apiFetch(token, `/api/admin/categories/${c.id}`, { method: 'DELETE' }); await load(); }
      catch (e: any) { setErr(e.message); }
    };
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`Delete category "${c.name}"? Categories in use by products cannot be deleted.`)) doDelete();
    } else {
      Alert.alert('Delete category?', `Remove "${c.name}"?`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: doDelete },
      ]);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="admin-categories-screen">
      <View style={styles.header}>
        <Pressable testID="ac-back" onPress={() => router.back()} style={styles.iconBtn}><Ionicons name="chevron-back" size={24} color={COLORS.onSurface} /></Pressable>
        <Text style={styles.headerTitle}>Categories</Text>
        <View style={styles.iconBtn} />
      </View>

      <ScrollView contentContainerStyle={{ padding: SPACING.lg, gap: SPACING.md }} keyboardShouldPersistTaps="handled">
        <View style={styles.formBox} testID="ac-form">
          <Text style={styles.formTitle}>{editingId ? 'Edit category' : 'New category'}</Text>
          <TextInput testID="ac-name" placeholder="Name (required)" placeholderTextColor={COLORS.muted}
            value={name} onChangeText={setName} style={styles.input} />
          <TextInput testID="ac-icon" placeholder="Icon slug (optional, e.g. shirt)" placeholderTextColor={COLORS.muted}
            value={icon} onChangeText={setIcon} style={styles.input} autoCapitalize="none" />
          <TextInput testID="ac-image" placeholder="Image URL (optional)" placeholderTextColor={COLORS.muted}
            value={imageUrl} onChangeText={setImageUrl} style={styles.input} autoCapitalize="none" />
          {err && <Text style={styles.err} testID="ac-error">{err}</Text>}
          <View style={{ flexDirection: 'row', gap: SPACING.sm }}>
            {editingId && (
              <Pressable testID="ac-cancel" onPress={clear} style={styles.cancelBtn}>
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
            )}
            <Pressable testID="ac-save" onPress={save} disabled={busy} style={[styles.saveBtn, busy && { opacity: 0.5 }]}>
              {busy ? <ActivityIndicator color={COLORS.surface} /> : <Text style={styles.saveText}>{editingId ? 'Save changes' : 'Add category'}</Text>}
            </Pressable>
          </View>
        </View>

        {loading ? (
          <ActivityIndicator color={COLORS.brand} style={{ marginTop: SPACING.xl }} />
        ) : items.length === 0 ? (
          <View style={styles.empty}><Ionicons name="folder-open-outline" size={40} color={COLORS.muted} /><Text style={styles.emptyText}>No categories yet</Text></View>
        ) : (
          items.map(c => (
            <View key={c.id} style={styles.card} testID={`ac-item-${c.id}`}>
              <View style={styles.catIcon}><Ionicons name={(c.icon as any) || 'pricetag'} size={22} color={COLORS.brand} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.catName}>{c.name}</Text>
                {c.icon ? <Text style={styles.catMeta}>Icon: {c.icon}</Text> : null}
              </View>
              <Pressable testID={`ac-edit-${c.id}`} onPress={() => openEdit(c)} style={styles.actionBtn}>
                <Ionicons name="create-outline" size={18} color={COLORS.brand} />
              </Pressable>
              <Pressable testID={`ac-del-${c.id}`} onPress={() => remove(c)} style={styles.actionBtn}>
                <Ionicons name="trash-outline" size={18} color={COLORS.error} />
              </Pressable>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700', color: COLORS.onSurface },
  formBox: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, backgroundColor: COLORS.surfaceSecondary, gap: SPACING.sm },
  formTitle: { fontWeight: '700', color: COLORS.onSurface, fontSize: 15 },
  input: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.sm, fontSize: 14, color: COLORS.onSurface },
  err: { color: COLORS.error, fontSize: 12 },
  saveBtn: { flex: 1, backgroundColor: COLORS.brand, borderRadius: RADIUS.md, paddingVertical: SPACING.sm, alignItems: 'center' },
  saveText: { color: COLORS.surface, fontWeight: '700' },
  cancelBtn: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, paddingHorizontal: SPACING.md, justifyContent: 'center' },
  cancelText: { color: COLORS.onSurfaceSecondary, fontWeight: '600' },
  empty: { alignItems: 'center', marginTop: SPACING.xxl, gap: SPACING.sm },
  emptyText: { color: COLORS.muted },
  card: { flexDirection: 'row', gap: SPACING.md, alignItems: 'center', borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, backgroundColor: COLORS.surface },
  catIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.brandLight, alignItems: 'center', justifyContent: 'center' },
  catName: { color: COLORS.onSurface, fontWeight: '600' },
  catMeta: { color: COLORS.muted, fontSize: 12, marginTop: 2 },
  actionBtn: { padding: SPACING.sm },
});
