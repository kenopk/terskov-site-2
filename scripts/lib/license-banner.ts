/**
 * Уведомления о правах в собранных JS (заявка исследователя Л1): минификатор убирает комментарии пакетов,
 * а MIT (three.js, Lenis, meshoptimizer) и лицензия GSAP требуют сохранять уведомление в копиях.
 * postBanner (после минификации) ставит в начало каждого чанка строку /*! … *\/ для пакетов, чьи модули в нём есть.
 * Полные тексты лицензий — dist/licenses/third-party.md (Vite build.license) и OFL шрифтов там же.
 */
export interface Notice { test: RegExp; text: string }

export const NOTICES: Notice[] = [
  { test: /[\\/]node_modules[\\/]gsap[\\/]/, text: 'GSAP — @license Copyright 2008-2026, GreenSock. All rights reserved. Subject to the terms at https://gsap.com/standard-license' },
  { test: /[\\/]node_modules[\\/]three[\\/](?!examples[\\/]jsm[\\/]libs[\\/]meshopt)/, text: 'three.js — Copyright 2010-2026 three.js authors. MIT License' },
  { test: /[\\/]node_modules[\\/]three[\\/]examples[\\/]jsm[\\/]libs[\\/]meshopt_decoder/, text: 'meshoptimizer decoder — Copyright (C) 2016-2026, Arseny Kapoulkine. MIT License' },
  { test: /[\\/]node_modules[\\/]lenis[\\/]/, text: 'Lenis — Copyright (c) 2024 darkroom.engineering. MIT License' },
  { test: /[\\/]node_modules[\\/]zod[\\/]/, text: 'Zod — Copyright (c) 2025 Colin McDonnell. MIT License' },
];

/** Текст баннера для набора модулей чанка ('' — сторонних модулей нет). */
export function licenseBanner(moduleIds: readonly string[]): string {
  const found = NOTICES.filter((n) => moduleIds.some((id) => n.test.test(id)));
  if (!found.length) return '';
  return `/*! ${found.map((n) => n.text).join(' | ')} | Full texts: licenses/third-party.md */`;
}

/** Декодер meshoptimizer лежит в пакете three (examples/jsm/libs) — Vite build.license его отдельно не выписывает. */
export const MESHOPT_LICENSE = `
## meshoptimizer decoder (three/examples/jsm/libs/meshopt_decoder.module.js) (MIT)

MIT License

Copyright (c) 2016-2026 Arseny Kapoulkine

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;
