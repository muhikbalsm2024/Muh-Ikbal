# Panduan pasang

1. Buat repo GitHub baru, lalu unggah semua isi folder ini (termasuk folder `api` dan `img`).
2. Di GitHub, buat token: Settings > Developer settings > Fine-grained tokens.
   Pilih hanya repo ini, lalu beri izin Contents: Read and write. Catat tanggal kedaluwarsanya.
3. Di Vercel, impor repo itu. Framework: Other. Build command dikosongkan.
4. Di Vercel, buka Settings > Environment Variables, lalu isi:
   - `ADMIN_PASSWORD`: kata sandi admin, minimal 10 karakter, jangan dipakai di tempat lain
   - `GITHUB_TOKEN`: token dari langkah 2
5. Deploy ulang sekali supaya kedua isian itu terbaca.
6. Buka `alamat-web/admin`, masuk, ubah sesuatu, lalu tekan Simpan.

Jangan menulis kata sandi atau token di dalam file. Kalau `ADMIN_PASSWORD` diganti, semua sesi lama otomatis keluar.
Kalau salah edit, versi lama `data.json` ada di riwayat commit GitHub.
