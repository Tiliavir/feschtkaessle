/// <reference types="node" />
import { existsSync, globSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('files named in AGENTS.md exist', () => {
  const paths = [
    ...readFileSync('AGENTS.md', 'utf8').matchAll(/`((?:assets|content|data|docs|layouts|static|tests)\/[^`\s]*)`/g),
  ];
  expect(paths.length).toBeGreaterThan(0);
  expect(paths.map(([, path]) => path).filter((path) => !existsSync(path))).toEqual([]);
});

test('no innerHTML in the app', () => {
  const files = globSync('assets/ts/**/*.ts');
  expect(files.length).toBeGreaterThan(0);
  expect(
    files.filter((file) => /\b(?:innerHTML|outerHTML|insertAdjacentHTML)\b/.test(readFileSync(file, 'utf8'))),
  ).toEqual([]);
});
