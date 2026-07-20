import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, ActivityIndicator, TextInput, Modal, Alert } from 'react-native';
import { Image } from 'expo-image';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAuth, apiFetch } from '@/src/auth/AuthContext';
import { COLORS, SPACING, RADIUS } from '@/src/theme';

export default function ProductDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { token } = useAuth();
  const router = useRouter();
  const [p, setP] = useState<any>(null);
  const [reviews, setReviews] = useState<any>({ reviews: [], avg_rating: 0 });
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState(false);
  const [inWishlist, setInWishlist] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  useEffect(() => {
    Promise.all([
      apiFetch(token, `/api/products/${id}`).then(setP),
      apiFetch(token, `/api/products/${id}/reviews`).then(setReviews),
    ]).catch(() => {});
  }, [id, token]);

  const addToCart = async () => {
    setBusy(true);
    try {
      await apiFetch(token, '/api/cart/add', { method: 'POST', body: JSON.stringify({ product_id: id, qty: 1 }) });
      setAdded(true);
      setTimeout(() => setAdded(false), 1500);
    } catch {} finally { setBusy(false); }
  };

  const toggleWishlist = async () => {
    try {
      if (inWishlist) {
        await apiFetch(token, '/api/wishlist/remove', { method: 'POST', body: JSON.stringify({ product_id: id }) });
      } else {
        await apiFetch(token, '/api/wishlist/add', { method: 'POST', body: JSON.stringify({ product_id: id }) });
      }
      setInWishlist(!inWishlist);
    } catch (e) { console.error(e); }
  };

  const submitReview = async () => {
    if (!reviewComment.trim()) { Alert.alert('Missing comment', 'Please add a comment'); return; }
    setReviewSubmitting(true);
    try {
      await apiFetch(token, `/api/products/${id}/reviews`, {
        method: 'POST',
        body: JSON.stringify({ rating: reviewRating, comment: reviewComment }),
      });
      setShowReviewModal(false);
      setReviewComment('');
      setReviewRating(5);
      // Reload reviews
      const updated = await apiFetch(token, `/api/products/${id}/reviews`);
      setReviews(updated);
      Alert.alert('Success', 'Review posted! +10 Coins awarded');
    } catch (e: any) {
      Alert.alert('Review failed', e.message || 'Failed to post review');
    } finally { setReviewSubmitting(false); }
  };

  const buyNow = async () => {
    await addToCart();
    router.push('/(customer)/cart');
  };

  if (!p) return <SafeAreaView style={styles.safe}><ActivityIndicator color={COLORS.brand} style={{ marginTop: 40 }} /></SafeAreaView>;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} style={styles.iconBtn} testID="pd-back"><Ionicons name="chevron-back" size={22} color={COLORS.onSurface} /></Pressable>
        <Pressable onPress={toggleWishlist} style={[styles.iconBtn, inWishlist && { backgroundColor: COLORS.brandLight }]} testID="pd-wishlist">
          <Ionicons name={inWishlist ? 'heart' : 'heart-outline'} size={22} color={inWishlist ? COLORS.brand : COLORS.onSurface} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: 120 }}>
        <Image source={p.image_url} style={styles.hero} contentFit="cover" />
        <View style={styles.body}>
          <Text style={styles.title}>{p.title}</Text>
          <Text style={styles.seller}>Sold by {p.seller_name}</Text>
          <Text style={styles.price}>₹{p.price}</Text>
          <View style={styles.stockRow}><Ionicons name="checkmark-circle" size={16} color={COLORS.success} /><Text style={styles.stock}>In stock ({p.stock} available)</Text></View>
          <Text style={styles.sectionTitle}>Description</Text>
          <Text style={styles.desc}>{p.description}</Text>

          {/* Reviews Section */}
          <View style={styles.reviewsSection}>
            <View style={styles.reviewsHeader}>
              <Text style={styles.sectionTitle}>Reviews</Text>
              <View style={styles.ratingBadge}>
                <Ionicons name="star" size={14} color={COLORS.warning} />
                <Text style={styles.ratingText}>{reviews.avg_rating.toFixed(1)}</Text>
                <Text style={styles.ratingCount}>({reviews.total_reviews})</Text>
              </View>
            </View>
            
            <Pressable style={styles.reviewBtn} onPress={() => setShowReviewModal(true)} testID="write-review">
              <Ionicons name="pencil" size={16} color={COLORS.brand} />
              <Text style={styles.reviewBtnText}>Write a Review</Text>
            </Pressable>

            {reviews.reviews && reviews.reviews.length > 0 ? (
              reviews.reviews.slice(0, 5).map((r: any, idx: number) => (
                <View key={idx} style={styles.reviewItem}>
                  <View style={styles.reviewHeader}>
                    <Text style={styles.reviewerName}>{r.user_name}</Text>
                    <View style={styles.stars}>
                      {[...Array(5)].map((_, i) => (
                        <Ionicons
                          key={i}
                          name={i < r.rating ? 'star' : 'star-outline'}
                          size={14}
                          color={COLORS.warning}
                        />
                      ))}
                    </View>
                  </View>
                  <Text style={styles.reviewComment}>{r.comment}</Text>
                </View>
              ))
            ) : (
              <Text style={styles.noReviews}>No reviews yet. Be the first!</Text>
            )}
          </View>
        </View>
      </ScrollView>
      
      {/* Review Modal */}
      <Modal visible={showReviewModal} transparent animationType="slide">
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Write a Review</Text>
              <Pressable onPress={() => setShowReviewModal(false)}>
                <Ionicons name="close" size={24} color={COLORS.onSurface} />
              </Pressable>
            </View>

            <View style={styles.ratingSelector}>
              <Text style={styles.ratingLabel}>Rating</Text>
              <View style={styles.starRow}>
                {[1, 2, 3, 4, 5].map(r => (
                  <Pressable key={r} onPress={() => setReviewRating(r)}>
                    <Ionicons name={r <= reviewRating ? 'star' : 'star-outline'} size={32} color={COLORS.warning} />
                  </Pressable>
                ))}
              </View>
            </View>

            <View style={styles.commentBox}>
              <Text style={styles.ratingLabel}>Your Comment</Text>
              <TextInput
                style={styles.commentInput}
                placeholder="Share your thoughts..."
                value={reviewComment}
                onChangeText={setReviewComment}
                multiline
                numberOfLines={4}
                placeholderTextColor={COLORS.muted}
              />
            </View>

            <Pressable
              style={styles.submitBtn}
              onPress={submitReview}
              disabled={reviewSubmitting}
              testID="submit-review"
            >
              <Text style={styles.submitBtnText}>{reviewSubmitting ? 'Posting...' : 'Post Review'}</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </Modal>

      <View style={styles.stickyBar}>
        <Pressable testID="add-to-cart" style={[styles.cartBtn]} onPress={addToCart} disabled={busy}>
          <Ionicons name="cart-outline" size={20} color={COLORS.brand} />
          <Text style={styles.cartBtnText}>{added ? 'Added ✓' : 'Add to Cart'}</Text>
        </Pressable>
        <Pressable testID="buy-now" style={styles.buyBtn} onPress={buyNow} disabled={busy}>
          <Text style={styles.buyBtnText}>Buy Now</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.surface },
  topBar: { position: 'absolute', top: 50, left: SPACING.lg, right: SPACING.lg, zIndex: 5, flexDirection: 'row', justifyContent: 'space-between' },
  iconBtn: { width: 40, height: 40, borderRadius: RADIUS.pill, backgroundColor: COLORS.surface, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 6, elevation: 2 },
  hero: { width: '100%', height: 360, backgroundColor: COLORS.surfaceSecondary },
  body: { padding: SPACING.lg },
  title: { fontSize: 22, fontWeight: '700', color: COLORS.onSurface },
  seller: { color: COLORS.muted, marginTop: SPACING.xs },
  price: { fontSize: 26, fontWeight: '800', color: COLORS.brand, marginTop: SPACING.md },
  stockRow: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, marginTop: SPACING.sm },
  stock: { color: COLORS.success, fontSize: 13 },
  sectionTitle: { fontWeight: '700', fontSize: 15, marginTop: SPACING.xl, color: COLORS.onSurface },
  desc: { color: COLORS.onSurfaceSecondary, marginTop: SPACING.sm, lineHeight: 22 },
  reviewsSection: { marginTop: SPACING.xl, borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: SPACING.lg },
  reviewsHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.md },
  ratingBadge: { flexDirection: 'row', alignItems: 'center', gap: SPACING.xs, backgroundColor: COLORS.surfaceSecondary, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, borderRadius: RADIUS.pill },
  ratingText: { fontWeight: '700', color: COLORS.onSurface, fontSize: 14 },
  ratingCount: { color: COLORS.muted, fontSize: 12 },
  reviewBtn: { flexDirection: 'row', gap: SPACING.sm, paddingHorizontal: SPACING.md, paddingVertical: SPACING.sm, borderWidth: 1, borderColor: COLORS.brand, borderRadius: RADIUS.md, alignItems: 'center', marginBottom: SPACING.md },
  reviewBtnText: { color: COLORS.brand, fontWeight: '600', fontSize: 14 },
  reviewItem: { marginBottom: SPACING.md, paddingBottom: SPACING.md, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  reviewHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.sm },
  reviewerName: { fontWeight: '600', color: COLORS.onSurface },
  stars: { flexDirection: 'row', gap: SPACING.xs },
  reviewComment: { color: COLORS.onSurfaceSecondary, lineHeight: 20 },
  noReviews: { color: COLORS.muted, textAlign: 'center', paddingVertical: SPACING.lg },
  stickyBar: { position: 'absolute', bottom: 0, left: 0, right: 0, padding: SPACING.lg, backgroundColor: COLORS.surface, borderTopWidth: 1, borderTopColor: COLORS.border, flexDirection: 'row', gap: SPACING.md },
  cartBtn: { flex: 1, flexDirection: 'row', gap: SPACING.sm, borderWidth: 1.5, borderColor: COLORS.brand, borderRadius: RADIUS.md, paddingVertical: SPACING.md, alignItems: 'center', justifyContent: 'center' },
  cartBtnText: { color: COLORS.brand, fontWeight: '700' },
  buyBtn: { flex: 1, backgroundColor: COLORS.brand, borderRadius: RADIUS.md, paddingVertical: SPACING.md, alignItems: 'center', justifyContent: 'center' },
  buyBtnText: { color: COLORS.surface, fontWeight: '700' },
  modalContainer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: COLORS.surface, borderTopLeftRadius: RADIUS.lg, borderTopRightRadius: RADIUS.lg, padding: SPACING.lg, maxHeight: '80%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: SPACING.lg },
  modalTitle: { fontSize: 18, fontWeight: '700', color: COLORS.onSurface },
  ratingSelector: { marginBottom: SPACING.lg },
  ratingLabel: { fontWeight: '600', color: COLORS.onSurface, marginBottom: SPACING.md },
  starRow: { flexDirection: 'row', gap: SPACING.lg },
  commentBox: { marginBottom: SPACING.lg },
  commentInput: { borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: SPACING.md, fontSize: 14, color: COLORS.onSurface, height: 100, textAlignVertical: 'top' },
  submitBtn: { backgroundColor: COLORS.brand, borderRadius: RADIUS.md, paddingVertical: SPACING.lg, alignItems: 'center' },
  submitBtnText: { color: COLORS.surface, fontWeight: '700', fontSize: 16 },
});
