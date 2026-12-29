# GetFit 360

**Say what you ate, in your own language. Your food coach answers aloud.**

GetFit 360 is a health habit app for India. You speak, type or photograph a meal, and it works out the calories and nutrients. A coach then replies aloud with an idea for your next meal: in the language you spoke, or for a photo or typed meal, in the Indian language you set the app to.

### [▶ Watch the demo](https://youtu.be/WA3AdU6Iom0) &nbsp;·&nbsp; [⬇ Download the Android app](https://drive.google.com/file/d/1aTlQM8BVMzGsTRYERa_bigQDhUiU3uqL/view?usp=sharing)

[![Watch the GetFit 360 demo on YouTube](docs/demo-video.jpg)](https://youtu.be/WA3AdU6Iom0)

**Install the app:** open the link on your Android phone, download the APK (115 MB) and allow the install. Sign up with your email; there is no password, we send a 4-digit code. Setting up a new account can take about 30 seconds.

No Android phone? [Open it in your browser](https://getfit360-sarvam.vercel.app/app) with sample data, no account needed.

## The app

| Your day | Say it, snap it or type it | Diary |
|:---:|:---:|:---:|
| <img src="docs/screen-home.png" width="240" alt="Home screen with calories, nutrients, water and activity for today"> | <img src="docs/screen-log-meal.png" width="240" alt="Logging a meal with the camera, the mic or by typing"> | <img src="docs/screen-diary.png" width="240" alt="Diary with a chart of the week"> |

| Community | Walks and runs |
|:---:|:---:|
| <img src="docs/screen-community.png" width="240" alt="A dinner shared with the community, with its nutrition"> | <img src="docs/screen-walk.png" width="240" alt="A 3.20 km walk with its route, pace and time"> |

- **Log a meal** by voice, photo or typing, and correct anything before saving.
- **Hear the coach** answer aloud in the language you spoke.
- **Track** calories, protein, carbs, fat, fibre, water, walks and runs.
- **Check food ratings** for packaged and home foods.
- **Share** meals with the community and a daily report with your dietitian.

**In Indian languages:**

![A meal said in Hindi, the home screen in Tamil, a photo of a dosa with the coach's reply in Tamil, and a search for दही that offers Curd](docs/app.jpg)

Built for the **Hit the Gym** track of the Sarvam Year-End Hackathon. All of the app's AI runs on Sarvam.

> "दो रोटी, एक कटोरी दाल और एक गिलास छाछ"
> → the meal is ready to review and save
> → the coach replies in Hindi

## Why

Logging food is the habit people drop first. Most apps expect you to type in English and search for foods that do not match an Indian plate. Speaking is quicker, and it works for people who would rather not type in English.

## How we use Sarvam

| Sarvam product | What it does here | Code |
|---|---|---|
| **Saaras** (`saaras:v4`) | Turns a spoken meal into words and detects the language | [`sarvamSpeech.ts`](server/src/speech/sarvamSpeech.ts) |
| **Sarvam 105B** (`sarvam-105b-conversations`) | Works out foods, portions and nutrients, suggests meals, and writes the coach's reply | [`sarvamProvider.ts`](server/src/ai/providers/sarvamProvider.ts), [`prompts.ts`](server/src/ai/prompts.ts) |
| **Bulbul** (`bulbul:v4-flash`) | Speaks the coach's reply | [`sarvamSpeech.ts`](server/src/speech/sarvamSpeech.ts) |
| **Sarvam Prism** (`sarvam-prism`) | On the "Try it" page, decides whether someone described a meal before Sarvam 105B is used | [`prism.ts`](server/src/ai/prism.ts) |
| **Document AI** (Extract, `sarvam-vision-v1`) | Names the foods in a meal photo, or the dishes on a menu | [`sarvamVision.ts`](server/src/ai/providers/sarvamVision.ts) |
| **Content Studio** (instant voice cloning) | Lets the coach answer in a voice you record, in any of the languages (Profile → Coach's voice). The recording stays on the phone and goes with each request, so no voice is saved at Sarvam. If cloning fails, Bulbul answers | [`sarvamSpeech.ts`](server/src/speech/sarvamSpeech.ts), [`coach-voice.tsx`](frontend/src/app/coach-voice.tsx) |
| **Token Factory** (`embeddinggemma-2`) | Finds foods by meaning when the letters do not match, so "दही" offers Curd. This is an open model by Google that Sarvam runs; every other model here is Sarvam's own | [`foodMatch.ts`](server/src/ai/foodMatch.ts) |
| **Mayura** (`mayura:v1`) | Translated the app's main screens into 10 Indian languages. The translations ship with the app, so changing language is instant and works offline | [`translate.mjs`](frontend/src/i18n/translate.mjs) |
| **Dictate** (`/v2/dictate`) | Turns a spoken message to your dietitian into clean text to check and send | [`sarvamSpeech.ts`](server/src/speech/sarvamSpeech.ts) |

```mermaid
flowchart LR
  V[Speak] --> S[Saaras] --> L[Sarvam 105B]
  P[Photo] --> D[Document AI] --> L
  T[Type] --> L
  L --> R[Review and save]
  R --> C[Sarvam 105B writes the reply]
  C -- usual voice --> B[Bulbul speaks it]
  C -- a voice you recorded --> K[Content Studio speaks it]
  F[Search for a food] -- nothing by its letters --> E[Token Factory finds it by meaning]
  M[Speak to your dietitian] --> N[Dictate writes it out]
```

**Languages for voice:** Hindi, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi, Tamil, Telugu and English. The main screens can be shown in the same languages (Profile → Language); the rest of the app is in English for now.

### What we learned

- **Show the model the schema.** Sarvam 105B follows a JSON schema when asked for one, but about a third of our meals first came back empty or broken. Writing the schema in the prompt as well, and using `sarvam-105b-conversations`, gave 16 complete answers out of 16.
- **A document model can read a thali.** Document AI is made for documents, but asking Extract for "foods" worked on 5 of the 6 meal photos we tried. It called mango with flattened rice "khichdi".
- **Check the numbers a model says.** The coach once said 276 aloud for a meal of 376 calories. It now writes digits, and a reply with a wrong number is asked for again: 33 of 33 were right in 11 languages.
- **Let the model name the food, not invent its numbers.** Sarvam 105B named the same foods every time, but 2 idli and sambar came to anything from 190 to 270 calories. Everyday foods now take their numbers from [one list](server/src/db/seed/systemFoods.ts), and the same words give the same answer.
- **Give a translator the whole thought.** Mayura turned the label "Fat" into obesity, and "with tips" into money for a waiter. We send it "Dietary fat" and "with some advice" instead ([`words.json`](frontend/src/i18n/words.json)). Sarvam 105B then looked for mistakes, and found a Bengali "add to lunch" that said "lung". Fixes are in [`corrections.json`](frontend/src/i18n/corrections.json).
- **Search by meaning needs a high bar.** Unrelated words still score up to about 0.87 with the embeddings, so we offer only what is above that. Of 23 food words in 9 languages, the right food was in the first 3 for 20 before that bar; it hides a few of those too.
- **Prism is a good doorkeeper.** It sorted 18 of 18 test phrases into meal or not a meal, in 7 languages. We turn someone away only when it is at least 80% sure.

These were small checks, not a benchmark.

## Try voice in one minute

This needs only a Sarvam API key: no database and no account.

```bash
cd server
npm install
SARVAM_API_KEY=your_key npm run try    # http://localhost:8090/try
```

On Windows, put `SARVAM_API_KEY=your_key` in `server/.env` and run `npm run try`. Say a meal, see the calories and hear the coach. Nothing is saved.

**The full app, without an account:** run `npm install` and `npm run build:guest` in `frontend/`, then start `npm run try` again and open http://localhost:8090/app. It opens with a sample profile and sample days, and keeps what you log in your browser. The AI is the real one. The dietitian in its chat is a sample, to try dictating a message to.

## Run it

You need Node 22 or newer, a Postgres database with file storage ([Supabase](https://supabase.com) has both), and a [Sarvam API key](https://indus.sarvam.ai/key-management).

**1. Server**

```bash
cd server
npm install
cp .env.example .env
```

Fill in `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `AUTH_JWT_SECRET` and `SARVAM_API_KEY` in `.env`. To sign in with an email code, set `AUTH_METHODS=email` and the `SMTP_` values. Then:

```bash
npm run db:migrate
npm run db:seed
npm run dev          # http://localhost:8080
```

**2. App**, in a second terminal

```bash
cd frontend
npm install
cp .env.example .env
```

In `.env`, set `EXPO_PUBLIC_API_URL=/api/v1` and leave `EXPO_PUBLIC_MOCK` empty. Then:

```bash
npm run web
```

**Only want to look around?** Set `EXPO_PUBLIC_MOCK=all` and skip the server. That mode uses sample data and does not call Sarvam.

**Checks**

```bash
cd server && npm run typecheck && npm test
cd frontend && npm run typecheck && npm run lint
```

More detail: [server](server/README.md) and [app](frontend/README.md).

## Project layout

| Folder | What is in it |
|---|---|
| `server/` | API: Node, Express, TypeScript, Postgres with Drizzle |
| `frontend/` | App for Android, iPhone and the web: React Native with Expo |
| `website/` | [Landing page](https://getfit360-sarvam.vercel.app) |

## Good to know

- **Your data:** voice recordings and photos sent for reading are not kept on our server. They are sent to Sarvam to be processed.
- **Accuracy:** nutrition values are estimates, so every meal can be corrected before it is saved. The coach gives food ideas, not medical advice.
- **Photo:** the dosa in the Indian languages picture above is by Marajozkee, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0), from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Masala_dosa_01.jpg).
- **Still to do:** the remaining screens in Indian languages, a check of the translations by native speakers, and testing voice on more phones (so far, one Android phone).
