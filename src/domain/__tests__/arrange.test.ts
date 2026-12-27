import { inOrder, orderOf, parseOrders, sameOrder } from '../arrange';

const list = (ids: string) => ids.split(' ').map((exerciseId, index) => ({ exerciseId, index }));
const ids = (items: { exerciseId: string }[]) => items.map((item) => item.exerciseId).join(' ');

it('gives a list the order of another, leaving what is only its own where it is', () => {
  expect(ids(sameOrder(list('a b c d'), list('d c b a')))).toBe('d c b a');
  expect(ids(sameOrder(list('a x b'), list('b q a')))).toBe('b x a');
  expect(sameOrder(list('a b a'), list('a a b')).map((item) => item.index)).toEqual([0, 2, 1]);
});

it('remembers an order by place and gives it back', () => {
  const order = orderOf(list('a b c a'), list('c a a b'))!;
  expect(ids(inOrder(list('a b c a'), order))).toBe('c a a b');
  // Another exercise in a place keeps the order of the place.
  expect(ids(inOrder(list('z b c a'), order))).toBe('c z a b');
  expect(ids(inOrder(list('a b'), order))).toBe('a b');
  expect(orderOf(list('a b'), list('a c'))).toBeNull();
  expect(orderOf(list('a b'), list('a'))).toBeNull();
});

it('drops damaged orders', () => {
  expect(parseOrders({ A: [1, 0], B: [0, 0], C: 'x' })).toEqual({ A: [1, 0] });
  expect(parseOrders({ B: [2] })).toBeUndefined();
  expect(parseOrders(null)).toBeUndefined();
});
