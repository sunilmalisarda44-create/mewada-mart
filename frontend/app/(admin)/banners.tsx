import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

type Banner = { id: string; title: string; subtitle?: string; image_url: string; target_url?: string; active: boolean; priority: number };

export default function AdminBanners() {
  const { token } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<Banner[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<Banner | null>(null);

  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [priority, setPriority] = useState('0');
  const [active, setActive] = useState(true);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    try { setItems(await apiFetch(token, '/api/admin/banners')); }
    catch (e:any) { setErr(e.message); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const reset = () => { setEditing(null); setTitle(''); setSubtitle(''); setImageUrl(''); setTargetUrl(''); setPriority('0'); setActive(true); setErr(null); };

  const save = async () => {
    if (!title.trim() || !imageUrl.trim()) { setErr('Title and image are required'); return; }
    setBusy(true); setErr(null);
    try {
      const payload = { title: title.trim(), subtitle: subtitle.trim() || null, image_url: imageUrl.trim(), target_url: targetUrl.trim() || null, active, priority: Number(priority) };
      if (editing) {
        await apiFetch(token, `/api/admin/banners/${editing.id}`, { method: 'PUT', body: JSON.stringify(payload) });
      } else {
        await apiFetch(token, '/api/admin/banners', { method: 'POST', body: JSON.stringify(payload) });
      }
      reset(); await load();
    } catch (e:any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const remove = async (item: Banner) => {
    setErr(null);
    try { await apiFetch(token, `/api/admin/banners/${item.id}`, { method: 'DELETE' }); await load(); }
    catch (e:any) { setErr(e.message); }
  };

  const editItem = (item: Banner) => {
    setEditing(item); setTitle(item.title); setSubtitle(item.subtitle || ''); setImageUrl(item.image_url); setTargetUrl(item.target_url || ''); setPriority(String(item.priority)); setActive(item.active); setErr(null);
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn}><Ionicons name="chevron-back" size={24} color={COLORS.onSurface} /></Pressable>
        <Text style={styles.headerTitle}>Banners</Text>
        <View style={styles.iconBtn} />
      </View>
      <ScrollView contentContainerStyle={{ padding: SPACING.lg, gap: SPACING.md }} keyboardShouldPersistTaps="handled">
        <View style={styles.formBox}>
          <Text style={styles.formTitle}>{editing ? 'Edit banner' : 'New banner'}</Text>
          <TextInput style={styles.input} value={title} onChangeText={setTitle} placeholder="Title" placeholderTextColor={COLORS.muted} testID="banner-title" />
          <TextInput style={styles.input} value={subtitle} onChangeText={setSubtitle} placeholder="Subtitle" placeholderTextColor={COLORS.muted} testID="banner-subtitle" />
          <TextInput style={styles.input} value={imageUrl} onChangeText={setImageUrl} placeholder="Image URL" placeholderTextColor={COLORS.muted} autoCapitalize="none" testID="banner-image" />
          <TextInput style={styles.input} value={targetUrl} onChangeText={setTargetUrl} placeholder="Target URL" placeholderTextColor={COLORS.muted} autoCapitalize="none" testID="banner-target" />
          <TextInput style={styles.input} value={priority} onChangeText={setPriority} placeholder="Priority" placeholderTextColor={COLORS.muted} keyboardType="numeric" testID="banner-priority" />
          <View style={styles.row}><Text style={styles.checkboxLabel}>Active</Text><Pressable onPress={() => setActive(!active)} style={[styles.checkbox, active && styles.checkboxActive]}><Text style={styles.checkboxText}>{active ? 'Yes' : 'No'}</Text></Pressable></View>
          {err ? <Text style={styles.err}>{err}</Text> : null}
          <View style={styles.actions}>
            <Pressable onPress={reset} style={[styles.button, styles.cancelButton]}><Text style={styles.cancelText}>Reset</Text></Pressable>
            <Pressable onPress={save} disabled={busy} style={[styles.button, styles.saveButton, busy && { opacity: 0.5 }]}>
              {busy ? <ActivityIndicator color={COLORS.surface} /> : <Text style={styles.saveText}>{editing ? 'Save banner' : 'Add banner'}</Text>}
            </Pressable>
          </View>
        </View>
        {loading ? <ActivityIndicator color={COLORS.brand} style={{ marginTop: 32 }} /> : (
          items.length === 0 ? (
            <View style={styles.empty}><Ionicons name="images-outline" size={48} color={COLORS.muted} /><Text style={styles.emptyText}>No banners yet</Text></View>
          ) : items.map(item => (
            <View key={item.id} style={styles.card}>
              <View style={styles.rowBetween}><Text style={styles.titleText}>{item.title}</Text><Text style={styles.small}>{item.active ? 'Active' : 'Inactive'}</Text></View>
              {item.subtitle ? <Text style={styles.subtitle}>{item.subtitle}</Text> : null}
              <Text style={styles.meta}>Priority: {item.priority}</Text>
              <Text style={styles.meta}>{item.target_url || 'No link'}</Text>
              <View style={styles.cardActions}>
                <Pressable onPress={() => editItem(item)} style={styles.actionButton}><Text style={styles.actionText}>Edit</Text></Pressable>
                <Pressable onPress={() => remove(item)} style={styles.deleteButton}><Text style={styles.deleteText}>Delete</Text></Pressable>
              </View>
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
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  checkboxLabel: { color: COLORS.onSurface, fontWeight: '600' },
  checkbox: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.sm },
  checkboxActive: { backgroundColor: COLORS.brand },
  checkboxText: { color: COLORS.onSurface },
  err: { color: COLORS.error },
  actions: { flexDirection: 'row', gap: SPACING.sm, justifyContent: 'flex-end' },
  button: { borderRadius: RADIUS.md, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, alignItems: 'center' },
  cancelButton: { borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  saveButton: { backgroundColor: COLORS.brand },
  cancelText: { color: COLORS.onSurfaceSecondary, fontWeight: '700' },
  saveText: { color: COLORS.surface, fontWeight: '700' },
  empty: { alignItems: 'center', marginTop: SPACING.xl, gap: SPACING.sm },
  emptyText: { color: COLORS.muted },
  card: { backgroundColor: COLORS.surfaceSecondary, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, gap: SPACING.xs },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  titleText: { color: COLORS.onSurface, fontWeight: '700' },
  subtitle: { color: COLORS.muted, fontSize: 13 },
  meta: { color: COLORS.onSurfaceSecondary, fontSize: 12 },
  small: { color: COLORS.muted, fontSize: 12 },
  cardActions: { flexDirection: 'row', gap: SPACING.sm, marginTop: SPACING.sm },
  actionButton: { padding: SPACING.sm, borderRadius: RADIUS.md, backgroundColor: COLORS.brand },
  actionText: { color: COLORS.surface, fontWeight: '700' },
  deleteButton: { padding: SPACING.sm, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.error },
  deleteText: { color: COLORS.error, fontWeight: '700' },
});
