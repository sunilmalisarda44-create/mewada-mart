import React, { useEffect, useState, useCallback } from 'react';
import { View, Text, Pressable, StyleSheet, TextInput, ScrollView, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

const API = process.env.EXPO_PUBLIC_BACKEND_URL;

export default function VerifyEmail() {
  const router = useRouter();
  const params = useLocalSearchParams<{ token?: string }>();
  const { user, refreshMe } = useAuth();
  const [state, setState] = useState<'idle' | 'verifying' | 'done' | 'error'>('idle');
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [resendMsg, setResendMsg] = useState<string | null>(null);
  const [resendEmail, setResendEmail] = useState<string>(user?.email || '');
  const [manualToken, setManualToken] = useState<string>('');

  const doVerify = useCallback(async (t: string) => {
    if (!t) return;
    setState('verifying'); setErrMsg(null);
    try {
      const res = await fetch(`${API}/api/auth/verify-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: t }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Verification failed');
      setState('done');
      // Refresh user object so email_verified flips to true
      await refreshMe();
    } catch (e: any) {
      setState('error');
      setErrMsg(e.message);
    }
  }, [refreshMe]);

  useEffect(() => {
    if (params.token) doVerify(String(params.token));
  }, [params.token, doVerify]);

  const resend = async () => {
    setResendMsg(null);
    if (!resendEmail.trim()) { setResendMsg('Enter your email'); return; }
    try {
      const res = await fetch(`${API}/api/auth/verify-email/resend`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: resendEmail.trim().toLowerCase() }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.mock_link) {
        const m = String(data.mock_link).match(/token=([^&]+)/);
        setResendMsg(m ? `Dev link: ${data.mock_link}` : 'Verification link sent.');
      } else {
        setResendMsg('If an account exists, a verification email has been sent.');
      }
    } catch (e: any) { setResendMsg(e.message); }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Pressable testID="ve-back" onPress={() => router.back()} style={styles.back}>
          <Ionicons name="chevron-back" size={24} color={COLORS.onSurface} />
        </Pressable>
        <Text style={styles.title}>Verify your email</Text>

        {state === 'verifying' && (
          <View style={styles.center}><ActivityIndicator color={COLORS.brand} /><Text style={styles.hint}>Verifying…</Text></View>
        )}
        {state === 'done' && (
          <View style={styles.center} testID="ve-done">
            <Ionicons name="checkmark-circle" size={56} color={COLORS.success} />
            <Text style={styles.doneTitle}>Email verified</Text>
            <Text style={styles.hint}>Your email has been verified successfully.</Text>
            <Pressable testID="ve-continue" style={styles.btn} onPress={() => router.replace('/(customer)/home')}>
              <Text style={styles.btnText}>Continue</Text>
            </Pressable>
          </View>
        )}
        {(state === 'error' || state === 'idle') && (
          <View>
            {state === 'error' && errMsg && <Text style={styles.error} testID="ve-error">{errMsg}</Text>}
            <Text style={styles.subtitle}>We sent a verification link to your email. Tap the link on this device to verify.</Text>

            <Text style={styles.label}>Paste verification token</Text>
            <TextInput testID="ve-token" style={styles.input} value={manualToken} onChangeText={setManualToken}
              placeholder="Paste token from email" autoCapitalize="none" placeholderTextColor={COLORS.muted} />
            <Pressable testID="ve-verify-manual" style={styles.btn} onPress={() => doVerify(manualToken.trim())} disabled={!manualToken.trim()}>
              <Text style={styles.btnText}>Verify</Text>
            </Pressable>

            <View style={styles.divider} />

            <Text style={styles.label}>Resend to</Text>
            <TextInput testID="ve-email" style={styles.input} value={resendEmail} onChangeText={setResendEmail}
              placeholder="you@example.com" autoCapitalize="none" keyboardType="email-address" placeholderTextColor={COLORS.muted} />
            <Pressable testID="ve-resend" style={styles.secondaryBtn} onPress={resend}>
              <Text style={styles.secondaryText}>Resend verification email</Text>
            </Pressable>
            {resendMsg && <Text style={styles.hint} testID="ve-resend-msg">{resendMsg}</Text>}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  scroll: { padding: SPACING.xl, paddingBottom: SPACING.xxl },
  back: { width: 40, height: 40, justifyContent: 'center' },
  title: { fontSize: 26, fontWeight: '700', color: COLORS.onSurface, marginTop: SPACING.md, marginBottom: SPACING.md },
  subtitle: { fontSize: 14, color: COLORS.muted, marginBottom: SPACING.lg },
  label: { fontSize: 13, fontWeight: '600', color: COLORS.onSurfaceSecondary, marginTop: SPACING.md, marginBottom: SPACING.sm },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, fontSize: 15, color: COLORS.onSurface },
  btn: { backgroundColor: COLORS.brand, borderRadius: RADIUS.md, padding: SPACING.lg, alignItems: 'center', marginTop: SPACING.md },
  btnText: { color: COLORS.surface, fontWeight: '700', fontSize: 16 },
  secondaryBtn: { borderWidth: 1.5, borderColor: COLORS.brand, borderRadius: RADIUS.md, padding: SPACING.md, alignItems: 'center', marginTop: SPACING.sm },
  secondaryText: { color: COLORS.brand, fontWeight: '700' },
  divider: { height: 1, backgroundColor: COLORS.border, marginVertical: SPACING.lg },
  center: { alignItems: 'center', marginTop: SPACING.xl, gap: SPACING.md },
  hint: { color: COLORS.muted, textAlign: 'center', fontSize: 13, marginTop: SPACING.sm },
  doneTitle: { fontSize: 20, fontWeight: '700', color: COLORS.onSurface },
  error: { color: COLORS.error, marginTop: SPACING.md, fontSize: 13 },
});
