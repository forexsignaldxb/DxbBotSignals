# Android push notifications

DXB BOT SIGNALS uses Expo Push Service and the Expo Notifications SDK for Android push delivery.

## Required project credential

Remote Android push delivery requires Firebase Cloud Messaging (FCM) HTTP v1 credentials attached to the linked Expo/EAS project.

1. Open the Firebase project associated with the Android application.
2. Create or select a Firebase service account with the Firebase Cloud Messaging API enabled.
3. Generate a service-account JSON key only if your organization permits key creation.
4. In the Expo project dashboard, open the Android credentials for the project and add the Google service-account key for FCM V1.
5. Keep the JSON private. Do not commit it to GitHub, paste it into chat, or add it to the mobile app bundle.

If an FCM V1 credential is already configured for this EAS project, do not replace it.

## In-app setup and test

1. Install the signed internal APK on a physical Android device with Google Play services.
2. Sign in with the existing owner account.
3. Open Account → Push Notifications → Enable Notifications.
4. Allow Android notification permission.
5. Use Send Test Notification. The test message is simulated and does not create or execute a trade.
6. Repeat while the app is foregrounded, in the background, and fully closed; then tap the notification to confirm it opens the Signals tab.

## Supported live signal events

- New signal created.
- Entry level reached.
- Current take-profit target reached (TP1 in the current one-target signal schema).
- Stop-loss reached.

The current signal schema stores one take-profit target. TP2/TP3 alerts are intentionally not fabricated. Event keys are stored uniquely to prevent duplicate alerts for the same signal event.

## Server-side configuration

The API uses the existing SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY server environment variables to store device tokens and event deduplication records. These values must remain server-side. EXPO_ACCESS_TOKEN is optional and only needed if Expo Push Security is enabled for the project.

The app obtains an Expo push token at runtime and sends it to the owner-authenticated API. No FCM service-account JSON, Supabase service-role key, or Expo access token belongs in the mobile app.
