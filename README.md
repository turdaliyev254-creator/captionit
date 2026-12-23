# Captionit

Videolarga avtomatik, so'zma-so'z animatsiyali subtitr qo'shadigan mobil ilova (Captions ilovasiga o'xshash).

```
mobile/   Expo (React Native) ilova — video tanlash, matnni tahrirlash, stil tanlash, galereyaga saqlash
backend/  Node.js API — ElevenLabs Scribe (o‘zbek tili) orqali transkripsiya, Remotion bilan eksport
shared/   Subtitr dvigateli, stillar va overlaylar (ilova va eksport uchun umumiy)
```

## Server (Railway)

Backend **https://backend-production-fc51.up.railway.app** manzilida ishlaydi (Railway, `captionit` loyihasi, `/data` volume).
Mobil ilova standart holatda shu serverga ulanadi.

Yangilash:

```bash
railway up --no-gitignore --detach
```

`--no-gitignore` litsenziyali Gilroy shriftlarini (`shared/fonts/gilroy`, gitda yo'q) serverga yetkazadi; qolgan keraksiz fayllar `.railwayignore` orqali chiqarib tashlanadi.
API kalitlar Railway'da `ELEVENLABS_API_KEY` va `OPENAI_API_KEY` o'zgaruvchilari sifatida saqlanadi. Ssenariy uchun model: `OPENAI_SCRIPT_MODEL` (standart `gpt-6-luna`).

## Lokal ishga tushirish

### 1. Backend

```bash
cd backend
npm install
cp .env.example .env   # ELEVENLABS_API_KEY ni yozing (Speech to Text ruxsati bilan)
npm run dev            # http://localhost:4000
```

macOS npm'dagi ffmpeg'ni bloklasa: `brew install ffmpeg` va `.env` ga `FFMPEG_PATH` / `FFPROBE_PATH` yozing (`.env.example` ga qarang).

### 2. Mobil ilova

```bash
cd mobile
npm install
EXPO_PUBLIC_API_URL=local npx expo start   # lokal backend bilan; o'zgaruvchisiz — Railway serveri
```

Telefon va kompyuter bitta Wi‑Fi tarmog'ida bo'lishi kerak. Ilova backend manzilini Expo dev server manzilidan avtomatik oladi (port 4000). Boshqa manzil kerak bo'lsa: `EXPO_PUBLIC_API_URL=http://192.168.x.x:4000 npx expo start`.

## API

| Method | Yo'l | Vazifasi |
|---|---|---|
| `POST` | `/jobs` | Video yuklash (`video` fayl, `language`: `auto`/`uz`/`ru`/`en`) — transkripsiya boshlanadi |
| `POST` | `/jobs/scenes` | Sahnalardan video: bo'sh ish yaratadi (`{ language }`), holati `uploading` |
| `POST` | `/jobs/:id/takes` | Bitta sahnani yuklash (`video` fayl) → `{ takeId }` |
| `POST` | `/jobs/:id/assemble` | `{ takes: [takeId, …] }` — shu tartibda birlashtirish (`assembling`), keyin odatdagi transkripsiya |
| `POST` | `/script/split` | `{ text }` → `{ scenes: [matn, …] }` — ssenariyni AI bilan bo'lish |
| `GET` | `/jobs/:id` | Holat: `transcribing` → `transcribed` → `rendering` → `done` |
| `POST` | `/jobs/:id/render` | `{ style, trim, phrases, overlays, transition }` — subtitrni videoga yozish; `transition = { mode: 'none' \| 'intro' \| 'sentences', sfx }` |
| `GET` | `/jobs/:id/video` | Tayyor video |
| `GET` | `/styles` | Subtitr stillari ro'yxati |

## Sahnalardan video yasash

Bosh sahifadagi **Sahnalar** (20 tagacha sahna):

1. **Ssenariy** — matn bo'sh qatorlar bo'yicha (telefonda, `mobile/src/scenes/script.ts`) yoki **AI bilan** bo'linadi
   (`backend/src/script.js`, OpenAI). AI faqat qayerda kesishni tanlaydi: ekrandagi matn doim foydalanuvchining o'ziniki,
   so'zlar o'zgargan bo'lsa javob rad etiladi. Matn alohida rozilikdan keyin yuboriladi va serverda saqlanmaydi.
2. **Yozish** — old kamera ustida teleprompter (`mobile/src/screens/RecordScreen.tsx`), sahnani qayta olish mumkin.
   Tayyor videolarni galereyadan ham qo'shsa bo'ladi. Loyiha va videolar telefonda saqlanadi (`mobile/src/scenes/store.ts`).
3. **Video yasash** — sahnalar serverga yuboriladi va birlashtiriladi.

`backend/src/compose.js` har bir sahnaning boshi va oxiridagi jimlikni kesadi (chegara sahnaning o'z ovoz balandligiga
qarab tanlanadi, o'rtadagi pauzalarga tegilmaydi), o'lcham va FPS'ni birxillashtiradi (boshqa shakldagi video xira fon
ustida to'liq ko'rinadi) va bitta `input.mp4` qiladi. Undan keyingi yo'l oddiy video bilan bir xil.

Testlar: `cd backend && npm test`.

## Shisha o'tish effekti (glass transition)

Muharrirdagi **O'tish** bo'limida: *Yo'q* / *Boshida* / *Har gapda* (eng ko'pi bilan 3 soniyada bir marta) va whoosh ovozi.

- Eksport: `backend/renderer/GlassLayer.tsx` — panel ostidagi video SVG filtr orqali sindiriladi
  (qovurg'ali shisha, linza, rang ajralishi, yengil xiralik), chekka va yorug'lik chiziqlari CSS bilan.
  Subtitrlar panel ustida qoladi.
- Vaqtlar va ovozlar: `shared/transitions.ts` (ilova preview'i va eksport uchun umumiy).
- Ilovadagi preview soddalashtirilgan (`mobile/src/editor/GlassPreview.tsx`); to'liq effekt va ovoz eksportda.
- **Ovoz fayllari gitda yo'q** (Gilroy kabi alohida litsenziyali): `backend/sfx/` papkasiga
  `slider_04.wav`, `whoosh_01.wav`, `whoosh_18.wav` nomlari bilan qo'ying. `railway up --no-gitignore`
  ularni serverga yuklaydi. Fayl bo'lmasa, effekt ovozsiz ishlaydi.

## Yangi o'zbek alifbosi

O'zbekcha subtitrlar avtomatik ravishda yangi lotin alifbosida yoziladi (O'RQ-1184): `o‘ → ö`, `g‘ → ğ`,
`sh → ş`, `ch → ç`; tutuq belgisi (’) va `ng` o'zgarmaydi. Transkripsiyadan keyin serverda
(`backend/src/alphabet.js`) va muharrirda qo'lda yozilgan matnda (`shared/alphabet.ts`) o'giriladi.
Rus va ingliz tilidagi videolarga tegilmaydi. Shriftda ş/ğ bo'lmasa, eksportda Outfit shriftidan olinadi.

## Keyingi qadamlar

- Keraksiz so'zlar va pauzalarni avtomatik kesish
- Ko'proq stil va shriftlar, emoji
- Foydalanuvchi akkauntlari va bulutda saqlash (S3/R2)
- Backendni serverga joylash (Railway, Fly.io)
