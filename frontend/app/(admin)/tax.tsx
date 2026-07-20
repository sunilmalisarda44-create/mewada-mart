import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, ScrollView, Pressable, TextInput, Modal } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function AdminTax() {
  const { token } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [summary, setSummary] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  const [showReportModal, setShowReportModal] = useState(false);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [gstin, setGstin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [generatedReport, setGeneratedReport] = useState<any>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try { setSummary(await apiFetch(token, '/api/admin/tax/summary')); }
    catch (e: any) { setErr(e.message); setSummary(null); }
    finally { setLoading(false); }
  }, [token]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const handleGenerateReport = async () => {
    if (!startDate.trim() || !endDate.trim()) { setErr('Both dates required'); return; }
    setSubmitting(true);
    try {
      const report = await apiFetch(token, '/api/admin/tax/report', {
        method: 'POST',
        body: JSON.stringify({
          start_date: startDate,
          end_date: endDate,
          gstin: gstin.trim() || null,
        }),
      });
      setGeneratedReport(report);
      setStartDate('');
      setEndDate('');
      setGstin('');
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']} testID="admin-tax-screen">
      <View style={styles.header}>
        <Pressable testID="tax-back" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={COLORS.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Tax & GST</Text>
        <Pressable testID="tax-generate" onPress={() => setShowReportModal(true)} style={styles.iconBtn}>
          <Ionicons name="document-outline" size={24} color={COLORS.brand} />
        </Pressable>
      </View>

      {err && <Text style={styles.error} testID="tax-error">{err}</Text>}

      {loading ? (
        <ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} />
      ) : !summary ? (
        <View style={styles.empty}>
          <Ionicons name="calculator-outline" size={48} color={COLORS.muted} />
          <Text style={styles.emptyText}>No tax data available</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.summaryCard}>
            <Text style={styles.periodLabel}>{summary.period}</Text>
            <View style={styles.metricRow}>
              <View style={styles.metricCol}>
                <Text style={styles.metricLabel}>Total Orders</Text>
                <Text style={styles.metricValue}>{summary.total_orders}</Text>
              </View>
              <View style={styles.metricCol}>
                <Text style={styles.metricLabel}>Total Revenue</Text>
                <Text style={styles.metricValue}>₹{summary.total_revenue}</Text>
              </View>
            </View>

            <View style={styles.divider} />

            <View style={styles.taxBreakdown}>
              <View style={styles.taxRow}>
                <Text style={styles.taxLabel}>GST Rate</Text>
                <Text style={styles.taxValue}>{summary.gst_rate}</Text>
              </View>
              <View style={styles.taxRow}>
                <Text style={styles.taxLabel}>Taxable Amount</Text>
                <Text style={styles.taxValue}>₹{summary.taxable_amount}</Text>
              </View>
              <View style={[styles.taxRow, styles.gstRow]}>
                <Text style={[styles.taxLabel, { fontWeight: '700' }]}>GST Amount</Text>
                <Text style={[styles.taxValue, { color: COLORS.brand, fontWeight: '700' }]}>₹{summary.gst_amount}</Text>
              </View>
            </View>
          </View>

          {generatedReport && (
            <View style={styles.reportCard}>
              <View style={styles.reportHeader}>
                <Ionicons name="checkmark-circle" size={28} color={COLORS.success} />
                <Text style={styles.reportTitle}>Report Generated</Text>
              </View>
              <Text style={styles.reportLabel}>Period</Text>
              <Text style={styles.reportValue}>{generatedReport.period_start} to {generatedReport.period_end}</Text>
              <Text style={styles.reportLabel}>GSTIN</Text>
              <Text style={styles.reportValue}>{generatedReport.gstin}</Text>
              <Text style={styles.reportLabel}>Total Sales</Text>
              <Text style={styles.reportValue}>₹{generatedReport.total_sales}</Text>
              <Text style={styles.reportLabel}>GST Amount</Text>
              <Text style={[styles.reportValue, { color: COLORS.brand }]}>₹{generatedReport.gst_amount}</Text>
            </View>
          )}
        </ScrollView>
      )}

      <Modal visible={showReportModal} animationType="slide" testID="tax-modal">
        <SafeAreaView style={styles.safe}>
          <View style={styles.header}>
            <Pressable onPress={() => setShowReportModal(false)} style={styles.iconBtn}>
              <Ionicons name="close" size={24} color={COLORS.onSurface} />
            </Pressable>
            <Text style={styles.headerTitle}>Generate GST Report</Text>
            <Pressable testID="tax-submit" onPress={handleGenerateReport} disabled={submitting} style={styles.iconBtn}>
              {submitting ? <ActivityIndicator size="small" color={COLORS.brand} /> : <Ionicons name="checkmark" size={24} color={COLORS.brand} />}
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.formContent}>
            <Text style={styles.label}>Start Date *</Text>
            <TextInput
              style={styles.input}
              placeholder="YYYY-MM-DD"
              value={startDate}
              onChangeText={setStartDate}
              editable={!submitting}
              testID="tax-start-date"
            />
            <Text style={styles.label}>End Date *</Text>
            <TextInput
              style={styles.input}
              placeholder="YYYY-MM-DD"
              value={endDate}
              onChangeText={setEndDate}
              editable={!submitting}
              testID="tax-end-date"
            />
            <Text style={styles.label}>GSTIN (Optional)</Text>
            <TextInput
              style={styles.input}
              placeholder="22ABCDE1234F2Z5"
              value={gstin}
              onChangeText={setGstin}
              editable={!submitting}
              testID="tax-gstin"
            />
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  iconBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '700', color: COLORS.onSurface },
  error: { color: COLORS.error, backgroundColor: COLORS.errorContainer, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, marginTop: SPACING.xs },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACING.md },
  emptyText: { color: COLORS.muted, fontSize: 16 },
  content: { padding: SPACING.md, gap: SPACING.md },
  summaryCard: { padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surfaceSecondary },
  periodLabel: { fontSize: 13, color: COLORS.muted, marginBottom: SPACING.md, fontWeight: '500' },
  metricRow: { flexDirection: 'row', gap: SPACING.md, marginBottom: SPACING.md },
  metricCol: { flex: 1 },
  metricLabel: { fontSize: 12, color: COLORS.onSurfaceSecondary, marginBottom: SPACING.xs },
  metricValue: { fontSize: 18, fontWeight: '700', color: COLORS.onSurface },
  divider: { height: 1, backgroundColor: COLORS.border, marginVertical: SPACING.md },
  taxBreakdown: { gap: SPACING.md },
  taxRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  taxLabel: { fontSize: 14, color: COLORS.onSurfaceSecondary },
  taxValue: { fontSize: 14, fontWeight: '600', color: COLORS.onSurface },
  gstRow: { paddingVertical: SPACING.sm, borderTopWidth: 1, borderTopColor: COLORS.border, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  reportCard: { padding: SPACING.md, borderRadius: RADIUS.md, borderWidth: 2, borderColor: COLORS.success, backgroundColor: `${COLORS.success}15` },
  reportHeader: { flexDirection: 'row', alignItems: 'center', gap: SPACING.sm, marginBottom: SPACING.md },
  reportTitle: { fontSize: 16, fontWeight: '700', color: COLORS.success },
  reportLabel: { fontSize: 12, color: COLORS.onSurfaceSecondary, marginTop: SPACING.md, marginBottom: SPACING.xs },
  reportValue: { fontSize: 15, fontWeight: '600', color: COLORS.onSurface },
  formContent: { padding: SPACING.md, gap: SPACING.md },
  label: { fontSize: 14, fontWeight: '600', color: COLORS.onSurface, marginTop: SPACING.md },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.sm, paddingHorizontal: SPACING.sm, paddingVertical: SPACING.xs, color: COLORS.onSurface, backgroundColor: COLORS.surface, marginTop: SPACING.xs },
});
