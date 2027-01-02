import { render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { LoadingPlaceholder } from './LoadingPlaceholder';

it('tells in words that a page is loading', () => {
  render(<LoadingPlaceholder />);

  const status = screen.getByRole('status');

  expect(status).toHaveTextContent('Loading…');
});

it('keeps the words for a screen reader when it stands in place of a small element', () => {
  render(<LoadingPlaceholder shape="control" />);

  const status = screen.getByRole('status');

  expect(status).toHaveTextContent('Loading…');
});

it('tells in other words that the application is starting when it is asked to', () => {
  render(<LoadingPlaceholder words="starting" />);

  const status = screen.getByRole('status');

  expect(status).toHaveTextContent('The app is starting. This takes a few minutes.');
});

it('tells the words of the page when it has its own, as the check of a link', () => {
  render(<LoadingPlaceholder label="Checking the link…" />);

  const status = screen.getByRole('status');

  expect(status).toHaveTextContent('Checking the link…');
  expect(status).not.toHaveTextContent('Loading…');
});

it('is a bar of progress with a name only for a screen reader in the row of a list', () => {
  render(<LoadingPlaceholder shape="row" label="Parsing" />);

  const bar = screen.getByRole('progressbar', { name: 'Parsing' });

  expect(bar).not.toHaveAttribute('aria-valuenow');
  expect(bar).toHaveTextContent('');
  expect(screen.queryByRole('status')).toBeNull();
});

type Block = { prelude: string; declarations: [string, string][]; blocks: Block[] };

// Enough of CSS for a style file of a component: rules, at-rules with blocks and declarations.
function parse(css: string): Block {
  const root: Block = { prelude: '', declarations: [], blocks: [] };
  const open = [root];
  let text = '';
  const declare = () => {
    const [property, ...value] = text.split(':');
    if (value.length > 0) {
      open[0].declarations.push([property.trim(), value.join(':').trim()]);
    }
    text = '';
  };
  for (const character of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (character === '{') {
      const block: Block = { prelude: text.trim(), declarations: [], blocks: [] };
      open[0].blocks.push(block);
      open.unshift(block);
      text = '';
    } else if (character === '}') {
      declare();
      open.shift();
    } else if (character === ';') {
      declare();
    } else {
      text += character;
    }
  }
  return root;
}

const REDUCED = '@media (prefers-reduced-motion: reduce)';

const isAnimation = ([property]: [string, string]) =>
  property === 'animation' || property === 'animation-name';

// Which rules move something and which only pulse, with motion and with the system setting "reduce motion".
function motionOf(css: string) {
  const root = parse(css);
  const keyframes = root.blocks.filter((block) => block.prelude.startsWith('@keyframes '));
  const changes = new Map(
    keyframes.map((block) => [
      block.prelude.slice('@keyframes '.length).trim(),
      block.blocks.flatMap((step) => step.declarations.map(([property]) => property)),
    ]),
  );
  const moves = (name: string) => changes.get(name)!.some((property) => property !== 'opacity');
  const animationsIn = (rule: Block | undefined) =>
    (rule?.declarations ?? [])
      .filter(isAnimation)
      .flatMap(([, value]) => value.split(/[\s,]+/).filter((word) => changes.has(word)));
  const bySelector = (blocks: Block[]) =>
    new Map(
      blocks
        .filter((block) => !block.prelude.startsWith('@'))
        .map((block) => [block.prelude, block]),
    );
  const usual = bySelector(root.blocks);
  const reduced = bySelector(
    root.blocks.filter((block) => block.prelude === REDUCED).flatMap((block) => block.blocks),
  );
  const selectors = [...new Set([...usual.keys(), ...reduced.keys()])];
  const withoutMotion = (selector: string) => {
    const override = reduced.get(selector);
    return animationsIn(override?.declarations.some(isAnimation) ? override : usual.get(selector));
  };
  return {
    moving: selectors.filter((selector) => animationsIn(usual.get(selector)).some(moves)),
    movingWithoutMotion: selectors.filter((selector) => withoutMotion(selector).some(moves)),
    pulsingWithoutMotion: selectors.filter((selector) =>
      withoutMotion(selector).some((name) => !moves(name)),
    ),
  };
}

const RUN =
  '.runner { animation: run 1s infinite; } @keyframes run { to { transform: translateX(9px); } }';
const PULSE = '@keyframes pulse { from { opacity: 1; } to { opacity: 0.4; } }';

it.each([
  ['without a rule for reduced motion', RUN, ['.runner'], []],
  [
    'when the rule only slows the runner',
    `${RUN} ${REDUCED} { .runner { animation: run 4s; } }`,
    ['.runner'],
    [],
  ],
  [
    'when the rule stops the runner and nothing pulses',
    `${RUN} ${REDUCED} { .runner { animation: none; } }`,
    [],
    [],
  ],
  [
    'when the pulse moves the bar too',
    `${RUN} ${REDUCED} { .runner { animation: none; } .track { animation: grow 2s; } } @keyframes grow { to { opacity: 0.4; transform: scaleX(0.9); } }`,
    ['.track'],
    [],
  ],
  [
    'when the rule stops the runner and the bar pulses',
    `${RUN} ${REDUCED} { .runner { animation: none; } .track { animation: pulse 2s; } } ${PULSE}`,
    [],
    ['.track'],
  ],
])('finds what moves and what pulses with reduced motion %s', (_, css, moving, pulsing) => {
  const motion = motionOf(css);

  expect(motion.moving).toEqual(['.runner']);
  expect(motion.movingWithoutMotion).toEqual(moving);
  expect(motion.pulsingWithoutMotion).toEqual(pulsing);
});

it('runs the bar of waiting, and with reduced motion the bar stands and pulses', () => {
  const motion = motionOf(
    readFileSync('src/shared/components/LoadingPlaceholder.module.css', 'utf8'),
  );

  expect(motion.moving).toEqual(['.runner']);
  expect(motion.movingWithoutMotion).toEqual([]);
  expect(motion.pulsingWithoutMotion).toEqual(['.track']);
});
