import type { MetadataRoute } from "next";

/** An internal tool: nothing is ever indexed. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
