/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Proprietary Software — HEYVO Mobile Application.
 */
const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, '../..');

const config = getDefaultConfig(projectRoot);

config.watchFolders = [monorepoRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(monorepoRoot, 'node_modules'),
];
config.resolver.unstable_enablePackageExports = true;
config.resolver.unstable_enableSymlinks = true;

// Resolve NodeNext '.js' specifier imports within monorepo TS sources cleanly
const prevResolveRequest = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    moduleName.endsWith('.js') &&
    (context.originModulePath.includes(`${path.sep}shared${path.sep}`) ||
      moduleName.startsWith('./') ||
      moduleName.startsWith('../'))
  ) {
    try {
      const tsCandidate = moduleName.slice(0, -3) + '.ts';
      const resolver = prevResolveRequest || context.resolveRequest;
      return resolver(context, tsCandidate, platform);
    } catch {
      // Fallback to standard resolution
    }
  }
  const resolver = prevResolveRequest || context.resolveRequest;
  return resolver(context, moduleName, platform);
};

module.exports = config;
