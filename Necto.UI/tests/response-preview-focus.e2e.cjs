const { run } = require('./qa-fixture.cjs')

run(async ({ p, assert }) => {
  await p.route('**/customer', route => route.fulfill({
    json: { outside: 'outside-only', invoices: Array.from({ length: 30 }, (_, invoiceId) => ({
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
  await p.getByRole('button', { name: 'Find', exact: true }).click()
  const query = p.getByRole('searchbox', { name: 'Search JSON' })
  await query.fill('outside-only')
  await p.getByText('No matches in this branch.', { exact: true }).waitFor()
  await p.getByText('Searching this branch only.', { exact: false }).waitFor()
  await query.fill('ABC')
  await p.getByText(/1 matching locations/).waitFor()
  await p.getByRole('button', { name: 'Show results', exact: true }).click()
  await p.getByRole('button', { name: 'Show match 1', exact: true }).click()
  await crumbs.locator('[aria-current="location"]').getByText('[0]', { exact: true }).waitFor()
  await query.fill('outside-only')
  await p.getByText('No matches in this branch.', { exact: true }).waitFor()
  await crumbs.getByRole('button', { name: 'Focus parent' }).click()
  await crumbs.locator('[aria-current="location"]').getByText('lines', { exact: true }).waitFor()
  await crumbs.getByRole('button', { name: 'invoices', exact: true }).click()
  await preview.getByRole('button', { name: 'Collapse ["invoices",25]', exact: true }).waitFor()
  assert.equal(await preview.getByRole('spinbutton').inputValue(), '2')
  await crumbs.getByRole('button', { name: 'Response', exact: true }).click()
  await crumbs.waitFor({ state: 'hidden' })
  await p.getByText(/1 matching locations/).waitFor()
  await focus(['invoices']).waitFor()
  await query.fill('ABC')
  await p.getByText(/30 matching locations/).waitFor()
  const next = p.getByRole('button', { name: 'Next match' })
  await next.scrollIntoViewIfNeeded()
  const bounds = await next.boundingBox()
  for (let match = 2; match <= 4; match++) {
    await p.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2)
    await p.getByText(new RegExp(`Match ${match} of 30`)).waitFor()
    const position = await next.boundingBox()
    assert.ok(Math.abs(position.x - bounds.x) < 1 && Math.abs(position.y - bounds.y) < 1)
  }
  await query.fill('')
  await p.getByLabel('Field to search', { exact: true }).fill('invoiceId')
  await p.getByText(/30 matching locations/).waitFor()
  const keyResult = p.getByRole('button', { name: 'Show match 2', exact: true })
  await keyResult.getByText('invoiceId = 1', { exact: true }).waitFor()
  await keyResult.click()
  await preview.locator('[data-search-key="true"]').filter({ hasText: 'invoiceId' }).waitFor()

})
