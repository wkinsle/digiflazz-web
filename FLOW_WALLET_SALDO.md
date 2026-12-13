# Blueprint & Flow Lengkap Sistem Saldo Wallet (Implementasi Tomsky Shop)

Dokumen ini menjelaskan arsitektur, skema database, alur endpoint API, serta pengamanan transaksi **Saldo Wallet** yang dipakai di Tomsky Shop agar bisa langsung diimplementasikan di website teman Anda.

---

## 1. Skema Database yang Dibutuhkan

Minimal siapkan **5 tabel** (contoh berikut menggunakan PostgreSQL / Prisma):

1. **`buyers` (Akun Pengguna & Saldo):**
   - `id` (UUID, PK)
   - `username` (String, Unique)
   - `balance` (Int, Default `0`) — simpan dalam **rupiah bulat** (hindari `float` agar tidak ada selisih pembulatan).
   - `membership_tier` (String, Default `'regular'`)

2. **`deposits` (Permintaan Isi Saldo):**
   - `id` (String, PK — contoh: `DEP-1733...`)
   - `buyerId` (FK → `buyers.id`)
   - `amount` (Int)
   - `paymentMethod` (String — `QRIS`, `BCA`, `DANA`, dll.)
   - `status` (String — `Pending` | `Approved` | `Rejected`)
   - `createdAt`, `updatedAt`

3. **`gift_cards` (Voucher Top-Up Saldo):**
   - `id` (String, PK — `GC-...`)
   - `code` (String, Unique, Nullable — digenerate otomatis saat `Approved`)
   - `amount` (Int)
   - `status` (String — `Pending` | `Approved` | `Redeemed` | `Rejected`)
   - `redeemedById` (FK nullable), `redeemedAt` (DateTime nullable)

4. **`transactions` (Order Pembelian):**
   - `id` (UUID, PK), `invoice_number` / `provider_ref_id` (Unique — `TRX-...`)
   - `user_id` (FK → `buyers.id`)
   - `amount` (Int — harga server), `total_transfer` (Int — nominal yang dibayar user)
   - `payment_method` (`SALDO_BUYER` | `QRIS` | `IPAYMU` | `BCA` | dll.)
   - `payment_status` (`PENDING` | `PAID` | `EXPIRED`)
   - `order_status` (`WAITING` | `PROCESSING` | `SUCCESS` | `FAILED`)
   - `flow_status` (`PENDING_PAYMENT` | `PAID` | `PROCESSING` | `SUCCESS` | `FAILED` | `REFUNDED`)
   - `paidWithWallet` (Boolean)

5. **`audit_logs` (Jejak Mutasi Saldo — Wajib untuk Audit):**
   - `actorRole` (`BUYER` | `ADMIN` | `SYSTEM`)
   - `action` (`WALLET_DEPOSIT_APPROVED` | `WALLET_REFUNDED` | `BALANCE_ADJUSTED`)
   - `targetType`, `targetId`, `oldValue` (JSON), `newValue` (JSON), `createdAt`

---

## 2. Diagram Alur Sistem Saldo Wallet

```mermaid
flowchart TD
    A[User Login] --> B{Pilih Aktivitas}
    B -->|Isi Saldo| C[POST /api/buyer/deposit]
    C --> D[Status: Pending + Notif Admin]
    D --> E{Admin Verifikasi}
    E -->|Approve| F[Atomic DB Transaction: Status Approved + balance += amount]
    E -->|Reject| G[Status: Rejected]

    B -->|Klaim Gift Card| H[POST /api/buyer/gift-cards/redeem + Captcha]
    H --> I[Atomic Update: status Approved -> Redeemed + balance += amount]

    B -->|Bayar Order pakai Wallet| J[POST /api/transaction paymentMethod=SALDO_BUYER]
    J --> K[Hitung Harga & Promo 100% di Server]
    K --> L[Atomic Deduct: WHERE id=user AND balance >= sellPrice]
    L -->|Saldo Kurang| M[Tolak 400: Saldo Tidak Cukup]
    L -->|Berhasil Terpotong| N[Catat Order PAID + Kirim ke Supplier API]
    N -->|Supplier Sukses/Pending| O[Selesai / Tunggu Webhook]
    N -->|Supplier Gagal| P[Auto-Refund Atomik: flow_status -> REFUNDED + balance += total_transfer + AuditLog]
```

---

## 3. Detail 5 Flow Utama

### Flow A: Isi Saldo Manual (`POST /api/buyer/deposit` → `POST /api/admin/deposit/action`)
1. **Validasi Request Buyer:**
   - Wajib login (ambil `buyer.id` dari token JWT/session, **jangan** dari `req.body.userId`).
   - Validasi nominal: `amount = Math.round(Number(req.body.amount))`, wajib `Number.isFinite(amount)` dan dalam batas aman (misal `5.000 <= amount <= 50.000.000`).
   - Validasi `paymentMethod` harus ada di daftar metode aktif (tolak jika dinonaktifkan Admin).
2. **Simpan Record `Deposit`:**
   - Buat ID unik `DEP-<timestamp>-<randomHex>`, simpan dengan `status: 'Pending'`, lalu kirim notifikasi Telegram/WhatsApp ke Admin.
3. **Approval Admin (Wajib Atomik!):**
   - Pada `POST /api/admin/deposit/action` (`action: 'approve'`):
     - Cek `deposit.status === 'Pending'` di dalam `prisma.$transaction`. Jika sudah `Approved`/`Rejected`, tolak agar **tidak bisa di-approve 2 kali (double credit)**.
     - Ubah `status` menjadi `'Approved'` lalu jalankan `balance: { increment: deposit.amount }` pada `buyers`.

---

### Flow B: Isi Saldo via Gift Card (`POST /api/buyer/gift-cards/redeem`)
1. **Proteksi Brute-Force & Bot:**
   - Verifikasi **Cloudflare Turnstile** atau **Captcha** sebelum menyentuh database.
   - Terapkan rate-limit in-memory/Redis per `buyer.id`: jika gagal **5x berturut-turut**, kunci percobaan redeem selama **5 menit** (`HTTP 429`).
2. **Redeem Atomik (`redeemGiftCardAtomic`):**
   - Di dalam transaksi database, lakukan `updateMany` bersyarat:
     ```js
     where: { code: cleanCode, status: 'Approved', redeemedById: null }
     data: { status: 'Redeemed', redeemedById: buyer.id, redeemedAt: new Date() }
     ```
   - Jika `count === 0`, jangan tambah saldo (kembalikan error spesifik: tidak ditemukan / belum aktif / sudah terpakai).
   - Jika `count === 1`, tambahkan `balance: { increment: giftCard.amount }` ke akun buyer.

---

### Flow C: Pembayaran Order Memakai Saldo Wallet (`POST /api/transaction`)
1. **Hitung Harga 100% di Server:**
   - Abaikan harga/diskon yang dikirim dari frontend. Ambil `base_price` & `sell_price` dari DB/pricelist supplier, hitung diskon membership + diskon produk + promo code di server.
   - Tolak (`400`) jika produk nonaktif/gangguan atau `sellPrice <= basePrice` (proteksi margin).
2. **Pemotongan Saldo Atomik (`deductBuyerBalanceIfEnough`):**
   - **Jangan** cek `if (buyer.balance >= price)` lalu `update` terpisah (rentan *race condition* jika user spam klik 2x bersamaan!).
   - Gunakan query atomik dalam 1 transaksi database:
     ```js
     await tx.buyer.updateMany({
       where: { id: buyer.id, balance: { gte: sellPrice } },
       data: { balance: { decrement: sellPrice } },
     });
     // Berhasil hanya jika updated.count > 0
     ```
3. **Catat Order & Eksekusi ke Supplier:**
   - Simpan record `transactions` dengan `payment_status: 'PAID'`, `flow_status: 'PAID'`, `paidWithWallet: true`.
   - Kirim transaksi ke API supplier (misal Digiflazz) secara idempoten.

---

### Flow D: Auto-Refund ke Saldo Saat Transaksi Gagal (`refundBuyerOrderIfEligible`)
Berlaku untuk order yang dibayar via **Saldo Wallet** maupun **QRIS / Payment Gateway** yang sudah lunas (`payment_status: 'PAID'`) tetapi gagal di server supplier:
1. **Kunci Idempotensi (Anti Double-Refund):**
   - Di dalam `prisma.$transaction`, jalankan `updateMany` bersyarat:
     ```js
     where: {
       provider_ref_id: refId,
       payment_status: 'PAID',
       user_id: { not: null },
       flow_status: { not: 'REFUNDED' },
     },
     data: {
       flow_status: 'REFUNDED',
       order_status: 'FAILED',
       status: 'Gagal',
     }
     ```
   - Jika `updated.count === 0`, hentikan proses (artinya order sudah pernah di-refund sebelumnya, atau memang belum dibayar).
2. **Pengembalian Dana & Pencatatan Audit:**
   - Jika `updated.count > 0`, ambil `refundAmt = Number(order.total_transfer || order.amount)`.
   - Tambahkan kembali ke `buyers`: `balance: { increment: refundAmt }`.
   - Catat ke `audit_logs` (`action: 'WALLET_REFUNDED'`, saldo lama, saldo baru, nominal refund, alasan gagal).
   - **Catatan UI Buyer:** Tampilkan status `Gagal` (atau keterangan singkat `"Dikembalikan ke Saldo"`), sedangkan detail error teknis dari supplier cukup disimpan untuk Admin.

---

### Flow E: Penyesuaian Saldo Manual oleh Admin (`POST /api/admin/buyer/adjust-balance`)
- Hanya bisa diakses oleh endpoint ber-middleware `requireAdminToken`.
- Menerima `buyerId`, `delta` (positif untuk tambah, negatif untuk potong), dan `reason`.
- Jalankan update saldo + wajib tulis ke `audit_logs` (`actorRole: 'ADMIN'`, `oldValue`, `newValue`, `reason`) agar mutasi admin selalu terlacak.

---

## 4. Checklist Keamanan Wajib untuk Web Teman Anda
1. **Selalu pakai `updateMany` dengan syarat (`gte` / `status === 'Pending'` / `flow_status !== 'REFUNDED'`)** di dalam database transaction untuk mencegah saldo minus atau double-refund akibat request paralel.
2. **Jangan pernah percaya nominal dari client (`req.body.price` / `req.body.balance`)** — semua angka wajib dihitung dan divalidasi di backend.
3. **Jangan izinkan `PATCH /api/buyer/profile` mengubah kolom `balance` atau `membershipTier`** — whitelist hanya `name`, `email`, `whatsapp`.
4. **Sediakan `AuditLog`** setiap kali saldo bertambah/berkurang oleh sistem maupun Admin agar mudah melacak selisih saldo.
