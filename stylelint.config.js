const SET_BY_STYLE_VARIABLES = [
  '/color$/',
  'background',
  'font',
  'font-family',
  'font-size',
  'font-weight',
  'line-height',
  '/radius$/',
  '/gap$/',
  '/^margin/',
  '/^padding/',
  'box-shadow',
];

// A size of the design is a style value also inside min(), max(), clamp() and calc(); a number alone multiplies one.
const SIZE_UNITS = ['px', 'rem', 'em', '%'];

export default {
  plugins: ['stylelint-declaration-strict-value'],
  // The style values every file may use: a name that is not here fails the check.
  referenceFiles: ['src/shared/styles/tokens.css'],
  rules: {
    'no-unknown-custom-properties': true,
    'block-no-empty': true,
    'declaration-block-no-duplicate-properties': true,
    'no-duplicate-selectors': true,
    'color-named': 'never',
    'color-no-hex': true,
    'function-disallowed-list': [
      'rgb',
      'rgba',
      'hsl',
      'hsla',
      'hwb',
      'lab',
      'lch',
      'oklab',
      'oklch',
      'color',
      'color-mix',
    ],
    'declaration-property-unit-disallowed-list': {
      '/^(margin|padding)/': SIZE_UNITS,
      '/gap$/': SIZE_UNITS,
      '/radius$/': SIZE_UNITS,
      '/^font(-size)?$/': SIZE_UNITS,
      'line-height': SIZE_UNITS,
    },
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
