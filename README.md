# نظام إدارة خوادم ماين كرافت الذاتي (Java & Bedrock)

نظام متكامل ذاتي الاستضافة لإدارة خوادم **ماين كرافت (إصدار جافا وإصدار بيدروك)**، مستوحى من معمارية **Pterodactyl Panel & Wings** ومصمم للعمل بأعلى كفاءة على نظام **Windows** دون أي استهلاك إضافي للذاكرة أو المعالج.

---

## مكونات النظام

1. **الوكيل المحلي (`backend/`):**
   - مبني بـ **Node.js + Fastify + TypeScript** مع قاعدة بيانات **SQLite (`better-sqlite3`)**.
   - يدير عمليات الخوادم مباشرة عبر `child_process` مع آلة حالات التشغيل (`offline` → `starting` → `running` → `stopping`).
   - مزود بغلاف تلقائي لـ **Cloudflare Quick Tunnel (`cloudflared`)** يولد رابط HTTPS/WSS آمن (`https://*.trycloudflare.com`) تلقائياً دون الحاجة لنطاق خاص، ويقوم بمزامنة الرابط تلقائياً مع واجهة GitHub Pages عبر GitHub REST API.
   - يتضمن **محرك ترجمة السجلات للعربية الفصحى** في الوقت الفعلي مع إمكانية التبديل للسجل الإنجليزي الخام.
   - يدعم صلاحيات الفريق (RBAC): **المالك (`owner`)**، **مشرف عام (`admin`)**، **مراقب (`moderator`)**.

2. **لوحة التحكم الساكنة (`frontend/`):**
   - تطبيق **Vite + React + TypeScript** باللغة **العربية الفصحى بالكامل (RTL)** مهيأ للنشر المجاني على **GitHub Pages**.
   - يكتشف رابط الخادم النشط تلقائياً من `./tunnel-config.json` دون الحاجة لإدخال أي روابط يدوياً في شاشة تسجيل الدخول.

---

## الإعداد لمرة واحدة: تفعيل المزامنة التلقائية مع GitHub Pages

لكي يتعرف الموقع على رابط نفق Cloudflare الجديد تلقائياً في كل مرة تشغّل فيها `start-host.bat`:

1. أنشئ رمز وصول شخصي (**Personal Access Token**) من حسابك في GitHub بصلاحية **`repo`** (أو `Contents: Read and write` في Fine-grained tokens).
2. افتح ملف `backend/.env` (يتم إنشاؤه تلقائياً من `backend/.env.example` عند أول تشغيل) وأضف الرمز:
   ```env
   GITHUB_TOKEN=ghp_xxxxxxxxxxxxxxxxxxxx
   GITHUB_REPO=marco-3443/mc-control-panel
   GITHUB_BRANCH=main
   ```
3. عند تشغيل `start-host.bat`، سيقوم الوكيل تلقائياً بتحديث ملف `frontend/public/tunnel-config.json` على GitHub فور توليد رابط النفق، لتتصل لوحة التحكم بالخادم تلقائياً دون أي نسخ أو لصق.

---

## التشغيل المحلي على Windows

1. تأكد من تثبيت **Node.js 20+** وجافا (**Java 21** لخوادم جافا) على جهازك.
2. ضع ملف الخادم (`server.jar` لـ Paper/Purpur/Fabric/Forge أو `bedrock_server.exe` لبيدروك) داخل مجلد الخادم في `backend/servers/survival-java/`.
3. شغّل الملف **`start-host.bat`** بنقرة واحدة.
4. افتح رابط لوحة التحكم على GitHub Pages:
   `https://marco-3443.github.io/mc-control-panel/`
5. سجّل الدخول بحساب المالك الافتراضي:
   - **اسم المستخدم:** `admin`
   - **كلمة المرور:** `admin123` *(يُرجى تغييرها فور تسجيل الدخول)*

---

## البنية المعمارية

راجع ملف [`docs/ARCHITECTURE_REA.md`](docs/ARCHITECTURE_REA.md) للاطلاع على تفاصيل الهندسة العكسية لأنماط Pterodactyl Panel & Wings وبروتوكول WebSocket ونظام المتغيرات.
