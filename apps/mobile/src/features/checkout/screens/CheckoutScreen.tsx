import { breakupView, cashLabel, findOfferedSlot, formatInr, snapshotFromBreakup, type FulfilmentMethod } from '@belzo/shared';
import { usePreventRemove } from '@react-navigation/native';
import { useQueryClient } from '@tanstack/react-query';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useInsets } from '@/lib/use-bottom-inset';

import { toApiError, userMessage } from '@/api/errors';
import { qk } from '@/api/query-keys';
import { useAddresses } from '@/features/addresses/hooks';
import { useCart } from '@/features/cart/hooks';
import { getPaymentAdapter } from '@/features/payments/registry';
import { trackBeginCheckout } from '@/features/tracking/track';
import type { RootScreenProps } from '@/navigation/types';
import { useCheckoutDraft } from '@/store/checkout-draft';
import { useSessionStore } from '@/store/session';
import { env } from '@/config/env';
import { theme } from '@/theme';
import { addressLines, Button, EmptyState, ErrorState, RadioRow, Screen } from '@/ui';
import { useToast } from '@/ui/Toast';

import { cancelOrder, placeOrder } from '../api';
import {
  availableMethods,
  resolveMethod,
  selectCheckoutAddress,
  type CheckoutMethod,
} from '../checkout-selection';
import { computeFingerprint, getOrCreateAttempt, settleAttempt } from '../checkout-attempt';
import { handlePaymentOutcome } from '../payment-outcome';
import { PickupSelector } from '../components/PickupSelector';
import { useDeliveryEstimateLine, usePickupInfo, usePreview } from '../hooks';

type ConfirmationParams = {
  orderId: string;
  provider: string;
  notice?: 'payment_unavailable' | 'payment_unavailable_cancel_failed' | 'payment_incomplete';
};

const AMBIGUOUS_COPY =
  "We couldn't confirm your order. Check your connection and tap Place order again — you won't be charged twice.";

/** Checkout (design §6.6, §11): address, payment method, preview, idempotent place, payment adapter. */
export function CheckoutScreen({ navigation, route }: RootScreenProps<'Checkout'>) {
  const insets = useInsets();
  const queryClient = useQueryClient();
  const toast = useToast();
  const customer = useSessionStore((s) => s.customer);

  const addressesQuery = useAddresses();
  const cart = useCart();
  const couponCode = useCheckoutDraft((s) => s.couponCode);
  const setCouponCode = useCheckoutDraft((s) => s.setCouponCode);

  const addresses = addressesQuery.data ?? [];
  const address = selectCheckoutAddress(addresses, route.params?.addressId);

  // The customer's own choice; until they choose, online payment (UPI) is the default when it is offered.
  const [chosenMethod, setMethod] = useState<CheckoutMethod | null>(null);
  // Self pickup (optional): collect the order from the shop instead of home delivery.
  const [wantedFulfilment, setFulfilment] = useState<FulfilmentMethod>('delivery');
  const [chosenSlot, setSlotStart] = useState('');
  const [placing, setPlacing] = useState(false);
  // Where to go once the order is placed. Set together with placing=false; see the effect below.
  const [nextRoute, setNextRoute] = useState<ConfirmationParams | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pickupQuery = usePickupInfo();
  const deliveryTime = useDeliveryEstimateLine();
  const pickupInfo = pickupQuery.data ?? null;
  const pickupOffered = Boolean(pickupInfo?.enabled && (pickupInfo.days?.length ?? 0) > 0);
  // If the shop switched pickup off, the choice falls back to home delivery; a slot that is no longer on offer
  // counts as not chosen (the customer is asked again).
  const fulfilment: FulfilmentMethod = wantedFulfilment === 'pickup' && pickupOffered ? 'pickup' : 'delivery';
  const pickupMode = fulfilment === 'pickup';
  const slotStart = chosenSlot && pickupInfo && findOfferedSlot(pickupInfo.days ?? [], chosenSlot) ? chosenSlot : '';

  // The first preview is asked for the method the customer chose, or online. It also tells which methods the shop
  // offers; when the method in force turns out to be a different one (online is not offered, so Cash on Delivery),
  // a second preview is asked for it, because Cash on Delivery can carry a fee.
  const probeMethod: CheckoutMethod = chosenMethod ?? 'upi';
  const probe = usePreview(address?.id ?? null, couponCode, probeMethod, fulfilment);

  // Pay-online is offered when the server has a live gateway (or the build flag forces it on).
  const onlineOffered = env.onlinePaymentEnabled || probe.data?.onlinePayment === true;
  const methods = probe.data ? availableMethods(probe.data.codEnabled, onlineOffered) : [];
  const method = resolveMethod(chosenMethod, methods);
  const second = usePreview(address?.id ?? null, couponCode, method === probeMethod ? null : method, fulfilment);
  const preview = method === probeMethod ? probe : second;

  usePreventRemove(placing, () => {
    toast.show({ message: 'Placing your order…', tone: 'info' });
  });

  // Leaving the page is blocked while an order is being placed (so a back press cannot drop a payment half way).
  // The move to the confirmation page must therefore happen AFTER `placing` has turned false and that has been
  // applied. Doing it straight away was refused by the block itself: the order was created but the customer
  // stayed here with "Placing your order…" and no confirmation.
  useEffect(() => {
    if (!nextRoute || placing) return;
    navigation.reset({ index: 1, routes: [{ name: 'Main' }, { name: 'OrderConfirmation', params: nextRoute }] });
  }, [nextRoute, placing, navigation]);
  const activeLines = (cart.data?.items ?? []).filter((l) => !l.savedForLater);
  // Ad trackers: begin_checkout once per visit, when the cart lines first load.
  const beganCheckout = useRef(false);
  useEffect(() => {
    if (beganCheckout.current || activeLines.length === 0) return;
    beganCheckout.current = true;
    trackBeginCheckout(activeLines.map((l) => ({ id: l.variantId, name: l.title, price: l.unitPrice, quantity: l.quantity })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeLines.length]);

  function resetToConfirmation(params: ConfirmationParams) {
    setPlacing(false);
    setNextRoute(params);
  }

  async function place() {
    if (!address) return;
    setErrorMsg(null);
    setPlacing(true);
    try {
      const fingerprint = await computeFingerprint({
        addressId: address.id,
        paymentMethod: method,
        couponCode,
        lines: activeLines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
        fulfilment,
        pickupSlotStart: pickupMode ? slotStart : null,
      });
      const key = await getOrCreateAttempt(fingerprint);

      let result;
      try {
        result = await placeOrder(key, {
          addressId: address.id,
          paymentMethod: method,
          couponCode: couponCode ?? undefined,
          fulfilment,
          pickupSlotStart: pickupMode ? slotStart : undefined,
        });
      } catch (e) {
        const err = toApiError(e);
        const ambiguous = err.kind === 'network' || err.kind === 'timeout' || (err.kind === 'http' && err.status >= 500);
        if (ambiguous) {
          setErrorMsg(AMBIGUOUS_COPY); // keep the key for a safe retry
          return;
        }
        await settleAttempt('definitive');
        // The pickup time may have just gone by: show the fresh list so the customer can choose again.
        if (pickupMode) void pickupQuery.refetch();
        setErrorMsg(userMessage(err) || 'Could not place the order.');
        return;
      }

      await settleAttempt('definitive');
      void queryClient.invalidateQueries({ queryKey: qk.cart('customer') });
      void queryClient.invalidateQueries({ queryKey: qk.orders });
      setCouponCode(null);

      if (result.payment.provider === 'cod') {
        resetToConfirmation({ orderId: result.orderId, provider: 'cod' });
        return;
      }
      const adapter = getPaymentAdapter(result.payment.provider);
      const outcome = await adapter.pay({
        orderId: result.orderId,
        amount: result.payment.amount,
        clientConfig: result.payment.clientConfig,
        prefill: { name: customer?.name, contact: customer?.phone ?? undefined, email: customer?.email ?? undefined },
      });
      const params = await handlePaymentOutcome(outcome, {
        orderId: result.orderId,
        provider: result.payment.provider,
        cancelOrder,
      });
      resetToConfirmation(params);
    } finally {
      setPlacing(false);
    }
  }

  if (addressesQuery.isLoading) {
    return (
      <Screen padded>
        <Text style={styles.muted}>Loading…</Text>
      </Screen>
    );
  }
  if (addresses.length === 0) {
    return (
      <Screen scroll padded>
        {pickupOffered && pickupInfo ? (
          <PickupSelector info={pickupInfo} fulfilment={fulfilment} onFulfilment={setFulfilment} slotStart={slotStart} onSlot={setSlotStart} deliveryPrice="" deliveryTime={deliveryTime} />
        ) : null}
        <EmptyState
          icon="map-marker-plus-outline"
          title={pickupMode ? 'Add your address' : 'Add a delivery address'}
          body={pickupMode ? 'We keep an address with your order for the bill.' : 'We need an address to deliver your order.'}
          action={{ label: 'Add address', onPress: () => navigation.navigate('AddressForm', { selectForCheckout: true, pickup: pickupMode }) }}
        />
      </Screen>
    );
  }

  const noMethod = preview.isSuccess && methods.length === 0;
  const view = preview.data ? breakupView(snapshotFromBreakup(preview.data.breakup)) : null;
  const shipping = view ? (view.rows.find((r) => r.key === 'shipping')?.amount ?? 0) : null;
  const canPlace =
    Boolean(address) &&
    methods.length > 0 &&
    preview.isSuccess &&
    // Home delivery needs a PIN code we deliver to; self pickup needs a time slot instead.
    (pickupMode ? slotStart !== '' : Boolean(preview.data?.serviceable)) &&
    !placing &&
    !nextRoute;

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.section}>{pickupMode ? 'Your Address (for the bill)' : 'Delivery Address'}</Text>
        {address ? (
          <View style={styles.card}>
            <View style={styles.addrRow}>
              <MaterialCommunityIcons name="account-outline" size={22} color={theme.colors.inkStrong} />
              <View style={styles.addrText}>
                <Text style={styles.addrName}>{address.fullName}</Text>
                {addressLines(address).map((l, i) => (
                  <Text key={i} style={styles.addrLine}>
                    {l}
                  </Text>
                ))}
                <Text style={styles.addrLine}>{address.phone}</Text>
              </View>
              <Pressable
                onPress={() => navigation.navigate('Addresses', { selectForCheckout: true, pickup: pickupMode })}
                accessibilityRole="button"
                accessibilityLabel="Change delivery address"
                hitSlop={8}
              >
                <Text style={styles.edit}>Edit</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {!pickupMode && preview.data && !preview.data.serviceable && address ? (
          <Text style={styles.banner} testID="checkout-not-serviceable">
            {`Sorry, we don't deliver to PIN code ${address.pincode} yet. Tap Edit to choose or add an address with a PIN code we deliver to.`}
          </Text>
        ) : null}
        <Text style={styles.section}>Delivery Method</Text>
        {pickupOffered && pickupInfo ? (
          <PickupSelector
            info={pickupInfo}
            fulfilment={fulfilment}
            onFulfilment={setFulfilment}
            slotStart={slotStart}
            onSlot={setSlotStart}
            deliveryTime={deliveryTime}
            deliveryPrice={pickupMode || shipping === null ? '' : shipping === 0 ? 'Free' : formatInr(shipping)}
          />
        ) : (
          <View style={[styles.card, styles.methodCard]}>
            <View style={styles.radioOn}>
              <View style={styles.radioDot} />
            </View>
            <View style={styles.addrText}>
              <Text style={styles.methodTitle}>Standard Delivery</Text>
              <Text style={styles.addrLine}>{deliveryTime}</Text>
            </View>
            <Text style={styles.methodPrice}>
              {shipping === null ? '' : shipping === 0 ? 'Free' : formatInr(shipping)}
            </Text>
          </View>
        )}

        <Text style={styles.section}>Payment Method</Text>
        {noMethod ? (
          <Text style={styles.banner}>No payment method is available right now. Please try again later.</Text>
        ) : (
          <View style={[styles.card, styles.methods]}>
            {methods.includes('upi') ? (
              <RadioRow
                label="UPI / Card / Net Banking"
                description="Pay online securely"
                selected={method === 'upi'}
                onPress={() => setMethod('upi')}
              />
            ) : null}
            {methods.includes('cod') ? (
              <RadioRow
                label={cashLabel(fulfilment)}
                description={pickupMode ? 'Pay with cash or UPI at the shop when you collect it' : 'Pay when your order arrives'}
                selected={method === 'cod'}
                onPress={() => setMethod('cod')}
              />
            ) : null}
          </View>
        )}

        {preview.isError ? <ErrorState error={preview.error} onRetry={() => void preview.refetch()} /> : null}


        {view ? (
          <View style={styles.summary}>
            <Text style={styles.section}>Price details</Text>
            {view.rows.map((r) => (
              <View key={r.key} style={styles.row}>
                <Text style={styles.rowLabel}>{r.label}</Text>
                <Text style={styles.rowValue}>{r.amount < 0 ? `-${formatInr(-r.amount)}` : r.amount === 0 && r.key === 'shipping' ? 'FREE' : formatInr(r.amount)}</Text>
              </View>
            ))}
            <View style={[styles.row, styles.totalRow]}>
              <Text style={styles.totalLabel}>Total</Text>
              <Text style={styles.totalValue}>{formatInr(view.grandTotal)}</Text>
            </View>
            {view.gstNote ? <Text style={styles.gst}>{view.gstNote.label} {formatInr(view.gstNote.amount)}</Text> : null}
          </View>
        ) : null}

        {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + theme.spacing.sm }]}>
        <Button
          title={method === 'cod' ? 'Place Order' : 'Pay & Place Order'}
          fullWidth
          loading={placing}
          disabled={!canPlace}
          onPress={place}
          testID="place-order"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.bg },
  body: { padding: theme.spacing.lg, gap: theme.spacing.sm },
  muted: { ...theme.typography.body, color: theme.colors.muted },
  section: { fontSize: 16, lineHeight: 22, fontWeight: '800', color: theme.colors.inkStrong, marginTop: theme.spacing.md },
  // The Price details heading sits inside the summary card, which already has its own padding.
  methods: { paddingVertical: theme.spacing.xs },
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
    padding: theme.spacing.md,
    shadowColor: '#0f172a',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  addrRow: { flexDirection: 'row', alignItems: 'flex-start', gap: theme.spacing.md },
  addrText: { flex: 1, gap: 2 },
  addrName: { ...theme.typography.body, color: theme.colors.inkStrong, fontWeight: '800' },
  addrLine: { ...theme.typography.caption, color: theme.colors.muted },
  edit: { ...theme.typography.body, color: theme.colors.primaryStrong, fontWeight: '800' },
  methodCard: { flexDirection: 'row', alignItems: 'center', gap: theme.spacing.md },
  methodTitle: { ...theme.typography.body, color: theme.colors.inkStrong, fontWeight: '700' },
  methodPrice: { ...theme.typography.body, color: theme.colors.brandStrong, fontWeight: '800' },
  radioOn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: theme.colors.primaryStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: theme.colors.primaryStrong },
  banner: { ...theme.typography.body, color: theme.colors.danger, backgroundColor: theme.colors.surface, padding: theme.spacing.md, borderRadius: theme.radius.md },
  summary: {
    marginTop: theme.spacing.md,
    gap: theme.spacing.xs,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: theme.colors.border,
    padding: theme.spacing.lg,
    shadowColor: '#0f172a',
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
    elevation: 2,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  rowLabel: { ...theme.typography.body, color: theme.colors.muted },
  rowValue: { ...theme.typography.body, color: theme.colors.ink },
  totalRow: { borderTopWidth: 1, borderTopColor: theme.colors.border, paddingTop: theme.spacing.sm, marginTop: theme.spacing.xs },
  totalLabel: { ...theme.typography.title, color: theme.colors.inkStrong },
  totalValue: { ...theme.typography.title, color: theme.colors.inkStrong, fontWeight: '700' },
  gst: { ...theme.typography.caption, color: theme.colors.muted },
  error: { ...theme.typography.body, color: theme.colors.danger, marginTop: theme.spacing.md },
  footer: {
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.md,
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    shadowColor: '#0f172a',
    shadowOpacity: 0.1,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: -3 },
    elevation: 14,
  },
});
