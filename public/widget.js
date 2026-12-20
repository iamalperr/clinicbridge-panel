/**
 * ClinicBridge AI Widget v6.0 — Shadow DOM + Full i18n
 * https://widget.clinicbridge-ai.com/widget.js
 *
 * Usage:
 *   <script src="..." data-clinic-id="CLINIC_ID" async></script>
 *   <script src="..." data-clinic-id="CLINIC_ID" data-language="tr" async></script>
 *   <script src="..." data-clinic-id="CLINIC_ID" data-language="en" data-debug="true" async></script>
 *   <script src="..." data-clinic-id="CLINIC_ID" data-locale="en" async></script>
 *
 * What's new in v6.4.1:
 *   - Live-support buttons use the reply's language (replyLanguage from the chat
 *     API), not the host page language; Arabic buttons render right-to-left
 *
 * v6.4.0:
 *   - WhatsApp / Telegram live-support buttons when the chat reply carries
 *     whatsappNumber / telegramLink; clicks are logged as redirect events
 *
 * v6.3.0:
 *   - Host page locale (<html lang>) beats browser language
 *   - data-language / data-locale explicit embed locale
 *   - ClinicBridgeWidget.setLang() for SPA language switches
 *   - Single resolvedLang drives privacy/KVKK + chrome + greetings
 */
(function (w, d) {
  'use strict';
  // Test harness entry only: host pages never define __cbwTestHooks.
  if (w.__cbwTestHooks && typeof w.__cbwTestHooks === 'object') {
    w.__cbwTestHooks.liveSupport = {
      whatsAppHref: liveSupportWhatsAppHref,
      telegramHref: liveSupportTelegramHref,
      buildButtons: buildLiveSupportButtons,
      sendChannelClick: sendLiveSupportChannelClick,
      pickLang: pickLiveSupportLang,
      copy: liveSupportCopy,
    };
    return;
  }
  if (w.__cbwLoaded) return;

  var scriptEl = d.currentScript || d.querySelector('script[data-preview-id], script[data-clinic-id], script[data-agency-id], script[data-agency-slug]');
  var previewId = (scriptEl && scriptEl.dataset.previewId) || '';

  // ── Domain guard ─────────────────────────────────────────────────────────────
  // Preview mode is allowed on the marketing site. Live clinic embeds stay blocked there.
  var _host = w.location.hostname;
  var _blocked = [
    'clinicbridge-ai.com', 'www.clinicbridge-ai.com',
    'app.clinicbridge-ai.com', 'widget.clinicbridge-ai.com',
    'localhost', '127.0.0.1',
  ];
  if (!previewId && _blocked.indexOf(_host) !== -1) return;
  // ─────────────────────────────────────────────────────────────────────────────

  w.__cbwLoaded = true;

  var agencySlug = (scriptEl && (scriptEl.dataset.agencyId || scriptEl.dataset.agencySlug)) || '';
  var clinicId  = previewId ? ('preview_' + previewId) : ((scriptEl && scriptEl.dataset.clinicId) || agencySlug || 'demo');
  var previewTitle = (scriptEl && scriptEl.dataset.previewTitle) || '';
  var previewColor = (scriptEl && scriptEl.dataset.previewColor) || '';
  // Explicit embed locale: data-language or data-locale ("tr" | "en")
  var embedLang = (scriptEl && (scriptEl.dataset.language || scriptEl.dataset.locale)) || null;
  var embedTestMode = (scriptEl && scriptEl.dataset.testMode) === 'true';
  var debugMode = scriptEl && scriptEl.dataset.debug === 'true';
  var API_BASE  = 'https://app.clinicbridge-ai.com';
  var POLL_MS   = 5000;
  var VERSION   = '6.4.1';
  /* ── Session ID ── */
  var sessionId = 'sess_' + Date.now() + '_' + Math.random().toString(36).slice(2, 9);

  function readPartnerRef() {
    try {
      var params = new URLSearchParams(w.location.search || '');
      var names = ['ref', 'partner', 'utm_source'];
      var found = '';
      for (var i = 0; i < names.length; i++) {
        var v = (params.get(names[i]) || '').trim();
        if (v) { found = v.slice(0, 120); break; }
      }
      var key = 'cb_partner_ref';
      if (found) {
        var payload = JSON.stringify({ v: found, exp: Date.now() + 30 * 24 * 60 * 60 * 1000 });
        try { w.localStorage.setItem(key, payload); } catch (e1) {}
        try { d.cookie = key + '=' + encodeURIComponent(payload) + ';path=/;max-age=' + (30 * 24 * 60 * 60); } catch (e2) {}
        return found;
      }
      try {
        var stored = w.localStorage.getItem(key);
        if (stored) {
          var parsed = JSON.parse(stored);
          if (parsed && parsed.v && (!parsed.exp || parsed.exp > Date.now())) return String(parsed.v);
        }
      } catch (e3) {}
    } catch (e) {}
    return '';
  }
  var partnerRef = readPartnerRef();
  var agencySession = { sessionId: sessionId, partnerRef: partnerRef || undefined };
  var pendingAgencyAction = null;

  console.log('[WIDGET_VERSION]', {
    commit: 'live-support-buttons',
    apiHost: API_BASE,
    widgetScriptUrl: scriptEl ? scriptEl.src : 'unknown',
    testMode: embedTestMode
  });

  /* ── Debug helper ── */
  function dbg() {
    if (!debugMode) return;
    var args = Array.prototype.slice.call(arguments);
    args.unshift('[ClinicBridge Widget v' + VERSION + ']');
    console.log.apply(console, args);
  }

  /* ── Language resolver (mirrors lib/widget/resolveWidgetLocale.ts) ───────────
     Priority:
       1. explicit user selection (session)
       2. data-language / data-locale embed attr
       3. host document <html lang>
       4. browser preferred language(s)
       5. clinic defaultLanguage (when not "auto")
       6. product default ("en")
  ──────────────────────────────────────────────────────────────────────────── */
  function agencyConsentLabel(lang, action) {
    var labels = {
      tr: { accept: 'Kabul Ediyorum', decline: 'Reddediyorum' },
      en: { accept: 'I Accept', decline: 'I Decline' },
      de: { accept: 'Ich stimme zu', decline: 'Ich lehne ab' },
      nl: { accept: 'Ik ga akkoord', decline: 'Ik weiger' },
      sv: { accept: 'Jag godkänner', decline: 'Jag avböjer' }
    };
    var pack = labels[lang] || labels.en;
    return pack[action] || labels.en[action];
  }

  function normalizeLocale(raw) {
    if (!raw || typeof raw !== 'string') return null;
    var primary = raw.trim().toLowerCase().replace(/_/g, '-').split('-')[0];
    if (primary === 'tr' || primary === 'en' || primary === 'nl' || primary === 'sv' || primary === 'de') return primary;
    if (previewId && (primary === 'ar' || primary === 'ru')) return primary;
    return null;
  }

  function readHostDocumentLocale() {
    try {
      var lang = d.documentElement && d.documentElement.lang;
      return (typeof lang === 'string' && lang.trim()) ? lang.trim() : null;
    } catch (e) {
      return null;
    }
  }

  function readBrowserLocales() {
    var list = [];
    try {
      if (navigator.languages && navigator.languages.length) {
        for (var i = 0; i < navigator.languages.length; i++) list.push(navigator.languages[i]);
      } else if (navigator.language) {
        list.push(navigator.language);
      }
    } catch (e) { /* ignore */ }
    return list;
  }

  /** @type {string|null} session-locked user choice inside the widget */
  var userSelectedLang = null;

  function resolveLang(cfg) {
    var productDefault = 'en';

    var user = normalizeLocale(userSelectedLang);
    if (user) {
      return { lang: user, source: 'user-selected' };
    }

    var explicit = normalizeLocale(embedLang);
    if (explicit) {
      return { lang: explicit, source: 'embed-attr (data-language/data-locale="' + embedLang + '")' };
    }

    var host = normalizeLocale(readHostDocumentLocale());
    if (host) {
      return { lang: host, source: 'host-document (html[lang])' };
    }

    var browsers = readBrowserLocales();
    for (var i = 0; i < browsers.length; i++) {
      var b = normalizeLocale(browsers[i]);
      if (b) {
        return { lang: b, source: 'browser (' + browsers[i] + ')' };
      }
    }

    if (cfg && cfg.defaultLanguage && cfg.defaultLanguage !== 'auto') {
      var clinic = normalizeLocale(cfg.defaultLanguage);
      if (clinic) {
        return { lang: clinic, source: 'clinic-default="' + cfg.defaultLanguage + '"' };
      }
    }

    return { lang: productDefault, source: 'product-default' };
  }

  /* ── System strings (locale-aware) ── */
  var SYS = {
    tr: {
      online:    'Çevrimiçi',
      justNow:   'Az önce',
      send:      'Gönder',
      powered:   'ClinicBridge AI ile desteklenmektedir',
      noReply:   'Üzgünüm, şu an yanıt üretemiyorum. Lütfen kliniğimizi arayın.',
      connErr:   'Bağlantı hatası oluştu. Lütfen kliniğimizi doğrudan arayın. 📞',
      closeAria: 'Kapat',
      openAria:  'ClinicBridge AI Asistanı Aç',
      consentTitle: 'KVKK ve Gizlilik',
      consentText: 'Yapay zekâ asistanımızla yapacağınız görüşmelerde paylaştığınız bilgiler hizmet kalitesi amacıyla işlenebilir. Devam ederek {LINK}’ni okuduğunuzu ve kabul ettiğinizi onaylamış olursunuz.',
      consentLinkText: 'Aydınlatma Metni',
      consentAccept: 'Kabul Ediyorum ve Devam Et',
      consentDecline: 'Reddet',
    },
    en: {
      online:    'Online',
      justNow:   'Just now',
      send:      'Send',
      powered:   'Powered by ClinicBridge AI',
      noReply:   'Sorry, I cannot respond right now. Please call the clinic.',
      connErr:   'Connection error. Please call the clinic directly. 📞',
      closeAria: 'Close',
      openAria:  'Open ClinicBridge AI Assistant',
      consentTitle: 'Privacy & Data Protection',
      consentText: 'Information you share with our AI assistant may be processed to improve service quality. By continuing, you acknowledge that you have read and accepted the {LINK}.',
      consentLinkText: 'Privacy Notice',
      consentAccept: 'Accept and Continue',
      consentDecline: 'Decline',
    },
    de: {
      online: 'Online', justNow: 'Gerade eben', send: 'Senden',
      powered: 'Unterstützt von ClinicBridge AI',
      noReply: 'Ich kann gerade nicht antworten. Bitte rufen Sie die Klinik an.',
      connErr: 'Verbindungsfehler. Bitte rufen Sie die Klinik direkt an.',
      closeAria: 'Schließen', openAria: 'Assistent öffnen',
      consentTitle: 'Datenschutz', consentText: 'Bitte lesen Sie den {LINK}.',
      consentLinkText: 'Hinweis', consentAccept: 'Akzeptieren', consentDecline: 'Ablehnen',
    },
    ar: {
      online: 'متصل', justNow: 'الآن', send: 'إرسال',
      powered: 'بدعم من ClinicBridge AI',
      noReply: 'لا أستطيع الرد الآن. يرجى الاتصال بالعيادة.',
      connErr: 'خطأ في الاتصال. يرجى الاتصال بالعيادة مباشرة.',
      closeAria: 'إغلاق', openAria: 'فتح المساعد',
      consentTitle: 'الخصوصية', consentText: 'يرجى قراءة {LINK}.',
      consentLinkText: 'الإشعار', consentAccept: 'موافق', consentDecline: 'رفض',
    },
    ru: {
      online: 'Онлайн', justNow: 'Только что', send: 'Отправить',
      powered: 'На базе ClinicBridge AI',
      noReply: 'Сейчас не могу ответить. Позвоните в клинику.',
      connErr: 'Ошибка соединения. Позвоните в клинику напрямую.',
      closeAria: 'Закрыть', openAria: 'Открыть ассистента',
      consentTitle: 'Конфиденциальность', consentText: 'Прочитайте {LINK}.',
      consentLinkText: 'уведомление', consentAccept: 'Принять', consentDecline: 'Отклонить',
    },
    nl: {
      online: 'Online', justNow: 'Zojuist', send: 'Versturen',
      powered: 'Mogelijk gemaakt door ClinicBridge AI',
      noReply: 'Sorry, ik kan nu niet antwoorden. Bel de kliniek.',
      connErr: 'Verbindingsfout. Bel de kliniek rechtstreeks.',
      closeAria: 'Sluiten', openAria: 'Assistent openen',
      consentTitle: 'Privacy en gegevensbescherming',
      consentText: 'Informatie die u deelt met onze AI-assistent kan worden verwerkt om de service te verbeteren. Door verder te gaan bevestigt u dat u de {LINK} heeft gelezen en aanvaard.',
      consentLinkText: 'privacyverklaring', consentAccept: 'Accepteren en doorgaan', consentDecline: 'Weigeren',
    },
    sv: {
      online: 'Online', justNow: 'Nyss', send: 'Skicka',
      powered: 'Drivs av ClinicBridge AI',
      noReply: 'Jag kan inte svara just nu. Ring kliniken.',
      connErr: 'Anslutningsfel. Ring kliniken direkt.',
      closeAria: 'Stäng', openAria: 'Öppna assistenten',
      consentTitle: 'Integritet och dataskydd',
      consentText: 'Information du delar med vår AI-assistent kan behandlas för att förbättra tjänsten. Genom att fortsätta bekräftar du att du har läst och godkänt {LINK}.',
      consentLinkText: 'integritetsmeddelandet', consentAccept: 'Godkänn och fortsätt', consentDecline: 'Avböj',
    },
  };

  var PREVIEW_CHIPS = [
    "I'm in London, how much are zirconia crowns?",
    'Wie lange muss ich für Implantate in Istanbul bleiben?',
    'كم سعر ابتسامة هوليود؟',
    'Doktorlarınız kim?',
    'Randevu almak istiyorum',
  ];

  /* ── Default per-language messages ── */
  var DEF_MSG = {
    tr: {
      greetingMessage:  'Merhaba! Size nasıl yardımcı olabiliriz?',
      inputPlaceholder: 'Bir mesaj yazın...',
      tooltipMessage:   'Merhaba, size nasıl yardımcı olabiliriz?',
      quickActions:     ['Randevu almak istiyorum', 'Hizmetleriniz nelerdir?', 'Kliniğiniz nerede?'],
    },
    en: {
      greetingMessage:  'Hello! How can we help you?',
      inputPlaceholder: 'Type your message...',
      tooltipMessage:   'Hello, how can we help you?',
      quickActions:     ['Book an appointment', 'What services do you offer?', 'Where is your clinic?'],
    },
    de: {
      greetingMessage: 'Guten Tag! Wie können wir helfen?',
      inputPlaceholder: 'Schreiben Sie eine Nachricht...',
      tooltipMessage: 'Guten Tag, wie können wir helfen?',
      quickActions: ['Ich möchte einen Termin', 'Welche Behandlungen gibt es?', 'Wo ist die Klinik?'],
    },
    ar: {
      greetingMessage: 'مرحباً! كيف يمكننا مساعدتكم؟',
      inputPlaceholder: 'اكتبوا رسالتكم...',
      tooltipMessage: 'مرحباً، كيف يمكننا المساعدة؟',
      quickActions: ['أريد موعداً', 'ما العلاجات المتوفرة؟', 'أين تقع العيادة؟'],
    },
    ru: {
      greetingMessage: 'Здравствуйте! Чем мы можем помочь?',
      inputPlaceholder: 'Напишите сообщение...',
      tooltipMessage: 'Здравствуйте, чем мы можем помочь?',
      quickActions: ['Хочу записаться', 'Какие есть услуги?', 'Где находится клиника?'],
    },
    nl: {
      greetingMessage: 'Hallo! Hoe kunnen we u helpen?',
      inputPlaceholder: 'Typ een bericht...',
      tooltipMessage: 'Hallo, hoe kunnen we u helpen?',
      quickActions: ['Ik wil een afspraak', 'Welke behandelingen bieden jullie?', 'Waar is de kliniek?'],
    },
    sv: {
      greetingMessage: 'Hej! Hur kan vi hjälpa dig?',
      inputPlaceholder: 'Skriv ett meddelande...',
      tooltipMessage: 'Hej, hur kan vi hjälpa dig?',
      quickActions: ['Jag vill boka en tid', 'Vilka behandlingar erbjuder ni?', 'Var ligger kliniken?'],
    },
  };

  /* ── Show-bubbles defaults ── */
  var DEF_BUBBLES = {
    enabled: true, displayMode: 'rotate',
    messages: {
      tr: ['Randevu almak ister misiniz?', 'Size nasıl yardımcı olabiliriz?'],
      en: ['Want to book an appointment?', 'How can we help you?'],
    },
    timing:   { initialDelaySeconds: 3, rotationIntervalSeconds: 6 },
    behavior: { hideAfterOpen: true, showOncePerSession: false, disableOnMobile: false },
  };

  /* ── Widget defaults ── */
  var DEF = {
    title: 'ClinicBridge AI',
    primaryColor: '#6366f1',
    position: 'bottom-right',
    showAvatar: true,
    showOnlineStatus: true,
    defaultLanguage: 'auto',
    testMode: false,
    testModeMessage: {
      tr: 'Merhaba, şu anda dijital asistanımızın kurulum süreci devam ediyor. Çok yakında sorularınızı buradan yanıtlayabileceğiz. Randevu ve detaylı bilgi için lütfen kliniğimizle doğrudan iletişime geçiniz.',
      en: 'Hello, our digital assistant is currently being prepared. Very soon, we’ll be able to answer your questions here. For appointments or detailed information, please contact the clinic directly.'
    },
    launcher: {
      shape: "rounded_square",
      position: "bottom_right",
      size: "medium",
      icon: "sparkle",
      text: "Asistan ile konuş",
      showText: false,
      showOnlineIndicator: true,
      showNotificationDot: false,
      tooltipEnabled: true,
      tooltipMessage: "Merhaba 👋",
      tooltipDelaySeconds: 2,
      tooltipAutoHide: true,
    },
    showBubbles: DEF_BUBBLES,
    messages: DEF_MSG,
  };

  /* ─── Fetch config (no-cache) ─── */
  function fetchCfg(cb) {
    if (previewId) {
      cb({
        title: previewTitle || 'ClinicBridge AI',
        primaryColor: previewColor || '#0EA5E9',
        defaultLanguage: 'auto',
        testMode: false,
        showBubbles: { enabled: false, displayMode: 'disabled' },
      });
      return;
    }
    fetch(API_BASE + (agencySlug ? '/api/public/agency-widget-settings/' + agencySlug : '/api/public/widget-settings/' + clinicId), {
      cache:   'no-store',
      headers: { Accept: 'application/json' },
    })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (data) { cb(data || {}); })
    .catch(function () { cb({}); });
  }

  /* ─── Deep-merge config with defaults ─── */
  function mergeConfig(cfg) {
    var s = Object.assign({}, DEF, cfg);

    // Merge show-bubbles
    var sb = Object.assign({}, DEF_BUBBLES, s.showBubbles);
    sb.messages  = Object.assign({}, DEF_BUBBLES.messages,  (s.showBubbles || {}).messages);
    sb.timing    = Object.assign({}, DEF_BUBBLES.timing,    (s.showBubbles || {}).timing);
    sb.behavior  = Object.assign({}, DEF_BUBBLES.behavior,  (s.showBubbles || {}).behavior);
    s.showBubbles = sb;

    // Merge i18n messages
    var msgs = {
      tr: Object.assign({}, DEF_MSG.tr),
      en: Object.assign({}, DEF_MSG.en),
      nl: Object.assign({}, DEF_MSG.nl),
      sv: Object.assign({}, DEF_MSG.sv),
    };
    if (cfg.messages) {
      if (cfg.messages.tr) msgs.tr = Object.assign({}, DEF_MSG.tr, cfg.messages.tr);
      if (cfg.messages.en) msgs.en = Object.assign({}, DEF_MSG.en, cfg.messages.en);
      if (cfg.messages.nl) msgs.nl = Object.assign({}, DEF_MSG.nl, cfg.messages.nl);
      if (cfg.messages.sv) msgs.sv = Object.assign({}, DEF_MSG.sv, cfg.messages.sv);
    }
    // Back-compat: if old config has flat welcomeMessage/placeholder and no messages.tr
    if (cfg.welcomeMessage && !cfg.messages) msgs.tr.greetingMessage  = cfg.welcomeMessage;
    if (cfg.placeholder    && !cfg.messages) msgs.tr.inputPlaceholder = cfg.placeholder;
    s.messages = msgs;

    dbg('Merged config:', { title: s.title, color: s.primaryColor, defaultLanguage: s.defaultLanguage, messages: s.messages });
    return s;
  }

  /* ─── Get locale for a specific language ─── */
  function getLocale(s, lang) {
    var m = s.messages && s.messages[lang];
    var d = DEF_MSG[lang] || DEF_MSG.en;
    var locale = {
      greetingMessage:  (m && m.greetingMessage)  || d.greetingMessage,
      inputPlaceholder: (m && m.inputPlaceholder) || d.inputPlaceholder,
      tooltipMessage:   (m && m.tooltipMessage)   || d.tooltipMessage,
      quickActions:     (m && m.quickActions && m.quickActions.length) ? m.quickActions : d.quickActions,
    };
    dbg('Locale[' + lang + ']:', locale);
    return locale;
  }

  /* ─── SVGs ─── */
  var SVG_NS = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">';
  var ICONS = {
    tooth: SVG_NS + '<path d="M12 21a5.5 5.5 0 0 1-4.7-2.6c-.6-1-1.3-2.4-1.3-3.4C6 11 4 9 4 6.5A4.5 4.5 0 0 1 8.5 2c1.7 0 3 1.3 3.5 2.5C12.5 3.3 13.8 2 15.5 2A4.5 4.5 0 0 1 20 6.5c0 2.5-2 4.5-2 8.5 0 1-.7 2.4-1.3 3.4A5.5 5.5 0 0 1 12 21z"/><path d="M12 21v-4"/></svg>',
    chat: SVG_NS + '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    ai_sparkle: SVG_NS + '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/></svg>',
    medical_plus: SVG_NS + '<circle cx="12" cy="12" r="10"/><path d="M8 12h8"/><path d="M12 8v8"/></svg>',
    heart: SVG_NS + '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>',
    assistant: SVG_NS + '<path d="M12 8V4H8"/><rect width="16" height="12" x="4" y="8" rx="2"/><path d="M2 14h2"/><path d="M20 14h2"/><path d="M15 13v2"/><path d="M9 13v2"/></svg>',
    psychology: SVG_NS + '<path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 1.98-3A2.5 2.5 0 0 1 9.5 2Z"/><path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-1.98-3A2.5 2.5 0 0 0 14.5 2Z"/></svg>',
    beauty: SVG_NS + '<path d="M12 5a3 3 0 1 1-3 3m3-3a3 3 0 1 0 3 3m-3-3v14m0-14a3 3 0 1 0-3-3m3 3a3 3 0 1 1 3-3m-3 3a3 3 0 1 0-3 3m3-3a3 3 0 1 1 3 3m-3 3a3 3 0 1 0 3-3m-3 3a3 3 0 1 1-3-3"/></svg>',
    clinic: SVG_NS + '<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/><path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/><path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/><path d="M10 6h4"/><path d="M10 10h4"/><path d="M10 14h4"/><path d="M10 18h4"/></svg>',
    calendar: SVG_NS + '<rect width="18" height="18" x="3" y="4" rx="2" ry="2"/><line x1="16" x2="16" y1="2" y2="6"/><line x1="8" x2="8" y1="2" y2="6"/><line x1="3" x2="21" y1="10" y2="10"/></svg>',
    smile: SVG_NS + '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2"/><line x1="9" x2="9.01" y1="9" y2="9"/><line x1="15" x2="15.01" y1="9" y2="9"/></svg>',
    minimal: '<svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="3"/></svg>'
  };
  var AVT_SVG  = '<svg width="22" height="22" viewBox="0 0 30 30" fill="none"><path d="M15 3.5C12 3.5 9.5 5.8 9 8.8C8.4 6.2 6.4 4.5 5 4.5C5 4.5 6 10 8 13C9.3 15.2 10 18 10 21C10 23.5 11 26 12.8 26C14 26 14.8 24.8 15 22.8C15.2 24.8 16 26 17.2 26C19 26 20 23.5 20 21C20 18 20.7 15.2 22 13C24 10 25 4.5 25 4.5C23.6 4.5 21.6 6.2 21 8.8C20.5 5.8 18 3.5 15 3.5Z" fill="white" opacity="0.9"/></svg>';
  var AVATARS = {
    female_doctor: '<span style="font-size:24px;line-height:1">👩‍⚕️</span>',
    male_doctor: '<span style="font-size:24px;line-height:1">👨‍⚕️</span>',
    clinic_assistant: '<span style="font-size:24px;line-height:1">🧑‍💼</span>',
    minimal: SVG_NS + '<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/></svg>',
    default: AVT_SVG
  };
  function getAvatarHTML(s) {
    if (s.avatarType === 'custom' && s.customAvatarUrl) {
      return '<img src="' + s.customAvatarUrl + '" alt="Avatar" style="width:100%;height:100%;object-fit:cover;border-radius:50%"/>';
    }
    return AVATARS[s.avatarType] || AVATARS['default'];
  }
  var CLO_SVG  = '<svg width="16" height="16" fill="none" viewBox="0 0 24 24"><path d="M18 6L6 18M6 6l12 12" stroke="white" stroke-width="2.2" stroke-linecap="round"/></svg>';
  var SND_SVG  = '<svg width="17" height="17" fill="none" viewBox="0 0 24 24"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z" stroke="white" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  /* ─── CSS (injected into shadow root — fully isolated) ─── */
  function buildCSS(s) {
    var isLeft = s.launcher.position === 'bottom_left' || s.launcher.position === 'middle_left';
    var isMiddle = s.launcher.position === 'middle_left' || s.launcher.position === 'middle_right';
    var c = s.primaryColor;
    
    // Position
    var posCSS = previewId
      ? 'position:absolute;bottom:16px;right:16px;left:auto;top:auto;'
      : ('position:fixed;' +
        (isMiddle ? 'top:50%;transform:translateY(-50%);' : 'bottom:28px;') +
        (isLeft ? 'left:28px;right:auto;' : 'right:28px;left:auto;'));

    // Shape/Size
    var scale = s.launcher.size === 'small' ? 0.85 : (s.launcher.size === 'large' ? 1.15 : 1);
    var shape = s.launcher.shape || 'rounded_square';
    var lRadius = '18px'; var lWidth = '60px'; var lHeight = '60px'; var lPadding = '0';
    var lBg = c; var lShadow = '0 8px 28px ' + c + '70'; var lBorder = 'none'; var lColor = 'white';
    
    if (shape === 'circle') { lRadius = '50%'; }
    if (shape === 'square') { lRadius = '4px'; }
    if (shape === 'pill') { lRadius = '30px'; lWidth = 'auto'; lPadding = '0 24px'; }
    if (shape === 'chat_bubble') { lRadius = isLeft ? '24px 24px 24px 4px' : '24px 24px 4px 24px'; }
    if (shape === 'minimal') {
      lRadius = '50%'; lBg = 'transparent'; lShadow = 'none'; lColor = c;
    }

    if (s.launcher.showText && shape !== 'minimal') {
      lWidth = 'auto';
      lPadding = '0 20px';
    }

    return [
      /* ── Reset: everything inside the shadow root starts clean ── */
      '*, *::before, *::after{box-sizing:border-box;margin:0;padding:0;border:0;',
        'font:inherit;font-size:100%;line-height:normal;vertical-align:baseline;',
        'text-decoration:none;color:inherit;background:transparent;outline:none}',

      /* ── Host container ── */
      ':host{all:initial;' + posCSS + 'z-index:2147483640;display:flex;flex-direction:column;',
        'align-items:' + (isLeft ? 'flex-start' : 'flex-end') + ';gap:10px;',
        'font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",sans-serif;',
        'font-size:14px;line-height:1.5}',

      /* ── Bubbles ── */
      '#cbw-bubbles{display:flex;flex-direction:column;gap:8px}',
      '.cbw-bubble{background:#fff!important;border:1px solid ' + c + '25!important;',
        'border-radius:20px 20px 4px 20px!important;padding:10px 14px!important;',
        'font-size:13.5px!important;color:#1e293b!important;',
        'box-shadow:0 4px 18px rgba(0,0,0,.11)!important;',
        'display:flex!important;align-items:center!important;gap:9px!important;',
        'max-width:240px!important;line-height:1.4!important;cursor:pointer!important;',
        'animation:cbw-bubble-in .35s cubic-bezier(.34,1.56,.64,1)!important}',
      '.cbw-bubble:hover{box-shadow:0 6px 22px rgba(0,0,0,.15)!important;',
        'transform:translateX(' + (isLeft ? '' : '-') + '3px)!important}',
      '.cbw-bdot{width:8px!important;height:8px!important;border-radius:50%!important;',
        'background:' + c + '!important;flex-shrink:0!important}',
      '.cbw-bx{margin-left:auto!important;color:#94A3B8!important;',
        'font-size:16px!important;flex-shrink:0!important;line-height:1!important;cursor:pointer!important}',
      '@keyframes cbw-bubble-in{from{opacity:0;transform:translateY(10px) scale(.95)}to{opacity:1;transform:translateY(0) scale(1)}}',

      /* ── Launcher button ── */
      '#cbw-launcher{width:' + lWidth + '!important;height:' + lHeight + '!important;padding:' + lPadding + '!important;',
        'border-radius:' + lRadius + '!important;border:' + lBorder + '!important;cursor:pointer!important;',
        'background:' + lBg + '!important;color:' + lColor + '!important;',
        'box-shadow:' + lShadow + '!important;display:flex!important;gap:8px!important;',
        'align-items:center!important;justify-content:center!important;',
        'position:relative!important;transition:transform .25s!important;',
        'flex-shrink:0!important;outline:none!important;transform:scale(' + scale + ')!important;font-weight:600!important}',
      '#cbw-launcher:hover{transform:scale(' + (scale * 1.05).toFixed(2) + ') translateY(-2px)!important}',
      '#cbw-launcher *{pointer-events:none!important}',
      '#cbw-online-dot{position:absolute!important;top:-4px!important;right:-4px!important;',
        'width:14px!important;height:14px!important;border-radius:50%!important;',
        'background:#22C55E!important;border:2.5px solid #fff!important;',
        'animation:cbw-ping 2.5s infinite!important}',
      '@keyframes cbw-ping{0%,100%{box-shadow:0 0 0 0 rgba(34,197,94,.5)}60%{box-shadow:0 0 0 7px rgba(34,197,94,0)}}',

      /* ── Panel ── */
      '#cbw-panel{width:360px!important;background:#fff!important;border-radius:20px!important;',
        'box-shadow:0 20px 60px rgba(0,0,0,.15),0 0 0 1px rgba(0,0,0,.05)!important;',
        'overflow:hidden!important;display:flex!important;flex-direction:column!important;',
        'transform:scale(.88) translateY(24px)!important;',
        'transform-origin:bottom ' + (isLeft ? 'left' : 'right') + '!important;',
        'opacity:0!important;pointer-events:none!important;',
        'transition:all .32s cubic-bezier(.34,1.56,.64,1)!important;',
        'position:absolute!important;bottom:74px!important;',
        (isLeft ? 'left:0!important;right:auto!important;' : 'right:0!important;left:auto!important;') + '}',
      '#cbw-panel.cbw-open{transform:scale(1) translateY(0)!important;opacity:1!important;pointer-events:all!important}',

      /* ── Header ── */
      '#cbw-head{background:' + c + '!important;padding:17px 20px!important;',
        'display:flex!important;align-items:center!important;',
        'justify-content:space-between!important;flex-shrink:0!important}',
      '.cbw-hleft{display:flex!important;align-items:center!important;gap:12px!important}',
      '.cbw-avatar{width:40px!important;height:40px!important;border-radius:50%!important;',
        'background:rgba(255,255,255,.2)!important;display:flex!important;',
        'align-items:center!important;justify-content:center!important;flex-shrink:0!important}',
      '.cbw-hname{font-size:13.5px!important;font-weight:700!important;color:#fff!important;',
        'font-family:inherit!important;line-height:1.3!important}',
      '.cbw-hstatus{display:flex!important;align-items:center!important;gap:5px!important;',
        'font-size:12px!important;color:rgba(255,255,255,.85)!important;margin-top:3px!important}',
      '.cbw-sdot{width:7px!important;height:7px!important;border-radius:50%!important;',
        'background:#86EFAC!important;display:inline-block!important;flex-shrink:0!important}',
      '#cbw-close{background:rgba(255,255,255,.18)!important;border:none!important;',
        'border-radius:8px!important;cursor:pointer!important;padding:7px!important;',
        'display:flex!important;color:#fff!important;align-items:center!important;',
        'justify-content:center!important;transition:background .2s!important}',
      '#cbw-close:hover{background:rgba(255,255,255,.3)!important}',

      /* ── Messages area ── */
      '#cbw-msgs{flex:1!important;overflow-y:auto!important;padding:16px!important;',
        'display:flex!important;flex-direction:column!important;gap:12px!important;',
        'min-height:180px!important;max-height:260px!important;scroll-behavior:smooth!important;',
        'background:#fff!important}',
      '.cbw-msg{display:flex!important;flex-direction:column!important;gap:3px!important}',
      '.cbw-bubble-msg{padding:11px 15px!important;font-size:14px!important;',
        'line-height:1.65!important;max-width:86%!important;color:#1e293b!important;white-space:pre-wrap!important;',
        'font-family:inherit!important;word-break:break-word!important}',
      '.cbw-bot .cbw-bubble-msg{background:#F1F5F9!important;border-radius:4px 16px 16px 16px!important}',
      '.cbw-user{align-items:flex-end!important}',
      '.cbw-user .cbw-bubble-msg{background:' + c + '!important;color:#fff!important;',
        'border-radius:16px 4px 16px 16px!important}',
      '.cbw-ts{font-size:11px!important;color:#94A3B8!important;padding:0 4px!important;',
        'font-family:inherit!important}',
      '.cbw-user .cbw-ts{text-align:right!important}',

      /* ── Typing indicator ── */
      '.cbw-typing .cbw-bubble-msg{display:flex!important;gap:5px!important;',
        'align-items:center!important;padding:14px 18px!important}',
      '.cbw-tdot{width:8px!important;height:8px!important;border-radius:50%!important;',
        'background:#94A3B8!important;animation:cbw-bounce .8s infinite!important}',
      '.cbw-tdot:nth-child(2){animation-delay:.15s!important}',
      '.cbw-tdot:nth-child(3){animation-delay:.3s!important}',
      '@keyframes cbw-bounce{0%,80%,100%{transform:translateY(0)}40%{transform:translateY(-6px)}}',

      /* ── Quick action buttons ── */
      '#cbw-quick, .cbw-contextual{padding:10px 14px!important;display:flex!important;flex-direction:row!important;flex-wrap:wrap!important;',
        'gap:7px!important;border-top:1px solid #E2E8F0!important;flex-shrink:0!important;background:#fff!important;transition:all .3s ease!important}',
      '.cbw-contextual{border-top:none!important;padding:4px 14px 10px!important}',
      '.cbw-qbtn{background:' + c + '18!important;border:1.5px solid ' + c + '30!important;',
        'border-radius:12px!important;padding:8px 12px!important;font-size:12.5px!important;',
        'font-weight:600!important;color:' + c + '!important;cursor:pointer!important;',
        'text-align:center!important;transition:all .2s!important;font-family:inherit!important;',
        'line-height:1.3!important;white-space:normal!important;word-break:break-word!important;flex:1 1 auto!important}',
      '.cbw-qbtn:hover{background:' + c + '30!important;transform:translateY(-1px)!important}',

      /* ── Live support redirect buttons ── */
      '.cbw-ls{gap:8px!important;align-items:flex-start!important}',
      /* Keep the buttons on the assistant side when their direction differs from the panel's */
      ':host([dir="ltr"]) .cbw-ls[dir="rtl"],:host([dir="rtl"]) .cbw-ls[dir="ltr"]{align-items:flex-end!important}',
      '.cbw-lsbtn{display:inline-flex!important;align-items:center!important;gap:8px!important;',
        'padding:10px 16px!important;border-radius:8px!important;color:#fff!important;',
        'font-size:13px!important;font-weight:600!important;line-height:1.3!important;',
        'text-decoration:none!important;cursor:pointer!important;font-family:inherit!important;',
        'max-width:86%!important;transition:opacity .2s!important}',
      '.cbw-lsbtn:hover{opacity:.88!important}',
      '.cbw-lsbtn svg{flex-shrink:0!important}',
      '.cbw-lsbtn-wa{background:#25D366!important}',
      '.cbw-lsbtn-tg{background:#0088cc!important}',

      /* ── Input row ── */
      '#cbw-inputrow{display:flex!important;align-items:center!important;gap:8px!important;',
        'padding:12px 14px!important;border-top:1px solid #E2E8F0!important;',
        'flex-shrink:0!important;background:#fff!important}',
      '#cbw-input{flex:1!important;border:1.5px solid #E2E8F0!important;border-radius:10px!important;',
        'padding:10px 14px!important;font-size:14px!important;font-family:inherit!important;',
        'outline:none!important;transition:border-color .2s!important;',
        'color:#1e293b!important;background:#fff!important;line-height:1.5!important;',
        'width:100%!important}',
      '#cbw-input:focus{border-color:' + c + '!important;box-shadow:0 0 0 3px ' + c + '20!important}',
      '#cbw-send{width:38px!important;height:38px!important;border-radius:10px!important;',
        'border:none!important;cursor:pointer!important;background:' + c + '!important;',
        'display:flex!important;align-items:center!important;justify-content:center!important;',
        'flex-shrink:0!important;transition:transform .2s!important;color:#fff!important}',
      '#cbw-send:hover{transform:scale(1.08)!important}',

      /* ── Powered by ── */
      '#cbw-powered{text-align:center!important;font-size:11px!important;color:#94A3B8!important;',
        'padding:6px 14px 10px!important;border-top:1px solid #F1F5F9!important;',
        'background:#fff!important;font-family:inherit!important}',
      '#cbw-powered a{color:' + c + '!important;text-decoration:none!important;font-weight:600!important}',

      /* ── Responsive ── */
      '@media(max-width:480px){#cbw-panel{width:calc(100vw - 32px)!important;' + (isLeft ? 'left:4px!important' : 'right:-4px!important') + '}}',
    ].join('');
  }

  /* ─── Build DOM inside Shadow Root ─── */
  function buildDOM(hostEl, s, lang, sys) {
    var shadow = hostEl.attachShadow({ mode: 'open' });
    var locale = getLocale(s, lang);

    /* Get SVG icon based on config */
    var lIconSVG = ICONS[s.launcher.icon] || ICONS.tooth;

    /* Build launcher inner html */
    var launcherInner = lIconSVG;
    if (s.launcher.showText && s.launcher.shape !== 'minimal') {
      var lText = typeof s.launcher.text === 'string' 
        ? s.launcher.text 
        : (s.launcher.text && s.launcher.text[lang] ? s.launcher.text[lang] : (lang === 'tr' ? 'Asistan ile konuş' : 'Chat with assistant'));
      launcherInner += '<span>' + lText + '</span>';
    }
    if (s.launcher.showOnlineIndicator) {
      launcherInner += '<div id="cbw-online-dot"></div>';
    }

    /* CSS */
    var styleEl = d.createElement('style');
    styleEl.id  = 'cbw-style';
    styleEl.textContent = buildCSS(s);
    shadow.appendChild(styleEl);

    /* Bubbles container */
    var bubs = d.createElement('div');
    bubs.id   = 'cbw-bubbles';
    shadow.appendChild(bubs);

    /* Panel + Launcher */
    var wrapper = d.createElement('div');
    wrapper.style.position = 'relative';
    wrapper.innerHTML = [
      '<div id="cbw-panel" role="dialog" aria-hidden="true">',
        '<div id="cbw-head">',
          '<div class="cbw-hleft">',
            '<div class="cbw-avatar">' + getAvatarHTML(s) + '</div>',
            '<div>',
              '<span class="cbw-hname"></span>',
              '<div class="cbw-hstatus">',
                '<span class="cbw-sdot"></span>',
                '<span id="cbw-online-text">' + sys.online + '</span>',
              '</div>',
            '</div>',
          '</div>',
          '<button id="cbw-close" aria-label="' + sys.closeAria + '">' + CLO_SVG + '</button>',
        '</div>',
        '<div id="cbw-consent" style="display:none;flex-direction:column;flex:1;padding:24px;text-align:center;align-items:center;justify-content:center;background:#fff;z-index:10;">',
          '<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="' + s.primaryColor + '" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="margin-bottom:16px;opacity:0.9;">',
            '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>',
            '<polyline points="14 2 14 8 20 8"></polyline>',
            '<path d="M9 15l2 2 4-4"></path>',
          '</svg>',
          '<h3 id="cbw-consent-title" style="margin:0 0 12px;font-size:16px;color:#0f172a;font-family:inherit;">' + sys.consentTitle + '</h3>',
          '<p id="cbw-consent-text" style="margin:0 0 24px;font-size:13px;color:#475569;line-height:1.5;font-family:inherit;">' + 
            sys.consentText.replace('{LINK}', '<a href="' + ((s.privacy && s.privacy.privacyUrl) || 'https://app.clinicbridge-ai.com/kvkk') + '" target="_blank" rel="noopener noreferrer" style="color:' + s.primaryColor + ';text-decoration:underline;font-weight:500;">' + sys.consentLinkText + '</a>') + 
          '</p>',
          '<button id="cbw-consent-accept" style="width:100%;padding:12px;background:' + s.primaryColor + ';color:#fff;border:none;border-radius:8px;font-weight:600;cursor:pointer;margin-bottom:8px;transition:opacity .2s;font-family:inherit;">' + sys.consentAccept + '</button>',
          '<button id="cbw-consent-decline" style="width:100%;padding:10px;background:transparent;color:#64748b;border:none;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit;">' + sys.consentDecline + '</button>',
        '</div>',
        '<div id="cbw-chat" style="display:flex;flex-direction:column;flex:1;">',
          '<div id="cbw-msgs"></div>',
          '<div id="cbw-quick"></div>',
          '<div id="cbw-inputrow">',
            '<input id="cbw-input" type="text" autocomplete="off" placeholder="' + locale.inputPlaceholder + '"/>',
            '<button id="cbw-send" aria-label="' + sys.send + '">' + SND_SVG + '</button>',
          '</div>',
          '<div id="cbw-powered">',
            '<a href="https://clinicbridge-ai.com" target="_blank" rel="noopener">' + sys.powered + '</a>',
          '</div>',
        '</div>',
      '</div>',
      '<button id="cbw-launcher" aria-label="' + sys.openAria + '">',
        launcherInner,
      '</button>',
    ].join('');

    while (wrapper.firstChild) shadow.appendChild(wrapper.firstChild);

    return shadow;
  }

  /* ─── Apply settings to shadow root DOM ─── */
  function applySettings(shadow, s, lang, sys, firstTime) {
    var locale = getLocale(s, lang);
    
    if (!firstTime) {
      /* Update styles specifically for the panel color etc if needed */
      var styleEl = shadow.getElementById('cbw-style');
      if (styleEl) styleEl.textContent = buildCSS(s);
      
      /* Update launcher content if config changed */
      var launcherBtn = shadow.getElementById('cbw-launcher');
      if (launcherBtn) {
        /* Get SVG icon based on config */
        var lIconSVG = ICONS[s.launcher.icon] || ICONS.tooth;

        var launcherInner = lIconSVG;
        if (s.launcher.showText && s.launcher.shape !== 'minimal') {
          var lText = typeof s.launcher.text === 'string' 
            ? s.launcher.text 
            : (s.launcher.text && s.launcher.text[lang] ? s.launcher.text[lang] : (lang === 'tr' ? 'Asistan ile konuş' : 'Chat with assistant'));
          launcherInner += '<span>' + lText + '</span>';
        }
        if (s.launcher.showOnlineIndicator) {
          launcherInner += '<div id="cbw-online-dot"></div>';
        }
        launcherBtn.innerHTML = launcherInner;
      }
    }

    /* Title */
    var hname = shadow.querySelector('.cbw-hname');
    if (hname) hname.textContent = s.title || 'ClinicBridge AI';

    /* Online text */
    var onlineText = shadow.getElementById('cbw-online-text');
    if (onlineText) onlineText.textContent = sys.online;

    /* Online dot visibility */
    var onlineDot = shadow.getElementById('cbw-online-dot');
    if (onlineDot) onlineDot.style.display = s.showOnlineStatus ? '' : 'none';
    var hstatus = shadow.querySelector('.cbw-hstatus');
    if (hstatus) hstatus.style.display = s.showOnlineStatus ? '' : 'none';

    /* Avatar visibility and content */
    var avt = shadow.querySelector('.cbw-avatar');
    if (avt) {
      avt.style.display = s.showAvatar ? '' : 'none';
      if (!firstTime) avt.innerHTML = getAvatarHTML(s);
    }

    /* Input placeholder */
    var inp = shadow.getElementById('cbw-input');
    if (inp) inp.placeholder = locale.inputPlaceholder;

    var panelDir = shadow.getElementById('cbw-panel');
    if (panelDir) panelDir.setAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');

    /* Quick actions (first load only) */
    if (firstTime) {
      var quickEl = shadow.getElementById('cbw-quick');
      var hasInteracted = w.sessionStorage.getItem('cbw_hasUserInteracted_' + clinicId) === 'true';
      if (quickEl) {
        var chipSource = previewId ? PREVIEW_CHIPS : locale.quickActions;
        if (!hasInteracted && chipSource && chipSource.length > 0) {
          var initialActions = chipSource.slice(0, previewId ? chipSource.length : 4);
          quickEl.innerHTML = initialActions.map(function (qa) {
            return '<button class="cbw-qbtn">' + qa + '</button>';
          }).join('');
        } else {
          quickEl.style.setProperty('display', 'none', 'important');
        }
      }
    }

    /* Bubble texts */
    var sb = s.showBubbles || DEF.showBubbles || DEF_BUBBLES;
    var bubLang = (sb.messages && sb.messages[lang] && sb.messages[lang].length) ? lang : 'en';
    var texts = sb.messages[bubLang] ? sb.messages[bubLang].slice() : [];
    if (s.launcher.tooltipEnabled && locale.tooltipMessage) {
      // Prepend tooltip if not already there
      if (texts.indexOf(locale.tooltipMessage) === -1) {
        texts.unshift(locale.tooltipMessage);
      }
    }
    w.__cbwBubbleTexts    = texts;
    w.__cbwBubblesEnabled = (sb.enabled && sb.displayMode !== 'disabled') || s.launcher.tooltipEnabled;
    w.__cbwBubbleInterval = (sb.timing.rotationIntervalSeconds || 6) * 1000;
    w.__cbwBubbleDelay    = s.launcher.tooltipEnabled ? (s.launcher.tooltipDelaySeconds * 1000) : ((sb.timing.initialDelaySeconds || 3) * 1000);

    /* Welcome message (first load only) */
    if (firstTime) {
      var msgs = shadow.getElementById('cbw-msgs');
      if (msgs) appendMsg(shadow, locale.greetingMessage, false, sys.justNow, true);
    }
  }

  /* ─── Append a message bubble ─── */
  function appendMsg(shadow, text, isUser, timeLabel, isWelcome) {
    var msgs = shadow.getElementById('cbw-msgs');
    if (!msgs) return;
    var div = d.createElement('div');
    div.className = 'cbw-msg ' + (isUser ? 'cbw-user' : 'cbw-bot');
    var time = isWelcome
      ? timeLabel
      : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    div.innerHTML = '<div class="cbw-bubble-msg">' + text + '</div>' +
                    '<span class="cbw-ts">' + time + '</span>';
    msgs.appendChild(div);
    msgs.scrollTop = msgs.scrollHeight;
  }

  /* ─── Live support redirect buttons (WhatsApp / Telegram) ─── */
  function liveSupportCopy(lang) {
    var COPY = {
      tr: { wa: 'WhatsApp ile Bağlan', tg: 'Telegram ile Bağlan', prefill: 'Merhaba, web sitenizdeki asistan üzerinden yazıyorum.' },
      en: { wa: 'Connect on WhatsApp', tg: 'Connect on Telegram', prefill: 'Hello, I am writing via the assistant on your website.' },
      de: { wa: 'Über WhatsApp verbinden', tg: 'Über Telegram verbinden', prefill: 'Hallo, ich schreibe über den Assistenten auf Ihrer Website.' },
      fr: { wa: 'Contacter sur WhatsApp', tg: 'Contacter sur Telegram', prefill: 'Bonjour, je vous écris via l’assistant de votre site web.' },
      ar: { wa: 'تواصل عبر واتساب', tg: 'تواصل عبر تيليجرام', prefill: 'مرحباً، أكتب إليكم عبر المساعد على موقعكم.' },
      ru: { wa: 'Связаться в WhatsApp', tg: 'Связаться в Telegram', prefill: 'Здравствуйте, пишу через ассистента на вашем сайте.' },
    };
    return COPY[lang] || COPY.en;
  }

  /**
   * First supported language among the candidates, in priority order:
   * reply language → conversation language → clinic default → widget UI language.
   */
  function pickLiveSupportLang(candidates) {
    var supported = ['tr', 'en', 'de', 'fr', 'ar', 'ru'];
    for (var i = 0; i < (candidates || []).length; i++) {
      var raw = candidates[i];
      if (typeof raw !== 'string') continue;
      var primary = raw.trim().toLowerCase().replace(/_/g, '-').split('-')[0];
      if (supported.indexOf(primary) !== -1) return primary;
    }
    return 'en';
  }

  function liveSupportWhatsAppHref(raw, prefill) {
    if (typeof raw !== 'string') return '';
    var digits = raw.replace(/\D/g, '');
    if (digits.length < 8 || digits.length > 15) return '';
    var href = 'https://wa.me/' + digits;
    return prefill ? href + '?text=' + encodeURIComponent(prefill) : href;
  }

  function liveSupportTelegramHref(raw) {
    if (typeof raw !== 'string') return '';
    var value = raw.trim();
    return /^https:\/\/t\.me\/[A-Za-z0-9_]{5,32}\/?$/.test(value) ? value : '';
  }

  function liveSupportIcon(doc, channel) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '18');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'currentColor');
    svg.setAttribute('aria-hidden', 'true');
    var path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', channel === 'whatsapp'
      ? 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z'
      : 'M11.944 0A12 12 0 000 12a12 12 0 0012 12 12 12 0 0012-12A12 12 0 0012 0a12 12 0 00-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 01.171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z');
    svg.appendChild(path);
    return svg;
  }

  function liveSupportButton(doc, channel, href, label, onClick) {
    var a = doc.createElement('a');
    a.className = 'cbw-lsbtn ' + (channel === 'whatsapp' ? 'cbw-lsbtn-wa' : 'cbw-lsbtn-tg');
    a.setAttribute('href', href);
    a.setAttribute('target', '_blank');
    a.setAttribute('rel', 'noopener noreferrer');
    a.setAttribute('data-channel', channel);
    a.appendChild(liveSupportIcon(doc, channel));
    var text = doc.createElement('span');
    text.textContent = label || (channel === 'whatsapp' ? 'WhatsApp' : 'Telegram');
    a.appendChild(text);
    if (typeof onClick === 'function') {
      a.addEventListener('click', function () {
        try { onClick(channel); } catch (e) { /* never block the redirect */ }
      });
    }
    return a;
  }

  /** Returns null when neither channel is valid, so callers render nothing. */
  function buildLiveSupportButtons(doc, opts) {
    var waHref = liveSupportWhatsAppHref(opts && opts.whatsappNumber, opts && opts.waPrefill);
    var tgHref = liveSupportTelegramHref(opts && opts.telegramLink);
    if (!waHref && !tgHref) return null;
    var wrap = doc.createElement('div');
    wrap.className = 'cbw-msg cbw-bot cbw-ls';
    if (opts.lang) {
      wrap.setAttribute('lang', opts.lang);
      wrap.setAttribute('dir', opts.lang === 'ar' ? 'rtl' : 'ltr');
    }
    if (waHref) wrap.appendChild(liveSupportButton(doc, 'whatsapp', waHref, opts.waLabel, opts.onClick));
    if (tgHref) wrap.appendChild(liveSupportButton(doc, 'telegram', tgHref, opts.tgLabel, opts.onClick));
    return wrap;
  }

  function sendLiveSupportChannelClick(fetchFn, url, clinic, conversationId, channel) {
    if (typeof fetchFn !== 'function' || !conversationId) return;
    try {
      var pending = fetchFn(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        keepalive: true,
        body: JSON.stringify({
          clinicId: clinic,
          message: '[SYS:channel_click:' + channel + ']',
          conversationId: conversationId,
          history: [],
          _systemAction: { type: 'liveSupportChannelClick', channel: channel },
        }),
      });
      if (pending && typeof pending.catch === 'function') pending.catch(function () {});
    } catch (e) { /* logging must not block the redirect */ }
  }

  /* ─── Log conversation to Firestore ─── */
  function logMessage(userMessage, assistantMessage) {
    var body = { clinicId: clinicId, sessionId: sessionId };
    if (userMessage) body.userMessage = userMessage;
    if (assistantMessage) body.assistantMessage = assistantMessage;
    fetch(API_BASE + '/api/public/conversation-log', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify(body),
    }).catch(function () {});
  }

  /* ─── BOOT ─── */
  function boot() {
    var resolvedLang = 'en'; // will be finalized after first fetch
    var isTestMode   = false;
    var testModeMsg  = '';
    var shadow       = null;
    var isOpen       = false;
    var bubbleTimer  = null;
    var currentBubble = null;
    var pollTimer    = null;
    var lastHash     = '';
    var chatHistory  = [];
    var pendingApptData = null;
    var previewIntakeState = null;
    var currentPendingAction = null;
    var latestSettings = null;
    var latestRawCfg = null;
    var hostLangObserver = null;
    var conversationLang = null; // last replyLanguage the chat API returned

    /* Create host element (Shadow DOM container) */
    var hostEl = d.createElement('div');
    hostEl.id  = 'cbw-host';
    d.body.appendChild(hostEl);

    dbg('Boot | clinicId:', clinicId, '| embedLang:', embedLang, '| embedTestMode:', embedTestMode, '| debug:', debugMode, '| version:', VERSION);

    if (!previewId && clinicId && clinicId !== 'demo') {
      try {
        fetch(API_BASE + '/api/public/widget-ping', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clinicId: clinicId, domain: location.hostname })
        }).catch(function () {});
      } catch (e) {}
    }

    function currentSys() {
      return SYS[resolvedLang] || SYS.en;
    }

    function refreshLocaleDependentCopy() {
      if (!shadow || !latestSettings) return;
      var sys = currentSys();
      testModeMsg = (latestSettings.testModeMessage && latestSettings.testModeMessage[resolvedLang])
        || DEF.testModeMessage[resolvedLang]
        || DEF.testModeMessage.en;
      applySettings(shadow, latestSettings, resolvedLang, sys, false);
      updateConsentCopy(shadow, latestSettings, sys);

      /* Keep chrome + pre-chat copy aligned when host locale changes before interaction */
      var hasInteracted = w.sessionStorage.getItem('cbw_hasUserInteracted_' + clinicId) === 'true';
      if (!hasInteracted) {
        var locale = getLocale(latestSettings, resolvedLang);
        var quickEl = shadow.getElementById('cbw-quick');
        var chipSource = previewId ? PREVIEW_CHIPS : locale.quickActions;
        if (quickEl && chipSource && chipSource.length > 0) {
          var initialActions = chipSource.slice(0, previewId ? chipSource.length : 4);
          quickEl.innerHTML = initialActions.map(function (qa) {
            return '<button class="cbw-qbtn">' + qa + '</button>';
          }).join('');
          quickEl.style.setProperty('display', 'flex', 'important');
          quickEl.className = '';
        }
        var msgs = shadow.getElementById('cbw-msgs');
        if (msgs) {
          var bots = msgs.querySelectorAll('.cbw-msg.cbw-bot');
          if (bots.length === 1) {
            var bubble = bots[0].querySelector('.cbw-bubble-msg');
            if (bubble) bubble.textContent = locale.greetingMessage;
          } else if (bots.length === 0) {
            appendMsg(shadow, locale.greetingMessage, false, sys.justNow, true);
          }
        }
      }
    }

    function updateConsentCopy(shadowRoot, s, sys) {
      var title = shadowRoot.getElementById('cbw-consent-title');
      if (title) title.textContent = sys.consentTitle;
      var text = shadowRoot.getElementById('cbw-consent-text');
      if (text) {
        var privacyUrl = (s.privacy && s.privacy.privacyUrl) || 'https://app.clinicbridge-ai.com/kvkk';
        text.innerHTML = sys.consentText.replace(
          '{LINK}',
          '<a href="' + privacyUrl + '" target="_blank" rel="noopener noreferrer" style="color:' + s.primaryColor + ';text-decoration:underline;font-weight:500;">' + sys.consentLinkText + '</a>'
        );
      }
      var accept = shadowRoot.getElementById('cbw-consent-accept');
      if (accept) accept.textContent = sys.consentAccept;
      var decline = shadowRoot.getElementById('cbw-consent-decline');
      if (decline) decline.textContent = sys.consentDecline;
      var online = shadowRoot.getElementById('cbw-online-text');
      if (online) online.textContent = sys.online;
      var powered = shadowRoot.getElementById('cbw-powered');
      if (powered) {
        powered.innerHTML = '<a href="https://clinicbridge-ai.com" target="_blank" rel="noopener">' + sys.powered + '</a>';
      }
      var closeBtn = shadowRoot.getElementById('cbw-close');
      if (closeBtn) closeBtn.setAttribute('aria-label', sys.closeAria);
      var launcher = shadowRoot.getElementById('cbw-launcher');
      if (launcher) launcher.setAttribute('aria-label', sys.openAria);
      var sendBtn = shadowRoot.getElementById('cbw-send');
      if (sendBtn) sendBtn.setAttribute('aria-label', sys.send);
    }

    /**
     * Apply a new UI locale. When lockUserSelection is true, host/browser
     * changes will not override until the page reloads.
     */
    function applyResolvedLocale(nextLang, source, lockUserSelection) {
      var normalized = normalizeLocale(nextLang);
      if (!normalized) return false;
      if (!lockUserSelection && userSelectedLang) {
        dbg('Locale locked by user selection; ignoring', nextLang, '| source:', source);
        return false;
      }
      if (normalized === resolvedLang && !lockUserSelection) {
        dbg('Locale unchanged:', normalized, '| source:', source);
        return false;
      }
      if (lockUserSelection) userSelectedLang = normalized;
      resolvedLang = normalized;
      if (hostEl) hostEl.setAttribute('dir', resolvedLang === 'ar' ? 'rtl' : 'ltr');
      dbg('Locale applied:', resolvedLang, '| source:', source, '| locked:', !!userSelectedLang);
      refreshLocaleDependentCopy();
      return true;
    }

    function recomputeFromHost(reason) {
      if (userSelectedLang) return; // respect explicit in-widget lock
      if (normalizeLocale(embedLang)) return; // explicit embed attr wins over host changes
      var meta = resolveLang(latestRawCfg || {});
      if (meta.lang !== resolvedLang) {
        applyResolvedLocale(meta.lang, reason || meta.source, false);
      }
    }

    function watchHostLocale(rawCfg) {
      latestRawCfg = rawCfg || latestRawCfg;
      try {
        if (hostLangObserver) hostLangObserver.disconnect();
        hostLangObserver = new MutationObserver(function () {
          recomputeFromHost('host-document-mutation');
        });
        if (d.documentElement) {
          hostLangObserver.observe(d.documentElement, { attributes: true, attributeFilter: ['lang'] });
        }
      } catch (e) {
        dbg('Host locale observer unavailable', e && e.message);
      }
    }

    /* ── Initial fetch ── */
    fetchCfg(function (raw) {
      var s = mergeConfig(raw);
      latestRawCfg = raw;
      latestSettings = s;
      var localeMeta = resolveLang(raw);
      resolvedLang = localeMeta.lang;
      if (hostEl) hostEl.setAttribute('dir', resolvedLang === 'ar' ? 'rtl' : 'ltr');
      dbg('Language resolved:', resolvedLang, '| source:', localeMeta.source);
      var sys = SYS[resolvedLang] || SYS.en;

      isTestMode = embedTestMode || !!s.testMode;
      testModeMsg = (s.testModeMessage && s.testModeMessage[resolvedLang]) || DEF.testModeMessage[resolvedLang] || DEF.testModeMessage.en;

      var consentKey = 'clinicbridge_consent_' + clinicId;
      var hasConsent = w.localStorage.getItem(consentKey) === 'true';

      dbg('Config loaded:', {
        title: s.title,
        color: s.primaryColor,
        resolvedLang: resolvedLang,
        localeSource: localeMeta.source,
        testMode: isTestMode,
        consentAccepted: hasConsent,
        avatar: s.avatarType || 'default',
        launcherShape: s.launcher.shape,
        launcherIcon: s.launcher.icon,
        launcherShowText: s.launcher.showText
      });
      shadow = buildDOM(hostEl, s, resolvedLang, sys);
      applySettings(shadow, s, resolvedLang, sys, true);
      lastHash = JSON.stringify(raw);

      wireEvents(shadow);
      if (previewId) {
        openPanel(shadow);
        return;
      }
      startBubbles(shadow);
      startPolling(shadow);
      watchHostLocale(raw);
    });

    /* ── Wire events — always read current resolvedLang (not a stale closure) ── */
    function wireEvents(shadowRoot) {
      shadowRoot.getElementById('cbw-launcher').addEventListener('click', function () {
        isOpen ? closePanel(shadowRoot) : openPanel(shadowRoot);
      });
      shadowRoot.getElementById('cbw-close').addEventListener('click', function () {
        closePanel(shadowRoot);
      });
      shadowRoot.getElementById('cbw-send').addEventListener('click', function () {
        sendFromInput(shadowRoot);
      });
      shadowRoot.getElementById('cbw-input').addEventListener('keydown', function (e) {
        if (e.key === 'Enter') sendFromInput(shadowRoot);
      });
      shadowRoot.getElementById('cbw-quick').addEventListener('click', function (e) {
        var btn = e.target.closest('.cbw-qbtn');
        if (btn) send(shadowRoot, btn.textContent.trim());
      });

      var consentAccept = shadowRoot.getElementById('cbw-consent-accept');
      if (consentAccept) {
        consentAccept.addEventListener('click', function () {
          w.localStorage.setItem('clinicbridge_consent_' + clinicId, 'true');
          shadowRoot.getElementById('cbw-consent').style.display = 'none';
          shadowRoot.getElementById('cbw-chat').style.display = 'flex';
          var inp = shadowRoot.getElementById('cbw-input');
          if (inp) inp.focus();
          if (agencySlug) {
            pendingAgencyAction = { type: 'privacy_consent_response', action: 'accept', locale: resolvedLang };
            send(shadowRoot, agencyConsentLabel(resolvedLang, 'accept'));
          }
        });
      }
      var consentDecline = shadowRoot.getElementById('cbw-consent-decline');
      if (consentDecline) {
        consentDecline.addEventListener('click', function () {
          if (agencySlug) {
            shadowRoot.getElementById('cbw-consent').style.display = 'none';
            shadowRoot.getElementById('cbw-chat').style.display = 'flex';
            pendingAgencyAction = { type: 'privacy_consent_response', action: 'decline', locale: resolvedLang };
            send(shadowRoot, agencyConsentLabel(resolvedLang, 'decline'));
            return;
          }
          closePanel(shadowRoot);
        });
      }
    }

    function renderLiveSupportButtons(shadowRoot, data) {
      var msgs = shadowRoot.getElementById('cbw-msgs');
      if (!msgs || !data) return;
      var lang = pickLiveSupportLang([
        data.replyLanguage,
        conversationLang,
        latestRawCfg && latestRawCfg.defaultLanguage,
        resolvedLang,
      ]);
      if (typeof data.replyLanguage === 'string') conversationLang = data.replyLanguage;
      var copy = liveSupportCopy(lang);
      var el = buildLiveSupportButtons(d, {
        whatsappNumber: data.whatsappNumber,
        telegramLink: data.telegramLink,
        lang: lang,
        waLabel: copy.wa,
        tgLabel: copy.tg,
        waPrefill: copy.prefill,
        onClick: function (channel) {
          sendLiveSupportChannelClick(
            w.fetch ? w.fetch.bind(w) : null,
            API_BASE + '/api/public/chat',
            clinicId,
            sessionId,
            channel
          );
        },
      });
      if (!el) return;
      msgs.appendChild(el);
      msgs.scrollTop = msgs.scrollHeight;
    }

    function sendFromInput(shadowRoot) {
      var inp = shadowRoot.getElementById('cbw-input');
      if (!inp) return;
      var v = inp.value.trim();
      inp.value = '';
      if (v) send(shadowRoot, v);
    }

    function send(shadowRoot, text) {
      var lang = resolvedLang;
      var sys = currentSys();
      var testMode = isTestMode;
      var testMsg = testModeMsg;
      if (!text.trim()) return;
      appendMsg(shadowRoot, text, true, '', false);
      
      // Persistence is owned by /api/public/chat (awaited). Dual-write backup
      // runs after a visible assistant reply so user+assistant stay paired.
      
      chatHistory.push({ role: 'user', content: text });

      // Mark interaction
      w.sessionStorage.setItem('cbw_hasUserInteracted_' + clinicId, 'true');

      /* Hide any quick or contextual actions */
      var q = shadowRoot.getElementById('cbw-quick');
      if (q) q.style.setProperty('display', 'none', 'important');
      var msgs = shadowRoot.getElementById('cbw-msgs');
      if (msgs) {
        var contextuals = msgs.querySelectorAll('.cbw-contextual');
        for (var i = 0; i < contextuals.length; i++) {
          contextuals[i].style.setProperty('display', 'none', 'important');
        }
      }

      /* Typing indicator */
      msgs = shadowRoot.getElementById('cbw-msgs');
      var typing = d.createElement('div');
      typing.id = 'cbw-typing';
      typing.className = 'cbw-msg cbw-bot cbw-typing';
      typing.innerHTML = '<div class="cbw-bubble-msg">' +
        '<span class="cbw-tdot"></span><span class="cbw-tdot"></span><span class="cbw-tdot"></span>' +
        '</div>';
      if (msgs) { msgs.appendChild(typing); msgs.scrollTop = msgs.scrollHeight; }

      /* If Test Mode, bypass API and return static response */
      if (testMode) {
        setTimeout(function () {
          var t = shadowRoot.getElementById('cbw-typing'); if (t) t.remove();
          chatHistory.push({ role: 'assistant', content: testMsg });
          appendMsg(shadowRoot, testMsg, false, '', false);
        }, 800);
        return;
      }

      /* API call */
      var traceId = 'trace_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      var clientMessageId = 'msg_' + Date.now();
      
      console.log('[WIDGET_SEND_START]');
      
      var isConfirmationSubmit = text.trim().toLowerCase() === 'evet' || text.trim().toLowerCase() === 'yes';
      if (isConfirmationSubmit && pendingApptData) {
         console.log('[APPOINTMENT_CONFIRMATION_REQUEST_STARTED]', {
            traceId: traceId,
            conversationId: sessionId,
            clinicId: clinicId,
            endpoint: API_BASE + '/api/public/chat'
         });
      }

      console.log('[WIDGET_CHAT_ENDPOINT]', previewId ? '/api/public/preview/chat' : API_BASE + '/api/public/chat');
      var chatEndpoint = previewId ? '/api/public/preview/chat' : (agencySlug ? (API_BASE + '/api/public/agency/' + agencySlug + '/matching-chat') : (API_BASE + '/api/public/chat'));
      var chatBody = previewId
        ? {
            previewId: previewId,
            message: text,
            history: chatHistory.slice(-12),
            language: lang,
            intakeState: previewIntakeState || undefined
          }
        : {
            clinicId:              clinicId,
            message:               text,
            history:               chatHistory.slice(-40),
            conversationId:        sessionId,
            language:              lang,
            pendingAppointmentData: pendingApptData || undefined,
            pendingAction:         currentPendingAction || undefined,
            traceId:               traceId,
            clientMessageId:       clientMessageId,
            originUrl:             w.location.origin,
            partnerRef:            partnerRef || undefined,
            pageSearch:            w.location.search || undefined,
            sessionContext:        agencySlug ? agencySession : undefined,
            action:                agencySlug ? (pendingAgencyAction || undefined) : undefined
          };
      pendingAgencyAction = null;
      console.log('[WIDGET_REQUEST_STARTED]', {
        endpoint: chatEndpoint,
        method: 'POST',
        conversationId: sessionId,
        clinicId: clinicId,
        traceId: traceId,
        clientMessageId: clientMessageId,
        host: w.location.hostname
      });

      fetch(chatEndpoint, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify(chatBody),
      })
      .then(function (r) { 
        console.log('[WIDGET_RESPONSE_STATUS]', r.status);
        return r.json().then(function(data) {
          return { status: r.status, data: data };
        }); 
      })
      .then(function (result) {
        var data = result.data;
        if (agencySlug && data && data.sessionContext) agencySession = data.sessionContext;
        
        if (isConfirmationSubmit && pendingApptData) {
          console.log('[APPOINTMENT_CONFIRMATION_RESPONSE]', {
            traceId: traceId,
            status: result.status,
            success: data.success,
            appointmentId: data.appointmentId,
            errorCode: data.errorCode
          });
        }
        
        console.log('[WIDGET_RESPONSE_BODY]', {
          responseType: data.responseType,
          reply: data.reply,
          appointmentCreated: data.appointmentCreated,
          success: data.success,
          traceId: traceId
        });
        
        var t = shadowRoot.getElementById('cbw-typing'); if (t) t.remove();
        var reply = "";

        if (data && data.responseType === "appointment_created") {
           if (data.success === true && typeof data.appointmentId === "string" && data.appointmentId.length > 0) {
              reply = data.reply;
              pendingApptData = null;
              currentPendingAction = null;
           } else {
              reply = "Randevu onayı başarısız oldu (Kimlik eksik).";
           }
        } else if (data && data.responseType === "appointment_creation_failed") {
           reply = data.reply || "Üzgünüm, bilgileriniz henüz kliniğe iletilmedi.";
        } else if (data && data.responseType === "appointment_information_required") {
           reply = data.reply;
        } else {
           reply = (data && data.reply) ? data.reply : sys.noReply;
           if (data && data.pendingAppointmentData !== undefined) pendingApptData = data.pendingAppointmentData;
        }

        if (data && data.pendingAction !== undefined) {
           currentPendingAction = data.pendingAction;
        }

        chatHistory.push({ role: 'assistant', content: reply });
        appendMsg(shadowRoot, reply, false, '', false);
        if (agencySlug && data && data.type === 'consent_request') {
          var consentEl = shadowRoot.getElementById('cbw-consent');
          var chatEl = shadowRoot.getElementById('cbw-chat');
          if (consentEl) consentEl.style.display = 'flex';
          if (chatEl) chatEl.style.display = 'none';
        }
        if (agencySlug && data && data.showClinicCards && Array.isArray(data.clinics) && data.clinics.length) {
          function escHtml(v) {
            return String(v || '').replace(/[&<>"']/g, function (ch) {
              return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
            });
          }
          var cardsHtml = data.clinics.map(function (c) {
            var name = escHtml(c.clinicName || c.name || '');
            var type = escHtml(c.clinicType || '');
            var loc = escHtml(c.location || '');
            var score = c.matchScore ? (' · ' + escHtml(c.matchScore)) : '';
            var href = String(c.profileUrl || c.profilePath || '');
            var safeHref = /^https:\/\//i.test(href) ? href : '';
            var profileLabel = ({ tr: 'Profil', en: 'Profile', de: 'Profil', nl: 'Profiel', sv: 'Profil' })[lang] || 'Profile';
            var link = safeHref ? ('<div><a href="' + escHtml(safeHref) + '" target="_blank" rel="noopener noreferrer">' + profileLabel + '</a></div>') : '';
            return '<div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px;margin-top:8px;background:#fff;"><strong>' + name + '</strong><div style="font-size:12px;color:#64748b;">' + type + (loc ? ' · ' + loc : '') + score + '</div>' + link + '</div>';
          }).join('');
          appendMsg(shadowRoot, cardsHtml, false, '', false);
        }
        if (!previewId) renderLiveSupportButtons(shadowRoot, data);
        if (previewId && data && typeof data.uiLanguage === 'string') {
          applyResolvedLocale(data.uiLanguage, 'preview-conversation', true);
        }
        if (previewId && data && data.intakeState) previewIntakeState = data.intakeState;
        if (previewId && data && data.lead) {
          w.dispatchEvent(new CustomEvent('cbw-preview-lead', { detail: data.lead }));
        }

        // Backup dual-write (idempotent with content-stable ids on conversationLogs).
        if (reply && !previewId) logMessage(text, reply);

        /* Show contextual actions if any */
        var q = shadowRoot.getElementById('cbw-quick');
        if (q && data && data.suggestedActions && data.suggestedActions.length > 0) {
          q.innerHTML = data.suggestedActions.map(function(sa) {
            return '<button class="cbw-qbtn">' + sa + '</button>';
          }).join('');
          q.style.setProperty('display', 'flex', 'important');
          q.className = 'cbw-contextual'; // Use contextual styling
        }
      })
      .catch(function (err) {
        console.log('[WIDGET_REQUEST_FAILED]', err);
        var t = shadowRoot.getElementById('cbw-typing'); if (t) t.remove();
        appendMsg(shadowRoot, sys.connErr, false, '', false);
      });
    }

    /* ── Open / Close ── */
    function openPanel(shadow) {
      isOpen = true;
      clearBubbles(shadow);
      var p = shadow.getElementById('cbw-panel');
      if (p) { p.classList.add('cbw-open'); p.setAttribute('aria-hidden', 'false'); }
      
      var consentKey = 'clinicbridge_consent_' + clinicId;
      var hasConsent = w.localStorage.getItem(consentKey) === 'true';
      var consentEl = shadow.getElementById('cbw-consent');
      var chatEl = shadow.getElementById('cbw-chat');
      
      if (!previewId && !hasConsent) {
        if (consentEl) consentEl.style.display = 'flex';
        if (chatEl) chatEl.style.display = 'none';
      } else {
        if (consentEl) consentEl.style.display = 'none';
        if (chatEl) chatEl.style.display = 'flex';
        var inp = shadow.getElementById('cbw-input');
        if (inp) inp.focus();
      }
    }
    function closePanel(shadow) {
      isOpen = false;
      var p = shadow.getElementById('cbw-panel');
      if (p) { p.classList.remove('cbw-open'); p.setAttribute('aria-hidden', 'true'); }
      if (w.__cbwBubblesEnabled) setTimeout(function () { startBubbles(shadow); }, 8000);
    }

    /* ── Bubbles ── */
    var bubIdx = 0;
    function startBubbles(shadow) {
      if (isOpen || !w.__cbwBubblesEnabled) return;
      clearBubbles(shadow);
      setTimeout(function () { showBubble(shadow); }, w.__cbwBubbleDelay || 3000);
    }
    function showBubble(shadow) {
      if (isOpen) return;
      var texts = w.__cbwBubbleTexts || [];
      if (!texts.length) return;
      if (currentBubble) { currentBubble.remove(); currentBubble = null; }
      var el = d.createElement('div');
      el.className = 'cbw-bubble';
      el.innerHTML = '<span class="cbw-bdot"></span>' +
                     '<span style="flex:1;font-size:13.5px;color:#1e293b">' + texts[bubIdx % texts.length] + '</span>' +
                     '<span class="cbw-bx">×</span>';
      bubIdx++;
      el.querySelector('.cbw-bx').addEventListener('click', function (e) {
        e.stopPropagation(); clearBubbles(shadow);
      });
      el.addEventListener('click', function () { openPanel(shadow); });
      var bc = shadow.getElementById('cbw-bubbles');
      if (bc) bc.appendChild(el);
      currentBubble = el;
      bubbleTimer = setTimeout(function () { showBubble(shadow); }, w.__cbwBubbleInterval || 6000);
    }
    function clearBubbles(shadow) {
      clearTimeout(bubbleTimer);
      if (currentBubble) { currentBubble.remove(); currentBubble = null; }
      /* clear any leftover bubbles in the container */
      var bc = shadow && shadow.getElementById('cbw-bubbles');
      if (bc) bc.innerHTML = '';
    }

    /* ── Polling ── */
    function startPolling(shadowRoot) {
      pollTimer = setInterval(function () {
        fetchCfg(function (raw) {
          latestRawCfg = raw;
          var hash = JSON.stringify(raw);
          if (hash === lastHash) {
            recomputeFromHost('host-poll-check');
            return;
          }
          lastHash = hash;
          var s = mergeConfig(raw);
          latestSettings = s;
          recomputeFromHost('config-refresh');
          var sys = SYS[resolvedLang] || SYS.en;

          /* Check if test mode toggled via backend */
          isTestMode = embedTestMode || !!s.testMode;
          testModeMsg = (s.testModeMessage && s.testModeMessage[resolvedLang]) || DEF.testModeMessage[resolvedLang] || DEF.testModeMessage.en;

          applySettings(shadowRoot, s, resolvedLang, sys, false);
          updateConsentCopy(shadowRoot, s, sys);
          clearBubbles(shadowRoot);
          if (!isOpen && w.__cbwBubblesEnabled) setTimeout(function () { showBubble(shadowRoot); }, 1000);
        });
      }, POLL_MS);
    }

    w.addEventListener('beforeunload', function () {
      clearInterval(pollTimer);
      if (hostLangObserver) {
        try { hostLangObserver.disconnect(); } catch (e) { /* ignore */ }
      }
      if (shadow) clearBubbles(shadow);
    });

    /* ── Public API ── */
    w.ClinicBridgeWidget = {
      open:     function () { if (shadow) openPanel(shadow); },
      close:    function () { if (shadow) closePanel(shadow); },
      clinicId: clinicId,
      version:  VERSION,
      lang:     function () { return resolvedLang; },
      /**
       * Sync UI locale with host site language switch.
       * @param {string} lang - e.g. "en", "tr", "en-US"
       * @param {{ lock?: boolean }} [opts] - lock:true treats as explicit user selection
       */
      setLang:  function (lang, opts) {
        var lock = !!(opts && opts.lock);
        return applyResolvedLocale(lang, lock ? 'user-selected (setLang)' : 'host-api (setLang)', lock);
      },
      localeSource: function () {
        return resolveLang(latestRawCfg || {}).source;
      },
    };
  }

  if (d.readyState === 'loading') {
    d.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

})(window, document);
