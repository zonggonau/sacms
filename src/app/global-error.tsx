"use client"

import { useEffect } from "react"
import * as Sentry from "@sentry/nextjs"

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    Sentry.captureException(error)
  }, [error])

  return (
    <html lang="id">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: "24px",
          fontFamily: "ui-sans-serif, system-ui, -apple-system, sans-serif",
          colorScheme: "light dark",
          backgroundColor: "Canvas",
          color: "CanvasText",
        }}
      >
        <main style={{ maxWidth: "420px", width: "100%", textAlign: "center" }}>
          <h1 style={{ fontSize: "1.5rem", fontWeight: 700, marginBottom: "8px" }}>
            Terjadi Gangguan Sistem
          </h1>
          <p style={{ fontSize: "0.9375rem", opacity: 0.75, lineHeight: 1.6, marginBottom: "20px" }}>
            Halaman mengalami kesalahan tak terduga. Tim kami telah menerima laporan otomatis untuk menanganinya.
          </p>
          {error.digest && (
            <p
              style={{
                fontSize: "0.75rem",
                fontFamily: "ui-monospace, SFMono-Regular, monospace",
                opacity: 0.7,
                marginBottom: "20px",
                wordBreak: "break-all",
              }}
            >
              Kode Referensi: {error.digest}
            </p>
          )}
          <div style={{ display: "flex", gap: "12px", justifyContent: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                padding: "10px 18px",
                borderRadius: "10px",
                border: "none",
                backgroundColor: "#c93b00",
                color: "#ffffff",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Coba Lagi
            </button>
            <a
              href="/"
              style={{
                padding: "10px 18px",
                borderRadius: "10px",
                border: "1px solid currentColor",
                color: "inherit",
                textDecoration: "none",
                fontWeight: 600,
              }}
            >
              Kembali ke Beranda
            </a>
          </div>
        </main>
      </body>
    </html>
  )
}
