import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

interface AdminUser { id: string; email: string; name: string; role: string; is_active?: boolean; kyc_status?: string | null; store_name?: string | null; created_at?: string; }
type RoleFilter = 'all' | 'customer' | 'seller' | 'admin';

const ROLE_COLORS: Record<string, string> = { customer: COLORS.info, seller: COLORS.brand, admin: COLORS.error };

export default function AdminUsers() {
  const { token } = useAuth();
  const router = useRouter();
  const [role, setRole] = useState<RoleFilter>('all');
  const [q, setQ] = useState('');
  const [items, setItems] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setErr(null);
    const params = new URLSearchParams();
    if (role !== 'all') params.set('role', role);
    if (q.trim()) params.set('q', q.trim());
    try { setItems(await apiFetch(token, `/api/admin/users${params.toString() ? `?${params}` : ''}`)); }
    catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  }, [token, role, q]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const toggle = async (u: AdminUser) => {
    setBusy(prev => ({ ...prev, [u.id]: true })); setErr(null);
    try {
      const r = await apiFetch(token, `/api/admin/users/${u.id}/toggle-active`, { method: 'POST' });
      setItems(list => list.map(x => x.id === u.id ? { ...x, is_active: r.is_active } : x));
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(prev => ({ ...prev, [u.id]: false })); }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="admin-users-screen">
      <View style={styles.header}>
        <Pressable testID="au-back" onPress={() => router.back()} style={styles.iconBtn}><Ionicons name="chevron-back" size={24} color={COLORS.onSurface} /></Pressable>
        <Text style={styles.headerTitle}>Users</Text>
        <View style={styles.iconBtn} />
      </View>

      <View style={styles.searchBox}>
        <Ionicons name="search" size={18} color={COLORS.muted} />
        <TextInput
          testID="au-search"
          value={q}
          onChangeText={setQ}
          onSubmitEditing={load}
          placeholder="Search by name / email / store"
          placeholderTextColor={COLORS.muted}
          style={styles.searchInput}
          autoCapitalize="none"
        />
      </View>

      <View style={styles.tabs}>
        {(['all', 'customer', 'seller', 'admin'] as RoleFilter[]).map(r => (
          <Pressable key={r} testID={`au-tab-${r}`} onPress={() => setRole(r)}
            style={[styles.tab, role === r && styles.tabActive]}>
            <Text style={[styles.tabText, role === r && { color: COLORS.brand, fontWeight: '700' }]}>{r[0].toUpperCase() + r.slice(1)}</Text>
          </Pressable>
        ))}
      </View>

      {err && <Text style={styles.err} testID="au-error">{err}</Text>}

      {loading ? (
        <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} />
      ) : items.length === 0 ? (
        <View style={styles.empty}><Ionicons name="people-outline" size={48} color={COLORS.muted} /><Text style={styles.emptyText}>No users found</Text></View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: SPACING.lg, gap: SPACING.sm }}>
          {items.map(u => {
            const active = u.is_active !== false;
            return (
              <View key={u.id} style={styles.card} testID={`au-item-${u.id}`}>
                <View style={styles.avatar}><Text style={styles.avatarText}>{u.name?.[0]?.toUpperCase()}</Text></View>
                <View style={{ flex: 1 }}>
                  <View style={styles.nameRow}>
                    <Text style={styles.name} numberOfLines={1}>{u.name}</Text>
                    <View style={[styles.rolePill, { backgroundColor: (ROLE_COLORS[u.role] || COLORS.muted) + '22' }]}>
                      <Text style={[styles.roleText, { color: ROLE_COLORS[u.role] || COLORS.muted }]}>{u.role}</Text>
                    </View>
                  </View>
                  <Text style={styles.email} numberOfLines={1}>{u.email}</Text>
                  {u.role === 'seller' && (
                    <Text style={styles.meta}>{u.store_name || '—'} • KYC {u.kyc_status || 'pending'}</Text>
                  )}
                  <Text style={styles.status}>Status: <Text style={{ color: active ? COLORS.success : COLORS.error, fontWeight: '700' }}>{active ? 'Active' : 'Disabled'}</Text></Text>
                </View>
                {u.role !== 'admin' && (
                  <Pressable
                    testID={`au-toggle-${u.id}`}
                    disabled={busy[u.id]}
                    onPress={() => toggle(u)}
                    style={[styles.toggleBtn, active ? styles.disableBtn : styles.enableBtn]}
                  >
                    {busy[u.id] ? <ActivityIndicator size="small" color={COLORS.surface} /> : (
                      <Text style={styles.toggleText}>{active ? 'Disable' : 'Enable'}</Text>
                    )}
                  </Pressable>
                )}
              </View>
            );
          })}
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
  searchBox: { flexDirection: 'row', gap: SPACING.sm, alignItems: 'center', margin: SPACING.md, padding: SPACING.sm, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md },
  searchInput: { flex: 1, color: COLORS.onSurface, fontSize: 14 },
  tabs: { flexDirection: 'row', gap: SPACING.xs, paddingHorizontal: SPACING.md, paddingBottom: SPACING.sm },
  tab: { paddingHorizontal: SPACING.md, paddingVertical: SPACING.xs, borderRadius: RADIUS.pill, borderWidth: 1, borderColor: COLORS.border },
  tabActive: { backgroundColor: COLORS.brandLight, borderColor: COLORS.brand },
  tabText: { color: COLORS.onSurfaceSecondary, fontSize: 12 },
  err: { color: COLORS.error, textAlign: 'center', padding: SPACING.sm },
  empty: { alignItems: 'center', marginTop: SPACING.xxl, gap: SPACING.sm },
  emptyText: { color: COLORS.muted },
  card: { flexDirection: 'row', gap: SPACING.md, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, alignItems: 'center', backgroundColor: COLORS.surface },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: COLORS.brand, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: COLORS.surface, fontWeight: '800', fontSize: 18 },
  nameRow: { flexDirection: 'row', gap: SPACING.sm, alignItems: 'center' },
  name: { flexShrink: 1, color: COLORS.onSurface, fontWeight: '700' },
  rolePill: { paddingHorizontal: SPACING.sm, paddingVertical: 2, borderRadius: RADIUS.pill },
  roleText: { fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  email: { color: COLORS.muted, fontSize: 12, marginTop: 2 },
  meta: { color: COLORS.muted, fontSize: 12, marginTop: 2 },
  status: { color: COLORS.onSurfaceSecondary, fontSize: 12, marginTop: 4 },
  toggleBtn: { paddingHorizontal: SPACING.md, paddingVertical: 8, borderRadius: RADIUS.md, minWidth: 76, alignItems: 'center' },
  disableBtn: { backgroundColor: COLORS.error },
  enableBtn: { backgroundColor: COLORS.success },
  toggleText: { color: COLORS.surface, fontWeight: '700', fontSize: 12 },
});
