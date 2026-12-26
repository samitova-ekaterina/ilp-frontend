import { readdirSync } from 'node:fs';
import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import boundaries from 'eslint-plugin-boundaries';
import i18next from 'eslint-plugin-i18next';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

// Written once: the settings below for tests repeat the list without the last one.
const FORBIDDEN_EVERYWHERE = [
  {
    selector: "JSXAttribute[name.name='style']",
    message: 'Styles live in the style files of components, not in the markup.',
  },
  {
    selector: "MemberExpression[object.name='i18n'][property.name='language']",
    message:
      'The browser may ask for a language without texts here: take languageOfTheTexts of src/shared/i18n/i18n.ts.',
  },
];
const ACTION_WITHOUT_A_NAME = {
  selector:
    "CallExpression[callee.name='useMutation']:not(:has(CallExpression[callee.name='owned'] > ObjectExpression > Property[key.name='action']))",
  message:
    'Each action is written through owned() with its name, "action", so e2e/matrix.spec.ts has a row for it.',
};

const SECTIONS_OF_TEXTS = readdirSync('public/locales/en').map((file) => file.replace('.json', ''));

// A page waits for the texts of its own section and the common ones, named for the whole component, for one text or before a colon in its key.
const textsOnlyOf = (sections, whereTheKeysAre = '') => {
  const message = `The texts here are of these sections: ${sections.join(', ')}. No page waits for others.`;
  const others = SECTIONS_OF_TEXTS.filter((section) => !sections.includes(section)).join('|');
  return [
    {
      selector: `:matches(CallExpression[callee.name='useTranslation'], Property[key.name='ns']) Literal${sections
        .map((section) => `:not([value='${section}'])`)
        .join('')}`,
      message,
    },
    { selector: `${whereTheKeysAre} Literal[value=/^(${others}):/]`, message },
    { selector: `${whereTheKeysAre} TemplateElement[value.raw=/^(${others}):/]`, message },
  ];
};

export default tseslint.config(
  { ignores: ['dist', 'reports', 'src/shared/models/api'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, boundaries, i18next },
    settings: {
      // The folder rules must find the file behind every import the way TypeScript does, with or without an extension.
      'import/resolver': { typescript: { project: './tsconfig.app.json' } },
      'boundaries/elements': [
        { type: 'app', pattern: 'src/app' },
        { type: 'feature', pattern: 'src/features/*', capture: ['feature'] },
        { type: 'shared', pattern: 'src/shared' },
      ],
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-explicit-any': 'error',
      'no-console': 'error',
      'no-restricted-globals': [
        'error',
        { name: 'fetch', message: 'Every request goes through src/shared/services/request.ts.' },
      ],
      // Every text a user reads comes from the files of interface texts.
      'i18next/no-literal-string': [
        'error',
        {
          mode: 'jsx-only',
          'jsx-attributes': { include: ['^aria-label$', '^title$', '^alt$', '^placeholder$'] },
        },
      ],
      'no-restricted-syntax': ['error', ...FORBIDDEN_EVERYWHERE, ACTION_WITHOUT_A_NAME],
      // A feature takes common things from shared and never looks into another feature; shared knows no feature.
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          policies: [
            {
              from: { element: { type: 'app' } },
              allow: { to: { element: { types: ['app', 'feature', 'shared'] } } },
            },
            {
              from: { element: { type: 'feature' } },
              allow: { to: { element: { type: 'shared' } } },
            },
            {
              from: { element: { type: 'feature' } },
              allow: {
                to: {
                  element: {
                    type: 'feature',
                    captured: { feature: '{{ from.element.captured.feature }}' },
                  },
                },
              },
            },
            {
              from: { element: { type: 'shared' } },
              allow: { to: { element: { type: 'shared' } } },
            },
          ],
        },
      ],
    },
  },
  ...readdirSync('src/features').map((feature) => ({
    files: [`src/features/${feature}/**/*.{ts,tsx}`],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...FORBIDDEN_EVERYWHERE,
        ACTION_WITHOUT_A_NAME,
        ...textsOnlyOf([feature, 'common']),
      ],
    },
  })),
  {
    files: ['src/shared/**/*.{ts,tsx}'],
    // The terms stand on the second screen of the registration only.
    ignores: ['src/shared/components/TermsBox.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...FORBIDDEN_EVERYWHERE,
        ACTION_WITHOUT_A_NAME,
        // A message is given the whole key of its text, and is read by the one who shows it.
        ...textsOnlyOf(['common'], 'CallExpression[callee.name=/^(t|common)$/]'),
      ],
    },
  },
  {
    files: ['src/shared/services/logger.ts'],
    rules: { 'no-console': 'off' },
  },
  {
    files: ['src/shared/services/request.ts'],
    rules: { 'no-restricted-globals': 'off' },
  },
  {
    // A test writes sample texts in the markup and reads the files of interface texts from the disk.
    files: ['src/**/*.test.{ts,tsx}', 'src/shared/testing/**'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      'i18next/no-literal-string': 'off',
      'no-restricted-syntax': ['error', ...FORBIDDEN_EVERYWHERE],
    },
  },
  {
    // An end-to-end test runs in Node.js and passes small pieces of code to the page in the browser.
    files: ['e2e/**/*.{ts,tsx}', 'playwright.config.ts'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: { globals: globals.node },
  },
  {
    // A reminder for a new script: that each present one refuses a value named twice is shown by its own test.
    files: ['scripts/**/*.mjs'],
    ignores: ['scripts/json.mjs', 'scripts/**/*.test.mjs'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'JSON',
          property: 'parse',
          message:
            'Reports are read with readJson of scripts/json.mjs: it refuses a value named twice.',
        },
      ],
    },
  },
  prettier,
);
