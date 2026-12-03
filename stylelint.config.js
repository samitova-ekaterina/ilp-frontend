const SET_BY_STYLE_VARIABLES = [
  '/color$/',
  'background',
  'font-family',
  'font-size',
  'font-weight',
  'line-height',
  'border-radius',
  'gap',
  '/^margin/',
  '/^padding/',
];

export default {
  plugins: ['stylelint-declaration-strict-value'],
  rules: {
    'block-no-empty': true,
    'declaration-block-no-duplicate-properties': true,
    'no-duplicate-selectors': true,
    'color-named': 'never',
    'color-no-hex': true,
    'function-disallowed-list': ['rgb', 'rgba', 'hsl', 'hsla'],
    'scale-unlimited/declaration-strict-value': [
      SET_BY_STYLE_VARIABLES,
      { ignoreValues: ['0', 'auto', 'inherit', 'transparent'], expandShorthand: true },
    ],
  },
  overrides: [
    {
      // The only file where colours and sizes are written as values.
      files: ['src/shared/styles/tokens.css'],
      rules: { 'color-no-hex': null },
    },
  ],
};
