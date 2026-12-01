/** @type {import('next').NextConfig} */
const pkg = require('./package.json');

const nextConfig = {
  // Compile every workspace package this host depends on (skeleton + apps),
  // so `pnpm new-app` never has to edit this file.
  transpilePackages: Object.keys(pkg.dependencies).filter((name) => name.startsWith('@seance/')),
  env: {
    // One setting for the whole deployment: SEANCE_APPS=ouija runs a one-app site.
    NEXT_PUBLIC_SEANCE_APPS: process.env.SEANCE_APPS ?? process.env.NEXT_PUBLIC_SEANCE_APPS ?? '',
  },
  webpack: (config) => {
    // Allow ESM-style "./Foo.js" imports to resolve to Foo.ts / Foo.tsx sources.
    config.resolve.extensionAlias = {
      '.js': ['.ts', '.tsx', '.js'],
      '.jsx': ['.tsx', '.jsx'],
    };
    return config;
  },
};

module.exports = nextConfig;
