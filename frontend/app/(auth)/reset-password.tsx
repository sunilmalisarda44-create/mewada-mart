import React, { useState } from 'react';
import { View, Text, TextInput, Pressable, StyleSheet, KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

const API = process.env.EXPO_PUBLIC_BACKEND_URL;

export default function ResetPassword() {
  const router = useRouter();
  const params = useLocalSearchParams<{ token?: string }>();
  const [token, setToken] = useState<string>(String(params.token || ''));
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    setErr(null);
    if (pw.length < 6) { setErr('Password must be at least 6 characters'); return; }
    if (pw !== pw2) { setErr('Passwords do not match'); return; }
    if (!token.trim()) { setErr('Reset token is required'); return; }
    setBusy(true);
    try {
      const res = await fetch(`${API}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token.trim(), new_password: pw }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Reset failed');
      setDone(true);
    } catch (e: any) { setErr(e.message); }
    finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <Pressable testID="rp-back" onPress={() => router.back()} style={styles.back}>
            <Ionicons name="chevron-back" size={24} color={COLORS.onSurface} />
          </Pressable>
          <Text style={styles.title}>Reset your password</Text>
          <Text style={styles.subtitle}>Enter a new password for your account.</Text>

          {done ? (
            <View style={styles.doneBox} testID="rp-done">
              <Ionicons name="checkmark-circle" size={48} color={COLORS.success} />
              <Text style={styles.doneTitle}>Password reset</Text>
              <Text style={styles.doneSub}>You can now sign in with your new password.</Text>
              <Pressable testID="rp-goto-login" style={styles.btn} onPress={() => router.replace('/(auth)/login')}>
                <Text style={styles.btnText}>Go to Sign In</Text>
              </Pressable>
            </View>
          ) : (
            <>
              {!params.token && (
                <>
                  <Text style={styles.label}>Reset token</Text>
                  <TextInput testID="rp-token" style={styles.input} value={token} onChangeText={setToken}
                    placeholder="Paste reset token" autoCapitalize="none" placeholderTextColor={COLORS.muted} />
                </>
              )}
              <Text style={styles.label}>New password</Text>
              <TextInput testID="rp-pw" style={styles.input} value={pw} onChangeText={setPw}
                secureTextEntry placeholder="At least 6 characters" placeholderTextColor={COLORS.muted} />
              <Text style={styles.label}>Confirm password</Text>
              <TextInput testID="rp-pw2" style={styles.input} value={pw2} onChangeText={setPw2}
                secureTextEntry placeholder="Repeat new password" placeholderTextColor={COLORS.muted} />
              {err && <Text style={styles.error} testID="rp-error">{err}</Text>}
              <Pressable testID="rp-submit" style={styles.btn} onPress={submit} disabled={busy}>
                <Text style={styles.btnText}>{busy ? 'Saving…' : 'Reset password'}</Text>
              </Pressable>
            </>
          )}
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
  error: { color: COLORS.error, marginTop: SPACING.md, fontSize: 13 },
  btn: { backgroundColor: COLORS.brand, borderRadius: RADIUS.md, padding: SPACING.lg, alignItems: 'center', marginTop: SPACING.xl },
  btnText: { color: COLORS.surface, fontWeight: '700', fontSize: 16 },
  doneBox: { alignItems: 'center', marginTop: SPACING.xl, gap: SPACING.md },
  doneTitle: { fontSize: 20, fontWeight: '700', color: COLORS.onSurface },
  doneSub: { color: COLORS.muted, textAlign: 'center' },
});
