/**
 * Content for specialty landing pages (one page per clinic type / search intent).
 * Keep every claim consistent with lib/seo/productFaq.ts — no features that the
 * product does not have, no treatment prices (those come from each clinic's own panel).
 */

export type SpecialtyDialogLine = { speaker: "Hasta" | "Asistan"; text: string };

export type SpecialtyScenario = {
  label: string;
  title: string;
  intro?: string;
  lines: SpecialtyDialogLine[];
};

export type SpecialtyPageContent = {
  path: string;
  title: string;
  description: string;
  h1: string;
  /** One-sentence definition shown first; search engines and AI answers quote it. */
  definition: string;
  breadcrumb: string;
  questionsTitle: string;
  questionsIntro: string;
  questions: string[];
  scenarios: SpecialtyScenario[];
  benefits: Array<{ title: string; text: string }>;
  faq: Array<{ question: string; answer: string }>;
};

export const DENTAL_CLINIC_PAGE: SpecialtyPageContent = {
  path: "/dis-klinigi-yapay-zeka-asistani",
  title: "Diş Kliniği Yapay Zekâ Asistanı | ClinicBridge AI",
  description:
    "Diş kliniğiniz için çok dilli AI sohbet ve telefon asistanı. İmplant, zirkonyum ve gülüş tasarımı sorularını 7/24 yanıtlar, randevu taleplerini ekibinize iletir. 14 gün ücretsiz.",
  h1: "Diş Kliniği Yapay Zekâ Asistanı",
  definition:
    "ClinicBridge AI, diş klinikleri için geliştirilmiş çok dilli bir yapay zekâ asistanıdır: web sitesindeki ve telefondaki hasta sorularını kliniğin kendi bilgileriyle 7/24 yanıtlar, randevu taleplerini toplar ve klinik ekibine iletir.",
  breadcrumb: "Diş kliniği yapay zekâ asistanı",
  questionsTitle: "Diş kliniklerine her gün gelen sorular",
  questionsIntro:
    "Yabancı ve yerli hastaların büyük kısmı aynı soruları sorar. Asistan bu soruları, panele girdiğiniz tedavi, hekim ve çalışma saati bilgileriyle yanıtlar.",
  questions: [
    "İmplant tedavisi kaç seans sürer, kaç gün Türkiye'de kalmam gerekir?",
    "Zirkonyum kaplama ile lamine (veneer) arasındaki fark nedir?",
    "Gülüş tasarımı (Hollywood smile) için önce muayene gerekir mi?",
    "Fiyat teklifi almak için röntgen veya fotoğraf göndermem gerekir mi?",
    "Havalimanı transferi ve otel ayarlıyor musunuz?",
    "Hangi hekim tedavi edecek, Cumartesi açık mısınız?",
  ],
  scenarios: [
    {
      label: "Gece gelen yabancı hasta mesajı",
      title: "Saat 02.00, Londra'dan bir hasta",
      lines: [
        {
          speaker: "Hasta",
          text: "Hi, how many visits do I need for dental implants? I can only stay one week.",
        },
        {
          speaker: "Asistan",
          text: "Implant treatment at our clinic usually takes two visits. The clinic shares the exact plan after an examination. Would you like me to send your preferred dates to our team?",
        },
      ],
    },
    {
      label: "Randevu sırasında araya giren soru",
      title: "Hasta bilgi verirken fiyat soruyor",
      lines: [
        { speaker: "Asistan", text: "Randevu talebiniz için adınızı alabilir miyim?" },
        { speaker: "Hasta", text: "Ayşe Yılmaz. Bu arada zirkonyum fiyatınız ne kadar?" },
        {
          speaker: "Asistan",
          text: "Teşekkürler Ayşe Hanım. Kliniğimizin bilgisine göre zirkonyum fiyatı diş sayısına göre değişir; kesin fiyat muayeneden sonra netleşir. Randevu talebinize devam edelim: hangi gün uygunsunuz?",
        },
      ],
    },
    {
      label: "Kliniğe iletilen talep",
      title: "Son onay kliniğe aittir",
      intro:
        "Asistan hastanın adını, ilgilendiği tedaviyi ve uygun gününü toplar; talebi ekibinize e-posta ve WhatsApp ile bildirir. Randevuyu klinik ekibi onaylar.",
      lines: [],
    },
  ],
  benefits: [
    {
      title: "Hasta kendi dilinde cevap alır",
      text: "Hasta hangi dilde yazarsa asistan o dilde cevap verir. Türkçe, İngilizce, Almanca, Arapça, Rusça, Fransızca ve daha fazlası.",
    },
    {
      title: "Uydurma fiyat ve teşhis yok",
      text: "Asistan yalnızca kliniğin panele girdiği bilgilere dayanır, teşhis koymaz ve kesin fiyat uydurmaz. Bilmediği konuda hastayı ekibinize yönlendirir.",
    },
    {
      title: "Kendiniz kurarsınız",
      text: "Panelde kliniğinizin bilgilerini girer, size verilen tek satırlık kodu sitenize eklersiniz. Yazılımcı gerekmez.",
    },
  ],
  faq: [
    {
      question: "Diş kliniği asistanı implant veya zirkonyum fiyatı verir mi?",
      answer:
        "Kliniğiniz panele fiyat bilgisi girdiyse asistan bu bilgiyi aktarır ve kesin fiyatın muayeneden sonra netleşeceğini belirtir. Fiyat girilmediyse fiyat uydurmaz, hastanın talebini ekibinize iletir.",
    },
    {
      question: "Asistan teşhis koyar veya tedavi önerir mi?",
      answer:
        "Hayır. Asistan teşhis koymaz; tedavi kararını hekime bırakır. Hastanın sorusunu yanıtlar ve muayene için randevu talebini toplar.",
    },
    {
      question: "Yabancı hastalarla hangi dillerde konuşur?",
      answer:
        "Hasta hangi dilde yazarsa asistan o dilde cevap verir: Türkçe, İngilizce, Almanca, Arapça, Rusça, Fransızca ve daha fazlası.",
    },
    {
      question: "Telefonla gelen aramaları da karşılar mı?",
      answer:
        "Evet. Klinik + Telefon planında AI telefon asistanı kliniğin numarasına gelen aramaları karşılar, soruları yanıtlar ve randevu talebi alır.",
    },
    {
      question: "Ücretsiz deneyebilir miyim?",
      answer: "Evet, 14 gün ücretsiz. Kredi kartı istenmez; deneme bitince otomatik ücret alınmaz.",
    },
  ],
};

export const HAIR_TRANSPLANT_CLINIC_PAGE: SpecialtyPageContent = {
  path: "/sac-ekimi-klinigi-yapay-zeka-asistani",
  title: "Saç Ekimi Kliniği Yapay Zekâ Asistanı | ClinicBridge AI",
  description:
    "Saç ekimi kliniğiniz için çok dilli AI sohbet ve telefon asistanı. Greft, FUE/DHI ve operasyon günü sorularını 7/24 yanıtlar, yabancı hasta taleplerini ekibinize iletir. 14 gün ücretsiz.",
  h1: "Saç Ekimi Kliniği Yapay Zekâ Asistanı",
  definition:
    "ClinicBridge AI, saç ekimi klinikleri için geliştirilmiş çok dilli bir yapay zekâ asistanıdır: yurt dışından gelen hasta sorularını kliniğin kendi bilgileriyle 7/24 ve hastanın kendi dilinde yanıtlar, ön görüşme ve randevu taleplerini klinik ekibine iletir.",
  breadcrumb: "Saç ekimi kliniği yapay zekâ asistanı",
  questionsTitle: "Saç ekimi kliniklerine en çok gelen sorular",
  questionsIntro:
    "Saç ekimi hastalarının çoğu yurt dışından ve farklı saat dilimlerinden yazar. Asistan bu soruları, panele girdiğiniz yöntem, paket ve süreç bilgileriyle yanıtlar.",
  questions: [
    "Kaç greft gerekir, bunu nasıl öğrenebilirim?",
    "FUE ile DHI arasındaki fark nedir, hangisini uyguluyorsunuz?",
    "Operasyon kaç saat sürer, kaç gün İstanbul'da kalmalıyım?",
    "Pakete otel, transfer ve tercüman dahil mi?",
    "Ön değerlendirme için hangi açılardan fotoğraf göndermeliyim?",
    "Operasyondan sonra kontroller nasıl yapılıyor?",
  ],
  scenarios: [
    {
      label: "Arapça yazan hasta",
      title: "Hasta kendi dilinde soruyor",
      lines: [
        { speaker: "Hasta", text: "كم يوماً يجب أن أبقى في إسطنبول لزراعة الشعر؟" },
        {
          speaker: "Asistan",
          text: "حسب معلومات العيادة، تستغرق العملية يوماً واحداً، ويُنصح بالبقاء عدة أيام للمتابعة. هل ترغب أن أرسل طلبك وتواريخك المناسبة إلى فريق العيادة؟",
        },
      ],
    },
    {
      label: "Ön değerlendirme talebi",
      title: "Greft sayısı hekim değerlendirmesiyle netleşir",
      lines: [
        { speaker: "Hasta", text: "How many grafts will I need?" },
        {
          speaker: "Asistan",
          text: "The number of grafts is decided by our doctor after reviewing your photos. I can pass your request to the team so they can contact you about an assessment. What is your name?",
        },
      ],
    },
    {
      label: "Kliniğe iletilen talep",
      title: "Ekibiniz sabah hazır talebi görür",
      intro:
        "Asistan hastanın adını, ülkesini, ilgilendiği yöntemi ve uygun tarihlerini toplar; talebi ekibinize e-posta ve WhatsApp ile bildirir. Canlı destek isteyen hasta tek tıkla kliniğin WhatsApp hattına bağlanır.",
      lines: [],
    },
  ],
  benefits: [
    {
      title: "Saat farkı sorun olmaz",
      text: "Yurt dışındaki hasta gece yazsa da cevabını hemen alır. Ekibiniz sabah yalnızca toplanmış talepleri görür.",
    },
    {
      title: "Uydurma bilgi yok",
      text: "Asistan yalnızca kliniğin panele girdiği bilgilere dayanır; greft sayısı veya kesin fiyat uydurmaz, teşhis koymaz.",
    },
    {
      title: "WhatsApp'a tek tıkla geçiş",
      text: "Canlı destek isteyen hasta kliniğin WhatsApp veya Telegram hattına bağlanır; yeni talepler ekibinize WhatsApp ile bildirilir.",
    },
  ],
  faq: [
    {
      question: "Asistan greft sayısı veya fiyat söyler mi?",
      answer:
        "Greft sayısını hekim belirler; asistan bunu tahmin etmez. Kliniğiniz panele paket veya fiyat bilgisi girdiyse bu bilgiyi aktarır, girilmediyse fiyat uydurmaz ve talebi ekibinize iletir.",
    },
    {
      question: "Arapça ve İngilizce yazan hastalara cevap verir mi?",
      answer:
        "Evet. Hasta hangi dilde yazarsa asistan o dilde cevap verir: Türkçe, İngilizce, Almanca, Arapça, Rusça, Fransızca ve daha fazlası.",
    },
    {
      question: "Hasta canlı biriyle konuşmak isterse ne olur?",
      answer:
        "Canlı destek isteyen hasta tek tıkla kliniğin WhatsApp veya Telegram hattına bağlanır.",
    },
    {
      question: "Kurulum için yazılımcı gerekir mi?",
      answer:
        "Gerekmez. Panelde kliniğinizin bilgilerini girer, size verilen tek satırlık kodu sitenize eklersiniz. WordPress, Wix ve Webflow için adımlar kurulum rehberinde.",
    },
    {
      question: "Ücretsiz deneyebilir miyim?",
      answer: "Evet, 14 gün ücretsiz. Kredi kartı istenmez; deneme bitince otomatik ücret alınmaz.",
    },
  ],
};

export const SPECIALTY_PAGES: SpecialtyPageContent[] = [DENTAL_CLINIC_PAGE, HAIR_TRANSPLANT_CLINIC_PAGE];

export function specialtyFaqJsonLd(page: SpecialtyPageContent) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: page.faq.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };
}
