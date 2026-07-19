import React, { useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

const API = process.env.EXPO_PUBLIC_BACKEND_URL;

export default function ForgotPassword() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [mockLink, setMockLink] = useState<string | null>(null);

  const submit = async () => {
    setErr(null); setMsg(null); setMockLink(null); setBusy(true);
    try {
      const res = await fetch(`${API}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Request failed');
      setMsg('If an account exists for that email, a reset link has been sent.');
      // In mock/dev mode the backend returns the link so devs can proceed:
      if (data.mock_link) setMockLink(data.mock_link);
    } catch (e: any) {
      setErr(e.message);
    } finally { setBusy(false); }
  };

  const openLink = () => {
    if (!mockLink) return;
    const m = mockLink.match(/token=([^&]+)/);
    if (m) router.replace({ pathname: '/(auth)/reset-password', params: { token: m[1] } } as any);
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Pressable testID="fp-back" onPress={() => router.back()} style={styles.back}>
            <Ionicons name="chevron-back" size={24} color={COLORS.onSurface} />
          </Pressable>
          <Text style={styles.title}>Forgot password?</Text>
          <Text style={styles.subtitle}>Enter your email and we&apos;ll send you a reset link.</Text>

          <Text style={styles.label}>Email</Text>
          <TextInput testID="fp-email" style={styles.input} value={email} onChangeText={setEmail}
            placeholder="you@example.com" autoCapitalize="none" keyboardType="email-address" placeholderTextColor={COLORS.muted} />

          {msg && <Text style={styles.msg} testID="fp-msg">{msg}</Text>}
          {err && <Text style={styles.error} testID="fp-error">{err}</Text>}

          <Pressable testID="fp-submit" style={styles.btn} onPress={submit} disabled={busy || !email.trim()}>
            <Text style={styles.btnText}>{busy ? 'Sending…' : 'Send reset link'}</Text>
          </Pressable>

          {mockLink && (
            <Pressable testID="fp-mock-link" style={styles.mockBtn} onPress={openLink}>
              <Ionicons name="link" size={16} color={COLORS.info} />
              <Text style={styles.mockText}>Open reset link (dev mode)</Text>
            </Pressable>
          )}

          <Pressable testID="fp-back-to-login" style={styles.link} onPress={() => router.replace('/(auth)/login')}>
            <Text style={styles.linkText}>Back to Sign In</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  scroll: { padding: SPACING.xl, paddingBottom: SPACING.xxl },
  back: { width: 40, height: 40, justifyContent: 'center' },
  title: { fontSize: 26, fontWeight: '700', color: COLORS.onSurface, marginTop: SPACING.md },
  subtitle: { fontSize: 14, color: COLORS.muted, marginTop: SPACING.xs, marginBottom: SPACING.lg },
  label: { fontSize: 13, fontWeight: '600', color: COLORS.onSurfaceSecondary, marginTop: SPACING.md, marginBottom: SPACING.sm },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, fontSize: 15, color: COLORS.onSurface },
  msg: { color: COLORS.success, marginTop: SPACING.md, fontSize: 13 },
  error: { color: COLORS.error, marginTop: SPACING.md, fontSize: 13 },
  btn: { backgroundColor: COLORS.brand, borderRadius: RADIUS.md, padding: SPACING.lg, alignItems: 'center', marginTop: SPACING.xl },
  btnText: { color: COLORS.surface, fontWeight: '700', fontSize: 16 },
  mockBtn: { flexDirection: 'row', gap: SPACING.sm, alignSelf: 'center', marginTop: SPACING.md, padding: SPACING.sm, alignItems: 'center' },
  mockText: { color: COLORS.info, fontSize: 13, fontWeight: '600' },
  link: { alignSelf: 'center', marginTop: SPACING.lg, padding: SPACING.sm },
  linkText: { color: COLORS.brand, fontWeight: '600' },
});
