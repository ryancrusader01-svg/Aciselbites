# ACISELBITES — starter storefront

Fondasi awal katalog pelanggan ACISELBITES. Ini belum merupakan sistem produksi dan belum terhubung ke Supabase.

## Isi
- `index.html` — struktur halaman katalog dan checkout.
- `styles.css` — tampilan responsif untuk ponsel dan desktop.
- `app.js` — filter, keranjang, dan kirim ringkasan pesanan ke WhatsApp.
- `config.js` — konfigurasi nama toko dan nomor WhatsApp.

## Menjalankan lokal
Buka `index.html` di browser atau deploy folder ini ke Vercel sebagai static site.

## Catatan penting sebelum launching
1. Stok contoh sengaja `0` sampai stok produk dikonfirmasi.
2. Admin dashboard belum dibuat.
3. Pembayaran transfer bank, QRIS, unggah bukti, dan verifikasi pembayaran belum aktif.
4. Supabase belum dihubungkan. Database final harus diaudit dan diuji terlebih dahulu.
5. Jangan pernah memasukkan Supabase `service_role` key ke file frontend atau GitHub. Frontend hanya boleh memakai publishable/anon key dengan RLS yang benar.
6. Pembuatan pesanan, validasi harga/stok, upload bukti, dan perubahan status pembayaran harus dilakukan melalui backend tepercaya (misalnya Supabase Edge Functions) dengan validasi server-side.

## Deploy
Hubungkan repositori GitHub ke Vercel dan pilih framework preset **Other**. Build command dan output directory dapat dibiarkan kosong/default untuk static HTML.
