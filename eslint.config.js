import js from '@eslint/js';
import reactPlugin from 'eslint-plugin-react';
import reactHooksPlugin from 'eslint-plugin-react-hooks';
import prettierPlugin from 'eslint-plugin-prettier';
import jsxA11yPlugin from 'eslint-plugin-jsx-a11y';
import { FlatCompat } from '@eslint/eslintrc';

const compat = new FlatCompat();

export default [
  // Global ignores - files and directories to skip
  {
    ignores: [
      'node_modules/**',
      'dist/**',
      'dist-ssr/**',
      'content/**',
      '**/src/data/generatedData.js',
      '.husky/**',
      '.cursor/**',
      '.claude/**',
      '.vscode/**',
      '.worktrees/**',
      '.agents/**',
      '.vercel/**',
      'coverage/**',
      'playwright-report/**',
      'test-results/**',
      '.tmp-generate-data-*/**',
      '*.log',
      '*.local',
      'public/**',
    ],
  },
  js.configs.recommended,
  ...compat.extends('plugin:react/recommended'),
  ...compat.extends('plugin:react-hooks/recommended'),
  ...compat.extends('plugin:jsx-a11y/recommended'),
  ...compat.extends('plugin:prettier/recommended'),
  {
    files: ['**/*.js', '**/*.jsx'],
    plugins: {
      react: reactPlugin,
      'react-hooks': reactHooksPlugin,
      prettier: prettierPlugin,
      'jsx-a11y': jsxA11yPlugin,
    },
    languageOptions: {
      ecmaVersion: 2025, // JSON import attributes are required by the Node snapshot API.
      sourceType: 'module',
      globals: {
        document: 'readonly',
        window: 'readonly',
        console: 'readonly',
        setTimeout: 'readonly',
        clearTimeout: 'readonly',
      },
      parserOptions: {
        ecmaFeatures: {
          jsx: true,
        },
      },
    },
    rules: {
      // Prettier rules
      'prettier/prettier': ['error', {}, { usePrettierrc: true }],

      // React rules - only override specific rules
      'react/prop-types': 'off', // turn off prop validation. requires too much boilerplate
      'react/react-in-jsx-scope': 'off',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      'react/function-component-definition': [
        'warn',
        {
          namedComponents: 'arrow-function',
          unnamedComponents: 'arrow-function',
        },
      ],
      'react/no-unescaped-entities': ['error', { forbid: ['<', '>', '{', '}'] }],

      // General JavaScript rules - only override specific rules
      'no-unused-vars': 'warn',
      'no-console': ['warn', { allow: ['warn', 'error'] }],
    },
    settings: {
      react: {
        version: 'detect',
      },
    },
  },
  // Add specific configuration for scripts directory
  {
    files: ['scripts/**/*.js'],
    languageOptions: {
      globals: {
        process: 'readonly',
      },
    },
    rules: {
      'no-console': 'off', // Allow console usage in scripts
    },
  },
];
