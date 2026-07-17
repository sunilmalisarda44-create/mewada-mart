import React from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function AdminProfile() {
  const { user, logout } = useAuth();

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="admin-profile-screen">
      <ScrollView contentContainerStyle={{ padding: SPACING.lg, paddingBottom: SPACING.xxl }}>
        <View style={styles.avatar}><Ionicons name="shield-checkmark" size={38} color={COLORS.surface} /></View>
        <Text style={styles.name}>{user?.name}</Text>
        <Text style={styles.email}>{user?.email}</Text>
        <View style={styles.rolePill}><Text style={styles.roleText}>ADMIN</Text></View>

        <Text style={styles.section}>Account</Text>
        <Row label="Name" value={user?.name || '—'} />
        <Row label="Email" value={user?.email || '—'} />
        <Row label="Role" value="Administrator" />

        <Pressable testID="admin-logout" style={styles.logout} onPress={logout}>
          <Ionicons name="log-out-outline" size={20} color={COLORS.error} />
          <Text style={styles.logoutText}>Sign Out</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  avatar: { width: 84, height: 84, borderRadius: 42, backgroundColor: COLORS.brand, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginTop: SPACING.lg },
  name: { fontSize: 20, fontWeight: '700', color: COLORS.onSurface, textAlign: 'center', marginTop: SPACING.md },
  email: { color: COLORS.muted, textAlign: 'center', marginTop: 2 },
  rolePill: { alignSelf: 'center', backgroundColor: COLORS.brandLight, paddingHorizontal: SPACING.md, paddingVertical: SPACING.xs, borderRadius: RADIUS.pill, marginTop: SPACING.sm },
  roleText: { color: COLORS.brand, fontWeight: '700', fontSize: 11 },
  section: { fontSize: 13, fontWeight: '700', color: COLORS.onSurfaceSecondary, marginTop: SPACING.xl, marginBottom: SPACING.md, textTransform: 'uppercase' },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  rowLabel: { color: COLORS.muted, fontSize: 13 },
  rowValue: { color: COLORS.onSurface, fontWeight: '600', fontSize: 13 },
  logout: { flexDirection: 'row', gap: SPACING.sm, borderWidth: 1, borderColor: COLORS.error, borderRadius: RADIUS.md, padding: SPACING.md, alignItems: 'center', justifyContent: 'center', marginTop: SPACING.xl },
  logoutText: { color: COLORS.error, fontWeight: '700' },
});
