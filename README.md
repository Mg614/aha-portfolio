# Aha — Learning by Teaching

Aha is a bilingual learning prototype in which you teach Alu, a curious explorer, how to reason about correlation and causation. It combines an animated world, voice input and an AI-guided conversation with a structured pretest and posttest.

[Start a fresh session](https://aha-portfolio.onrender.com/?new=1) · [Resume your latest session](https://aha-portfolio.onrender.com/)

The hosted version currently requires a developer invitation. The source below is public, and the live service is access-controlled.

## What I built

- One Expo / React Native codebase (the shared UI toolkit) for Web and iPhone, with original scenes, animation, music and English / Simplified Chinese support.
- Browser and native voice recording. Transcription enters an editable draft and only sends after user confirmation.
- Alu v0.4 on DeepSeek Flash, with research continuity between frozen pretest answers and the teaching conversation, plus isolation from posttest content.
- A repeatable research flow with two pretest questions, adaptive intervention, two posttest questions and local JSON export.
- A Node.js backend (the service that handles requests) with access control and persistent Upstash budget checks. Provider keys stay on the server.

This is a portfolio source snapshot of deployed revision `07d0ddc`. It contains application code, runtime assets, tests and synthetic fixtures. Formal research effectiveness and an independent iPhone installation have not been validated.

## Run locally

Use Node.js 24 and FFmpeg. Node.js runs the app tooling and backend. FFmpeg converts audio for the transcription service. From `mobile`, run `npm ci` to install locked dependencies, then `npm run start` to open the Expo development menu. Successful startup displays a local address and a QR code. Run `npm run typecheck` from `mobile` to verify types, and `node --test server/*.test.mjs mobile/researchFlow.test.cjs` from the repository root to run the automated tests. Success shows no type errors and zero failed tests. For a failed local run, share the first error with credentials removed.

For a free local browser demo, use `EXPO_PUBLIC_AHA_PORTFOLIO=1 EXPO_PUBLIC_AHA_SCENE=layered npx expo export --platform web` from `mobile`, then `AHA_DEMO_CODES=local-test-code-not-public node server/startPortfolio.mjs` from the root. Successful export creates `mobile/dist`; the server prints its listening port. Login uses `aha` and the local example code. This local demo uses simulated providers. The invitation-only hosted version uses real providers and the full research flow.

For your own real deployment, use the Dockerfile and configure server-only secrets `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `DEEPSEEK_API_KEY`, `AHA_WEB_ASR_KEY`, and `AHA_WEB_ADMIN_CODE`. Use a separate random admin code of 24–80 letters, digits, underscores or hyphens. Review provider quotas before enabling use.

## Credits

The BGM includes Kevin MacLeod's [Meditation Impromptu 01](https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100163) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and Sandy-Ogilvie's [Wind Over Holehead Hill](https://freesound.org/people/Sandy-Ogilvie/sounds/847257/) under [CC0](https://creativecommons.org/publicdomain/zero/1.0/). The bundled edits trim opening silence and adjust levels and fades. The Expo starter license is retained in `mobile/LICENSE`.
