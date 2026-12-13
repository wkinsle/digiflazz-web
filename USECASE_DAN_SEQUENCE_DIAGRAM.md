# Use Case Diagram & Sequence Diagram — Tomsky Shop (v1.2)

Dokumen ini berisi **Use Case Diagram** lengkap beserta **Sequence Diagram** untuk setiap kata kerja/aksi pada website **Tomsky Shop v1.2**, disesuaikan langsung dengan alur kode aktual di `public/app.js`, `src/app.js`, dan `src/storage.js`.

---

## 1. Use Case Diagram (Keseluruhan Sistem)

```mermaid
flowchart LR
    Guest(["🧑 Guest (Pengunjung)"])
    Buyer(["👤 Buyer (Pembeli)"])
    Admin(["🛡️ Admin Toko"])
    Ext(["🌐 Digiflazz / Payment Gateway"])

    subgraph Sistem["Sistem Web Top-Up Tomsky Shop (v1.2)"]
        UC0(["Melihat Katalog & Daftar Harga"])
        UC1(["Melakukan Registrasi & Login"])
        UC2(["Mengecek ID & Nickname Game"])
        UC3(["Melakukan Checkout & Pembayaran Order"])
        UC4(["Mengisi Saldo & Redeem Gift Card"])
        UC5(["Upgrade Membership"])
        UC6(["Mengelola Produk, Margin & Promo"])
        UC7(["Memverifikasi Bayar & Order Manual"])
    end

    Guest --> UC0
    Guest --> UC1
    Guest --> UC2

    Buyer --> UC0
    Buyer --> UC1
    Buyer --> UC2
    Buyer --> UC3
    Buyer --> UC4
    Buyer --> UC5

    Admin --> UC1
    Admin --> UC5
    Admin --> UC6
    Admin --> UC7

    UC2 --> Ext
    UC3 --> Ext
    UC6 --> Ext
```

---

## 2. Sequence Diagram per Kata Kerja Use Case

### Melihat Katalog & Daftar Harga (`GET /api/store/games` & `/api/price-table`)

```mermaid
sequenceDiagram
    actor G as Guest / Buyer
    participant UI as Frontend (public/app.js)
    participant API as Backend (src/app.js)
    participant DB as PostgreSQL (Prisma)

    G->>UI: Buka Halaman Beranda atau Daftar Harga
    UI->>UI: Tampilkan Cache / Skeleton Shimmer Instan
    UI->>API: GET /api/store/games & GET /api/price-table
    API->>DB: Ambil Game, Product, PricelistCache & AppConfig
    API->>API: Hitung Harga Reguler, Diskon & Harga Tier Membership
    API-->>UI: 200 OK { games, products, tiers }
    UI->>UI: Render Flash Sale, Katalog Game & Tabel Harga
    UI-->>G: Tampilkan Katalog & Perbandingan Harga
```

### UC-01: Melakukan Registrasi & Login (`POST /api/buyer/login` / `google-login`)

```mermaid
sequenceDiagram
    actor B as Buyer
    participant UI as Frontend (public/app.js)
    participant API as Backend (src/app.js)
    participant DB as PostgreSQL (Prisma)

    B->>UI: Masukkan username & password (atau klik Google OAuth)
    UI->>API: POST /api/buyer/login (atau /api/buyer/google-login)
    API->>DB: Cari akun Buyer berdasarkan username / googleId
    alt Akun terkunci (failedLogins >= 5)
        API-->>UI: 429 Too Many Requests (Tunggu beberapa menit)
    else Password / Token Google valid
        API->>API: Verifikasi bcryptjs / Google ID Token & buat JWT
        API->>DB: Reset failedLogins = 0
        API-->>UI: 200 OK { token, buyer }
        UI->>UI: Simpan session token & tampilkan saldo + menu profil
    else Password salah
        API->>DB: Increment failedLogins (+ kunci sementara jika >= 5)
        API-->>UI: 401 Unauthorized
    end
```

---

### UC-02: Mengecek ID & Nickname Game (`POST /api/game/check-id`)

```mermaid
sequenceDiagram
    actor B as Buyer
    participant UI as Frontend (public/app.js)
    participant API as Backend (src/app.js)
    participant DB as GameIdCache (PostgreSQL)
    participant DF as Digiflazz API (via VPS Proxy)

    B->>UI: Isi User ID + Zone ID, klik "Cek Nickname"
    UI->>UI: Cek state.isCheckingGameId & state.checkedIdResults
    alt Sudah ada di cache client
        UI-->>B: Tampilkan nickname instan tanpa request ulang
    else Belum ada di cache client
        UI->>API: POST /api/game/check-id { gameId, userId, zoneId }
        API->>DB: Cek getGameIdCache(gameId, customerNo) & getGameIdCacheBySku(skuUsed, customerNo)
        alt Ditemukan di DB Cache
            API-->>UI: 200 OK { cached: true, nickname }
        else Belum ada di DB Cache
            API->>API: Cek checkIdInFlightMap (deduplikasi request paralel)
            API->>DF: POST /v1/transaction (SKU cek nickname + refId)
            DF-->>API: Status Sukses / Pending / Gagal + Nickname
            opt Status Sukses
                API->>DB: saveGameIdCache(...)
            end
            API-->>UI: 200 OK { valid, nickname, status }
        end
        UI-->>B: Tampilkan hasil nickname di form order
    end
```

---

### UC-03: Melakukan Checkout & Pembayaran Order (`POST /api/transaction`)

```mermaid
sequenceDiagram
    actor B as Buyer
    participant UI as Frontend (public/app.js)
    participant API as Backend (src/app.js)
    participant DB as PostgreSQL (Prisma)
    participant PG as Payment Gateway (ShopeePay / iPaymu)
    participant DF as Digiflazz API

    B->>UI: Pilih produk, isi ID/Server, pilih metode bayar, klik Checkout
    UI->>API: POST /api/transaction { gameId, buyer_sku_code, paymentMethod, promoCode }
    API->>DB: Ambil Product, SiteSetting/AppConfig, & Buyer
    API->>API: Hitung harga, diskon membership, diskon produk, & promo 100% di server
    API->>API: Validasi produk aktif, margin > 0, & allowlist paymentMethod

    alt Metode: SALDO_BUYER (Wallet)
        API->>DB: deductBuyerBalanceIfEnough(buyerId, sellPrice) [Atomic $transaction]
        alt Saldo tidak cukup
            API-->>UI: 400 Saldo tidak cukup
        else Saldo terpotong
            API->>DB: Simpan Transaction (PAID, paidWithWallet=true)
            API->>DF: dispatchOrderToDigiflazzIdempotent(refId)
            alt Digiflazz Gagal
                API->>DB: refundBuyerOrderIfEligible(refId) + AuditLog
                API-->>UI: 200 OK (Status Gagal + dana kembali ke Saldo)
            else Digiflazz Sukses / Pending / Produk Manual
                API-->>UI: 200 OK (Detail transaksi tersanitasi)
            end
        end
    else Metode: IPAYMU
        API->>PG: createIpaymuPayment(refId, sellPrice)
        PG-->>API: paymentUrl & sessionId
        API->>DB: Simpan Transaction (PENDING_PAYMENT)
        API-->>UI: 201 Created { paymentUrl }
    else Metode: QRIS / Transfer Bank Manual
        API->>API: Buat kode unik & generate QRIS dinamis (jika QRIS)
        API->>DB: Simpan Transaction (PENDING_PAYMENT)
        API-->>UI: 201 Created { invoice, total_transfer, qrisString }
    end
```

---

### UC-04: Mengisi Saldo Wallet & Redeem Gift Card (`deposit` & `gift-cards/redeem`)

```mermaid
sequenceDiagram
    actor B as Buyer
    actor A as Admin
    participant UI as Frontend
    participant API as Backend (src/app.js)
    participant DB as PostgreSQL (Prisma)

    rect rgb(24, 34, 56)
        Note over B,DB: Alur A — Isi Saldo Deposit
        B->>UI: Masukkan nominal (>= Rp 5.000) & metode transfer
        UI->>API: POST /api/buyer/deposit
        API->>DB: Simpan Deposit (status: Pending)
        API-->>UI: 200 OK (Instruksi transfer)
        A->>UI: Buka tab Deposit & Verifikasi, klik Approve
        UI->>API: POST /api/admin/deposit/action { action: approve }
        API->>DB: Atomic: Deposit Pending -> Approved & Buyer.balance += amount
        API-->>UI: 200 OK (Saldo buyer bertambah)
    end

    rect rgb(20, 42, 46)
        Note over B,DB: Alur B — Redeem Gift Card
        B->>UI: Masukkan kode Gift Card + centang Turnstile/Captcha
        UI->>API: POST /api/buyer/gift-cards/redeem
        API->>API: Verifikasi Turnstile/Captcha & cek rate-limit 5x gagal
        API->>DB: redeemGiftCardAtomic (Approved -> Redeemed & Buyer.balance += amount)
        API-->>UI: 200 OK (Saldo bertambah sesuai nilai Gift Card)
    end
```

---

### UC-05: Mengajukan Upgrade Membership (`POST /api/buyer/membership/upgrade`)

```mermaid
sequenceDiagram
    actor B as Buyer
    actor A as Admin
    participant UI as Frontend
    participant API as Backend (src/app.js)
    participant DB as PostgreSQL (Prisma)

    B->>UI: Pilih Tier (Tom / TomTom / TomTomTom) & metode bayar
    UI->>API: POST /api/buyer/membership/upgrade { targetTier, paymentMethod }
    API->>DB: Ambil harga tier dari AppConfig & validasi paymentMethod
    alt Metode: SALDO_BUYER
        API->>DB: deductBuyerBalanceIfEnough(buyerId, amount)
        API->>DB: Update Buyer.membershipTier + MembershipRequest (Approved) + AuditLog
        API-->>UI: 200 OK { activated: true, buyer }
    else Metode: Transfer / QRIS
        API->>DB: Simpan MembershipRequest (status: Pending)
        API-->>UI: 200 OK { activated: false, paymentAccount }
        A->>API: POST /api/admin/membership-requests/:id/action { action: approve }
        API->>DB: Update MembershipRequest -> Approved & Buyer.membershipTier
    end
```

---

### UC-06: Mengelola Produk, Margin, Kategori 1/2/3 Input & Promo (Admin)

```mermaid
sequenceDiagram
    actor A as Admin
    participant UI as Admin Dashboard (public/app.js)
    participant API as Backend (src/app.js)
    participant DB as PostgreSQL (Prisma)
    participant DF as Digiflazz API

    alt Sinkronisasi Pricelist Digiflazz
        A->>UI: Klik "Sync Digiflazz"
        UI->>API: POST /api/price-list
        API->>DF: POST /v1/price-list (via Proxy)
        DF-->>API: Daftar SKU & harga modal terbaru
        API->>DB: Simpan cache pricelist & sinkronkan produk DIGIFLAZZ (abaikan MANUAL)
        API-->>UI: 200 OK (Tabel produk & Flash Sale terupdate)
    else Tambah Kategori Game Custom (1 / 2 / 3 Input) & Produk Manual
        A->>UI: Klik "+ Tambah", pilih 1/2/3 isian & label (ID/Username/Email/dll)
        UI->>API: POST /api/admin/games & POST /api/admin/products
        API->>DB: Simpan Game (input_fields) & Product (provider_type: MANUAL)
        API-->>UI: 201 Created
    else Atur Margin, Diskon Produk & Kode Promo
        A->>UI: Edit diskon produk / buat kode promo checklist SKU
        UI->>API: PATCH /api/admin/products/:id atau POST /api/admin/promos
        API->>DB: Simpan harga/diskon & daftar promoCodes di AppConfig
        API-->>UI: 200 OK
    end
```

---

### UC-07: Memverifikasi Pembayaran & Menyelesaikan Order Manual (Admin)

```mermaid
sequenceDiagram
    actor A as Admin
    participant UI as Admin Dashboard (public/app.js)
    participant API as Backend (src/app.js)
    participant DB as PostgreSQL (Prisma)
    participant DF as Digiflazz API

    A->>UI: Buka "Deposit & Verifikasi", klik "Lihat Bukti"
    UI->>API: GET /api/admin/orders/:refId/proof
    API-->>UI: 200 OK { proofData (Base64) }
    UI-->>A: Tampilkan foto bukti di Modal Popup

    A->>UI: Klik "Konfirmasi & Proses" (atau "Tolak")
    UI->>API: POST /api/admin/orders/:refId/confirm
    API->>DB: Update payment_status = PAID, flow_status = PAID
    alt Produk Digiflazz
        API->>DF: dispatchOrderToDigiflazzIdempotent(refId)
    else Produk Manual (Via Login / Gift Skin / Custom)
        API->>DB: Update flow_status = PROCESSING, status = "Diproses Manual oleh Admin"
        A->>UI: Buka "Pesanan & Riwayat" -> klik "🔐 Akun" (jika Via Login) -> proses di game
        A->>UI: Klik "✅ Sukses" (atau "❌ Batal")
        UI->>API: POST /api/admin/orders/:refId/complete { action: success | fail, sn }
        alt action = success
            API->>DB: Update flow_status = SUCCESS, status = Sukses, simpan SN
        else action = fail
            API->>DB: Update FAILED & jalankan refundBuyerOrderIfEligible (Saldo kembali)
        end
    end
```
