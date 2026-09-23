# Sound Draw Google Play implementation

Source: appletree-tech/voice_draw main, commit 6b5851dd5132a9d58918cbfca46173091b546bd1. The work/original directory preserves the fetched source. This project is a local working copy, not an authenticated Git clone.

Approved scope: continue development toward Google Play; free app without ads or payments. Reuse the existing Korean drawing, practice, and random-maze experience. Proposed app ID com.appletreetech.sounddraw must be checked against the owner's Play Console before first publication.

Architecture: package existing HTML/CSS/JavaScript assets with Capacitor 8 and Android API 36. Keep game mechanics in their current modules. Isolate native lifecycle/export in native-entry.js and a SaveImage Android plugin. Web tests use synthetic microphone streams; Android physical-device validation is a separate gate.

- [ ] Reproduce microphone stop/background leaks and denied-permission behavior in Playwright, then fix app.js session cancellation and cleanup.
- [ ] Make home/back navigation, dialog scrolling, explicit microphone controls, and export progress usable on mobile. Preserve all game modes.
- [ ] Resolve records storage preference before finalizing ranking.js and privacy copy. No billing or advertising SDKs.
- [ ] Bundle web assets and generate Capacitor Android project, audio permission, scoped PNG export, launcher icon, API 36, release signing configuration and CI.
- [ ] Run web integration tests, Android build/lint when the toolchain is available, inspect screenshots, and package source/build evidence with a release checklist.

Release gates: owner-provided signing key, Play Console access, actual device microphone and export tests, accurate privacy-policy contact and public URL, content rating and target audience declarations, applicable testing requirements, final owner approval before publishing. Do not describe an unsigned bundle or synthetic-audio browser test as a production release or a real-device microphone test.
