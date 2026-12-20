This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Firestore indexleri

Bilgi Havuzu sorguları composite index ister. Index dosyasını yayınlamak için:

```bash
firebase deploy --only firestore:indexes
```

Index hazır olana kadar sayfa boş liste yerine "Index hazırlanıyor" uyarısı gösterir.

## Deploy sonrası çalıştırılacaklar

Uygulama kodu yayınlandıktan sonra aşağıdaki adımları **sırayla** çalıştırın. Taxonomy ve profil-link adımlarında önce dry-run çıktısını kontrol edin.

1. Firestore indexlerini yayınlayın (Bilgi Havuzu hâlâ "Index hazırlanıyor" diyorsa):

```bash
firebase deploy --only firestore:indexes
```

2. Tedavi taxonomy migration. Önce dry-run, çıktıyı gösterin, sonra `--apply`:

```bash
npx tsx scripts/migrate-treatment-taxonomy.ts
npx tsx scripts/migrate-treatment-taxonomy.ts --apply
```

3. FeelinHealthy bilgi havuzunu yükleyin:

```bash
npx tsx scripts/seed-feelinhealthy-knowledge.ts
```

4. Klinik profil linklerini kontrol edin. 404 olanlar `--apply` ile `profileLinkBroken: true` işaretlenir ve kartta gizlenir:

```bash
npx tsx scripts/check-clinic-profile-links.ts
npx tsx scripts/check-clinic-profile-links.ts --apply
```

İsteğe bağlı: mevcut "Test Demo" / `info@clinicbridge-ai.com` / `/demo/*` lead'lerini işaretlemek için:

```bash
npx tsx scripts/migrate-lead-country-iso-and-test-flags.ts
npx tsx scripts/migrate-lead-country-iso-and-test-flags.ts --apply
```

## Yerel önizleme taraması

Sunucudan açılamayan bir klinik sitesini bu makineden tarar. Sunucudaki crawl ve çıkarım kodunu kullanır. CAPTCHA çözmez ve bot korumasını aşmaz.

```bash
npx tsx scripts/preview-scan.ts <url> [--request <id>]
```

`--request` başarılı taramada ilgili `previews` kaydını yazar. Talep `ready_for_review` olur. Daha önce linki gönderilmiş bir talep `sent` kalır.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
