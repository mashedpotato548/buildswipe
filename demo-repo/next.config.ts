import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  turbopack: {
    // This folder is the whole project, even when it sits inside another
    // repository that has its own lockfile.
    root: __dirname,
  },
};

export default nextConfig;
