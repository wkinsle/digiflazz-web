# Blueprint & Flow Lengkap Sistem Membership (Implementasi Tomsky Shop)

Dokumen ini menjelaskan skema database, konfigurasi tier, alur upgrade, serta perhitungan diskon otomatis **Membership** yang digunakan di Tomsky Shop agar mudah diimplementasikan di website sebelah.

---

## 1. Skema Database & Konfigurasi Tier

### A. Kolom pada Tabel `buyers`
- `membership_tier` (`String`, default `'regular'`) — bernilai `'regular'`, `'tom'`, `'tomtom'`, atau `'tomtomtom'`.

### B. Tabel `membership_requests`
- `id` (`String`, PK — format `MBR-<timestamp>-<hex>`)
- `buyerId` (`String`, FK → `buyers.id`)
- `buyerUsername`, `buyerName` (`String`)
- `targetTier` (`String` — `'tom'` | `'tomtom'` | `'tomtomtom'`)
- `amount` (`Int` — harga paket upgrade dari server)
- `paymentMethod` (`String` — `SALDO_BUYER` | `QRIS` | `BCA` | dll.)
- `status` (`String` — `Pending` | `Approved` | `Rejected`)
- `note` (`String`), `createdAt`, `updatedAt`

### C. Konfigurasi di `AppConfig.membershipConfig` (JSON)
Dikelola Admin secara dinamis tanpa ubah kode:
```json
{
  "tom": { "name": "Tier Tom", "discountPercent": 1, "price": 50000 },
  "tomtom": { "name": "Tier TomTom", "discountPercent": 2, "price": 100000 },
  "tomtomtom": { "name": "Tier TomTomTom", "discountPercent": 3, "price": 300000 }
}
```

---

## 2. Diagram Alur Membership

```mermaid
flowchart TD
    A[Buyer Pilih Paket Upgrade Tier] --> B[POST /api/buyer/membership/upgrade]
    B --> C[Server Ambil Harga Tier dari AppConfig & Cek disabledPayments]
    C --> D{Metode Pembayaran?}
    D -->|SALDO_BUYER| E[Atomic: deductBuyerBalanceIfEnough]
    E -->|Saldo Kurang| F[Tolak 400]
    E -->|Berhasil| G[Update Buyer.membershipTier + Request Approved + AuditLog]

    D -->|Transfer / QRIS| H[Simpan MembershipRequest status Pending + Notif Admin]
    H --> I{Admin Verifikasi}
    I -->|Approve| J[Atomic: Status Pending -> Approved + Update Buyer.membershipTier]
    I -->|Reject| K[Status Rejected]

    G --> L[Setiap Order & Katalog Otomatis Dapat Potongan % Tier]
    J --> L
```

---

## 3. Detail 4 Flow Utama

### Flow A: Pengaturan Tier & Edit Member oleh Admin
1. **Atur Harga & Persentase Potongan Tier (`POST /api/config`):**
   - Admin dapat mengubah nama tier, nominal biaya upgrade (`price`), dan persentase potongan margin (`discountPercent`, misal 1%, 2%, 3%) kapan saja dari Dashboard Admin.
2. **Edit Tier Member Secara Manual (`PATCH /api/admin/buyers/:id`):**
   - Admin dapat langsung menaikkan atau menurunkan `membershipTier` buyer tertentu dari daftar member di Dashboard Admin.

---

### Flow B: Upgrade Membership oleh Buyer (`POST /api/buyer/membership/upgrade`)
1. **Validasi Server-Side:**
   - Wajib login (identitas diambil dari JWT `req.user`, bukan dari `req.body`).
   - Validasi `targetTier` harus ada di daftar tier resmi (`['tom', 'tomtom', 'tomtomtom']`).
   - Validasi `paymentMethod` terhadap `disabledPayments` dan daftar metode resmi.
   - **Harga (`amount`) wajib diambil dari `cfg.membershipConfig[targetTier].price`** di server (abaikan nominal dari frontend).
2. **Opsi 1 — Bayar Instan via Saldo Wallet (`SALDO_BUYER`):**
   - Jalankan `deductBuyerBalanceIfEnough(buyer.id, amount)` secara atomik.
   - Jika berhasil: langsung update `buyers.membership_tier = targetTier`, simpan `membership_requests` dengan `status: 'Approved'`, dan catat ke `audit_logs` (`MEMBERSHIP_UPGRADED_WALLET`).
3. **Opsi 2 — Bayar via Transfer Manual / QRIS:**
   - Simpan `membership_requests` dengan `status: 'Pending'` dan kirim notifikasi Telegram ke Admin.
   - Admin melakukan approval lewat `POST /api/admin/membership-requests/:id/action` (`action: 'approve'` / `'reject'`):
     - Cek `status === 'Pending'` di dalam transaksi database agar tidak bisa di-approve 2x.
     - Ubah status menjadi `'Approved'` dan update `buyers.membership_tier = targetTier`.

---

### Flow C: Perhitungan Diskon Otomatis di Katalog & Checkout
Saat Buyer membuka katalog (`GET /api/store/games`), halaman daftar harga (`GET /api/price-table`), validasi promo (`POST /api/promo/validate`), maupun saat checkout (`POST /api/transaction`):
1. **Ambil Persentase Diskon Buyer (`getBuyerMembershipDiscount`):**
   - Jika `membershipTier === 'regular'` → `0%`.
   - Selain itu → ambil `cfg.membershipConfig[tier].discountPercent`.
2. **Rumus Harga Produk Otomatis (Digiflazz):**
   - Kurangi persentase margin dengan diskon tier (misal margin `15%`, Tier TomTomTom `-3%` → margin efektif `12%`), **atau** hitung potongan `sellPrice * (1 - discountPct / 100)` untuk produk harga custom (`is_custom_price`).
3. **Proteksi Margin Floor (Anti Rugi):**
   - Selalu terapkan batas bawah agar harga setelah diskon member tidak pernah di bawah atau sama dengan harga modal (`base_price`):
     ```js
     if (basePrice > 0) {
       sellPrice = Math.max(basePrice + 1, sellPrice);
     }
     ```

---

## 4. Checklist Implementasi di Website Sebelah
1. **Tampilkan Perbandingan Harga di Halaman Daftar Harga:** Tampilkan kolom `Reguler`, `Tier Tom`, `Tier TomTom`, dan `Tier TomTomTom` agar pembeli tertarik upgrade.
2. **Jangan izinkan `PATCH /api/buyer/profile` mengubah `membershipTier`** — perubahan tier hanya boleh lewat upgrade terbayar atau endpoint Admin.
3. **Gunakan transaksi DB atomik** saat approval upgrade maupun pemotongan saldo agar tidak terjadi upgrade ganda atau saldo minus.
