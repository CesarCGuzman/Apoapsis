# The Android app

One screen that shows `dist/index.html` inside Android's own web view. The page is packed into the app, so the app needs no internet connection and does not ask for permission to use it. Its only permission is vibration.

- Android 8.0 or newer (`minSdk 26`), with a web view that supports WebGL 2. If it does not, the game shows a card that says so.
- Built for Android 16 (`targetSdk 36`), which Google Play accepts today. Play is expected to ask for 37 from August 2027.
- Progress is stored by the web view, and Android's own backup may copy it to the player's Google account.

## Building

GitHub does it: every push that changes this folder runs **Android app** under the Actions tab. Open a run to download `just-add-thrust-android`, which holds an APK for trying out and an unsigned AAB.

On your own computer, with Android Studio or the Android command line tools and Java 17:

```sh
npm install && npm run build     # in the folder above, makes dist/index.html
cd android
./gradlew installDebug           # puts a test version on a connected phone
./gradlew bundleRelease          # makes app/build/outputs/bundle/release/app-release.aab for Google Play
```

## Signing

Google Play only takes a signed AAB. Make a key **once**, on your own computer, and keep a copy somewhere safe:

```sh
keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 4096 -validity 10000
```

Then make `android/keystore.properties`:

```
storeFile=upload.jks
storePassword=...
keyAlias=upload
keyPassword=...
```

Git ignores both files. **Never put them in the repository.** Choose Play App Signing when Google offers it, because then a lost upload key can be replaced.

## Each new version

Raise `versionCode` by one in `app/build.gradle`. Play refuses a number it has seen before. `versionName` is what players read.

`applicationId` is `com.justaddthrust.game`. **It can never change after the first upload to Play.**

## Checking it

`node android/smoke.mjs path/to/app-debug.apk` installs the app on a running emulator, taps through the menus, flies, turns the screen and presses Back. The workflow runs it on an Android 16 phone and an Android 14 tablet, and checks on Android 11 that a WebView that is too old gets a clear message.

## Pictures

The photo mode saves and sends pictures through Android's own cards. `Pictures.java` lends the one picture being sent to the app the player picks, read-only, and nothing else can be read that way.

## Saves

The game saves in the WebView's local storage, which reaches the disk some seconds late. So the app also writes a copy to `files/saves.json` at once, and the game takes the newer of the two when it starts. Android's own backup covers both. A flight in progress is saved every 20 seconds and whenever the app goes into the background.
