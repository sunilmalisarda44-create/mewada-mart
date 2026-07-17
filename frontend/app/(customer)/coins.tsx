import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function Coins() {
  const { token } = useAuth();
  const [coins, setCoins] = useState<any>({ balance: 0, transactions: [] });
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try { setCoins(await apiFetch(token, '/api/coins/balance')); } catch {} finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const formatDate = (iso: string) => {
    const d = new Date(iso);
    return d.toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const getReasonLabel = (reason: string) => {
    const map: any = {
      'welcome_bonus': 'Welcome Bonus',
      'order': 'Order Placed',
      'review': 'Product Review',
      'referral': 'Referral',
      'admin': 'Admin Award',
      'discount': 'Used for Discount',
    };
    return map[reason] || reason;
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={styles.header}>
          <Text style={styles.title}>Mewada Coins</Text>
        </View>

        {loading ? (
          <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} />
        ) : (
          <>
            {/* Balance Card */}
            <View style={styles.balanceCard}>
              <View style={styles.coinIcon}>
                <Ionicons name="gift" size={32} color={COLORS.surface} />
              </View>
              <Text style={styles.balanceLabel}>Your Balance</Text>
              <Text style={styles.balanceAmount}>{coins.balance || 0}</Text>
              <Text style={styles.balanceInfo}>1 Coin = ₹1 Discount</Text>
            </View>

            {/* Info Card */}
            <View style={styles.infoBox}>
              <View style={styles.infoRow}>
                <Ionicons name="star" size={20} color={COLORS.brand} />
                <View style={{ flex: 1, marginLeft: SPACING.md }}>
                  <Text style={styles.infoTitle}>Earn Coins</Text>
                  <Text style={styles.infoDesc}>Get coins for reviews, referrals, and purchases</Text>
                </View>
              </View>
            </View>

            <View style={styles.infoBox}>
              <View style={styles.infoRow}>
                <Ionicons name="card" size={20} color={COLORS.brand} />
                <View style={{ flex: 1, marginLeft: SPACING.md }}>
                  <Text style={styles.infoTitle}>Redeem Coins</Text>
                  <Text style={styles.infoDesc}>Use coins as discount during checkout</Text>
                </View>
              </View>
            </View>

            {/* Transactions */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>Transaction History</Text>
              {coins.transactions && coins.transactions.length > 0 ? (
                coins.transactions.slice().reverse().map((txn: any, idx: number) => (
                  <View key={idx} style={styles.txnRow}>
                    <View style={[styles.txnIcon, { backgroundColor: txn.amount > 0 ? COLORS.brandTertiary : COLORS.brandLight }]}>
                      <Ionicons
                        name={txn.amount > 0 ? 'add-circle' : 'remove-circle'}
                        size={20}
                        color={txn.amount > 0 ? COLORS.success : COLORS.error}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.txnReason}>{getReasonLabel(txn.reason)}</Text>
                      <Text style={styles.txnDate}>{formatDate(txn.created_at)}</Text>
                    </View>
                    <Text style={[styles.txnAmount, { color: txn.amount > 0 ? COLORS.success : COLORS.error }]}>
                      {txn.amount > 0 ? '+' : ''}{txn.amount}
                    </Text>
                  </View>
                ))
              ) : (
                <Text style={styles.noTxn}>No transactions yet</Text>
              )}
            </View>

            {/* How It Works */}
            <View style={styles.section}>
              <Text style={styles.sectionTitle}>How It Works</Text>
              <View style={styles.stepBox}>
                <Text style={styles.stepNum}>1</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.stepTitle}>Write a Review</Text>
                  <Text style={styles.stepDesc}>Get 10 coins for each product review</Text>
                </View>
              </View>
              <View style={styles.stepBox}>
                <Text style={styles.stepNum}>2</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.stepTitle}>Refer Friends</Text>
                  <Text style={styles.stepDesc}>Earn 50 coins when they shop</Text>
                </View>
              </View>
              <View style={styles.stepBox}>
                <Text style={styles.stepNum}>3</Text>
                <View style={{ flex: 1 }}>
                  <Text style={styles.stepTitle}>Use at Checkout</Text>
                  <Text style={styles.stepDesc}>Redeem coins for instant discounts</Text>
                </View>
              </View>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { paddingHorizontal: SPACING.lg, paddingTop: SPACING.lg, paddingBottom: SPACING.md },
  title: { fontSize: 28, fontWeight: '700', color: COLORS.onSurface },
  balanceCard: {
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.lg,
    backgroundColor: COLORS.brand,
    borderRadius: RADIUS.lg,
    padding: SPACING.xl,
    alignItems: 'center',
  },
  coinIcon: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(255,255,255,0.2)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: SPACING.md,
  },
  balanceLabel: { color: 'rgba(255,255,255,0.9)', fontSize: 14, marginBottom: SPACING.xs },
  balanceAmount: { fontSize: 48, fontWeight: '800', color: COLORS.surface, marginBottom: SPACING.sm },
  balanceInfo: { color: 'rgba(255,255,255,0.8)', fontSize: 12 },
  infoBox: {
    marginHorizontal: SPACING.lg,
    marginBottom: SPACING.md,
    padding: SPACING.lg,
    backgroundColor: COLORS.surfaceSecondary,
    borderRadius: RADIUS.md,
  },
  infoRow: { flexDirection: 'row', alignItems: 'flex-start' },
  infoTitle: { fontWeight: '600', color: COLORS.onSurface, fontSize: 14 },
  infoDesc: { color: COLORS.muted, fontSize: 12, marginTop: SPACING.xs },
  section: { paddingHorizontal: SPACING.lg, marginBottom: SPACING.lg },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: COLORS.onSurface, marginBottom: SPACING.md },
  txnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: SPACING.md,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  txnIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: SPACING.md,
  },
  txnReason: { fontWeight: '600', color: COLORS.onSurface, fontSize: 14 },
  txnDate: { color: COLORS.muted, fontSize: 12, marginTop: SPACING.xs },
  txnAmount: { fontWeight: '700', fontSize: 16 },
  noTxn: { color: COLORS.muted, textAlign: 'center', paddingVertical: SPACING.lg },
  stepBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: SPACING.md,
    backgroundColor: COLORS.surfaceSecondary,
    borderRadius: RADIUS.md,
    marginBottom: SPACING.md,
  },
  stepNum: { fontSize: 20, fontWeight: '700', color: COLORS.brand, marginRight: SPACING.md, minWidth: 30 },
  stepTitle: { fontWeight: '600', color: COLORS.onSurface, fontSize: 14 },
  stepDesc: { color: COLORS.muted, fontSize: 12, marginTop: SPACING.xs },
});
