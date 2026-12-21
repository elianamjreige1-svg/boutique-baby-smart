# Original price
- [x] Store original prices with admin-only access.
- [x] Add the column beside product actions and require it on new products.
- [x] Verify saving, editing, and shopper privacy.
- [x] Meta Pixel (PageView, ViewContent, AddToCart, InitiateCheckout, AddPaymentInfo, Purchase)

# Regional cookie consent
- [x] Add separate analytics and advertising choices, permanent settings and privacy policy.
- [x] Gate Meta loading/events and revoke tracking on refusal and Global Privacy Control.
- [ ] Verify regional permission, withdrawal and mobile display.

# Admin In/Out
- [ ] Add private overall income adjustment and expenses, with picked-up order status.
- [ ] Add In/Out navigation, totals, overall income editing and expense editing/deletion.
- [ ] Test status-based income and verify the signed-in flow and privacy.

# Editable balance
- [x] Save an admin-only overall balance adjustment.
- [x] Add the Balance tab with an editable current balance.
- [x] Test automatic income/outcome updates and the signed-in flow.

# Total Stock Value
- [x] Add an admin-only database aggregate using remaining stock and confidential original prices.
- [x] Show Total Stock Value beside the editable balance.
- [x] Verify the displayed total, automatic stock updates and shopper privacy.

# Product sale pricing
- [x] Add optional admin sale prices while keeping confidential costs private.
- [x] Display regular/sale prices and charge current sale prices in cart and checkout.
- [x] Test pricing rules and verify the admin-to-order flow.

# Fast delivery
- [x] Store editable fast delivery fees and per-order delivery choice/fee.
- [x] Add checkout choice and admin settings/order indication.
- [x] Test fees and accounting exclusion; verify real checkout orders and admin indications. Admin fee-edit submission checked with a mocked write to avoid modifying live settings.
- [x] Verify free fast delivery at $100 and the 24–48 hour thank-you message, including after reload; normal delivery timing stays unchanged.

# Full order editing
- [ ] Save order details, product changes and custom totals atomically with stock checks and stale-edit protection.
- [ ] Add an admin order editor and refresh every affected stock/accounting view.
- [ ] Test add/remove/quantity changes, custom totals, failed saves and private access in the running app.

# Order editor layout
- [x] Match the product editor width and prevent horizontal scrolling.
- [x] Verify all fields and actions fit on phone and desktop screens (380–1280px); all 77 tests passed.
