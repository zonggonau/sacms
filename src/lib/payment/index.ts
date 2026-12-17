import { registerPaymentProvider, getPaymentProvider, getAvailableProviders } from "./provider"
import { MidtransProvider } from "./midtrans"
import { MockPaymentProvider } from "./mock"
import { isMockAllowed } from "../dev-mode"

export type { PaymentProvider, CreatePaymentRequest, CreatePaymentResult, VerifyWebhookRequest, VerifyWebhookResult, TransactionStatusResult } from "./provider"
export { getPaymentProvider, getAvailableProviders }
export { __mockMarkTransactionPaid } from "./mock"

// ==================== AUTO-REGISTER PROVIDERS ====================
//
// This module-level registration runs once at import time, so it can only
// see synchronous, already-loaded config (env vars) — not the async,
// DB-backed Platform Settings that getResolvedMidtransConfig() also checks.
// A server key set only via the admin Settings UI (not the environment)
// still works correctly at call time against the real provider, but this
// startup check only has the env var to decide whether to register the
// real provider or fall back to the mock.

// Explicit opt-in ONLY: PAYMENT_PROVIDER=mock forces the in-memory mock
// outside production (e.g. offline local dev or E2E test runs).
// Otherwise ALWAYS register the real MidtransProvider under "midtrans" so
// environments configured via DB Platform Settings (staging, preview, prod)
// never silently register MockPaymentProvider (which accepts signature_key="mock").
const forceMock =
  process.env.PAYMENT_PROVIDER === "mock" && isMockAllowed("midtrans", false)

if (forceMock) {
  console.warn("[payment] PAYMENT_PROVIDER=mock — using the mock payment provider (dev/test only).")
  registerPaymentProvider(new MockPaymentProvider("midtrans"))
  registerPaymentProvider(new MockPaymentProvider("mock"))
} else {
  registerPaymentProvider(new MidtransProvider())
}
