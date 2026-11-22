# CHERY SALES ADMIN — PT Medan Oriental Stars | Amplas

Aplikasi PWA React untuk Windows dan Android. Versi awal berisi dashboard, input identitas pelanggan, kendaraan, pembayaran, pencarian data, dan generator dokumen awal.

## 1. Kebutuhan
- Node.js 20 LTS atau lebih baru
- Akun Supabase untuk database online multi-user
- Browser Chrome / Edge modern

## 2. Menjalankan aplikasi
```bash
npm install
cp .env.example .env
npm run dev
```
Buka URL lokal yang ditampilkan Vite. Untuk build:
```bash
npm run build
npm run preview
```

## 3. Mengaktifkan database online
1. Buat project di Supabase.
2. Buka SQL Editor dan jalankan seluruh isi `supabase/schema.sql`.
3. Salin Project URL dan anon/public key dari Project Settings > API.
4. Isi `.env`:
   - `VITE_SUPABASE_URL=...`
   - `VITE_SUPABASE_ANON_KEY=...`
5. Buat user melalui Authentication > Users, lalu buat baris `profiles` dengan UUID user dan role yang sesuai.
6. Restart Vite / deploy ulang.

**Penting:** tanpa konfigurasi Supabase, aplikasi berjalan pada mode demo Local Storage. Data demo hanya tersimpan di browser/perangkat tersebut dan tidak dibagikan ke pengguna lain. Jangan memasukkan NIK atau data pelanggan nyata dalam mode demo.

## 4. Deploy agar bisa diakses Windows & Android
Build aplikasi (`npm run build`) lalu deploy folder `dist` ke hosting HTTPS seperti Vercel atau Netlify. Tambahkan variabel environment Supabase pada pengaturan hosting. Buka URL HTTPS dari Windows dan Android. Pada Android Chrome pilih menu `Install app` / `Add to Home screen`. Pada Windows Edge/Chrome pilih `Install this site as an app`.

## 5. Hak akses
Role database yang disiapkan:
- `admin`
- `sales_manager`
- `sales_admin`
- `sales`

Aplikasi UI awal belum menyediakan halaman login dan manajemen user. Aktifkan Supabase Auth serta verifikasi kebijakan RLS sebelum pemakaian operasional. Saat ini komponen UI adalah fondasi awal; tahap integrasi autentikasi dan pemisahan hak akses di UI masih perlu diselesaikan sebelum peluncuran produksi.

## 6. Generator dokumen
- Menu Dokumen menyediakan generator DOCX awal untuk Surat Pernyataan Kwitansi Hilang.
- Ringkasan data pelanggan dapat dicetak atau disimpan sebagai PDF melalui dialog cetak browser.
- Dokumen Word dibuat secara programatis berdasarkan isi surat contoh. Ini belum menjamin identik 100% dengan format Word asli; lakukan pemeriksaan layout dan persetujuan isi legal sebelum digunakan.
- Nomor kwitansi dan frasa permohonan khusus pada surat harus diverifikasi dan dilengkapi sesuai kasus. Jangan gunakan dokumen otomatis sebagai pengganti pemeriksaan administrasi.

## 7. Status fitur versi awal
| Fitur | Status |
|---|---|
| Dashboard & ringkasan | Ada |
| Input data pelanggan | Ada |
| Input kendaraan & pembayaran | Ada |
| Pencarian pelanggan | Ada |
| Generator DOCX surat kwitansi hilang | Ada, format awal |
| Cetak ringkasan / Save as PDF | Ada |
| Database Supabase | Skema dan konektor awal tersedia; perlu konfigurasi |
| Login & UI hak akses multi-user | Belum selesai |
| Upload template dokumen dari admin | Tahap pengembangan berikutnya |
| Audit log, backup terjadwal, approval dokumen | Tahap pengembangan berikutnya |

## 8. Keamanan data
Data NIK, alamat, kontak, dan informasi pembayaran adalah data pribadi. Gunakan HTTPS, akun individu (jangan berbagi password), hak akses minimum, backup terjadwal, dan kebijakan retensi. Jangan pernah menaruh Supabase service-role key di aplikasi frontend. Hanya gunakan anon/public key dengan RLS aktif.
