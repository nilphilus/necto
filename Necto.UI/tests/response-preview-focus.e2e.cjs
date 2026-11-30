const { run } = require('./qa-fixture.cjs')

run(async ({ p, assert }) => {
  await p.route('**/customer', route => route.fulfill({
    json: { invoices: Array.from({ length: 30 }, (_, invoiceId) => ({
      invoiceId,
      lines: [{ sku: 'ABC', quantity: 2 }],
    })) },
  }))
  await p.getByRole('button', { name: 'Send request', exact: true }).click()

  const preview = p.getByLabel('JSON response preview', { exact: true })
  const focus = path => preview.getByRole('button', { name: 'Focus in preview at ' + JSON.stringify(path), exact: true })
  await focus(['invoices']).click()
  const crumbs = p.getByRole('navigation', { name: 'Response focus' })
  await preview.getByRole('button', { name: 'Next page', exact: true }).click()
  await preview.getByRole('button', { name: 'Expand ["invoices",25]', exact: true }).click()
  await focus(['invoices', 25, 'lines']).click()
  await crumbs.getByText('lines', { exact: true }).waitFor()
  assert.equal(await preview.getByText('"invoiceId"', { exact: true }).count(), 0)

  await focus(['invoices', 25, 'lines', 0]).click()
  await preview.getByText('"ABC"', { exact: true }).waitFor()
  await crumbs.getByRole('button', { name: 'Focus parent' }).click()
  await crumbs.locator('[aria-current="location"]').getByText('lines', { exact: true }).waitFor()
  await crumbs.getByRole('button', { name: 'invoices', exact: true }).click()
  await preview.getByRole('button', { name: 'Collapse ["invoices",25]', exact: true }).waitFor()
  assert.equal(await preview.getByRole('spinbutton').inputValue(), '2')
  await crumbs.getByRole('button', { name: 'Response', exact: true }).click()
  await crumbs.waitFor({ state: 'hidden' })
  await focus(['invoices']).waitFor()
})
