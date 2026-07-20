import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, TextInput, Alert } from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function Search() {
  const { token } = useAuth();
  const router = useRouter();
  const [q, setQ] = useState('');
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sortBy, setSortBy] = useState('newest');
  const [results, setResults] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);

  const search = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.append('q', q.trim());
      if (minPrice) params.append('min_price', minPrice);
      if (maxPrice) params.append('max_price', maxPrice);
      params.append('sort_by', sortBy);
      
      const results = await apiFetch(token, `/api/products/search/advanced?${params.toString()}`);
      setResults(results || []);
      setSearched(true);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [q, minPrice, maxPrice, sortBy, token]);

  const handleSearch = () => {
    if (!q.trim() && !minPrice && !maxPrice) {
      Alert.alert('Invalid search', 'Enter search term or price filter');
      return;
    }
    search();
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <View style={styles.header}>
          <Pressable onPress={() => router.back()} testID="search-back">
            <Ionicons name="chevron-back" size={24} color={COLORS.onSurface} />
          </Pressable>
          <Text style={styles.title}>Advanced Search</Text>
          <View style={{ width: 24 }} />
        </View>

        {/* Search Input */}
        <View style={styles.section}>
          <Text style={styles.label}>What are you looking for?</Text>
          <TextInput
            style={styles.input}
            placeholder="e.g., dress, shoes, electronics"
            value={q}
            onChangeText={setQ}
            onSubmitEditing={handleSearch}
            placeholderTextColor={COLORS.muted}
            testID="search-input"
          />
        </View>

        {/* Price Range */}
        <View style={styles.section}>
          <Text style={styles.label}>Price Range</Text>
          <View style={styles.priceRow}>
            <View style={styles.priceCol}>
              <Text style={styles.priceLabel}>Min Price</Text>
              <TextInput
                style={styles.priceInput}
                placeholder="₹0"
                value={minPrice}
                onChangeText={setMinPrice}
                keyboardType="decimal-pad"
                placeholderTextColor={COLORS.muted}
                testID="min-price"
              />
            </View>
            <View style={styles.priceSeparator}>
              <Text style={styles.separatorText}>to</Text>
            </View>
            <View style={styles.priceCol}>
              <Text style={styles.priceLabel}>Max Price</Text>
              <TextInput
                style={styles.priceInput}
                placeholder="₹10000"
                value={maxPrice}
                onChangeText={setMaxPrice}
                keyboardType="decimal-pad"
                placeholderTextColor={COLORS.muted}
                testID="max-price"
              />
            </View>
          </View>
        </View>

        {/* Sort Options */}
        <View style={styles.section}>
          <Text style={styles.label}>Sort By</Text>
          <View style={styles.sortOptions}>
            {[
              { value: 'newest', label: 'Newest' },
              { value: 'price_asc', label: 'Price: Low to High' },
              { value: 'price_desc', label: 'Price: High to Low' },
            ].map(opt => (
              <Pressable
                key={opt.value}
                style={[styles.sortBtn, sortBy === opt.value && styles.sortBtnActive]}
                onPress={() => setSortBy(opt.value)}
                testID={`sort-${opt.value}`}
              >
                <Text style={[styles.sortBtnText, sortBy === opt.value && styles.sortBtnTextActive]}>
                  {opt.label}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* Search Button */}
        <View style={styles.section}>
          <Pressable
            style={styles.searchBtn}
            onPress={handleSearch}
            disabled={loading}
            testID="search-button"
          >
            <Text style={styles.searchBtnText}>
              {loading ? 'Searching...' : 'Search Products'}
            </Text>
          </Pressable>
        </View>

        {/* Results */}
        {searched && (
          <View style={styles.resultsSection}>
            <Text style={styles.resultsTitle}>
              {results.length} product{results.length !== 1 ? 's' : ''} found
            </Text>
            {results.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="search-outline" size={48} color={COLORS.borderStrong} />
                <Text style={styles.emptyText}>No products match your search</Text>
              </View>
            ) : (
              <View style={styles.grid}>
                {results.map(p => (
                  <Pressable
                    key={p.id}
                    style={styles.card}
                    onPress={() => router.push(`/(customer)/product/${p.id}`)}
                    testID={`result-${p.id}`}
                  >
                    <Image source={p.image_url} style={styles.cardImg} contentFit="cover" />
                    <Text style={styles.cardTitle} numberOfLines={2}>{p.title}</Text>
                    <Text style={styles.cardSeller} numberOfLines={1}>{p.seller_name}</Text>
                    <Text style={styles.cardPrice}>₹{p.price}</Text>
                  </Pressable>
                ))}
              </View>
            )}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: SPACING.lg, paddingVertical: SPACING.lg },
  title: { fontSize: 20, fontWeight: '700', color: COLORS.onSurface },
  section: { paddingHorizontal: SPACING.lg, marginBottom: SPACING.lg },
  label: { fontWeight: '600', color: COLORS.onSurface, marginBottom: SPACING.sm },
  input: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, fontSize: 15, color: COLORS.onSurface },
  priceRow: { flexDirection: 'row', alignItems: 'flex-end', gap: SPACING.md },
  priceCol: { flex: 1 },
  priceLabel: { fontSize: 12, color: COLORS.muted, marginBottom: SPACING.xs },
  priceInput: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, fontSize: 14, color: COLORS.onSurface },
  priceSeparator: { paddingBottom: SPACING.md },
  separatorText: { color: COLORS.muted, fontSize: 12, fontWeight: '600' },
  sortOptions: { gap: SPACING.sm },
  sortBtn: { paddingVertical: SPACING.md, paddingHorizontal: SPACING.lg, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, alignItems: 'center' },
  sortBtnActive: { backgroundColor: COLORS.brand, borderColor: COLORS.brand },
  sortBtnText: { color: COLORS.onSurface, fontWeight: '600', fontSize: 14 },
  sortBtnTextActive: { color: COLORS.surface },
  searchBtn: { backgroundColor: COLORS.brand, borderRadius: RADIUS.md, paddingVertical: SPACING.lg, alignItems: 'center' },
  searchBtnText: { color: COLORS.surface, fontWeight: '700', fontSize: 16 },
  resultsSection: { paddingHorizontal: SPACING.lg, marginTop: SPACING.lg },
  resultsTitle: { fontSize: 16, fontWeight: '700', color: COLORS.onSurface, marginBottom: SPACING.md },
  empty: { alignItems: 'center', paddingVertical: SPACING.xxl },
  emptyText: { color: COLORS.muted, marginTop: SPACING.md },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: SPACING.md },
  card: { width: '47%', marginBottom: SPACING.lg },
  cardImg: { width: '100%', height: 140, borderRadius: RADIUS.md, backgroundColor: COLORS.surfaceSecondary },
  cardTitle: { fontWeight: '600', color: COLORS.onSurface, marginTop: SPACING.sm, fontSize: 13 },
  cardSeller: { color: COLORS.muted, fontSize: 11, marginTop: 2 },
  cardPrice: { color: COLORS.brand, fontWeight: '700', marginTop: SPACING.xs, fontSize: 14 },
});
