# TEER Analyzer Mobile (Android)

Versi Android dari TEER Analyzer. Alur dan tampilannya sama dengan app desktop
(Setup, Blank, Cell Measurement, Results, History).

## Pasang
- Unduh `TEER-Analyzer-mobile.apk` dari branch `apk`, buka di HP, izinkan "Install unknown apps".
- Saat pertama Connect, izinkan akses "Nearby devices" (dan Location di Android lama).

## Koneksi
- Bluetooth Low Energy ke modul HM-10 / BT05 / MLT-BT05 (service FFE0, characteristic FFE1) di pin TX Arduino Nano.
- "Demo device" untuk mencoba app tanpa hardware.

## Data
- Tersimpan di HP. Backup JSON dan Import kompatibel dengan app desktop.
- Excel dan backup dibagikan lewat menu Share Android.

## Build
Setiap push ke branch `mobile` memicu GitHub Actions (`.github/workflows/build-apk.yml`) yang membangun APK
dan menaruhnya di branch `apk`. Versi web juga bisa dibuka langsung dari folder `www/`.
