#!/usr/bin/env node
/**
 * Copyright (c) 2026 Ashirwad Kumar. All rights reserved.
 * Synchronizes semantic version (MAJOR.MINOR.PATCH) & build number across:
 *   - package.json
 *   - app.config.ts
 *   - android/app/build.gradle (versionName, versionCode)
 *   - ios/HEYVO/Info.plist (CFBundleShortVersionString, CFBundleVersion)
 *
 * Usage: node scripts/bump-version.mjs 1.1.0 2
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const [, , nextVersion, nextBuildArg] = process.argv;
if (!nextVersion || !/^\d+\.\d+\.\d+$/.test(nextVersion)) {
  console.error('Usage: node scripts/bump-version.mjs <MAJOR.MINOR.PATCH> [buildNumber]');
  process.exit(1);
}

const pkgPath = path.join(rootDir, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
pkg.version = nextVersion;
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

const gradlePath = path.join(rootDir, 'android/app/build.gradle');
let gradle = fs.readFileSync(gradlePath, 'utf8');
const currentCodeMatch = /versionCode\s+(\d+)/.exec(gradle);
const currentCode = currentCodeMatch ? Number.parseInt(currentCodeMatch[1], 10) : 1;
const nextBuild = nextBuildArg ? Number.parseInt(nextBuildArg, 10) : currentCode + 1;

gradle = gradle
  .replace(/versionCode\s+\d+/, `versionCode ${nextBuild}`)
  .replace(/versionName\s+"[^"]+"/, `versionName "${nextVersion}"`);
fs.writeFileSync(gradlePath, gradle);

const appConfigPath = path.join(rootDir, 'app.config.ts');
let appConfig = fs.readFileSync(appConfigPath, 'utf8');
appConfig = appConfig
  .replace(/version:\s*'[^']+'/, `version: '${nextVersion}'`)
  .replace(/buildNumber:\s*'[^']+'/, `buildNumber: '${nextBuild}'`)
  .replace(/versionCode:\s*\d+/, `versionCode: ${nextBuild}`);
fs.writeFileSync(appConfigPath, appConfig);

const plistPath = path.join(rootDir, 'ios/HEYVO/Info.plist');
let plist = fs.readFileSync(plistPath, 'utf8');
plist = plist
  .replace(
    /(<key>CFBundleShortVersionString<\/key>\s*<string>)[^<]+(<\/string>)/,
    `$1${nextVersion}$2`,
  )
  .replace(
    /(<key>CFBundleVersion<\/key>\s*<string>)[^<]+(<\/string>)/,
    `$1${nextBuild}$2`,
  );
fs.writeFileSync(plistPath, plist);

const extPlistPath = path.join(rootDir, 'ios/HEYVOBroadcastExtension/Info.plist');
if (fs.existsSync(extPlistPath)) {
  let extPlist = fs.readFileSync(extPlistPath, 'utf8');
  extPlist = extPlist
    .replace(
      /(<key>CFBundleShortVersionString<\/key>\s*<string>)[^<]+(<\/string>)/,
      `$1${nextVersion}$2`,
    )
    .replace(
      /(<key>CFBundleVersion<\/key>\s*<string>)[^<]+(<\/string>)/,
      `$1${nextBuild}$2`,
    );
  fs.writeFileSync(extPlistPath, extPlist);
}

const pbxprojPath = path.join(rootDir, 'ios/HEYVO.xcodeproj/project.pbxproj');
if (fs.existsSync(pbxprojPath)) {
  let pbx = fs.readFileSync(pbxprojPath, 'utf8');
  pbx = pbx
    .replace(/MARKETING_VERSION = [^;]+;/g, `MARKETING_VERSION = ${nextVersion};`)
    .replace(/CURRENT_PROJECT_VERSION = \d+;/g, `CURRENT_PROJECT_VERSION = ${nextBuild};`);
  fs.writeFileSync(pbxprojPath, pbx);
}

console.log(`Updated HEYVO Mobile to v${nextVersion} (build ${nextBuild}) across all configs.`);
