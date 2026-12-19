#!/usr/bin/env node
/**
 * assets/fonts/geologica-arrows-300.woff2 — стрелки ←↑→↓↖↗↘↙ из статической Geologica Light.
 * В latin-сабсете Fontsource нет «↗» (проверено по cmap). Geologica — OFL-1.1 без RFN.
 * Источник TTF и пакет subset-font — во временной папке DESIGN_TMP (не в package.json проекта):
 *   npm i --prefix /home/user/design-tmp subset-font @expo-google-fonts/geologica
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const TMP = process.env.DESIGN_TMP || '/home/user/design-tmp';
const subsetFont = createRequire(join(TMP, 'package.json'))('subset-font');
const src = readFileSync(join(TMP, 'node_modules/@expo-google-fonts/geologica/300Light/Geologica_300Light.ttf'));
const out = await subsetFont(src, '←↑→↓↖↗↘↙', { targetFormat: 'woff2' });
writeFileSync(join(root, 'assets/fonts/geologica-arrows-300.woff2'), out);
console.log(`geologica-arrows-300.woff2: ${out.length} B`);
