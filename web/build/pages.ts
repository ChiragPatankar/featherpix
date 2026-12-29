import type { OutputFormat } from "../src/workers/protocol.ts";

export interface FaqItem {
  readonly question: string;
  readonly answer: string;
}

/** One page of the site. Landing pages target a specific search intent. */
export interface PageDefinition {
  /** URL path segment; "" for the home page. */
  readonly slug: string;
  readonly title: string;
  readonly description: string;
  readonly h1: string;
  readonly lead: string;
  /** Output format preselected when the page opens (null = user's saved choice). */
  readonly presetFormat: OutputFormat | null;
  /** Short link text for the footer's "Tools" list. */
  readonly navLabel: string;
  /** Helpful, page-specific text shown below the tool (plain paragraphs). */
  readonly paragraphs: readonly string[];
  readonly faq: readonly FaqItem[];
}

const PRIVACY_FAQ: FaqItem = {
  question: "Are my images uploaded anywhere?",
  answer:
    "No. Featherpix runs entirely in your browser: a Rust engine compiled to WebAssembly processes the files on your device. Nothing is uploaded, and the app even works offline once it has loaded.",
};

export const HOME: PageDefinition = {
  slug: "",
  title: "Featherpix — Private Image Compressor for PNG, JPEG & WebP",
  description:
    "Compress, resize and convert PNG, JPEG and WebP images privately in your browser. Powered by Rust and WebAssembly. No uploads, no sign-up, works offline.",
  h1: "Lighter images, kept private.",
  lead: "Compress, resize and convert PNG, JPEG and WebP right in your browser. A Rust engine compiled to WebAssembly does the work on your own device: no uploads, no sign-up.",
  presetFormat: null,
  navLabel: "Image compressor",
  paragraphs: [],
  faq: [],
};

export const LANDING_PAGES: readonly PageDefinition[] = [
  {
    slug: "png-to-webp",
    title: "PNG to WebP Converter — Free & Private | Featherpix",
    description:
      "Convert PNG to WebP in your browser. Smaller files with transparency kept, batch conversion and ZIP download. No uploads: your images never leave your device.",
    h1: "PNG to WebP converter",
    lead: "Turn PNG images into much smaller WebP files, with transparency preserved. Everything happens on your device.",
    presetFormat: "webp",
    navLabel: "PNG to WebP",
    paragraphs: [
      "WebP is a modern image format supported by all current browsers. For photos and complex graphics saved as PNG, a WebP version is usually a fraction of the size, which makes websites load faster and uses less storage.",
      "Featherpix keeps the alpha channel, so logos and cut-outs stay transparent. Use the quality slider to trade size for detail and the comparison slider to check the result before you download.",
    ],
    faq: [
      {
        question: "Will my PNG keep its transparency?",
        answer:
          "Yes. Featherpix encodes WebP with an alpha channel whenever the image has transparent pixels.",
      },
      {
        question: "Should I always convert PNG to WebP?",
        answer:
          "For photos and detailed graphics, usually yes. For simple flat graphics or when you need pixel-perfect output, try PNG output instead: Featherpix optimizes PNGs losslessly.",
      },
      PRIVACY_FAQ,
    ],
  },
  {
    slug: "jpg-to-webp",
    title: "JPG to WebP Converter — Free & Private | Featherpix",
    description:
      "Convert JPG/JPEG photos to WebP in your browser. Smaller files at the same visual quality, batch mode and ZIP download. Private: no uploads.",
    h1: "JPG to WebP converter",
    lead: "Convert JPEG photos to WebP for smaller files at similar quality, right in your browser.",
    presetFormat: "webp",
    navLabel: "JPG to WebP",
    paragraphs: [
      "In our benchmark on 24 standard test photos, WebP files were about a quarter smaller than the browser's own JPEG output while scoring higher on a standard quality measure (PSNR). Smaller images mean faster pages and less data for your visitors.",
      "Photo metadata such as GPS location and camera details is removed automatically, and Featherpix tells you what it found.",
    ],
    faq: [
      {
        question: "Does converting JPG to WebP lose quality?",
        answer:
          "Both formats are lossy, so re-encoding always changes pixels slightly. At quality 75 to 85 the difference is hard to see; use the before/after slider to judge for yourself.",
      },
      {
        question: "Do all browsers support WebP?",
        answer:
          "Yes, all current versions of Chrome, Edge, Firefox and Safari display WebP images.",
      },
      PRIVACY_FAQ,
    ],
  },
  {
    slug: "compress-jpg",
    title: "Compress JPG Images — Free & Private | Featherpix",
    description:
      "Compress JPG/JPEG images online without uploading them. Adjustable quality, resize, batch mode and ZIP download, all in your browser.",
    h1: "Compress JPG images",
    lead: "Shrink JPEG photos with an adjustable quality slider. Your photos stay on your device.",
    presetFormat: "jpeg",
    navLabel: "Compress JPG",
    paragraphs: [
      "Featherpix re-encodes JPEGs with a tuned Rust encoder that uses optimized Huffman tables and carefully chosen quantization tables. At the same file size it scored higher quality than the browser's built-in JPEG encoder in our benchmark.",
      "Combine compression with resizing (for example to 1920 pixels wide) for the biggest savings on photos straight from a phone camera.",
    ],
    faq: [
      {
        question: "What quality setting should I use?",
        answer:
          "75 is a good default for the web. Use 85 to 90 for photos you want to print or archive, and 60 to 70 when size matters most.",
      },
      {
        question: "Why is my compressed file larger than the original?",
        answer:
          "If the original was already heavily compressed, re-encoding at a higher quality can grow it. Featherpix flags this; lower the quality or try WebP.",
      },
      PRIVACY_FAQ,
    ],
  },
  {
    slug: "compress-png",
    title: "Compress PNG Images Losslessly — Free & Private | Featherpix",
    description:
      "Compress PNG images losslessly in your browser with oxipng compiled to WebAssembly. Same pixels, smaller files. No uploads, batch mode, ZIP download.",
    h1: "Compress PNG images losslessly",
    lead: "Make PNGs smaller without changing a single pixel, using the oxipng optimizer compiled to WebAssembly.",
    presetFormat: "png",
    navLabel: "Compress PNG",
    paragraphs: [
      "Featherpix optimizes PNGs with oxipng, which tries different color types, palettes, filters and compression settings and keeps the smallest result. The output is pixel-for-pixel identical to the input.",
      "In our benchmark, Featherpix PNGs were about 31% smaller than the browser's built-in PNG encoder. For photos, converting to WebP saves far more, if a lossy format is acceptable.",
    ],
    faq: [
      {
        question: "Is the compression really lossless?",
        answer:
          "Yes. Every pixel, including transparency, is preserved exactly. 16-bit images are stored as 8 bits per channel, which looks identical on normal screens.",
      },
      {
        question: "Why does PNG compression take longer?",
        answer:
          "Lossless optimization tries many encodings to find the smallest one. Featherpix runs it in background workers, so the page stays responsive.",
      },
      PRIVACY_FAQ,
    ],
  },
  {
    slug: "webp-to-jpg",
    title: "WebP to JPG Converter — Free & Private | Featherpix",
    description:
      "Convert WebP images to JPG in your browser for apps that don't support WebP. Batch conversion, ZIP download, no uploads.",
    h1: "WebP to JPG converter",
    lead: "Convert WebP images to widely compatible JPEG files, privately on your device.",
    presetFormat: "jpeg",
    navLabel: "WebP to JPG",
    paragraphs: [
      "Some older apps, printers and upload forms still don't accept WebP. Converting to JPEG makes your images work everywhere.",
      "JPEG has no transparency, so transparent areas are placed on a white background.",
    ],
    faq: [
      {
        question: "What happens to transparent areas?",
        answer:
          "They become white, because JPEG cannot store transparency. Use PNG output to keep it.",
      },
      PRIVACY_FAQ,
    ],
  },
  {
    slug: "png-to-jpg",
    title: "PNG to JPG Converter — Free & Private | Featherpix",
    description:
      "Convert PNG to JPG in your browser to shrink photos saved as PNG. Adjustable quality, batch mode, ZIP download. Your files never leave your device.",
    h1: "PNG to JPG converter",
    lead: "Convert photos saved as PNG into much smaller JPEG files, right in your browser.",
    presetFormat: "jpeg",
    navLabel: "PNG to JPG",
    paragraphs: [
      "Screenshots and exported photos are often saved as PNG, which is lossless and therefore large. For photographic content, JPEG is typically many times smaller.",
      "Transparent areas are placed on a white background. For graphics with sharp edges or text, PNG or WebP output usually looks better.",
    ],
    faq: [
      {
        question: "Is JPG or WebP better for my PNG photos?",
        answer:
          "WebP is usually smaller at the same quality and keeps transparency. Choose JPG when you need maximum compatibility.",
      },
      PRIVACY_FAQ,
    ],
  },
];

export const ALL_PAGES: readonly PageDefinition[] = [HOME, ...LANDING_PAGES];
