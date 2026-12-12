export type LogLevel = 'info' | 'warn' | 'error' | 'system';

export interface TranslatedLogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  raw: string;
  arabic: string;
}

let logSeq = 0;

function detectLevel(line: string, isStderr: boolean): LogLevel {
  if (isStderr || /\b(ERROR|FATAL|SEVERE|Exception)\b/i.test(line)) {
    return 'error';
  }
  if (/\b(WARN|WARNING)\b/i.test(line)) {
    return 'warn';
  }
  return 'info';
}

export function translateLogLine(rawLine: string, isStderr = false): TranslatedLogEntry {
  const raw = rawLine.replace(/\r?\n$/, '');
  const level = detectLevel(raw, isStderr);
  const timestamp = new Date().toISOString();
  const id = `${Date.now()}-${++logSeq}`;

  let arabic = raw;

  // Java & Bedrock Startup / Readiness
  if (/Starting minecraft server version\s+([^\s]+)/i.test(raw)) {
    const version = raw.match(/Starting minecraft server version\s+([^\s]+)/i)?.[1] ?? '';
    arabic = `[النظام] جاري بدء تشغيل خادم ماين كرافت الإصدار (${version})...`;
  } else if (/Loading libraries, please wait/i.test(raw)) {
    arabic = `[النظام] جاري تحميل المكتبات البرمجية، يرجى الانتظار...`;
  } else if (/Starting Server/i.test(raw) && !/Starting minecraft/i.test(raw)) {
    arabic = `[بيدروك] جاري تهيئة وبدء تشغيل خادم بيدروك...`;
  } else if (/Server started\./i.test(raw)) {
    arabic = `[جاهز] تم تشغيل خادم بيدروك بنجاح وهو جاهز لاستقبال اللاعبين!`;
  } else if (/Done \(([^)]+)\)! For help, type "help"/i.test(raw)) {
    const duration = raw.match(/Done \(([^)]+)\)/i)?.[1] ?? '';
    arabic = `[جاهز] اكتمل تشغيل الخادم بنجاح خلال (${duration}) وهو جاهز لاستقبال اللاعبين!`;
  } else if (/Preparing level\s+"([^"]+)"/i.test(raw)) {
    const world = raw.match(/Preparing level\s+"([^"]+)"/i)?.[1] ?? '';
    arabic = `[العالم] جاري تحضير وتحميل عالم (${world})...`;
  } else if (/Preparing spawn area:\s*(\d+%)/i.test(raw)) {
    const pct = raw.match(/Preparing spawn area:\s*(\d+%)/i)?.[1] ?? '';
    arabic = `[العالم] جاري تجهيز منطقة البداية: ${pct}`;
  } else if (/Stopping the server/i.test(raw) || /Server stop requested/i.test(raw)) {
    arabic = `[إيقاف] جاري إيقاف الخادم وحفظ البيانات بأمان...`;
  } else if (/Saving chunks for level/i.test(raw) || /Saving the game/i.test(raw)) {
    arabic = `[حفظ] جاري حفظ بيانات العالم والأجزاء...`;
  } else if (/ThreadedAnvilChunkStorage: All dimensions are saved/i.test(raw)) {
    arabic = `[حفظ] تم حفظ جميع الأبعاد والعوالم بنجاح.`;
  } else if (/You need to agree to the EULA/i.test(raw)) {
    arabic = `[تنبيه حرج] يجب الموافقة على اتفاقية الترخيص (EULA) من إعدادات الخادم قبل التشغيل.`;
  } else if (/FAILED TO BIND TO PORT/i.test(raw) || /Address already in use/i.test(raw)) {
    arabic = `[خطأ] فشل حجز المنفذ (Port)؛ المنفذ قيد الاستخدام من قبل عملية أخرى.`;
  } else if (/OutOfMemoryError/i.test(raw)) {
    arabic = `[خطأ حرج] نفدت ذاكرة الوصول العشوائي (RAM) المخصصة للخادم.`;
  } else if (/Can't keep up! Is the server overloaded\?/i.test(raw)) {
    arabic = `[تحذير أداء] الخادم يعاني من ضغط مرتفع ولا يستطيع مجاراة التوقيت (Overloaded).`;
  }
  // Player joins & leaves (Java)
  else if (/:\s+([A-Za-z0-9_]{2,24}) joined the game/i.test(raw)) {
    const player = raw.match(/:\s+([A-Za-z0-9_]{2,24}) joined the game/i)?.[1] ?? '';
    arabic = `[دخول لاعب] انضم اللاعب (${player}) إلى الخادم.`;
  } else if (/:\s+([A-Za-z0-9_]{2,24}) left the game/i.test(raw)) {
    const player = raw.match(/:\s+([A-Za-z0-9_]{2,24}) left the game/i)?.[1] ?? '';
    arabic = `[خروج لاعب] غادر اللاعب (${player}) الخادم.`;
  } else if (/UUID of player ([^\s]+) is ([a-f0-9-]+)/i.test(raw)) {
    const m = raw.match(/UUID of player ([^\s]+) is ([a-f0-9-]+)/i);
    arabic = `[مصادقة] تم التحقق من هوية اللاعب (${m?.[1] ?? ''}) — المعرف: ${m?.[2] ?? ''}`;
  }
  // Player joins & leaves (Bedrock)
  else if (/Player connected:\s*([^,]+),/i.test(raw)) {
    const player = raw.match(/Player connected:\s*([^,]+),/i)?.[1]?.trim() ?? '';
    arabic = `[دخول لاعب] اتصل اللاعب (${player}) بخادم بيدروك.`;
  } else if (/Player disconnected:\s*([^,]+),/i.test(raw)) {
    const player = raw.match(/Player disconnected:\s*([^,]+),/i)?.[1]?.trim() ?? '';
    arabic = `[خروج لاعب] انقطع اتصال اللاعب (${player}) عن خادم بيدروك.`;
  }
  // Plugins / Mods loading
  else if (/Enabling\s+([^\s]+)\s+v([^\s]+)/i.test(raw)) {
    const m = raw.match(/Enabling\s+([^\s]+)\s+v([^\s]+)/i);
    arabic = `[إضافة] جاري تفعيل الإضافة (${m?.[1] ?? ''}) الإصدار ${m?.[2] ?? ''}.`;
  } else if (/Loading\s+(\d+)\s+mods/i.test(raw)) {
    const count = raw.match(/Loading\s+(\d+)\s+mods/i)?.[1] ?? '0';
    arabic = `[مودات] جاري تحميل (${count}) مودات...`;
  }
  // Chat messages <Player> msg
  else if (/:\s+<([A-Za-z0-9_]{2,24})>\s+(.+)$/.test(raw)) {
    const m = raw.match(/:\s+<([A-Za-z0-9_]{2,24})>\s+(.+)$/);
    arabic = `[محادثة] ${m?.[1] ?? ''}: ${m?.[2] ?? ''}`;
  }
  // Generic fallback prefixing severity in Arabic while preserving technical detail
  else if (level === 'error') {
    arabic = `[خطأ تقني] ${raw}`;
  } else if (level === 'warn') {
    arabic = `[تحذير] ${raw}`;
  }

  return {
    id,
    timestamp,
    level,
    raw,
    arabic,
  };
}
