import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, Pressable, StyleSheet, TextInput, ScrollView, ActivityIndicator, Alert, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

interface Address {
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

type FormState = Omit<Address, 'id'>;
const EMPTY: FormState = { label: 'Home', name: '', phone: '', line1: '', line2: '', city: '', state: '', pincode: '', is_default: false };

export default function Addresses() {
  const { token } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<Address[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { setItems(await apiFetch(token, '/api/addresses')); } catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const openCreate = () => { setEditingId(null); setForm(EMPTY); setShowForm(true); setErr(null); };
  const openEdit = (a: Address) => {
    setEditingId(a.id);
    setForm({ label: a.label, name: a.name, phone: a.phone, line1: a.line1, line2: a.line2 || '', city: a.city, state: a.state, pincode: a.pincode, is_default: a.is_default });
    setShowForm(true); setErr(null);
  };

  const save = async () => {
    setErr(null);
    if (!form.name.trim() || !form.phone.trim() || !form.line1.trim() || !form.city.trim() || !form.state.trim() || !form.pincode.trim()) {
      setErr('Please fill all required fields'); return;
    }
    if (!/^\d{10,15}$/.test(form.phone.trim())) { setErr('Enter a valid phone (10–15 digits)'); return; }
    if (!/^\d{5,10}$/.test(form.pincode.trim())) { setErr('Enter a valid pincode'); return; }
    setBusy(true);
    try {
      if (editingId) {
        await apiFetch(token, `/api/addresses/${editingId}`, { method: 'PUT', body: JSON.stringify(form) });
      } else {
        await apiFetch(token, '/api/addresses', { method: 'POST', body: JSON.stringify(form) });
      }
      setShowForm(false); setEditingId(null); setForm(EMPTY);
      await load();
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  const remove = (a: Address) => {
    const doDelete = async () => {
      try { await apiFetch(token, `/api/addresses/${a.id}`, { method: 'DELETE' }); await load(); }
      catch (e: any) { setErr(e.message); }
    };
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined' && window.confirm(`Delete "${a.label}" address?`)) doDelete();
    } else {
      Alert.alert('Delete address?', `Remove "${a.label}"?`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: doDelete },
      ]);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable testID="addr-back" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={COLORS.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>My Addresses</Text>
        <Pressable testID="addr-add" onPress={openCreate} style={styles.iconBtn}>
          <Ionicons name="add" size={26} color={COLORS.brand} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={{ padding: SPACING.lg, gap: SPACING.md }} keyboardShouldPersistTaps="handled">
        {loading ? (
          <ActivityIndicator color={COLORS.brand} style={{ marginTop: SPACING.xl }} />
        ) : items.length === 0 && !showForm ? (
          <View style={styles.empty} testID="addr-empty">
            <Ionicons name="location-outline" size={40} color={COLORS.muted} />
            <Text style={styles.emptyText}>No addresses yet</Text>
            <Pressable testID="addr-add-first" style={styles.btn} onPress={openCreate}>
              <Text style={styles.btnText}>Add address</Text>
            </Pressable>
          </View>
        ) : (
          items.map(a => (
            <View key={a.id} style={styles.card} testID={`addr-item-${a.id}`}>
              <View style={styles.cardHead}>
                <View style={styles.labelPill}><Text style={styles.labelPillText}>{a.label}</Text></View>
                {a.is_default && <View style={styles.defaultPill}><Text style={styles.defaultText}>Default</Text></View>}
              </View>
              <Text style={styles.name}>{a.name}</Text>
              <Text style={styles.body}>{a.line1}{a.line2 ? `, ${a.line2}` : ''}</Text>
              <Text style={styles.body}>{a.city}, {a.state} {a.pincode}</Text>
              <Text style={styles.body}>Phone: {a.phone}</Text>
              <View style={styles.actions}>
                <Pressable testID={`addr-edit-${a.id}`} style={styles.actionBtn} onPress={() => openEdit(a)}>
                  <Ionicons name="create-outline" size={16} color={COLORS.brand} />
                  <Text style={styles.actionText}>Edit</Text>
                </Pressable>
                <Pressable testID={`addr-delete-${a.id}`} style={styles.actionBtn} onPress={() => remove(a)}>
                  <Ionicons name="trash-outline" size={16} color={COLORS.error} />
                  <Text style={[styles.actionText, { color: COLORS.error }]}>Delete</Text>
                </Pressable>
              </View>
            </View>
          ))
        )}

        {showForm && (
          <View style={styles.formBox} testID="addr-form">
            <Text style={styles.formTitle}>{editingId ? 'Edit address' : 'New address'}</Text>
            <View style={styles.labelRow}>
              {['Home', 'Office', 'Other'].map(l => (
                <Pressable key={l} testID={`addr-label-${l.toLowerCase()}`} onPress={() => setForm(f => ({ ...f, label: l }))}
                  style={[styles.labelChoice, form.label === l && styles.labelChoiceActive]}>
                  <Text style={[styles.labelChoiceText, form.label === l && { color: COLORS.surface }]}>{l}</Text>
                </Pressable>
              ))}
            </View>
                      <Input testID="addr-name" ph="Full name" v={form.name} on={(t: string) => setForm(f => ({ ...f, name: t }))} />
            <Input testID="addr-phone" ph="Phone (10 digits)" v={form.phone} on={(t: string) => setForm(f => ({ ...f, phone: t }))} kb="phone-pad" />
            <Input testID="addr-line1" ph="Address line 1" v={form.line1} on={(t: string) => setForm(f => ({ ...f, line1: t }))} />
            <Input testID="addr-line2" ph="Address line 2 (optional)" v={form.line2 || ''} on={(t: string) => setForm(f => ({ ...f, line2: t }))} />
            <View style={styles.row2}>
              <Input testID="addr-city" ph="City" v={form.city} on={(t: string) => setForm(f => ({ ...f, city: t }))} style={{ flex: 1 }} />
              <Input testID="addr-state" ph="State" v={form.state} on={(t: string) => setForm(f => ({ ...f, state: t }))} style={{ flex: 1 }} />
            </View>
            <Input testID="addr-pincode" ph="Pincode" v={form.pincode} on={(t: string) => setForm(f => ({ ...f, pincode: t }))} kb="number-pad" />
            <Pressable testID="addr-default-toggle" onPress={() => setForm(f => ({ ...f, is_default: !f.is_default }))} style={styles.toggle}>
              <Ionicons name={form.is_default ? 'checkbox' : 'square-outline'} size={22} color={form.is_default ? COLORS.brand : COLORS.muted} />
              <Text style={styles.toggleText}>Set as default</Text>
            </Pressable>
            {err && <Text style={styles.error} testID="addr-error">{err}</Text>}
            <View style={{ flexDirection: 'row', gap: SPACING.md }}>
              <Pressable testID="addr-cancel" style={styles.cancelBtn} onPress={() => { setShowForm(false); setEditingId(null); }}>
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable testID="addr-save" style={[styles.btn, { flex: 1 }]} onPress={save} disabled={busy}>
                <Text style={styles.btnText}>{busy ? 'Saving…' : 'Save address'}</Text>
              </Pressable>
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Input({ testID, ph, v, on, kb, style }: any) {
  return (
    <TextInput
      testID={testID}
      style={[styles.input, style]}
      value={v}
      onChangeText={on}
      placeholder={ph}
      placeholderTextColor={COLORS.muted}
      keyboardType={kb || 'default'}
      autoCapitalize={kb ? 'none' : 'words'}
    />
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700', color: COLORS.onSurface },
  empty: { alignItems: 'center', gap: SPACING.md, marginTop: SPACING.xxl, padding: SPACING.xl },
  emptyText: { color: COLORS.muted, fontSize: 15 },
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, backgroundColor: COLORS.surface },
  cardHead: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.sm },
  labelPill: { backgroundColor: COLORS.brandLight, paddingHorizontal: SPACING.sm, paddingVertical: 3, borderRadius: RADIUS.pill },
  labelPillText: { color: COLORS.brand, fontSize: 11, fontWeight: '700' },
  defaultPill: { backgroundColor: COLORS.success, paddingHorizontal: SPACING.sm, paddingVertical: 3, borderRadius: RADIUS.pill },
  defaultText: { color: COLORS.surface, fontSize: 11, fontWeight: '700' },
  name: { color: COLORS.onSurface, fontWeight: '700', fontSize: 15 },
  body: { color: COLORS.onSurfaceSecondary, fontSize: 13, marginTop: 2 },
  actions: { flexDirection: 'row', gap: SPACING.md, marginTop: SPACING.md, paddingTop: SPACING.sm, borderTopWidth: 1, borderTopColor: COLORS.border },
  actionBtn: { flexDirection: 'row', gap: SPACING.xs, alignItems: 'center', padding: SPACING.xs },
  actionText: { color: COLORS.brand, fontWeight: '600', fontSize: 13 },
  formBox: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, marginTop: SPACING.md, gap: SPACING.sm, backgroundColor: COLORS.surfaceSecondary },
  formTitle: { fontSize: 16, fontWeight: '700', color: COLORS.onSurface, marginBottom: SPACING.xs },
  labelRow: { flexDirection: 'row', gap: SPACING.sm, marginBottom: SPACING.xs },
  labelChoice: { paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  labelChoiceActive: { backgroundColor: COLORS.brand, borderColor: COLORS.brand },
  labelChoiceText: { color: COLORS.onSurfaceSecondary, fontSize: 13, fontWeight: '600' },
  input: { backgroundColor: COLORS.surface, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, fontSize: 14, color: COLORS.onSurface },
  row2: { flexDirection: 'row', gap: SPACING.sm },
  toggle: { flexDirection: 'row', gap: SPACING.sm, alignItems: 'center', paddingVertical: SPACING.sm },
  toggleText: { color: COLORS.onSurface, fontWeight: '500' },
  error: { color: COLORS.error, fontSize: 13 },
  cancelBtn: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, paddingHorizontal: SPACING.lg, justifyContent: 'center' },
  cancelText: { color: COLORS.onSurfaceSecondary, fontWeight: '600' },
  btn: { backgroundColor: COLORS.brand, borderRadius: RADIUS.md, padding: SPACING.md, alignItems: 'center' },
  btnText: { color: COLORS.surface, fontWeight: '700' },
});
