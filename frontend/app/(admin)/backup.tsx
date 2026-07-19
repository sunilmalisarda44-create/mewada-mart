import React, { useState } from 'react';
import { View, Text, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function AdminBackup() {
  const { token } = useAuth();
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  const exportBackup = async () => {
    setBusy(true);
    try {
      await apiFetch(token, '/api/admin/backup/export');
      // In-app download handling is not implemented here; backend returns file stream.
    } catch (e:any) {}
    finally { setBusy(false); }
  };

  return (
    <SafeAreaView style={{ flex:1, backgroundColor: COLORS.surface }} edges={["top"]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border }}>
        <Pressable onPress={() => router.back()} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="chevron-back" size={24} color={COLORS.onSurface} /></Pressable>
        <Text style={{ flex:1, textAlign: 'center', fontWeight: '700' }}>Backup & Restore</Text>
        <View style={{ width: 40 }} />
      </View>
      <View style={{ padding: SPACING.md }}>
        <Pressable onPress={exportBackup} style={{ backgroundColor: COLORS.brand, padding: SPACING.md, borderRadius: RADIUS.md, alignItems: 'center' }} disabled={busy}>
          <Text style={{ color: COLORS.surface, fontWeight: '700' }}>{busy ? 'Preparing...' : 'Export Backup'}</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}
