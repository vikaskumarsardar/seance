/** @type {import('next').NextConfig} */
const nextConfig = {
  transpilePackages: ["@seance/client", "@seance/core", "@seance/ouija", "@seance/haunted-retro"],
  webpack: (config) => {
    // Allow ESM-style "./Foo.js" imports to resolve to Foo.ts / Foo.tsx sources.
    config.resolve.extensionAlias = {
      ".js": [".ts", ".tsx", ".js"],
      ".jsx": [".tsx", ".jsx"],
    };
    return config;
  },
};

module.exports = nextConfig;
