import Midtrans from "midtrans-client"
import { createHash } from "crypto"
import { secureEquals } from "../secure-compare"
import type {
  PaymentProvider,
  CreatePaymentRequest,
  CreatePaymentResult,
  VerifyWebhookRequest,
  VerifyWebhookResult,
  TransactionStatusResult,
} from "./provider"
import { isNonProduction } from "../dev-mode"
import { SNAP_EXPIRY } from "./../billing/payment-window"

/** A network-level failure reaching Midtrans (DNS, timeout, refused) — as
 *  opposed to a 4xx/5xx the API actually returned, which signals a real
 *  integration problem worth surfacing. */
function isConnectionError(err: any): boolean {
  const code = err?.code || err?.cause?.code || ""
  if (["ETIMEDOUT", "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ECONNRESET"].includes(code)) return true
  const msg = String(err?.message || "")
  return /ETIMEDOUT|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET|connection failure|HTTP response not found/i.test(msg)
}

// Midtrans's item_details[].name has a hard 50-character limit. A longer
// name — easy to hit now that plan/addon names come from admin-editable
// tables (src/lib/pricing.ts), not fixed code — makes Midtrans reject the
// whole transaction with "Name is too long", and its gross_amount check
// also fails alongside it (the invalid item is dropped before summing),
// so one bad name surfaces as two confusing error messages. Truncate here,
// the one place every checkout request goes through, rather than trusting
// every caller to keep names short.
const MIDTRANS_ITEM_NAME_MAX = 50
function truncateItemName(name: string): string {
  return name.length <= MIDTRANS_ITEM_NAME_MAX ? name : `${name.slice(0, MIDTRANS_ITEM_NAME_MAX - 1)}…`
}

function mapMidtransStatus(
  transactionStatus: string,
  fraudStatus?: string
): VerifyWebhookResult["status"] {
  if (transactionStatus === "settlement") {
    return "success"
  }
  if (transactionStatus === "capture") {
    // Card payments must pass fraud screening before being treated as paid.
    if (fraudStatus === "deny") return "failed"
    if (fraudStatus === "challenge") return "pending"
    return "success"
  }
  if (
    transactionStatus === "deny" ||
    transactionStatus === "cancel" ||
    transactionStatus === "refund" ||
    transactionStatus === "partial_refund" ||
    transactionStatus === "chargeback" ||
    transactionStatus === "partial_chargeback"
  ) {
    return "cancelled"
  }
  if (transactionStatus === "expire") {
    return "expired"
  }
  if (transactionStatus === "failure") {
    return "failed"
  }
  return "pending"
}

export class MidtransProvider implements PaymentProvider {
  readonly name = "midtrans"

  private async getSnapClient() {
    const { getResolvedMidtransConfig } = await import("../settings")
    const config = await getResolvedMidtransConfig()
    return {
      snap: new Midtrans.Snap({
        isProduction: config.isProduction,
        serverKey: config.serverKey || process.env.MIDTRANS_SERVER_KEY || "",
        clientKey: config.clientKey || process.env.MIDTRANS_CLIENT_KEY || "",
      }),
      config
    }
  }

  async createPayment(req: CreatePaymentRequest): Promise<CreatePaymentResult> {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"
    const { snap } = await this.getSnapClient()

    let transaction: any
    try {
      transaction = await this.createSnapTransaction(snap, req, appUrl)
    } catch (err) {
      // In development/test, if Midtrans is simply unreachable (offline,
      // firewalled, VPN off), transparently fall back to the mock so the
      // checkout flow stays testable. A real API error (bad key, bad
      // request) is NOT caught here — it still surfaces.
      if (isNonProduction() && isConnectionError(err)) {
        console.warn(
          "[payment] Midtrans unreachable in dev — falling back to the mock provider for this checkout:",
          (err as any)?.message,
        )
        const { MockPaymentProvider } = await import("./mock")
        return new MockPaymentProvider("midtrans").createPayment(req)
      }
      throw err
    }

    return {
      token: transaction.token,
      redirectUrl: transaction.redirect_url,
      raw: transaction,
    }
  }

  private async createSnapTransaction(snap: any, req: CreatePaymentRequest, appUrl: string) {
    return snap.createTransaction({
      transaction_details: {
        order_id: req.orderId,
        gross_amount: req.amount,
      },
      customer_details: {
        email: req.customer.email,
        first_name: req.customer.firstName,
        last_name: req.customer.lastName || "",
        phone: req.customer.phone,
      },
      item_details: req.items.map((item) => ({
        id: item.id,
        name: truncateItemName(item.name),
        price: item.price,
        quantity: item.quantity,
      })),
      expiry: SNAP_EXPIRY,
      enabled_payments: [
        "credit_card",
        "gopay",
        "shopeepay",
        "bca_va",
        "mandiri_bill",
        "bri_va",
        "permata_va",
        "bni_va",
        "qris",
        "cimb_clicks",
        "danamon_online",
      ],
      callbacks: {
        finish: req.returnUrl || `${appUrl}/dashboard/payment/success`,
        error: req.cancelUrl || `${appUrl}/dashboard/payment/failed`,
        pending: `${appUrl}/dashboard/payment/pending`,
      },
    })
  }

  async verifyWebhook(req: VerifyWebhookRequest): Promise<VerifyWebhookResult> {
    const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>
    const order_id = typeof body.order_id === "string" ? body.order_id : ""
    const status_code = typeof body.status_code === "string" ? body.status_code : ""
    const gross_amount = typeof body.gross_amount === "string" ? body.gross_amount : ""
    const signature_key = typeof body.signature_key === "string" ? body.signature_key : ""
    const transaction_status = typeof body.transaction_status === "string" ? body.transaction_status : ""
    const payment_type = typeof body.payment_type === "string" ? body.payment_type : undefined
    const transaction_id = typeof body.transaction_id === "string" ? body.transaction_id : undefined
    const transaction_time = typeof body.transaction_time === "string" ? body.transaction_time : undefined
    const fraud_status = typeof body.fraud_status === "string" ? body.fraud_status : undefined
    const currency = typeof body.currency === "string" ? body.currency : undefined

    // Verify signature with dynamic config — fail-closed if serverKey or required fields are missing
    const { getResolvedMidtransConfig } = await import("../settings")
    const config = await getResolvedMidtransConfig()
    const serverKey = (config.serverKey || process.env.MIDTRANS_SERVER_KEY || "").trim()

    let valid = false
    if (!serverKey) {
      console.error("[Midtrans] Rejecting webhook: MIDTRANS_SERVER_KEY is not configured")
    } else if (order_id && status_code && gross_amount && signature_key) {
      const expectedSignature = createHash("sha512")
        .update(order_id + status_code + gross_amount + serverKey)
        .digest("hex")
      valid = secureEquals(expectedSignature, signature_key)
    }

    const parsedGross = Number(gross_amount)

    return {
      valid,
      orderId: order_id,
      status: mapMidtransStatus(transaction_status, fraud_status),
      paymentType: payment_type,
      transactionId: transaction_id,
      transactionTime: transaction_time
        ? new Date(transaction_time)
        : undefined,
      fraudStatus: fraud_status,
      grossAmount: Number.isFinite(parsedGross) ? parsedGross : undefined,
      currency,
      raw: body,
    }
  }

  async getTransactionStatus(
    orderId: string
  ): Promise<TransactionStatusResult> {
    try {
      const { snap } = await this.getSnapClient()
      const result = await snap.transaction.status(orderId)
      return {
        orderId,
        status: mapMidtransStatus(result.transaction_status, result.fraud_status),
        paymentType: result.payment_type,
        transactionId: result.transaction_id,
        raw: result,
      }
    } catch (err: any) {
      // If 404 or "Transaction doesn't exist", the transaction is created on Snap token but not yet paid/processed by user
      if (
        err?.httpStatusCode === '404' || 
        err?.ApiResponse?.status_code === '404' || 
        err?.message?.includes("doesn't exist") || 
        err?.message?.includes('404')
      ) {
        return {
          orderId,
          status: 'pending',
          paymentType: 'unselected',
          transactionId: undefined,
          raw: err?.ApiResponse || { status_message: "Transaction not yet processed" },
        }
      }
      throw err
    }
  }

  async cancelTransaction(orderId: string): Promise<boolean> {
    try {
      const { snap } = await this.getSnapClient()
      await snap.transaction.cancel(orderId)
      return true
    } catch {
      return false
    }
  }

  async refundTransaction(orderId: string): Promise<boolean> {
    try {
      const { snap } = await this.getSnapClient()
      await snap.transaction.refund(orderId)
      return true
    } catch {
      return false
    }
  }
}
