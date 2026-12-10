# Panduan Instalasi & Serah Terima Website Top-Up (Tomsky Shop v1.1)

Panduan ini ditujukan untuk pemilik baru / klien yang ingin menjalankan website top-up game ini secara mandiri di **Localhost** maupun **Netlify + Neon PostgreSQL**.

---

## 1. Persiapan Akun yang Dibutuhkan
1. **GitHub** (untuk menyimpan source code & auto-deploy).
2. **Netlify** (hosting frontend + serverless API Express).
3. **Neon.tech** (database PostgreSQL gratis/serverless).
4. **Digiflazz** (supplier produk game & cek nickname otomatis).
5. *(Opsional)* **VPS Ubuntu** untuk static IP proxy (`tinyproxy`) jika Digiflazz mengaktifkan IP Whitelist, **iPaymu**, **Cloudflare Turnstile**, **Google Cloud OAuth**, serta **Telegram Bot / Fonnte**.

---

## 2. Setup Database PostgreSQL (Neon)
1. Buat project baru di [Neon Console](https://console.neon.tech/).
2. Salin `DATABASE_URL` (pooled) dan `DATABASE_URL_UNPOOLED` (direct).
3. Di komputer lokal, salin `.env.example` menjadi `.env`, lalu isi `DATABASE_URL` dan `DATABASE_URL_UNPOOLED`.
4. Jalankan perintah berikut untuk membuat seluruh tabel database:
   ```bash
   npm install
   npx prisma generate
   npx prisma db push
   ```

---

## 3. Menjalankan di Localhost (Pengujian)
```bash
npm start
```
Buka `http://localhost:3000` di browser.

---

## 4. Deploy ke Netlify (Production)
1. Push repository ke GitHub **milik Anda sendiri** (pastikan file `.env` tidak ikut ter-commit — sudah terblokir oleh `.gitignore`).
2. Di Netlify: **Add new site → Import an existing project → Pilih repo GitHub**.
3. Pastikan Build Settings:
   - **Build command:** `npx prisma generate`
   - **Functions directory:** `netlify/functions`
4. Masuk ke **Site configuration → Environment variables**, lalu masukkan variabel dari `.env.example` (minimal `DATABASE_URL`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ADMIN_JWT_SECRET`, `LOGIN_VAULT_SECRET`, dan kredensial Digiflazz).
5. Klik **Trigger deploy → Deploy site**.

---

## 5. Pengaturan Webhook & OAuth
- **Webhook Digiflazz:**
  - Payload URL: `https://domain-anda.com/webhook/digiflazz`
  - Secret: samakan dengan `DIGIFLAZZ_WEBHOOK_SECRET`.
- **Webhook iPaymu (jika dipakai):**
  - Notify URL otomatis mengarah ke `https://domain-anda.com/webhook/ipaymu`.
- **Google OAuth (`GOOGLE_CLIENT_ID`):**
  - Tambahkan domain Anda (`https://domain-anda.com`) di **Authorized JavaScript origins** pada Google Cloud Console.
- **Cloudflare Turnstile (`TURNSTILE_SITE_KEY` & `TURNSTILE_SECRET_KEY`):**
  - Tambahkan hostname domain Anda di widget Turnstile.

---

## 6. White-Label (Ganti Nama Toko & Kontak)
Sebelum menyerahkan ke klien, sesuaikan bagian berikut:
1. **Logo & Gambar Game:** Ganti `public/images/logo.png` dan gambar di `public/images/games/`.
2. **Nama Toko & Kontak Footer:** Edit `public/index.html` (nama toko, link WhatsApp, Instagram, Facebook) atau atur Nama Toko & Hero Banner langsung dari **Dashboard Admin → Tampilan & Telegram**.
3. **Rekening Transfer Manual:** Sesuaikan daftar rekening (`PAYMENT_ACCOUNTS`) di `src/app.js` dan aktif/nonaktifkan metode bayar dari **Dashboard Admin → Metode Pembayaran**.
4. **Sinkronisasi Produk Pertama Kali:** Login ke `/#/admin`, buka tab **Produk & Margin**, lalu klik **Sync Digiflazz** dan atur margin keuntungan Anda.
