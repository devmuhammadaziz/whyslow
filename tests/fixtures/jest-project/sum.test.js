function sum(a, b) {
  return a + b;
}

test("adds numbers", () => {
  expect(sum(1, 2)).toBe(3);
});

test("slowish case", async () => {
  await new Promise((r) => setTimeout(r, 50));
  expect(sum(2, 2)).toBe(4);
});
