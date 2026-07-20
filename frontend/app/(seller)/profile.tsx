import React from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

const maskAadhaar = (a?: string) => (a && a.length >= 12 ? `XXXX-XXXX-${a.slice(-4)}` : '—');
const KYC_META: Record<string, { color: string; icon: string; label: string; description: string }> = {
  approved: { color: COLORS.success, icon: 'shield-checkmark', label: 'Approved', description: 'You can list products and receive orders.' },
  pending:  { color: COLORS.warning, icon: 'time',            label: 'Pending',  description: 'Your KYC is under admin review.' },
  rejected: { color: COLORS.error,   icon: 'close-circle',    label: 'Rejected', description: 'Your KYC was rejected. Please contact support.' },
};

export default function SellerProfile() {
  const { user, logout } = useAuth();
  const kyc = (user?.kyc_status || 'pending') as 'approved' | 'pending' | 'rejected';
  const meta = KYC_META[kyc] || KYC_META.pending;
  const supportEmail = 'support@mewadamart.com';

  const contactSupport = async () => {
    const url = `mailto:${supportEmail}`;
    try {
      await Linking.openURL(url);
    } catch {
      // ignore failures silently
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="seller-profile-screen">
      <ScrollView contentContainerStyle={{ padding: SPACING.lg, paddingBottom: SPACING.xxl }}>
        <View style={styles.avatar}><Ionicons name="storefront" size={38} color={COLORS.surface} /></View>
        <Text style={styles.name}>{user?.store_name || user?.name}</Text>
        <Text style={styles.email}>{user?.email}</Text>
        <View style={styles.rolePill}><Text style={styles.roleText}>SELLER</Text></View>

        <Text style={styles.section}>Store</Text>
        <Row label="Store Name" value={(user as any)?.store_name || '—'} />
        <Row label="Owner" value={user?.name || '—'} />
        <Row label="Email" value={user?.email || '—'} />

        <Text style={styles.section}>KYC Verification</Text>
        <View style={[styles.kycCard, { borderColor: meta.color }]} testID="seller-kyc-card">
          <View style={styles.kycHead}>
            <View style={[styles.kycIcon, { backgroundColor: meta.color + '22' }]}>
              <Ionicons name={meta.icon as any} size={24} color={meta.color} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.kycStatus, { color: meta.color }]}>KYC {meta.label}</Text>
              <Text style={styles.kycDesc}>{meta.description}</Text>
            </View>
          </View>
          <View style={styles.kycRows}>
            <Row label="Aadhaar" value={maskAadhaar((user as any)?.aadhaar)} />
            <Row label="PAN" value={(user as any)?.pan || '—'} />
          </View>
          {kyc === 'rejected' && (
            <Pressable testID="kyc-support-btn" style={styles.supportBtn} onPress={contactSupport}>
              <Ionicons name="mail" size={16} color={COLORS.brand} />
              <Text style={styles.supportText}>Contact support</Text>
            </Pressable>
          )}
        </View>

        <Pressable testID="seller-logout" style={styles.logout} onPress={logout}>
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
  kycCard: { borderWidth: 1, borderRadius: RADIUS.md, padding: SPACING.md, backgroundColor: COLORS.surfaceSecondary },
  kycHead: { flexDirection: 'row', gap: SPACING.md, alignItems: 'center' },
  kycIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  kycStatus: { fontSize: 16, fontWeight: '700' },
  kycDesc: { color: COLORS.muted, fontSize: 12, marginTop: 2 },
  kycRows: { marginTop: SPACING.md },
  supportBtn: { flexDirection: 'row', gap: SPACING.sm, alignSelf: 'flex-start', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, marginTop: SPACING.md, borderWidth: 1, borderColor: COLORS.brand, borderRadius: RADIUS.md, alignItems: 'center' },
  supportText: { color: COLORS.brand, fontWeight: '700', fontSize: 13 },
  logout: { flexDirection: 'row', gap: SPACING.sm, borderWidth: 1, borderColor: COLORS.error, borderRadius: RADIUS.md, padding: SPACING.md, alignItems: 'center', justifyContent: 'center', marginTop: SPACING.xl },
  logoutText: { color: COLORS.error, fontWeight: '700' },
});
