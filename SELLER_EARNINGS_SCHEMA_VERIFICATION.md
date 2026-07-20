# Seller Earnings Endpoint — API Schema Verification & Fix

## Verified Schema Match

### Frontend Expected Schema (app/(seller)/earnings.tsx)
```typescript
interface Earnings {
  total_revenue: number;           // ✓ Total earnings for seller
  this_month: number;              // ✓ Revenue for current calendar month
  delivered_revenue: number;       // ✓ Revenue from delivered orders only
  pending_payout: number;          // ✓ Pending payout amount
  orders_count: number;            // ✓ Number of orders containing seller items
  avg_order_value: number;         // ✓ Average order value
  revenue_by_day: [                // ✓ Last 30 days breakdown
    { date: string; revenue: number }
  ]
}
```

### Backend API Response (backend/server.py - lines 1959+)
**Now returns**:
```python
{
  "total_revenue": float,          # ✓ Sum of all seller's item line_totals
  "this_month": float,             # ✓ Seller's current month revenue
  "delivered_revenue": float,      # ✓ Revenue from status=delivered orders
  "pending_payout": float,         # ✓ Sum of pending payouts from db.payouts
  "orders_count": int,             # ✓ Count of orders with seller items
  "avg_order_value": float,        # ✓ total_revenue / orders_count
  "revenue_by_day": [              # ✓ Exactly 30 days (with 0s for empty days)
    { "date": "YYYY-MM-DD", "revenue": float }
  ]
}
```

## Frontend Parsing Verification

### State Initialization
✓ **Initialized with safe defaults** (not null):
```typescript
const [d, setD] = useState<Earnings>({
  total_revenue: 0,
  this_month: 0,
  delivered_revenue: 0,
  pending_payout: 0,
  orders_count: 0,
  avg_order_value: 0,
  revenue_by_day: [],
});
```

### Safe Response Parsing
✓ **All fields coerced with fallbacks**:
```typescript
const res = await apiFetch(token, '/api/seller/earnings');
setD({
  total_revenue: res?.total_revenue ?? 0,
  this_month: res?.this_month ?? 0,
  delivered_revenue: res?.delivered_revenue ?? 0,
  pending_payout: res?.pending_payout ?? 0,
  orders_count: res?.orders_count ?? 0,
  avg_order_value: res?.avg_order_value ?? 0,
  revenue_by_day: Array.isArray(res?.revenue_by_day) ? res.revenue_by_day : [],
});
```

### Safe Data Access
✓ **All map/access operations protected**:
- Chart: `d.revenue_by_day.map(...)` ← always an array
- Max revenue: `d.revenue_by_day.length ? Math.max(...) : 1` ← guarded
- Date access: `d.revenue_by_day[0]?.date ?? ''` ← optional chaining + fallback
- Last date: `d.revenue_by_day.length ? d.revenue_by_day[...].date : ''` ← conditional

## Backend Endpoint Implementation

### Calculation Logic
1. **Query** all orders with status in [placed, shipped, delivered]
2. **Filter** for seller items (item.seller_id === user.id)
3. **Calculate**:
   - `total_revenue` = sum of seller's item.line_total across all orders
   - `this_month` = seller's item revenue where order.created_at >= month_start
   - `delivered_revenue` = seller's item revenue from delivered orders only
   - `pending_payout` = sum from db.payouts where status="pending"
   - `orders_count` = count of distinct orders containing seller items
   - `avg_order_value` = total_revenue / orders_count (or 0 if no orders)
   - `revenue_by_day` = 30-day breakdown (including 0s for empty days)

### Error Handling
✓ Role check: 403 if user.role ≠ "seller"
✓ Empty results: returns all zeros + empty array (no crashes)
✓ Invalid dates: falls back to now() if parsing fails

## Testing

### Mock Data Test ✓
- Created `/app/backend/test_seller_earnings.py`
- Verified logic with 3 mock orders (delivered, shipped, placed)
- Confirmed calculation: 3500 total, 1000 delivered, 1500 pending, 3 orders, 1166.67 AOV
- Confirmed 30-day array generation

### Live Testing (Next Steps)
1. Start backend/frontend dev server
2. Seller login → navigate to Earnings tab
3. Verify:
   - **Empty data**: Shows 0s, empty chart (no crashes)
   - **Mock data**: Displays correct KPIs + bar chart
   - **Real data**: Shows accurate seller-specific metrics
4. No "Cannot read properties of undefined (reading 'map')" errors

## Summary

| Item | Status | Notes |
|------|--------|-------|
| Frontend TypeScript Interface | ✓ Fixed | Matches updated backend schema |
| Frontend State Initialization | ✓ Fixed | Uses safe defaults (not null) |
| Frontend Response Parsing | ✓ Fixed | Coerces arrays, adds fallbacks |
| Frontend Safe Access | ✓ Fixed | Guards all map/array operations |
| Backend Endpoint Response | ✓ Fixed | Now returns complete schema per PRD |
| Backend Calculations | ✓ Verified | Logic tested with mock data |
| Schema Match | ✓ Verified | Frontend & backend fully aligned |
| No Undefined Errors | ✓ Expected | `revenue_by_day` always array |

