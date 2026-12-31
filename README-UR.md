# TikTok Multi Publisher — اردو رہنمائی

## اس پروجیکٹ میں کیا تیار ہے؟
- پانچ اکاؤنٹس کے لیے الگ کنیکٹ/منقطع بٹن
- TikTok کے آفیشل OAuth Login Kit کے ذریعے کنکشن کا سرور سائیڈ خاکہ
- OAuth state کی جانچ
- tokens کو AES-256-GCM کے ذریعے سرور پر encrypt کر کے محفوظ کرنے کا کوڈ
- ویڈیو منتخب کرنے، preview، caption اور privacy کا فارم
- موبائل/کمپیوٹر کے لیے responsive dashboard

## اہم حدود
یہ ابھی مکمل live-publishing deployment نہیں ہے۔ TikTok Developer Portal میں Login Kit اور Content Posting API شامل کرنے، مطلوبہ scopes کی منظوری، redirect URI کی registration، اور Direct Post audit کی ضرورت ہے۔ `/api/publish` جان بوجھ کر بند ہے؛ API منظوری اور مکمل upload/publish flow فعال کیے بغیر یہ کامیاب پوسٹنگ کا جھوٹا دعویٰ نہیں کرتا۔ TikTok کی غیر audited ایپس کی direct posts private-only رہتی ہیں۔

TikTok صارف کے پاس ورڈ ایپ میں کبھی نہ ڈالیں۔ OAuth کے ذریعے صارف خود TikTok پر اجازت دیتا ہے۔

## چلانے کے لیے
1. Node.js 18 یا اس سے نیا ورژن انسٹال کریں۔
2. اس فولڈر میں terminal کھولیں اور `npm install` چلائیں۔
3. `.env.example` کی کاپی بنا کر `.env` نام دیں۔
4. `SESSION_SECRET` میں لمبا random secret اور `TOKEN_ENCRYPTION_KEY` میں 64 hexadecimal characters رکھیں۔ مثال کے لیے Node.js میں:
   `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
5. TikTok Developer Portal سے ملنے والی credentials بعد میں `.env` میں ڈالیں:
   `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REDIRECT_URI`, `BASE_URL`
6. TikTok میں Redirect URI بالکل وہی register کریں جو `.env` میں ہے، مثال:
   `https://your-domain.example/auth/tiktok/callback`
7. `npm start` چلائیں اور browser میں اپنے سرور کا URL کھولیں۔

## GitHub Pages کے بارے میں
آپ کی پرانی GitHub Pages سائٹ صرف static HTML دکھا سکتی ہے۔ OAuth callback، secret handling اور token storage کے لیے Node.js backend چاہیے۔ اس لیے یہ پورا فولڈر ایک Node.js hosting سروس پر deploy ہوگا؛ صرف `index.html` کو GitHub Pages پر replace کرنے سے مکمل ایپ نہیں چلے گی۔

## سیکیورٹی
- `.env` اور `data/` کو GitHub پر upload نہ کریں۔
- HTTPS لازمی استعمال کریں۔
- production میں persistent session store، backups، access controls، privacy policy اور terms بھی شامل کریں۔
- TikTok کے Content Posting API کی موجودہ ہدایات اور review requirements follow کریں۔
