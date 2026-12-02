# Đóng gói APK Android cho Samsung Galaxy A73 (USB-C OTG PTP/MTP Native)

Nếu bạn muốn đóng gói thành file `.apk` cài trực tiếp lên Samsung Galaxy A73 với plugin **USB-C PTP/MTP Native** (`CameraMtpPlugin.kt`):

1. Cài Capacitor CLI vào dự án:
   ```bash
   npm install @capacitor/core @capacitor/cli @capacitor/android
   npm run build
   npx cap init "DucBa Snap" "com.ducbasnap.app" --web-dir=client/dist
   npx cap add android
   ```
2. Copy `android-native/CameraMtpPlugin.kt` vào `android/app/src/main/java/com/ducbasnap/app/CameraMtpPlugin.kt` và đăng ký `registerPlugin(CameraMtpPlugin.class)` trong `MainActivity`.
3. Thêm quyền USB Host vào `AndroidManifest.xml`:
   ```xml
   <uses-feature android:name="android.hardware.usb.host" android:required="false" />
   ```
4. Build APK bằng Android Studio (`Build > Build APK(s)`) hoặc đẩy lên GitHub để GitHub Actions tự build APK (tùy chọn).
