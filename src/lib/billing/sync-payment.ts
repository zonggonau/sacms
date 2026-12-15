import { getPaymentProvider } from "@/lib/payment"
import { applyPaymentOutcome, isPaymentAwaitingFulfillment, type PaymentOutcome } from "./payment-success"

/** Caller must authorize access to this payment before reconciliation. */
export async function syncPaymentStatus(payment: { orderId: string; status: string; fulfillmentStatus: string | null }) {
  if (isPaymentAwaitingFulfillment(payment)) {
    await applyPaymentOutcome(payment.orderId, "success")
    return
  }
  if (payment.status !== "pending" && payment.status !== "expired" && payment.status !== "success") return

  const result = await getPaymentProvider().getTransactionStatus(payment.orderId)
  const raw = result.raw && typeof result.raw === "object" ? (result.raw as Record<string, unknown>) : {}

  // For already-successful payments, only reconcile post-settlement refunds/chargebacks.
  if (payment.status === "success") {
    if (result.status === "refunded" || result.status === "chargeback") {
      await applyPaymentOutcome(payment.orderId, result.status, {
        rawProviderPayload: result.raw,
        paymentType: result.paymentType,
        transactionId: result.transactionId,
        transactionTime: result.transactionTime,
        fraudStatus: result.fraudStatus ?? (typeof raw.fraud_status === "string" ? raw.fraud_status : undefined),
        grossAmount: result.grossAmount ?? null,
        currency: result.currency ?? null,
      })
    }
    return
  }

  // Card capture must explicitly pass fraud screening; "deny" transitions to failed, others stay pending.
  if (raw.transaction_status === "capture" && raw.fraud_status !== "accept" && raw.fraud_status !== "deny") {
    return
  }

  let outcome: PaymentOutcome | null = null
  if (result.status === "success") {
    outcome = "success"
  } else if (result.status === "refunded" || result.status === "chargeback") {
    outcome = result.status
  } else if (
    payment.status !== "expired" &&
    (["failed", "cancelled", "expired"].includes(result.status) ||
      (raw.transaction_status === "capture" && raw.fraud_status === "deny"))
  ) {
    outcome = "failed"
  }

  if (outcome) {
    const fallbackGross = typeof raw.gross_amount === "string" || typeof raw.gross_amount === "number" ? Number(raw.gross_amount) : NaN
    const grossAmount = result.grossAmount ?? (Number.isFinite(fallbackGross) ? fallbackGross : null)
    const currency = result.currency ?? (typeof raw.currency === "string" ? raw.currency : null)
    const paymentTime = result.transactionTime ?? (typeof raw.transaction_time === "string" ? new Date(raw.transaction_time) : null)

    await applyPaymentOutcome(payment.orderId, outcome, {
      rawProviderPayload: result.raw,
      paymentType: result.paymentType,
      transactionId: result.transactionId,
      transactionTime: paymentTime && Number.isFinite(paymentTime.getTime()) ? paymentTime : undefined,
      fraudStatus: result.fraudStatus ?? (typeof raw.fraud_status === "string" ? raw.fraud_status : undefined),
      grossAmount,
      currency,
    })
  }
}
