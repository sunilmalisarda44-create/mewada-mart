import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ScrollView, ActivityIndicator, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

interface Notif {
  id: string;
  title: string;
  body: string;
  type: 'order' | 'return' | 'refund' | 'coins' | 'system';
  ref_id?: string | null;
  read: boolean;
  created_at: string;
}

const ICONS: Record<string, string> = {
  order: 'cube-outline',
  return: 'return-up-back-outline',
  refund: 'card-outline',
  coins: 'medal-outline',
  system: 'notifications-outline',
};

export default function Notifications() {
  const { token, user } = useAuth();
  const router = useRouter();
  const [items, setItems] = useState<Notif[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    try {
      const data = await apiFetch(token, '/api/notifications');
      setItems(data.items || []);
      setUnread(data.unread || 0);
    } catch (e: any) { setErr(e.message); }
    finally { setLoading(false); setRefreshing(false); }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const openItem = async (n: Notif) => {
    if (!n.read) {
      try {
        await apiFetch(token, `/api/notifications/${n.id}/read`, { method: 'POST' });
        setItems(list => list.map(x => x.id === n.id ? { ...x, read: true } : x));
        setUnread(u => Math.max(0, u - 1));
      } catch {}
    }
    if (!n.ref_id) return;
    if (n.type === 'order') router.push(`/(customer)/order/${n.ref_id}` as any);
    else if (n.type === 'return' || n.type === 'refund') router.push(`/(customer)/return/${n.ref_id}` as any);
  };

  const markAll = async () => {
    try {
      await apiFetch(token, '/api/notifications/read-all', { method: 'POST' });
      setItems(list => list.map(x => ({ ...x, read: true })));
      setUnread(0);
    } catch (e: any) { setErr(e.message); }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable testID="notif-back" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={COLORS.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Notifications {unread > 0 ? `(${unread})` : ''}</Text>
        <Pressable testID="notif-mark-all" onPress={markAll} disabled={unread === 0} style={styles.iconBtn}>
          <Ionicons name="checkmark-done" size={22} color={unread > 0 ? COLORS.brand : COLORS.muted} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{ padding: SPACING.md, gap: SPACING.sm }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={COLORS.brand} />}
      >
        {loading ? (
          <ActivityIndicator color={COLORS.brand} style={{ marginTop: SPACING.xl }} />
        ) : items.length === 0 ? (
          <View style={styles.empty} testID="notif-empty">
            <Ionicons name="notifications-off-outline" size={40} color={COLORS.muted} />
            <Text style={styles.emptyText}>No notifications yet</Text>
            <Text style={styles.emptySub}>We'll let you know when your orders update.</Text>
          </View>
        ) : (
          items.map(n => (
            <Pressable
              key={n.id}
              testID={`notif-${n.id}`}
              onPress={() => openItem(n)}
              style={({ pressed }) => [styles.item, !n.read && styles.itemUnread, pressed && { opacity: 0.85 }]}
            >
              <View style={[styles.iconWrap, !n.read && { backgroundColor: COLORS.brandLight }]}>
                <Ionicons name={ICONS[n.type] as any || 'notifications-outline'} size={20} color={COLORS.brand} />
              </View>
              <View style={{ flex: 1 }}>
                <View style={styles.rowTop}>
                  <Text style={[styles.title, !n.read && { fontWeight: '700' }]} numberOfLines={1}>{n.title}</Text>
                  {!n.read && <View style={styles.dot} />}
                </View>
                <Text style={styles.body} numberOfLines={2}>{n.body}</Text>
                <Text style={styles.time}>{formatTime(n.created_at)}</Text>
              </View>
              {n.ref_id && <Ionicons name="chevron-forward" size={18} color={COLORS.muted} />}
            </Pressable>
          ))
        )}
        {err && <Text style={styles.error} testID="notif-error">{err}</Text>}
      </ScrollView>
    </SafeAreaView>
  );
}

function formatTime(iso: string) {
  try {
    const d = new Date(iso);
    const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diffSec < 60) return 'Just now';
    if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
    if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
    if (diffSec < 604800) return `${Math.floor(diffSec / 86400)}d ago`;
    return d.toLocaleDateString();
  } catch { return iso; }
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700', color: COLORS.onSurface },
  empty: { alignItems: 'center', gap: SPACING.sm, marginTop: SPACING.xxl, padding: SPACING.xl },
  emptyText: { color: COLORS.onSurface, fontSize: 16, fontWeight: '600' },
  emptySub: { color: COLORS.muted, fontSize: 13, textAlign: 'center' },
  item: { flexDirection: 'row', gap: SPACING.md, alignItems: 'center', padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface },
  itemUnread: { borderColor: COLORS.brandLight, backgroundColor: '#FFF9F1' },
  iconWrap: { width: 40, height: 40, borderRadius: 20, backgroundColor: COLORS.surfaceSecondary, alignItems: 'center', justifyContent: 'center' },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm },
  title: { color: COLORS.onSurface, fontSize: 14, flex: 1 },
  body: { color: COLORS.onSurfaceSecondary, fontSize: 13, marginTop: 2 },
  time: { color: COLORS.muted, fontSize: 11, marginTop: 4 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: COLORS.brand },
  error: { color: COLORS.error, textAlign: 'center', marginTop: SPACING.md },
});
