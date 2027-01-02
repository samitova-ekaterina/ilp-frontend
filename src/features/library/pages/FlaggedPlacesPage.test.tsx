import { focusManager } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import i18n from 'i18next';
import { http, HttpResponse } from 'msw';
import { createMemoryRouter, Outlet } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ActionMessage } from '../../../shared/components/ActionMessage';
import type { FlaggedPlace } from '../../../shared/models/api';
import { useToasts } from '../../../shared/services/toasts';
import { anAnswerHeldBack } from '../../../shared/testing/heldAnswer';
import { withRequests } from '../../../shared/testing/render';
import { setWideScreen } from '../../../shared/testing/screenWidth';
import {
  aPlace,
  MATERIALS_PATH,
  material,
  PLACES_PATH,
  problem,
  server,
  signedInAs,
  teacher,
  thePlaces,
} from '../../../shared/testing/server';
import FlaggedPlacesPage from './FlaggedPlacesPage';

const ADDRESS = '/library/materials/food/flagged';
const CONFIRMATION = '/api/v1/flags/:id/confirmation';
const EXCLUSION = '/api/v1/exercises/:id/exclusion';

beforeEach(() => {
  window.scrollTo = vi.fn();
  focusManager.setFocused(undefined);
  Element.prototype.scrollIntoView = vi.fn();
});

const ofTheExercise = (number: string, other: Partial<FlaggedPlace['exercise']> = {}) => ({
  ...aPlace('any').exercise,
  id: `exercise-${number}`,
  number,
  ...other,
});
// A place is known on the screen by its exercise: each has one of its own unless the test says otherwise.
const inExercise = (number: string, other: Partial<FlaggedPlace> = {}) =>
  aPlace(`place-${number}`, { exercise: ofTheExercise(number), ...other });
const checked = { checked: true, actions: ['correct', 'exclude'] };

// The server of these tests keeps its places and does with them what it is asked for.
function theServerHas(places: FlaggedPlace[]) {
  let now = places;
  const excluded = new Set<string>();
  const asked: string[] = [];
  const ask = (what: string, id: unknown) => asked.push(`${what} ${String(id)}`);
  const confirmIt = (id: unknown) => {
    now = now.map((place) => (place.id === id ? { ...place, ...checked } : place));
  };
  server.use(
    http.get(PLACES_PATH, () =>
      HttpResponse.json(thePlaces(now.filter(({ exercise }) => !excluded.has(exercise.id)))),
    ),
    http.post(CONFIRMATION, ({ params: { id } }) => {
      ask('confirm', id);
      confirmIt(id);
      return new HttpResponse(null, { status: 204 });
    }),
    http.put(EXCLUSION, ({ params: { id } }) => {
      ask('exclude', id);
      excluded.add(String(id));
      return new HttpResponse(null, { status: 204 });
    }),
    http.delete(EXCLUSION, ({ params: { id } }) => {
      ask('return', id);
      excluded.delete(String(id));
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return { asked, confirmIt, takeBack: (id: unknown) => excluded.delete(String(id)) };
}

function openThePage(at = ADDRESS) {
  server.use(signedInAs(teacher));
  const router = createMemoryRouter(
    [
      {
        Component: () => (
          <>
            <ActionMessage />
            <Outlet />
          </>
        ),
        children: [
          { path: '/before', Component: () => <h1>Before</h1> },
          { path: '/library/materials/:materialId/flagged', Component: FlaggedPlacesPage },
          { path: '/library/materials/:materialId/report', Component: () => <h1>The report</h1> },
        ],
      },
    ],
    { initialEntries: ['/before', at], initialIndex: 1 },
  );
  render(withRequests(<RouterProvider router={router} />));
  return { user: userEvent.setup(), router };
}

const openPlace = (exercise: string) =>
  screen.findByRole('heading', { level: 2, name: new RegExp(`^${exercise},`) });
const nameOfTheOpenPlace = () => screen.getByRole('heading', { level: 2 }).textContent;
const button = (name: string) => screen.getByRole('button', { name });
const told = () =>
  useToasts.getState().toasts.map((toast) => (toast.kind === 'done' ? toast.says : toast.message));

describe('the open place', () => {
  it('has its reason, its exercise with the page, and the task with its answers', async () => {
    theServerHas([inExercise('2')]);
    openThePage();

    expect(await openPlace('Exercise 2')).toHaveTextContent('Exercise 2, page 2.');
    expect(screen.getByText('Several answers in the key')).toBeVisible();
    expect(screen.getByText(/Complete the sentences\./)).toBeVisible();
    expect(screen.getByText(/It was a party/).closest('p')).toHaveTextContent(
      '5. It was a party, so she wore, put on her best dress.',
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Flagged places');
    expect(screen.getByRole('link', { name: 'Back' })).toHaveAttribute(
      'href',
      '/library/materials/food/report',
    );
  });

  it.each([
    ['its title', { number: null, title: 'Warm-up' }, 'Warm-up, page 2.'],
    ['its page', { number: null, title: null }, 'page 2.'],
  ])('of an exercise without a number is named by %s', async (_, names, name) => {
    theServerHas([aPlace('a', { exercise: ofTheExercise('1', names) })]);
    openThePage();

    expect(await screen.findByRole('heading', { level: 2 })).toHaveTextContent(name);
  });

  it('without an answer keeps the gap in its text', async () => {
    const task = {
      number: 1,
      text: 'They ____ to the market.',
      body: { parts: [{ id: 'g', key: [], position: 5 }] },
    };
    theServerHas([inExercise('1', { actions: ['exclude'], task: { ...task } })]);
    openThePage();

    await openPlace('Exercise 1');
    expect(screen.getByText(/They/).parentElement).toHaveTextContent('1. They ___ to the market.');
  });

  it('tells a screen reader with its name whether it is checked', async () => {
    theServerHas([inExercise('1'), inExercise('2', checked)]);
    const { user } = openThePage();

    expect(await openPlace('Exercise 1')).toHaveAccessibleDescription('Not checked');
    await user.click(button('Next place'));
    expect(await openPlace('Exercise 2')).toHaveAccessibleDescription('Checked');
  });

  it('can be excluded only when the server allows it', async () => {
    theServerHas([inExercise('1', { actions: ['confirm'] })]);
    openThePage();

    await openPlace('Exercise 1');
    expect(button('Confirm this place')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Exclude exercise' })).toBeNull();
  });

  it('with a reason not known here has the spare words', async () => {
    theServerHas([inExercise('1', { reason: 'made_from_theory' })]);
    openThePage();

    expect(await screen.findByText('Check this place')).toBeVisible();
  });

  it('is at first the first one to check, written into the address without an entry of the history', async () => {
    theServerHas([inExercise('1', checked), inExercise('2'), inExercise('3')]);
    const { router } = openThePage();

    await openPlace('Exercise 2');

    await waitFor(() => expect(router.state.location.search).toBe('?place=place-2'));
    expect(screen.getByText('2 of 3')).toBeVisible();
    await act(() => router.navigate(-1));
    expect(router.state.location.pathname).toBe('/before');
  });

  it('is the one of the address, and the first one to check when that one is gone', async () => {
    theServerHas([inExercise('1'), inExercise('2', checked)]);
    openThePage(`${ADDRESS}?place=place-2`);
    await openPlace('Exercise 2');
  });

  it('of an address that names no place of this material is the first one to check', async () => {
    theServerHas([inExercise('1', checked), inExercise('2')]);
    const { router } = openThePage(`${ADDRESS}?place=another`);
    await openPlace('Exercise 2');
    await waitFor(() => expect(router.state.location.search).toBe('?place=place-2'));
  });

  it('changes with the arrows in a circle, and the focus comes to its name', async () => {
    theServerHas([inExercise('1'), inExercise('2', checked), inExercise('3')]);
    const { user } = openThePage();
    await openPlace('Exercise 1');

    await user.click(button('Previous place'));
    expect(await openPlace('Exercise 3')).toHaveFocus();
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
    await user.click(button('Next place'));
    expect(await openPlace('Exercise 1')).toHaveFocus();
    await user.click(button('Next place'));
    expect(await openPlace('Exercise 2')).toHaveFocus();
    expect(screen.getByText('2 of 3')).toBeVisible();
  });

  it('alone has no other one to go to', async () => {
    theServerHas([inExercise('1')]);
    openThePage();
    await openPlace('Exercise 1');

    expect(button('Previous place')).toHaveAttribute('aria-disabled', 'true');
    expect(button('Next place')).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('an exercise without a type', () => {
  const noType = (content: FlaggedPlace['content']) =>
    inExercise('6', {
      reason: 'type_not_recognized',
      actions: ['exclude'],
      task: null,
      content,
      exercise: ofTheExercise('6', { hasType: false }),
    });
  const sections = () =>
    screen.getAllByRole('heading', { level: 3 }).map((name) => name.parentElement!.textContent);

  it('shows what was found in it and can only be excluded', async () => {
    const tasks = [
      { number: 1, text: 'go', body: { parts: [{ id: 'a', key: ['went', 'gone'] }] } },
      { number: 2, text: 'buy', body: { parts: [] } },
    ];
    theServerHas([noType({ sharedBody: { bank: ['scarf', 'boots'] }, tasks })]);
    openThePage();

    expect(await screen.findByText('Not parsed', { ignore: '[hidden]' })).toBeVisible();
    expect(sections()).toEqual([
      'Words to choose fromscarf, boots',
      'Tasks1. go2. buy',
      'Key1. went, gone',
    ]);
    expect(screen.getByRole('heading', { level: 2 })).toHaveAccessibleDescription('Not parsed');
    expect(screen.queryByRole('button', { name: 'Confirm this place' })).toBeNull();
    expect(button('Exclude exercise')).toBeVisible();
  });

  it('with nothing in it shows its reason alone', async () => {
    theServerHas([noType({ sharedBody: null, tasks: [] })]);
    openThePage();

    expect(await screen.findByText('Exercise type not recognised')).toBeVisible();
    expect(screen.queryByRole('heading', { level: 3 })).toBeNull();
  });
});

describe('a confirmation', () => {
  it('leads to the next place to check', async () => {
    const { asked } = theServerHas([inExercise('1'), inExercise('2', checked), inExercise('3')]);
    const { user } = openThePage();
    await openPlace('Exercise 1');

    await user.click(button('Confirm this place'));

    expect(await openPlace('Exercise 3')).toHaveFocus();
    expect(asked).toEqual(['confirm place-1']);
    expect(told()).toEqual([]);
  });

  it('of the last place stays there and says that all are checked', async () => {
    theServerHas([inExercise('1', checked), inExercise('2')]);
    const { user } = openThePage();
    await openPlace('Exercise 2');

    await user.click(button('Confirm this place'));

    await waitFor(() => expect(told()).toEqual(['library:places.allChecked']));
    expect(nameOfTheOpenPlace()).toContain('Exercise 2');
    expect(screen.queryByRole('button', { name: 'Confirm this place' })).toBeNull();
  });

  it('of a place without an answer asks for the answer and sends nothing', async () => {
    const { asked } = theServerHas([
      inExercise('1', { actions: ['correct', 'exclude'] }),
      inExercise('2', { actions: ['correct', 'exclude'] }),
    ]);
    const { user } = openThePage();
    await openPlace('Exercise 1');

    expect(button('Confirm this place').className).toContain('notYet');
    await user.click(button('Confirm this place'));

    expect(screen.getByRole('alert')).toHaveTextContent(
      'There must be at least one answer. Add one first.',
    );
    expect(asked).toEqual([]);
    await user.click(button('Next place'));
    await openPlace('Exercise 2');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  // Its answer came, and the next place has opened under the finger.
  it('is not given to the next place by the second press of a double one', async () => {
    const { asked } = theServerHas([inExercise('1'), inExercise('2'), inExercise('3')]);
    openThePage();
    await openPlace('Exercise 1');
    const press = { detail: 1, clientX: 100, clientY: 400 };

    fireEvent.click(button('Confirm this place'), press);
    await openPlace('Exercise 2');
    await waitFor(() => expect(button('Confirm this place')).not.toHaveAttribute('aria-disabled'));
    fireEvent.click(button('Confirm this place'), { ...press, detail: 2 });

    await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
    expect(asked).toEqual(['confirm place-1']);
    expect(nameOfTheOpenPlace()).toContain('Exercise 2');
    fireEvent.click(button('Confirm this place'), press);
    await openPlace('Exercise 3');
    expect(asked).toEqual(['confirm place-1', 'confirm place-2']);
  });

  it('answered after the user has gone to another place leaves the user there', async () => {
    const { confirmIt } = theServerHas([inExercise('1'), inExercise('2'), inExercise('3')]);
    const answer = anAnswerHeldBack();
    server.use(
      http.post(CONFIRMATION, async ({ params: { id } }) => {
        await answer.held();
        confirmIt(id);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    setWideScreen(true);
    const { user } = openThePage();
    await openPlace('Exercise 1');
    await user.click(button('Confirm this place'));
    await user.click(button('Next place'));
    await user.click(button('Next place'));
    await openPlace('Exercise 3');

    answer.letItGo();

    expect(await screen.findByRole('img', { name: 'Checked' })).toBeVisible();
    // Only then is the action over, and what comes after it has been done.
    await waitFor(() => expect(button('Confirm this place')).not.toHaveAttribute('aria-disabled'));
    expect(nameOfTheOpenPlace()).toContain('Exercise 3');
  });

  it('is not asked for while another action on the material is on its way', async () => {
    const { asked } = theServerHas([inExercise('1')]);
    openThePage();
    await openPlace('Exercise 1');
    const confirm = button('Confirm this place');

    // Both in one turn: the buttons are not drawn closed yet.
    act(() => {
      button('Exclude exercise').click();
      confirm.click();
    });

    await screen.findByText('Exercise excluded');
    expect(asked).toEqual(['exclude exercise-1']);
  });

  it.each([
    ['refused is over', 409, 'true'],
    ['failed is over', 503, null],
  ])(
    '%s with a reading on its way: %i leaves the buttons disabled as %s',
    async (_, status, is) => {
      theServerHas([inExercise('1'), inExercise('2')]);
      const { user } = openThePage();
      await openPlace('Exercise 1');
      const reading = anAnswerHeldBack();
      server.use(
        http.post(CONFIRMATION, () =>
          HttpResponse.json(problem(status, 'flag.not-confirmable'), { status }),
        ),
        http.get(PLACES_PATH, () => reading.held()),
      );

      await user.click(button('Confirm this place'));
      await waitFor(() => expect(reading.asked()).toBe(1));

      await waitFor(() =>
        expect(button('Exclude exercise').getAttribute('aria-disabled')).toBe(is),
      );
      reading.letItGo();
      await waitFor(() => expect(button('Exclude exercise')).not.toHaveAttribute('aria-disabled'));
    },
  );

  it.each([
    [
      'found closed already is no news to the user who has gone to another place',
      'flag.closed',
      true,
    ],
    ['found closed already is told at its place', 'flag.closed', false],
    [
      'refused is told also to the user who has gone to another place',
      'flag.not-confirmable',
      true,
    ],
  ])('%s', async (_, code, isGone) => {
    const { confirmIt } = theServerHas([inExercise('1'), inExercise('2')]);
    const answer = anAnswerHeldBack();
    server.use(
      http.post(CONFIRMATION, async ({ params: { id } }) => {
        await answer.held();
        confirmIt(id);
        return HttpResponse.json(problem(409, code), { status: 409 });
      }),
    );
    const { user } = openThePage();
    await openPlace('Exercise 1');
    await user.click(button('Confirm this place'));
    if (isGone) {
      await user.click(button('Next place'));
      await openPlace('Exercise 2');
    }
    // Told by the common handler of the application, which is not here.
    useToasts
      .getState()
      .show('errors.unexpected', undefined, null, { action: 'place-confirmation' });

    answer.letItGo();

    const isTold = code !== 'flag.closed' || !isGone;
    await waitFor(() => expect(button('Exclude exercise')).not.toHaveAttribute('aria-disabled'));
    await waitFor(() => expect(told()).toHaveLength(isTold ? 1 : 0));
  });

  it('refused is no news at another place', async () => {
    const { confirmIt } = theServerHas([inExercise('1'), inExercise('2')]);
    server.use(
      http.post(CONFIRMATION, ({ params: { id } }) => {
        confirmIt(id);
        return HttpResponse.json(problem(409, 'flag.closed'), { status: 409 });
      }),
    );
    const { user } = openThePage();
    await openPlace('Exercise 1');
    await user.click(button('Confirm this place'));
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Confirm this place' })).toBeNull(),
    );
    act(() => {
      useToasts
        .getState()
        .show('errors.unexpected', undefined, null, { action: 'place-confirmation' });
    });

    await user.click(button('Next place'));

    await openPlace('Exercise 2');
    expect(told()).toEqual([]);
  });

  it('on its way holds the other actions', async () => {
    const { asked } = theServerHas([inExercise('1'), inExercise('2')]);
    const answer = anAnswerHeldBack();
    server.use(
      http.post(CONFIRMATION, async () => {
        asked.push('confirm');
        await answer.held();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const { user } = openThePage();
    await openPlace('Exercise 1');
    await user.click(button('Confirm this place'));

    await waitFor(() => expect(button('Exclude exercise')).toHaveAttribute('aria-disabled'));
    await user.click(button('Exclude exercise'));
    await user.click(button('Confirm this place'));

    expect(asked).toEqual(['confirm']);
    answer.letItGo();
    await waitFor(() => expect(button('Exclude exercise')).not.toHaveAttribute('aria-disabled'));
  });

  it('refused, as of a place checked in another tab, is followed by what the server has now', async () => {
    const { confirmIt } = theServerHas([inExercise('1'), inExercise('2')]);
    server.use(
      http.post(CONFIRMATION, ({ params: { id } }) => {
        confirmIt(id);
        return HttpResponse.json(problem(409, 'flag.closed'), { status: 409 });
      }),
    );
    const { user } = openThePage();
    await openPlace('Exercise 1');

    await user.click(button('Confirm this place'));

    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Confirm this place' })).toBeNull(),
    );
    expect(nameOfTheOpenPlace()).toContain('Exercise 1');
  });

  it('done, with the places not read after it, is not asked for again: only the reading is', async () => {
    const { asked } = theServerHas([inExercise('1'), inExercise('2')]);
    const { user } = openThePage();
    await openPlace('Exercise 1');
    server.use(
      http.get(PLACES_PATH, () => HttpResponse.json(problem(500, 'internal'), { status: 500 }), {
        once: true,
      }),
    );

    await user.click(button('Confirm this place'));

    const again = await screen.findByRole('button', { name: 'Try again' });
    const answer = anAnswerHeldBack();
    server.use(http.get(PLACES_PATH, () => answer.held(), { once: true }));
    await user.click(again);

    expect(await screen.findByText('Loading…')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    answer.letItGo();
    expect(await openPlace('Exercise 2')).toHaveFocus();
    expect(asked).toEqual(['confirm place-1']);
    expect(told()).toEqual([]);
  });

  it('of the last place, with the places read only at Try again, is said then', async () => {
    theServerHas([inExercise('1', checked), inExercise('2')]);
    const { user } = openThePage();
    await openPlace('Exercise 2');
    server.use(
      http.get(PLACES_PATH, () => HttpResponse.json(problem(500, 'internal'), { status: 500 }), {
        once: true,
      }),
    );
    await user.click(button('Confirm this place'));
    const again = await screen.findByRole('button', { name: 'Try again' });
    expect(told()).toEqual([]);

    await user.click(again);

    await waitFor(() => expect(told()).toEqual(['library:places.allChecked']));
  });
});

describe('an exclusion', () => {
  const places = () => [
    inExercise('1'),
    aPlace('a', { exercise: ofTheExercise('2') }),
    aPlace('b', { exercise: ofTheExercise('2') }),
    inExercise('3'),
  ];

  it('takes away all the places of the exercise, opens the next one and offers to return it', async () => {
    const { asked } = theServerHas(places());
    const { user } = openThePage(`${ADDRESS}?place=a`);
    await openPlace('Exercise 2');

    await user.click(button('Exclude exercise'));

    await openPlace('Exercise 3');
    expect(screen.getByText('2 of 2')).toBeVisible();
    await waitFor(() => expect(button('Return')).toHaveFocus());
    expect(button('Return')).toHaveAccessibleDescription('Exercise excluded');
    expect(asked).toEqual(['exclude exercise-2']);
  });

  it('is taken back by Return: the message goes and the place opens again', async () => {
    const { asked } = theServerHas(places());
    const { user } = openThePage(`${ADDRESS}?place=b`);
    await openPlace('Exercise 2');
    await user.click(button('Exclude exercise'));

    await user.click(await screen.findByRole('button', { name: 'Return' }));

    expect(await openPlace('Exercise 2')).toHaveFocus();
    expect(screen.getByText('3 of 4')).toBeVisible();
    expect(screen.queryByText('Exercise excluded')).toBeNull();
    expect(asked).toEqual(['exclude exercise-2', 'return exercise-2']);
  });

  it('of the only exercise leaves the page without places and can still be taken back', async () => {
    theServerHas([inExercise('1')]);
    const { user } = openThePage();
    await openPlace('Exercise 1');

    await user.click(button('Exclude exercise'));

    expect(await screen.findByText('No flagged places')).toBeVisible();
    await user.click(await screen.findByRole('button', { name: 'Return' }));
    expect(await openPlace('Exercise 1')).toHaveFocus();
  });

  it('leaves the user at the place gone to before it was taken back', async () => {
    const { takeBack } = theServerHas(places());
    const { user } = openThePage(`${ADDRESS}?place=a`);
    await openPlace('Exercise 2');
    await user.click(button('Exclude exercise'));
    await openPlace('Exercise 3');
    const answer = anAnswerHeldBack();
    server.use(
      http.delete(EXCLUSION, async ({ params: { id } }) => {
        await answer.held();
        takeBack(id);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    await user.click(await screen.findByRole('button', { name: 'Return' }));
    await user.click(button('Next place'));
    await openPlace('Exercise 1');

    answer.letItGo();

    await waitFor(() => expect(screen.queryByText('Exercise excluded')).toBeNull());
    expect(await screen.findByText('1 of 4')).toBeVisible();
    // The way to another place would be over by now.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(nameOfTheOpenPlace()).toContain('Exercise 1');
  });

  it.each([
    ['the exclusion of the next exercise', 'Exclude exercise'],
    ['a confirmation of the next place', 'Confirm this place'],
  ])('is not followed by %s at the second press of a double one', async (_, next) => {
    const { asked } = theServerHas(places());
    openThePage();
    await openPlace('Exercise 1');
    const press = { detail: 1, clientX: 100, clientY: 400 };

    fireEvent.click(button('Exclude exercise'), press);
    await openPlace('Exercise 2');
    await waitFor(() => expect(button('Return')).toHaveFocus());
    fireEvent.click(button(next), { ...press, detail: 2 });

    await waitFor(() => expect(button('Return')).not.toHaveAttribute('aria-disabled'));
    expect(asked).toEqual(['exclude exercise-1']);
  });

  it.each([
    ['its answer', () => HttpResponse.error(), 0],
    ['the answer of a server that failed', () => new HttpResponse(null, { status: 503 }), 0],
    ['its answer and the reading after it', () => HttpResponse.error(), 1],
  ])('done, with %s lost, can be taken back too', async (_, lost, failed) => {
    theServerHas(places());
    let fails = failed;
    server.use(
      http.put(EXCLUSION, ({ params: { id } }) => {
        server.use(
          http.get(PLACES_PATH, () => {
            fails -= 1;
            return fails >= 0
              ? HttpResponse.json(problem(500, 'internal'), { status: 500 })
              : HttpResponse.json(thePlaces(places().filter(({ exercise }) => exercise.id !== id)));
          }),
        );
        return lost();
      }),
    );
    const { user } = openThePage(`${ADDRESS}?place=a`);
    await openPlace('Exercise 2');

    await user.click(button('Exclude exercise'));
    await waitFor(() => expect(fails).toBeLessThan(failed));
    if (failed > 0) {
      expect(screen.queryByText('Exercise excluded')).toBeNull();
      act(() => focusManager.setFocused(false));
      act(() => focusManager.setFocused(true));
    }

    await waitFor(() => expect(button('Return')).toHaveFocus());
    expect(nameOfTheOpenPlace()).toContain('Exercise 3');

    // Closed, it does not come again with the next places.
    await user.click(button('Close the message'));
    server.use(http.get(PLACES_PATH, () => HttpResponse.json(thePlaces([inExercise('7')]))));
    act(() => focusManager.setFocused(false));
    act(() => focusManager.setFocused(true));
    await openPlace('Exercise 7');
    expect(screen.queryByText('Exercise excluded')).toBeNull();
  });

  it('taken back, with the answer lost, is not told of any more', async () => {
    const { takeBack } = theServerHas(places());
    server.use(
      http.delete(EXCLUSION, ({ params: { id } }) => {
        takeBack(id);
        return HttpResponse.error();
      }),
    );
    const { user } = openThePage();
    await openPlace('Exercise 1');
    await user.click(button('Exclude exercise'));

    await user.click(await screen.findByRole('button', { name: 'Return' }));

    await waitFor(() => expect(screen.queryByText('Exercise excluded')).toBeNull());
    expect(screen.getByText(/of 4$/)).toBeVisible();
  });

  it('refused offers nothing to take back, also when the exercise has gone', async () => {
    theServerHas(places());
    server.use(
      http.put(EXCLUSION, ({ params: { id } }) => {
        server.use(
          http.get(PLACES_PATH, () =>
            HttpResponse.json(thePlaces(places().filter(({ exercise }) => exercise.id !== id))),
          ),
        );
        return HttpResponse.json(problem(404, 'exercise.not-found'), { status: 404 });
      }),
    );
    const { user } = openThePage();
    await openPlace('Exercise 1');

    await user.click(button('Exclude exercise'));

    await openPlace('Exercise 2');
    expect(screen.queryByText('Exercise excluded')).toBeNull();
  });

  it('after a confirmation says nothing of the places checked', async () => {
    theServerHas([inExercise('1'), inExercise('2'), inExercise('3', checked)]);
    const { user } = openThePage();
    await openPlace('Exercise 1');
    await user.click(button('Confirm this place'));
    await openPlace('Exercise 2');

    await user.click(button('Exclude exercise'));

    await screen.findByText('Exercise excluded');
    expect(told()).toEqual([]);
  });

  it('not done, with no answer, offers nothing to take back', async () => {
    theServerHas(places());
    server.use(http.put(EXCLUSION, () => HttpResponse.error()));
    const { user } = openThePage();
    await openPlace('Exercise 1');

    await user.click(button('Exclude exercise'));

    await waitFor(() => expect(button('Exclude exercise')).not.toHaveAttribute('aria-disabled'));
    expect(screen.queryByText('Exercise excluded')).toBeNull();
    expect(nameOfTheOpenPlace()).toContain('Exercise 1');
  });

  it('keeps its message when it could not be taken back', async () => {
    theServerHas(places());
    server.use(
      http.delete(EXCLUSION, () => HttpResponse.json(problem(500, 'internal'), { status: 500 })),
    );
    const { user } = openThePage();
    await openPlace('Exercise 1');
    await user.click(button('Exclude exercise'));
    await user.click(await screen.findByRole('button', { name: 'Return' }));

    await waitFor(() => expect(button('Return')).not.toHaveAttribute('aria-disabled'));
    expect(screen.getByText('Exercise excluded')).toBeVisible();
  });

  it('is told until the message is closed or the page is left', async () => {
    theServerHas(places());
    const { user } = openThePage();
    await openPlace('Exercise 1');
    await user.click(button('Exclude exercise'));
    await user.click(await screen.findByRole('button', { name: 'Close the message' }));
    expect(screen.queryByText('Exercise excluded')).toBeNull();

    await user.click(button('Exclude exercise'));
    expect(await screen.findByText('Exercise excluded')).toBeVisible();
    await user.click(screen.getByRole('link', { name: 'Back' }));

    expect(await screen.findByText('The report')).toBeVisible();
    expect(screen.queryByText('Exercise excluded')).toBeNull();
  });
});

describe('on a computer', () => {
  beforeEach(() => setWideScreen(true));

  it('all the places stand beside the open one, each with its state', async () => {
    theServerHas([
      inExercise('1', checked),
      inExercise('2', { task: null }),
      inExercise('3', { exercise: ofTheExercise('3', { hasType: false }) }),
    ]);
    const { user } = openThePage();
    await openPlace('Exercise 2');
    const list = screen.getByRole('navigation', { name: 'Places' });
    const names = within(list).getAllByRole('button');

    expect(names.map((name) => name.textContent)).toEqual([
      'Exercise 1 · task 5 ',
      'Exercise 2 ',
      'Exercise 3 · task 5 ',
    ]);
    expect(
      within(list)
        .getAllByRole('img')
        .map((state) => state.getAttribute('aria-label')),
    ).toEqual(['Checked', 'Not checked', 'Not parsed']);
    expect(names.map((name) => name.getAttribute('aria-current'))).toEqual([null, 'true', null]);

    await user.click(names[0]);

    expect(await openPlace('Exercise 1')).toHaveFocus();
  });
});

it('of a material checked before says nothing', async () => {
  theServerHas([inExercise('1', checked)]);
  openThePage();

  await openPlace('Exercise 1');

  expect(told()).toEqual([]);
});

it('keeps the place on the screen while it is confirmed after a reading that has failed', async () => {
  theServerHas([inExercise('1'), inExercise('2')]);
  const { user } = openThePage();
  await openPlace('Exercise 1');
  let failed = 0;
  server.use(
    http.get(PLACES_PATH, () => {
      failed += 1;
      return HttpResponse.json(problem(500, 'internal'), { status: 500 });
    }),
  );
  act(() => focusManager.setFocused(false));
  act(() => focusManager.setFocused(true));
  await waitFor(() => expect(failed).toBe(1));
  const reading = anAnswerHeldBack();
  server.use(
    http.get(PLACES_PATH, () =>
      reading
        .held()
        .then(() => HttpResponse.json(thePlaces([inExercise('1', checked), inExercise('2')]))),
    ),
  );

  await user.click(button('Confirm this place'));
  await waitFor(() => expect(reading.asked()).toBe(1));

  expect(nameOfTheOpenPlace()).toContain('Exercise 1');
  reading.letItGo();
  expect(await openPlace('Exercise 2')).toHaveFocus();
});

describe('the page without places to show', () => {
  it('says that there are none', async () => {
    theServerHas([]);
    openThePage();

    expect(await screen.findByText('No flagged places')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Next place' })).toBeNull();
  });

  it('has the bar while they are on their way, and the reason when they have not come', async () => {
    const answer = anAnswerHeldBack();
    server.use(
      http.get(PLACES_PATH, async () => {
        await answer.held();
        return HttpResponse.json(problem(503, 'common.unavailable'), { status: 503 });
      }),
    );
    openThePage();
    expect(await screen.findByRole('status')).toHaveTextContent('Loading…');

    answer.letItGo();

    expect(await screen.findByRole('alert')).toHaveTextContent('It did not work.');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says to wait while the material is being parsed', async () => {
    server.use(
      http.get(PLACES_PATH, () =>
        HttpResponse.json(problem(409, 'material.not-parsed'), { status: 409 }),
      ),
      http.get(`${MATERIALS_PATH}/:id`, () => HttpResponse.json(material)),
    );
    openThePage();

    expect(await screen.findByText('The material is not parsed yet')).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Flagged places' })).toBeNull();
  });
});

it('begins anew for another material', async () => {
  server.use(
    http.get(PLACES_PATH, ({ params: { id } }) =>
      HttpResponse.json(thePlaces(id === 'food' ? [inExercise('1')] : [inExercise('7')])),
    ),
  );
  server.use(http.put(EXCLUSION, () => new HttpResponse(null, { status: 204 })));
  const { router, user } = openThePage();
  await openPlace('Exercise 1');
  await user.click(button('Exclude exercise'));
  await screen.findByText('Exercise excluded');

  await act(() => router.navigate('/library/materials/travel/flagged'));

  await openPlace('Exercise 7');
  // What was done at the other one is taken back there or nowhere.
  expect(screen.queryByText('Exercise excluded')).toBeNull();
});

it('speaks Russian', async () => {
  theServerHas([inExercise('2')]);
  await i18n.changeLanguage('ru');
  openThePage();

  expect(await screen.findByRole('heading', { level: 1, name: 'Помеченные места' })).toBeVisible();
  expect(await openPlace('Упражнение 2')).toHaveTextContent('Упражнение 2, страница 2.');
  expect(button('Подтвердить место')).toBeVisible();
  expect(button('Исключить упражнение')).toBeVisible();
});
