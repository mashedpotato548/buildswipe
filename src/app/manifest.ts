import type { MetadataRoute } from "next";
import { colorTokens } from "@/design/tokens";
import { locale, m } from "@/i18n";

/** Makes the app installable on Android and iPhone home screens. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: m.app.name,
    short_name: m.app.name,
    description: m.app.description,
    lang: locale.lang,
    dir: locale.dir,
    id: "/",
    start_url: "/deck",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: colorTokens.bg.light,
    theme_color: colorTokens.bg.light,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
